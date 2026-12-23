# Pancake collapse (bottom-up band crush)

Buildings no longer "squash and sink" on death. `standing → collapsing →
rubble` is now a real structural failure sequence, implemented per Astra's
approved design. The math lives in `js/collapse.js` (`window.UproarCollapse`,
pure and dependency-free; `tools/test_collapse.js` validates it).

## Snapshot and slicing

At `collapseBuilding()` the building's current appearance is cached **once**
into an offscreen canvas: base sprite + existing cracks + climb-punch holes +
frozen windows/doors (occupancy, fire and sash animation freeze at collapse
start). The monster, hit flashes, health bar and ground shadow are never
baked in, and normal facade overlays stop being drawn on top afterward —
damage travels with its band.

The snapshot is sliced using per-type roof geometry (`roofFrontY`, the same
measured landmark used by climbing, see `docs/roof-and-climb.md`):

- **Roof cap** — everything above the front roof corner. Rigid, never scaled.
- **Facade bands** — 3–6 horizontal screen-space slices (not architectural
  floors) with **shared, rounded** destination boundaries and
  `imageSmoothingEnabled = false`, so no bright seams.
- No widening: destination width is always the full snapshot width. The
  ground anchor (the footprint's SE vertex) never moves.

## Timeline (real seconds — `collapseAge += dt`, no hidden `*1.4`)

| Time | What happens |
|---|---|
| 0.00–0.10 | Anticipation: 2px jolt, 4 grit chips at the base. |
| 0.10–0.52 | Bottom-up band crush. Band `i` starts at `0.10 + 0.30·i/(n−1)` and crushes over 0.12s (smoothstep) from its original height to a 1–2px residue. Everything above translates downward rigidly and unscaled. Horizontal jitter is one shared 0–2px stack jolt (2px at band failure onset), never per-band stair-stepping. |
| 0.52–0.70 | Roof burial: the unscaled cap translates down behind the rubble crest with accelerating `u²` motion; 4–8 roof-colored fragments detach. **0.62** — final impact: strongest dust burst along the front edges, 6px shake decaying ~0.2s. |
| 0.70–0.95 | Building image gone. Debris lands; dust skirt expands and thins. Rubble has been progressively revealed since ~0.18 and is fully present before impact. |
| 0.95–1.30 | Dust dissipates. Footprint is walkable rubble from 0.70. |
| >1.30 | Only rubble remains. |

Screen shake: a 2–3px onset jolt at trigger and a 5–7px final-impact jolt —
never full strength throughout.

## Dust and debris budgets

Dust is pre-rendered into 5 tiny pixel-cluster stamps (three flat shades,
stepped silhouette, no gradients/blur), drawn at 3 discrete sizes growing from
6–10px to 16–28px over a 0.35–0.65s life at alpha 0.55–0.75. Emission sites:
the active crush-front boundary, the ground skirt at the two visible front
edges, and the final-impact burst — never a roof-center smoke column.

Debris chips are 2×2 grit / 3×4 wall chips / occasional 5×3 roof fragments in
palette colors sampled from the building's own snapshot pixels, with a tiny
ballistic model (25–65px/s ground speed, 45–90px/s up, gravity 300–450px/s²,
one weak bounce) and elevation kept separate from ground position so they land
correctly in iso space. A whole collapse emits roughly 40–50 particles spread
across the event — never one 40-square burst at t=0.

Global caps: **160 live dust, 120 live fragments**; when saturated, cosmetic
emissions are suppressed (the band animation, rubble and a small front skirt
keep running). Dust/chips join the existing painter queue at their ground
positions, so front-edge dust correctly occludes the rubble and rear dust
hides behind the building. The collapsing building stays registered at its
original footprint depth.

## Rubble

Generated once at collapse start: 12–20 angular chunks over the projected
footprint diamond, 8–14px high, facade/roof palette colors, a dark front
contact edge — no smooth ellipse. Revealed from ~0.18s, fully present before
the final impact.

## Interaction rules

- **Trigger**: +500 once, further damage/score on that building disabled;
  collapse cannot be re-triggered.
- **Footprint**: blocks ordinary ground movement until 0.70s, then becomes
  walkable rubble.
- **Monster on the roof**: rides it down. The attachment offset is preserved
  and support height follows the same band-stack displacement as the drawn
  roof; the monster is released into the normal fall state at 0.52s and lands
  on the rubble. `RIDE IT DOWN!` fires once. SPACE jumps away early — riding
  is a choice, not an animation lock. Climbers/top-out on the collapsing
  building drop with it into the fall state immediately.
- **Punching mid-collapse**: the animation connects (3–5 chips + a hit
  accent) but no HP, score, timer restart or burst.
- **Ped/car crush hazard**: active 0.18–0.70 using world-space footprint
  intersection; each entity is crushed once. Pedestrians keep their normal
  squish scoring; crushed cars award +100.

## Verification

`tools/test_collapse.js` checks the band math deterministically: staggered
starts, smoothstep crush, monotonic heights toward residue, rigid unscaled
upper mass, shared rounded boundaries, jitter bounds, roof-cap burial curve
and the timeline constants.
