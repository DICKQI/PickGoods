"""Build masked, grouped training splits from production main photos.

Circle/ellipse masks start from an open-source salient-object teacher and are
regularized only when an ellipse explains the teacher contour closely.
Rectangle masks come from an exterior background flood fill, because the
teacher tends to select the printed character instead of the whole badge.
Hearts intentionally stay as teacher targets and are never trained on from the
tiny real set.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image


def fill_largest(mask: np.ndarray) -> np.ndarray:
    count, labels, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), 8)
    if count <= 1:
        return np.zeros_like(mask, dtype=np.uint8)
    index = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    component = (labels == index).astype(np.uint8)
    contours, _ = cv2.findContours(component, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    filled = np.zeros_like(component)
    cv2.drawContours(filled, contours, -1, 1, -1)
    return filled


def flood_mask(image_bgr: np.ndarray) -> np.ndarray:
    h, w = image_bgr.shape[:2]
    lab = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    k = max(3, min(h, w) // 60)
    corners = np.concatenate([
        lab[:k, :k].reshape(-1, 3), lab[:k, -k:].reshape(-1, 3),
        lab[-k:, :k].reshape(-1, 3), lab[-k:, -k:].reshape(-1, 3),
    ])
    background = np.median(corners, axis=0)
    distance = np.linalg.norm(lab - background, axis=2)
    candidate = (distance < 16).astype(np.uint8)
    flood = np.zeros((h + 2, w + 2), np.uint8)
    for x, y in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)):
        if candidate[y, x]:
            cv2.floodFill(candidate, flood, (x, y), 2)
    exterior = (candidate == 2).astype(np.uint8)
    return fill_largest(1 - exterior)


def ellipse_from_mask(mask: np.ndarray) -> tuple[np.ndarray, float, dict]:
    h, w = mask.shape
    ys, xs = np.nonzero(mask)
    if len(xs) < 40:
        return mask.astype(np.float32), 0.0, {}
    points = np.stack([xs.astype(np.float64) + 0.5, ys.astype(np.float64) + 0.5])
    center = points.mean(axis=1)
    covariance = np.cov(points, bias=True)
    eigenvalues, eigenvectors = np.linalg.eigh(covariance)
    if eigenvalues[0] <= 1e-6:
        return mask.astype(np.float32), 0.0, {}
    order = np.argsort(eigenvalues)[::-1]
    eigenvalues, eigenvectors = eigenvalues[order], eigenvectors[:, order]
    ax, ay = 2.0 * np.sqrt(np.maximum(eigenvalues, 1e-8))
    rotation = float(np.arctan2(eigenvectors[1, 0], eigenvectors[0, 0]))
    yy, xx = np.mgrid[0:h, 0:w]
    dx = xx + 0.5 - center[0]
    dy = yy + 0.5 - center[1]
    c, s = np.cos(rotation), np.sin(rotation)
    u = dx * c + dy * s
    v = -dx * s + dy * c
    q = np.sqrt((u / ax) ** 2 + (v / ay) ** 2)
    gx = u / (ax * ax * np.maximum(q, 1e-6))
    gy = v / (ay * ay * np.maximum(q, 1e-6))
    gradient = np.sqrt(gx * gx + gy * gy)
    signed_distance = (q - 1.0) / np.maximum(gradient, 1e-6)
    alpha = np.clip(0.5 - signed_distance, 0.0, 1.0).astype(np.float32)
    binary = alpha >= 0.5
    union = np.logical_or(binary, mask.astype(bool)).sum()
    iou = float(np.logical_and(binary, mask.astype(bool)).sum() / max(union, 1))
    geometry = {
        "cx": float(center[0]), "cy": float(center[1]), "ax": float(ax), "ay": float(ay),
        "rotation": rotation,
    }
    return alpha, iou, geometry


def make_split(rows: list[dict], shape: str, test_fraction: float, validation_fraction: float) -> dict[str, str]:
    groups = sorted({row["group"] for row in rows}, key=lambda value: hashlib.sha256((shape + ":" + value).encode()).hexdigest())
    n = len(groups)
    if shape == "heart":
        return {group: "test" for group in groups}
    n_test = max(1, round(n * test_fraction)) if n >= 3 else 0
    n_val = max(1, round(n * validation_fraction)) if n >= 8 else 0
    result = {}
    for index, group in enumerate(groups):
        result[group] = "test" if index < n_test else "validation" if index < n_test + n_val else "train"
    return result


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default=str(Path(__file__).resolve().parents[1] / ".data" / "prod-snapshot"))
    args = parser.parse_args()
    root = Path(args.data).resolve()
    rows = [json.loads(line) for line in (root / "manifest.jsonl").read_text(encoding="utf-8").splitlines()]
    main_rows = [row for row in rows if row["kind"] == "main" and row["shape"] in {"circle", "ellipse", "rectangle", "heart"}]
    labels_dir = root.parent / "labels" / "main_v1"
    labels_dir.mkdir(parents=True, exist_ok=True)

    from rembg import new_session, remove
    session = new_session("u2net")
    output = []
    for shape in ("circle", "ellipse", "rectangle", "heart"):
        shape_rows = [row for row in main_rows if row["shape"] == shape]
        split = make_split(shape_rows, shape, 0.15, 0.09)
        for index, row in enumerate(shape_rows):
            original = Image.open(root / row["local_path"]).convert("RGB")
            small = original.resize((512, 512), Image.Resampling.LANCZOS)
            rgb = np.asarray(small)
            source = "teacher"
            geometry = {}
            fit_iou = None
            if shape == "rectangle":
                mask_binary = flood_mask(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR))
                alpha = mask_binary.astype(np.float32)
                source = "background-flood"
            else:
                teacher = remove(small, session=session, only_mask=True, post_process_mask=True)
                teacher_array = np.asarray(teacher.convert("L"), dtype=np.uint8)
                mask_binary = fill_largest((teacher_array >= 128).astype(np.uint8))
                alpha = teacher_array.astype(np.float32) / 255.0
                if shape in {"circle", "ellipse"}:
                    fitted, fit_iou, geometry = ellipse_from_mask(mask_binary)
                    if fit_iou >= 0.985:
                        alpha = fitted
                        source = "ellipse-fit"
                alpha = np.where(mask_binary > 0, np.maximum(alpha, 0.0), 0.0)
            mask_u8 = np.clip(np.round(alpha * 255.0), 0, 255).astype(np.uint8)
            mask_path = labels_dir / (row["id"] + ".png")
            Image.fromarray(mask_u8, mode="L").save(mask_path)
            output.append({**row, "label_path": str(mask_path.relative_to(root.parent)).replace("\\", "/"),
                           "split": split[row["group"]], "label_source": source,
                           "ellipse_iou": fit_iou, "geometry": geometry, "label_sha256": hashlib.sha256(mask_path.read_bytes()).hexdigest()})
            if (index + 1) % 50 == 0:
                print(shape, index + 1, "/", len(shape_rows), flush=True)
    manifest = root.parent / "labels" / "main_v1.jsonl"
    manifest.write_text("\n".join(json.dumps(item, ensure_ascii=False) for item in output) + "\n", encoding="utf-8")
    from collections import Counter
    print("wrote", manifest)
    print("splits", dict(sorted(Counter((item["shape"], item["split"]) for item in output).items())))
    print("label_sources", dict(Counter((item["shape"], item["label_source"]) for item in output)))
    regular = [item for item in output if item["shape"] in {"circle", "ellipse"} and item["ellipse_iou"] is not None]
    print("ellipse fit sources", sum(item["label_source"] == "ellipse-fit" for item in regular), "/", len(regular))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
