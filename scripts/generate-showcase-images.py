"""
Generate studio cutouts (transparent WebP images) for the homepage showcase with Gemini.

Each product is rendered alone on plain white, then the white background connected to the image
border is keyed out, the result is cropped tight and saved to public/showcase/<slug>.webp.
src/components/showcase/cutouts.ts is rewritten to list the slugs that have a cutout, and the
rails/orbit use those images automatically.

Requires:  pip install google-genai pillow
Key:       GEMINI_API_KEY (or GOOGLE_API_KEY) in the environment. On Windows a key saved with
           [Environment]::SetEnvironmentVariable('GEMINI_API_KEY', '...', 'User') is also read.

Usage:
  python scripts/generate-showcase-images.py              # generate missing images
  python scripts/generate-showcase-images.py --force      # regenerate everything
  python scripts/generate-showcase-images.py --only relaxed-cargo-trousers --pro
"""

from __future__ import annotations

import argparse
import io
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "showcase"
MANIFEST = ROOT / "src" / "components" / "showcase" / "cutouts.ts"

FLASH_MODEL = os.environ.get("GEMINI_FLASH_IMAGE_MODEL") or "gemini-2.5-flash-image"
PRO_MODEL = os.environ.get("GEMINI_PRO_IMAGE_MODEL") or "gemini-3-pro-image"

# slug -> (kind, description, colour). Colour is the product's default colour in the catalogue,
# so the picture matches what is added to the bag by default.
PRODUCTS: dict[str, tuple[str, str, str]] = {
    # Apparel (hero rail + apparel rail)
    "oversized-heavyweight-hoodie": ("garment", "oversized heavyweight French-terry pullover hoodie with dropped shoulders, kangaroo pocket and ribbed cuffs", "onyx black"),
    "minimalist-linen-shirt": ("garment", "relaxed-fit long-sleeve linen button-up shirt with a soft camp collar and natural slub texture", "warm ivory white"),
    "classic-wool-trench-coat": ("garment", "classic knee-length double-breasted wool trench coat with a tied waist belt", "camel tan"),
    "relaxed-cargo-trousers": ("garment", "relaxed-fit ripstop cargo trousers with side cargo pockets and tapered ankles, shown full length", "olive green"),
    "tailored-oxford-cotton-shirt": ("garment", "button-down collar Oxford cotton shirt with long sleeves", "light sky blue"),
    # Footwear (orbit)
    "stealth-runner-sneakers": ("shoe", "lightweight knit running sneaker with a chunky cushioned foam sole", "all red"),
    "leather-chelsea-boots": ("shoe", "full-grain leather Chelsea boot with elastic side panel and rear pull tab", "dark chestnut brown"),
    "aero-air-athletic-shoes": ("shoe", "cross-training athletic shoe with breathable mesh upper and a visible air cushion in the sole", "glacier blue"),
    "urban-street-high-tops": ("shoe", "retro high-top sneaker with suede and leather panels and a white rubber cupsole", "black and white colour-blocked"),
    # Watches (orbit)
    "chronograph-minimalist-watch": ("watch", "minimalist chronograph wristwatch with a brushed steel case, white dial with two sub-dials and a leather strap", "silver and white"),
    "automatic-mechanical-skeleton-watch": ("watch", "automatic skeleton wristwatch with the mechanical movement visible through an open dial, steel bracelet", "stainless silver with blue hands"),
    "horizon-diver-stainless-watch": ("watch", "stainless steel dive watch with a unidirectional ceramic bezel and steel bracelet", "deep black dial and bezel"),
    # Bags (carry rail)
    "water-resistant-commuter-backpack": ("bag", "minimal water-resistant commuter backpack with a top grab handle", "matte black"),
    "canvas-weekend-duffle-bag": ("bag", "waxed canvas weekend duffle bag with leather trim and two carry handles", "army olive green"),
    "heritage-leather-messenger-bag": ("bag", "oiled pull-up leather messenger satchel with two buckle straps on the flap and a shoulder strap", "vintage saddle tan"),
    # Accessories (carry rail)
    "polarized-aviator-sunglasses": ("accessory", "thin metal-frame aviator sunglasses with polarized lenses, seen from the front", "gunmetal gold frame with dark lenses"),
    "italian-full-grain-leather-belt": ("accessory", "full-grain leather belt with a brushed metal buckle, loosely coiled", "cognac brown"),
    "minimalist-titanium-cardholder": ("accessory", "ultra-slim titanium and carbon-fibre cardholder with a couple of plain cards peeking out", "carbon black"),
    "cashmere-ribbed-beanie": ("accessory", "ribbed cashmere beanie with a folded cuff, standing upright as if worn", "charcoal melange grey"),
}

KIND_DIRECTIONS = {
    "garment": ("Ghost-mannequin style: the garment is shaped as if worn by an invisible mannequin, front view, "
                "symmetrical, sleeves relaxed at the sides. No hanger, no person, no mannequin visible.", "3:4"),
    "bag": ("Front view, standing upright, handles or strap pointing straight up and fully visible.", "3:4"),
    "accessory": ("Front view, centred.", "3:4"),
    "shoe": ("A single shoe in clean side profile with the toe pointing left, sole flat and level.", "4:3"),
    "watch": ("A single wristwatch, dial facing the camera at a slight three-quarter angle, strap or bracelet curving behind.", "4:3"),
}


def build_prompt(kind: str, description: str, colour: str) -> str:
    direction, _ = KIND_DIRECTIONS[kind]
    return (
        f"Premium e-commerce studio product photograph of a {description}, colour: {colour}. {direction} "
        "The whole item is visible with a comfortable margin on every side and nothing is cropped. "
        "Background: perfectly plain, flat pure white (#FFFFFF), seamless, with no shadow, no reflection, "
        "no floor line and no gradient. Soft, even, diffused studio lighting; crisp true-to-life material texture "
        "and colour; photorealistic. No logos, no brand marks, no text, no labels, no watermark, no props."
    )


def read_api_key() -> str | None:
    key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if key:
        return key.strip()
    if sys.platform == "win32":
        try:
            import winreg

            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as reg:
                for name in ("GEMINI_API_KEY", "GOOGLE_API_KEY"):
                    try:
                        value, _ = winreg.QueryValueEx(reg, name)
                        if value:
                            return str(value).strip()
                    except FileNotFoundError:
                        pass
        except OSError:
            pass
    return None


def generate(client, model: str, prompt: str, aspect: str) -> bytes:
    from google.genai import types

    def call(with_aspect: bool):
        config = types.GenerateContentConfig(
            response_modalities=["IMAGE"],
            **({"image_config": types.ImageConfig(aspect_ratio=aspect)} if with_aspect else {}),
        )
        return client.models.generate_content(model=model, contents=prompt, config=config)

    try:
        response = call(True)
    except Exception as exc:  # older models reject image_config
        if "image_config" in str(exc) or "aspect" in str(exc).lower():
            response = call(False)
        else:
            raise
    for candidate in response.candidates or []:
        for part in candidate.content.parts or []:
            if getattr(part, "inline_data", None) and part.inline_data.data:
                return part.inline_data.data
    raise RuntimeError("Gemini returned no image (it may have declined the prompt).")


def save_cutout(image, dest: Path) -> None:
    """WebP keeps transparency at a fraction of PNG size."""
    image.save(dest, "WEBP", quality=84, method=6)


# Items that hang on the carry rail but come back from Gemini standing on a pale floor shadow.
FLOOR_SHADOW = {
    "water-resistant-commuter-backpack",
    "canvas-weekend-duffle-bag",
    "heritage-leather-messenger-bag",
    "italian-full-grain-leather-belt",
}
# Summed RGB difference from white for that looser fill: ~150 takes in greys down to about 205 per channel.
SHADOW_THRESH = 150


def cut_options(slug: str) -> dict:
    """Bags and the coiled belt have no white parts, so white pockets inside them are background."""
    return {
        "clear_enclosed": PRODUCTS[slug][0] == "bag" or slug == "italian-full-grain-leather-belt",
        "drop_floor_shadow": slug in FLOOR_SHADOW,
    }


def cut_out(raw: bytes, max_side: int = 900, clear_enclosed: bool = False, drop_floor_shadow: bool = False):
    """Key out the white background connected to the border; keep whites inside the product.

    clear_enclosed also removes pure-white pockets the border fill cannot reach, such as the
    space inside a bag handle. Only safe for items with no white parts of their own.
    drop_floor_shadow also removes the pale grey shadow under an item standing on the floor:
    a looser fill from the border, kept only in the lower part of the item so light parts higher
    up (a metal buckle) stay.
    """
    from PIL import Image, ImageChops, ImageDraw, ImageFilter

    img = Image.open(io.BytesIO(raw)).convert("RGB")
    marker = (255, 0, 254)
    flood = img.copy()
    w, h = flood.size
    seeds = [(x, y) for x in range(0, w, max(1, w // 24)) for y in (0, h - 1)]
    seeds += [(x, y) for y in range(0, h, max(1, h // 24)) for x in (0, w - 1)]
    # PIL's thresh is the summed RGB difference, so 54 ~ every channel above ~237: takes in the
    # faint studio shadow Gemini tends to leave while stopping at ivory or light-grey fabric.
    for seed in seeds:
        r, g, b = flood.getpixel(seed)
        if (r, g, b) != marker and min(r, g, b) > 228:
            ImageDraw.floodfill(flood, seed, marker, thresh=54)
    if clear_enclosed:
        # Pockets of an item that stood on the floor (inside a coiled belt) are shaded floor, not pure white.
        seed_min, fill_thresh = (236, 60) if drop_floor_shadow else (248, 24)
        step = max(4, min(w, h) // 120)
        for y in range(0, h, step):
            for x in range(0, w, step):
                r, g, b = flood.getpixel((x, y))
                if (r, g, b) != marker and min(r, g, b) >= seed_min:
                    ImageDraw.floodfill(flood, (x, y), marker, thresh=fill_thresh)
    if drop_floor_shadow:
        loose = img.copy()
        for seed in seeds:
            r, g, b = loose.getpixel(seed)
            if (r, g, b) != marker and min(r, g, b) > 228:
                ImageDraw.floodfill(loose, seed, marker, thresh=SHADOW_THRESH)
        fp0, lp = flood.load(), loose.load()
        rows = [y for y in range(0, h, 2) if any(fp0[x, y] != marker for x in range(0, w, 4))]
        if rows:
            y_cut = rows[0] + int((rows[-1] - rows[0]) * 0.6)
            for y in range(y_cut, h):
                for x in range(w):
                    if lp[x, y] == marker:
                        fp0[x, y] = marker

    # Background mask -> alpha. Shrink by a pixel and soften to avoid a white halo.
    bg = Image.new("L", (w, h), 0)
    bg_pixels = bg.load()
    fp = flood.load()
    for y in range(h):
        for x in range(w):
            if fp[x, y] == marker:
                bg_pixels[x, y] = 255
    alpha = ImageChops.invert(bg).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))

    out = img.convert("RGBA")
    out.putalpha(alpha)
    box = alpha.point(lambda a: 255 if a > 12 else 0).getbbox()
    if not box:
        raise RuntimeError("Background removal left nothing; try regenerating this item.")
    pad = int(max(w, h) * 0.015)
    box = (max(0, box[0] - pad), max(0, box[1] - pad), min(w, box[2] + pad), min(h, box[3] + pad))
    out = out.crop(box)
    out.thumbnail((max_side, max_side), Image.LANCZOS)
    return out


VIEWS = ("side", "back")


def write_manifest() -> list[str]:
    """Rewrite cutouts.ts: which products have cutouts, their aspect ratios, and any real side/back views."""
    from PIL import Image

    def aspect(path: Path) -> float:
        with Image.open(path) as im:
            return round(im.width / im.height, 4)

    slugs = sorted(p.stem for p in OUT_DIR.glob("*.webp") if p.stem in PRODUCTS)
    aspects = {s: aspect(OUT_DIR / f"{s}.webp") for s in slugs}
    views: dict[str, list[str]] = {}
    for view in VIEWS:
        folder = OUT_DIR / view
        found = sorted(p.stem for p in folder.glob("*.webp") if p.stem in slugs) if folder.is_dir() else []
        views[view] = found
        for s in found:
            aspects[f"{s}:{view}"] = aspect(folder / f"{s}.webp")

    def set_literal(items: list[str]) -> str:
        return "new Set<string>([" + ("\n" + "\n".join(f"  '{s}'," for s in items) + "\n" if items else "") + "])"

    aspect_body = "\n".join(f"  '{k}': {v}," for k, v in sorted(aspects.items()))
    MANIFEST.write_text(
        "// Generated by scripts/generate-showcase-images.py - studio cutouts in public/showcase/.\n"
        f"export const CUTOUT_SLUGS = {set_literal(slugs)};\n\n"
        "/** Width / height of each image, so rails can size their slots before anything loads. */\n"
        f"export const CUTOUT_ASPECT: Record<string, number> = {{\n{aspect_body}\n}};\n\n"
        "/** Products with a real side-profile photo in public/showcase/side/ (others simulate one). */\n"
        f"export const SIDE_VIEWS = {set_literal(views['side'])};\n\n"
        "/** Products with a real back photo in public/showcase/back/ (others mirror the front). */\n"
        f"export const BACK_VIEWS = {set_literal(views['back'])};\n",
        encoding="utf-8",
    )
    return slugs


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--force", action="store_true", help="regenerate images that already exist")
    parser.add_argument("--only", nargs="*", help="slugs to generate")
    parser.add_argument("--pro", action="store_true", help=f"use {PRO_MODEL} instead of {FLASH_MODEL}")
    parser.add_argument("--raw-dir", help="also keep the untouched Gemini images here")
    parser.add_argument("--manifest-only", action="store_true", help="just rewrite cutouts.ts from public/showcase")
    parser.add_argument(
        "--from-dir",
        help="skip Gemini: cut out images you already have, named <slug>.jpg (front), <slug>-side.jpg or <slug>-back.jpg",
    )
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    if args.manifest_only:
        print("Cutouts:", ", ".join(write_manifest()) or "none")
        return 0

    if args.from_dir:
        src = Path(args.from_dir)
        done = []
        for path in sorted(src.iterdir()):
            stem = path.stem
            view = next((v for v in VIEWS if stem.endswith(f"-{v}")), None)
            slug = stem[: -len(view) - 1] if view else stem
            if slug not in PRODUCTS or path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
                continue
            if args.only and slug not in args.only:
                continue
            dest_dir = OUT_DIR / view if view else OUT_DIR
            dest_dir.mkdir(parents=True, exist_ok=True)
            save_cutout(cut_out(path.read_bytes(), **cut_options(slug)), dest_dir / f"{slug}.webp")
            done.append(stem)
            print(f"cut out {stem}")
        slugs = write_manifest()
        print(f"\n{len(done)} processed, {len(slugs)} cutouts available.")
        return 0

    key = read_api_key()
    if not key:
        print("No GEMINI_API_KEY found. Create one at https://aistudio.google.com/apikey and save it, e.g. in PowerShell:")
        print("  [Environment]::SetEnvironmentVariable('GEMINI_API_KEY', '<your key>', 'User')")
        return 2

    from google import genai

    client = genai.Client(api_key=key)
    model = PRO_MODEL if args.pro else FLASH_MODEL
    targets = args.only or list(PRODUCTS)
    unknown = [s for s in targets if s not in PRODUCTS]
    if unknown:
        print("Unknown slugs:", ", ".join(unknown))
        return 2

    failures = []
    for i, slug in enumerate(targets, 1):
        dest = OUT_DIR / f"{slug}.webp"
        if dest.exists() and not args.force:
            print(f"[{i}/{len(targets)}] {slug}: exists, skipping")
            continue
        kind, description, colour = PRODUCTS[slug]
        prompt = build_prompt(kind, description, colour)
        for attempt in range(1, 4):
            try:
                print(f"[{i}/{len(targets)}] {slug}: generating with {model} (attempt {attempt})", flush=True)
                raw = generate(client, model, prompt, KIND_DIRECTIONS[kind][1])
                if args.raw_dir:
                    Path(args.raw_dir).mkdir(parents=True, exist_ok=True)
                    (Path(args.raw_dir) / f"{slug}.raw.png").write_bytes(raw)
                save_cutout(cut_out(raw, **cut_options(slug)), dest)
                print(f"    saved {dest.relative_to(ROOT)}")
                break
            except Exception as exc:  # noqa: BLE001 - report and retry
                message = str(exc).splitlines()[0][:240]
                print(f"    failed: {message}")
                if "API key" in message or "PERMISSION_DENIED" in message or "billing" in message.lower():
                    failures.append(slug)
                    break
                time.sleep(4 * attempt)
        else:
            failures.append(slug)

    slugs = write_manifest()
    print(f"\n{len(slugs)} cutouts available. Failed: {', '.join(failures) or 'none'}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
