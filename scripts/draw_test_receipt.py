"""
Draw a sample supplier receipt for the live CAIMEx receipt check.

Usage: python scripts/draw_test_receipt.py out.png

The receipt is fictional sample data: Mutapa Wholesale, 20 x Sugar 2kg at
$2.25, 12 x Cooking oil 2L at $3.50, and a VAT line that is not stock.
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

OUT = sys.argv[1] if len(sys.argv) > 1 else "receipt.png"

FONT_PATHS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
    "/Library/Fonts/Courier New.ttf",
    "C:/Windows/Fonts/consola.ttf",
]


def font(size, bold=False):
    paths = FONT_PATHS
    if bold:
        paths = [p.replace("Mono.ttf", "Mono-Bold.ttf").replace("Regular", "Bold") for p in FONT_PATHS] + FONT_PATHS
    for path in paths:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default(size=size)


LINES = [
    ("MUTAPA WHOLESALE", 34, True, "centre"),
    ("Chinhoyi town centre", 22, False, "centre"),
    ("Tel 0772 000 000   (sample)", 22, False, "centre"),
    ("", 14, False, "left"),
    ("TAX INVOICE        No. 004812", 22, False, "left"),
    ("Date 03/12/2026    Cashier 2", 22, False, "left"),
    ("-" * 34, 22, False, "left"),
    ("QTY ITEM              PRICE   TOTAL", 22, True, "left"),
    ("20  Sugar 2kg          2.25   45.00", 22, False, "left"),
    ("12  Cooking oil 2L     3.50   42.00", 22, False, "left"),
    ("-" * 34, 22, False, "left"),
    ("SUBTOTAL                      87.00", 22, False, "left"),
    ("VAT                           13.49", 22, False, "left"),
    ("TOTAL USD                     100.49", 22, True, "left"),
    ("-" * 34, 22, False, "left"),
    ("Paid: CASH", 22, False, "left"),
    ("Thank you for your business", 22, False, "centre"),
]

WIDTH = 620
img = Image.new("RGB", (WIDTH, 760), (250, 248, 242))
draw = ImageDraw.Draw(img)
y = 40
for text, size, bold, align in LINES:
    f = font(size, bold)
    w = draw.textlength(text, font=f)
    x = (WIDTH - w) / 2 if align == "centre" else 40
    draw.text((x, y), text, fill=(30, 30, 30), font=f)
    y += size + 14

img.save(OUT)
print(OUT)
