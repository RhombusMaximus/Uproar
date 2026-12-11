#!/usr/bin/env python3
"""Process generated GROM pose frames (/tmp/pose_*.png) into keyed, trimmed,
bottom-anchored, left-facing sprite frames: assets/monsters/anim_*.png"""
from PIL import Image
import numpy as np, os, glob
from collections import deque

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
    # drop debris: connected opaque components not touching the largest blob
    arr = np.array(img)
    keep = _largest_blob_mask(arr[:, :, 3] > 60)
    arr[:, :, 3] = np.where(keep, arr[:, :, 3], 0)
    img = _postprocess(Image.fromarray(arr, "RGBA"))
    img.thumbnail((320, 320), Image.NEAREST)
    img = img.transpose(Image.FLIP_LEFT_RIGHT)  # game faces left
    return img

def _postprocess(img):
    """Binarize alpha, fill interior keying holes (body color borrowed from
    neighbours), trim. Holes exist because belly tones sat near the bg color."""
    a = np.array(img).copy()
    a[:, :, 3] = np.where(a[:, :, 3] >= 100, 255, 0).astype(np.uint8)
    h, w = a.shape[:2]
    solid = a[:, :, 3] > 0
    outside = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if not solid[y, x]: outside[y, x] = True; q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if not solid[y, x]: outside[y, x] = True; q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and not solid[ny, nx] and not outside[ny, nx]:
                outside[ny, nx] = True; q.append((ny, nx))
    # interior = transparent and NOT reachable from the border -> solid body
    fillmask = (~solid) & (~outside)
    a[:, :, 3] = np.where(solid | fillmask, 255, 0).astype(np.uint8)
    ys, xs = np.where(fillmask)
    for y, x in zip(ys, xs):
        region = a[max(0, y - 8):y + 9, max(0, x - 8):x + 9]
        m = region[:, :, 3] > 0
        if m.any():
            a[y, x, :3] = np.median(region[m, :3], axis=0).astype(np.uint8)
    out = Image.fromarray(a, "RGBA")
    return out.crop(out.getbbox())

def _largest_blob_mask(mask):
    """Keep components with area >= 8% of the largest (kill specks, keep body parts)."""
    h, w = mask.shape
    ys, xs = np.where(mask)
    if len(xs) == 0:
        return mask
    seen = np.zeros_like(mask, dtype=bool)
    comps = []
    from collections import deque
    for y0, x0 in zip(ys, xs):
        if seen[y0, x0]:
            continue
        comp = []
        q = deque([(y0, x0)])
        seen[y0, x0] = True
        while q:
            y, x = q.popleft()
            comp.append((y, x))
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        q.append((ny, nx))
        comps.append(comp)
    if not comps:
        return mask
    biggest = max(len(c) for c in comps)
    keepmap = np.zeros_like(mask, dtype=bool)
    for c in comps:
        if len(c) >= 0.08 * biggest or len(c) >= 400:
            for y, x in c:
                keepmap[y, x] = True
    return keepmap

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
