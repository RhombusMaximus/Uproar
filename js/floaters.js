// UPROAR combat/reward callout layout. Plain script, no dependencies.
(function () {
  'use strict';
  const MAX_FLOATERS = 10;
  const LINE_HEIGHT = 22;

  function text(f) {
    return f.count > 1 ? f.baseTxt + ' ×' + f.count : (f.baseTxt || f.txt);
  }

  function isInformational(f) {
    return f.color === '#9aa0a6' || f.color === '#9ecbff';
  }

  function add(list, incoming) {
    const f = Object.assign({ count: 1 }, incoming);
    f.baseTxt = f.baseTxt || f.txt;
    // A single contact can emit a reward, a hit label, and several civilian
    // rewards. Coalesce only matching nearby events; unlike generic capping,
    // this preserves the number of score/damage events in the multiplier.
    const duplicate = list.find(o => o.baseTxt === f.baseTxt && o.color === f.color &&
      o.life > 0.9 && Math.abs(o.x - f.x) < 120 && Math.abs(o.y - f.y) < 80);
    if (duplicate) {
      duplicate.count++;
      duplicate.life = Math.max(duplicate.life, f.life);
      duplicate.x = f.x;
      duplicate.y = f.y;
      duplicate.txt = text(duplicate);
      return duplicate;
    }
    if (list.length >= MAX_FLOATERS) {
      // Status/whiff spam is expendable. Only expire an important callout when
      // the burst consists entirely of important, distinct events.
      let victim = list.findIndex(isInformational);
      if (victim < 0 && isInformational(f)) return null;
      if (victim < 0) {
        const matching = list.find(o => o.baseTxt === f.baseTxt && o.color === f.color);
        if (matching) {
          matching.count++;
          matching.life = Math.max(matching.life, f.life);
          matching.txt = text(matching);
          return matching;
        }
        victim = 0;
      }
      list.splice(victim, 1);
    }
    list.push(f);
    return f;
  }

  function layout(list, cam, measure) {
    const placed = [];
    const ordered = list.slice().sort((a, b) => (a.y - b.y) || (a.x - b.x));
    for (const f of ordered) {
      const label = text(f);
      const item = { f, txt: label, x: f.x - cam.x, y: f.y - cam.y, w: measure(label) };
      // Search upward for a free slot. World coordinates and drift are untouched.
      let collides = true;
      while (collides) {
        collides = false;
        for (const other of placed) {
          if (Math.abs(item.x - other.x) < (item.w + other.w) / 2 + 6 &&
              Math.abs(item.y - other.y) < LINE_HEIGHT) {
            item.y = other.y - LINE_HEIGHT;
            collides = true;
          }
        }
      }
      placed.push(item);
    }
    return placed;
  }

  window.UproarFloaters = { MAX_FLOATERS, LINE_HEIGHT, add, layout, text };
}());
