// Bone runtime for the Skeletor "animation_tool" export format.
// Parses the rig (bones with absolute x/y/rotation/length in the Skeletor
// canvas frame, y-down pixels + radians), resolves transforms, and can render
// a skeleton overlay plus bind sprite parts. Experimental — GROM still draws
// via pose frames; this lights up as the Skeletor rig matures (keyframes,
// bone-bound textures). Toggle with G in game.
window.BoneRig = (function () {
  let rig = null, byName = null;

  function load(jsonString) {
    try {
      rig = JSON.parse(jsonString);
      byName = {};
      rig.bones.forEach((b) => { byName[b.name] = b; });
      return true;
    } catch (e) { console.error('BoneRig load failed', e); return false; }
  }

  function resolve() {
    if (!rig) return [];
    // Skeletor's export stores bones flat with absolute x/y/rotation per bone
    // (each bone's x/y is its base in canvas px, y down, radians CW).
    return rig.bones.map((b) => {
      const x = b.x,
        y = b.y,
        a = b.rotation,
        tx = x + Math.cos(a) * b.length,
        ty = y + Math.sin(a) * b.length;
      return { name: b.name, x, y, a, tx, ty, len: b.length, parent: b.parent, connected: b.connected };
    });
  }

  // sample a bone track: keys keyed "boneName|frame": {frame, rot, x, y, interp}
  function sampleTrack(keysBybone, boneName, frame) {
    const track = keysBybone && keysBybone[boneName];
    if (!track || !track.length) return null;
    const f = Math.round(frame);
    let before = null, after = null;
    for (const k of track) {
      if (k.frame <= f) before = k;
      if (after === null && k.frame > f) { after = k; break; }
    }
    if (!before && after) before = track[0];
    if (!after) after = before;
    if (!before) return null;
    const span = (after.frame - before.frame) || 1;
    const t = Math.max(0, Math.min(1, (f - before.frame) / span));
    return {
      rot: before.rot + (after.rot - before.rot) * t,
      x: before.x + (after.x - before.x) * t,
      y: before.y + (after.y - before.y) * t
    };
  }

  function sample(animKey, frame) {
    if (!rig) return [];
    const bones = [];
    const anim = rig.animations && rig.animations[animKey || 'idle'];
    for (const rb of resolve()) {
      const pose = anim ? sampleTrack(anim.bones, rb.name, frame) : null;
      const px = rb.x + (pose ? pose.x : 0);
      const py = rb.y + (pose ? pose.y : 0);
      bones.push({ ...rb, x: px, y: py, tx: px + Math.cos(pose ? pose.rot : rb.a) * rb.len, ty: py + Math.sin(pose ? pose.rot : rb.a) * rb.len, aPose: pose ? pose.rot : rb.a });
    }
    return bones;
  }

  // skeleton debug overlay: draw around the monster's screen anchor, scaled
  function draw(ctx, bones, sx, sy, scale, flip) {
    if (!bones || !bones.length) return;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale((flip ? -scale : scale), -scale); // Skeletor y-down → screen y-up
    ctx.lineWidth = 1.5 / scale;
    for (const b of bones) {
      ctx.strokeStyle = b.connected ? '#ffe066' : '#9ecbff';
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.tx, b.ty);
      ctx.stroke();
      ctx.fillStyle = '#ff5f5f';
      ctx.beginPath();
      ctx.arc(b.x, b.y, 2.5 / scale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  return { load, resolve, sample, draw, isLoaded: () => !!rig, boneNames: () => rig ? rig.bones.map(b => b.name) : [] };
})();
