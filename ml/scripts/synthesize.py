"""Create reproducible training-only composites from production badge assets.

All transforms are deterministic given --seed. Validation/test production photos
are never read here. Mildly blurred supplementary production photos supply
some cluttered backgrounds; the target is always one clearly composited badge.
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import random

import cv2
import numpy as np


def read_rgb(path: Path) -> np.ndarray:
    data = np.fromfile(str(path), dtype=np.uint8)
    return cv2.imdecode(data, cv2.IMREAD_COLOR)


def heart_points(width: float, height: float, variant: float, steps: int = 240) -> np.ndarray:
    t = np.linspace(0, 2 * math.pi, steps, endpoint=False)
    x = 16 * np.sin(t) ** 3
    y = -(13 * np.cos(t) - 5 * np.cos(2 * t) - 2 * np.cos(3 * t) - np.cos(4 * t))
    # Vary the lobe fullness and tip while retaining a recognisable heart.
    y = y * (1 + 0.14 * variant * np.cos(t))
    x = x * (1 + 0.08 * variant * np.sin(2 * t))
    x = (x - x.min()) / (x.max() - x.min() + 1e-6) * width
    y = (y - y.min()) / (y.max() - y.min() + 1e-6) * height
    return np.stack([x, y], axis=1)


def background_from_image(images: list[np.ndarray], rng: random.Random, size: int) -> np.ndarray:
    source = images[rng.randrange(len(images))]
    h, w = source.shape[:2]
    side = rng.randint(320, min(h, w))
    y = rng.randint(0, max(0, h - side))
    x = rng.randint(0, max(0, w - side))
    crop = source[y:y + side, x:x + side]
    out = cv2.resize(crop, (size, size), interpolation=cv2.INTER_AREA)
    sigma = rng.uniform(0.8, 2.8)
    out = cv2.GaussianBlur(out, (0, 0), sigma)
    alpha = rng.uniform(0.65, 0.95)
    tint = np.array([rng.randint(70, 255) for _ in range(3)], dtype=np.float32)
    out = np.clip(out.astype(np.float32) * (1 - alpha) + tint * (alpha * 0.55), 0, 255).astype(np.uint8)
    return out


def procedural_background(rng: random.Random, size: int) -> np.ndarray:
    low = np.zeros((4, 4, 3), np.uint8)
    low[:] = [rng.randint(15, 245) for _ in range(3)]
    field = cv2.resize(low, (size, size), interpolation=cv2.INTER_CUBIC).astype(np.float32)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    angle = rng.uniform(0, math.pi * 2)
    gradient = (xx * math.cos(angle) + yy * math.sin(angle)) / (size * 2)
    field = field * (0.78 + 0.44 * gradient[..., None])
    grain = rng.uniform(0.82, 1.13) * np.random.default_rng(rng.randrange(1 << 30)).normal(0, 1, (size, size, 1)).astype(np.float32)
    field = field + grain * 9
    if rng.random() < 0.4:
        # Soft tabletop-like stripes or paper folds.
        stripes = (np.sin((xx * rng.uniform(0.06, 0.2) + yy * rng.uniform(-0.06, 0.06))) * 8).astype(np.float32)
        field += stripes[..., None]
    field = np.clip(field, 0, 255).astype(np.uint8)
    return field


def colour_and_degrade(image: np.ndarray, rng: random.Random) -> np.ndarray:
    out = image.astype(np.float32)
    brightness = rng.uniform(0.86, 1.12)
    contrast = rng.uniform(0.88, 1.12)
    gamma = rng.uniform(0.85, 1.18)
    out = np.clip(((out / 255.0) ** gamma) * 255 * brightness, 0, 255)
    out = np.clip((out - 127.5) * contrast + 127.5, 0, 255)
    # Occasional warm/cool cast.
    if rng.random() < 0.75:
        gains = np.array([rng.uniform(0.97, 1.04), rng.uniform(0.97, 1.03), rng.uniform(0.95, 1.04)], dtype=np.float32)
        out *= gains
    hsv = cv2.cvtColor(np.clip(out, 0, 255).astype(np.uint8), cv2.COLOR_BGR2HSV).astype(np.float32)
    hsv[..., 1] *= rng.uniform(0.86, 1.12)
    out = cv2.cvtColor(np.clip(hsv, 0, 255).astype(np.uint8), cv2.COLOR_HSV2BGR)
    if rng.random() < 0.45:
        out = cv2.GaussianBlur(out, (0, 0), rng.uniform(0.25, 0.85))
    noise = rng.uniform(0.7, 2.6)
    out = np.clip(out.astype(np.float32) + np.random.default_rng(rng.randrange(1 << 30)).normal(0, noise, out.shape), 0, 255).astype(np.uint8)
    if rng.random() < 0.5:
        quality = rng.randint(74, 94)
        ok, encoded = cv2.imencode(".jpg", out, [cv2.IMWRITE_JPEG_QUALITY, quality])
        if ok:
            out = cv2.imdecode(encoded, cv2.IMREAD_COLOR)
    return out


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default=str(Path(__file__).resolve().parents[1] / ".data"))
    parser.add_argument("--count", type=int, default=2800)
    parser.add_argument("--seed", type=int, default=20261215)
    parser.add_argument("--size", type=int, default=512)
    args = parser.parse_args()
    data = Path(args.data).resolve()
    snapshot = data / "prod-snapshot"
    labels = [json.loads(line) for line in (data / "labels/main_v1.jsonl").read_text(encoding="utf-8").splitlines()]
    train = [row for row in labels if row["split"] == "train"]
    by_shape = {shape: [row for row in train if row["shape"] == shape] for shape in ("circle", "ellipse", "rectangle")}
    backgrounds_rows = [json.loads(line) for line in (snapshot / "manifest.jsonl").read_text(encoding="utf-8").splitlines()]
    rng = random.Random(args.seed)
    extra = [row for row in backgrounds_rows if row["kind"] == "extra" and row["shape"] != "heart"]
    rng.shuffle(extra)
    bg_sources = [read_rgb(snapshot / row["local_path"]) for row in extra[:70]]
    bg_sources = [cv2.resize(im, (512, 512), interpolation=cv2.INTER_AREA) for im in bg_sources]

    output = data / "synthetic" / "train_v1"
    image_dir = output / "images"
    mask_dir = output / "masks"
    image_dir.mkdir(parents=True, exist_ok=True)
    mask_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = output / "manifest.jsonl"
    size = args.size
    counts = {"circle": 0, "ellipse": 0, "rectangle": 0, "heart": 0}
    targets = {"circle": int(args.count * 0.30), "ellipse": int(args.count * 0.25), "rectangle": int(args.count * 0.25), "heart": int(args.count * 0.20)}
    shape_list = ["circle", "ellipse", "rectangle", "heart"]
    randomizer = np.random.default_rng(args.seed + 1)
    records = []
    for index in range(args.count):
        shape = shape_list[index % 4]
        # Walk through each quota without ever sampling production test/validation images.
        if counts[shape] >= targets[shape]:
            shape = next(s for s in shape_list if counts[s] < targets[s])
        counts[shape] += 1
        use_heart = shape == "heart"
        if use_heart:
            texture_row = rng.choice(by_shape[rng.choice(["circle", "rectangle", "ellipse"])])
            image = read_rgb(snapshot / texture_row["local_path"])
            image = cv2.resize(image, (size, size), interpolation=cv2.INTER_AREA)
            # A new silhouette filled with real printed artwork: no real heart is read.
            target_w = rng.uniform(190, 425)
            target_h = rng.uniform(180, 405)
            pts = heart_points(target_w, target_h, rng.uniform(-1, 1)).astype(np.float32)
            cx = size * rng.uniform(0.40, 0.60)
            cy = size * rng.uniform(0.40, 0.60)
            pts[:, 0] += cx - target_w / 2
            pts[:, 1] += cy - target_h / 2
            mask = np.zeros((size, size), np.uint8)
            cv2.fillPoly(mask, [np.round(pts * 8).astype(np.int32)], 255, lineType=cv2.LINE_AA, shift=3)
            # Texture is cropped around the heart rather than shrinking a whole circle inside it.
            tx = rng.randint(0, max(0, size - int(target_w)))
            ty = rng.randint(0, max(0, size - int(target_h)))
            texture = image[ty:ty + max(2, int(target_h)), tx:tx + max(2, int(target_w))]
            texture = cv2.resize(texture, (size, size), interpolation=cv2.INTER_CUBIC)
            texture = cv2.warpAffine(texture, cv2.getRotationMatrix2D((size / 2, size / 2), rng.uniform(-12, 12), 1.0), (size, size), borderMode=cv2.BORDER_REFLECT)
            alpha = mask.astype(np.float32)[..., None] / 255.0
            bg = background_from_image(bg_sources, rng, size) if rng.random() < 0.68 else procedural_background(rng, size)
            out = np.clip(texture.astype(np.float32) * alpha + bg.astype(np.float32) * (1 - alpha), 0, 255).astype(np.uint8)
        else:
            row = rng.choice(by_shape[shape])
            image = read_rgb(snapshot / row["local_path"])
            mask = cv2.imdecode(np.fromfile(str(data / row["label_path"]), dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
            if image.shape[:2] != (size, size):
                image = cv2.resize(image, (size, size), interpolation=cv2.INTER_AREA)
                mask = cv2.resize(mask, (size, size), interpolation=cv2.INTER_AREA)
            ys, xs = np.nonzero(mask >= 20)
            if len(xs) == 0:
                continue
            x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
            rgb = image[y0:y1, x0:x1].astype(np.float32)
            a = mask[y0:y1, x0:x1].astype(np.float32)[..., None] / 255.0
            if rng.random() < 0.5:
                rgb = rgb[:, ::-1].copy()
                a = a[:, ::-1].copy()
            premult = rgb * a
            longest = max(x1 - x0, y1 - y0)
            scale = rng.uniform(0.5, 0.9) * size / longest
            angle = rng.uniform(-24, 24)
            matrix = cv2.getRotationMatrix2D(((x1 - x0) / 2, (y1 - y0) / 2), angle, scale)
            matrix[0, 2] += size / 2 - (x1 - x0) / 2 + rng.uniform(-0.1, 0.1) * size
            matrix[1, 2] += size / 2 - (y1 - y0) / 2 + rng.uniform(-0.1, 0.1) * size
            mp = cv2.warpAffine(premult, matrix, (size, size), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
            ma = cv2.warpAffine(a[..., 0], matrix, (size, size), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
            alpha = ma[..., None]
            bg = background_from_image(bg_sources, rng, size) if rng.random() < 0.68 else procedural_background(rng, size)
            out = np.clip(mp + bg.astype(np.float32) * (1 - alpha), 0, 255).astype(np.uint8)
            mask = np.clip(ma * 255, 0, 255).astype(np.uint8)
        out = colour_and_degrade(out, rng)
        stem = f"{index:05d}"
        image_path = image_dir / (stem + ".jpg")
        mask_path = mask_dir / (stem + ".png")
        cv2.imencode(".jpg", out, [cv2.IMWRITE_JPEG_QUALITY, 92])[1].tofile(str(image_path))
        cv2.imencode(".png", mask)[1].tofile(str(mask_path))
        records.append({"id": stem, "shape": shape, "image": str(image_path.relative_to(data)).replace("\\", "/"), "mask": str(mask_path.relative_to(data)).replace("\\", "/")})
        if (index + 1) % 200 == 0:
            print("synthetic", index + 1, "/", args.count, counts, flush=True)
    manifest_path.write_text("\n".join(json.dumps(record) for record in records) + "\n", encoding="utf-8")
    print("wrote", manifest_path, counts)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
