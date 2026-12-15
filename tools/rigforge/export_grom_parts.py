#!/usr/bin/env python3
"""Export the Astra-approved GROM v14 part cut as runtime sprite layers.

Inputs are versioned under tools/rigforge/character/grom/. Outputs are full
320x320 canvases so the browser can rotate each layer about its manifest pivot
without additional trimming/anchor arithmetic.
"""
from pathlib import Path
import json
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
HERE = ROOT / 'tools/rigforge/character/grom'
OUT = ROOT / 'assets/monsters/parts'
NAMES = ['head_jaw', 'torso', 'arm_front', 'arm_back', 'leg_front', 'leg_back']
DRAW = ['leg_back', 'arm_back', 'torso', 'leg_front', 'arm_front', 'head_jaw']
PIVOTS = {
    'head_jaw': [160, 120], 'torso': [175, 170],
    'arm_front': [130, 165], 'arm_back': [235, 165],
    'leg_front': [160, 238], 'leg_back': [238, 230],
}
BONE = {
    'head_jaw': 'Neck', 'torso': 'Root', 'arm_front': 'Arm L',
    'arm_back': 'Arm R', 'leg_front': 'Leg L1', 'leg_back': 'Leg R1',
}

def main():
    master = np.array(Image.open(HERE / 'grom_cleaned_v2.png').convert('RGBA'))
    socket = np.array(Image.open(HERE / 'socket_v14.png').convert('RGBA'))
    masks = np.load(HERE / 'part_masks_v14.npy')
    OUT.mkdir(parents=True, exist_ok=True)
    layers = []
    for name in ['backing'] + DRAW:
        idx = 0 if name == 'backing' else 1 + NAMES.index(name)
        source = socket if name == 'backing' else master
        canvas = np.zeros_like(master)
        canvas[masks[idx]] = source[masks[idx]]
        filename = name + '.png'
        Image.fromarray(canvas).save(OUT / filename)
        layers.append({
            'name': name, 'file': 'assets/monsters/parts/' + filename,
            'bone': None if name == 'backing' else BONE[name],
            'pivot': None if name == 'backing' else PIVOTS[name],
        })
    manifest = {
        'version': 14, 'width': 320, 'height': 320,
        'draw_order': ['backing'] + DRAW, 'layers': layers,
        'neutral_source': 'grom_cleaned_v2.png',
        'astra_verdict': 'PASS (docs/grom-part-cut.md)',
    }
    (OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    composite = np.zeros_like(master)
    for layer in layers:
        part = np.array(Image.open(ROOT / layer['file']).convert('RGBA'))
        sel = part[..., 3] > 0
        composite[sel] = part[sel]
    # Every original visible texel must survive unchanged. The approved socket
    # adds backing outside the old silhouette to seal extreme-pose armpits.
    original = master[..., 3] > 0
    missing = int(((composite[..., 3] == 0) & original).sum())
    changed = int((np.any(composite != master, axis=2) & original &
                   (composite[..., 3] > 0)).sum())
    added = int(((composite[..., 3] > 0) & ~original).sum())
    if missing or changed:
        raise SystemExit(f'Neutral master mismatch: {missing} missing, {changed} changed')
    print(f'Exported {len(layers)} layers; all original texels preserved '
          f'({added} approved proximal socket pixels added).')

if __name__ == '__main__':
    main()
