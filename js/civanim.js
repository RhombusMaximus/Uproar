// Civilian variant draw helper — plain script (no ES modules, file://
// compatible). Extracted from drawPed so the 2-frame walk cycle and the
// shadow-ellipse fix live in one focused place. The Tony Rico path stays in
// game.js; this module only handles the cut/population variant sprites
// (single-figure foot-anchored PNGs).
//
// Exposes window.UproarCivAnim.drawVariantPed(ctx, p, img, cam, iso) which:
//   - translates to the ped's screen position FIRST (shadow ellipse lands at
//     the ped's feet, not at canvas (0, 0) — the bug the parent flagged),
//   - clips the sprite into upper-body + lower-legs rectangles,
//   - applies a small alternating horizontal leg offset driven by animT
//     when the ped is wandering or fleeing (idle = no leg offset),
//   - keeps the existing vertical bob and west-facing flip,
//   - preserves the dead rotate/fade branch.
(function () {
  'use strict';

  // Phase frequency: one full 2-step leg cycle every (1 / LEG_HZ) seconds of
  // ped-time. animT advances at ~6/s for wander and ~11/s for flee (see
  // game.js updatePeds); 0.45 × 2 = 0.9 — wander legs alternate at ~2.7 Hz,
  // flee at ~5 Hz. Subtler than real life on purpose.
  const LEG_HZ = 0.45;
  // Fraction of the sprite height that counts as "legs" (the lower strip we
  // clip off and animate). Top portion is treated as the upper body.
  const LEG_FRAC = 0.40;
  // Pixel offset the legs swing by. Kept small — the cut sprites are stylized
  // and a big offset reads as "broken", not "walking".
  const LEG_OFFSET_PX = 1.6;
  // Door/window-scale pedestrians: every cut or generated variant uses the
  // same final height, regardless of its source canvas size.
  const PED_HEIGHT = 18;

  function drawVariantPed(ctx, p, img, cam, iso) {
    const sx = iso.isoX(p.i, p.j) - cam.x;
    const sy = iso.isoY(p.i, p.j) - cam.y;
    const h = PED_HEIGHT;
    const legOffset = LEG_OFFSET_PX * h / 48;
    ctx.save();
    // translate BEFORE drawing the shadow ellipse — fix for the previous
    // (0, 0) bug.
    ctx.translate(sx, sy);
    // ground shadow — matches Tony Rico path proportions.
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 0, h * 0.25, h * 0.09375, 0, 0, Math.PI * 2);
    ctx.fill();

    // death tilt + fade (preserved from the original drawPed variant path)
    if (p.state === 'dead') {
      ctx.rotate(1.5);
      ctx.translate(-h * 0.35, 0);
      ctx.globalAlpha = 0.85;
    }
    // facing flip — west-ish facings mirror the sprite
    const face = (p.dir >= 1 && p.dir <= 3) ? -1 : 1;
    ctx.scale(face, 1);

    const walking = (p.state === 'wander' || p.state === 'flee');
    // vertical bob (preserved from the original)
    const bob = walking ? Math.abs(Math.sin(p.animT * 3)) * 3 * h / 48 : 0;

    const s2 = h / img.height;
    // split sprite into body + legs
    const bodySrcH = img.height * (1 - LEG_FRAC);
    const legsSrcH = img.height - bodySrcH;
    const bodyDstH = bodySrcH * s2;
    const legsDstH = legsSrcH * s2;

    // Upper body stays coherent (no leg offset)
    ctx.drawImage(
      img,
      0, 0, img.width, bodySrcH,
      -img.width * s2 / 2, -h - bob, img.width * s2, bodyDstH
    );

    if (walking) {
      // 2-frame walk cycle: phase 0/1 alternates with animT
      const phase = Math.floor(p.animT * LEG_HZ * 2) % 2;
      const dx = phase === 0 ? -legOffset : legOffset;
      ctx.drawImage(
        img,
        0, bodySrcH, img.width, legsSrcH,
        -img.width * s2 / 2 + dx, -h + bodyDstH,
        img.width * s2, legsDstH
      );
    } else {
      // idle / dead — legs stay aligned with the body (no swing offset)
      ctx.drawImage(
        img,
        0, bodySrcH, img.width, legsSrcH,
        -img.width * s2 / 2, -h + bodyDstH,
        img.width * s2, legsDstH
      );
    }
    ctx.restore();
  }

  // Expose phase + offset computation for unit tests / read-backs.
  function phaseFor(p) {
    const walking = (p.state === 'wander' || p.state === 'flee');
    if (!walking) return 0;
    return Math.floor(p.animT * LEG_HZ * 2) % 2;
  }
  function legOffsetPx(phase) {
    return phase === 0 ? -LEG_OFFSET_PX : LEG_OFFSET_PX;
  }

  window.UproarCivAnim = {
    drawVariantPed: drawVariantPed,
    phaseFor: phaseFor,
    legOffsetPx: legOffsetPx,
    constants: { LEG_HZ: LEG_HZ, LEG_FRAC: LEG_FRAC, LEG_OFFSET_PX: LEG_OFFSET_PX, PED_HEIGHT: PED_HEIGHT }
  };
})();
