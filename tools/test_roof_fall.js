#!/usr/bin/env node
'use strict';
// Fall-state roof-landing predicates (UproarIso.roofLandingHit / roofJumpDrift)
// + wiring guards. Reproduces the two fall bugs at the predicate level:
//   R1: mid-climb jump-off (fall starts BELOW the roofline) must not land on
//       the roof — the old "z <= roofH" gate was instantly true.
//   R2: an inward roof jump must drift outward (leaving the roof), never
//       back over the origin footprint.
// Run: node tools/test_roof_fall.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const fakeWindow = {};
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'iso.js'), 'utf8'),
  vm.createContext({ window: fakeWindow }));
const iso = fakeWindow.UproarIso;
if (!iso || typeof iso.roofLandingHit !== 'function' || typeof iso.roofJumpDrift !== 'function')
  throw new Error('UproarIso fall helpers missing');

let fails = 0;
function ok(cond, msg) { console.log((cond ? '  ok  ' : '  FAIL ') + msg); if (!cond) fails++; }

// ---- R1: the fall must CROSS the roof plane from above ----
const RH = 212;                       // tall facade roofline, screen px
// the reproduced mid-climb jump-off: fall from z=25 -> z rises to ~31, then
// descends — the whole flight stays below the roofline
ok(iso.roofLandingHit(20, 31, RH) === false, 'fall wholly below the roofline never lands on the roof');
ok(iso.roofLandingHit(100, 105, RH) === false, 'descending mid-fall below the roofline does not land');
// a genuine fall from above the roof crosses the plane
ok(iso.roofLandingHit(RH - 4, RH + 2, RH) === true, 'crossing the plane from above lands');
ok(iso.roofLandingHit(RH, RH + 1, RH) === true, 'touching the plane exactly still lands');
ok(iso.roofLandingHit(RH + 5, RH + 6, RH) === false, 'still above the plane: no landing');
// rising branch is excluded by the caller (vz<0 gate), but the predicate must
// never land a fall that moved UPWARD through the plane
ok(iso.roofLandingHit(RH + 2, RH - 2, RH) === false, 'upward crossing never lands');
// roof-jump arc over the origin roof: rises above the plane then crosses
ok(iso.roofLandingHit(RH - 1, RH + 12, RH) === true, 'hop apex above the plane re-crosses it');

// ---- R2: roof-jump drift always leaves the roof ----
const b = { bx: 4, by: 8, fw: 2, fh: 2 };
const center = { i: 5, j: 9 };
const at = (i, j) => ({ i, j });
// standing at the roof center facing the center (dead inward)
let d = iso.roofJumpDrift(-0.7, -0.7, center.i, center.j, b);
ok(d.outward === true, 'inward facing is redirected outward');
// outward must be a unit vector pointing away from the building center
ok(Math.abs(Math.hypot(d.i, d.j) - 1) < 1e-9, 'drift is a unit vector');
ok(Math.abs(d.i - Math.SQRT1_2) < 1e-9 && Math.abs(d.j - Math.SQRT1_2) < 1e-9,
  'centered fallback hops toward the SE vertex (never a zero drift)');
// facing outward keeps the facing
d = iso.roofJumpDrift(1, 0, center.i, center.j, b);
ok(d.outward === false && Math.abs(d.i - 1) < 1e-9 && d.j === 0, 'outward facing keeps the facing vector');
// near the SE edge (outward = +i,+j), facing west (into the building)
d = iso.roofJumpDrift(-1, 0, 5.5, 9.5, b);
ok(d.outward === true && d.i > 0 && d.j > 0, 'edge + inward facing drifts over that edge');
// perpendicular/along-edge facing (dot 0) also redirects outward
d = iso.roofJumpDrift(0, 1, 5.5, 9.0, b);   // facing due south along the E edge
ok(d.outward === true && d.i > 0, 'along-edge facing redirects outward (cannot hug the roof)');

// ---- wiring guards ----
const src = fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf8');
ok(/iso\.roofLandingHit\(m\.z, zPrev, b\.roofH\)/.test(src), 'fall update uses the crossing check');
ok(/fallFromB/.test(src) && /leftFallOrigin/.test(src), 'origin-roof guard present in startFall/update');
ok(/iso\.roofJumpDrift\(fw\.i, fw\.j, m\.i, m\.j, m\.b\)/.test(src), 'roof jump uses roofJumpDrift');
ok(!/m\.z <= b\.roofH\) \{/.test(src), 'old non-crossing landing gate removed');

if (fails) { console.error('FAIL roof-fall predicates: ' + fails + ' checks failed'); process.exit(1); }
console.log('PASS fall-state roof-landing crossing check, origin guard and jump-off drift');
