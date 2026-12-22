#!/usr/bin/env python3
"""One-time asset prep: slices source sheets into clean frames under assets/.
Run from repo root: python3 tools/prep_assets.py
Idempotent; writes assets/**/png + js/assets-manifest.js"""
import json, os, re
import numpy as np
from PIL import Image

SRC = "assets-src"
OUT = "assets"
os.makedirs(f"{OUT}/city", exist_ok=True)
os.makedirs(f"{OUT}/chars", exist_ok=True)
os.makedirs(f"{OUT}/cars", exist_ok=True)
manifest = {"tiles": {}, "buildings": [], "props": [], "chars": {}, "cars": {}, "roads": {}}

def trim(im):
    bbox = im.getbbox()
    return im.crop(bbox) if bbox else im

# ---- 1. Isometric diamond floor/road tiles from PHC_Floors&Roads.png ----
# Sheet grid: 16 x 6 cells of 256x256; diamond content band ~ y+56..y+212 (verified via alpha runs)
floors = Image.open(f"{SRC}/city/PHC_Floors&Roads.png").convert("RGBA")
TW, TH = 128, 68  # half-scale: 2:1 diamond top face (64px) + 4px curb lip below
# Measured source geometry: diamond top face y64..191 (256x128), curb lip to y199.
# Crop band y64..200 so the diamond's center sits at exactly half the band height.
DEF_Y0, DEF_Y1 = 64, 200
def save_tile(row, col, name, count=8):
    for i in range(count):
        c = col + i
        cell = floors.crop((c * 256, row * 256 + DEF_Y0, (c + 1) * 256, row * 256 + DEF_Y1))
        cell = cell.resize((TW, TH), Image.Resampling.NEAREST)
        cell.save(f"{OUT}/city/{name}{i}.png")
        manifest["roads"][f"{name}{i}"] = {"file": f"assets/city/{name}{i}.png", "w": TW, "h": TH}

save_tile(0, 0, "lot_")     # tan plaza / sidewalk tiles
save_tile(1, 0, "pave_")    # gray brick pavement
save_tile(2, 0, "street_")  # asphalt road w/ markings
save_tile(3, 0, "asphalt_") # plain asphalt w/ curbs

# Plain unmarked road variants + crosswalk box from cols 8-15 (rows 2-3), for
# intersections where directional markings would contradict the crossing road.
for k, (r, c) in enumerate([(2, 11), (3, 13), (3, 14), (3, 15)]):
    cell = floors.crop((c * 256, r * 256 + 64, (c + 1) * 256, r * 256 + 200)).resize((TW, TH), Image.Resampling.NEAREST)
    cell.save(f"{OUT}/city/junction_{k}.png")
    manifest["roads"][f"junction_{k}"] = {"file": f"assets/city/junction_{k}.png", "w": TW, "h": TH}
xc = floors.crop((11 * 256, 3 * 256 + 64, 12 * 256, 3 * 256 + 200)).resize((TW, TH), Image.Resampling.NEAREST)
xc.save(f"{OUT}/city/xwalk_0.png")
manifest["roads"]["xwalk_0"] = {"file": "assets/city/xwalk_0.png", "w": TW, "h": TH}
wt = floors.crop((12 * 256, 0 * 256 + 64, 13 * 256, 0 * 256 + 200)).resize((TW, TH), Image.Resampling.NEAREST)
wt.save(f"{OUT}/city/water_0.png")
manifest["roads"]["water_0"] = {"file": "assets/city/water_0.png", "w": TW, "h": TH}
gr = floors.crop((8 * 256, 0 * 256 + 64, 9 * 256, 0 * 256 + 200)).resize((TW, TH), Image.Resampling.NEAREST)
gr.save(f"{OUT}/city/grass_0.png")
manifest["roads"]["grass_0"] = {"file": "assets/city/grass_0.png", "w": TW, "h": TH}


import statistics
WINDOW_SLOTS = {}
if os.path.exists("tools/window_slots.json"):
    with open("tools/window_slots.json") as f:
        WINDOW_SLOTS = json.load(f)
DOOR_SLOTS = {}
if os.path.exists("tools/door_slots.json"):
    with open("tools/door_slots.json") as f:
        DOOR_SLOTS = json.load(f)
ROOF_FRONTS = {}
if os.path.exists("tools/roof_fronts.json"):
    with open("tools/roof_fronts.json") as f:
        ROOF_FRONTS = json.load(f)

def doors_for(out):
    return DOOR_SLOTS.get(out, [])

def windows_for(out, im, legacy_limit=None):
    if out in WINDOW_SLOTS:
        return WINDOW_SLOTS[out]
    detected = detect_windows(im)
    if legacy_limit is not None:
        detected = detected[:legacy_limit]
    return [{"nx": round(x, 3), "ny": round(y, 3)} for x, y in detected]

def detect_windows(im):
    """Return [(nx, ny)] normalized (0..1 of trimmed sprite, from top) window-slot hints."""
    im2 = im.copy(); im2.thumbnail((220, 320))
    a = np.array(im2.convert("RGB")).astype(int)
    h, w = a.shape[:2]
    gray = a.mean(axis=2)
    x0, x1 = int(w*0.08), int(w*0.92)
    y0 = int(h*0.3)
    darkish = (gray[:, x0:x1] < 110) & (gray[:, x0:x1] > 25)
    med = statistics.median(darkish.sum(axis=1)) + 1
    bands = []
    last = -10
    for y in range(y0, int(h*0.97)):
        if darkish[y].sum() > max(6, med*1.3):
            if bands and y - last <= 5:
                bands[-1].append(y)
            else:
                bands.append([y])
            last = y
    bands = [b for b in bands if len(b) >= 3][:4]
    slots = []
    for b in bands:
        band = darkish[b[0]:b[-1]+1]
        colmean = band.mean(axis=0)
        th = colmean.mean() + colmean.std() * 0.4
        runs = []
        run = []
        for x, v in enumerate(colmean):
            if v > th: run.append(x)
            else:
                if len(run) >= 4: runs.append(run)
                run = []
        if len(run) >= 4: runs.append(run)
        runs.sort(key=len, reverse=True)
        for r in runs[:2]:
            cx = int(np.mean(r)) + x0
            cy = int((b[0] + b[-1]) / 2)
            slots.append((round(cx / w, 3), round(cy / h, 3)))
    return slots

# ---- 2. Buildings: master sheets are complete buildings -> trim & save ----
BUILDINGS = [
    "PHC_Beige_Master", "PHC_Green_Master", "PHC_Green_Master_2",
    "PHC_BrownLight_Master_1", "PHC_BrownLight_Master_2", "PHC_BrownLight_Master_3",
    "PHC_BrownOld_Master_1", "PHC_BrownOld_Master_2", "PHC_BrownOld_Master_3",
    "PHC_OldPinkHotel_Master_1", "PHC_OldPinkHotel_Master_2", "PHC_OldPinkHotel_Master_3",
    "PHC_PinkHotel_Master", "PHC_Office_Building_1_Master", "PHC_Office_Building_2_Master_1",
    "PHC_Office_Building_2_Master_2", "PHC_Office_Building_3_Master", "PHC_Office_Building_4_Master",
    "PHC_Office_GrandHotel_Master", "PHC_LittleCafe_Master_1", "PHC_LittleCafe_Master_2",
    "PHC_Motel_Oasis_Master",
]
for name in BUILDINGS:
    p = f"{SRC}/city/{name}.png"
    if not os.path.exists(p):
        print("skip missing", name); continue
    im = trim(Image.open(p).convert("RGBA"))
    out = name.replace("PHC_", "").lower()
    im.save(f"{OUT}/city/{out}.png")
    manifest["buildings"].append({"file": f"assets/city/{out}.png", "w": im.width, "h": im.height,
                                  "windows": windows_for(out, im), "doors": doors_for(out), "roofFrontY": ROOF_FRONTS.get(out)})


# ---- 2b. Low-rise shop buildings ("Base" series are whole small buildings) ----
SMALLS = [
    "Beige_Building_Base_1", "Beige_Building_Base_2", "Beige_Building_Base_3", "Beige_Building_Base_5",
    "Green_Building_Base_1", "Green_Building_Base_2", "Green_Building_Base_3",
    "BrownOld_Building_Base_1", "BrownLight_Building_Base_1",
    "Office_Building_1_Base_1", "Office_Building_2_Base_1", "GrandHotel_Base_1",
    "OldPinkHotel_Base_1", "Pink_Hotel_Base_1", "PHC_Motel_Oasis_Base_2",
]
manifest["smallBuildings"] = []
for name in SMALLS:
    p = f"{SRC}/city/{name}.png"
    if not os.path.exists(p):
        print("skip missing small", name); continue
    im = trim(Image.open(p).convert("RGBA"))
    out = name.replace("PHC_", "").replace("_Building_Base", "_Shop").replace("_Base", "_Shop").lower()
    im.save(f"{OUT}/city/{out}.png")
    manifest["smallBuildings"].append({"file": f"assets/city/{out}.png", "w": im.width, "h": im.height,
                                  "windows": windows_for(out, im, legacy_limit=2), "doors": doors_for(out), "roofFrontY": ROOF_FRONTS.get(out)})

# ---- 3. Props: small standalone sprites (trim only) ----
PROPS = ["Tree_1", "Street_Light_1", "Street_Light_2", "Hydrant_1", "Bench_Wooden",
         "Bench_Concrete", "Wheelie_Bin_1A", "Public_Bin_1", "Dumpster_1", "Billboard_1",
         "Billboard_2", "Palm_1", "Traffic_Light_1", "Carton_Box_1", "Water_Tank_1",
         "AC_1", "Traffic_Cone_1", "Fence_Parking", "Parking_Meter_1"]
for name in PROPS:
    p = f"{SRC}/city/{name}.png"
    if os.path.exists(p):
        im = trim(Image.open(p).convert("RGBA"))
        im.save(f"{OUT}/city/p_{name.lower()}.png")
        manifest["props"].append({"file": f"assets/city/p_{name.lower()}.png",
                                  "w": im.width, "h": im.height, "name": name})

# ---- 4. Cars: whole sheets copied as RGBA; runtime slices a grid ----
CARS = {  # name -> cell size (sheet is 4 cols x 16 rows)
    "PixelWheels_Ferrari_Red": 100, "PixelWheels_Ferrari_Yellow": 100, "PixelWheels_Ferrari_Green": 100,
    "PixelWheels_Dodge_Red": 100, "PixelWheels_Dodge_Blue": 100, "PixelWheels_Porsche_Red": 100,
    "PixelWheels_Taxi": 128, "PixelWheels_PoliceCar": 100, "PixelWheels_PoliceCar_Lights": 100,
    "PixelWheels_Ambulance": 128, "PixelWheels_OldVan": 128, "PixelWheels_IceCreamVan": 128,
    "PixelWheels_PickUp": 128,
}
for name, cell in CARS.items():
    p = f"{SRC}/cars/{name}.png"
    if not os.path.exists(p):
        print("skip car", name); continue
    im = Image.open(p).convert("RGBA")
    im.save(f"{OUT}/cars/{name}.png")
    manifest["cars"][name] = {"file": f"assets/cars/{name}.png", "cell": cell,
                              "cols": im.width // cell, "rows": im.height // cell}

# ---- 5. Characters: PHC Tony Rico sheets: 8 rows = directions, N cols = frames ----
CHARS = {"Idle": None, "Walk": None, "Run": None, "Die": None, "Action": None}
FRAME_W, FRAME_H = 56, 40  # normalized canvas per frame
for anim in CHARS:
    p = f"{SRC}/characters/PHC_Character_TR_{anim}.png"
    im = Image.open(p).convert("RGBA")
    a = im.getchannel("A")
    W, H = im.size
    nrows = 8
    fh = H // nrows
    frames_out = []
    counts = {}
    for r in range(nrows):
        band = a.crop((0, r * fh, W, (r + 1) * fh))
        a_np = np.array(band) > 0  # fh x W alpha
        cols_used = a_np.any(axis=0)
        runs = []
        s = None
        for c in range(W):
            if cols_used[c] and s is None: s = c
            if not cols_used[c] and s is not None:
                runs.append((s, c)); s = None
        if s is not None: runs.append((s, W))
        # merge runs separated by <3px (antialiasing gaps)
        merged = []
        for st, en in runs:
            if merged and st - merged[-1][1] < 3:
                merged[-1] = (merged[-1][0], en)
            else:
                merged.append((st, en))
        for st, en in merged:
            fr = im.crop((st, r * fh, en, (r + 1) * fh))
            canvas = Image.new("RGBA", (FRAME_W, FRAME_H), (0, 0, 0, 0))
            fx = (FRAME_W - fr.width) // 2
            fy = FRAME_H - fr.height  # feet on bottom
            canvas.alpha_composite(fr, (max(0, fx), max(0, fy)))
            ridx = sum(counts_in_row[:r]) if False else None
            idx = r * 100 + len([f for f in frames_out if f.startswith(f"{anim.lower()}_{r}_")])
            canvas.save(f"{OUT}/chars/{anim.lower()}_{r}_f{len([f for f in frames_out if f.startswith(f'{anim.lower()}_{r}_')])}.png")
            frames_out.append(f"{anim.lower()}_{r}_f{len([f for f in frames_out if f.startswith(f'{anim.lower()}_{r}_')])-1}.png")
    counts = {}
    for f in frames_out:
        d = f.split("_")[1]
        counts[d] = counts.get(d, 0) + 1
    print(anim, "frames per direction:", counts)
    manifest["chars"][anim] = {"dir": f"assets/chars/", "rows": 8, "frame_w": FRAME_W, "frame_h": FRAME_H,
                               "frames_per_dir": counts}

# ---- 6. PixelLab civilians: remove edge residue, keep the figure, foot-trim ----
# Raw generations live in assets-src; these are deterministic generated outputs.
def largest_alpha_component(im):
    alpha = np.array(im.getchannel("A")) > 16
    h, w = alpha.shape
    seen = np.zeros_like(alpha, dtype=bool)
    components = []
    for y in range(h):
        for x in range(w):
            if not alpha[y, x] or seen[y, x]:
                continue
            stack = [(y, x)]
            seen[y, x] = True
            points = []
            while stack:
                yy, xx = stack.pop()
                points.append((yy, xx))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        ny, nx = yy + dy, xx + dx
                        if 0 <= ny < h and 0 <= nx < w and alpha[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = True
                            stack.append((ny, nx))
            components.append(points)
    if not components:
        return im
    keep = max(components, key=len)
    mask = np.zeros_like(alpha, dtype=bool)
    for y, x in keep:
        mask[y, x] = True
    rgba = np.array(im)
    rgba[~mask] = (0, 0, 0, 0)
    return Image.fromarray(rgba, "RGBA")

pix_src = f"{SRC}/pixellab"
pix_out = f"{OUT}/civilians/pixellab"
os.makedirs(pix_out, exist_ok=True)
for stale in os.listdir(pix_out):
    if stale.endswith(".png"):
        os.remove(f"{pix_out}/{stale}")
pix_manifest = []
if os.path.isdir(pix_src):
    for filename in sorted(os.listdir(pix_src)):
        if not filename.endswith(".png"):
            continue
        im = Image.open(f"{pix_src}/{filename}").convert("RGBA")
        # Pixen's tiny-canvas generator can leave colored residue on the outer
        # four columns; none of these centered figures legitimately reach it.
        rgba = np.array(im)
        rgba[:, :4] = (0, 0, 0, 0)
        rgba[:, -4:] = (0, 0, 0, 0)
        im = largest_alpha_component(Image.fromarray(rgba, "RGBA"))
        bbox = im.getchannel("A").getbbox()
        if bbox:
            im = im.crop(bbox)
        im.save(f"{pix_out}/{filename}")
        pix_manifest.append(filename)
with open(f"{pix_out}/manifest.json", "w") as f:
    json.dump(pix_manifest, f, indent=1)
    f.write("\n")

# PixelLab north-east rotation is GROM's chest-toward-wall climbing pose.
grom_back_src = f"{SRC}/pixellab/grom/back.png"
if os.path.exists(grom_back_src):
    grom_back = largest_alpha_component(Image.open(grom_back_src).convert("RGBA"))
    grom_back.save(f"{OUT}/monsters/grom_back.png")

with open("js/assets-manifest.js", "w") as f:
    f.write("// AUTO-GENERATED by tools/prep_assets.py — do not edit\n")
    f.write("window.ASSET_MANIFEST = " + json.dumps(manifest, indent=1) + ";\n")
print("manifest written; buildings:", len(manifest["buildings"]), "props:", len(manifest["props"]),
      "cars:", len(manifest["cars"]))
