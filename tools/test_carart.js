#!/usr/bin/env node
'use strict';
// Road-aligned car art (js/carart.js) — residual-rotation math, cache-key
// coverage, and draw-path wiring guards. Loads iso.js + carart.js in a bare
// VM (carart's DOM paths are inert outside a browser by design; the fallback
// contract is asserted here). Run: node tools/test_carart.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const fakeWindow = {};
const ctx = vm.createContext({ window: fakeWindow, console });
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'iso.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'carart.js'), 'utf8'), ctx);
const iso = fakeWindow.UproarIso;
const art = fakeWindow.UproarCarArt;
if (!iso || typeof iso.carRowForWorldDir !== 'function')
  throw new Error('UproarIso.carRowForWorldDir missing');
if (!art) throw new Error('UproarCarArt missing (js/carart.js)');

let fails = 0;
function ok(cond, msg) { console.log((cond ? '  ok  ' : '  FAIL ') + msg); if (!cond) fails++; }
function near(a, b, msg) { ok(Math.abs(a - b) <= 0.05, msg + ' (got ' + a.toFixed(4) + ', want ' + b + ' ±0.05)'); }
function eq(a, b, msg) { ok(a === b, msg + ' (got ' + a + ', want ' + b + ')'); }

// ---- 1. residual math: row angle + delta == exact iso road heading ----
// iso roads run atan2(1,2) = 26.565° off each screen cardinal, so every world
// axis heading is 26.565° away from a screen cardinal, i.e. exactly
// 26.565° away from a multiple of 90° — and the best-fit 22.5° row is off by
// 26.565° - 22.5° = 4.065°.
const ISO_OFF = Math.atan2(1, 2) * 180 / Math.PI; // 26.56505...
for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
  const r = art.residualForWorldDir(di, dj);
  eq(r.row, iso.carRowForWorldDir(di, dj), 'axis (' + di + ',' + dj + ') row matches iso table');
  ok(r.row % 2 === 1, 'axis (' + di + ',' + dj + ') uses an odd row (got ' + r.row + ')');
  const finalAng = (r.row * 22.5 + r.delta + 360) % 360;
  const want = art.headingForWorldDir(di, dj);
  near(finalAng, want, 'row*22.5 + delta == true heading for (' + di + ',' + dj + ')');
  const offCardinal = Math.min((want - Math.round(want / 90) * 90 + 90) % 90, 90 - ((want - Math.round(want / 90) * 90 + 90) % 90));
  near(offCardinal, ISO_OFF, 'axis heading is exactly the iso road offset (' + di + ',' + dj + ')');
  near(Math.abs(r.delta), ISO_OFF - 22.5, '|delta| == 26.565° - 22.5° (' + di + ',' + dj + ')');
}
// rows agree with the documented table (5/13 for ±i, 11/3 for ±j)
eq(art.residualForWorldDir(1, 0).row, 5, 'world +i row 5');
eq(art.residualForWorldDir(-1, 0).row, 13, 'world -i row 13');
eq(art.residualForWorldDir(0, 1).row, 11, 'world +j row 11');
eq(art.residualForWorldDir(0, -1).row, 3, 'world -j row 3');
// diagonal world headings resolve to exact screen-cardinal rows (delta 0)
for (const [di, dj] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
  const r = art.residualForWorldDir(di, dj);
  near(r.delta, 0, 'diagonal (' + di + ',' + dj + ') has zero residual');
}
// degenerate heading: matches iso's default row 4 with zero residual
eq(art.residualForWorldDir(0, 0).row, 4, 'zero vector defaults to row 4');
near(art.residualForWorldDir(0, 0).delta, 0, 'zero vector residual is 0');
// headings agree with iso.carRowForWorldDir for ALL 8 DIRS (no row drift)
for (let d = 0; d < 8; d++) {
  const s = iso.DIRS[d];
  const w = iso.screenDirToWorld(s[0], s[1]);
  eq(art.residualForWorldDir(w.i, w.j).row, iso.carRowForWorldDir(w.i, w.j),
    'DIRS[' + d + '] row matches iso chooser');
}

// ---- 2. cache key coverage: every manifest car sheet x 4 axis directions ----
function parseManifest() {
  const txt = fs.readFileSync(path.join(ROOT, 'js', 'assets-manifest.js'), 'utf8')
    .replace(/^\s*\/\/[^\n]*\n/, '')
    .replace(/^\s*window\.ASSET_MANIFEST\s*=\s*/, '')
    .replace(/;\s*$/, '');         // strip trailing ';' -> leaves "{...}"
  return JSON.parse(txt);
}
const manifest = parseManifest();
const carNames = Object.keys(manifest.cars);
ok(carNames.length >= 12, 'manifest has car sheets (got ' + carNames.length + ')');
ok(carNames.includes('PixelWheels_PoliceCar'), 'police cruiser sheet in manifest');
ok(carNames.includes('PixelWheels_PoliceCar_Lights'), 'police lights overlay sheet in manifest');
const keys = new Set();
for (const n of carNames) for (const [di, dj] of art.AXIS_DIRS) keys.add(art.cacheKeyFor(n, di, dj));
eq(keys.size, carNames.length * 4, 'cache keys unique across sheets x 4 axis dirs');
ok([...keys].every(k => /^[^|]+\|-?1,-?1$|^[^|]+\|-?1,0$|^[^|]+\|0,-?1$/.test(k)),
  'cache keys are <sheet>|<signed-axis> and normalized');
// +i/-i/+j/-j never collide; scaled vectors normalize to the same key
eq(art.cacheKeyFor('Taxi', 7.8, 0), art.cacheKeyFor('Taxi', 1, 0), 'scaled +i vector shares the +i key');
eq(art.cacheKeyFor('Taxi', 0, -0.0078), art.cacheKeyFor('Taxi', 0, -1), 'scaled -j vector shares the -j key');

// ---- 3. out-of-browser fallback contract + wiring guards on game.js ----
ok(art.build(null, null) === false, 'build() no-ops without a browser/DOM');
ok(art.get('PixelWheels_Taxi', 1, 0) === null, 'get() returns null when cache not built (raw-sheet fallback)');
ok(art.isBuilt() === false, 'isBuilt() false before a successful build');
const src = fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf8');
ok(/window\.UproarCarArt\.build\(AssetLib\.images, ASSET_MANIFEST\.cars\)/.test(src),
  'game.js builds the rotated cache at asset-load time');
ok(/UproarCarArt\.get\(c\.name, rdi, rdj\)/.test(src), 'drawCarSprite consults the rotated cache');
ok(/UproarCarArt\.get\('PixelWheels_PoliceCar_Lights', rdi, rdj\)/.test(src),
  'police lights overlay drawn from its rotated cache');
ok(/frame = iso\.carRowForWorldDir\(police\.di, police\.dj\);\s*\n\s*rdi = police\.di; rdj = police\.dj;/.test(src),
  'police body rides the road-aligned rotated cache (world-axis heading)');
ok(/const fw = facingWorld\(\);\s*\n\s*frame = iso\.carRowForWorldDir\(fw\.i, fw\.j\);\s*\n\s*rdi = fw\.i; rdj = fw\.j;/.test(src),
  'held car orients to the throw direction (facing); cache only for exact axis facings');
ok(/c\.spinRow !== undefined \? c\.spinRow : 4\) \+ Math\.floor\(\(c\.flyT \|\| 0\) \* 9\)/.test(src),
  'flying cars tumble via raw-sheet rows (per-frame rows, no cache mismatch)');
// index.html loads carart.js before game.js
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
ok(/<script src="js\/carart\.js"><\/script>[\s\S]*<script src="js\/game\.js"><\/script>/.test(html),
  'index.html loads js/carart.js before js/game.js');

if (fails) { console.error('FAIL carart: ' + fails + ' checks failed'); process.exit(1); }
console.log('PASS road-aligned car art: residual math, cache coverage, wiring');
