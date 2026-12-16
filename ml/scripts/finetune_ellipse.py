"""Ellipse-focused fine-tune with real-shape replay and geometry-consistent augmentation.

The existing train_student.py defaults remain the reproducible v1 baseline. This
entry point reuses its LRASPP model/loss/evaluator, but limits synthetic replay
and starts from a trained checkpoint instead of rebuilding the pretrained net.
"""
from __future__ import annotations

import argparse
from collections import Counter
import json
import os
from pathlib import Path
import random
import time

from train_student import DATA_DEFAULT, MEAN, STD, build_model, dice_loss, evaluate, read_rgb

import cv2
import numpy as np
import torch
from torch import nn
from torch.utils.data import DataLoader, Dataset


class EllipseDataset(Dataset):
    def __init__(self, data: Path, records: list[dict], size: int, augment: bool = False, seed: int = 20261216):
        self.data, self.records, self.size, self.augment = data, records, size, augment
        self.rng = np.random.default_rng(seed)

    def __len__(self) -> int:
        return len(self.records)

    def __getitem__(self, index: int):
        row = self.records[index]
        image = read_rgb(self.data / row["_image"])
        mask = cv2.imdecode(np.fromfile(str(self.data / row["_mask"]), dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
        # Augment before the small model resize: keep full geometry in sync.
        if self.augment and row["shape"] == "ellipse":
            image = cv2.resize(image, (512, 512), interpolation=cv2.INTER_AREA)
            mask = cv2.resize(mask, (512, 512), interpolation=cv2.INTER_AREA)
            if self.rng.random() < 0.5:
                image = cv2.flip(image, 1)
                mask = cv2.flip(mask, 1)
            angle = float(self.rng.uniform(-22, 22))
            scale = float(self.rng.uniform(0.92, 1.08))
            matrix = cv2.getRotationMatrix2D((256, 256), angle, scale)
            matrix[0, 2] += float(self.rng.uniform(-18, 18))
            matrix[1, 2] += float(self.rng.uniform(-18, 18))
            image = cv2.warpAffine(image, matrix, (512, 512), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            mask = cv2.warpAffine(mask, matrix, (512, 512), flags=cv2.INTER_LINEAR, borderValue=0)
            gain = float(self.rng.uniform(0.9, 1.1))
            bias = float(self.rng.uniform(-8, 8))
            image = np.clip(image.astype(np.float32) * gain + bias, 0, 255).astype(np.uint8)
            if self.rng.random() < 0.15:
                image = cv2.GaussianBlur(image, (3, 3), 0)
            if self.rng.random() < 0.25:
                noise = self.rng.normal(0, 2.5, image.shape).astype(np.float32)
                image = np.clip(image.astype(np.float32) + noise, 0, 255).astype(np.uint8)
        image = cv2.resize(image, (self.size, self.size), interpolation=cv2.INTER_AREA)
        mask = cv2.resize(mask, (self.size, self.size), interpolation=cv2.INTER_AREA)
        rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
        rgb = (rgb - np.array(MEAN, np.float32)) / np.array(STD, np.float32)
        return torch.from_numpy(rgb.transpose(2, 0, 1).copy()), torch.from_numpy((mask.astype(np.float32) / 255.0)[None].copy())


def load_v2(data: Path, manifest_path: Path):
    rows = [json.loads(line) for line in manifest_path.read_text(encoding="utf-8").splitlines()]
    real = []
    for row in rows:
        item = dict(row)
        item["_image"] = row["image_rel"]
        item["_mask"] = row["mask_rel"]
        real.append(item)
    # Ellipse rows come from the reviewed v2 set. Replay all other real shapes
    # (and their validation groups) from unchanged v1 so round and rectangular
    # badges are not forgotten while specialising the ellipse boundary.
    for line in (data / "labels/main_v1.jsonl").read_text(encoding="utf-8").splitlines():
        row = json.loads(line)
        if row["shape"] == "ellipse":
            continue
        item = dict(row)
        item["_image"] = "prod-snapshot/" + row["local_path"]
        item["_mask"] = row["label_path"]
        real.append(item)
    return real


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default=str(DATA_DEFAULT))
    parser.add_argument("--manifest", default=str(DATA_DEFAULT / "labels/ellipse_v2/manifest.jsonl"))
    parser.add_argument("--synthetic", default=str(DATA_DEFAULT / "synthetic/train_v1/manifest.jsonl"))
    parser.add_argument("--init-checkpoint", required=True)
    parser.add_argument("--run", default=str(DATA_DEFAULT.parent / "runs/ellipse_finetune"))
    parser.add_argument("--epochs", type=int, default=2)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--input-size", type=int, default=384)
    parser.add_argument("--lr", type=float, default=2e-5)
    parser.add_argument("--ellipse-repeat", type=int, default=4)
    parser.add_argument("--synthetic-ellipse", type=int, default=120)
    parser.add_argument("--synthetic-other", type=int, default=120)
    parser.add_argument("--device", default="cpu")
    parser.add_argument("--seed", type=int, default=20261216)
    parser.add_argument("--max-steps", type=int, default=0)
    args = parser.parse_args()
    data, run = Path(args.data).resolve(), Path(args.run).resolve()
    run.mkdir(parents=True, exist_ok=True)
    torch.manual_seed(args.seed); np.random.seed(args.seed); random.seed(args.seed)
    torch.set_num_threads(os.cpu_count() or 4)
    rows = load_v2(data, Path(args.manifest))
    real_train = [r for r in rows if r["split"] == "train"]
    validation = [r for r in rows if r["split"] == "validation"]
    synth_rows = [json.loads(line) for line in Path(args.synthetic).read_text(encoding="utf-8").splitlines()]
    rng = random.Random(args.seed)
    synth_ellipse = rng.sample([r for r in synth_rows if r["shape"] == "ellipse"], min(args.synthetic_ellipse, sum(r["shape"] == "ellipse" for r in synth_rows)))
    other = [r for r in synth_rows if r["shape"] != "ellipse"]
    synth_other = rng.sample(other, min(args.synthetic_other, len(other)))
    synthetic = [{"_image": r["image"], "_mask": r["mask"], "shape": r["shape"]} for r in synth_ellipse + synth_other]
    base_count = len(real_train)
    ellipse_indices = [i for i, r in enumerate(real_train) if r["shape"] == "ellipse"]
    epoch_indices = list(range(base_count))
    for _ in range(max(0, args.ellipse_repeat - 1)):
        epoch_indices.extend(ellipse_indices)
    epoch_indices.extend(range(base_count, base_count + len(synthetic)))
    train_dataset = EllipseDataset(data, real_train + synthetic, args.input_size, augment=True, seed=args.seed)
    val_dataset = EllipseDataset(data, validation, args.input_size)
    checkpoint = torch.load(args.init_checkpoint, map_location="cpu", weights_only=False)
    model = build_model(pretrained=False).to(args.device)
    model.load_state_dict(checkpoint["model"])
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(1, args.epochs), eta_min=args.lr * 0.1)
    bce = nn.BCEWithLogitsLoss()
    val_loader = DataLoader(val_dataset, batch_size=args.batch_size, shuffle=False, num_workers=0)
    baseline = evaluate(model, val_loader, args.device)
    history = [{"epoch": 0, "validation": baseline}]
    print("BASELINE", json.dumps(baseline), flush=True)
    print("records", base_count, "real train by shape", dict(Counter(r["shape"] for r in real_train)), "synthetic replay", len(synthetic), flush=True)
    (run / "config.json").write_text(json.dumps({"args": vars(args), "baseline": baseline, "train_shape_counts": dict(Counter(r["shape"] for r in real_train)),
                                                  "synthetic_replay": dict(Counter(r["shape"] for r in synth_ellipse + synth_other)),
                                                  "epoch_sample_count": len(epoch_indices)}, indent=2), encoding="utf-8")
    best_loss = baseline["loss"]; step = 0
    for epoch in range(1, args.epochs + 1):
        model.train(); started = time.time(); running = []
        order = list(epoch_indices); rng.shuffle(order)
        for batch_index, start in enumerate(range(0, len(order), args.batch_size), 1):
            batch_indices = order[start:start + args.batch_size]
            images = torch.stack([train_dataset[i][0] for i in batch_indices]).to(args.device)
            targets = torch.stack([train_dataset[i][1] for i in batch_indices]).to(args.device)
            logits = model(images)["out"]
            loss = bce(logits, targets) + 0.8 * dice_loss(logits, targets)
            optimizer.zero_grad(set_to_none=True); loss.backward(); torch.nn.utils.clip_grad_norm_(model.parameters(), 5.0); optimizer.step()
            running.append(loss.item()); step += 1
            if batch_index % 20 == 0 or batch_index == 1:
                print(f"epoch {epoch} step {batch_index}/{len(range(0, len(order), args.batch_size))} loss {np.mean(running):.4f} elapsed {time.time()-started:.0f}s", flush=True)
            if args.max_steps and step >= args.max_steps: break
        scheduler.step(); metrics = evaluate(model, val_loader, args.device)
        record = {"epoch": epoch, "train_loss": float(np.mean(running)), "validation": metrics, "lr": scheduler.get_last_lr()[0], "seconds": round(time.time() - started, 1)}
        history.append(record); print("VAL", json.dumps(record), flush=True)
        (run / "history.json").write_text(json.dumps(history, indent=2), encoding="utf-8")
        payload = {"model": model.state_dict(), "epoch": epoch, "args": vars(args), "metrics": metrics, "parent": str(Path(args.init_checkpoint).name)}
        torch.save(payload, run / f"epoch{epoch}.pt"); torch.save(payload, run / "last.pt")
        if metrics["loss"] < best_loss:
            best_loss = metrics["loss"]; torch.save(payload, run / "best.pt")
        if args.max_steps and step >= args.max_steps: break
    print("best validation loss", best_loss, flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
