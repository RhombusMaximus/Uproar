# GROM articulated part-cut — v14

Astra verdict: **PASS** (round 7, 2026-12-14).

The cleaned master is `tools/rigforge/character/grom/grom_cleaned_v2.png`.
Seven runtime layers live in `assets/monsters/parts/`: six moving parts plus a
static, green-torso socket backing. No neutral hand, forearm, foot, or head
artwork is retained in the backing. Socket paint is a separate texture, so it
cannot mutate the moving masters.

Acceptance evidence:

- Dense isolated, combined, and asymmetric intermediate sweeps: zero proximal
  holes and zero torso holes after the final sealing pass.
- The round-6 failure (viewer-right armpit tears outside the neutral silhouette)
  was fixed by extending the socket through the full proximal joint zone.
- Export preserves every original visible texel. It adds 901 approved proximal
  backing pixels outside the old silhouette to keep extreme poses closed.
- Live browser test: all four clips and all seven layers loaded; natural walking,
  punch, kick, a real building collapse, and post-collapse movement completed
  with zero console/page errors.

Rebuild the runtime textures and manifest:

```bash
python3 tools/rigforge/export_grom_parts.py
```

The browser consumes the existing forge clips directly. `js/game.js` maps Neck,
Root, Arm L/R, and Leg L1/R1 to their approved pivots; no editor round-trip is
required. The original whole-sprite pose frames remain as a loading fallback.
