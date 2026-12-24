// Uproar story-banded (per-floor) structural damage — prototype.
// Pure, dependency-free, plain script (no ES modules) so tools/test_stories.js
// can vm-load it exactly like js/collapse.js. Exposed as window.UproarStories.
//
// Design:
// - A building derives N stories from its walkable facade height roofH:
//   N = clamp(round(roofH / STORY_PX), 1, MAX_STORIES). STORY_PX = 32 gives
//   tall masters 5-8 stories and corner shops 1-2 at the shipped draw scales.
// - Story k occupies the z band [k*STORY_PX, (k+1)*STORY_PX); z is the same
//   height axis the climb/roof/fall systems already use.
// - Each story has an independent damage pool capped at STORY_CAP_FRAC of the
//   building's max HP: destroying ONE story costs half the building's total
//   HP regardless of story count, so focused attacks are a shortcut, not a
//   trivial win.
// - Consequences (returned by hitStory, applied by game.js):
//   * damage > half a story  -> one-time hp "bleed" (BLEED_FRAC of maxHp)
//   * BOTTOM story destroyed -> foundation failure: instant collapse
//   * MIDDLE/TOP story destroyed -> "weaken": sever bleed (SEVER_FRAC) and the
//     building's effective height shrinks by STORY_PX (prototype stand-in for
//     a full upper-floor pancake sever, which is out of scope).
(function () {
  'use strict';

  var STORY_PX = 32;        // nominal story height in facade px
  var MAX_STORIES = 8;      // clamp so the tallest masters slice to 8 bands
  var STORY_CAP_FRAC = 0.5; // HP needed to fully destroy one story (x maxHp)
  var BLEED_FRAC = 0.12;    // one-time total-HP bleed at >50% story damage
  var BLEED_AT = 0.5;       // story-damage fraction that first triggers bleed
  var SEVER_FRAC = 0.25;    // total-HP bleed when a non-bottom story dies
  var SEVER_DROP = STORY_PX; // effective-height loss per destroyed story

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // N stories from the walkable facade height (px).
  function storyCount(roofH) {
    return clamp(Math.round(roofH / STORY_PX), 1, MAX_STORIES);
  }

  // Fresh per-story damage state for a building of this facade height.
  function initStories(roofH) {
    var n = storyCount(roofH), arr = [];
    for (var k = 0; k < n; k++)
      arr.push({ dmg: 0, frac: 1, dead: false, bled: false });
    return arr;
  }

  // Story band for a height z (climber z, car impact z, roofline...).
  // Half-open bands [k*STORY_PX, (k+1)*STORY_PX); anything above the top of
  // the top story clamps onto the top story (roof punch-down).
  function storyAt(z, n) {
    n = Math.max(1, n | 0);
    return clamp(Math.floor(z / STORY_PX), 0, n - 1);
  }

  // Facade-relative screen band of story k: [yLo, yHi] measured UP from the
  // sprite's bottom anchor, tiling the walkable facade height exactly.
  function storyBand(roofH, k) {
    var n = storyCount(roofH);
    var h = roofH / n;
    return { lo: k * h, hi: (k + 1) * h };
  }

  // Apply one hit of `dmg` at height `z` to a story array. Returns the effects
  // game.js must apply; PURE — no DOM, no score, no floaters here.
  // Hits on an already-dead story propagate DOWN to the next intact story
  // (punching through a collapsed floor loads the floor below it).
  function hitStory(stories, dmg, maxHp, z) {
    var n = stories.length;
    var k = storyAt(z, n);
    while (k > 0 && stories[k].dead) k--;
    var st = stories[k];
    var out = {
      story: k, frac: st.frac, destroyed: false, bleed: 0,
      foundation: false, sever: false, severBleed: 0, severDrop: 0
    };
    if (st.dead) return out;               // whole column already gone (k=0)
    st.dmg += dmg;
    st.frac = Math.max(0, 1 - st.dmg / (maxHp * STORY_CAP_FRAC));
    out.frac = st.frac;
    if (!st.bled && st.frac < BLEED_AT && st.frac > 0) {
      st.bled = true;
      out.bleed = maxHp * BLEED_FRAC;      // structural strain bleeds total HP
    }
    if (st.frac <= 0 && !st.dead) {
      st.dead = true;
      out.destroyed = true;
      out.frac = 0;
      if (k === 0) {
        out.foundation = true;             // bottom story gone: pancake time
      } else {
        out.sever = true;
        out.severBleed = maxHp * SEVER_FRAC;
        out.severDrop = SEVER_DROP;        // effective height shrinks
      }
    }
    return out;
  }

  window.UproarStories = {
    STORY_PX: STORY_PX, MAX_STORIES: MAX_STORIES,
    STORY_CAP_FRAC: STORY_CAP_FRAC, BLEED_FRAC: BLEED_FRAC,
    SEVER_FRAC: SEVER_FRAC, SEVER_DROP: SEVER_DROP,
    storyCount: storyCount, initStories: initStories,
    storyAt: storyAt, storyBand: storyBand, hitStory: hitStory
  };
})();
