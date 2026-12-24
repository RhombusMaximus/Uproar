// Uproar throw/impact VFX math — pure, dependency-free, plain script (no ES
// modules) so tools/test_explosion.js can vm-load it exactly like js/iso.js
// and js/collapse.js. Exposed as window.UproarThrowFx.
//
// Two pure pieces:
//  1. throwPose(t) — GROM's windup->hurl pose curve (lean, arm rotations,
//     held-car offset). t is REAL seconds since the windup started; the
//     release frame is TL.windup and the hurl eases out by TL.total.
//  2. planImpact(scale) — the deterministic impact-explosion budget: particle
//     counts, ring radius, shake kick, SFX cue. All timings REAL seconds.
(function () {
  'use strict';

  var TL = {
    windup: 0.18,   // 0.00-0.18 s: arm hauls the car back, body leans back
    follow: 0.14,   // 0.18-0.32 s: hurl swings through, lean recovers to rest
    total: 0.32,
    flash: 0.08,    // impact flash: 2 frames at 24 fps
    ring: 0.25      // ground shockwave expansion
  };

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function smooth(u) { u = clamp01(u); return u * u * (3 - 2 * u); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  // GROM throw pose at age t (0..TL.total, clamped).
  //  lean     — whole-body rotation (rad; negative = anticipation lean back)
  //  armFront/armBack — shoulder rotation offsets (rad; positive swings the
  //             arm up/back, negative swings it forward through the hurl)
  //  carBack  — held-car offset along -facing (screen px) during the windup
  //  carDrop  — held-car offset downward (screen px) as the arm loads
  // Continuous everywhere; exactly 0 outside [0, total] so the pose never
  // pops when the clock starts or expires.
  function throwPose(t) {
    if (t <= 0) return { lean: 0, armFront: 0, armBack: 0, carBack: 0, carDrop: 0 };
    if (t >= TL.total) return { lean: 0, armFront: 0, armBack: 0, carBack: 0, carDrop: 0 };
    if (t < TL.windup) {
      var e = smooth(t / TL.windup);
      return { lean: -0.11 * e, armFront: 1.15 * e, armBack: 0.5 * e,
               carBack: 14 * e, carDrop: 8 * e };
    }
    // follow-through: the arm snaps forward past vertical (overshoot), the
    // body lunges forward, then both ease back to the standing pose.
    var u = (t - TL.windup) / TL.follow;              // 0..1
    var snap = smooth(Math.min(1, u * 1.5));          // fast forward swing
    var recover = smooth(clamp01((u - 0.55) / 0.45)); // ease back to rest
    var k = 1 - recover;
    return {
      lean: (-0.11 + 0.25 * snap) * k,
      armFront: (1.15 - 2.35 * snap) * k,
      armBack: (0.5 - 1.1 * snap) * k,
      carBack: 0, carDrop: 0
    };
  }

  // Impact-explosion budget, scaled by target: 1 = full building hit,
  // 0.45 = ground/pedestrian landing puff. Deterministic (no randomness) so
  // the emission totals are testable: full explosion emits fire+smoke+chips
  // particles plus one flash and one ring, all inside the 15-25 budget.
  function planImpact(scale) {
    var s = Math.max(0.35, Math.min(1, scale));
    return {
      flash: true,
      flashW: Math.round(34 + 40 * s),   // flash square side, screen px
      fire: Math.round(3 + 5 * s),      // warm stepped-stamp puffs
      smoke: Math.round(2 + 3 * s),     // gray dust puffs (DUST_STAMPS)
      chips: Math.round(3 + 5 * s),     // directional debris chips
      ring: true,
      ringR: Math.round(14 + 26 * s),   // final shockwave radius, screen px
      ringDur: TL.ring,
      shake: Math.round(3 + 3 * s),     // screen-shake kick, px (decays 30/s)
      boom: s >= 0.75                   // full boom vs small splat cue
    };
  }

  // Shockwave ring at age t (0..ringDur): expanding iso ellipse (rx with
  // ry = rx/2) fading out; radius grows smoothly to r1.
  function ringFrame(t, plan) {
    var u = clamp01(t / (plan.ringDur || TL.ring));
    var r1 = plan.ringR || 40;
    return { rx: lerp(5, r1, smooth(u)), ry: lerp(2.5, r1 / 2, smooth(u)),
             alpha: 0.55 * (1 - u) };
  }

  window.UproarThrowFx = {
    TL: TL, clamp01: clamp01, smooth: smooth, lerp: lerp,
    throwPose: throwPose, planImpact: planImpact, ringFrame: ringFrame
  };
})();
