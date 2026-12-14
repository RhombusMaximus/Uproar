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
    // Runtime semantics: parentless bones have ABSOLUTE x/y/rotation (the
    // gator rig); parented bones have parent-LOCAL offsets and parent-relative
    // rotation — world = parentWorld + R(parentWorldAngle)·offset,
    // worldAngle = parentWorldAngle + rotation. Bones must be ordered
    // parent-first (the forge exports them that way).
    const world = {};
    const out = [];
    for (const b of rig.bones) {
      let x, y, a;
      if (b.parent && b.parent in world) {
        const pw = world[b.parent];
        const ca = Math.cos(pw.a), sa = Math.sin(pw.a);
        x = pw.x + b.x * ca - b.y * sa;
        y = pw.y + b.x * sa + b.y * ca;
        a = pw.a + b.rotation;
      } else {
        x = b.x; y = b.y; a = b.rotation;
      }
      world[b.name] = { x, y, a };
      const tx = x + Math.cos(a) * b.length,
        ty = y + Math.sin(a) * b.length;
      out.push({ name: b.name, x, y, a, tx, ty, len: b.length, parent: b.parent, connected: b.connected });
    }
    return out;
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
    // one-and-only FK composition here (from RAW rig bones, parent-first).
    // parentless bones: absolute base + deltas. parented: offset rotates with
    // the parent, rotation/deltas parent-relative.
    const bones = [];
    const anim = rig.animations && rig.animations[animKey || 'idle'];
    const world = {};
    for (const b of rig.bones) {
      const pose = anim ? sampleTrack(anim.bones, b.name, frame) : null;
      let x, y, a;
      if (b.parent && world[b.parent]) {
        const pw = world[b.parent];
        const ca = Math.cos(pw.a), sa = Math.sin(pw.a);
        x = pw.x + b.x * ca - b.y * sa + (pose ? pose.x : 0);
        y = pw.y + b.x * sa + b.y * ca + (pose ? pose.y : 0);
        a = pw.a + b.rotation + (pose ? pose.rot : 0);
      } else {
        x = b.x + (pose ? pose.x : 0);
        y = b.y + (pose ? pose.y : 0);
        a = b.rotation + (pose ? pose.rot : 0);
      }
      world[b.name] = { x, y, a };
      const tx = x + Math.cos(a) * b.length, ty = y + Math.sin(a) * b.length;
      bones.push({ name: b.name, x, y, a, tx, ty, len: b.length, parent: b.parent, connected: b.connected });
    }
    return bones;
  }

  // skeleton debug overlay: draw around the monster's screen anchor, scaled
  function draw(g2, bones, sx, sy, scale, flip) {
    if (!bones || !bones.length) return;
    g2.save();
    g2.translate(sx, sy);
    g2.scale((flip ? -scale : scale), -scale); // Skeletor y-down → screen y-up
    g2.lineWidth = 1.5 / scale;
    for (const b of bones) {
      g2.strokeStyle = b.connected ? '#ffe066' : '#9ecbff';
      g2.beginPath();
      g2.moveTo(b.x, b.y);
      g2.lineTo(b.tx, b.ty);
      g2.stroke();
      g2.fillStyle = '#ff5f5f';
      g2.beginPath();
      g2.arc(b.x, b.y, 2.5 / scale, 0, Math.PI * 2);
      g2.fill();
    }
    g2.restore();
  }

  // draw a texture bound to a sampled bone: sways/rotates with the bone's delta
  function drawSpriteAt(bones, boneName, img, sx, sy, scale, flip, opts) {
    opts = opts || {};
    const b = bones.find(x => x.name === boneName);
    if (!b || !img) return;
    const g = window.__uproar && window.__uproar.__ctx;
    if (!g) return;
    g.save();
    g.translate(sx + (opts.dx || 0) * scale, sy + (opts.dy || 0) * scale);
    if (flip) g.scale(-1, 1);
    g.scale(scale, scale);
    g.rotate(b.a - (opts.restAngle || 0) + (opts.restAngle === undefined ? b.a * 0 : 0));
    const w = opts.w || img.width, h = opts.h || img.height;
    g.drawImage(img, -w / 2, -h / 2, w, h);
    g.restore();
  }

  return { load, resolve, sample, draw, drawSpriteAt,
           isLoaded: () => !!rig, boneNames: () => rig ? rig.bones.map(b => b.name) : [],
           sampleClip: (name) => (rig.animations && rig.animations[name]) || null,
           clipFrame: (anim, f) => anim && anim.bones ? null : null };
})();
