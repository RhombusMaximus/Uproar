#!/usr/bin/env node
'use strict';
// Deterministic validation of the pancake-collapse band math (js/collapse.js).
// Run: node tools/test_collapse.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const fakeWindow = {};
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'collapse.js'), 'utf8'),
  vm.createContext({ window: fakeWindow }));
const C = fakeWindow.UproarCollapse;
if (!C) throw new Error('UproarCollapse did not load');

// ---- timeline boundaries (real seconds, no hidden multipliers) ----
const TL = C.TL;
if (TL.anticipateEnd !== 0.10 || TL.crushDur !== 0.12 || TL.stagger !== 0.30)
  throw new Error('Timeline constants wrong');
if (TL.crushEnd !== 0.52 || TL.burialStart !== 0.52 || TL.impactEnd !== 0.70)
  throw new Error('Timeline boundaries wrong');
if (TL.gone !== 0.95 || TL.dustEnd !== 1.30) throw new Error('Dissipation boundary wrong');

// ---- staggered band starts ----
const N = 6, F = 124;
if (Math.abs(C.bandStart(0, N) - 0.10) > 1e-12) throw new Error('Band 0 must start at 0.10');
if (Math.abs(C.bandStart(N - 1, N) - 0.40) > 1e-12) throw new Error('Top band must start at 0.40');
for (let i = 1; i < N; i++)
  if (C.bandStart(i, N) - C.bandStart(i - 1, N) <= 0) throw new Error('Starts must be staggered upward');
// last band finishes exactly at the crush-end boundary
if (Math.abs(C.bandStart(N - 1, N) + TL.crushDur - TL.crushEnd) > 1e-12)
  throw new Error('Crush phase must end at 0.52');
// single-band plan must not divide by zero
if (C.bandStart(0, 1) !== 0.10) throw new Error('Single band start fallback wrong');

// ---- plan geometry: shared rounded edges, band count, residue ----
const plan = C.planBands(F, N);
if (plan.n !== N || plan.bands.length !== N) throw new Error('Plan band count');
let prevEdge = -1;
for (const bd of plan.bands) {
  if (bd.fromBottom <= prevEdge) throw new Error('Band edges not monotonic');
  if (bd.h <= 0) throw new Error('Band height must be positive');
  if (bd.start !== C.bandStart(bd.i, N)) throw new Error('Plan start mismatch');
  prevEdge = bd.fromBottom;
}
if (plan.totalH !== Math.round(F)) throw new Error('Total height mismatch');
if (plan.residue < 1 || plan.residue > 2) throw new Error('Residue must be 1-2px');
const small = C.planBands(30, 3);
for (const bd of small.bands) if (bd.h <= 0) throw new Error('Small plan degenerate band');

// ---- band frames: monotonic crush toward residue, rigid upper mass ----
function frameAt(age) { return C.bandFrames(plan, age); }
const f0 = frameAt(0.05);
for (const f of f0.bands) if (f.h !== f.srcH) throw new Error('Nothing may crush before 0.10');
if (f0.lost !== 0) throw new Error('No displacement during anticipation');

let lastHeights = plan.bands.map(bd => bd.h), lastLost = 0;
for (let age = 0.10; age <= 0.53; age += 0.01) {
  const fr = frameAt(age);
  fr.bands.forEach((f, i) => {
    if (f.h > lastHeights[i] + 1e-9) throw new Error('Band height increased at age ' + age);
    if (f.h < 0) throw new Error('Negative band height');
    if (f.u <= 0 && f.h !== f.srcH) throw new Error('Unstarted band must stay rigid');
    if (f.u >= 1 && Math.abs(f.h - Math.min(plan.residue, f.srcH)) > 1e-9)
      throw new Error('Crushed band must rest at residue');
    lastHeights[i] = f.h;
  });
  if (fr.lost < lastLost - 1e-9) throw new Error('Upper-mass displacement must be monotonic');
  lastLost = fr.lost;
  // integer shared boundaries: band i top == band i+1 bottom
  for (let i = 0; i < fr.bands.length - 1; i++)
    if (fr.bands[i].topR !== fr.bands[i + 1].bottomR)
      throw new Error('Bands must share rounded boundaries');
}
const fEnd = frameAt(0.52);
for (const f of fEnd.bands) {
  const res = Math.min(plan.residue, f.srcH);
  if (res < 1 || res > 2) throw new Error('Residue out of 1-2px range');
  if (Math.abs(f.h - res) > 1e-9) throw new Error('All bands must be fully crushed at 0.52');
}
// rigid upper mass: displacement equals sum of crushed-out height
if (Math.abs(fEnd.lost - (plan.totalH - fEnd.stackH)) > 1e-9)
  throw new Error('Displacement must equal crushed-out material');
if (fEnd.stackH > N * 2 + 1e-9) throw new Error('Residue stack too tall');

// ---- jitter bounds: 0 before failure, <= 2px after, never negative magnitude ----
if (C.bandJitterMag(0, 0) !== 0) throw new Error('No jitter before failure');
for (const u of [0.05, 0.19, 0.5, 1]) {
  const j = C.bandJitterMag(3, u);
  if (j < 0 || j > 2) throw new Error('Jitter out of 0-2px bounds');
}
if (C.bandJitterMag(1, 0.1) !== 2) throw new Error('Failure onset jolt must be 2px');
if (C.bandJitterMag(1, 0.9) !== 1) throw new Error('Crush jitter must settle to 1px');

// ---- roof cap: never scaled, buried with accelerating u^2 motion ----
const BURIAL = 40;
if (C.roofDrop(BURIAL, 0.30) !== 0) throw new Error('No roof drop before 0.52');
if (C.roofDrop(BURIAL, 0.52) !== 0) throw new Error('Burial starts exactly at 0.52');
if (Math.abs(C.roofDrop(BURIAL, 0.70) - BURIAL) > 1e-9) throw new Error('Cap must be fully buried at 0.70');
const u = (0.62 - 0.52) / 0.18;
if (Math.abs(C.roofDrop(BURIAL, 0.62) - BURIAL * u * u) > 1e-9)
  throw new Error('Burial must be quadratic in u');
const z0 = C.roofSupportZ(plan, 30, 0.30), z1 = C.roofSupportZ(plan, 30, 0.45);
if (z0 <= z1) throw new Error('Roof support must descend with the crush');
if (Math.abs(z0 - (C.bandFrames(plan, 0.30).stackH + 30)) > 1e-9)
  throw new Error('Cap height contribution must be constant (unscaled)');

// ---- hazard / blocking windows ----
if (!C.footprintBlocking(0)) throw new Error('Footprint blocks at start');
if (!C.footprintBlocking(0.69)) throw new Error('Footprint blocks until 0.70');
if (C.footprintBlocking(0.70)) throw new Error('Footprint walkable from 0.70');
if (C.crushHazardActive(0.17)) throw new Error('Hazard starts at 0.18');
if (!C.crushHazardActive(0.18) || !C.crushHazardActive(0.69)) throw new Error('Hazard window');
if (C.crushHazardActive(0.70)) throw new Error('Hazard ends at 0.70');

// ---- width never changes: plans carry no width transform ----
const src = fs.readFileSync(path.join(ROOT, 'js', 'collapse.js'), 'utf8');
if (/scale\(/.test(src)) throw new Error('collapse.js must never scale anything');

console.log('PASS pancake-collapse band math, timeline, jitter, burial and hazard windows');
