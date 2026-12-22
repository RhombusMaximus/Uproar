# GROM articulated part-cut — v15

Astra verdict: **PASS** for the underlying v14 body cut (round 7, 2026-12-14).
V15 adds a separately masked candidate-3 tail behind that approved body.

The cleaned body master is `tools/rigforge/character/grom/grom_cleaned_v2.png`.
Eight runtime layers live in `assets/monsters/parts/`: seven moving parts plus a
static, green-torso socket backing. The tail comes from `tail_source.png`, uses
`Tail 1`, and has its own rear-of-body pivot. No neutral hand, forearm, foot,
head, or tail artwork is retained in the backing. Socket paint is a separate
texture, so it cannot mutate the moving masters.

Acceptance evidence:

- Dense isolated, combined, and asymmetric intermediate sweeps: zero proximal
  holes and zero torso holes after the final sealing pass.
- The round-6 failure (viewer-right armpit tears outside the neutral silhouette)
  was fixed by extending the socket through the full proximal joint zone.
- Export preserves every original visible texel. It adds approved proximal
  backing pixels outside the old silhouette plus the separate tail silhouette.
- V15 live browser test: all four clips and all eight layers loaded; natural
  walking, punch, kick, real building collapse, natural facade climbing, and
  jump-off completed with zero console/page errors. Climb and fall both drew
  only articulated layers, including the tail; neither used `anim_climb.png`
  or `gator.png`.

Rebuild the runtime textures and manifest:

```bash
python3 tools/rigforge/export_grom_parts.py
```

The browser consumes the existing forge clips directly. `js/game.js` maps Tail 1,
Neck, Root, Arm L/R, and Leg L1/R1 to their approved pivots; no editor round-trip
is required. Track lookup supports both dense per-frame and legacy two-frame
exports by matching each entry's actual `frame`. The original whole-sprite pose
frames remain as loading fallbacks only.
