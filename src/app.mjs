// 智居设计浏览器入口：状态编排、受控编辑、撤销/持久化与导入导出。
// 纯数据规则在 core/，绘制细节在 render/。本文件只负责把两者接到真实 DOM 与事件。
import {
  FONT, FURN_LIST, FURN_MAP, DEV_LIST, DEV_MAP, ROOM_TYPES, ROOM_PRESETS,
} from './core/catalog.mjs';
import {
  clamp, snapToGrid, worldToScreen, screenToWorld, distance, aabbOf, rectsOverlap, toLocal, handlePos,
} from './core/geometry.mjs';
import { createRng, hashSeed } from './core/random.mjs';
import {
  DEFAULT_NAME, DEFAULT_BRIEF, PRIORITY_VALUES, validateDocumentV2, parseDocumentJson, serializeDocument,
} from './core/schema.mjs';
import { saveDocument, loadDocument } from './core/storage.mjs';
import { autoLayoutRoom } from './core/layout.mjs';
import { validateDocument } from './core/validate.mjs';
import { scoreDocument } from './core/score.mjs';
import { generateCandidates } from './core/generate.mjs';
import { evaluateScenarios } from './scenarios/readiness.mjs';
import { buildBom, bomToCsv } from './platform/bom.mjs';
import { buildReportHtml, suggestedReportFileName } from './platform/report.mjs';
import { parseBudgetInput, formatBudgetInput, validatePlanName, priorityLabel } from './ui/plan-form.mjs';
import { renderDiagnostics, renderScorecard, renderCandidates } from './ui/advisor-view.mjs';
import { renderReadiness, renderDeliverySummary } from './ui/delivery-view.mjs';
import { createScene2D } from './render/scene2d.mjs';
import { createScene3D } from './render/scene3d.mjs';
import { rrPath } from './render/shapes2d.mjs';

const $ = id => document.getElementById(id);
const state = {
  schemaVersion: 2, name: DEFAULT_NAME, brief: { ...DEFAULT_BRIEF },
  rooms: [], items: [], devices: [], grid: true,
};
const view = { x: -1.2, y: -1.2, scale: 60 };
let selection = null;
let tool = 'select';
let pending = null;
let drag = null;
let spaceDown = false;
let mouseScreen = null;
let activeTab = 'furniture';
let viewMode = '2d';
let uid = 1;
let history = [];
let hIndex = -1;
let storageWriteBlocked = false;
let saveStatusKind = 'pending';
const planErrors = { name: null, budget: null, priority: null };
let latestAdvisor = null;
let budgetMode = 'hard';
let latestDelivery = null;
let lastPreviewSignature = null;
// 发布候选标识：功能与自测证据对应 v1 范围，但成员复核、全组试讲与现场答辩
// 仍是人工门禁，不能由自动化测试代替，因此不把候选写成“已人工验收正式版”。
const APP_VERSION = '1.0.0-rc.1';

const canvas = $('cv');
const ctx = canvas.getContext('2d');

function nid() { return 'o' + Date.now().toString(36) + (uid++).toString(36); }
const snapV = value => snapToGrid(value, state.grid);
const toScreen = (wx, wy) => worldToScreen(wx, wy, view);
const toWorld = sp => screenToWorld(sp, view);
const dist = distance;
function getPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

function mkRoom(name, type, x, y, w, h) {
  const t = ROOM_TYPES[type] || ROOM_TYPES.living;
  return { id: nid(), kind: 'room', name, type, x, y, w, h, color: t.fill, wall: t.wall };
}
function makeItem(type, x, y, rot, size) {
  const def = FURN_MAP[type];
  return {
    id: nid(), kind: 'furniture', type, name: def.name,
    x, y, rot: rot || 0, w: (size && size.w) || def.w, d: (size && size.d) || def.d,
    price: def.price, flat: !!def.flat,
  };
}
function getSelected() {
  if (!selection) return null;
  if (selection.kind === 'room') return state.rooms.find(r => r.id === selection.id) || null;
  if (selection.kind === 'furniture') return state.items.find(r => r.id === selection.id) || null;
  if (selection.kind === 'device') return state.devices.find(r => r.id === selection.id) || null;
  return null;
}

/** 明确列出注入给渲染器的可变状态读数；渲染器不能写业务数据。 */
const runtime = {
  canvas, ctx, state, view, FONT, FURN_MAP, DEV_MAP, rrPath, drawDevBadge: null,
  clamp, snapV, getPos, getSelected,
  get selection() { return selection; }, set selection(value) { selection = value; },
  get pending() { return pending; },
  get spaceDown() { return spaceDown; },
  get drag() { return drag; },
  get mouseScreen() { return mouseScreen; },
  mouseWorld: () => (mouseScreen ? toWorld(mouseScreen) : null),
  render: () => render(), refreshRight: () => refreshRight(), placePending: p => placePending(p),
  pushHistory: () => pushHistory(), saveLocal: () => saveLocal(),
};
let scene2d;
let scene3d;
let hitTest;

/* ---------------- 文档、历史与保存 ---------------- */

function captureDocument() {
  return {
    schemaVersion: 2, name: state.name, brief: { ...state.brief },
    rooms: structuredClone(state.rooms), items: structuredClone(state.items), devices: structuredClone(state.devices),
  };
}
function applyDocument(document) {
  state.schemaVersion = 2;
  state.name = document.name;
  state.brief = { ...document.brief };
  state.rooms = structuredClone(document.rooms);
  state.items = structuredClone(document.items);
  state.devices = structuredClone(document.devices);
  selection = null; pending = null; drag = null;
}
function snapshotText() {
  return JSON.stringify({
    schemaVersion: 2, name: state.name, brief: state.brief,
    rooms: state.rooms, items: state.items, devices: state.devices,
  });
}
function pushHistory() {
  const s = snapshotText();
  if (history[hIndex] === s) return;
  history = history.slice(0, hIndex + 1);
  history.push(s);
  if (history.length > 60) history.shift();
  hIndex = history.length - 1;
  updateUndoButtons();
}
function resetHistory() {
  history = []; hIndex = -1; pushHistory(); updateUndoButtons();
}
function applySnapshot(str) {
  const d = JSON.parse(str);
  applyDocument(d);
  syncPlanForm();
  fitView();
  if (viewMode === '3d') scene3d.fit3();
  refreshRight(); render();
}
function undo() {
  if (hIndex <= 0) return;
  hIndex--; applySnapshot(history[hIndex]); updateUndoButtons(); saveLocal();
}
function redo() {
  if (hIndex >= history.length - 1) return;
  hIndex++; applySnapshot(history[hIndex]); updateUndoButtons(); saveLocal();
}
function updateUndoButtons() {
  $('btn-undo').disabled = hIndex <= 0;
  $('btn-redo').disabled = hIndex >= history.length - 1;
}
function getStorage() {
  try { return window.localStorage; } catch { return null; }
}
function setSaveStatus(kind, text, detail = '') {
  saveStatusKind = kind;
  const el = $('save-status');
  if (!el) return;
  el.dataset.state = kind;
  el.textContent = text;
  el.title = detail || text;
  el.className = 'save-status ' + kind;
}
function showBootNotice(text, kind = 'warning') {
  const el = $('boot-warning');
  if (!el) return;
  if (!text) { el.hidden = true; el.textContent = ''; el.className = 'boot-warning'; return; }
  el.hidden = false; el.textContent = text; el.className = 'boot-warning ' + kind;
}
function saveLocal() {
  if (storageWriteBlocked) {
    setSaveStatus('error', '本地记录损坏 · 会话保护中', '现有本地记录未通过校验，自动保存已暂停，避免覆盖原数据。当前修改仅在本次会话有效。');
    return false;
  }
  const result = saveDocument(getStorage(), captureDocument());
  if (result.ok) {
    setSaveStatus('saved', '已保存到本机', '方案已写入浏览器本地存储（zhiju.document.v2）');
    return true;
  }
  setSaveStatus('error', '本地保存失败 · 仅本次会话有效', result.error);
  return false;
}

/* ---------------- 画布、视角与绘制编排 ---------------- */

let rafId = null;
function render() {
  if (rafId) return;
  rafId = requestAnimationFrame(() => { rafId = null; draw(); });
}
function draw() {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if (!W || !H) return;
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#fbfcfe'; ctx.fillRect(0, 0, W, H);
  if (viewMode === '3d') { scene3d.draw3D(W, H); return; }
  scene2d.draw2D(W, H);
  $('zoom-val').textContent = Math.round(view.scale / 60 * 100) + '%';
}
function fitView() {
  const W = canvas.clientWidth || 800, H = canvas.clientHeight || 600;
  if (!state.rooms.length) { view.scale = 60; view.x = -1.2; view.y = -1.2; return; }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  state.rooms.forEach(r => {
    minX = Math.min(minX, r.x); minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w); maxY = Math.max(maxY, r.y + r.h);
  });
  const bw = Math.max(maxX - minX, 1), bh = Math.max(maxY - minY, 1);
  const pad = 70;
  view.scale = clamp(Math.min((W - pad * 2) / bw, (H - pad * 2) / bh), 18, 130);
  view.x = minX - (W / view.scale - bw) / 2;
  view.y = minY - (H / view.scale - bh) / 2;
}
function setViewMode(m) {
  viewMode = m;
  document.querySelectorAll('#view-seg button').forEach(b => b.classList.toggle('active', b.dataset.view === m));
  document.querySelector('.stage').classList.toggle('mode3d', m === '3d');
  $('hint').innerHTML = m === '3d'
    ? '<kbd>左键拖动</kbd> 旋转视角 · <kbd>右键</kbd> 平移 · <kbd>滚轮</kbd> 缩放 · <kbd>拖动家具</kbd> 移动 · <kbd>R</kbd> 旋转 · <kbd>Delete</kbd> 删除'
    : '<kbd>滚轮</kbd> 缩放 · <kbd>空格/右键</kbd> 平移 · <kbd>R</kbd> 旋转 · <kbd>Delete</kbd> 删除 · <kbd>V</kbd> 选择 · <kbd>B</kbd> 画房间';
  if (m === '3d') {
    scene3d.initializeCamera();
    pending = null;
    if (tool === 'room') setTool('select');
  }
  render();
}
function setTool(t) {
  tool = t;
  document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === t));
  if (t === 'room') pending = null;
  canvas.style.cursor = t === 'room' ? 'crosshair' : 'default';
}
function toast(msg) {
  const el = $('pill-info');
  el.textContent = msg;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    el.textContent = state.rooms.length
      ? '共 ' + state.rooms.length + ' 个房间 · ' + state.items.length + ' 件家具 · ' + state.devices.length + ' 个设备'
      : '点击左侧组件，放置到平面图中';
  }, 2600);
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

/* ---------------- 2D 指针交互 ---------------- */

canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  if (viewMode === '3d') { scene3d.on3DDown(e); return; }
  canvas.setPointerCapture(e.pointerId);
  const sp = getPos(e);
  const p = toWorld(sp);
  if (spaceDown || e.button === 1 || e.button === 2) {
    drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }; return;
  }
  if (tool === 'room') {
    drag = { mode: 'room', x0: snapV(p.x), y0: snapV(p.y), x1: snapV(p.x), y1: snapV(p.y) }; return;
  }
  if (pending) { placePending(p); return; }
  // 选中家具的控制柄位于对象轮廓之外：先命中控制柄，再命中普通对象，
  // 否则旋转柄会落入空选/平移分支，或误拖到它背后的对象。
  if (selection && selection.kind === 'furniture') {
    const sel = getSelected();
    if (sel) {
      const rotH = toScreen(handlePos(sel, 'rotate', view.scale).x, handlePos(sel, 'rotate', view.scale).y);
      const sizH = toScreen(handlePos(sel, 'size', view.scale).x, handlePos(sel, 'size', view.scale).y);
      if (dist(sp, rotH) < 11 || dist(sp, sizH) < 11) {
        drag = { mode: dist(sp, rotH) < 11 ? 'rotate' : 'size', obj: sel };
        refreshRight();
        render();
        return;
      }
    }
  }
  const hit = hitTest(p);
  if (hit) {
    selection = { kind: hit.kind, id: hit.obj.id };
    if (hit.kind === 'room') {
      const r = hit.obj;
      const attached = [];
      state.items.concat(state.devices).forEach(o => {
        if (o.x >= r.x && o.x <= r.x + r.w && o.y >= r.y && o.y <= r.y + r.h) attached.push({ obj: o, dx: o.x - r.x, dy: o.y - r.y });
      });
      drag = { mode: 'move-room', obj: r, ox: p.x - r.x, oy: p.y - r.y, attached };
    } else if (hit.kind === 'furniture') {
      const o = hit.obj;
      drag = { mode: 'move', obj: o, ox: p.x - o.x, oy: p.y - o.y };
    } else drag = { mode: 'move', obj: hit.obj, ox: p.x - hit.obj.x, oy: p.y - hit.obj.y };
    refreshRight();
  } else {
    selection = null;
    drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
    refreshRight();
  }
  render();
});
canvas.addEventListener('pointermove', e => {
  if (viewMode === '3d') { scene3d.on3DMove(e); return; }
  const sp = getPos(e);
  mouseScreen = sp;
  const p = toWorld(sp);
  if (!drag) {
    if (pending) canvas.style.cursor = 'copy';
    else if (tool === 'room') canvas.style.cursor = 'crosshair';
    else {
      const sel = getSelected();
      let cur = 'default';
      if (sel && selection.kind === 'furniture') {
        const rotH = toScreen(handlePos(sel, 'rotate', view.scale).x, handlePos(sel, 'rotate', view.scale).y);
        const sizH = toScreen(handlePos(sel, 'size', view.scale).x, handlePos(sel, 'size', view.scale).y);
        if (dist(sp, rotH) < 11) cur = 'grab';
        else if (dist(sp, sizH) < 11) cur = 'nwse-resize';
        else if (hitTest(p)) cur = 'move';
      } else if (hitTest(p)) cur = 'pointer';
      canvas.style.cursor = cur;
    }
    if (pending) render();
    return;
  }
  if (drag.mode === 'pan') {
    view.x = drag.vx - (e.clientX - drag.sx) / view.scale;
    view.y = drag.vy - (e.clientY - drag.sy) / view.scale;
    render(); return;
  }
  if (drag.mode === 'room') { drag.x1 = snapV(p.x); drag.y1 = snapV(p.y); render(); return; }
  if (drag.mode === 'move') { drag.obj.x = snapV(p.x - drag.ox); drag.obj.y = snapV(p.y - drag.oy); render(); return; }
  if (drag.mode === 'move-room') {
    const r = drag.obj;
    r.x = snapV(p.x - drag.ox); r.y = snapV(p.y - drag.oy);
    drag.attached.forEach(a => { a.obj.x = snapV(r.x + a.dx); a.obj.y = snapV(r.y + a.dy); });
    render(); return;
  }
  if (drag.mode === 'rotate') {
    const o = drag.obj;
    let a = Math.atan2(p.y - o.y, p.x - o.x) * 180 / Math.PI + 90;
    a = Math.round(a / 15) * 15;
    if (a < 0) a += 360;
    o.rot = a % 360;
    render(); return;
  }
  if (drag.mode === 'size') {
    const o = drag.obj;
    const l = toLocal(p, o);
    const g = state.grid ? 0.1 : 0.05;
    o.w = clamp(Math.round(Math.abs(l.x) * 2 / g) * g, 0.2, 8);
    o.d = clamp(Math.round(Math.abs(l.y) * 2 / g) * g, 0.2, 8);
    render();
  }
});
function endDrag() {
  if (!drag) return;
  if (drag.mode === 'room') {
    const x = Math.min(drag.x0, drag.x1), y = Math.min(drag.y0, drag.y1);
    const w = Math.abs(drag.x1 - drag.x0), h = Math.abs(drag.y1 - drag.y0);
    if (w > 0.8 && h > 0.8) {
      const r = mkRoom('房间', 'living', x, y, w, h);
      state.rooms.push(r); selection = { kind: 'room', id: r.id };
      pushHistory(); saveLocal();
    }
    setTool('select');
  } else if (drag.mode !== 'pan') { pushHistory(); saveLocal(); }
  drag = null;
  refreshRight(); render();
}
canvas.addEventListener('pointerup', () => { if (viewMode === '3d') scene3d.end3DDrag(); else endDrag(); });
canvas.addEventListener('pointercancel', () => { if (viewMode === '3d') scene3d.end3DDrag(); else endDrag(); });
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  if (viewMode === '3d') { scene3d.zoomBy(e.deltaY < 0 ? 0.9 : 1.11); render(); return; }
  const sp = getPos(e);
  const before = toWorld(sp);
  const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
  view.scale = clamp(view.scale * factor, 18, 220);
  const after = toWorld(sp);
  view.x += before.x - after.x; view.y += before.y - after.y;
  render();
}, { passive: false });
canvas.addEventListener('pointerleave', () => { mouseScreen = null; scene3d.clearGround(); render(); });

function placePending(p) {
  if (!pending) return;
  if (pending.kind === 'room') {
    const r = mkRoom(pending.name, pending.type, snapV(p.x - pending.w / 2), snapV(p.y - pending.h / 2), pending.w, pending.h);
    state.rooms.push(r); selection = { kind: 'room', id: r.id };
  } else if (pending.kind === 'furniture') {
    const it = makeItem(pending.type, snapV(p.x), snapV(p.y), 0);
    state.items.push(it); selection = { kind: 'furniture', id: it.id };
  } else if (pending.kind === 'device') {
    const def = DEV_MAP[pending.type];
    const dv = { id: nid(), kind: 'device', type: def.type, name: def.name, icon: def.icon, color: def.color, price: def.price, x: snapV(p.x), y: snapV(p.y) };
    state.devices.push(dv); selection = { kind: 'device', id: dv.id };
  }
  pending = null;
  pushHistory(); saveLocal(); refreshRight(); render();
}
function placeAtCenter(kind, type) {
  const W = canvas.clientWidth, H = canvas.clientHeight;
  const p = toWorld({ x: W / 2, y: H / 2 });
  pending = kind === 'room'
    ? (() => { const pr = ROOM_PRESETS.find(r => r.type === type); return { kind: 'room', type, name: pr.name, w: pr.w, h: pr.h }; })()
    : { kind, type };
  placePending(p);
}
function deleteSelected() {
  const sel = getSelected();
  if (!sel) return;
  if (selection.kind === 'room') {
    const r = sel;
    state.items = state.items.filter(it => !(it.x >= r.x && it.x <= r.x + r.w && it.y >= r.y && it.y <= r.y + r.h));
    state.devices = state.devices.filter(dv => !(dv.x >= r.x && dv.x <= r.x + r.w && dv.y >= r.y && dv.y <= r.y + r.h));
    state.rooms = state.rooms.filter(x => x.id !== r.id);
  } else if (selection.kind === 'furniture') state.items = state.items.filter(x => x.id !== sel.id);
  else state.devices = state.devices.filter(x => x.id !== sel.id);
  selection = null;
  pushHistory(); saveLocal(); refreshRight(); render();
}
function duplicateSelected() {
  const sel = getSelected();
  if (!sel || selection.kind === 'room') return;
  const copy = JSON.parse(JSON.stringify(sel));
  copy.id = nid(); copy.x = snapV(sel.x + 0.3); copy.y = snapV(sel.y + 0.3);
  if (selection.kind === 'furniture') state.items.push(copy); else state.devices.push(copy);
  selection = { kind: selection.kind, id: copy.id };
  pushHistory(); saveLocal(); refreshRight(); render();
}
function rotateSelected() {
  const sel = getSelected();
  if (!sel || selection.kind !== 'furniture') return;
  sel.rot = ((sel.rot || 0) + 90) % 360;
  pushHistory(); saveLocal(); refreshRight(); render();
}

window.addEventListener('keydown', e => {
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
  if (e.code === 'Space') { spaceDown = true; e.preventDefault(); canvas.style.cursor = 'grab'; return; }
  if (e.key === 'Escape') {
    pending = null; drag = null;
    if (tool !== 'select') setTool('select');
    selection = null; refreshRight(); render(); return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); return; }
  if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
    e.preventDefault(); if (e.shiftKey) redo(); else undo(); return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'r' || e.key === 'R') { rotateSelected(); return; }
  if (e.key === 'v' || e.key === 'V') { setTool('select'); return; }
  if (e.key === 'b' || e.key === 'B') { if (viewMode === '3d') setViewMode('2d'); setTool('room'); return; }
  if (e.key === '3') { setViewMode('3d'); return; }
  if (e.key === '2') { setViewMode('2d'); return; }
  const sel = getSelected();
  if (sel && selection.kind !== 'room' && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault(); const d = 0.1;
    if (e.key === 'ArrowUp') sel.y -= d;
    if (e.key === 'ArrowDown') sel.y += d;
    if (e.key === 'ArrowLeft') sel.x -= d;
    if (e.key === 'ArrowRight') sel.x += d;
    sel.x = Math.round(sel.x * 100) / 100; sel.y = Math.round(sel.y * 100) / 100;
    pushHistory(); saveLocal(); refreshRight(); render();
  }
});
window.addEventListener('keyup', e => {
  if (e.code === 'Space') { spaceDown = false; canvas.style.cursor = 'default'; }
});

/* ---------------- 左侧组件与拖放 ---------------- */

function renderLeft() {
  const kw = ($('search').value || '').trim().toLowerCase();
  const boxEl = $('left-list');
  let html = '';
  if (activeTab === 'furniture') {
    const groups = {};
    FURN_LIST.forEach(f => {
      if (kw && !(f.name + f.cat).toLowerCase().includes(kw)) return;
      (groups[f.cat] = groups[f.cat] || []).push(f);
    });
    ['客厅', '卧室', '餐厅', '厨房', '卫浴', '书房', '其他', '门窗'].forEach(cat => {
      const arr = groups[cat];
      if (!arr || !arr.length) return;
      html += '<div class="group-title">' + cat + '</div><div class="cards">';
      arr.forEach(f => {
        html += '<div class="card" draggable="true" data-kind="furniture" data-type="' + f.type + '"><span class="ic">' + f.icon + '</span><div class="nm">' + escapeHtml(f.name) + '</div><div class="dm">' + f.w.toFixed(2) + ' × ' + f.d.toFixed(2) + ' m</div></div>';
      });
      html += '</div>';
    });
  } else if (activeTab === 'device') {
    const arr = DEV_LIST.filter(d => !kw || (d.name + '智能设备').toLowerCase().includes(kw));
    html += '<div class="group-title">全屋智能设备</div><div class="cards">';
    arr.forEach(d => {
      html += '<div class="card" draggable="true" data-kind="device" data-type="' + d.type + '"><span class="ic">' + d.icon + '</span><div class="nm">' + escapeHtml(d.name) + '</div><div class="dm">¥' + d.price + '</div></div>';
    });
    html += '</div>';
  } else {
    html += '<div class="group-title">房间模板（点击后在画布中心生成）</div><div class="cards">';
    ROOM_PRESETS.forEach(p => {
      if (kw && !p.name.toLowerCase().includes(kw)) return;
      const t = ROOM_TYPES[p.type];
      html += '<div class="card room-card" draggable="true" data-kind="room" data-type="' + p.type + '"><span class="ic">' + t.icon + '</span><div class="txt"><div class="nm">' + escapeHtml(p.name) + '</div><div class="dm">' + p.w.toFixed(1) + ' × ' + p.h.toFixed(1) + ' m · ' + (p.w * p.h).toFixed(1) + '㎡</div></div><span class="swatch" style="background:' + t.fill + ';border-color:' + t.wall + '"></span></div>';
    });
    html += '</div>';
  }
  if (!html) html = '<div class="empty" style="margin-top:10px">没有找到匹配的组件，换个关键词试试。</div>';
  boxEl.innerHTML = html;
  boxEl.querySelectorAll('.card').forEach(card => {
    card.addEventListener('click', () => {
      const kind = card.dataset.kind, type = card.dataset.type;
      if (kind === 'room') {
        const pr = ROOM_PRESETS.find(r => r.type === type);
        pending = { kind: 'room', type, name: pr.name, w: pr.w, h: pr.h }; setTool('select'); toast('在画布上点击放置「' + pr.name + '」');
      } else { pending = { kind, type }; setTool('select'); toast('在画布上点击放置，按 Esc 取消'); }
      render();
    });
    card.addEventListener('dblclick', () => placeAtCenter(card.dataset.kind, card.dataset.type));
    card.addEventListener('dragstart', e => {
      e.dataTransfer.setData('text/plain', JSON.stringify({ kind: card.dataset.kind, type: card.dataset.type }));
      e.dataTransfer.effectAllowed = 'copy';
    });
  });
}
canvas.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
canvas.addEventListener('drop', e => {
  e.preventDefault();
  let data;
  try { data = JSON.parse(e.dataTransfer.getData('text/plain')); } catch { return; }
  const p = toWorld(getPos(e));
  if (data.kind === 'room') {
    const pr = ROOM_PRESETS.find(r => r.type === data.type);
    if (!pr) return;
    pending = { kind: 'room', type: data.type, name: pr.name, w: pr.w, h: pr.h };
  } else pending = { kind: data.kind, type: data.type };
  placePending(p);
});

/* ---------------- 右侧属性（沿用 v0.1.0 的编辑能力，非法值不写入状态） ---------------- */

function bindNum(id, setter) {
  const elx = $(id);
  if (!elx) return;
  elx.addEventListener('input', e => {
    if (e.target.value.trim() === '') return;
    const v = Number(e.target.value);
    if (!Number.isFinite(v)) return;
    setter(v);
    render();
  });
  elx.addEventListener('change', () => { pushHistory(); saveLocal(); });
}
function bindSafeName(id, apply, allowEmpty = false) {
  const input = $(id);
  if (!input) return;
  const invalid = () => { input.setAttribute('aria-invalid', 'true'); input.title = '名称不能为空'; };
  const valid = () => { input.removeAttribute('aria-invalid'); input.removeAttribute('title'); };
  input.addEventListener('input', e => {
    const value = e.target.value;
    if (!allowEmpty && value.trim().length === 0) { invalid(); return; }
    valid(); apply(allowEmpty ? value : value.trim()); render();
  });
  input.addEventListener('change', () => {
    if (!allowEmpty && input.value.trim().length === 0) { invalid(); return; }
    valid(); apply(allowEmpty ? input.value : input.value.trim());
    if (!allowEmpty) input.value = input.value.trim();
    pushHistory(); saveLocal();
  });
  input.addEventListener('blur', () => { if (!allowEmpty && input.value.trim().length === 0) refreshRight(); });
}
function renderProps() {
  const sel = getSelected();
  const el = $('props');
  if (!sel) {
    el.innerHTML = '<div class="empty">未选中对象。<br>在平面图中点击房间、家具或设备，可在此调整尺寸、位置与角度。</div>';
    return;
  }
  if (selection.kind === 'room') {
    let opts = '';
    Object.keys(ROOM_TYPES).forEach(k => { opts += '<option value="' + k + '"' + (k === sel.type ? ' selected' : '') + '>' + ROOM_TYPES[k].name + '</option>'; });
    el.innerHTML =
      '<div class="field"><label>房间名称</label><input type="text" id="p-name" value="' + escapeHtml(sel.name) + '"></div>' +
      '<div class="field"><label>房间类型</label><select id="p-type">' + opts + '</select></div>' +
      '<div class="row2"><div class="field"><label>X (m)</label><input type="number" id="p-x" step="0.1" value="' + sel.x.toFixed(2) + '"></div><div class="field"><label>Y (m)</label><input type="number" id="p-y" step="0.1" value="' + sel.y.toFixed(2) + '"></div></div>' +
      '<div class="row2"><div class="field"><label>宽 (m)</label><input type="number" id="p-w" step="0.1" min="0.8" value="' + sel.w.toFixed(2) + '"></div><div class="field"><label>深 (m)</label><input type="number" id="p-h" step="0.1" min="0.8" value="' + sel.h.toFixed(2) + '"></div></div>' +
      '<div class="actions"><button class="btn" id="p-layout">✨ 智能布局</button><button class="btn danger" id="p-del">删除房间</button></div>';
    bindSafeName('p-name', value => { sel.name = value; });
    $('p-type').addEventListener('change', e => {
      sel.type = e.target.value; const tt = ROOM_TYPES[sel.type]; sel.color = tt.fill; sel.wall = tt.wall;
      if (sel.name === '房间' || Object.values(ROOM_TYPES).some(x => x.name === sel.name)) sel.name = tt.name;
      pushHistory(); saveLocal(); refreshRight(); render();
    });
    bindNum('p-x', v => { sel.x = v; }); bindNum('p-y', v => { sel.y = v; });
    bindNum('p-w', v => { sel.w = Math.max(0.8, v); }); bindNum('p-h', v => { sel.h = Math.max(0.8, v); });
    $('p-del').addEventListener('click', deleteSelected); $('p-layout').addEventListener('click', runAutoLayout);
    return;
  }
  if (selection.kind === 'furniture') {
    el.innerHTML =
      '<div class="field"><label>名称</label><input type="text" id="p-name" value="' + escapeHtml(sel.name) + '"></div>' +
      '<div class="row2"><div class="field"><label>X (m)</label><input type="number" id="p-x" step="0.1" value="' + sel.x.toFixed(2) + '"></div><div class="field"><label>Y (m)</label><input type="number" id="p-y" step="0.1" value="' + sel.y.toFixed(2) + '"></div></div>' +
      '<div class="row2"><div class="field"><label>宽 (m)</label><input type="number" id="p-w" step="0.05" min="0.2" value="' + sel.w.toFixed(2) + '"></div><div class="field"><label>深 (m)</label><input type="number" id="p-d" step="0.05" min="0.2" value="' + sel.d.toFixed(2) + '"></div></div>' +
      '<div class="field"><label>旋转角度 <span id="rot-val">' + Math.round(sel.rot || 0) + '°</span></label><input type="range" id="p-rot" min="0" max="345" step="15" value="' + (Math.round((sel.rot || 0) / 15) * 15 % 360) + '"></div>' +
      '<div class="actions"><button class="btn" id="p-dup">复制</button><button class="btn" id="p-rot90">旋转 90°</button><button class="btn danger" id="p-del">删除</button></div>';
    bindSafeName('p-name', value => { sel.name = value; }, true);
    bindNum('p-x', v => { sel.x = v; }); bindNum('p-y', v => { sel.y = v; });
    bindNum('p-w', v => { sel.w = Math.max(0.2, v); }); bindNum('p-d', v => { sel.d = Math.max(0.2, v); });
    $('p-rot').addEventListener('input', e => { sel.rot = parseInt(e.target.value, 10); $('rot-val').textContent = sel.rot + '°'; render(); });
    $('p-rot').addEventListener('change', () => { pushHistory(); saveLocal(); });
    $('p-dup').addEventListener('click', duplicateSelected); $('p-rot90').addEventListener('click', rotateSelected); $('p-del').addEventListener('click', deleteSelected);
    return;
  }
  const def = DEV_MAP[sel.type] || {};
  el.innerHTML =
    '<div class="field"><label>设备名称</label><input type="text" id="p-name" value="' + escapeHtml(sel.name) + '"></div>' +
    '<div class="field"><label>设备类型</label><input type="text" value="' + escapeHtml(def.name || '') + '" disabled></div>' +
    '<div class="row2"><div class="field"><label>X (m)</label><input type="number" id="p-x" step="0.1" value="' + sel.x.toFixed(2) + '"></div><div class="field"><label>Y (m)</label><input type="number" id="p-y" step="0.1" value="' + sel.y.toFixed(2) + '"></div></div>' +
    '<div class="actions"><button class="btn" id="p-dup">复制</button><button class="btn danger" id="p-del">删除设备</button></div>';
  bindSafeName('p-name', value => { sel.name = value; });
  bindNum('p-x', v => { sel.x = v; }); bindNum('p-y', v => { sel.y = v; });
  $('p-dup').addEventListener('click', duplicateSelected); $('p-del').addEventListener('click', deleteSelected);
}

/* ---------------- 统计、建议、预算 ---------------- */

function renderStats() {
  const area = state.rooms.reduce((a, r) => a + r.w * r.h, 0);
  $('stats').innerHTML =
    '<div class="stats"><div class="stat"><b>' + area.toFixed(1) + '<small>㎡</small></b><span>建筑总面积</span></div><div class="stat"><b>' + state.rooms.length + '<small>间</small></b><span>房间数量</span></div><div class="stat"><b>' + state.items.length + '<small>件</small></b><span>家具数量</span></div><div class="stat"><b>' + state.devices.length + '<small>个</small></b><span>智能设备</span></div></div>';
}
function buildSuggestions() {
  const types = new Set(state.devices.map(d => d.type));
  const roomTypes = new Set(state.rooms.map(r => r.type));
  const out = [];
  if (state.devices.length === 0) {
    out.push({ text: '还没有添加智能设备。建议先放置「智能中控屏」作为全屋网关，再逐步添加灯光、窗帘与传感器。', add: 'hub' });
    return out;
  }
  if (!types.has('hub')) out.push({ text: '建议添加智能中控屏作为全屋网关，统一管理设备联动与场景。', add: 'hub' });
  if (!types.has('motion')) out.push({ text: '缺少人体存在传感器，无法实现「人来灯亮、无人关灯」的自动感应。', add: 'motion' });
  if (!types.has('thermostat')) out.push({ text: '添加温湿度传感器后，空调才能依据室温自动调节。', add: 'thermostat' });
  if (roomTypes.has('kitchen') && !types.has('smoke')) out.push({ text: '厨房建议安装烟雾报警器，实现异常联动报警。', add: 'smoke' });
  if (roomTypes.has('bath') && !types.has('leak')) out.push({ text: '卫生间建议安装水浸传感器，漏水可第一时间推送提醒。', add: 'leak' });
  if (!types.has('speaker')) out.push({ text: '添加智能音箱，即可用语音控制全屋场景。', add: 'speaker' });
  if (!types.has('vacuum') && roomTypes.has('living')) out.push({ text: '客厅可配置扫地机器人，离家后自动开始清扫。', add: 'vacuum' });
  if (!types.has('curtain')) out.push({ text: '添加窗帘电机，可让窗帘随日出日落或场景自动开合。', add: 'curtain' });
  return out;
}
function renderSuggestions() {
  const list = buildSuggestions();
  if (!list.length) {
    $('suggestions').innerHTML = '<div class="empty" style="color:#4b7a5a;background:#f4fbf6;border-color:#d6efde">全屋智能配置已比较完整，可继续补充场景联动。</div>';
    return;
  }
  $('suggestions').innerHTML = list.map(s => '<div class="sug"><div class="txt">' + s.text + '</div>' + (s.add ? '<button class="btn" data-add="' + s.add + '">添加</button>' : '') + '</div>').join('');
  $('suggestions').querySelectorAll('button[data-add]').forEach(btn => btn.addEventListener('click', () => addSuggestedDevice(btn.dataset.add)));
}
function addSuggestedDevice(type) {
  const def = DEV_MAP[type];
  if (!def) return;
  let room = null;
  if (type === 'smoke') room = state.rooms.find(r => r.type === 'kitchen');
  if (type === 'leak') room = state.rooms.find(r => r.type === 'bath');
  if (!room) room = state.rooms.find(r => r.type === 'living') || state.rooms[0];
  if (!room) { toast('请先创建一个房间'); return; }
  // 同样的文档与设备数量得到同样的建议位置；不用 Math.random，便于复现与回归。
  const rng = createRng(hashSeed(room.id + '|' + type + '|' + state.devices.length));
  const dv = {
    id: nid(), kind: 'device', type: def.type, name: def.name, icon: def.icon, color: def.color, price: def.price,
    x: snapV(room.x + room.w / 2 + (rng() - 0.5) * room.w * 0.4),
    y: snapV(room.y + room.h / 2 + (rng() - 0.5) * room.h * 0.4),
  };
  state.devices.push(dv); selection = { kind: 'device', id: dv.id };
  pushHistory(); saveLocal(); refreshRight(); render();
  toast('已添加「' + def.name + '」到' + room.name);
}
function renderBudget() {
  const furnCost = state.items.reduce((a, b) => a + (Number(b.price) || 0), 0);
  const devCost = state.devices.reduce((a, b) => a + (Number(b.price) || 0), 0);
  const total = furnCost + devCost;
  let target = '';
  if (state.brief.budgetYuan !== null) {
    const difference = state.brief.budgetYuan - total;
    target = '<div class="row"><span>目标预算 · ' + priorityLabel(state.brief.priority) + '</span><b>¥' + state.brief.budgetYuan.toLocaleString('zh-CN') + '</b></div>'
      + '<div class="row ' + (difference < 0 ? 'over' : '') + '"><span>' + (difference >= 0 ? '预算余量' : '超出预算') + '</span><b>' + (difference < 0 ? '−' : '') + '¥' + Math.abs(difference).toLocaleString('zh-CN') + '</b></div>';
  } else {
    target = '<div class="row"><span>目标预算</span><b>未设置</b></div><div class="row"><span>优先级</span><b>' + priorityLabel(state.brief.priority) + '</b></div>';
  }
  $('budget').innerHTML =
    '<div class="budget"><div class="row"><span>家具软装（' + state.items.length + ' 件）</span><b>¥' + furnCost.toLocaleString('zh-CN') + '</b></div><div class="row"><span>智能设备（' + state.devices.length + ' 个）</span><b>¥' + devCost.toLocaleString('zh-CN') + '</b></div>' + target + '<div class="total"><span>合计估算</span><b>¥' + total.toLocaleString('zh-CN') + '</b></div></div>';
}

/* ---------------- 规则诊断、透明评分与可撤销的候选应用 ---------------- */

function computeAdvisor() {
  const document = captureDocument();
  const validation = validateDocument(document);
  const evaluation = scoreDocument(document, { validation });
  const generation = generateCandidates(document, { budgetMode });
  return { validation, evaluation, generation };
}

function renderAdvisor() {
  // 诊断、评分、候选都取同一时刻的捕获文档；展示层永远不直接改 state。
  latestAdvisor = computeAdvisor();
  const { validation, evaluation, generation } = latestAdvisor;
  $('diagnostic-count').textContent = validation.feasible
    ? `${validation.counts.warning} 条建议`
    : `${validation.counts.error} 项硬错误`;
  $('diagnostic-count').className = 'cnt' + (validation.feasible ? '' : ' danger');
  $('diagnostics').innerHTML = renderDiagnostics(validation);
  $('scorecard').innerHTML = renderScorecard(evaluation);
  $('candidates').innerHTML = renderCandidates(generation);
  $('candidate-count').textContent = generation.ok ? `${generation.candidates.length} 个可比较方案` : '暂不可用';
}

function getAdvisorSnapshot() {
  if (!latestAdvisor) return null;
  const g = latestAdvisor.generation;
  return structuredClone({
    feasible: latestAdvisor.validation.feasible,
    counts: latestAdvisor.validation.counts,
    issues: latestAdvisor.validation.issues.map(({ id, ruleId, severity, title, message, suggestion, objectIds }) => ({ id, ruleId, severity, title, message, suggestion, objectIds })),
    evaluation: latestAdvisor.evaluation,
    budgetMode: g.budgetMode ?? budgetMode,
    budgetPolicy: g.budgetPolicy ?? null,
    generation: g.ok ? {
      ok: g.ok, status: g.status, seed: g.seed, generatorVersion: g.generatorVersion,
      budgetMode: g.budgetMode ?? budgetMode, budgetPolicy: g.budgetPolicy ?? null,
      candidates: g.candidates.map(c => ({
        id: c.id, profile: c.profile, profileLabel: c.profileLabel, title: c.title, rank: c.rank,
        score: c.evaluation.score, totalYuan: c.totalYuan, deltaYuan: c.deltaYuan,
        withinBudget: c.withinBudget, scoreDeltaFromBase: c.scoreDeltaFromBase,
        changes: c.changes.map(change => ({ action: change.action, name: change.name, roomId: change.roomId, deltaYuan: change.deltaYuan })),
      })),
      excluded: g.excluded,
    } : { ok: false, status: g.status, reason: g.reason, errors: g.errors || [], candidates: [], excluded: g.excluded || [] },
  });
}

function applyCandidate(profile) {
  const candidate = latestAdvisor?.generation?.candidates?.find(entry => entry.profile === profile);
  if (!candidate) { toast('该候选已失效，请按当前方案重新查看'); return; }
  if (!candidate.changes.length) { toast('当前方案已是该候选，无需重复应用'); return; }
  const label = candidate.profileLabel;
  applyDocument(candidate.document);
  syncPlanForm();
  pushHistory();
  const saved = saveLocal();
  refreshRight(); render();
  toast(`已应用「${label}」候选（${candidate.changes.length} 项改动），${saved ? '已保存' : '仅本次会话有效'}，可撤销`);
}

function locateAdvisorIssue(issueId) {
  const issue = latestAdvisor?.validation?.issues?.find(entry => entry.id === issueId);
  if (!issue || !issue.objectIds?.length) return;
  const candidates = [
    ...state.rooms.map(obj => ({ kind: 'room', obj })),
    ...state.items.map(obj => ({ kind: 'furniture', obj })),
    ...state.devices.map(obj => ({ kind: 'device', obj })),
  ];
  const target = issue.objectIds.map(id => candidates.find(entry => entry.obj.id === id)).find(Boolean);
  if (!target) { toast('关联对象已不在当前方案中'); return; }
  if (viewMode !== '2d') setViewMode('2d');
  setTool('select');
  selection = { kind: target.kind, id: target.obj.id };
  const obj = target.obj;
  const cx = target.kind === 'room' ? obj.x + obj.w / 2 : obj.x;
  const cy = target.kind === 'room' ? obj.y + obj.h / 2 : obj.y;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  const sx = (cx - view.x) * view.scale, sy = (cy - view.y) * view.scale;
  if (sx < 30 || sx > W - 30 || sy < 30 || sy > H - 30) {
    view.x = cx - W / (2 * view.scale);
    view.y = cy - H / (2 * view.scale);
  }
  renderProps();
  render();
  toast(`已在 2D 中定位「${issue.title}」的关联对象`);
}

/* ---------------- 场景就绪度、分区 BOM 与离线报告 ---------------- */

function setDeliveryFeedback(kind, text) {
  const el = $('delivery-feedback');
  el.className = 'delivery-feedback ' + (kind || '');
  el.dataset.kind = kind || '';
  el.textContent = text || '';
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
}

function renderDelivery() {
  const document = captureDocument();
  const readiness = evaluateScenarios(document);
  const bom = buildBom(document);
  latestDelivery = { budgetMode, readiness, bom };
  $('readiness-count').textContent = readiness.ok
    ? `${readiness.counts.ready}/${readiness.total} 就绪`
    : '不可用';
  $('readiness-count').className = 'cnt' + (readiness.ok && readiness.counts.ready === readiness.total ? '' : ' warn');
  $('readiness').innerHTML = renderReadiness(readiness);
  $('delivery-summary').innerHTML = renderDeliverySummary(bom);
  const stale = $('preview-stale');
  const dialog = $('report-preview');
  stale.hidden = !(dialog.open && lastPreviewSignature !== null && snapshotText() !== lastPreviewSignature);
}

function getDeliverySnapshot() {
  if (!latestDelivery) return null;
  return structuredClone(latestDelivery);
}

function setBudgetMode(mode) {
  if (mode !== 'hard' && mode !== 'soft') return;
  if (budgetMode === mode) return;
  budgetMode = mode;
  refreshRight();
  toast(mode === 'hard' ? '预算策略：严格预算（超预算候选不列入推荐）' : '预算策略：仅提示超支（候选可超预算，由你判断）');
}

function safeDeliveryBase(name) {
  return String(name || '智居方案').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 60) || '智居方案';
}

function downloadText(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function currentReport() {
  const document = captureDocument();
  const now = new Date();
  const html = buildReportHtml(document, { generatedAt: now.toISOString() });
  return { document, html, now, filename: suggestedReportFileName(document.name, now) };
}

function exportBomCsv() {
  try {
    const document = captureDocument();
    const bom = buildBom(document);
    if (!bom.ok) throw new Error((bom.errors || ['计价失败']).join('；'));
    const csv = bomToCsv(bom);
    const filename = safeDeliveryBase(document.name) + '-BOM.csv';
    downloadText(filename, csv, 'text/csv;charset=utf-8');
    const message = `已导出 BOM CSV：${bom.rows.length} 行，目录合计 ¥${bom.totals.grandTotalYuan.toLocaleString('zh-CN')}（与当前方案同源）。`;
    setDeliveryFeedback('success', message);
    toast('BOM CSV 已导出，可在 Excel 中直接打开');
    return true;
  } catch (error) {
    const message = 'BOM 导出失败：' + (error?.message || String(error));
    setDeliveryFeedback('error', message);
    toast(message);
    return false;
  }
}

function openReportPreview() {
  try {
    const report = currentReport();
    const dialog = $('report-preview');
    // 先显示模态层，再把新快照写入 iframe。Chromium 对关闭态 dialog 内
    // 重写 srcdoc 后再次 showModal 可能只保留空白占位；先显示再写入实测正常。
    if (!dialog.open) dialog.showModal();
    $('report-frame').srcdoc = report.html;
    $('report-preview-meta').textContent = `${report.document.name} · 生成于 ${report.now.toLocaleString('zh-CN')} · 自包含离线 HTML`;
    lastPreviewSignature = snapshotText();
    $('preview-stale').hidden = true;
    const message = '已生成当前已采纳方案的单文件离线报告预览；未采纳的候选不会混入。';
    setDeliveryFeedback('success', message);
    return true;
  } catch (error) {
    const message = '报告预览失败：' + (error?.message || String(error));
    setDeliveryFeedback('error', message);
    toast(message);
    return false;
  }
}

function closeReportPreview() {
  const dialog = $('report-preview');
  if (dialog.open) dialog.close(); else dialog.removeAttribute('open');
}

function exportReportHtml() {
  try {
    const report = currentReport();
    downloadText(report.filename, report.html, 'text/html;charset=utf-8');
    const message = `已导出单文件离线报告：${report.filename}（仅包含当前已采纳方案）。`;
    setDeliveryFeedback('success', message);
    toast('HTML 报告已导出，可离线打开或随作业提交');
    return true;
  } catch (error) {
    const message = '报告导出失败：' + (error?.message || String(error));
    setDeliveryFeedback('error', message);
    toast(message);
    return false;
  }
}

function refreshRight() {
  renderProps(); renderStats(); renderSuggestions(); renderBudget(); renderAdvisor(); renderDelivery();
}

/* ---------------- 方案名称 / 预算 / 目标偏好受控表单 ---------------- */

function updatePlanError() {
  const el = $('plan-error');
  const messages = [planErrors.name, planErrors.budget, planErrors.priority].filter(Boolean);
  if (!messages.length) { el.hidden = true; el.textContent = ''; return; }
  el.hidden = false; el.textContent = messages.join('；');
}
function syncPlanForm() {
  const nameEl = $('plan-name'), budgetEl = $('plan-budget'), priorityEl = $('plan-priority');
  nameEl.value = state.name; budgetEl.value = formatBudgetInput(state.brief.budgetYuan); priorityEl.value = state.brief.priority;
  planErrors.name = null; planErrors.budget = null; planErrors.priority = null;
  nameEl.removeAttribute('aria-invalid'); budgetEl.removeAttribute('aria-invalid'); priorityEl.removeAttribute('aria-invalid');
  updatePlanError();
}
function initPlanForm() {
  const nameEl = $('plan-name'), budgetEl = $('plan-budget'), priorityEl = $('plan-priority');
  nameEl.addEventListener('input', () => {
    const checked = validatePlanName(nameEl.value);
    if (!checked.ok) { planErrors.name = checked.error; nameEl.setAttribute('aria-invalid', 'true'); updatePlanError(); return; }
    planErrors.name = null; nameEl.removeAttribute('aria-invalid'); updatePlanError();
    state.name = checked.value; saveLocal();
  });
  nameEl.addEventListener('change', () => {
    const checked = validatePlanName(nameEl.value);
    if (!checked.ok) { planErrors.name = checked.error; nameEl.setAttribute('aria-invalid', 'true'); updatePlanError(); return; }
    planErrors.name = null; nameEl.removeAttribute('aria-invalid'); nameEl.value = checked.value; state.name = checked.value;
    updatePlanError(); pushHistory(); saveLocal();
  });
  budgetEl.addEventListener('input', () => {
    const checked = parseBudgetInput(budgetEl.value);
    if (!checked.ok) { planErrors.budget = checked.error; budgetEl.setAttribute('aria-invalid', 'true'); updatePlanError(); return; }
    planErrors.budget = null; budgetEl.removeAttribute('aria-invalid'); updatePlanError();
    state.brief.budgetYuan = checked.value; saveLocal(); renderBudget(); renderAdvisor();
  });
  budgetEl.addEventListener('change', () => {
    const checked = parseBudgetInput(budgetEl.value);
    if (!checked.ok) { planErrors.budget = checked.error; budgetEl.setAttribute('aria-invalid', 'true'); updatePlanError(); return; }
    planErrors.budget = null; budgetEl.removeAttribute('aria-invalid'); budgetEl.value = formatBudgetInput(checked.value);
    state.brief.budgetYuan = checked.value; updatePlanError(); pushHistory(); saveLocal(); renderBudget(); renderAdvisor();
  });
  priorityEl.addEventListener('change', () => {
    if (!PRIORITY_VALUES.includes(priorityEl.value)) { planErrors.priority = '请选择有效的目标偏好'; priorityEl.setAttribute('aria-invalid', 'true'); updatePlanError(); return; }
    planErrors.priority = null; priorityEl.removeAttribute('aria-invalid'); updatePlanError();
    state.brief.priority = priorityEl.value; pushHistory(); saveLocal(); renderBudget(); renderAdvisor();
  });
}

/* ---------------- 示例、智能布局与导入导出 ---------------- */

function buildDemoDocument() {
  const rooms = [
    mkRoom('客厅', 'living', 0, 0, 5.8, 4.0), mkRoom('餐厅', 'dining', 0, 4.0, 5.8, 3.6),
    mkRoom('主卧', 'bedroom', 5.8, 0, 3.8, 4.0), mkRoom('次卧', 'bedroom', 9.6, 0, 3.0, 4.0),
    mkRoom('厨房', 'kitchen', 5.8, 4.0, 3.0, 3.6), mkRoom('卫生间', 'bath', 8.8, 4.0, 1.9, 3.6),
    mkRoom('书房', 'study', 10.7, 4.0, 1.9, 3.6),
  ];
  const items = rooms.flatMap(room => autoLayoutRoom(room, makeItem));
  const devices = [];
  const put = (roomName, type, rx, ry) => {
    const room = rooms.find(x => x.name === roomName);
    if (!room) return;
    const def = DEV_MAP[type];
    devices.push({ id: nid(), kind: 'device', type, name: def.name, icon: def.icon, color: def.color, price: def.price, x: room.x + rx, y: room.y + ry });
  };
  put('客厅', 'light', 2.9, 2.0); put('客厅', 'ac', 4.6, 0.4); put('客厅', 'speaker', 2.9, 3.2);
  put('客厅', 'curtain', 0.5, 0.25); put('客厅', 'camera', 5.45, 0.4); put('客厅', 'hub', 1.0, 3.55);
  put('客厅', 'socket', 4.2, 3.5); put('主卧', 'light', 1.9, 2.0); put('主卧', 'curtain', 0.4, 0.25);
  put('主卧', 'motion', 3.4, 3.4); put('主卧', 'thermostat', 3.4, 0.4); put('次卧', 'light', 1.5, 2.0);
  put('次卧', 'curtain', 0.4, 0.25); put('次卧', 'vacuum', 2.5, 3.3); put('厨房', 'smoke', 1.5, 1.4);
  put('厨房', 'light', 1.5, 2.6); put('卫生间', 'leak', 0.95, 3.3); put('卫生间', 'motion', 0.95, 1.0);
  put('卫生间', 'light', 1.4, 1.8); put('书房', 'light', 0.95, 1.8); put('书房', 'socket', 0.3, 1.0);
  put('客厅', 'lock', 0.35, 3.6); put('客厅', 'switch', 0.35, 0.5);
  const checked = validateDocumentV2({ schemaVersion: 2, name: '两室两厅智能住宅示例', brief: { ...DEFAULT_BRIEF }, rooms, items, devices });
  if (!checked.ok) throw new Error('示例方案校验失败：' + checked.error);
  return checked.value;
}
function loadDemo({ record = true, persist = true } = {}) {
  applyDocument(buildDemoDocument());
  fitView();
  if (viewMode === '3d') scene3d.fit3();
  syncPlanForm(); refreshRight(); render();
  if (record) { pushHistory(); if (persist) saveLocal(); }
}
function runAutoLayout() {
  if (!state.rooms.length) { toast('还没有房间，先画一个房间吧'); return; }
  const sel = getSelected();
  const targets = (sel && selection.kind === 'room') ? [sel] : state.rooms.slice();
  targets.forEach(room => {
    state.items = state.items.filter(it => !(it.x >= room.x && it.x <= room.x + room.w && it.y >= room.y && it.y <= room.y + room.h));
    state.items.push(...autoLayoutRoom(room, makeItem));
  });
  pushHistory(); saveLocal(); refreshRight(); render();
  toast('已为 ' + targets.length + ' 个房间生成家具布局');
}
function exportPNG() {
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url; a.download = '智能家居平面图.png'; a.click();
  toast('已导出平面图 PNG');
}
function exportJSON() {
  let data;
  try { data = serializeDocument(captureDocument()); } catch (error) { toast('导出失败：' + error.message); return; }
  const safeName = state.name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 60) || '智能家居方案';
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = safeName + '.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('方案已导出为 JSON（schemaVersion 2）');
}
async function importJSON(file) {
  let text;
  try { text = await file.text(); } catch { toast('导入失败：无法读取文件'); return false; }
  const parsed = parseDocumentJson(text);
  if (!parsed.ok) { toast('导入失败：' + parsed.error); return false; }
  if (!window.confirm('确定用文件“' + file.name + '”中的方案替换当前方案吗？当前方案可通过“撤销”恢复。')) {
    toast('已取消导入，当前方案未改动');
    return false;
  }
  applyDocument(parsed.value);
  fitView();
  if (viewMode === '3d') scene3d.fit3();
  syncPlanForm(); refreshRight(); render();
  pushHistory();
  const saved = saveLocal();
  toast(parsed.migratedFrom === 1 ? '已导入旧版方案并升级为 v2' : (saved ? '方案导入成功' : '已导入到本次会话，但本地保存失败'));
  return true;
}

/* ---------------- 事件绑定与启动 ---------------- */

function initEvents() {
  document.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
  document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => {
    activeTab = t.dataset.tab;
    document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === t));
    renderLeft();
  }));
  $('search').addEventListener('input', renderLeft);
  $('btn-undo').addEventListener('click', undo); $('btn-redo').addEventListener('click', redo);
  $('btn-grid').addEventListener('click', () => {
    state.grid = !state.grid; $('btn-grid').classList.toggle('active', state.grid);
    toast(state.grid ? '网格吸附已开启' : '网格吸附已关闭');
  });
  $('btn-autolayout').addEventListener('click', runAutoLayout);
  $('btn-advisor').addEventListener('click', () => {
    $('sec-candidates').scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast('已定位到当前方案的优化候选');
  });
  $('btn-delivery').addEventListener('click', () => {
    $('sec-readiness').scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast('已定位到场景就绪度与交付导出');
  });
  $('candidates').addEventListener('click', event => {
    const modeButton = event.target.closest('button[data-budget-mode]');
    if (modeButton && !modeButton.disabled) { setBudgetMode(modeButton.dataset.budgetMode); return; }
    const button = event.target.closest('button[data-apply-profile]');
    if (button && !button.disabled) applyCandidate(button.dataset.applyProfile);
  });
  $('diagnostics').addEventListener('click', event => {
    const button = event.target.closest('button[data-locate-issue]');
    if (button) locateAdvisorIssue(button.dataset.locateIssue);
  });
  $('btn-demo').addEventListener('click', () => {
    if (!window.confirm('确定载入示例方案吗？当前方案将被替换，可通过“撤销”恢复。')) { toast('已取消载入示例'); return; }
    loadDemo(); toast('已载入示例户型（两室两厅一卫一书房），可撤销');
  });
  $('btn-export').addEventListener('click', exportPNG);
  $('btn-save').addEventListener('click', exportJSON);
  $('btn-bom-export').addEventListener('click', exportBomCsv);
  $('btn-report-preview').addEventListener('click', openReportPreview);
  $('btn-report-export').addEventListener('click', exportReportHtml);
  $('btn-preview-close').addEventListener('click', closeReportPreview);
  $('report-preview').addEventListener('click', event => {
    if (event.target === $('report-preview')) closeReportPreview();
  });
  $('btn-import').addEventListener('click', () => $('file-input').click());
  $('file-input').addEventListener('change', e => {
    if (e.target.files && e.target.files[0]) importJSON(e.target.files[0]);
    e.target.value = '';
  });
  $('btn-clear').addEventListener('click', () => {
    if (!state.rooms.length && !state.items.length && !state.devices.length) return;
    if (!window.confirm('确定清空当前所有房间、家具与设备吗？此操作可通过撤销恢复。')) return;
    state.rooms = []; state.items = []; state.devices = []; selection = null; pending = null;
    pushHistory(); saveLocal(); refreshRight(); render(); toast('画布已清空');
  });
  $('zoom-in').addEventListener('click', () => { view.scale = clamp(view.scale * 1.15, 18, 220); render(); });
  $('zoom-out').addEventListener('click', () => { view.scale = clamp(view.scale / 1.15, 18, 220); render(); });
  $('zoom-fit').addEventListener('click', () => { fitView(); render(); });
  document.querySelectorAll('#view-seg button').forEach(b => b.addEventListener('click', () => setViewMode(b.dataset.view)));
  $('btn-reset3d').addEventListener('click', () => { scene3d.fit3(); render(); });
  window.addEventListener('resize', () => render());
  if (window.ResizeObserver) new ResizeObserver(() => render()).observe(canvas);
  initPlanForm();
}

function init() {
  scene2d = createScene2D(runtime);
  runtime.drawDevBadge = scene2d.drawDevBadge;
  hitTest = scene2d.hitTest;
  scene3d = createScene3D(runtime);
  initEvents();
  renderLeft();

  const loaded = loadDocument(getStorage());
  if (loaded.ok && loaded.document) {
    storageWriteBlocked = false;
    applyDocument(loaded.document);
    resetHistory();
    fitView();
    syncPlanForm();
    refreshRight();
    render();
    if (loaded.source === 'legacy') {
      const saved = saveLocal();
      if (saved) {
        setSaveStatus('saved', '旧版已迁移并保存', '已从旧版本地记录生成 v2 并写入新键，旧键保留。');
        showBootNotice('已从旧版本地记录只读迁移为 v2；旧键未改动。', 'info');
      } else {
        showBootNotice('旧版方案已迁移到本次会话，但写入新版本地存储失败：' + $('save-status').title, 'error');
      }
    } else if (loaded.source === 'legacy-v2') {
      setSaveStatus('saved', '已读取旧键中的 v2 方案', '旧键只读读取，未自动改动。');
      showBootNotice(loaded.warnings.join('；'), 'info');
    } else setSaveStatus('saved', '已从本机恢复', '已在本地存储中找到有效的 v2 方案。');
  } else if (loaded.ok) {
    storageWriteBlocked = false;
    loadDemo({ record: false, persist: false });
    resetHistory();
    saveLocal();
  } else {
    storageWriteBlocked = true;
    loadDemo({ record: false, persist: false });
    resetHistory();
    setSaveStatus('error', '本地记录损坏 · 会话保护中', loaded.error);
    showBootNotice(loaded.error + ' 已载入示例供本次会话使用；本地自动保存已暂停，原记录保持不变。', 'error');
  }
  $('btn-grid').classList.toggle('active', state.grid);
  if (viewMode === '3d') scene3d.initializeCamera();
  updateUndoButtons();
  // getViewport 是只读观测口，供真实指针验收定位画布控制柄，不暴露可变状态。
  window.__zhiju = Object.freeze({
    version: APP_VERSION,
    getDocument: () => captureDocument(),
    getViewport: () => ({ ...view }),
    getAdvisor: () => getAdvisorSnapshot(),
    getDelivery: () => getDeliverySnapshot(),
    getSelection: () => selection ? { ...selection } : null,
    getViewMode: () => viewMode,
  });
}

init();
