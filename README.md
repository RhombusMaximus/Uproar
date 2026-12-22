# UPROAR — MVP

Rampage-style isometric monster-crushes-city browser game. Plain HTML/JS/canvas,
no build step, no frameworks. Sprites come from `assets-src/` (PixelWheels cars,
PHC Tony Rico pedestrians, PHC isometric city tiles), pre-sliced by
`tools/prep_assets.py` into `assets/` + `js/assets-manifest.js`.

## Run

```
python3 -m http.server 8899
# open http://localhost:8899/
```

Opening `index.html` directly from disk also works. File mode uses static sprite fallbacks; serve over HTTP/HTTPS for the articulated GROM clips and full civilian-variant set.

Play the hosted build at **https://rhombusmaximus.github.io/Uproar/**.

## Controls

- **WASD / arrows** — walk (8-direction facing follows movement)
- **Z / J** — punch · **X / K** — kick (stronger)
- **SPACE (hold)** — move into a building to climb it; on roof: jump off. On the roof, punch (Z) damages the building below.
- **E** — grab nearest car → throw it as a projectile · or **eat** a nearby pedestrian
- **H** — help/pause · **M** — mute/unmute · **R** — restart
- Each 90-second block has a building quota and rising police pressure. Win the city by destroying **60%** of its buildings. Police hurt GROM when close; punching the cruiser destroys it (+1000).

## Scoring

destruction damage per hit · collapse +500 · punch-smash pedestrians +150 · squish +100 · eat +300 · police cruiser +1000.

## Layout

- `index.html` — page, overlay/HUD styles
- `js/assets.js` — image loader (reads generated manifest)
- `js/iso.js` — shared isometric projection, inverse projection, movement, and facing math
- `js/civanim.js` — cut-civilian shadows and two-frame walking animation
- `js/game.js` — renderer, entity sim, particles, HUD, title/won/over screens
- `js/assets-manifest.js` — generated asset index (frame counts, sizes)
- `assets/` — generated sprite slices (buildings, tiles, char frames, cars, props)
- `assets-src/` — original curated art, untouched
- `tools/prep_assets.py` — asset slicer (rerun if you tweak slicing)
- `tools/verify_frames.py` — prints measured frame grids of source sheets
- `tools/test_iso.js` — dependency-free isometric math regression checks (`node tools/test_iso.js`)
- `tools/test_geometry.js` — building-placement and civilian-animation invariants (`node tools/test_geometry.js`)
- `tools/test_windows.js` — all 599 per-asset window transforms, duplicate detection, occupancy gates and occupant fit (`node tools/test_windows.js`)
- `tools/test_window_mutations.js` — deliberate facade-flip, drift, duplicate and removal defects (`node tools/test_window_mutations.js`)
- `tools/test_doors.js` — all 55 door mappings, approach projection and open/close motion (`node tools/test_doors.js`)
- `tools/test_roofs.js` — all 37 measured roof-front landmarks and kaiju roof-entry clamping (`node tools/test_roofs.js`)
- `tools/test_sfx.js` — recorded music loop, pause/resume and mute intent (`node tools/test_sfx.js`)
- `tools/test_city_density.js` — seeded tall-building weighting and downtown distribution (`node tools/test_city_density.js`)
- `tools/test_floaters.js` — combat/reward coalescing, stacking, capping and layout purity (`node tools/test_floaters.js`)
- `tools/window_slots.json` — hand-reviewed source-pixel window rectangles; see `docs/window-slots.md`

## Known simplifications (next iteration backlog)

- Monster uses the Astra-approved articulated GROM part-cut with idle/walk/punch/kick bone clips; whole-sprite frames remain as a fallback.
- Pedestrian sprites are top-down-ish portrait frames rotated to 8 dirs; direction row mapping is approximate (verified visually).
- Cars are drawn as un-rotated top-down sprites; heading uses two frames from the 16-row sheet.
- Police siren damage is the only threat; no projectiles or military escalation.
- Procedural WebAudio effects and a PixelLab-generated chiptune loop are included, with a procedural music fallback; the camera clamps at map edges. The city currently uses one biome/layout generator.
- Win/lose overlays pause updates; R restarts from the same gen pattern (random).
