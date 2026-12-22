#!/usr/bin/env python3
"""Render all hand-mapped windows with the exact Canvas y-shear geometry.
Usage: python3 tools/render_window_slots.py /path/to/overlay.png
"""
from pathlib import Path
from PIL import Image, ImageDraw
import json, math, sys

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "window-slots-overlay.png"
slots = json.loads((ROOT / "tools/window_slots.json").read_text())
door_slots = json.loads((ROOT / "tools/door_slots.json").read_text()) if (ROOT / "tools/door_slots.json").exists() else {}
items = list(slots.items())
cellw, cellh, cols = 330, 440, 4
sheet = Image.new("RGB", (cellw * cols, cellh * math.ceil(len(items) / cols)), (28, 28, 34))
draw = ImageDraw.Draw(sheet)
for n, (stem, windows) in enumerate(items):
    source = Image.open(ROOT / "assets/city" / f"{stem}.png").convert("RGBA")
    scale = min(1.0, 310 / source.width, 390 / source.height)
    im = source.resize((round(source.width * scale), round(source.height * scale)), Image.Resampling.NEAREST)
    x, y = (n % cols) * cellw, (n // cols) * cellh
    ox, oy = x + (cellw - im.width) // 2, y + 30
    sheet.paste(im, (ox, oy), im)
    draw.text((x + 5, y + 7), f"{stem}: W{len(windows)}/D{len(door_slots.get(stem, []))}", fill="white")
    for s in windows:
        w = s["w"] * scale
        h = max(2, s["h"] - abs(s["shear"]) * s["w"]) * scale
        cx, cy = (s["x"] + s["w"] / 2) * scale + ox, (s["y"] + s["h"] / 2) * scale + oy
        sh = s["shear"]
        # Canvas transform(1, sh, 0, 1): y' = y + sh*x. Do not shear x here.
        poly = [(cx-w/2, cy-h/2-sh*w/2), (cx+w/2, cy-h/2+sh*w/2),
                (cx+w/2, cy+h/2+sh*w/2), (cx-w/2, cy+h/2-sh*w/2)]
        color = (255, 242, 0) if s["occupiable"] else (0, 255, 255)
        draw.polygon(poly, outline=color, width=2)
        # High-contrast center cross makes sub-window offsets visible.
        draw.line((cx-3, cy, cx+3, cy), fill=(255, 0, 220), width=1)
        draw.line((cx, cy-3, cx, cy+3), fill=(255, 0, 220), width=1)
    for s in door_slots.get(stem, []):
        w = s["w"] * scale
        h = max(2, s["h"] - abs(s["shear"]) * s["w"]) * scale
        cx, cy = (s["x"] + s["w"] / 2) * scale + ox, (s["y"] + s["h"] / 2) * scale + oy
        sh = s["shear"]
        poly = [(cx-w/2, cy-h/2-sh*w/2), (cx+w/2, cy-h/2+sh*w/2),
                (cx+w/2, cy+h/2+sh*w/2), (cx-w/2, cy+h/2-sh*w/2)]
        draw.polygon(poly, outline=(255, 0, 220), width=2)
OUT.parent.mkdir(parents=True, exist_ok=True)
sheet.save(OUT)
print(OUT)
