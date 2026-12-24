#!/usr/bin/env node
'use strict';
// Deterministic validation of the articulated climb composite:
//  1. the forge 'climb' clip follows the existing clip JSON structure
//     (same bones/parts as the other GROM clips, monotonic keyframes),
//  2. the clip encodes alternating arm-over-head reaches with opposing leg
//     pumps and tail sway,
//  3. js/game.js wires the composite into the climb/topout render path only
//     (roof/ground rendering untouched), and the boot loop fetches the clip.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const fail = (m) => { console.error('FAIL ' + m); process.exit(1); };

const clip = JSON.parse(fs.readFileSync(
  path.join(ROOT, 'tools/rigforge/character/grom/build/climb_clip.json'), 'utf8'));
const walk = JSON.parse(fs.readFileSync(
  path.join(ROOT, 'tools/rigforge/character/grom/build/walk_clip.json'), 'utf8'));

// 1. structure: same export format, same rig bones/parts as the other clips
if (clip.format !== walk.format || clip.version !== walk.version) fail('clip format/version mismatch');
if (JSON.stringify(clip.bones) !== JSON.stringify(walk.bones)) fail('clip rig bones differ from the GROM rig');
if (JSON.stringify(clip.parts) !== JSON.stringify(walk.parts)) fail('clip parts differ from the GROM rig');
const anim = clip.animations.climb;
if (!anim) fail('missing animations.climb');
if (anim.fps !== 24 || anim.loop !== true || !(anim.end >= 12)) fail('bad clip header');
for (const name of ['Arm L', 'Arm R', 'Leg L1', 'Leg R1', 'Tail 1', 'Neck']) {
  const t = anim.bones[name];
  if (!t || t.length < 2) fail('missing track ' + name);
  for (let i = 1; i < t.length; i++) {
    if (!(t[i].frame > t[i - 1].frame)) fail('non-monotonic keyframes in ' + name);
    if (t[i].frame >= anim.end) fail('keyframe beyond clip end in ' + name);
  }
  if (t[0].frame !== 0) fail('track must start at frame 0: ' + name);
  for (const k of t) if (!Number.isFinite(k.rot)) fail('non-numeric rot in ' + name);
}

// 2. motion semantics: alternating arm phases, opposing leg pumps, sway
const rot = (name) => anim.bones[name].map(k => k.rot);
const corr = (a, b) => {
  const n = a.length, ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return num / Math.sqrt(da * db);
};
const armL = rot('Arm L'), armR = rot('Arm R');
if (corr(armL, armR) > -0.9) fail('arm tracks are not anti-phase (alternating reach)');
if (Math.max(...armL) < 2.0 || Math.min(...armL) > 0.3) fail('left arm does not sweep hang->overhead');
if (Math.max(...armR) < 2.0 || Math.min(...armR) > 0.3) fail('right arm does not sweep hang->overhead');
if (corr(armL, rot('Leg L1')) > -0.9) fail('left leg pump not opposed to left arm reach');
if (corr(armR, rot('Leg R1')) > -0.9) fail('right leg pump not opposed to right arm reach');
if (Math.max(...rot('Tail 1').map(Math.abs)) < 0.05) fail('tail does not sway');

// 3. draw-path wiring (source checks, in repo test style)
const src = fs.readFileSync(path.join(ROOT, 'js/game.js'), 'utf8');
if (!src.includes("'climb'")) fail('climb clip not fetched at boot');
if (!/for \(const clip of \[[^\]]*'climb'/.test(src)) fail('boot clip list missing climb');
for (const marker of ['drawClimbBones', 'climb_clip.json', 'GROM_CLIMB_BONES',
  "GMROM_CLIPS.climb"]) {
  if (!src.includes(marker)) fail('draw path missing marker: ' + marker);
}
// composite only fires inside the climb/topout back-view branch: the tail
// layer is drawn before the grom_back body, limbs after, and the branch is
// gated on (m.on === 'climb' || m.on === 'topout').
const branch = src.match(/if \(\(m\.on === 'climb' \|\| m\.on === 'topout'\) && climbBack[\s\S]*?\} else if \(gromAnim/);
if (!branch) fail('climb back-view branch not found');
if (!/drawClimbBones\(m, crouch, 'tail'\)/.test(branch[0])) fail('tail layer not composited behind the back view');
if (!/drawClimbBones\(m, crouch, 'limbs'\)/.test(branch[0])) fail('limb layer not composited over the back view');
// roof/ground path untouched: the articulated ground branch still exists and
// the composite helpers are not referenced by it
if (!/else if \(gromAnim && partsReady\)/.test(src)) fail('ground/roof articulated branch lost');
const groundBranch = src.match(/else if \(gromAnim && partsReady\) \{[\s\S]*?\n    \} else if \(m\.on === 'climb/);
if (groundBranch && /drawClimbBones/.test(groundBranch[0])) fail('climb composite leaked into ground render');
// anchors cover shoulders, hips, and tail base
for (const a of ['shoulderL', 'shoulderR', 'hipL', 'hipR', 'tail']) {
  if (!src.includes(a + ':')) fail('missing composite anchor ' + a);
}
console.log('PASS climb clip structure (6 tracks, monotonic keys) + alternating phases ' +
  '(arm corr ' + corr(armL, armR).toFixed(3) + ') + draw-path wiring (climb/topout only)');
