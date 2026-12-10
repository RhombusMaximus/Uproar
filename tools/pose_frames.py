#!/usr/bin/env python3
"""Process generated GROM pose frames (/tmp/pose_*.png) into keyed, trimmed,
bottom-anchored, left-facing sprite frames: assets/monsters/anim_*.png"""
from PIL import Image
import numpy as np, os, glob

OUT = "/home/hermes/uproar/assets/monsters"
os.makedirs(OUT, exist_ok=True)

def key_pose(path):
    im = Image.open(path).convert("RGB")
    a = np.array(im).astype(int)
    corner = a[5, 5]
    dist = np.sqrt(((a - corner) ** 2).sum(axis=2))
    alpha = np.clip(dist * 2.5 - 25, 0, 255).astype(np.uint8)
    r, g, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
    # kill baked drop shadow: dark desaturated non-green
    sat = a.max(axis=2) - a.min(axis=2)
    bright = a.mean(axis=2)
    shadowish = (sat < 42) & (bright < 135) & (np.abs(r - b) < 45) & (g <= r + 5) & (r < g + 45)
    alpha[shadowish] = 0
    m = (r > g + 18) & (b > g + 18) & (alpha > 0) & (alpha < 250)
    rgba = np.dstack([np.array(im).astype(np.uint8), alpha])
    rgba[m, 0] = (r[m] * 0.5).astype(np.uint8)
    rgba[m, 2] = (b[m] * 0.6).astype(np.uint8)
    img = Image.fromarray(rgba, "RGBA")
    img = img.crop(img.getbbox())
    img.thumbnail((320, 320), Image.NEAREST)
    img = img.transpose(Image.FLIP_LEFT_RIGHT)  # game faces left
    return img

# uniform display height: resize each pose so its bbox height matches the idle pose's
frames = {}
for t in ["idle", "walk1", "walk2", "punch", "kick", "climb"]:
    p = f"/tmp/pose_{t}.png"
    if os.path.exists(p):
        frames[t] = key_pose(p)
if "idle" not in frames:
    raise SystemExit("no idle frame — aborting")
H_REF = frames["idle"].height
for t, img in frames.items():
    if t != "idle":
        s = H_REF / img.height
        img = img.resize((max(1, int(img.width * s)) , H_REF), Image.NEAREST)
    img.save(f"{OUT}/anim_{t}.png", optimize=True)
    print(t, img.size)
