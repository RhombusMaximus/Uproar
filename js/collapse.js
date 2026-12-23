// Uproar pancake-collapse math — Astra-approved bottom-up band crush.
// Pure, dependency-free, plain script (no ES modules) so tools/test_collapse.js
// can vm-load it exactly like js/iso.js. Exposed as window.UproarCollapse.
//
// Design (docs/collapse-pancake.md): at collapse start the building's damaged
// appearance is cached once and sliced into a rigid roof cap plus N horizontal
// facade bands (screen-space slices). Bands crush bottom-up; everything above
// the failing band translates downward rigidly and unscaled; width never
// changes; the ground anchor never moves.
(function () {
  'use strict';

  // One clock in REAL seconds (collapseAge += dt; no hidden multipliers).
  var TL = {
    anticipateEnd: 0.10,   // 0.00-0.10 failure anticipation
    crushDur: 0.12,        // each band crushes over 0.12 s
    stagger: 0.30,         // band starts spread over 0.30 s (0.10 .. 0.40)
    crushEnd: 0.52,        // last band finishes crushing
    burialStart: 0.52,     // roof cap starts descending behind the rubble
    impactEnd: 0.70,       // cap fully buried; footprint becomes walkable rubble
    gone: 0.95,            // building image long gone; debris lands
    dustEnd: 1.30,         // dust fully dissipated; only rubble remains
    residue: 1.5           // crushed-band residue height (screen px, 1-2 range)
  };

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function smooth(u) { u = clamp01(u); return u * u * (3 - 2 * u); } // smoothstep
  function lerp(a, b, t) { return a + (b - a) * t; }
  // deterministic pseudo-random (same family as game.js rndSeed)
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

  // Band i (0 = BOTTOM) starts failing at 0.10 + 0.30 * i/(n-1) real seconds.
  function bandStart(i, n) {
    return TL.anticipateEnd + TL.stagger * i / Math.max(1, n - 1);
  }

  // Slice the facade (screen px height facadeH) into n bands with SHARED,
  // rounded boundaries so adjacent bands never leave a bright seam.
  // Bands are indexed bottom-to-top; each carries its original height and its
  // distance from the facade bottom edge to its own bottom edge.
  function planBands(facadeH, n) {
    n = Math.max(1, Math.round(n));
    var edges = [];
    for (var k = 0; k <= n; k++) edges.push(Math.round(facadeH * k / n));
    var bands = [];
    for (var i = 0; i < n; i++) {
      var lo = edges[i], hi = edges[i + 1];
      bands.push({
        i: i,
        fromBottom: lo,           // px above the facade bottom edge
        h: hi - lo,               // original band height (screen px)
        start: bandStart(i, n),   // staggered failure start (real s)
        joltSign: hash(i * 7 + 1) < 0.5 ? -1 : 1
      });
    }
    return { bands: bands, n: n, totalH: edges[n], facadeH: facadeH, residue: TL.residue, crushDur: TL.crushDur };
  }

  // Horizontal jitter for a band: 0 until it fails, a 2 px jolt at failure
  // onset, then 1 px for the rest of the crush. Bounded to [0, 2] px and
  // constant per band (no per-frame flicker, no independent stair-stepping —
  // callers apply one shared stack jitter so the upper mass stays coherent).
  function bandJitterMag(i, u) {
    if (u <= 0) return 0;
    return u < 0.2 ? 2 : 1;
  }

  // Evaluate all bands at collapseAge. Returns per-band current heights,
  // smoothstep crush progress, and INTEGER shared destination boundaries
  // (bottomR/topR measured upward from the ground anchor) rounded exactly
  // once from the cumulative stack so bands share edges (no seams).
  function bandFrames(plan, age) {
    var out = [];
    for (var i = 0; i < plan.bands.length; i++) {
      var bd = plan.bands[i];
      var u = clamp01((age - bd.start) / plan.crushDur);
      var crush = smooth(u);
      var residue = Math.min(plan.residue, bd.h);
      var h = lerp(bd.h, residue, crush);
      out.push({
        i: bd.i, u: u, crush: crush, start: bd.start,
        h: h, srcFromBottom: bd.fromBottom, srcH: bd.h,
        jitter: bandJitterMag(bd.i, u) * bd.joltSign
      });
    }
    // cumulative stack from the ground (band 0 sits on the ground anchor)
    var cums = [0];
    for (var j = 0; j < out.length; j++) cums.push(cums[j] + out[j].h);
    for (var k = 0; k < out.length; k++) {
      out[k].bottomR = Math.round(cums[k]);
      out[k].topR = Math.round(cums[k + 1]);
    }
    var stackH = cums[out.length];
    return {
      bands: out,
      stackH: stackH,
      lost: Math.max(0, plan.totalH - stackH) // rigid upper-mass displacement
    };
  }

  // Roof cap burial: still recognizable at 0.52, then translates down behind
  // the rubble crest with accelerating u^2 motion. The cap is NEVER scaled.
  function roofDrop(burialDist, age) {
    if (age < TL.burialStart) return 0;
    var u = clamp01((age - TL.burialStart) / (TL.impactEnd - TL.burialStart));
    return burialDist * u * u;
  }

  // Support height for a roof rider: the cap rides the top of the current
  // band stack, unscaled. Callers subtract `lost` from the rider's recorded
  // attachment offset instead, so the monster keeps his exact roof position.
  function roofSupportZ(plan, capH, age) {
    return bandFrames(plan, age).stackH + capH;
  }

  // Crush hazard window (world-space footprint kills peds/cars in here).
  function crushHazardActive(age) {
    return age >= 0.18 && age < TL.impactEnd;
  }
  // Footprint keeps blocking ordinary ground movement until impact end.
  function footprintBlocking(age) { return age < TL.impactEnd; }

  window.UproarCollapse = {
    TL: TL, clamp01: clamp01, smooth: smooth, lerp: lerp, hash: hash,
    bandStart: bandStart, planBands: planBands, bandJitterMag: bandJitterMag,
    bandFrames: bandFrames, roofDrop: roofDrop, roofSupportZ: roofSupportZ,
    crushHazardActive: crushHazardActive, footprintBlocking: footprintBlocking
  };
})();
