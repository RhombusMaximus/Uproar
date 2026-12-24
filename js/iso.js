// Uproar isometric math — dependency-free, plain script (no ES modules).
// Exposed as window.UproarIso so game.js (and any other consumer) can pull
// the same constants/helper implementations without re-defining them.
//
// Tile pitch: HALF_W = 64, HALF_H = 32 (true 2:1 iso diamond). All inverse
// projection is expressed in terms of these so the renderer (isoX/isoY) and
// the keyboard/camera math (screenToIso/worldStep) stay consistent.
//
// Loaded before js/game.js via a plain <script src> tag — works on file://
// and http(s) alike.
(function () {
  'use strict';

  // ---- tile geometry (asset-derived, see tools/prep_assets.py) ----
  const TILE_W = 128;
  const TILE_H = 64;       // half-scale 2:1 iso diamond (true tile pitch)
  const HALF_W = TILE_W / 2;
  const HALF_H = TILE_H / 2;

  // ---- 8-direction screen-space facing vectors ----
  // Index = sprite row order: S, SW, W, NW, N, NE, E, SE
  const DIRS = [
    [0, 1], [-0.707, 0.707], [-1, 0], [-0.707, -0.707],
    [0, -1], [0.707, -0.707], [1, 0], [0.707, 0.707]
  ];

  // ---- forward: world (tile i,j) → screen ----
  function isoX(i, j) { return (i - j) * HALF_W; }
  function isoY(i, j) { return (i + j) * HALF_H; }

  // ---- inverse: screen (sx,sy) → world (tile i,j) ----
  // From sx = (i - j)*HALF_W, sy = (i + j)*HALF_H:
  //   i - j = sx / HALF_W
  //   i + j = sy / HALF_H
  //   i = (sx/HALF_W + sy/HALF_H) / 2
  //   j = (sy/HALF_H - sx/HALF_W) / 2
  function screenToIso(sx, sy) {
    return {
      i: (sx / HALF_W + sy / HALF_H) / 2,
      j: (sy / HALF_H - sx / HALF_W) / 2
    };
  }

  // ---- screen-space direction unit vector → world delta per dt at speed ----
  // For (spd=1, dt=1) the result is exactly screenToIso(sx, sy) — i.e. the
  // unit step in world space. This is what makes keyboard input stay in
  // step with the renderer at all speeds.
  function worldStep(sx, sy, spd, dt) {
    return {
      wi: (sx / HALF_W + sy / HALF_H) / 2 * spd * dt,
      wj: (sy / HALF_H - sx / HALF_W) / 2 * spd * dt
    };
  }

  // ---- unit direction vector → closest 8-way facing index ----
  function dirFromVec(vx, vy) {
    let best = 0, bd = -Infinity;
    for (let d = 0; d < 8; d++) {
      const dot = DIRS[d][0] * vx + DIRS[d][1] * vy;
      if (dot > bd) { bd = dot; best = d; }
    }
    return best;
  }

  // ---- unit screen-direction → unit world-direction (tile delta) ----
  // Used for "facing" math (throwing a held car, pointing at a target). Same
  // math as worldStep at (spd=1, dt=1) but kept distinct because callers want
  // {i, j} not {wi, wj} and don't multiply by a speed.
  function screenDirToWorld(dx, dy) {
    return {
      i: (dx / HALF_W + dy / HALF_H) / 2,
      j: (dy / HALF_H - dx / HALF_W) / 2
    };
  }

  // Clamp a kaiju's roof-entry point toward the center so its body does not
  // begin half-off a small roof. Later movement can still walk off the edge.
  function clampRoofPoint(b, i, j) {
    const mi = Math.min(1, b.fw / 2), mj = Math.min(1, b.fh / 2);
    return {
      i: Math.max(b.bx + mi, Math.min(b.bx + b.fw - mi, i)),
      j: Math.max(b.by + mj, Math.min(b.by + b.fh - mj, j))
    };
  }

  // Ground entity standing in front of a building: outside the footprint and
  // past one of the two visible front faces (south /j+/, east /i+/). The
  // painter queue sorts buildings by their FRONT (SE) corner depth, so any
  // entity in this zone with a smaller (i+j) than the corner would otherwise
  // be painted BEHIND a facade it is clearly standing in front of (the front
  // band of a wide building is mostly under-ordered by a point-vs-corner key).
  // The small body-radius margins cover the sprite's corner spill when an
  // entity hugs the SW / NE edge of the facade. Points inside the footprint
  // (climb/roof/topout positions) are never "in front" of their own building.
  function inFrontOfBuilding(b, i, j) {
    const bodyR = 0.9;                       // ~60px on-screen body radius, in tiles
    return (i >= b.bx - bodyR && j >= b.by + b.fh) ||
           (j >= b.by - bodyR && i >= b.bx + b.fw);
  }

  function buildingImageKey(b) {
    return (b.small ? 'sbld_' : 'bld_') + b.imgIndex;
  }

  function roofSurfaceY(b, groundY, img) {
    const depth = (b.fw + b.fh) * HALF_H;
    const t = Math.max(0, Math.min(1, (b.cy - groundY) / depth));
    const rear = Math.max(0, b.roofFrontY - img.width / 2);
    return b.cy - img.height * b.s + (rear + (b.roofFrontY - rear) * t) * b.s;
  }

  function weightedBuildingIndex(list, random) {
    const weights = list.map(info => {
      const wall = info.roofFrontY === undefined ? info.h * 0.4 : info.h - info.roofFrontY;
      return Math.pow(Math.max(0.03, (wall - 60) / 462), 1.5);
    });
    let pick = random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < weights.length; i++) {
      pick -= weights[i];
      if (pick <= 0) return i;
    }
    return weights.length - 1;
  }

  // Thrown-car vs facade contact. A flying car is a chest-height projectile
  // (thrown at z=60): it hits a building whenever its elevation is below the
  // target's roofline — the old fixed "z < 30" gate let point-blank throws
  // sail clean over adjacent tall buildings (the car crossed the footprint
  // at z≈56 before falling). Low targets keep the 30px ground-band gate so
  // a car lofted over a corner shop still arcs past it.
  function thrownCarHits(z, b) {
    return z < Math.max(30, b.roofH);
  }

  // Elevated-monster shadow geometry (pure math). h = GROM's height in px
  // ABOVE the surface the shadow sits on (0 = standing on it, e.g. on a roof).
  // Radii shrink and alpha softens with distance from that surface; at h=0 it
  // is exactly the classic ground shadow (rx 50 / ry 18 / a 0.5), and the
  // shadow fades out entirely by h >= 460 so a long fall never plants a
  // hard black blob far below him.
  function shadowShape(h) {
    const t = Math.max(0, Math.min(1, (h || 0) / 460));
    return { rx: 50 * (1 - 0.5 * t), ry: 18 * (1 - 0.5 * t), a: 0.5 * (1 - t) * (1 - t) };
  }

  // Roof-landing check for a falling kaiju. The fall must CROSS the roof
  // plane from above (zPrev >= roofH >= z); the old "z <= roofH" gate was
  // instantly true for any fall that STARTED below the roofline — jumping
  // off a facade mid-climb teleported GROM onto the roof from 3 stories up.
  function roofLandingHit(z, zPrev, roofH) {
    return zPrev >= roofH && z <= roofH;
  }

  // Drift vector for SPACE-off-a-roof. A roof jump must leave the roof: if
  // GROM faces into (or along) the building, the drift is replaced with the
  // outward direction (building center -> monster), so the hop always
  // carries him over the nearest edge instead of re-landing on the origin
  // roof or sinking through the footprint to the ground inside the walls.
  function roofJumpDrift(fi, fj, i, j, b) {
    let outI = i - (b.bx + b.fw / 2), outJ = j - (b.by + b.fh / 2);
    let ol = Math.hypot(outI, outJ);
    if (ol < 0.25) { outI = 1; outJ = 1; ol = Math.SQRT2; }  // centered: hop toward the SE vertex
    const fl = Math.hypot(fi, fj) || 1;
    const dot = (fi * outI + fj * outJ) / (ol * fl);
    if (dot >= 0.2) return { i: fi / fl, j: fj / fl, outward: false };
    return { i: outI / ol, j: outJ / ol, outward: true };
  }

  // Best-fit sprite row (of the 16-direction car sheets) for a WORLD-space
  // travel direction. Rows face 22.5° steps clockwise from screen-up (row 0
  // = up, 4 = right, 8 = down, 12 = left — verified from the sheets'
  // taillight/symmetry pixels). Iso roads run 26.6° off the screen cardinals,
  // so the old fixed rows 12/4 made every car crab a full 22.5° step
  // sideways against its motion; the exact rows (5/13 for world ±i, 11/3 for
  // world ±j) track the road strip to within ~4°.
  function carRowForWorldDir(di, dj) {
    const dx = (di - dj) * HALF_W;
    const dy = (di + dj) * HALF_H;
    if (dx === 0 && dy === 0) return 4;             // no heading: default right
    const ang = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360; // cw from up
    return Math.round(ang / 22.5) % 16;
  }

  window.UproarIso = {
    TILE_W: TILE_W, TILE_H: TILE_H, HALF_W: HALF_W, HALF_H: HALF_H,
    DIRS: DIRS,
    isoX: isoX, isoY: isoY,
    screenToIso: screenToIso, worldStep: worldStep,
    clampRoofPoint: clampRoofPoint,
    inFrontOfBuilding: inFrontOfBuilding,
    buildingImageKey: buildingImageKey,
    roofSurfaceY: roofSurfaceY,
    weightedBuildingIndex: weightedBuildingIndex,
    dirFromVec: dirFromVec, screenDirToWorld: screenDirToWorld,
    thrownCarHits: thrownCarHits,
    roofLandingHit: roofLandingHit,
    shadowShape: shadowShape, roofJumpDrift: roofJumpDrift,
    carRowForWorldDir: carRowForWorldDir
  };
})();
