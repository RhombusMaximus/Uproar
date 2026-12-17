#!/usr/bin/env node
// Unit test for js/iso.js — dependency-free Node check that the iso math
// (tile pitch, forward/inverse projection, world-step, 8-way direction
// selection) is internally consistent.
//
// Run:  node tools/test_iso.js
//
// Loads the plain script via Node's `vm` module under a fake `window`
// global so we exercise the same file that index.html loads.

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
const ctx = vm.createContext({ window: fakeWindow });
vm.runInContext(src, ctx);

const iso = fakeWindow.UproarIso;
if (!iso) {
  console.error('FAIL: window.UproarIso not assigned after loading script');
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
function approx(a, b, eps) { return Math.abs(a - b) <= eps; }

// ---- 1. constants ----------------------------------------------------
console.log('# constants');
check('TILE_W = 128',       iso.TILE_W === 128);
check('TILE_H = 64',        iso.TILE_H === 64);
check('HALF_W = 64',        iso.HALF_W === 64);
check('HALF_H = 32',        iso.HALF_H === 32);
check('DIRS has 8 entries', Array.isArray(iso.DIRS) && iso.DIRS.length === 8);

// ---- 2. forward projection ------------------------------------------
console.log('# forward isoX / isoY');
check('isoX(10, 5) = 320',  iso.isoX(10, 5) === 320);  // (10-5)*64
check('isoY(10, 5) = 480',  iso.isoY(10, 5) === 480);  // (10+5)*32
check('isoX(0, 0) = 0',     iso.isoX(0, 0) === 0);
check('isoY(0, 0) = 0',     iso.isoY(0, 0) === 0);
check('isoX uses HALF_W',   iso.isoX(3, 1) === iso.HALF_W * 2);

// ---- 3. inverse projection (round trip) -----------------------------
console.log('# inverse round trip');
const samples = [[0, 0], [10, 5], [7, 12], [3, 8], [-2, 4], [15, 0]];
let allRoundTrip = true;
for (const [i, j] of samples) {
  const sx = iso.isoX(i, j);
  const sy = iso.isoY(i, j);
  const inv = iso.screenToIso(sx, sy);
  const ok = approx(inv.i, i, 1e-9) && approx(inv.j, j, 1e-9);
  check(`round-trip (${i}, ${j})`, ok, `got (${inv.i}, ${inv.j})`);
  if (!ok) allRoundTrip = false;
}

// ---- 4. screenToIso uses HALF_H = 32, not 39 -------------------------
console.log('# stale /39 must be gone');
const probe = iso.screenToIso(64, 32);  // i=2, j=0 expected: (1+1)/2=1 — actually (64/64+32/32)/2 = (1+1)/2 = 1; j = (32/32-64/64)/2 = (1-1)/2 = 0
check('screenToIso(64, 32) -> (1, 0)', approx(probe.i, 1, 1e-9) && approx(probe.j, 0, 1e-9), JSON.stringify(probe));
const probe2 = iso.screenToIso(320, 480); // i=10, j=5
check('screenToIso(320, 480) -> (10, 5)', approx(probe2.i, 10, 1e-9) && approx(probe2.j, 5, 1e-9), JSON.stringify(probe2));

// ---- 5. worldStep consistency with inverse projection ---------------
// For (spd=1, dt=1), worldStep(sx, sy) must equal screenToIso(sx, sy).
console.log('# worldStep ≡ screenToIso at unit spd/dt');
const dirVectors = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];
let allConsistent = true;
for (const [sx, sy] of dirVectors) {
  const w = iso.worldStep(sx, sy, 1, 1);
  const inv = iso.screenToIso(sx, sy);
  const ok = approx(w.wi, inv.i, 1e-9) && approx(w.wj, inv.j, 1e-9);
  check(`worldStep(${sx}, ${sy}, 1, 1) = screenToIso`,
        ok, `wi=${w.wi} wj=${w.wj} vs i=${inv.i} j=${inv.j}`);
  if (!ok) allConsistent = false;
}

// Projecting the world delta back to screen space must exactly reproduce the
// original screen direction scaled by spd*dt (not merely stay finite).
console.log('# worldStep scale');
const wSE = iso.worldStep(1, 1, 300, 1 / 60);
check('worldStep(1, 1, 300, 1/60) projects back to (5, 5)',
      approx(iso.isoX(wSE.wi, wSE.wj), 5, 1e-9) && approx(iso.isoY(wSE.wi, wSE.wj), 5, 1e-9),
      `got (${iso.isoX(wSE.wi, wSE.wj)}, ${iso.isoY(wSE.wi, wSE.wj)})`);

// ---- 6. screenDirToWorld consistency --------------------------------
// screenDirToWorld IS the inverse projection applied to a unit screen
// vector. Projecting the result back must return the original screen point.
console.log('# screenDirToWorld');
const sdCases = [
  { dx:  0, dy: -1 },  // N on screen
  { dx:  1, dy:  0 },  // E
  { dx:  0, dy:  1 },  // S
  { dx: -1, dy:  0 },  // W
  { dx:  1, dy:  1 },  // SE
  { dx: -1, dy: -1 }   // NW
];
let sdOK = true;
for (const { dx, dy } of sdCases) {
  const sd = iso.screenDirToWorld(dx, dy);
  const sx2 = iso.isoX(sd.i, sd.j);
  const sy2 = iso.isoY(sd.i, sd.j);
  const ok = approx(sx2, dx, 1e-9) && approx(sy2, dy, 1e-9);
  check(`screenDirToWorld(${dx}, ${dy}) round-trips to screen`,
        ok, `got (${sx2}, ${sy2})`);
  if (!ok) sdOK = false;
}

// ---- 7. 8-way direction selection ------------------------------------
console.log('# dirFromVec — 8-way facing');
const DIR_EXPECT = [
  { v: [0,  1],   expect: 0 },  // S
  { v: [-1, 1],   expect: 1 },  // SW
  { v: [-1, 0],   expect: 2 },  // W
  { v: [-1, -1],  expect: 3 },  // NW
  { v: [0, -1],   expect: 4 },  // N
  { v: [1, -1],   expect: 5 },  // NE
  { v: [1, 0],    expect: 6 },  // E
  { v: [1, 1],    expect: 7 }   // SE
];
let allDirs = true;
for (const { v, expect } of DIR_EXPECT) {
  const got = iso.dirFromVec(v[0], v[1]);
  check(`dirFromVec(${v[0]}, ${v[1]}) = ${expect}`, got === expect, `got ${got}`);
  if (got !== expect) allDirs = false;
}

// ---- 8. spot check: the formerly-buggy /39 formula would have given wrong answers
console.log('# bug-fix sanity (old /39 would have been wrong)');
const sx = iso.isoX(10, 5);  // 320
const sy = iso.isoY(10, 5);  // 480
const fixed = iso.screenToIso(sx, sy);
const buggy = { i: (sx / 64 + sy / 39) / 2, j: (sy / 39 - sx / 64) / 2 };
check('fixed screenToIso returns (10, 5)', approx(fixed.i, 10, 1e-9) && approx(fixed.j, 5, 1e-9));
check('buggy /39 formula would NOT round-trip (regression guard)',
      !(approx(buggy.i, 10, 1e-9) && approx(buggy.j, 5, 1e-9)),
      `buggy gave (${buggy.i}, ${buggy.j})`);

// ---- summary --------------------------------------------------------
if (failures.length === 0) {
  console.log('\nPASS  iso.js  (' + 'all checks green)');
  process.exit(0);
} else {
  console.log('\nFAIL  iso.js  (' + failures.length + ' failures)');
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
