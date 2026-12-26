// UPROAR voxel-building prototype — ply2d renderer integration.
//
// Proves the "voxel buildings that shatter" direction: ONE building in the
// generated city (the first brownold_master_1 placement) is rendered from its
// carved ply2d volume (assets/voxel/brownold_4view.*) instead of the 2D sprite,
// and on collapse it shatters into voxel chunks instead of the band-pancake.
//
// Design notes (see also docs/voxel-buildings.md):
// - Vendor: the plain-ESM ply2d dist lives at vendor/ply2d/ (MIT, LICENSE
//   included). It is loaded with dynamic `import()` — plain <script> tags
//   cannot be ES modules without breaking file:// in some browsers, and
//   dynamic import lets us try/fail gracefully.
// - file:// fallback: ESM module fetches are blocked on file:// (null origin,
//   CORS), exactly like the game's other fetch-based clips (see game.js
//   safeFetch). init() refuses to run on file:// and the building keeps its
//   normal 2D sprite path. Zero console errors in that mode.
// - Rendering: the yaw is FIXED to the iso camera, so the volume is rendered
//   ONCE at boot into an offscreen canvas via ply2d's software rasterizer
//   (createStage + drawVolumeInverse + applyOutlines -> ImageData). The baked
//   frame is blitted by the game's existing painter queue at exactly the same
//   depth key as the sprite it replaces (bFront(b)), so no overlay canvas or
//   per-frame compositeStage pass is needed. Cost per frame: one drawImage.
// - Yaw: 150deg. MEASURED, not guessed: a 5deg-step yaw sweep (scripts in the
//   prototype session) rendered the volume 72 times and picked the yaw whose
//   silhouette best matches the brownold_master_1 sprite (IoU 0.9345 at yaw
//   145-155deg vs 0.72-0.75 for the 45deg cluster); squash is ply2d's 0.68.
// - Destruction: on collapse the volume's SURFACE voxels are sampled (~240,
//   budgeted by VOX_CHUNK_CAP) and emitted through the game's existing 'chip'
//   particle physics (gravity + one weak bounce + settle), projected from
//   their real 3D positions. The rubble pile uses the existing rubble chunk
//   system with its palette sampled from the actual voxel palette, so rubble
//   colors match the real building.
//
// Exposed as window.UproarVoxel (plain script, like every other uproar js/ module).
(function () {
  'use strict';

  const iso = window.UproarIso;
  const YAW = 150 * Math.PI / 180;      // measured vs the sprite silhouette (IoU)
  const SQUASH = 0.68;                  // ply2d pixel-art squash
  const AW = 360, AH = 380;             // bake canvas (1 art voxel = 1 px)
  const OX = AW / 2, OY = AH - 40;      // bake origin (model space 0,0 at ground)
  const VOX_CHUNK_CAP = 240;            // shatter chunk budget (150-300 band)

  let mod = null;        // { vol, M, canvas, bcx, bcy, pal }
  let ready = false;
  let failed = false;
  let candidate = null;  // first tagged building awaiting attach
  const debug = { yawDeg: 150, chunksCap: VOX_CHUNK_CAP, lastShatter: null };

  // ---- boot: load ply2d + volume, bake one frame ----
  async function init() {
    if (ready || failed) return ready;       // idempotent across R-restarts
    const t0 = performance.now();
    if (location.protocol === 'file:') { failed = true; return false; }
    try {
      const [{ createStage }, { drawVolumeInverse, applyOutlines, makeLight },
             { rotZXY }, { loadVolume }] = await Promise.all([
        import('../vendor/ply2d/stage.js'),
        import('../vendor/ply2d/raster.js'),
        import('../vendor/ply2d/math.js'),
        import('../vendor/ply2d/importers/index.js')
      ]);
      const vol = await loadVolume(new URL('assets/voxel/brownold_4view.stack.json', location.href).href);
      const M = rotZXY(YAW, 0, 0);
      const stage = createStage(AW, AH);
      stage.clearFull(0);
      // instance offset = screen-space origin (see rasterSlicePlane: sx=OX+bx+..., sy=OY+(by+...)*squash-z*lift)
      drawVolumeInverse(stage, vol, { M, bx: OX, by: OY, bz: 0 },
        { originX: 0, originY: 0, squash: SQUASH, lift: 1.0, light: makeLight() });
      applyOutlines(stage);
      const canvas = document.createElement('canvas');
      canvas.width = AW; canvas.height = AH;
      const c2 = canvas.getContext('2d');
      const img = c2.createImageData(AW, AH);
      img.data.set(new Uint8ClampedArray(stage.buf32.buffer, stage.buf32.byteOffset, stage.buf32.byteLength));
      c2.putImageData(img, 0, 0);
      // projected position of the model's base center (footprint diamond center)
      const bcx = OX + M[0] * vol.w / 2 + M[1] * vol.l / 2;
      const bcy = OY + (M[3] * vol.w / 2 + M[4] * vol.l / 2) * SQUASH;
      mod = { vol, M, canvas, bcx, bcy, pal: samplePalette(vol) };
      ready = true;
      debug.bakeMs = +(performance.now() - t0).toFixed(1);
      if (candidate) attach(candidate);
      console.log('[uproar] ply2d voxel building ready (yaw ' + debug.yawDeg + 'deg, bake ' + debug.bakeMs + 'ms)');
      return true;
    } catch (e) {
      failed = true;
      console.warn('[uproar] voxel prototype unavailable, sprite fallback:', e && e.message);
      return false;
    }
  }

  // top distinct colors of the volume palette -> CSS strings (rubble + chips).
  // Near-black voxels are carve/outline artifacts, not facade color — excluded.
  function samplePalette(vol) {
    const { palRgb, vPal, surf } = vol;
    const counts = new Map();
    for (let i = 0; i < surf.count; i++) {
      const p = vPal[vol.voxId[surf.vi[i]]] * 3;
      const r = palRgb[p], g = palRgb[p + 1], b = palRgb[p + 2];
      if (r < 24 && g < 24 && b < 24) continue;
      const key = (r << 16) | (g << 8) | b;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)
      .map(([k]) => '#' + k.toString(16).padStart(6, '0'));
  }

  // ---- per-building attach: bake-to-screen transform ----
  // The baked frame is drawn so the model's base center lands on the
  // footprint diamond's center (isoX/isoY of bx+fw/2, by+fh/2), the same
  // ground plane the sprite art occupies.
  function attach(b) {
    if (!ready || !mod || b.small) return false;
    const k = b.spriteH / 209;          // voxel silhouette height at yaw 150 (measured 209 art px)
    const dcx = iso.isoX(b.bx + b.fw / 2, b.by + b.fh / 2);
    const dcy = iso.isoY(b.bx + b.fw / 2, b.by + b.fh / 2);
    b.voxel = {
      k, dcx, dcy, canvas: mod.canvas,
      // draw offset: game screen pos of bake point (px,py) = (dcx + (px-bcx)*k, dcy + (py-bcy)*k)
      dx: dcx - mod.bcx * k, dy: dcy - mod.bcy * k
    };
    return true;
  }

  function tagCandidate(b) {
    candidate = b;                            // rebind on every city regen
    return ready ? attach(b) : false;
  }

  // ---- collapse shatter: emit volume voxels as chip particles ----
  // cb(chunk) pushes into the game's particle list; rnd is Math.random-based.
  function shatter(b, push, rnd) {
    if (!mod || !b.voxel) return 0;
    const { vol, M } = mod;
    const { surf, vPal, palRgb } = vol;
    const k = b.voxel.k, dcx = b.voxel.dcx, dcy = b.voxel.dcy;
    const stride = Math.max(1, Math.ceil(surf.count / VOX_CHUNK_CAP));
    let n = 0;
    for (let i = (Math.random() * stride) | 0; i < surf.count && n < VOX_CHUNK_CAP; i += stride) {
      const x = surf.x[i], y = surf.y[i], z = surf.z[i];
      const p = vPal[vol.voxId[surf.vi[i]]] * 3;
      const color = '#' + ((palRgb[p] << 16) | (palRgb[p + 1] << 8) | palRgb[p + 2]).toString(16).padStart(6, '0');
      // 3D -> iso screen: ground pos (gx, gy) and elevation z (art px)
      const sx = OX + M[0] * x + M[1] * y;
      const sy0 = OY + (M[3] * x + M[4] * y) * SQUASH;
      const gx = dcx + (sx - mod.bcx) * k;
      const gy = dcy + (sy0 - mod.bcy) * k;
      push({
        kind: 'chip', gx, gy, z: z * k,
        vx: (gx - dcx) * 0.8 + rnd(-55, 55), vy: -rnd(0, 25),
        vz: rnd(40, 120), g: rnd(320, 460),
        w: 2 + ((z * 7 + x) % 3 | 0), h: 2 + ((z * 5 + y) % 3 | 0),
        color, shadow: z > 60, bounced: false, life: rnd(1.4, 2.4)
      });
      n++;
    }
    debug.lastShatter = { chunks: n, cap: VOX_CHUNK_CAP };
    return n;
  }

  function palette() { return mod ? mod.pal : null; }

  window.UproarVoxel = {
    init, tagCandidate, attach, shatter, palette,
    get ready() { return ready; },
    get failed() { return failed; },
    debug,
    YAW_DEG: 150
  };
})();
