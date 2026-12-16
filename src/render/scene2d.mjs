// 自研 Canvas 2D 平面图渲染器。只从 rt 读取当前状态与视图，不自行持久化或改写业务状态。
import { FONT, FURN_MAP, DEV_MAP } from '../core/catalog.mjs';
import { DRAW, rrPath } from './shapes2d.mjs';
import { worldToScreen, toLocal, aabbOf, rectsOverlap } from '../core/geometry.mjs';

export function createScene2D(rt) {
  const { ctx, state, view } = rt;
  const toScreen = (wx, wy) => worldToScreen(wx, wy, view);

  function drawGrid(W, H) {
    const S = view.scale;
    const step = S >= 34 ? 0.5 : 1;
    const x0 = Math.floor(view.x / step) * step;
    const y0 = Math.floor(view.y / step) * step;
    const x1 = view.x + W / S;
    const y1 = view.y + H / S;
    for (let x = x0; x <= x1 + step; x += step) {
      const sp = toScreen(x, 0).x;
      const isMajor = Math.abs(x - Math.round(x)) < 1e-6;
      ctx.beginPath(); ctx.moveTo(sp, 0); ctx.lineTo(sp, H);
      ctx.strokeStyle = isMajor ? '#eaeff6' : '#f1f4f9';
      ctx.lineWidth = 1; ctx.stroke();
    }
    for (let y = y0; y <= y1 + step; y += step) {
      const sp = toScreen(0, y).y;
      const isMajor = Math.abs(y - Math.round(y)) < 1e-6;
      ctx.beginPath(); ctx.moveTo(0, sp); ctx.lineTo(W, sp);
      ctx.strokeStyle = isMajor ? '#eaeff6' : '#f1f4f9';
      ctx.lineWidth = 1; ctx.stroke();
    }
  }

  function drawRooms() {
    const S = view.scale;
    state.rooms.forEach(r => {
      const p = toScreen(r.x, r.y);
      ctx.fillStyle = r.color;
      ctx.fillRect(p.x, p.y, r.w * S, r.h * S);
    });
    state.rooms.forEach(r => {
      const p = toScreen(r.x, r.y);
      const w = r.w * S;
      const h = r.h * S;
      ctx.strokeStyle = '#3d4a5c';
      ctx.lineWidth = 3;
      ctx.strokeRect(p.x, p.y, w, h);
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1;
      ctx.strokeRect(p.x + 2.5, p.y + 2.5, w - 5, h - 5);
    });
  }

  function drawRoomLabels() {
    const S = view.scale;
    state.rooms.forEach(r => {
      const p = toScreen(r.x, r.y);
      const w = r.w * S;
      const h = r.h * S;
      if (w < 58 || h < 40) return;
      const label = r.name + '  ' + (r.w * r.h).toFixed(1) + '㎡';
      ctx.font = '600 11px ' + FONT;
      const tw = ctx.measureText(label).width;
      const x = p.x + 7;
      const y = p.y + 7;
      ctx.save();
      rrPath(ctx, x, y, tw + 14, 20, 6);
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(148,163,184,0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#526072';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + 7, y + 10.5);
      ctx.restore();
    });
  }

  function computeOverlaps() {
    const bad = new Set();
    const arr = state.items.filter(it => !it.flat).map(it => ({ id: it.id, b: aabbOf(it) }));
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        if (rectsOverlap(arr[i].b, arr[j].b, -0.02)) {
          bad.add(arr[i].id);
          bad.add(arr[j].id);
        }
      }
    }
    return bad;
  }

  function drawItems() {
    const S = view.scale;
    const bad = computeOverlaps();
    state.items.forEach(it => {
      const p = toScreen(it.x, it.y);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate((it.rot || 0) * Math.PI / 180);
      const fn = DRAW[it.type] || DRAW.def;
      fn(ctx, S, it.w, it.d, it);
      if (bad.has(it.id)) {
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2;
        rrPath(ctx, -it.w * S / 2, -it.d * S / 2, it.w * S, it.d * S, 3);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    });
  }

  function drawDevBadge(c, sx, sy, def, r) {
    c.beginPath();
    c.arc(sx, sy, r, 0, Math.PI * 2);
    c.fillStyle = '#ffffff';
    c.fill();
    c.strokeStyle = def.color;
    c.lineWidth = 1.8;
    c.stroke();
    c.beginPath();
    c.arc(sx, sy, r + 2.5, 0, Math.PI * 2);
    c.strokeStyle = 'rgba(255,255,255,0.9)';
    c.lineWidth = 1;
    c.stroke();
    c.font = Math.round(r * 1.12) + 'px "Segoe UI Emoji","Apple Color Emoji",sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#111827';
    c.fillText(def.icon, sx, sy + r * 0.08);
  }

  function drawDevices() {
    const S = view.scale;
    const r = Math.max(0.2 * S, 9);
    state.devices.forEach(dv => {
      const p = toScreen(dv.x, dv.y);
      drawDevBadge(ctx, p.x, p.y, dv, r);
    });
  }

  function drawSelection() {
    const sel = rt.getSelected();
    if (!sel) return;
    const S = view.scale;
    if (rt.selection.kind === 'room') {
      const p = toScreen(sel.x, sel.y);
      ctx.setLineDash([7, 5]);
      ctx.strokeStyle = '#2f6feb';
      ctx.lineWidth = 2;
      ctx.strokeRect(p.x - 3, p.y - 3, sel.w * S + 6, sel.h * S + 6);
      ctx.setLineDash([]);
      const txt = sel.w.toFixed(1) + ' × ' + sel.h.toFixed(1) + ' m';
      ctx.font = '600 11px ' + FONT;
      const tw = ctx.measureText(txt).width;
      const cx = p.x + sel.w * S / 2;
      const cy = p.y + sel.h * S + 14;
      rrPath(ctx, cx - tw / 2 - 8, cy - 9, tw + 16, 19, 6);
      ctx.fillStyle = '#2f6feb'; ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(txt, cx, cy + 1);
      return;
    }
    const p = toScreen(sel.x, sel.y);
    if (rt.selection.kind === 'device') {
      const r = Math.max(0.2 * S, 9) + 4;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.strokeStyle = '#2f6feb'; ctx.lineWidth = 2; ctx.stroke();
      return;
    }
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate((sel.rot || 0) * Math.PI / 180);
    const W = sel.w * S;
    const D = sel.d * S;
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#2f6feb';
    ctx.lineWidth = 2;
    ctx.strokeRect(-W / 2 - 2, -D / 2 - 2, W + 4, D + 4);
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(W / 2, D / 2, 5.5, 0, 7);
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.strokeStyle = '#2f6feb'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -D / 2 - 2); ctx.lineTo(0, -D / 2 - 14);
    ctx.strokeStyle = '#2f6feb'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -D / 2 - 20, 5.5, 0, 7);
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.strokeStyle = '#2f6feb'; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
  }

  function drawGhost() {
    const pending = rt.pending;
    if (!pending || !rt.mouseScreen) return;
    const S = view.scale;
    const p = rt.mouseWorld();
    ctx.save();
    ctx.globalAlpha = 0.62;
    if (pending.kind === 'furniture') {
      const def = FURN_MAP[pending.type];
      const sp = toScreen(rt.snapV(p.x), rt.snapV(p.y));
      ctx.translate(sp.x, sp.y);
      (DRAW[pending.type] || DRAW.def)(ctx, S, def.w, def.d, null);
      ctx.globalAlpha = 1;
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = '#2f6feb'; ctx.lineWidth = 1.5;
      ctx.strokeRect(-def.w * S / 2, -def.d * S / 2, def.w * S, def.d * S);
      ctx.setLineDash([]);
    } else if (pending.kind === 'device') {
      const def = DEV_MAP[pending.type];
      const sp = toScreen(rt.snapV(p.x), rt.snapV(p.y));
      drawDevBadge(ctx, sp.x, sp.y, def, Math.max(0.2 * S, 9));
    } else if (pending.kind === 'room') {
      const sp = toScreen(rt.snapV(p.x - pending.w / 2), rt.snapV(p.y - pending.h / 2));
      ctx.fillStyle = 'rgba(47,111,235,0.08)';
      ctx.fillRect(sp.x, sp.y, pending.w * S, pending.h * S);
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = '#2f6feb'; ctx.lineWidth = 1.5;
      ctx.strokeRect(sp.x, sp.y, pending.w * S, pending.h * S);
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  function drawRoomDrag() {
    const drag = rt.drag;
    if (!drag || drag.mode !== 'room') return;
    const S = view.scale;
    const x = Math.min(drag.x0, drag.x1);
    const y = Math.min(drag.y0, drag.y1);
    const w = Math.abs(drag.x1 - drag.x0);
    const h = Math.abs(drag.y1 - drag.y0);
    const sp = toScreen(x, y);
    ctx.fillStyle = 'rgba(47,111,235,0.10)';
    ctx.fillRect(sp.x, sp.y, w * S, h * S);
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#2f6feb'; ctx.lineWidth = 1.8;
    ctx.strokeRect(sp.x, sp.y, w * S, h * S);
    ctx.setLineDash([]);
    const txt = w.toFixed(1) + ' × ' + h.toFixed(1) + ' m';
    ctx.font = '600 12px ' + FONT;
    const tw = ctx.measureText(txt).width;
    const cx = sp.x + w * S / 2;
    const cy = sp.y + h * S / 2;
    rrPath(ctx, cx - tw / 2 - 9, cy - 11, tw + 18, 22, 6);
    ctx.fillStyle = 'rgba(47,111,235,0.92)'; ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(txt, cx, cy + 1);
  }

  function draw2D(W, H) {
    drawGrid(W, H);
    drawRooms();
    drawItems();
    drawRoomLabels();
    drawDevices();
    drawSelection();
    drawGhost();
    drawRoomDrag();
  }

  function hitTest(p) {
    for (let i = state.devices.length - 1; i >= 0; i--) {
      const dv = state.devices[i];
      const r = Math.max(0.2, 9 / view.scale);
      if (Math.hypot(p.x - dv.x, p.y - dv.y) <= r) return { kind: 'device', obj: dv };
    }
    for (let i = state.items.length - 1; i >= 0; i--) {
      const it = state.items[i];
      const l = toLocal(p, it);
      if (Math.abs(l.x) <= it.w / 2 && Math.abs(l.y) <= it.d / 2) return { kind: 'furniture', obj: it };
    }
    for (let i = state.rooms.length - 1; i >= 0; i--) {
      const r = state.rooms[i];
      if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return { kind: 'room', obj: r };
    }
    return null;
  }

  return { draw2D, hitTest, drawDevBadge, computeOverlaps };
}

