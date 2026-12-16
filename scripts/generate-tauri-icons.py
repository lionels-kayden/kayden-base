#!/usr/bin/env python3
"""
Generate multi-resolution Windows Desktop icons (PNG & ICO) for Tauri v2
from public/icons/icon-512x512.png into src-tauri/icons/.
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC_ICON = ROOT / "public" / "icons" / "icon-512x512.png"
OUT_DIR = ROOT / "src-tauri" / "icons"


def main() -> None:
    if not SRC_ICON.exists():
        raise FileNotFoundError(f"Source icon not found: {SRC_ICON}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    img = Image.open(SRC_ICON).convert("RGBA")
    if img.width != img.height:
        raise ValueError(f"Source icon must be square, got {img.width}x{img.height}")

    png_targets = {
        "32x32.png": 32,
        "128x128.png": 128,
        "128x128@2x.png": 256,
        "icon.png": 512,
    }
    for name, size in png_targets.items():
        resized = img.resize((size, size), Image.Resampling.LANCZOS)
        resized.save(OUT_DIR / name, format="PNG")
        print(f"Generated {OUT_DIR / name} ({size}x{size})")

    ico_path = OUT_DIR / "icon.ico"
    ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    img.save(ico_path, format="ICO", sizes=ico_sizes)
    print(f"Generated {ico_path} with sizes {[s[0] for s in ico_sizes]}")


if __name__ == "__main__":
    main()
