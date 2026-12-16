"""Export the best student checkpoint to ONNX and publish a pinned manifest."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import shutil
import time

import numpy as np
import onnxruntime as ort
import torch
from torch import nn

from train_student import DATA_DEFAULT, build_model

MEAN = [0.485, 0.456, 0.406]
STD = [0.229, 0.224, 0.225]


class ProbabilityModel(nn.Module):
    def __init__(self, model: nn.Module):
        super().__init__()
        self.model = model

    def forward(self, image: torch.Tensor) -> torch.Tensor:
        return torch.sigmoid(self.model(image)["out"])


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--checkpoint", default=str(DATA_DEFAULT.parent / "runs/student_v1/best.pt"))
    parser.add_argument("--version", default="badge-cutout-v2")
    parser.add_argument("--input-size", type=int, default=768)
    parser.add_argument("--accept-threshold", type=float, default=0.86)
    parser.add_argument("--circle-edge-threshold", type=float, default=0.075)
    parser.add_argument("--frontend-public", default=str(DATA_DEFAULT.parents[1] / "frontend/public"))
    args = parser.parse_args()
    checkpoint = torch.load(args.checkpoint, map_location="cpu", weights_only=False)
    model = build_model(pretrained=False)
    model.load_state_dict(checkpoint["model"])
    wrapper = ProbabilityModel(model).eval()
    output_dir = DATA_DEFAULT.parent / "runs" / "export"
    output_dir.mkdir(parents=True, exist_ok=True)
    onnx_path = output_dir / (args.version + ".onnx")
    dummy = torch.randn(1, 3, args.input_size, args.input_size)
    with torch.no_grad():
        torch.onnx.export(wrapper, dummy, str(onnx_path), input_names=["input"], output_names=["probability"],
                          opset_version=17, do_constant_folding=True, dynamo=False)
        reference = wrapper(dummy).numpy()
    session = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    started = time.perf_counter()
    actual = session.run(["probability"], {"input": dummy.numpy()})[0]
    elapsed_ms = (time.perf_counter() - started) * 1000
    difference = float(np.max(np.abs(actual - reference)))
    if difference > 1e-4:
        raise SystemExit(f"ONNX parity failed: {difference}")
    digest = hashlib.sha256(onnx_path.read_bytes()).hexdigest()
    public = Path(args.frontend_public).resolve()
    models = public / "models" / "cutout"
    models.mkdir(parents=True, exist_ok=True)
    manifest = {
        "version": args.version, "modelUrl": "models/cutout/" + onnx_path.name, "sha256": digest,
        "modelInput": "input", "modelOutput": "probability", "inputSize": args.input_size,
        "wasmPath": "cutout-ort/", "acceptThreshold": args.accept_threshold,
        "circleEdgeThreshold": args.circle_edge_threshold,
        "mean": MEAN, "std": STD,
    }
    # Some managed Windows environments deny Python writes under frontend/public
    # even when the interactive shell can stage files there. Keep publication
    # best-effort and stage the two generated files explicitly when needed.
    try:
        shutil.copy2(onnx_path, models / onnx_path.name)
        (models / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    except PermissionError as error:
        print(f"public staging skipped ({error}); copy export directory files with the shell")
    report = {"version": args.version, "sha256": digest, "size_bytes": onnx_path.stat().st_size,
              "checkpoint": str(Path(args.checkpoint).name), "epoch": checkpoint.get("epoch"),
              "checkpoint_metrics": checkpoint.get("metrics"), "onnx_parity_max_abs": difference,
              "cpu_reference_inference_ms": round(elapsed_ms, 1), "opset": 17,
              "inputs": ["input"], "outputs": ["probability"]}
    (output_dir / (args.version + ".report.json")).write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
