"""Prepare image/model tensors for the real TypeScript frame detector.

This mirrors the browser worker's resize policy closely enough for offline
comparison. Final acceptance is still run in the real browser worker.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--onnx", required=True)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--case", action="append", required=True, help="id=image path")
    parser.add_argument("--input-size", type=int)
    parser.add_argument("--max-side", type=int, default=768)
    args = parser.parse_args()
    out = Path(args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    manifest = json.loads(Path(args.manifest).read_text(encoding="utf-8"))
    n = args.input_size or int(manifest["inputSize"])
    session = ort.InferenceSession(str(Path(args.onnx).resolve()), providers=["CPUExecutionProvider"])
    mean = np.array(manifest["mean"], np.float32)
    std = np.array(manifest["std"], np.float32)
    index = []
    for item in args.case:
        if "=" not in item:
            raise SystemExit(f"bad --case {item!r}; expected id=path")
        case_id, image_path = item.split("=", 1)
        with Image.open(image_path) as opened:
            rgb = np.asarray(ImageOps.exif_transpose(opened).convert("RGB"))
        model_rgb = cv2.resize(rgb, (n, n), interpolation=cv2.INTER_AREA)
        normalized = ((model_rgb.astype(np.float32) / 255.0 - mean) / std).transpose(2, 0, 1)[None]
        probability = session.run([manifest["modelOutput"]], {manifest["modelInput"]: normalized.astype(np.float32)})[0]
        h, w = rgb.shape[:2]
        scale = min(1.0, args.max_side / max(h, w))
        sw, sh = max(1, round(w * scale)), max(1, round(h * scale))
        source = cv2.resize(rgb, (sw, sh), interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR)
        rgba = np.dstack([source, np.full((sh, sw), 255, np.uint8)]).astype(np.uint8)
        safe = "".join(c if c.isalnum() or c in "-_" else "_" for c in case_id)
        rgba_path = out / (safe + ".rgba")
        prob_path = out / (safe + ".f32")
        rgba.tofile(rgba_path)
        np.asarray(probability, dtype=np.float32).reshape(-1).tofile(prob_path)
        index.append({"id": case_id, "imagePath": str(Path(image_path).resolve()), "originalWidth": w, "originalHeight": h,
                      "sourceWidth": sw, "sourceHeight": sh, "inputSize": n, "rgbaPath": rgba_path.name,
                      "probabilityPath": prob_path.name, "manifest": manifest})
    (out / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"prepared {len(index)} cases in {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
