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

  window.UproarIso = {
    TILE_W: TILE_W, TILE_H: TILE_H, HALF_W: HALF_W, HALF_H: HALF_H,
    DIRS: DIRS,
    isoX: isoX, isoY: isoY,
    screenToIso: screenToIso, worldStep: worldStep,
    clampRoofPoint: clampRoofPoint,
    buildingImageKey: buildingImageKey,
    roofSurfaceY: roofSurfaceY,
    weightedBuildingIndex: weightedBuildingIndex,
    dirFromVec: dirFromVec, screenDirToWorld: screenDirToWorld
  };
})();
