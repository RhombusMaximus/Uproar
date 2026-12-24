#!/usr/bin/env node
'use strict';
// Throw/impact VFX budget + timing math (js/throwfx.js, window.UproarThrowFx)
// plus wiring guards into js/game.js and the boom SFX cue in js/sfx.js.
// Run: node tools/test_explosion.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const fakeWindow = {};
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'throwfx.js'), 'utf8'),
  vm.createContext({ window: fakeWindow }));
const TFX = fakeWindow.UproarThrowFx;
if (!TFX || typeof TFX.planImpact !== 'function')
  throw new Error('window.UproarThrowFx missing');

let fails = 0;
function ok(cond, msg) { console.log((cond ? '  ok  ' : '  FAIL ') + msg); if (!cond) fails++; }
const TL = TFX.TL;

// 1. throw pose timeline: windup -> release -> follow-through, bounded and
//    continuous (no per-frame pops larger than the swing itself)
ok(TL.windup === 0.18 && TL.follow === 0.14 && Math.abs(TL.total - (TL.windup + TL.follow)) < 1e-12,
  'throw timeline is windup 0.18 + follow 0.14 = ' + TL.total + ' s');
let maxStep = 0, maxLean = 0, prev = TFX.throwPose(0);
for (let t = 0; t <= TL.total + 0.05; t += 1 / 240) {
  const p = TFX.throwPose(t);
  maxLean = Math.max(maxLean, Math.abs(p.lean));
  for (const k of ['lean', 'armFront', 'armBack', 'carBack', 'carDrop'])
    if (!isFinite(p[k])) throw new Error('non-finite pose field ' + k + ' at t=' + t);
  maxStep = Math.max(maxStep, Math.abs(p.armFront - prev.armFront));
  prev = p;
}
ok(maxLean <= 0.15, 'anticipation lean bounded <= 0.15 rad (max ' + maxLean.toFixed(3) + ')');
// continuity in the mathematical sense: halving the sampling step must
// (roughly) halve the max per-step delta — a jump discontinuity would not
let step240 = 0;
prev = TFX.throwPose(0);
for (let t = 0; t <= TL.total + 0.05; t += 1 / 240) {
  const p = TFX.throwPose(t);
  step240 = Math.max(step240, Math.abs(p.armFront - prev.armFront));
  prev = p;
}
let step480 = 0;
prev = TFX.throwPose(0);
for (let t = 0; t <= TL.total + 0.05; t += 1 / 480) {
  const p = TFX.throwPose(t);
  step480 = Math.max(step480, Math.abs(p.armFront - prev.armFront));
  prev = p;
}
ok(step480 < step240 * 0.75,
  'pose is continuous (max arm step shrinks ' + step240.toFixed(3) + ' -> ' + step480.toFixed(3) + ' rad when the step halves)');
const rest = TFX.throwPose(TL.total + 5), zero = TFX.throwPose(-1);
ok(rest.lean === 0 && rest.armFront === 0 && zero.lean === 0 && zero.armFront === 0,
  'pose is exactly rest outside [0, total] (no expiry pop)');

// 2. windup peaks: arm hauled back before release, swung through after it
const w = TFX.throwPose(TL.windup - 1 / 240), h = TFX.throwPose(TL.windup + 0.05);
ok(w.armFront > 0.9, 'windup hauls the arm back (armFront ' + w.armFront.toFixed(2) + ' rad)');
ok(w.lean < -0.09, 'anticipation lean back at release (lean ' + w.lean.toFixed(3) + ')');
ok(h.armFront < w.armFront - 1.2, 'hurl swings the arm through (delta ' + (h.armFront - w.armFront).toFixed(2) + ' rad)');
ok(TFX.throwPose(TL.windup).armFront === TFX.throwPose(TL.windup - 1e-9).armFront ||
   Math.abs(TFX.throwPose(TL.windup).armFront - TFX.throwPose(TL.windup - 1e-9).armFront) < 1e-6,
  'pose is continuous across the release frame');

// 3. impact budget: full explosion emits 15-25 particles (incl. flash+ring);
//    a ground/ped landing (scale 0.45) is strictly smaller
const full = TFX.planImpact(1);
const small = TFX.planImpact(0.45);
const total = (p) => p.fire + p.smoke + p.chips + 1 /* flash */ + 1 /* ring */;
ok(total(full) >= 15 && total(full) <= 25,
  'full building-hit explosion budget ' + total(full) + ' particles (fire ' + full.fire + ', smoke ' + full.smoke + ', chips ' + full.chips + ')');
ok(total(small) < total(full), 'ground/ped landing puff is smaller (' + total(small) + ' < ' + total(full) + ')');
ok(total(small) <= 15, 'small landing puff within budget (' + total(small) + ')');
for (const s of [0.35, 0.5, 0.75, 1, 1.5]) { // clamped, monotone in scale
  const a = TFX.planImpact(s), b = TFX.planImpact(Math.min(1, Math.max(0.35, s - 0.1)));
  if (total(a) < total(b)) throw new Error('non-monotone budget at scale ' + s);
}
console.log('  ok  impact budget is clamped and monotone in scale');
ok(full.boom === true && small.boom === false, 'boom cue only for full-scale building hits');
ok(full.shake >= 4 && full.shake <= 6, 'shake kick 4-6 px for building hits (' + full.shake + ')');
ok(full.ringDur === 0.25 && small.ringR < full.ringR, 'shockwave ring 0.25 s, smaller radius for small impacts');
ok(full.flashW > small.flashW, 'flash frame scales with target');

// 4. ring curve: expands to the final radius and fades to zero at ringDur
const rf0 = TFX.ringFrame(0, full), rfH = TFX.ringFrame(full.ringDur / 2, full), rf1 = TFX.ringFrame(full.ringDur, full);
ok(rf0.rx < rfH.rx && rfH.rx < rf1.rx && Math.abs(rf1.rx - full.ringR) < 1e-9,
  'ring radius expands 5 -> ' + full.ringR + ' px over 0.25 s');
ok(rf1.alpha <= 0 && rf0.alpha > 0.4, 'ring fades out exactly at ringDur');
for (const p of [rf0, rfH, rf1]) if (p.ry !== p.rx / 2) throw new Error('ring is not a 2:1 iso ellipse');
console.log('  ok  ring is a 2:1 iso ellipse at every frame');

// 5. wiring guards: game.js consults the module, launches via the windup
//    clock, and hooks the explosion into both impact branches
const src = fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf8');
ok(/UproarThrowFx\.TL\.total/.test(src), 'game.js drives the windup from UproarThrowFx.TL');
ok(/!m\.throwReleased && m\.throwT <= window\.UproarThrowFx\.TL\.follow/.test(src),
  'projectile releases on the windup follow frame (not instantly)');
ok(src.includes('impactExplosion('), 'game.js defines impactExplosion');
ok(/impactExplosion\(isoX\(c\.i, c\.j\), isoY\(c\.i, c\.j\) - impactZ,\s*\n?\s*isoY\(c\.i, c\.j\), 1, c\.vx, c\.vy\)/.test(src),
  'building hits trigger the full-scale explosion');
ok(/impactExplosion\(isoX\(c\.i, c\.j\), isoY\(c\.i, c\.j\) - 8, isoY\(c\.i, c\.j\), 0\.45, c\.vx, c\.vy\)/.test(src),
  'ground/ped landings trigger the small-scale puff');
ok(/iso\.thrownCarHits\(c\.z, b\)/.test(src), 'damage still routes through thrownCarHits + damageBuilding');
ok(/kind: 'flash'/.test(src) && /kind: 'ring'/.test(src), 'flash and ring particle kinds are drawn');
ok(/c\.trailT = 0\.05/.test(src), 'in-flight trail emits on a capped 50 ms clock');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
ok(html.includes('js/throwfx.js'), 'index.html loads js/throwfx.js before game.js');
const sfx = fs.readFileSync(path.join(ROOT, 'js', 'sfx.js'), 'utf8');
ok(/boom:\s*\(\)/.test(sfx), "sfx.js defines the 'boom' cue");

if (fails) { console.error('FAIL throw/impact VFX: ' + fails + ' checks failed'); process.exit(1); }
console.log('PASS throw/impact VFX budget, timing and wiring');
