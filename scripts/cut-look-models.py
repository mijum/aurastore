"""Cut the "Try the Look" model photos out of their studio backdrop.

Usage:
    python scripts/cut-look-models.py --from-dir <folder with <look-id>.(jpg|jpeg|png)> [--only id,id]

Writes public/showcase/looks/<look-id>.webp (transparent, cropped head to toe) and prints each
figure's size, so the pins in showcaseUtils.ts can be placed in % of the cut-out.

The product cut-out in generate-showcase-images.py keys out one white. A full-length studio shot
is different: the backdrop is shaded (lighter in the middle, greyer at the edges and on the floor)
and the shoes stand in a soft shadow. So the backdrop here is "smooth, neutral and light" rather
than one colour: it is grown from the border and stopped by the figure's outline (brightness
edges) and by colour (skin, an ivory shirt), and the half-transparent edge pixels are measured
against the backdrop's own local shade.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "showcase" / "looks"

MAX_HEIGHT = 1400
FILL = 128

# A backdrop pixel is smooth, neutral and light.
SMOOTH = 7.0       # gradient magnitude (0-255 luminance per 2 px)
NEUTRAL = 10.0     # max - min channel
LIGHT = 140.0      # luminance

# Parts of a photo (fractions of width / height) that must stay even if they look like backdrop,
# such as white sneaker panels. Filled in after checking the cut-outs.
PROTECT: dict[str, list[tuple[float, float, float, float]]] = {}

# Looks whose shoes are light enough to pass for floor shadow (white panels): their floor shadow
# is left to the plain backdrop fill.
FLOOR_SHADOW_SAFE = {"city-commute"}
# Pale blue shoes on a warm floor: there the floor is told apart from the shoes by tint (not bluish)
# rather than by how coloured it is.
FLOOR_NOT_BLUE = {"linen-hours"}

# A sleeve whose lit edge is nearly as neutral as the backdrop (warm ivory linen) needs a stricter
# idea of "neutral", or the fill nibbles into it.
NEUTRAL_BY_LOOK = {"linen-hours": 5.0}


def mask_image(mask: np.ndarray) -> Image.Image:
    # .copy(): an image made from an array shares its read-only buffer, and flood fill would not write.
    return Image.fromarray(np.where(mask, 255, 0).astype(np.uint8)).copy()


def dilate(mask: np.ndarray, size: int) -> np.ndarray:
    return np.asarray(mask_image(mask).filter(ImageFilter.MaxFilter(size))) > 0


def luminance(a: np.ndarray) -> np.ndarray:
    return a[..., 0] * 0.299 + a[..., 1] * 0.587 + a[..., 2] * 0.114


def gradient(lum: np.ndarray) -> np.ndarray:
    """Central-difference gradient magnitude of a lightly blurred luminance image."""
    soft = np.asarray(Image.fromarray(lum.clip(0, 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(1)), np.float32)
    gx = np.zeros_like(soft)
    gy = np.zeros_like(soft)
    gx[:, 1:-1] = soft[:, 2:] - soft[:, :-2]
    gy[1:-1, :] = soft[2:, :] - soft[:-2, :]
    return np.hypot(gx, gy)


def flood_from_border(passable: np.ndarray) -> np.ndarray:
    """Pixels of `passable` connected to the image border."""
    h, w = passable.shape
    img = mask_image(passable)
    px = img.load()
    seeds = [(x, 0) for x in range(0, w, 7)] + [(x, h - 1) for x in range(0, w, 7)]
    seeds += [(0, y) for y in range(0, h, 7)] + [(w - 1, y) for y in range(0, h, 7)]
    for seed in seeds:
        if px[seed] == 255:
            ImageDraw.floodfill(img, seed, FILL, thresh=0)
    return np.asarray(img) == FILL


def keep_main_figure(mask: np.ndarray) -> np.ndarray:
    """Drop specks: keep the connected part of `mask` that runs through the middle of the frame."""
    h, w = mask.shape
    img = mask_image(mask)
    ys, xs = np.nonzero(mask[int(h * 0.3):int(h * 0.6), int(w * 0.3):int(w * 0.7)])
    if len(xs) == 0:
        return mask
    seed = (int(xs[len(xs) // 2] + w * 0.3), int(ys[len(ys) // 2] + h * 0.3))
    ImageDraw.floodfill(img, seed, FILL, thresh=0)
    return np.asarray(img) == FILL


def local_backdrop(rgb: np.ndarray, backdrop: np.ndarray, block: int = 32) -> np.ndarray:
    """The backdrop's shade everywhere: block averages of backdrop pixels, gaps filled from neighbours."""
    h, w, _ = rgb.shape
    bh, bw = -(-h // block), -(-w // block)
    pad = ((0, bh * block - h), (0, bw * block - w))
    weight = np.pad(backdrop.astype(np.float32), pad).reshape(bh, block, bw, block).sum(axis=(1, 3))
    sums = np.stack([np.pad(rgb[..., c] * backdrop, pad).reshape(bh, block, bw, block).sum(axis=(1, 3)) for c in range(3)], axis=-1)
    known = weight > block * block * 0.25
    grid = np.where(known[..., None], sums / np.maximum(weight, 1)[..., None], np.nan)
    for _ in range(max(bh, bw)):
        missing = np.isnan(grid[..., 0])
        if not missing.any():
            break
        padded = np.pad(grid, ((1, 1), (1, 1), (0, 0)), constant_values=np.nan)
        neighbours = np.stack([padded[1 + dy:1 + dy + bh, 1 + dx:1 + dx + bw] for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx])
        with np.errstate(all="ignore"):
            fill = np.nanmean(neighbours, axis=0)
        grid = np.where(missing[..., None] & ~np.isnan(fill), fill, grid)
    grid = np.nan_to_num(grid, nan=float(np.nanmean(grid)))
    channels = [np.asarray(Image.fromarray(grid[..., c].astype(np.float32), "F").resize((w, h), Image.BILINEAR)) for c in range(3)]
    return np.stack(channels, axis=-1)


def clear_pockets(candidates: np.ndarray, grad: np.ndarray) -> np.ndarray:
    """Backdrop pockets the border fill cannot reach: the gap between the legs, an arm and the body."""
    h, w = candidates.shape
    sw, sh = w // 4, h // 4
    small = np.asarray(mask_image(candidates).resize((sw, sh), Image.BOX)) > 200
    core = np.asarray(mask_image(small).filter(ImageFilter.MinFilter(3))) > 0
    img = mask_image(small)
    px = img.load()
    pockets = np.zeros((sh, sw), bool)
    min_area = sw * sh * 0.0006
    ys, xs = np.nonzero(core)
    for y, x in zip(ys[::3], xs[::3]):
        if px[int(x), int(y)] != 255:
            continue
        ImageDraw.floodfill(img, (int(x), int(y)), 200, thresh=0)
        region = np.asarray(img) == 200
        if region.sum() >= min_area:
            pockets |= region
        img.paste(100, mask=mask_image(region))
        px = img.load()
    if not pockets.any():
        return np.zeros((h, w), bool)
    full = np.asarray(mask_image(pockets).resize((w, h), Image.NEAREST)) > 0
    return full & candidates


def cut_out(path: Path, protect: list[tuple[float, float, float, float]], peel_floor: bool, neutral: float = NEUTRAL, floor_not_blue: bool = False) -> tuple[Image.Image, dict]:
    rgb = np.asarray(Image.open(path).convert("RGB"), np.float32)
    h, w, _ = rgb.shape
    lum = luminance(rgb)
    sat = rgb.max(axis=2) - rgb.min(axis=2)
    grad = gradient(lum)

    keep = np.zeros((h, w), bool)
    for x0, y0, x1, y1 in protect:
        keep[int(y0 * h):int(y1 * h), int(x0 * w):int(x1 * w)] = True

    backdrop_like = (grad < SMOOTH) & (sat < NEUTRAL) & (lum > LIGHT) & ~keep

    # Where the feet are: the bottom 9% of the figure found with the ordinary settings.
    first = keep_main_figure(~flood_from_border(backdrop_like))
    rows = np.nonzero(first.sum(axis=1) > w * 0.01)[0]
    top, bottom = int(rows.min()), int(rows.max())
    floor = np.zeros((h, w), bool)
    floor[bottom - int((bottom - top) * 0.09):] = True

    if neutral < NEUTRAL:
        # The stricter idea of neutral is for the upper body (a shirt's sleeves); lower down the
        # backdrop and floor are warmer and keep the ordinary one.
        strict = (grad < SMOOTH) & (sat < neutral) & (lum > LIGHT) & ~keep
        upper = np.zeros((h, w), bool)
        upper[: top + int((bottom - top) * 0.5)] = True
        backdrop_like = np.where(upper, strict, backdrop_like)
    backdrop = flood_from_border(backdrop_like)

    # Peel what is still the backdrop's own grey beside it: the fill above stops where the shade
    # changes quickly (beside an arm), leaving a ragged strip. Neutral and within ~16 of the local
    # shade is backdrop; an ivory shirt or skin is not neutral, a white sneaker is brighter.
    shade = local_backdrop(rgb, backdrop)
    dist = np.sqrt(((rgb - shade) ** 2).sum(axis=2))
    backdrop = flood_from_border(backdrop | ((dist < 16) & (sat < min(8.0, neutral)) & ~keep))

    # The floor shadow round the shoes picks up their colour. Below the ankles, anything smooth,
    # light and only slightly tinted that touches the backdrop is shadow, unless the shoes
    # themselves are light (see FLOOR_SHADOW_SAFE).
    if peel_floor:
        tint_ok = (rgb[..., 2] - rgb[..., 0] < 4) & (sat < 30) if floor_not_blue else sat < 26
        backdrop = flood_from_border(backdrop | (floor & tint_ok & (lum > 100) & (grad < 14) & ~keep))

    near_shade = np.abs(lum - luminance(shade)) < 30
    backdrop |= clear_pockets(backdrop_like & ~backdrop & near_shade, grad)

    # Smooth the outline a little: the fill stops pixel by pixel, which leaves it ragged.
    figure = np.asarray(mask_image(~backdrop).filter(ImageFilter.MedianFilter(5))) > 0
    figure = keep_main_figure(figure)

    # Near the floor, trim thin strips of shadow that run out from a shoe: keep only what lies
    # within ~10 px of a part at least ~17 px thick (shoes and hems are much thicker).
    # (Worked out at quarter size: rank filters this wide are slow on the full photo.)
    small = np.asarray(mask_image(figure).resize((w // 4, h // 4), Image.BOX)) > 127
    core = mask_image(small).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MaxFilter(5))
    near_core = np.asarray(core.resize((w, h), Image.NEAREST)) > 0
    figure = np.where(floor, figure & near_core, figure)
    figure = keep_main_figure(figure)

    # Soft edge: within 3 px of the backdrop, opacity follows the distance from its local shade.
    shade = local_backdrop(rgb, backdrop)
    dist = np.sqrt(((rgb - shade) ** 2).sum(axis=2))
    band = figure & dilate(~figure, 7)
    alpha = figure.astype(np.float32)
    alpha[band] = np.clip((dist[band] - 4.0) / 36.0, 0.0, 1.0)
    alpha = np.asarray(Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6)), np.float32) / 255.0
    alpha[~dilate(figure, 3)] = 0

    # Take the backdrop back out of the half-transparent edge pixels.
    a = np.clip(alpha, 0.25, 1.0)[..., None]
    colour = np.where(alpha[..., None] < 0.98, (rgb - (1 - a) * shade) / a, rgb).clip(0, 255)

    out = np.dstack([colour, alpha * 255]).astype(np.uint8)
    ys, xs = np.nonzero(alpha > 0.05)
    pad = int(h * 0.006)
    box = (max(0, xs.min() - pad), max(0, ys.min() - pad), min(w, xs.max() + pad + 1), min(h, ys.max() + pad + 1))
    image = Image.fromarray(out, "RGBA").crop(box)
    if image.height > MAX_HEIGHT:
        image = image.resize((round(image.width * MAX_HEIGHT / image.height), MAX_HEIGHT), Image.LANCZOS)
    info = {"size": image.size, "aspect": round(image.width / image.height, 4), "backdrop": f"{lum[backdrop].min():.0f}-{lum[backdrop].max():.0f}"}
    return image, info


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--from-dir", required=True, type=Path)
    parser.add_argument("--only", default="")
    args = parser.parse_args()
    only = {s for s in args.only.split(",") if s}
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    sources = sorted(p for p in args.from_dir.iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"})
    if not sources:
        print(f"No images in {args.from_dir}", file=sys.stderr)
        return 1
    for src in sources:
        look = src.stem
        if only and look not in only:
            continue
        image, info = cut_out(src, PROTECT.get(look, []), peel_floor=look not in FLOOR_SHADOW_SAFE, neutral=NEUTRAL_BY_LOOK.get(look, NEUTRAL), floor_not_blue=look in FLOOR_NOT_BLUE)
        dest = OUT_DIR / f"{look}.webp"
        image.save(dest, "WEBP", quality=84, method=6)
        print(f"{look}: {info['size'][0]}x{info['size'][1]} aspect {info['aspect']} backdrop luminance {info['backdrop']} -> {dest.relative_to(ROOT)} ({dest.stat().st_size // 1024} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
