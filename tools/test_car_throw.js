#!/usr/bin/env node
'use strict';
// Thrown-car facade contact predicate (UproarIso.thrownCarHits) + wiring guard.
// Run: node tools/test_car_throw.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const fakeWindow = {};
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'iso.js'), 'utf8'),
  vm.createContext({ window: fakeWindow }));
const iso = fakeWindow.UproarIso;
if (!iso || typeof iso.thrownCarHits !== 'function')
  throw new Error('UproarIso.thrownCarHits missing');

let fails = 0;
function ok(cond, msg) { console.log((cond ? '  ok  ' : '  FAIL ') + msg); if (!cond) fails++; }

// Point-blank reproduction: throws leave GROM's grip at z=60 and fall 140 px/s.
// A car crosses an adjacent building's footprint within ~0.05 s, i.e. at z≈55.
const tall = { roofH: 190 };
const low = { roofH: 40 };

// 1. the old gate (z < 30) failed here — the reported point-blank sail-over
ok(iso.thrownCarHits(56, tall) === true, 'point-blank throw (z=56) hits a tall facade');
ok(iso.thrownCarHits(60, tall) === true, 'throw release height (z=60) contacts a tall facade');
// 2. a car above the roofline still arcs over the building
ok(iso.thrownCarHits(190, tall) === false, 'car at the roofline does not hit');
ok(iso.thrownCarHits(240, tall) === false, 'car above the roofline sails over');
// 3. low corner shops keep the old ground-band behavior
ok(iso.thrownCarHits(35, low) === true, 'low building: z under its roofline contacts');
ok(iso.thrownCarHits(56, low) === false, 'low building: chest-height throw lofts over it');
ok(iso.thrownCarHits(45, low) === false, 'low building: above-roofline z sails over');
ok(iso.thrownCarHits(29, low) === true, 'z=29 contacts regardless of target height');
ok(iso.thrownCarHits(31, { roofH: 0 }) === false, 'degenerate roofH keeps the 30px ground band');
// 4. monotone: raising z never turns a miss into a hit
for (let z = 0; z < 260; z += 10) {
  if (iso.thrownCarHits(z, tall) && !iso.thrownCarHits(Math.max(0, z - 10), tall))
    throw new Error('non-monotone hit band at z=' + z);
}
console.log('  ok  hit band is monotone in z for a tall target');

// 5. wiring guard: game.js must consult the predicate (no stale z<30 gate)
const src = fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf8');
ok(/iso\.thrownCarHits\(c\.z, b\)/.test(src), 'updateCars uses UproarIso.thrownCarHits');
ok(!/c\.z < 30/.test(src), 'old fixed z<30 gate removed from game.js');
// 6. climb attacks stay on the back view (no mid-climb side-rig snap)
ok(!/\(m\.on === 'climb' \|\| m\.on === 'topout'\) && !m\.attack/.test(src),
  'back-view branch no longer bails during wall attacks');

if (fails) { console.error('FAIL car-throw predicate: ' + fails + ' checks failed'); process.exit(1); }
console.log('PASS thrown-car facade contact predicate and wiring');
