// Per-asset window geometry shared by world generation and rendering.
(function () {
  'use strict';

  function fromSource(sl, img, scale, random) {
    const custom = sl.x !== undefined;
    const w = custom ? sl.w * scale : 14;
    const h = custom ? Math.max(2, sl.h - Math.abs(sl.shear) * sl.w) * scale : 15;
    const dx = custom ? (sl.x + sl.w / 2 - img.width / 2) * scale : (sl.nx - 0.5) * img.width * scale;
    const dy = custom ? (sl.y + sl.h / 2 - img.height) * scale : -(1 - sl.ny) * img.height * scale;
    const occupiable = custom ? !!sl.occupiable && h >= 8 : true;
    const openable = custom ? (sl.openable !== undefined ? !!sl.openable : !!sl.occupiable) : true;
    return { id: sl.id || null, kind: sl.kind || 'window', street: sl.street !== false, dx, dy, v: Math.abs(dy), w, h,
      shear: custom ? sl.shear : dx < 0 ? 0.5 : -0.5,
      occupiable, openable, openAmount: 0, targetOpen: 0,
      cycleT: sl.kind === 'door' ? 2 + hashId(sl.id) % 180 / 60 : 0,
      entered: 0, exited: 0,
      occ: occupiable && random() < 0.45, eaten: false };
  }

  function occupantBox(w, ped, baseHeight, scale) {
    const inset = Math.min(scale, w.w * 0.05, w.h * 0.05);
    const h = Math.min(baseHeight * scale, w.h * 0.75, w.h - 2 * inset,
      w.w * 0.65 * ped.height / ped.width);
    const width = h * ped.width / ped.height;
    return { x: -width / 2, y: w.h / 2 - h - inset, w: width, h };
  }

  function screenPos(b, w, camx, camy, iso) {
    const sx = iso.isoX(b.bx + b.fw, b.by + b.fh) - camx;
    const sy = iso.isoY(b.bx + b.fw, b.by + b.fh) - camy;
    if (w.dx !== undefined) return { x: sx + w.dx, y: sy + w.dy, v: w.v, rowH: w.h || 20 };
    const faceLen = (w.face === 'S' ? b.fw : b.fh) * 64 * 0.8;
    const step = faceLen / Math.max(1, w.cols || 4);
    const along = (w.col + 0.5) * step;
    const dirX = w.face === 'S' ? -1 : 1;
    const rowH = Math.max(26, (b.roofH * 0.55) / Math.max(1, w.floors));
    return { x: sx + dirX * along,
      y: sy - Math.abs(dirX * along) * 0.5 - rowH * (w.row + 0.75),
      v: rowH * (w.row + 0.75), rowH };
  }

  function setWindowOpen(w, open) {
    if (!w.openable) { w.targetOpen = 0; return false; }
    w.targetOpen = open ? 1 : 0;
    return true;
  }

  function advanceWindow(w, dt) {
    if (!w.openable) { w.openAmount = 0; w.targetOpen = 0; return 0; }
    const duration = w.targetOpen ? 18 / 60 : 24 / 60;
    const delta = dt / duration * (w.targetOpen ? 1 : -1);
    w.openAmount = Math.max(0, Math.min(1, w.openAmount + delta));
    if (Math.abs(w.openAmount - w.targetOpen) < 1e-6) w.openAmount = w.targetOpen;
    return w.openAmount;
  }

  function doorLeafBox(w) {
    return { x: -w.w / 2 - (w.openAmount || 0) * w.w * 0.8,
      y: -w.h / 2, w: w.w, h: w.h };
  }

  function hashId(id) {
    let h = 2166136261;
    for (const ch of String(id || '')) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
    return h >>> 0;
  }

  function doorApproach(b, d) {
    const along = Math.abs(d.dx) / 64;
    if (d.shear > 0) return { i: b.bx + b.fw - along, j: b.by + b.fh + 0.45 };
    return { i: b.bx + b.fw + 0.45, j: b.by + b.fh - along };
  }

  window.UproarWindows = { fromSource, occupantBox, screenPos, setWindowOpen, advanceWindow, doorLeafBox, hashId, doorApproach };
})();
