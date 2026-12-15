"""Run the exported ONNX model on the locked test split for runtime-parity evaluation."""
from __future__ import annotations
import argparse, json
from pathlib import Path
import cv2
import numpy as np
import onnxruntime as ort

MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--data", default=str(Path(__file__).resolve().parents[1] / ".data"))
    p.add_argument("--onnx", default=str(Path(__file__).resolve().parents[1] / "runs/export/badge-cutout-v2.onnx"))
    p.add_argument("--input-size", type=int, default=768)
    a = p.parse_args(); data = Path(a.data).resolve(); out = data / "eval/runtime_inputs"; out.mkdir(parents=True, exist_ok=True)
    rows = [json.loads(x) for x in (data / "labels/main_v1.jsonl").read_text(encoding="utf-8").splitlines()]
    test = [x for x in rows if x["split"] == "test"]
    session = ort.InferenceSession(str(Path(a.onnx).resolve()), providers=["CPUExecutionProvider"])
    index=[]
    for row in test:
        im = cv2.imdecode(np.fromfile(str(data / "prod-snapshot" / row["local_path"]), np.uint8), cv2.IMREAD_COLOR)
        im = cv2.resize(im, (512, 512), interpolation=cv2.INTER_AREA)
        rgb = cv2.cvtColor(im, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
        inp = ((rgb - MEAN) / STD).transpose(2,0,1)[None].astype(np.float32)
        n = a.input_size
        if n != 512:
            inp = cv2.resize(inp[0].transpose(1,2,0), (n,n), interpolation=cv2.INTER_LINEAR).transpose(2,0,1)[None].astype(np.float32)
        prob = session.run(["probability"], {"input": inp})[0].reshape(n,n).astype(np.float32)
        rgba = np.dstack([cv2.cvtColor(im, cv2.COLOR_BGR2RGB), np.full((512,512),255,np.uint8)]).astype(np.uint8)
        target = cv2.imdecode(np.fromfile(str(data / row["label_path"]), np.uint8), cv2.IMREAD_GRAYSCALE)
        stem = row["id"]
        rgba.tofile(out / (stem + ".rgba")); prob.tofile(out / (stem + ".f32")); target.tofile(out / (stem + ".mask"))
        index.append({"id": stem, "shape": row["shape"], "label_source": row["label_source"], "split": row["split"], "inputSize": n})
    (data / "eval/runtime_index.json").write_text(json.dumps(index), encoding="utf-8")
    print("prepared", len(index), "runtime test inputs")

if __name__ == "__main__": main()
