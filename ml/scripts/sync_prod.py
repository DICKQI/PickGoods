"""Read-only snapshot of badge photos from the production host.

The remote side only runs SELECT queries against a read-only SQLite URI and
streams existing image files. Nothing is uploaded, written, or executed from
this repository on the server.
"""

from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tarfile
import tempfile


REMOTE_INVENTORY = r'''
import json
import os
import sqlite3
import sys

root, database = sys.argv[1], sys.argv[2]
connection = sqlite3.connect(f"file:{database}?mode=ro", uri=True)
like = "%吧唧%"
main = connection.execute(
    """SELECT g.id, c.path_name, g.main_photo
       FROM goods_goods g JOIN goods_category c ON c.id = g.category_id
       WHERE (c.path_name LIKE ? OR c.name LIKE ?)
         AND g.main_photo IS NOT NULL AND g.main_photo <> ''""",
    (like, like),
).fetchall()
extra = connection.execute(
    """SELECT g.id, c.path_name, gi.image
       FROM goods_guziimage gi
       JOIN goods_goods g ON g.id = gi.guzi_id
       JOIN goods_category c ON c.id = g.category_id
       WHERE c.path_name LIKE ? OR c.name LIKE ?""",
    (like, like),
).fetchall()
rows = []
for kind, records in (("main", main), ("extra", extra)):
    for group, category, relative in records:
        if not relative:
            continue
        rel = os.path.normpath(relative).replace(os.sep, "/")
        allowed = "goods/main/" if kind == "main" else "goods/extra/"
        if not rel.startswith(allowed) or ".." in rel.split("/"):
            raise SystemExit(f"unexpected media path: {rel!r}")
        if not os.path.isfile(os.path.join(root, rel)):
            continue
        rows.append({"group": group, "category_path": category, "source_path": rel, "kind": kind})
connection.close()
print(json.dumps(rows, ensure_ascii=False))
'''

REMOTE_TAR = r'''
import os
import sys
import tarfile

root = sys.argv[1]
paths = [line for line in sys.stdin.read().splitlines() if line]
with tarfile.open(fileobj=sys.stdout.buffer, mode="w|", format=tarfile.PAX_FORMAT) as archive:
    for relative in paths:
        if ".." in relative.split("/") or not relative.startswith(("goods/main/", "goods/extra/")):
            raise SystemExit("invalid path")
        archive.add(os.path.join(root, relative), arcname=relative, recursive=False)
'''


def shape_from_category(path: str) -> str:
    if "心形吧唧" in path:
        return "heart"
    if "椭圆形吧唧" in path:
        return "ellipse"
    if "方形吧唧" in path:
        return "rectangle"
    if "圆形吧唧" in path:
        return "circle"
    return "other_badge"


def run_inventory(host: str, media_root: str, database: str) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=12", host, "python3", "-", media_root, database],
        input=REMOTE_INVENTORY.encode("utf-8"), stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False,
    )


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="root@192.168.3.150")
    parser.add_argument("--remote-root", default="/usr/local/src/pickgoods/backend")
    parser.add_argument("--output", default=str(Path(__file__).resolve().parents[1] / ".data" / "prod-snapshot"))
    parser.add_argument("--shape", action="append", choices=("circle", "ellipse", "rectangle", "heart", "other_badge"),
                        help="only fetch the selected inferred shape category (repeatable; default all)")
    parser.add_argument("--kind", action="append", choices=("main", "extra"),
                        help="only fetch main photos or supplementary images (repeatable; default both)")
    args = parser.parse_args()
    output = Path(args.output).resolve()
    output.mkdir(parents=True, exist_ok=True)
    root = args.remote_root.rstrip("/")
    media_root, database = root + "/media", root + "/db.sqlite3"

    result = run_inventory(args.host, media_root, database)
    if result.returncode != 0:
        sys.stderr.write(result.stderr.decode("utf-8", "replace"))
        raise SystemExit("remote read-only inventory failed")
    rows = json.loads(result.stdout.decode("utf-8"))
    unique_rows = {}
    for row in rows:
        row["shape"] = shape_from_category(row["category_path"])
        unique_rows[(row["kind"], row["source_path"], row["group"])] = row
    rows = list(unique_rows.values())
    if args.shape:
        rows = [row for row in rows if row["shape"] in args.shape]
    if args.kind:
        rows = [row for row in rows if row["kind"] in args.kind]
    if not rows:
        raise SystemExit("no existing images matched the requested shape/kind filters")
    print(f"selected {len(rows)} existing badge images from read-only inventory", flush=True)

    paths = sorted({row["source_path"] for row in rows})
    with tempfile.NamedTemporaryFile(suffix=".tar", delete=False) as temporary:
        archive_path = Path(temporary.name)
    try:
        with archive_path.open("wb") as archive_out:
            remote_command = "python3 -c " + shlex.quote(REMOTE_TAR) + " " + shlex.quote(media_root)
            process = subprocess.Popen(
                ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=12", args.host, remote_command],
                stdin=subprocess.PIPE, stdout=archive_out, stderr=subprocess.PIPE,
            )
            _, stderr = process.communicate(("\n".join(paths) + "\n").encode("utf-8"))
        if process.returncode != 0:
            raise RuntimeError(stderr.decode("utf-8", "replace"))

        extracted = 0
        images_root = output / "images"
        with tarfile.open(archive_path, "r:*") as archive:
            for member in archive:
                relative = member.name.replace("\\", "/")
                if not member.isfile() or ".." in relative.split("/") or not relative.startswith(("goods/main/", "goods/extra/")):
                    raise RuntimeError(f"unexpected tar member: {member.name!r}")
                target = (images_root / relative).resolve()
                if images_root.resolve() not in target.parents:
                    raise RuntimeError("archive path escaped the output directory")
                source = archive.extractfile(member)
                if source is None:
                    raise RuntimeError(f"missing archive payload for {relative}")
                target.parent.mkdir(parents=True, exist_ok=True)
                with tempfile.NamedTemporaryFile(dir=target.parent, suffix=".partial", delete=False) as local_temp:
                    temp_path = Path(local_temp.name)
                    for chunk in iter(lambda: source.read(1024 * 1024), b""):
                        local_temp.write(chunk)
                os.replace(temp_path, target)
                extracted += 1
        print(f"extracted {extracted} files into the local ignored snapshot", flush=True)
    finally:
        archive_path.unlink(missing_ok=True)

    manifest = []
    for row in sorted(rows, key=lambda item: (item["kind"], item["shape"], item["source_path"], item["group"])):
        local = output / "images" / row["source_path"]
        record = {
            "id": hashlib.sha256((row["kind"] + ":" + row["group"] + ":" + row["source_path"]).encode()).hexdigest()[:20],
            "group": row["group"], "shape": row["shape"], "category_path": row["category_path"],
            "kind": row["kind"], "local_path": "images/" + row["source_path"],
            "sha256": sha256_file(local), "bytes": local.stat().st_size,
        }
        manifest.append(record)
    manifest_path = output / "manifest.jsonl"
    manifest_path.write_text("\n".join(json.dumps(item, ensure_ascii=False) for item in manifest) + "\n", encoding="utf-8")
    counts = Counter((item["kind"], item["shape"]) for item in manifest)
    print(f"wrote {manifest_path.relative_to(output)}; counts={dict(sorted(counts.items()))}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
