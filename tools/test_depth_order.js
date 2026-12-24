#!/usr/bin/env node
// Unit test for the depth-sort fix: js/iso.js `inFrontOfBuilding` plus the
// painter-queue invariant it repairs (a ground monster standing in front of
// a building must never sort behind its front-corner key).
//
// Run:  node tools/test_depth_order.js
//
// Loads js/iso.js via `vm` under a fake `window` (same pattern as test_iso).

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ISO_PATH = path.join(__dirname, '..', 'js', 'iso.js');
if (!fs.existsSync(ISO_PATH)) {
  console.error('FAIL: missing', ISO_PATH);
  process.exit(1);
}
const src = fs.readFileSync(ISO_PATH, 'utf8');
const fakeWindow = {};
vm.runInContext(src, vm.createContext({ window: fakeWindow }));
const iso = fakeWindow.UproarIso;
if (!iso || typeof iso.inFrontOfBuilding !== 'function') {
  console.error('FAIL: UproarIso.inFrontOfBuilding not exported');
  process.exit(1);
}

let fails = 0, checks = 0;
function ok(cond, label) {
  checks++;
  if (!cond) { fails++; console.error('FAIL:', label); }
}

const B = { bx: 4, by: 4, fw: 3, fh: 3 };   // 3x3 footprint, front corner (7,7)
const bFront = (b) => (b.bx + b.fw + b.by + b.fh) * 32;
const F = (i, j) => iso.inFrontOfBuilding(B, i, j);

// --- ground positions in front of the two visible faces ---
ok(F(4, 7.5), 'front of south face (west end) counts as in front');
ok(F(5.5, 7.5), 'front of south face (center) counts as in front');
ok(F(6.9, 7.1), 'front of south face (east end) counts as in front');
ok(F(7.5, 5.5), 'front of east face (center) counts as in front');
ok(F(7.2, 4.1), 'front of east face (north end) counts as in front');
ok(F(7.5, 7.5), 'past the SE corner counts as in front');
// body-radius margins: hugging the SW / NE corner of the facade
ok(F(3.5, 7.5), 'SW corner hug (i just west of bx, j past face) is in front');
ok(F(7.5, 3.5), 'NE corner hug (j just north of by, i past face) is in front');

// --- positions that must NOT count as in front ---
ok(!F(5.5, 5.5), 'inside the footprint is not in front (climb/roof positions)');
ok(!F(6.9, 6.9), 'just inside the SE corner is not in front');
ok(!F(2.5, 2.5), 'behind (north-west) is not in front');
ok(!F(5.5, 3.5), 'behind the north face is not in front');
ok(!F(3.5, 5.5), 'beside the west face (beyond body radius) is not in front');
ok(!F(2.0, 7.5), 'far west of the SW corner is not in front');
ok(!F(5.5, 2.0), 'far north of the NE corner is not in front');

// --- the repaired painter invariant -------------------------------------
// The render loop sorts buildings by bFront (front corner) and the monster
// by isoY(i,j)+1. Any monster spot in the two visible front bands (south of
// the footprint, east of it, incl. the 0.9-tile body-radius margins) that
// the point-vs-corner comparison under-orders must be covered by the
// predicate — otherwise the facade would paint over him.
for (let di = -0.9; di <= B.fw + 3; di += 0.25) {
  for (let dj = -0.9; dj <= B.fh + 3; dj += 0.25) {
    const i = B.bx + di, j = B.by + dj;
    if (!(j >= B.by + B.fh || i >= B.bx + B.fw)) continue; // only the front bands
    if (iso.isoY(i, j) + 1 < bFront(B)) {
      ok(F(i, j) === true,
        'under-ordered front spot (' + i.toFixed(2) + ',' + j.toFixed(2) +
        ') escapes the in-front predicate');
    }
  }
}
// and the opposite guard: under-ordered spots BEHIND the building must not
// be dragged in front (occlusion there is correct)
for (const [i, j] of [[B.bx - 2, B.by - 2], [B.bx + 1, B.by - 2], [B.bx - 2, B.by + 1], [B.bx + 1.2, B.by - 0.95]]) {
  ok(iso.isoY(i, j) + 1 < bFront(B) && !F(i, j),
    'behind spot (' + i + ',' + j + ') must stay behind (no raise)');
}

// and the composed monster sort key in the render loop
// (md = max(isoY+1, bFront+1 for overlapping front-zone buildings)) must
// exceed bFront for every in-front spot that overlaps the building on
// screen — here checked without camera terms: any in-front spot whose
// screen boxes intersect must raise. The subset check above is the exact
// guarantee; spot-check the composed value directly:
for (const [i, j] of [[4, 7.8], [5.5, 7.2], [6.5, 7.4], [7.8, 5], [7.4, 4.2]]) {
  const md = Math.max(iso.isoY(i, j) + 1, F(i, j) ? bFront(B) + 1 : 0);
  ok(md > bFront(B), 'composed monster key beats bFront at (' + i + ',' + j + ')');
}

// roof/climb regression guard: a monster ON the building must not be
// raised above OTHER buildings it is legitimately behind
for (const [i, j] of [[4.5, 4.5], [6.5, 6.5], [5, 6]]) {
  const inside = i >= B.bx && i <= B.bx + B.fw && j >= B.by && j <= B.by + B.fh;
  ok(inside && !F(i, j), 'roof/climb spot (' + i + ',' + j + ') stays out of the front zone');
}

console.log((checks - fails) + '/' + checks + ' depth-order checks passed');
process.exit(fails ? 1 : 0);
