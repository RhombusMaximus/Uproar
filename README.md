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

Opening `index.html` directly from disk also works (no fetches; assets load via `<img src>`).

## Controls

- **WASD / arrows** — walk (8-direction facing follows movement)
- **Z / J** — punch · **X / K** — kick (stronger)
- **SPACE (hold)** — move into a building to climb it; on roof: jump off. On the roof, punch (Z) damages the building below.
- **E** — grab nearest car → throw it as a projectile · or **eat** a nearby pedestrian
- **H** — help/pause · **R** — restart
- Win: destroy **60%** of the buildings. Police hurt GROM when close; punching the cruiser destroys it (+1000).

## Scoring

destruction damage per hit · collapse +500 · punch-smash pedestrians +150 · squish +100 · eat +300 · police cruiser +1000.

## Layout

- `index.html` — page, overlay/HUD styles
- `js/assets.js` — image loader (reads generated manifest)
- `js/game.js` — everything: iso renderer, entity sim, particles, HUD, title/won/over screens
- `js/assets-manifest.js` — generated asset index (frame counts, sizes)
- `assets/` — generated sprite slices (buildings, tiles, char frames, cars, props)
- `assets-src/` — original curated art, untouched
- `tools/prep_assets.py` — asset slicer (rerun if you tweak slicing)
- `tools/verify_frames.py` — prints measured frame grids of source sheets

## Known simplifications (next iteration backlog)

- Monster uses the Astra-approved articulated GROM part-cut with idle/walk/punch/kick bone clips; whole-sprite frames remain as a fallback.
- Pedestrian sprites are top-down-ish portrait frames rotated to 8 dirs; direction row mapping is approximate (verified visually).
- Cars are drawn as un-rotated top-down sprites; heading uses two frames from the 16-row sheet.
- Police siren damage is the only threat; no projectiles, no military escalation.
- No sound. Camera doesn't clamp at map edges. One fixed city layout seed pattern.
- Win/lose overlays pause updates; R restarts from the same gen pattern (random).
