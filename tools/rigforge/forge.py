#!/usr/bin/env python3
"""rigforge — programmatic rigging + motion (sprite-rig-forge forge core).

Contract (locked):
- Canvas px, y-down; R(theta) positive = visually clockwise.
- Bones: base = [x, y] ABSOLUTE for parentless bones; [ox, oy] = parent-LOCAL
  offset (rotates with the parent) for parented bones.
- rest angle: ABSOLUTE for parentless bones; PARENT-RELATIVE for parented.
- world angle_i = parentWorldAngle + rest_i; world pos_i = parentWorldPos
    + R(parentWorldAngle) * offset_i
- Track keyframes are REST-CHAIN-RELATIVE deltas: x/y = world - restChainPos,
  rot = world - restChainAngle (wrapped to +/- pi). The consumer (js/bones.js)
  composes parent chains live and adds these deltas.
"""
import json, math, os, sys
import yaml

def load_character(path):
    return (yaml.safe_load(open(os.path.join(path, "rig.yaml"))),
            yaml.safe_load(open(os.path.join(path, "motion.yaml"))))

def sample_channel(channel, frame, end, with_delta=True):
    if not with_delta: return 0.0
    delta = 0.0
    ph = (2 * math.pi * (frame % end)) / end
    for h in channel.get("harmonics", []):
        delta += h["amp"] * math.sin(h["k"] * ph + h["phase"])
    return delta

def eval_pose(rig, motion, frame, with_delta=True):
    world = {}
    for b in rig["bones"]:
        name = b["name"]; parent = b.get("parent")
        delta = sample_channel(motion.get("channels", {}).get(name, {}), frame,
                               motion.get("end", 60), with_delta)
        if parent is None:
            wx, wy = b["base"]; wa = b["rest"] + delta
        else:
            p = world[parent]
            ca, sa = math.cos(p["angle"]), math.sin(p["angle"])
            wx = p["x"] + b["offset"][0]*ca - b["offset"][1]*sa
            wy = p["y"] + b["offset"][0]*sa + b["offset"][1]*ca
            wa = p["angle"] + b["rest"] + delta
        L = b["length"]
        world[name] = {"name": name, "x": wx, "y": wy, "angle": wa, "len": L,
                       "tip": [wx + math.cos(wa)*L, wy + math.sin(wa)*L]}
    return world

def bake(rig, motion, out_path):
    end = int(motion.get("end", 60)); fps = int(motion.get("fps", 24))
    rest_world = eval_pose(rig, motion, 0, with_delta=False)
    tracks = {}
    for b in rig["bones"]:
        track = []
        for f in range(0, end * 5 + 1, 1):  # dense: linear interp error < 0.5px at joints   # export 5 loops of the looping clip
            # Track deltas are the bone's OWN channel output — the consumer's
            # FK composes ancestor transforms, so world-derived positional
            # deltas would double-count ancestor rotation.
            ch = motion.get("channels", {}).get(b["name"], {})
            drot = sample_channel(ch, f, motion.get("end", 60), True)
            dx = sample_channel(ch.get("x", {}), f, motion.get("end", 60), True) if isinstance(ch.get("x"), dict) else 0
            dy = sample_channel(ch.get("y", {}), f, motion.get("end", 60), True) if isinstance(ch.get("y"), dict) else 0
            track.append({"frame": f, "rot": round(drot, 6), "x": round(dx, 6),
                          "y": round(dy, 6), "interp": "linear"})
        tracks[b["name"]] = track
    anim_name = motion.get("clip", motion.get("name", "clip"))
    export = {
        "format": "animation_tool", "version": 1,
        "units": {"angle": "radians", "position": "pixels", "time": "frames"},
        "bones": [{"name": b["name"], "parent": b.get("parent"), "length": b["length"],
                   "x": (b["base"][0] if b.get("parent") is None else b["offset"][0]),
                   "y": (b["base"][1] if b.get("parent") is None else b["offset"][1]),
                   "rotation": b["rest"],
                   "connected": b.get("parent") is not None} for b in rig["bones"]],
        "parts": [],
        "animations": {anim_name: {"fps": fps, "end": end, "duration": round(end/fps, 4),
                                   "loop": motion.get("loop", True), "baked": True,
                                   "bones": tracks}},
    }
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    json.dump(export, open(out_path, "w"), indent=1)
    return export

if __name__ == "__main__":
    cmd = sys.argv[1]; char = sys.argv[2] if len(sys.argv) > 2 else "."
    if cmd == "animate":
        rig, motion = load_character(char)
        outp = os.path.join(char, "build", "rig.json")
        export = bake(rig, motion, outp)
        print("baked:", outp, "| bones:", len(export["bones"]),
              "| clips:", list(export["animations"].keys()), "| frames/track:", {n: len(t) for c in export["animations"].values() for n, t in c["bones"].items()})
    elif cmd == "expected":
        rig, motion = load_character(char)
        out = {}
        for f in [int(a) for a in sys.argv[3:]]:
            w = eval_pose(rig, motion, f % 60)
            out[f] = {n: {"tip": [round(v, 6) for v in w[n]["tip"]],
                          "angle": round(w[n]["angle"], 6)} for n in w}
        print(json.dumps(out))
    else:
        print("usage: forge.py animate|expected <char_dir> [frames...]")
