#!/usr/bin/env python3
"""Cut a civilian turnaround master into front/back views + head/body parts,
and emit a Skeletor project JSON with the shared 5-bone humanoid rig.
Usage: civ_project.py <master.png> <name> [out_dir=/tmp/civ-rigs]"""
import sys, json, os, base64, io
from PIL import Image
import numpy as np

def split_views(img):
    a = np.array(img)
    al = a[:, :, 3].astype(int)
    cs = np.convolve(al.sum(axis=0), np.ones(7) / 7, mode='same')
    nz = np.where(al.sum(axis=0) > 200)[0]
    if len(nz) == 0: return []
    runs = []
    x = nz.min()
    while x <= nz.max():
        if al[:, x].sum() > 200:
            x2 = x
            while x2 <= nz.max() and (al[:, x2].sum() > 200 or al[:, x2:x2+25].sum(axis=0).max() > 200): x2 += 1
            runs.append((x, min(x2, nz.max()))); x = x2 + 20
        else: x += 1
    views = []
    for r in runs:
        c = img.crop((max(0, r[0]-2), 0, min(img.width, r[1]+2), img.height))
        c = c.crop(c.getbbox())
        if c.width > 40 and c.height > 100: views.append(c)
    return views

def cut_parts(view):
    W, H = view.size
    SPLIT = int(H * 0.34)
    head = view.crop((0, 0, W, SPLIT + int(H*0.04)))
    body = view.crop((0, SPLIT - int(H*0.01), W, H))
    return head, body, SPLIT

def to_dataurl(im):
    buf = io.BytesIO(); im.save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()

def project(name, front, back):
    W, H = front.size
    SPLIT = int(H * 0.34)
    head = front.crop((0, 0, W, SPLIT + int(H*0.04)))
    body = front.crop((0, SPLIT - int(H*0.01), W, H))
    # y-down canvas px, sheet top-left at (-W/2, -H/2)
    hipsY = -H/2 + int(H * 0.58)
    neckY = -H/2 + SPLIT
    bones = [
        {"id":"bone-1","name":"Hips","hidden":False,"parent":None,"children":[],"connected":True,"baseX":0,"baseY":hipsY,"offX":0,"offY":0,"rel":1.5708,"length":int(H*0.06),"poseRel":0,"poseX":0,"poseY":0},
        {"id":"bone-2","name":"Torso","hidden":False,"parent":"bone-1","children":["bone-3"],"connected":True,"baseX":0,"baseY":neckY,"offX":0,"offY":0,"rel":-1.5708,"length":int(hipsY-neckY),"poseRel":0,"poseX":0,"poseY":0},
        {"id":"bone-3","name":"Head","hidden":False,"parent":"bone-2","children":[],"connected":True,"baseX":0,"baseY":neckY-int(H*0.02),"offX":0,"offY":0,"rel":-1.5708,"length":int(H*0.16),"poseRel":0,"poseX":0,"poseY":0},
        {"id":"bone-4","name":"Leg L","hidden":False,"parent":"bone-1","children":[],"connected":True,"baseX":-2,"baseY":hipsY+2,"offX":0,"offY":0,"rel":1.53,"length":int(H*0.30),"poseRel":0,"poseX":0,"poseY":0},
        {"id":"bone-5","name":"Leg R","hidden":False,"parent":"bone-1","children":[],"connected":True,"baseX":2,"baseY":hipsY+2,"offX":0,"offY":0,"rel":1.51,"length":int(H*0.30),"poseRel":0,"poseX":0,"poseY":0},
    ]
    head_c = (-W/2 + W/2, -H/2 + head.height/2)
    body_c = (0, -H/2 + body.height/2 + (H - body.height) - 0)
    body_c = (0, -H/2 + (SPLIT - int(H*0.01) + H) / 2)
    parts = [
        {"kind":"sprite","id":"rect-1","name":name+"_body","hidden":False,"parentBone":"bone-1","x":body_c[0],"y":body_c[1],"rot":0,"scaleX":1,"scaleY":1,"pivotX":0.5,"pivotY":0.5,"color":16777215,"texture":name+"_body.png","width":body.width,"height":body.height,"dataURL":to_dataurl(body)},
        {"kind":"sprite","id":"rect-2","name":name+"_head","hidden":False,"parentBone":"bone-3","x":head_c[0],"y":head_c[1],"rot":0,"scaleX":1,"scaleY":1,"pivotX":0.5,"pivotY":0.5,"color":16777215,"texture":name+"_head.png","width":head.width,"height":head.height,"dataURL":to_dataurl(head)},
    ]
    d = {
        "format": "animation_tool_project", "version": 1,
        "savedAt": "2026-12-13T21:00:00Z", "mode": "setup",
        "order": [b["id"] for b in bones] + ["rect-1", "rect-2"],
        "bones": bones, "parts": parts,
        "anim": {"currentName": "idle", "animations": {"idle": {"fps": 24, "end": 60, "loop": True, "tracks": {}}}},
        "ik": [], "textures": {name+"_body.png": parts[0]["dataURL"], name+"_head.png": parts[1]["dataURL"]},
    }
    return d, back

if __name__ == "__main__":
    master, name = sys.argv[1], sys.argv[2]
    outdir = sys.argv[3] if len(sys.argv) > 3 else "/tmp/civ-rigs"
    os.makedirs(outdir, exist_ok=True)
    img = Image.open(master).convert("RGBA")
    v1 = split_views(img)
    if not v1:
        print(name, "NO VIEWS"); sys.exit(1)
    front = v1[0]
    back = v1[1] if len(v1) > 1 else None
    d, back = project(name, front, back)
    # save assets
    front.save(f"{outdir}/{name}_front.png", optimize=True)
    if back: back.save(f"{outdir}/{name}_back.png", optimize=True)
    head, body, _ = cut_parts(front)
    json.dump(d, open(f"{outdir}/{name}_rig.json", "w"), indent=1)
    print(name, "| views:", len(v1), "| front", front.size, "| rig KB:", os.path.getsize(f"{outdir}/{name}_rig.json")//1024)
