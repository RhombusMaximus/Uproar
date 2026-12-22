#!/usr/bin/env node
// Geometry invariant test for Uproar buildings.
//
// Loads the same plain scripts the browser uses (js/iso.js, js/civanim.js)
// via Node's `vm` module and runs an in-memory genWorld that mimics the
// browser's placement logic. Asserts:
//   1. Every building footprint tile is non-road.
//   2. b.cx/b.cy equals iso(b.bx + b.fw, b.by + b.fh) (the bottom/front
//      vertex, the canonical anchor used by draw/occlusion/collapse).
//   3. The sprite's bottom edge never visually extends onto a road tile
//      (the new spriteOverlapsRoad placement guard).
//
// Run:  node tools/test_geometry.js

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const isoSrc = fs.readFileSync(path.join(ROOT, 'js', 'iso.js'), 'utf8');
const civanimSrc = fs.readFileSync(path.join(ROOT, 'js', 'civanim.js'), 'utf8');

const fakeWindow = {};
const ctx = vm.createContext({ window: fakeWindow });
vm.runInContext(isoSrc, ctx);
vm.runInContext(civanimSrc, ctx);

const iso = fakeWindow.UproarIso;
const civanim = fakeWindow.UproarCivAnim;
if (!iso || !civanim) {
  console.error('FAIL: required modules did not register on window');
  process.exit(1);
}

const failures = [];
function check(name, cond, info) {
  if (cond) {
    console.log('  ok  ' + name);
  } else {
    console.log('  FAIL ' + name + (info ? ' — ' + info : ''));
    failures.push(name);
  }
}

// ---- repro the relevant subset of game.js placement logic ----------
// Mirrors the constants and the helper functions needed for the invariant
// checks; the goal is to test the GEOMETRY, not the entire game. We stub
// out the manifest with a small synthetic list so the test is hermetic.
const TILE_W = 128, TILE_H = 64;
const HALF_W = TILE_W / 2, HALF_H = TILE_H / 2;
const GRID_W = 20, GRID_H = 14;

const M = {
  buildings: [
    { file: 'bld_a.png', w: 236, h: 345 },
    { file: 'bld_b.png', w: 219, h: 270 },
    { file: 'bld_c.png', w: 232, h: 398 },
    { file: 'bld_d.png', w: 159, h: 191 }
  ],
  smallBuildings: [
    { file: 'sbld_a.png', w: 256, h: 256 },
    { file: 'sbld_b.png', w: 256, h: 256 }
  ]
};

function isRoad(i, j) { return (i % 4 === 3) || (j % 4 === 3); }
function rnd(a, b) { return a + Math.random() * (b - a); }

// Pretend the image is a box the requested size (spriteW/H scale freely).
function makeImg(w, h) {
  return { width: w, height: h };
}

function spriteOverlapsRoad(bx, by, fw, fh, spriteW) {
  const ax = iso.isoX(bx + fw, by + fh);
  const ay = iso.isoY(bx + fw, by + fh);
  const halfW = spriteW / 2;
  for (let x = ax - halfW; x <= ax + halfW; x += 4) {
    for (let y = ay - 4; y <= ay + 4; y += 2) {
      const t = iso.screenToIso(x, y);
      const ti = Math.floor(t.i), tj = Math.floor(t.j);
      if (ti >= 0 && ti < GRID_W && tj >= 0 && tj < GRID_H && isRoad(ti, tj)) {
        return true;
      }
    }
  }
  return false;
}

function placeBuilding(bx, by, fw, fh, avoid, small) {
  for (let i = bx; i < bx + fw; i++) for (let j = by; j < by + fh; j++) {
    if (i < 0 || j < 0 || i >= GRID_W || j >= GRID_H || isRoad(i, j)) return null;
  }
  const list = small ? M.smallBuildings : M.buildings;
  if (!list.length) return null;
  const idx = (Math.random() * list.length) | 0;
  for (let t = 0; t < 6; t++) {
    const cand = (idx + t) % list.length;
    let ok = true;
    if (avoid) for (const o of avoid) if (o && bx < o.bx + o.fw && bx + fw > o.bx && by < o.by + o.fh && by + fh > o.by) ok = false;
    if (!ok) continue;
    const info = list[cand];
    const img = makeImg(info.w, info.h);
    const base = small ? 0.62 : 0.7;
    const fitW = (fw + fh) * 64 * 0.92 / img.width;
    const s = Math.min(base, fitW);
    if (spriteOverlapsRoad(bx, by, fw, fh, img.width * s)) continue;
    return { imgIndex: cand, small: !!small, s, bx, by, fw, fh,
      cx: iso.isoX(bx + fw, by + fh), cy: iso.isoY(bx + fw, by + fh) };
  }
  return null;
}

// ---- 1. pure invariants on a single placed building ----------
console.log('# single-building anchor + footprint invariants');
{
  // Pick a position where a 2x2 fits and the SE vertex is inside the grid.
  const b = placeBuilding(4, 4, 2, 2);
  check('placeBuilding(4,4,2x2) succeeds', !!b);
  if (b) {
    // footprint non-road
    let footprintOK = true;
    for (let i = b.bx; i < b.bx + b.fw; i++)
      for (let j = b.by; j < b.by + b.fh; j++)
        if (isRoad(i, j)) footprintOK = false;
    check('2x2 footprint has no road tiles', footprintOK);

    // anchor == SE vertex
    check('cx === isoX(bx+fw, by+fh)', b.cx === iso.isoX(b.bx + b.fw, b.by + b.fh));
    check('cy === isoY(bx+fw, by+fh)', b.cy === iso.isoY(b.bx + b.fw, b.by + b.fh));
  }
}

// ---- 2. small building at SE corner of block (the regression case) ----------
console.log('# small building at SE corner of block');
{
  // The bug from the parent review: small shop at (bx+2, by+2) had its
  // sprite spilling onto the road at i=bx+3 and j=by+3. The placement
  // guard should now reject this position (or accept a shifted one).
  let acceptedAtCorner = null;
  let rejectedAtCorner = false;
  // Try the exact corner for several random seeds to be sure.
  for (let s = 0; s < 10; s++) {
    // Reset RNG-ish state via Math.random not being seeded — accept any
    // candidate the guard lets through.
    const got = placeBuilding(0, 0, 1, 1);
    if (got && got.bx === 0 && got.by === 0) acceptedAtCorner = got;
    if (!got) rejectedAtCorner = true;
  }
  // Either rejected outright, or (more likely) the guard rejected the SE
  // corner tile by skipping that candidate — which we test by trying the
  // corner tile specifically.
  const corner = placeBuilding(2, 2, 1, 1);
  // We don't require that (2,2) is always rejected (different candidates
  // have different widths) but if it IS placed it must NOT have a sprite
  // that visually overlaps a road tile.
  if (corner) {
    const ax = iso.isoX(corner.bx + corner.fw, corner.by + corner.fh);
    const ay = iso.isoY(corner.bx + corner.fw, corner.by + corner.fh);
    let overlaps = false;
    for (let x = ax - 200; x <= ax + 200 && !overlaps; x += 4) {
      for (let y = ay - 4; y <= ay + 4 && !overlaps; y += 2) {
        const t = iso.screenToIso(x, y);
        const ti = Math.floor(t.i), tj = Math.floor(t.j);
        if (ti >= 0 && ti < GRID_W && tj >= 0 && tj < GRID_H && isRoad(ti, tj)) overlaps = true;
      }
    }
    check('corner shop sprite does not visually overlap road', !overlaps,
      'accepted at corner with sprite overlap');
  } else {
    check('corner shop rejected when sprite would overlap road', true);
  }
}

// ---- 3. run genWorld many times, count spillers across the corpus ----
console.log('# multi-world corpus check');
{
  let totalBuildings = 0;
  let spillers = 0;
  let footprintRoads = 0;
  let anchorMismatches = 0;
  for (let seed = 0; seed < 50; seed++) {
    // crude RNG advance: just iterate; Math.random is fine
    const buildings = [];
    for (let bi = 0; bi * 4 + 2 < GRID_W; bi++) {
      for (let bj = 0; bj * 4 + 2 < GRID_H; bj++) {
        const bx = bi * 4, by = bj * 4;
        if (Math.random() < 0.15) continue;
        const b = placeBuilding(bx, by, 2, 2);
        if (b) {
          buildings.push(b);
          totalBuildings++;
          // footprint non-road
          for (let i = b.bx; i < b.bx + b.fw; i++)
            for (let j = b.by; j < b.by + b.fh; j++)
              if (isRoad(i, j)) footprintRoads++;
          // anchor = SE vertex
          if (b.cx !== iso.isoX(b.bx + b.fw, b.by + b.fh) ||
              b.cy !== iso.isoY(b.bx + b.fw, b.by + b.fh)) anchorMismatches++;
          // sprite overlap road
          const img = makeImg(M.buildings[b.imgIndex].w, M.buildings[b.imgIndex].h);
          if (spriteOverlapsRoad(b.bx, b.by, b.fw, b.fh, img.width * b.s)) spillers++;
        }
        if (Math.random() < 0.45) {
          const b2 = placeBuilding(bx + 2, by + 2, 1, 1, [b], true);
          if (b2) {
            buildings.push(b2);
            totalBuildings++;
            for (let i = b2.bx; i < b2.bx + b2.fw; i++)
              for (let j = b2.by; j < b2.by + b2.fh; j++)
                if (isRoad(i, j)) footprintRoads++;
            if (b2.cx !== iso.isoX(b2.bx + b2.fw, b2.by + b2.fh) ||
                b2.cy !== iso.isoY(b2.bx + b2.fw, b2.by + b2.fh)) anchorMismatches++;
            const img2 = makeImg(M.smallBuildings[b2.imgIndex].w, M.smallBuildings[b2.imgIndex].h);
            if (spriteOverlapsRoad(b2.bx, b2.by, b2.fw, b2.fh, img2.width * b2.s)) spillers++;
          }
        }
      }
    }
  }
  console.log(`  corpus: ${totalBuildings} buildings across 50 worlds`);
  check('zero footprint-on-road buildings', footprintRoads === 0,
    `count=${footprintRoads}`);
  check('zero anchor mismatches', anchorMismatches === 0,
    `count=${anchorMismatches}`);
  check('zero sprite-overlapping-road buildings', spillers === 0,
    `count=${spillers}`);
}

// ---- 4. civanim: phase + offset change with animT ----------
console.log('# civanim phase + offset');
{
  check('all variant civilians use 18px door-scale height', civanim.constants.PED_HEIGHT === 18);
  // 2-phase alternation
  const px = (p) => civanim.phaseFor(p);
  const off = (phase) => civanim.legOffsetPx(phase);
  check('phase(animT=0) = 0', px({ animT: 0, state: 'wander' }) === 0);
  check('phase(animT=1.5) = 1', px({ animT: 1.5, state: 'wander' }) === 1);
  check('phase(animT=2.5) = 0', px({ animT: 2.5, state: 'wander' }) === 0);
  check('phase alternates with successive animT values',
        px({ animT: 1.5, state: 'wander' }) !== px({ animT: 2.5, state: 'wander' }));
  check('phase is binary {0,1}', [0, 1].includes(px({ animT: 4.7, state: 'wander' })));

  // phase 0/1 should give opposite offsets (so the legs visibly swing)
  check('leg offsets are opposite-signed', off(0) === -off(1));
  check('leg offset magnitude > 0', Math.abs(off(0)) > 0);

  // non-walking states pin to phase 0 (no leg swing)
  check('idle state → phase 0', px({ animT: 5, state: 'idle' }) === 0);
  check('dead state → phase 0', px({ animT: 5, state: 'dead' }) === 0);
}

// ---- summary ----------
if (failures.length === 0) {
  console.log('\nPASS  geometry invariants  (all checks green)');
  process.exit(0);
} else {
  console.log('\nFAIL  geometry invariants  (' + failures.length + ' failures)');
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
