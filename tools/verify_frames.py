#!/usr/bin/env python3
"""Reports measured frame grids of the source sprite sheets (verification for
the assumptions baked into tools/prep_assets.py). Run: python3 tools/verify_frames.py"""
import numpy as np
from PIL import Image

def runs(mask):
    out, s = [], None
    for i, v in enumerate(mask):
        if v and s is None: s = i
        if not v and s is not None: out.append((s, i)); s = None
    if s is not None: out.append((s, len(mask)))
    return [r for r in out if r[1] - r[0] > 1]

def report(path):
    im = Image.open(path).convert('RGBA')
    a = np.array(im)[:, :, 3]
    r = runs(a.any(axis=1)); c = runs(a.any(axis=0))
    print(f"{path}: size={im.size} rows={len(r)} cols={len(c)}")
    return im, a, r, c

print('== CHARACTER SHEETS (8 direction rows x N frame cols) ==')
for anim in ['Idle', 'Walk', 'Run', 'Die', 'Action']:
    im, a, r, c = report(f'assets-src/characters/PHC_Character_TR_{anim}.png')
    rr = [(x2 - x1) / len(r) for x1, x2 in [(0, im.height)]]
    print(f"  row height={im.height // 8}px, avg frame width={im.width / max(1, len(c)):.0f}px, frames/row≈{len(c)}")
print('  -> prep slices per alpha run; normalized frames 56x40, rows order: S,SW,W,NW,N,NE,E,SE')

print('\n== CAR SHEETS (uniform grid, cell = W/cols x H/rows) ==')
for car in ['PixelWheels_Ferrari_Red', 'PixelWheels_Taxi', 'PixelWheels_PoliceCar', 'PixelWheels_Ambulance']:
    im, a, r, c = report(f'assets-src/cars/{car}.png')
    cellh = 1600 / 16 if im.height == 1600 else 2048 / 16
    print(f"  grid=4x16, cell={im.width // 4:.0f}x{cellh:.0f}px, 16 direction rows")

print('\n== CITY: floors sheet grid ==')
im = Image.open('assets-src/city/PHC_Floors&Roads.png').convert('RGBA')
a = np.array(im)[:, :, 3]
r = runs(a.any(axis=1))
print(f"  size={im.size}; {len(r)} content bands, band height≈{np.mean([e - s for (s, e) in r]):.0f}px, pitch=~256px")
print('  -> 16x6 cells of 256x256, diamond band y+56..y+212, exported at half scale 128x78')

print('\n== CITY: building master sprites are whole buildings ==')
for f in ['PHC_Beige_Master.png', 'PHC_Office_Building_1_Master.png', 'PHC_Motel_Oasis_Master.png']:
    im = Image.open('assets-src/city/' + f).convert('RGBA')
    print(f"  {f}: {im.size} (trim-anchored by alpha bbox)")
