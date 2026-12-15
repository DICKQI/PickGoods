"""Fine-tune the lightweight on-device badge segmentation model (CPU-friendly)."""

from __future__ import annotations

import argparse
from collections import Counter
import json
import math
import os
from pathlib import Path
import random
import time

DATA_DEFAULT = Path(__file__).resolve().parents[1] / ".data"
os.environ.setdefault("TORCH_HOME", str(DATA_DEFAULT / "models" / "torch"))

import cv2
import numpy as np
import torch
from torch import nn
from torch.utils.data import DataLoader, Dataset, WeightedRandomSampler
from torchvision.models.segmentation import lraspp_mobilenet_v3_large

MEAN = [0.485, 0.456, 0.406]
STD = [0.229, 0.224, 0.225]


def build_model(pretrained: bool = True) -> nn.Module:
    model = lraspp_mobilenet_v3_large(weights="DEFAULT" if pretrained else None)
    in_channels = model.classifier.low_classifier.in_channels
    model.classifier.low_classifier = nn.Conv2d(in_channels, 1, 1)
    model.classifier.high_classifier = nn.Conv2d(128, 1, 1)
    return model


def read_rgb(path: Path) -> np.ndarray:
    return cv2.imdecode(np.fromfile(str(path), dtype=np.uint8), cv2.IMREAD_COLOR)


class BadgeDataset(Dataset):
    def __init__(self, data: Path, records: list[dict], size: int):
        self.data, self.records, self.size = data, records, size

    def __len__(self) -> int:
        return len(self.records)

    def __getitem__(self, index: int):
        row = self.records[index]
        image_path = self.data / row["_image"]
        mask_path = self.data / row["_mask"]
        image = read_rgb(image_path)
        mask = cv2.imdecode(np.fromfile(str(mask_path), dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
        image = cv2.resize(image, (self.size, self.size), interpolation=cv2.INTER_AREA)
        mask = cv2.resize(mask, (self.size, self.size), interpolation=cv2.INTER_AREA)
        rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
        rgb = (rgb - np.array(MEAN, np.float32)) / np.array(STD, np.float32)
        tensor = torch.from_numpy(rgb.transpose(2, 0, 1).copy())
        target = torch.from_numpy((mask.astype(np.float32) / 255.0)[None].copy())
        return tensor, target


def load_records(data: Path) -> tuple[list[dict], list[dict], list[dict]]:
    base = [json.loads(line) for line in (data / "labels/main_v1.jsonl").read_text(encoding="utf-8").splitlines()]
    synthetic_path = data / "synthetic/train_v1/manifest.jsonl"
    synthetic = [json.loads(line) for line in synthetic_path.read_text(encoding="utf-8").splitlines()]
    train, validation, test = [], [], []
    for row in base:
        item = dict(row)
        item["_image"] = "prod-snapshot/" + row["local_path"]
        item["_mask"] = row["label_path"]
        (train if row["split"] == "train" else validation if row["split"] == "validation" else test).append(item)
    for row in synthetic:
        train.append({**row, "_image": row["image"], "_mask": row["mask"], "shape": row["shape"]})
    return train, validation, test


def dice_loss(logits: torch.Tensor, target: torch.Tensor) -> torch.Tensor:
    probability = torch.sigmoid(logits)
    intersection = (probability * target).sum(dim=(1, 2, 3))
    return (1 - (2 * intersection + 1) / (probability.sum(dim=(1, 2, 3)) + target.sum(dim=(1, 2, 3)) + 1)).mean()


@torch.no_grad()
def evaluate(model: nn.Module, loader: DataLoader, device: str) -> dict:
    model.eval()
    bce = nn.BCEWithLogitsLoss()
    losses, dice_values, ious = [], [], []
    for images, targets in loader:
        images, targets = images.to(device), targets.to(device)
        logits = model(images)["out"]
        losses.append(float(bce(logits, targets)))
        probability = torch.sigmoid(logits)
        intersection = ((probability >= 0.5) & (targets >= 0.5)).sum(dim=(1, 2, 3)).float()
        union = ((probability >= 0.5) | (targets >= 0.5)).sum(dim=(1, 2, 3)).float()
        iou = (intersection + 1) / (union + 1)
        ious.extend(iou.cpu().tolist())
        dice_values.extend((2 * intersection / (probability.round().sum(dim=(1, 2, 3)) + (targets >= 0.5).sum(dim=(1, 2, 3)) + 1)).cpu().tolist())
    return {"loss": sum(losses) / max(1, len(losses)), "dice": sum(dice_values) / max(1, len(dice_values)),
            "iou_mean": sum(ious) / max(1, len(ious)), "iou_min": min(ious) if ious else 0}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default=str(DATA_DEFAULT))
    parser.add_argument("--run", default=str(DATA_DEFAULT.parent / "runs" / "student_v1"))
    parser.add_argument("--epochs", type=int, default=10)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--input-size", type=int, default=384)
    parser.add_argument("--lr", type=float, default=0.00025)
    parser.add_argument("--device", default="cpu")
    parser.add_argument("--seed", type=int, default=20261215)
    parser.add_argument("--max-steps", type=int, default=0)
    args = parser.parse_args()
    torch.manual_seed(args.seed)
    np.random.seed(args.seed)
    random.seed(args.seed)
    torch.set_num_threads(os.cpu_count() or 4)
    data, run = Path(args.data).resolve(), Path(args.run).resolve()
    run.mkdir(parents=True, exist_ok=True)
    train_records, validation_records, _ = load_records(data)
    print("records", len(train_records), len(validation_records), "shapes", dict(Counter(row["shape"] for row in train_records)), flush=True)
    train_dataset = BadgeDataset(data, train_records, args.input_size)
    validation_dataset = BadgeDataset(data, validation_records, args.input_size)
    shape_counts = Counter(row["shape"] for row in train_records)
    sample_weights = [1.0 / shape_counts[row["shape"]] for row in train_records]
    sampler = WeightedRandomSampler(sample_weights, num_samples=len(train_records), replacement=True,
                                    generator=torch.Generator().manual_seed(args.seed))
    train_loader = DataLoader(train_dataset, batch_size=args.batch_size, sampler=sampler, num_workers=0)
    validation_loader = DataLoader(validation_dataset, batch_size=args.batch_size, shuffle=False, num_workers=0)
    model = build_model(True).to(args.device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=args.epochs, eta_min=args.lr * 0.05)
    bce = nn.BCEWithLogitsLoss()
    best_loss = float("inf")
    history = []
    step = 0
    for epoch in range(1, args.epochs + 1):
        model.train()
        started, running = time.time(), []
        for batch_index, (images, targets) in enumerate(train_loader, 1):
            images, targets = images.to(args.device), targets.to(args.device)
            logits = model(images)["out"]
            loss = bce(logits, targets) + 0.8 * dice_loss(logits, targets)
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 5.0)
            optimizer.step()
            running.append(float(loss))
            step += 1
            if batch_index % 20 == 0 or batch_index == 1:
                print(f"epoch {epoch} step {batch_index}/{len(train_loader)} loss {np.mean(running):.4f} elapsed {time.time()-started:.0f}s", flush=True)
            if args.max_steps and step >= args.max_steps:
                break
        scheduler.step()
        metrics = evaluate(model, validation_loader, args.device)
        metrics.update({"epoch": epoch, "train_loss": float(np.mean(running)), "lr": scheduler.get_last_lr()[0], "seconds": round(time.time() - started, 1)})
        history.append(metrics)
        print("VAL", json.dumps(metrics), flush=True)
        (run / "history.json").write_text(json.dumps(history, indent=2), encoding="utf-8")
        torch.save({"model": model.state_dict(), "epoch": epoch, "args": vars(args), "metrics": metrics}, run / "last.pt")
        if metrics["loss"] < best_loss:
            best_loss = metrics["loss"]
            torch.save({"model": model.state_dict(), "epoch": epoch, "args": vars(args), "metrics": metrics}, run / "best.pt")
        if args.max_steps and step >= args.max_steps:
            break
    print("best validation loss", best_loss, flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
