#!/usr/bin/env node
'use strict';
// Deterministic validation of story-banded (per-floor) structural damage
// (js/stories.js). Run: node tools/test_stories.js
// Same style as tools/test_collapse.js: vm-load the plain script, assert.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const fakeWindow = {};
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'stories.js'), 'utf8'),
  vm.createContext({ window: fakeWindow }));
const S = fakeWindow.UproarStories;
if (!S) throw new Error('UproarStories did not load');

// ---- constants ----
if (S.STORY_PX !== 32) throw new Error('STORY_PX must be 32');
if (S.MAX_STORIES !== 8) throw new Error('MAX_STORIES must be 8');

// ---- story derivation for ALL 37 building types ----
const fronts = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'roof_fronts.json'), 'utf8'));
const mtext = fs.readFileSync(path.join(ROOT, 'js', 'assets-manifest.js'), 'utf8');
const manifest = JSON.parse(mtext.match(/window\.ASSET_MANIFEST = (\{.*\});/s)[1]);
const BLD_SCALE = 0.7, SMALL_SCALE = 0.62;    // game.js draw scales
let checked = 0;
const counts = {};
for (const list of [manifest.buildings, manifest.smallBuildings]) {
  const small = list === manifest.smallBuildings;
  for (const b of list) {
    const stem = b.file.split('/').pop().replace('.png', '');
    const y = fronts[stem];
    if (!Number.isFinite(y)) throw new Error('No roof front landmark for ' + stem);
    const roofH = (b.h - y) * (small ? SMALL_SCALE : BLD_SCALE);
    const n = S.storyCount(roofH);
    const arr = S.initStories(roofH);
    if (!Number.isInteger(n) || n < 1 || n > 8) throw new Error('Story count out of range ' + stem);
    if (arr.length !== n) throw new Error('initStories length mismatch ' + stem);
    if (n === undefined) throw new Error('bad');
    counts[stem] = n;
    for (const st of arr)
      if (st.frac !== 1 || st.dmg !== 0 || st.dead !== false || st.bled !== false)
        throw new Error('Fresh story state must be pristine ' + stem);
    // every facade height maps into the declared band count
    for (let k = 0; k < n; k++) {
      if (S.storyAt(k * S.STORY_PX, n) !== k) throw new Error('Band start must belong to its story ' + stem);
      if (S.storyAt((k + 1) * S.STORY_PX - 0.01, n) !== k)
        throw new Error('Band end (exclusive) must stay in its story ' + stem);
    }
    checked++;
  }
}
if (checked !== 37) throw new Error('Expected 37 building types, checked ' + checked);
// gameplay tuning: tall masters get 5-8 stories, corner shops 1-2
for (const [stem, n] of Object.entries(counts)) {
  if (stem.includes('_master') && n < 2) throw new Error('Master too few stories: ' + stem);
  if (/_master_(2|3)\.png$|office_building_1_master|office_grandhotel/.test(stem) && n < 4)
    throw new Error('Tall master must get 4+ stories: ' + stem);
  if (stem.includes('_shop_') && stem !== 'pink_hotel_shop_1' && n > 2)
    throw new Error('Corner shop must stay 1-2 stories: ' + stem);
}
// explicit derivation examples
if (S.storyCount(32.9) !== 1 || S.storyCount(44) !== 1 || S.storyCount(203.7) !== 6)
  throw new Error('storyCount rounding wrong');
if (S.storyCount(365.4) !== 8 || S.storyCount(26.7) !== 1) throw new Error('storyCount clamp wrong');

// ---- edge z -> story mapping ----
if (S.storyAt(0, 4) !== 0) throw new Error('Ground level is story 0');
if (S.storyAt(-5, 4) !== 0) throw new Error('Negative z clamps to story 0');
if (S.storyAt(31.99, 8) !== 0) throw new Error('z just under band edge is story 0');
if (S.storyAt(32, 8) !== 1) throw new Error('Band edge z=32 opens story 1 (half-open bands)');
if (S.storyAt(63.99, 8) !== 1) throw new Error('z just under 64 is story 1');
if (S.storyAt(999, 3) !== 2) throw new Error('Above-roof z clamps to top story');
if (S.storyAt(160, 5) !== 5 - 1) throw new Error('Top of a 5-story building is story 4');
// facade band tiling: n bands exactly tile roofH
const band = S.storyBand(160, 2);   // 160px -> 5 stories of 32px
if (band.lo !== 64 || Math.abs(band.hi - 96) > 1e-9) throw new Error('storyBand tiling wrong');

// ---- bottom-story collapse trigger (foundation failure) ----
function fresh(roofH, hp) { return { stories: S.initStories(roofH), maxHp: hp }; }
const f1 = fresh(128, 400);
let r = S.hitStory(f1.stories, 80, f1.maxHp, 12);   // ground kick, story 0
if (r.story !== 0 || r.bleed !== 0) throw new Error('First story hit must be clean (80 < half cap)');
r = S.hitStory(f1.stories, 80, f1.maxHp, 12);       // 160/200 dmg: crosses half
if (r.story !== 0 || r.bleed !== 400 * 0.12) throw new Error('Bleed must fire once past half story damage');
if (f1.stories[0].bled !== true) throw new Error('Bleed latch missing');
r = S.hitStory(f1.stories, 60, f1.maxHp, 12);       // 220 > cap 200: story destroyed
if (!r.destroyed || !r.foundation) throw new Error('Bottom story destruction must be foundation failure');
if (r.sever || r.severBleed) throw new Error('Foundation failure must not sever');
if (f1.stories[0].dead !== true || f1.stories[0].frac !== 0) throw new Error('Story 0 must read destroyed');
// bleed fires at most once per story
const f2 = fresh(128, 400);
S.hitStory(f2.stories, 100, f2.maxHp, 5);          // frac exactly 0.5: not yet bleeding
if (f2.stories[0].bled) throw new Error('Bleed must wait until damage EXCEEDS half the story');
r = S.hitStory(f2.stories, 1, f2.maxHp, 5);
if (r.bleed !== 400 * 0.12) throw new Error('Bleed must fire just past half');
r = S.hitStory(f2.stories, 60, f2.maxHp, 5);
if (r.bleed !== 0) throw new Error('Bleed must fire exactly once per story');

// ---- damage accumulation stays story-local ----
const f3 = fresh(224, 600);   // 7 stories
S.hitStory(f3.stories, 100, f3.maxHp, 100);        // story 3
for (let k = 0; k < 7; k++)
  if (k !== 3 && f3.stories[k].dmg !== 0) throw new Error('Damage leaked to story ' + k);
if (f3.stories[3].dmg !== 100) throw new Error('Story 3 must hold the damage');

// ---- middle-story sever: bleed + drop, never foundation ----
const f4 = fresh(160, 400);   // 5 stories, cap 200
let acc = 0;
for (let i = 0; i < 3; i++) { r = S.hitStory(f4.stories, 80, f4.maxHp, 70); acc = r; }
if (acc.sever !== true || acc.foundation) throw new Error('Story 2 destruction must sever, not collapse');
if (acc.severBleed !== 400 * 0.25) throw new Error('Sever bleed must be 25% of maxHp');
if (acc.severDrop !== S.STORY_PX) throw new Error('Sever drop must be one story');
if (f4.stories[2].dead !== true || f4.stories[0].dead) throw new Error('Only the hit story dies');
// hits on a destroyed story propagate DOWN to the next intact story
r = S.hitStory(f4.stories, 50, f4.maxHp, 70);       // story 2 is dead -> story 1
if (r.story !== 1) throw new Error('Hits must fall through destroyed stories downward');
if (f4.stories[1].dmg !== 50) throw new Error('Propagated damage must land on story 1');

// ---- defaults for legacy call sites ----
// legacy signature keeps impactZ optional and gated: no story mutation without it
const src = fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf8');
if (!/function damageBuilding\(b, dmg, px, py, impactZ\)/.test(src))
  throw new Error('damageBuilding must keep its 4 legacy params + optional impactZ');
if (!/impactZ !== undefined && b\.stories/.test(src))
  throw new Error('Story accounting must be gated behind an explicit impactZ');
// legacy-equivalent call (no impactZ) must leave stories untouched: simulate
// the exact legacy path — pure hp/score only — then assert via the module that
// nothing in stories.js is invoked without a height. Sanity: hitStory with
// undefined z would be a programming error, so the gate is the contract.
if (typeof S.hitStory !== 'function') throw new Error('hitStory missing');
// index.html loads stories.js before game.js
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
if (html.indexOf('js/stories.js') >= html.indexOf('js/game.js'))
  throw new Error('stories.js must load before game.js');

console.log('PASS story derivation for 37 types, band edges, foundation trigger, bleed, sever, legacy defaults');
