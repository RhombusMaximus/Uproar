// Road-aligned car art: pre-rendered rotated car sprites for the iso road axes.
// The 16-row car sheets step 22.5° clockwise from screen-up, but the iso road
// strips run atan2(1,2) = 26.565° off the screen cardinals (the 2:1 iso slope),
// so the best-fit row (UproarIso.carRowForWorldDir: rows 5/13 for world ±i,
// 11/3 for ±j) leaves a residual crab of |26.565° − 22.5°| = 4.065° against
// the road. This module bakes the fix into the art ONCE at asset-load time:
// each (car sheet, axis direction) sprite is extracted from the raw sheet and
// rotated by the residual into an offscreen canvas, so per-frame drawing is a
// single cached drawImage with zero per-frame rotation cost.
//
// Two resampling paths are rendered per sprite and the crisper one wins
// (measured by gradient energy — see pickCrisper): a pure NEAREST final
// downscale (blocky, preserves hard pixel edges) vs a SMOOTH high-quality
// downscale from a 4× supersampled rotation. No new dependencies; the raw-sheet
// draw in game.js remains as fallback whenever a cache entry is missing.
(function () {
  const AXIS_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]]; // world ±i, ±j
  const SS = 4;               // supersampling factor for the rotate pass
  const TOL_DEG = 0.05;       // "already exact" tolerance (cardinal rows)

  // Screen heading (degrees clockwise from screen-up) of a world direction.
  // Same projection as UproarIso.carRowForWorldDir (64/32 = 2:1 iso halves).
  function headingForWorldDir(di, dj) {
    const dx = (di - dj) * 64, dy = (di + dj) * 32;
    if (dx === 0 && dy === 0) return 90; // degenerate heading: screen-right
    return (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
  }

  // Residual rotation (degrees, signed, screen-clockwise-positive) needed to
  // bring the best-fit sheet row onto the exact travel heading.
  function residualForWorldDir(di, dj) {
    const ang = headingForWorldDir(di, dj);
    const row = Math.round(ang / 22.5) % 16;
    let delta = ang - row * 22.5;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    return { row: row, delta: delta, heading: ang };
  }

  // Stable cache key for a (sheet-name, world-direction) pair. Direction is
  // normalized to its sign axis so +i/-i etc. never collide.
  function cacheKeyFor(name, di, dj) {
    const si = di > 0 ? 1 : di < 0 ? -1 : 0;
    const sj = dj > 0 ? 1 : dj < 0 ? -1 : 0;
    return name + '|' + si + ',' + sj;
  }

  // Gradient-energy crispness of a canvas (higher = crisper edges).
  // Requires DOM; returns 0 outside a browser.
  function gradientEnergy(cv) {
    if (typeof document === 'undefined') return 0;
    const n = cv.width, m = cv.height;
    if (!n || !m) return 0;
    const g = cv.getContext('2d', { willReadFrequently: true });
    const d = g.getImageData(0, 0, n, m).data;
    const lum = (p) => (0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]) * (d[p + 3] / 255);
    let e = 0;
    for (let y = 0; y < m - 1; y++) {
      for (let x = 0; x < n - 1; x++) {
        const p = (y * n + x) * 4;
        e += Math.abs(lum(p) - lum(p + 4)) + Math.abs(lum(p) - lum(p + n * 4));
      }
    }
    return e;
  }

  // Extract the sheet row, rotate by deltaDeg (screen-clockwise), and pick
  // the crisper of the NEAREST- vs SMOOTH-downscaled results.
  // out canvas holds the full padded sprite; the car is centered in it.
  function makeRotated(img, cell, row, deltaDeg) {
    if (typeof document === 'undefined' || !img || !img.width) return null;
    const pad = Math.ceil(cell * 0.12);          // bounding box grows ~4°: sin(4.07°)≈0.07 of half-size, pad generously
    const out = cell + 2 * pad;
    // 1) native-extract the row (NEAREST: exact source pixels, no pre-blur)
    const src = document.createElement('canvas');
    src.width = src.height = cell * SS;
    const sg = src.getContext('2d');
    sg.imageSmoothingEnabled = false;
    sg.drawImage(img, 0, row * cell, cell, cell, 0, 0, cell * SS, cell * SS);
    // 2) rotate the supersampled sprite by the residual
    const rot = document.createElement('canvas');
    rot.width = rot.height = out * SS;
    const rg = rot.getContext('2d');
    rg.imageSmoothingEnabled = true;
    rg.imageSmoothingQuality = 'high';
    rg.translate(out * SS / 2, out * SS / 2);
    rg.rotate(deltaDeg * Math.PI / 180);
    rg.drawImage(src, -cell * SS / 2, -cell * SS / 2);
    // 3) two final downscale candidates, measure, pick the crisper
    const mk = (smooth) => {
      const cv = document.createElement('canvas');
      cv.width = cv.height = out;
      const g = cv.getContext('2d');
      g.imageSmoothingEnabled = smooth;
      g.imageSmoothingQuality = 'high';
      g.drawImage(rot, 0, 0, out * SS, out * SS, 0, 0, out, out);
      return cv;
    };
    const nearest = mk(false), smooth = mk(true);
    const eN = gradientEnergy(nearest), eS = gradientEnergy(smooth);
    return { canvas: eN >= eS ? nearest : smooth, resample: eN >= eS ? 'nearest' : 'smooth',
      crispNearest: eN, crispSmooth: eS, out: out, pad: pad };
  }

  const cache = new Map();
  let built = false;
  const stats = { entries: 0, nearest: 0, smooth: 0, sheetCount: 0 };

  // Build every (sheet, axis-direction) entry. carKeys are AssetLib image keys
  // ('car_<name>'); cells is ASSET_MANIFEST.cars (<name> -> {cell,...}).
  function build(images, carsManifest) {
    if (typeof document === 'undefined' || !images || !carsManifest) return false;
    cache.clear();
    built = false;
    stats.entries = 0; stats.nearest = 0; stats.smooth = 0; stats.sheetCount = 0;
    for (const name in carsManifest) {
      const img = images['car_' + name];
      const cell = carsManifest[name].cell;
      if (!img || !img.width || !cell) continue;
      stats.sheetCount++;
      for (const [di, dj] of AXIS_DIRS) {
        const r = residualForWorldDir(di, dj);
        const e = makeRotated(img, cell, r.row, r.delta);
        if (!e) continue;
        cache.set(cacheKeyFor(name, di, dj), e);
        stats.entries++;
        stats[e.resample] = (stats[e.resample] || 0) + 1;
      }
    }
    built = stats.entries > 0;
    console.log('[uproar] carart: ' + stats.entries + ' rotated sprites from ' +
      stats.sheetCount + ' sheets (nearest ' + stats.nearest + ' / smooth ' + stats.smooth + ')');
    return built;
  }

  // Lookup for draw paths. Returns null (→ raw-sheet fallback) when the cache
  // is not ready, the heading is already exact (cardinal rows, delta ≈ 0), or
  // the direction is a diagonal that was never pre-rendered.
  function get(name, di, dj) {
    if (!built) return null;
    const r = residualForWorldDir(di, dj);
    if (Math.abs(r.delta) < TOL_DEG) return null;      // row already exact
    return cache.get(cacheKeyFor(name, di, dj)) || null;
  }

  window.UproarCarArt = {
    AXIS_DIRS: AXIS_DIRS,
    headingForWorldDir: headingForWorldDir,
    residualForWorldDir: residualForWorldDir,
    cacheKeyFor: cacheKeyFor,
    gradientEnergy: gradientEnergy,
    makeRotated: makeRotated,
    build: build,
    get: get,
    isBuilt: () => built,
    stats: () => Object.assign({}, stats),
    cacheSize: () => cache.size
  };
})();
