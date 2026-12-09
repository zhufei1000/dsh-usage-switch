"""Generate the plugin icon: a dark squircle carrying a bold "GO" wordmark."""

from __future__ import annotations

import os
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets")
os.makedirs(OUT_DIR, exist_ok=True)

SIZE = 1024  # draw large, downscale for crisp edges
TOP = (14, 27, 44)     # #0e1b2c
BOTTOM = (22, 51, 82)  # #163352
ACCENT = (59, 130, 246)  # #3b82f6
INK = (255, 255, 255)

FONT_CANDIDATES = [
    r"C:\Windows\Fonts\segoeuib.ttf",
    r"C:\Windows\Fonts\seguisb.ttf",
    r"C:\Windows\Fonts\arialbd.ttf",
    r"C:\Windows\Fonts\segoeui.ttf",
]


def load_font(px: int) -> ImageFont.FreeTypeFont:
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            return ImageFont.truetype(path, px)
    return ImageFont.load_default()


def gradient(size: int) -> Image.Image:
    base = Image.new("RGB", (1, size))
    for y in range(size):
        t = y / max(1, size - 1)
        base.putpixel((0, y), tuple(
            round(TOP[i] + (BOTTOM[i] - TOP[i]) * t) for i in range(3)
        ))
    return base.resize((size, size), Image.BICUBIC)


def rounded_mask(size: int, radius_ratio: float = 0.235) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((0, 0, size - 1, size - 1), radius=int(size * radius_ratio), fill=255)
    return mask


def build() -> Image.Image:
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    body = gradient(SIZE).convert("RGBA")
    canvas.paste(body, (0, 0), rounded_mask(SIZE))

    draw = ImageDraw.Draw(canvas)
    # hairline inner edge so the tile reads on both light and dark surfaces
    inset = int(SIZE * 0.012)
    draw.rounded_rectangle(
        (inset, inset, SIZE - inset - 1, SIZE - inset - 1),
        radius=int(SIZE * 0.222),
        outline=(255, 255, 255, 26),
        width=max(1, int(SIZE * 0.004)),
    )

    text = "GO"
    font = load_font(int(SIZE * 0.44))
    # manual tracking keeps the pair optically centred
    spacing = int(SIZE * 0.012)
    widths = [draw.textlength(ch, font=font) for ch in text]
    total = sum(widths) + spacing * (len(text) - 1)
    x = (SIZE - total) / 2
    bbox = font.getbbox(text)
    baseline = (SIZE - (bbox[3] - bbox[1])) / 2 - bbox[1] - int(SIZE * 0.015)
    for ch, width in zip(text, widths):
        draw.text((x, baseline), ch, font=font, fill=INK)
        x += width + spacing

    # accent rule under the wordmark
    bar_w = int(SIZE * 0.30)
    bar_h = int(SIZE * 0.045)
    bar_x = (SIZE - bar_w) // 2
    bar_y = int(SIZE * 0.755)
    draw.rounded_rectangle((bar_x, bar_y, bar_x + bar_w, bar_y + bar_h), radius=bar_h // 2, fill=ACCENT)
    return canvas


def main() -> None:
    icon = build()
    targets = {
        "icon-1024.png": 1024,
        "icon-512.png": 512,
        "icon-180.png": 180,
        "icon-96.png": 96,
    }
    for name, size in targets.items():
        image = icon if size == SIZE else icon.resize((size, size), Image.LANCZOS)
        path = os.path.join(OUT_DIR, name)
        image.save(path, "PNG", optimize=True)
        print(f"{path} {os.path.getsize(path)} bytes")


if __name__ == "__main__":
    main()
