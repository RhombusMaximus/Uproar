# Voxel buildings prototype (ply2d)

One building in the generated city is rendered from a real voxel volume with
ply2d's zero-WebGL software rasterizer, and shatters into voxel chunks on
collapse instead of the band-pancake. This is the spike for the "voxel
buildings that shatter" direction; the other buildings stay on the sprite +
pancake path.

## Pieces

- `vendor/ply2d/` — the ply2d dist vendored verbatim (plain ESM, MIT, LICENSE
  included). No npm dependency, no build step; loaded with dynamic `import()`.
- `assets/voxel/brownold_4view.stack.json` + `_slices.png` — the carved
  128x121x128 volume of the brownold building (from the ply2d-demo stacks).
- `js/voxel.js` — `window.UproarVoxel`: volume load, single-frame bake,
  per-building attach, chunk sampling + palette extraction.
- `js/game.js` — hooks: sprite suppression in `drawBuilding`, the shatter
  branch in `collapseBuilding`/`drawCollapsedBuilding`, candidate tagging in
  `genWorld` (the first big building is forced to brownold_master_1 so the
  prototype building always exists), and `window.UproarVoxelHook` (QA-only).

## Integration design

- **Bake, don't stream.** The camera yaw is fixed, so at boot the volume is
  rasterized once (`createStage` + `drawVolumeInverse` + `applyOutlines` →
  `putImageData`) into an offscreen canvas (~180 ms, one time). Per frame the
  building costs exactly one `drawImage` (~0.0005 ms measured) — the same cost
  class as the 2D sprite it replaces.
- **Depth integration:** the baked frame is drawn inside the existing painter
  queue at the building's normal sort key (`bFront(b)`), not on an overlay
  canvas or a per-frame `compositeStage` pass. All existing depth sorting,
  culling, occlusion and roof/climb logic keeps working unchanged.
- **Yaw: 150°, measured.** A 5°-step sweep rendered the volume at 72 yaws and
  compared each silhouette (IoU after uniform scaling) against the
  brownold_master_1 sprite. Best match: 0.9345 at 145° (plateau 145–155°); the
  two-face corner view matches the sprite's facade orientation. Squash is
  ply2d's standard 0.68. Sweep scripts: prototype session scratch
  (measure_yaw.mjs / iou_check.py).
- **Damage flows as before.** `damageBuilding`, windows, doors, cracks,
  holes and the stories system are untouched; the visual damage feedback for
  the prototype is the shatter.
- **Destruction:** on collapse (`hp<=0`, incl. stories foundation failure —
  both route through `collapseBuilding`) the building's SURFACE voxels are
  sampled (budget `VOX_CHUNK_CAP = 240`) and emitted through the existing
  `chip` particle physics (gravity, one weak bounce, settle), projected from
  their real 3D positions at the correct iso screen coords. The rubble pile
  reuses `genCollapseRubble` with its palette sampled from the actual voxel
  palette, so rubble colors match the real building. No pancake snapshot, no
  bands, no roof cap.

## file:// handling

ESM module fetches are blocked on file:// (null origin, same as the game's
other fetch-based clips). `UproarVoxel.init()` refuses to run on `file:` —
the building keeps its normal 2D sprite path and collapses via the pancake.
Note: file:// boot currently dies earlier in PRE-EXISTING code (`carart.js`
`getImageData` on a canvas tainted by file:// `<img>` assets) — unrelated to
this prototype, but worth fixing separately.

## What full adoption would take

- Carve stacks for all 37 building assets (the 4-view carve pipeline used for
  brownold) — this is the bulk of the work; renderer and destruction paths
  are per-building already (`b.voxel` is just a flag + transform).
- Cache strategy: one baked frame per building type is fine for the fixed
  camera; `ply2d`'s `createTurntableCache`/`bakeSpanSprite` would cover future
  free-yaw cameras or a destruction "pre-shatter wobble".
- Per-story damage could voxelize the affected slice band (carve visible
  holes into the volume) instead of the 2D crack overlay.
- Chunk budget scales with volume size (surf voxel count), and chunk sampling
  could move to a web worker if many buildings shatter in the same frame.
