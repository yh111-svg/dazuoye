// 阶段5发布候选自动审计：桌面/窄屏、键盘、对话框语义、离线资源边界。
// 仅覆盖自动可检项，不等价于 WCAG 认证或人工可用性测试。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const PORT = process.env.ZHIJU_CDP_PORT || '9341';
const APP = process.env.ZHIJU_APP_URL || 'http://127.0.0.1:8766/';
const OUT = path.resolve('docs/evidence/assets');
const VERSION = '1.0.0-rc.1';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let seq = 0;
const pending = new Map();
const runtimeErrors = [];
const waiters = [];
ws.onmessage = event => {
  const m = JSON.parse(event.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id); pending.delete(m.id);
    m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
  }
  if (m.method === 'Runtime.exceptionThrown') runtimeErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  const list = waiters.filter(w => w.method === m.method);
  for (const w of list) { waiters.splice(waiters.indexOf(w), 1); w.finish(m.params); }
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }));
});
const once = (method, timeout = 5000) => new Promise((resolve, reject) => {
  const w = { method, finish: resolve }; waiters.push(w);
  setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) waiters.splice(i, 1); reject(new Error(`timeout ${method}`)); }, timeout);
});
const ev = async expression => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const until = async (expression, timeout = 8000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await ev(expression)) return;
    await sleep(80);
  }
  throw new Error(`wait timeout: ${expression}`);
};
const screenshot = async name => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  await fs.writeFile(path.join(OUT, name), Buffer.from(r.data, 'base64'));
  console.log(`  screenshot ${name}`);
};
const viewport = async (width, height, mobile = width <= 500) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await sleep(180);
};
const key = async (k, code, modifiers = 0) => {
  const vk = k === 'Tab' ? 9 : k === 'Enter' ? 13 : 27;
  const down = { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers };
  if (k === 'Enter') { down.text = '\r'; down.unmodifiedText = '\r'; }
  await send('Input.dispatchKeyEvent', down);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers });
};

let fresh = 0;
async function freshLoad() {
  await send('Storage.clearDataForOrigin', { origin: new URL(APP).origin, storageTypes: 'local_storage' });
  await send('Page.navigate', { url: `${APP}?stage5=${Date.now()}-${fresh++}` });
  await until(`window.__zhiju && window.__zhiju.version === ${JSON.stringify(VERSION)}`, 12000);
  await sleep(250);
}

await send('Runtime.enable');
await send('Page.enable');
await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
await viewport(1920, 1080, false);
await freshLoad();

console.log('▪ 1920×1080：发布候选默认示例首屏、资源同源且无运行时发布版本偏差');
await screenshot('stage5-desktop-1920.png');
const initial = await ev(`(() => {
  const z = window.__zhiju, d = z.getDocument();
  const resources = performance.getEntriesByType('resource').map(r => r.name);
  const external = resources.filter(u => { try { return new URL(u).origin !== location.origin; } catch { return true; } });
  const scripts = resources.filter(u => /\\.m?js(\\?|$)/.test(new URL(u).pathname + new URL(u).search));
  return { version: z.version, title: document.title, lang: document.documentElement.lang,
    rooms: d.rooms.length, items: d.items.length, devices: d.devices.length,
    generator: z.getAdvisor().generation.generatorVersion, resourceCount: resources.length, scripts, external,
    pageOverflow: document.documentElement.scrollWidth > innerWidth + 1 };
})()`);
assert.equal(initial.version, VERSION);
assert.equal(initial.generator, '1.1.0');
assert.equal(initial.lang, 'zh-CN');
assert.ok(initial.title.includes('智居设计'));
assert.deepEqual([initial.rooms, initial.items, initial.devices], [7, 31, 23]);
assert.deepEqual(initial.external, []);
assert.ok(initial.scripts.length >= 8);
assert.equal(initial.pageOverflow, false);

console.log('▪ 可访问名称静态审计：交互控件没有空名，图像均有替代文本');
const semantics = await ev(`(() => {
  const visible = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const nameOf = el => (el.getAttribute('aria-label') || (el.getAttribute('aria-labelledby') || '').split(/\\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ') || (el.labels ? [...el.labels].map(x => x.textContent).join(' ') : '') || el.getAttribute('alt') || el.getAttribute('title') || el.textContent || '').trim();
  const controls = [...document.querySelectorAll('button,input:not([type=file]),select,textarea,a[href]')].filter(visible);
  const unnamed = controls.filter(el => !nameOf(el)).map(el => el.id || el.tagName);
  const images = [...document.querySelectorAll('img')].map(el => ({ alt: el.getAttribute('alt'), ok: el.hasAttribute('alt') }));
  const landmarks = { main: document.querySelectorAll('main').length, nav: document.querySelectorAll('nav').length, asides: document.querySelectorAll('aside').length };
  const dialog = document.getElementById('report-preview');
  return { controls: controls.length, unnamed, images, landmarks,
    dialogTag: dialog.tagName, dialogLabelledby: dialog.getAttribute('aria-labelledby'),
    dialogLabelledbyExists: !!document.getElementById(dialog.getAttribute('aria-labelledby')),
    frameTitle: document.getElementById('report-frame').getAttribute('title'),
    frameSandbox: document.getElementById('report-frame').getAttribute('sandbox') };
})()`);
assert.deepEqual(semantics.unnamed, []);
assert.ok(semantics.images.every(x => x.ok));
assert.equal(semantics.dialogTag, 'DIALOG');
assert.equal(semantics.dialogLabelledbyExists, true);
assert.ok(semantics.landmarks.main >= 1 && semantics.landmarks.asides >= 1);
assert.ok(semantics.frameTitle.length > 0);
assert.equal(semantics.frameSandbox, 'allow-same-origin');

console.log('▪ 真实 Tab 键序到导出入口，Enter 打开模态报告、初始焦点在对话框内、Escape 关闭');
await ev(`document.getElementById('plan-name').focus()`);
let focused = '';
for (let i = 0; i < 80; i++) {
  await key('Tab', 'Tab');
  focused = await ev(`document.activeElement && document.activeElement.id || ''`);
  if (focused === 'btn-report-preview') break;
}
assert.equal(focused, 'btn-report-preview');
const focusStyle = await ev(`(() => { const s = getComputedStyle(document.activeElement); return { outline: s.outlineStyle, width: s.outlineWidth }; })()`);
assert.notEqual(focusStyle.outline, 'none');
await screenshot('stage5-keyboard-focus.png');
await key('Enter', 'Enter');
await until(`document.getElementById('report-preview').open === true`);
await sleep(300);
const dialogOpen = await ev(`(() => { const d = document.getElementById('report-preview'), f = document.getElementById('report-frame'), r = f.getBoundingClientRect(); const a = document.activeElement; return { open: d.open, activeInDialog: d.contains(a), activeTag: a.tagName, activeId: a.id, frameWidth: Math.round(r.width), frameHeight: Math.round(r.height), srcdocLength: f.srcdoc.length }; })()`);
assert.equal(dialogOpen.open, true);
assert.equal(dialogOpen.activeInDialog, true);
assert.ok(dialogOpen.frameWidth > 300 && dialogOpen.frameHeight > 300 && dialogOpen.srcdocLength > 10000);
await key('Escape', 'Escape');
await until(`document.getElementById('report-preview').open === false`);

console.log('▪ 4 个桌面/窄屏视口：页面无横向溢出，关键控件可读、可操作区域满足触控下限');
const checks = [];
for (const [w, h] of [[1920, 1080], [1366, 768], [1024, 768], [390, 844], [360, 640]]) {
  await viewport(w, h);
  // 以该视口下的首次打开为准，让画布的初始适配反映真实使用，而不是沿用上一个视口的平移缩放。
  await freshLoad();
  await ev(`window.scrollTo(0,0); document.getElementById('right-panel').scrollTop = 0; document.getElementById('left-list').scrollTop = 0; document.querySelector('.tools').scrollLeft = 0;`);
  await sleep(120);
  const m = await ev(`(() => {
    const visible = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    // .tools 是顶栏内部的有意横向滚动带；页面本身不得横向溢出。
    const overflows = [...document.querySelectorAll('body *')].filter(el => { if (!visible(el)) return false; const r = el.getBoundingClientRect(); return r.right > innerWidth + 2 && getComputedStyle(el).position !== 'fixed' && !el.closest('.tools') && !el.closest('.report-dialog'); }).slice(0, 8).map(el => el.id || el.className || el.tagName);
    const keyTargets = ['#btn-report-preview', '#btn-report-export', '#btn-bom-export', '#btn-save', '#plan-name', '#plan-priority', '[data-tab="furniture"]'].map(sel => { const el = document.querySelector(sel); if (!el) return { sel, missing: true }; const r = el.getBoundingClientRect(); return { sel, w: Math.round(r.width), h: Math.round(r.height), visible: visible(el) }; });
    const targets = [...document.querySelectorAll('#right-panel button:not([hidden]), #right-panel input:not([type=file]), #right-panel select, .topbar button, .cat-tabs button')].filter(visible).map(el => { const r = el.getBoundingClientRect(); return { id: el.id || el.textContent.trim().slice(0, 15), w: Math.round(r.width), h: Math.round(r.height) }; });
    const tools = document.querySelector('.tools');
    return { viewport: [innerWidth, innerHeight], docWidth: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth, overflows, keyTargets, toolsWidth: tools.clientWidth, toolsScrollWidth: tools.scrollWidth, tooSmall: targets.filter(x => x.w < 24 || x.h < 24).slice(0, 30), targetCount: targets.length };
  })()`);
  checks.push(m);
  assert.ok(m.docWidth <= w + 1 && m.bodyWidth <= w + 1, `document horizontal overflow ${JSON.stringify(m)}`);
  assert.deepEqual(m.overflows, []);
  console.log(`  ${w}×${h} under24=${m.tooSmall.length} ${JSON.stringify(m.tooSmall)}`);
  assert.ok(m.keyTargets.every(x => x.visible && x.w >= 30 && x.h >= 30), `key target missing/small at ${w}×${h}: ${JSON.stringify(m.keyTargets)}`);
  if (w >= 1024) assert.ok(m.toolsScrollWidth <= m.toolsWidth + 1, `toolbar hidden actions at ${w}×${h}: ${JSON.stringify({ client: m.toolsWidth, scroll: m.toolsScrollWidth })}`);
  // 先收集所有视口的真实尺寸；最终门槛在完整收集后统一检查。
  if (w === 1366) await screenshot('stage5-laptop-1366.png');
  if (w === 360) {
    await screenshot('stage5-narrow-360.png');
    await ev(`document.getElementById('btn-report-preview').click()`);
    await until(`document.getElementById('report-preview').open === true`);
    await sleep(300);
    const mobileDialog = await ev(`(() => { const d = document.getElementById('report-preview').getBoundingClientRect(), f = document.getElementById('report-frame').getBoundingClientRect(); return { left: Math.round(d.left), top: Math.round(d.top), width: Math.round(d.width), height: Math.round(d.height), frameHeight: Math.round(f.height) }; })()`);
    assert.ok(mobileDialog.left >= 0 && mobileDialog.width <= 360 && mobileDialog.frameHeight > 400, JSON.stringify(mobileDialog));
    await screenshot('stage5-narrow-report.png');
    await ev(`document.getElementById('btn-preview-close').click()`);
  }
}
console.log('  ' + checks.map(x => `${x.viewport[0]}×${x.viewport[1]} targets=${x.targetCount} minOK`).join(' | '));
assert.ok(checks.every(x => x.tooSmall.length === 0), '存在小于 24×24 CSS px 的交互目标');
assert.deepEqual(runtimeErrors, []);
await fs.writeFile(path.join('docs/evidence/logs', 'stage5-release-audit-summary.json'), JSON.stringify({ version: VERSION, initial, semantics, focusStyle, dialogOpen, checks, runtimeErrors }, null, 2) + '\n');
console.log('ALL STAGE 5 RELEASE AUDIT STEPS PASSED');
await fetch(`http://127.0.0.1:${PORT}/json/close/${target.id}`);
ws.close();
