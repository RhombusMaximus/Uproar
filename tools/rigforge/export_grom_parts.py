#!/usr/bin/env python3
"""Export the Astra-approved GROM v14 part cut as runtime sprite layers.

Inputs are versioned under tools/rigforge/character/grom/. Outputs are full
320x320 canvases so the browser can rotate each layer about its manifest pivot
without additional trimming/anchor arithmetic.
"""
from pathlib import Path
import json
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
HERE = ROOT / 'tools/rigforge/character/grom'
OUT = ROOT / 'assets/monsters/parts'
NAMES = ['head_jaw', 'torso', 'arm_front', 'arm_back', 'leg_front', 'leg_back']
DRAW = ['tail', 'leg_back', 'arm_back', 'torso', 'leg_front', 'arm_front', 'head_jaw']
PIVOTS = {
    'tail': [214, 224],
    'head_jaw': [160, 120], 'torso': [175, 170],
    'arm_front': [130, 165], 'arm_back': [235, 165],
    'leg_front': [160, 238], 'leg_back': [238, 230],
}
BONE = {
    'tail': 'Tail 1',
    'head_jaw': 'Neck', 'torso': 'Root', 'arm_front': 'Arm L',
    'arm_back': 'Arm R', 'leg_front': 'Leg L1', 'leg_back': 'Leg R1',
}

def main():
    master = np.array(Image.open(HERE / 'grom_cleaned_v2.png').convert('RGBA'))
    socket = np.array(Image.open(HERE / 'socket_v14.png').convert('RGBA'))
    tail_source = np.array(Image.open(HERE / 'tail_source.png').convert('RGBA'))
    tail_mask_image = Image.new('L', (320, 320), 0)
    ImageDraw.Draw(tail_mask_image).polygon([
        (207, 226), (225, 204), (246, 192), (260, 178),
        (262, 151), (260, 139), (269, 124), (277, 122),
        (275, 142), (280, 157), (278, 176), (274, 188),
        (287, 198), (293, 211), (288, 225), (272, 237),
        (249, 245), (224, 246), (207, 239),
    ], fill=255)
    tail_mask = np.array(tail_mask_image) > 0
    masks = np.load(HERE / 'part_masks_v14.npy')
    OUT.mkdir(parents=True, exist_ok=True)
    layers = []
    for name in ['backing'] + DRAW:
        source = socket if name == 'backing' else tail_source if name == 'tail' else master
        selected = masks[0] if name == 'backing' else tail_mask if name == 'tail' else masks[1 + NAMES.index(name)]
        canvas = np.zeros_like(master)
        canvas[selected] = source[selected]
        filename = name + '.png'
        Image.fromarray(canvas).save(OUT / filename)
        layers.append({
            'name': name, 'file': 'assets/monsters/parts/' + filename,
            'bone': None if name == 'backing' else BONE[name],
            'pivot': None if name == 'backing' else PIVOTS[name],
        })
    manifest = {
        'version': 15, 'width': 320, 'height': 320,
        'draw_order': ['backing'] + DRAW, 'layers': layers,
        'neutral_source': 'grom_cleaned_v2.png',
        'tail_source': 'tail_source.png (candidate 3)',
        'base_astra_verdict': 'PASS for v14 body cut (docs/grom-part-cut.md)',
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
          f'({added} backing + tail pixels added).')

if __name__ == '__main__':
    main()
