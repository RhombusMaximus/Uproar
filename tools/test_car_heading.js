#!/usr/bin/env node
'use strict';
// Car sprite row selection (UproarIso.carRowForWorldDir) + wiring guard.
// The 16-row sheets step 22.5° clockwise from screen-up (row 0 = up, 4 =
// right, 8 = down, 12 = left; verified from taillight-cluster centroids and
// alpha-mask symmetry of the Taxi sheet). Iso road strips run 26.6° off the
// screen cardinals, so world-axis travel needs the ODD rows to track the road.
// Run: node tools/test_car_heading.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const fakeWindow = {};
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'iso.js'), 'utf8'),
  vm.createContext({ window: fakeWindow }));
const iso = fakeWindow.UproarIso;
if (!iso || typeof iso.carRowForWorldDir !== 'function')
  throw new Error('UproarIso.carRowForWorldDir missing');

let fails = 0;
function ok(cond, msg) { console.log((cond ? '  ok  ' : '  FAIL ') + msg); if (!cond) fails++; }
function eq(a, b, msg) { ok(a === b, msg + ' (got ' + a + ', want ' + b + ')'); }

// ---- documented row table for the world axes and DIRS diagonals ----
// world +i  -> screen 116.57° -> row 5   (old code drew 4: 26.6° off)
eq(iso.carRowForWorldDir(1, 0), 5, 'world east  (+i) uses row 5');
eq(iso.carRowForWorldDir(-1, 0), 13, 'world west  (-i) uses row 13');
eq(iso.carRowForWorldDir(0, 1), 11, 'world south (+j) uses row 11');
eq(iso.carRowForWorldDir(0, -1), 3, 'world north (-j) uses row 3');
// the DIRS screen-diagonals map onto the pure screen-cardinal rows:
// NE screen heading = world (+i,-j) diagonal -> row 4 (right)
eq(iso.carRowForWorldDir(1, -1), 4, 'world NE diagonal uses row 4');
eq(iso.carRowForWorldDir(1, 1), 8, 'world SE diagonal uses row 8 (down)');
eq(iso.carRowForWorldDir(-1, 1), 12, 'world SW diagonal uses row 12 (left)');
eq(iso.carRowForWorldDir(-1, -1), 0, 'world NW diagonal uses row 0 (up)');
// non-unit vectors must resolve like their unit versions (police passes
// screenDirToWorld output, which is ~0.0078 per unit)
eq(iso.carRowForWorldDir(7.8, 0), 5, 'scaled east vector still row 5');
eq(iso.carRowForWorldDir(0, -0.0078), 3, 'tiny north vector still row 3');
// degenerate heading defaults instead of NaN
eq(iso.carRowForWorldDir(0, 0), 4, 'zero vector defaults to row 4');
// every DIRS screen heading round-trips through world to a legal row
for (let d = 0; d < 8; d++) {
  const s = iso.DIRS[d];
  const w = iso.screenDirToWorld(s[0], s[1]);
  const r = iso.carRowForWorldDir(w.i, w.j);
  ok(r >= 0 && r <= 15 && Number.isInteger(r), 'DIRS[' + d + '] resolves to integer row ' + r);
}
// the angle math is exact for the axis rows: |error| <= 4.1° everywhere
for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
  const dx = (di - dj) * 64, dy = (di + dj) * 32;
  const trueAng = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
  const rowAng = iso.carRowForWorldDir(di, dj) * 22.5;
  const err = Math.min(Math.abs(trueAng - rowAng), 360 - Math.abs(trueAng - rowAng));
  ok(err <= 4.2, 'axis row within 4.2° of true travel (err ' + err.toFixed(2) + '°)');
}

// ---- wiring guard: game.js consults the row chooser; no stale 12/4 picks ----
const src = fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf8');
ok(/iso\.carRowForWorldDir\(c\.di, c\.dj\)/.test(src), 'driving cars use carRowForWorldDir');
ok(/iso\.carRowForWorldDir\(w\.i, w\.j\)/.test(src), 'police heading uses carRowForWorldDir');
ok(!/frame = c\.vert \? 12 : 4/.test(src), 'stale parked-car row 12/4 removed');
ok(!/flip = vert \? c\.dj < 0 : c\.di < 0/.test(src), 'stale driving mirror-flip removed');

if (fails) { console.error('FAIL car heading rows: ' + fails + ' checks failed'); process.exit(1); }
console.log('PASS car sprite row selection for travel heading and wiring');
