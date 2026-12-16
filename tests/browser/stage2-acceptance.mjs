import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { handlePos } from '../../src/core/geometry.mjs';

const CDP = process.env.ZHIJU_CDP || 'http://127.0.0.1:9333';
const APP = process.env.ZHIJU_URL || 'http://127.0.0.1:8765/index.html';
const ORIGIN = new URL(APP).origin;
const OUT = process.argv[2] || path.join(process.cwd(), 'docs', 'evidence', 'assets');
fs.mkdirSync(OUT, { recursive: true });

const target = await (await fetch(CDP + '/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let nextId = 1;
const pending = new Map();
const events = [];
const dialogs = [];
ws.onmessage = event => {
  const msg = JSON.parse(event.data);
  if (msg.id) {
    const p = pending.get(msg.id); pending.delete(msg.id);
    if (msg.error) p.reject(new Error(JSON.stringify(msg.error))); else p.resolve(msg.result);
  } else if (msg.method === 'Page.javascriptDialogOpening') {
    dialogs.push(msg.params);
    send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  } else events.push(msg);
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = nextId++; pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const evaluate = async expression => {
  const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (reply.exceptionDetails) throw new Error('Page exception: ' + (reply.exceptionDetails.exception?.description || reply.exceptionDetails.text));
  return reply.result.value;
};
const problems = [];
const checkErrors = () => {
  const bad = events.filter(e =>
    (e.method === 'Runtime.exceptionThrown') ||
    (e.method === 'Log.entryAdded' && e.params.entry.level === 'error') ||
    (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error'));
  assert.equal(bad.length, 0, 'browser console/runtime errors: ' + JSON.stringify(bad).slice(0, 1500));
};
const waitReady = async () => {
  for (let i = 0; i < 60; i++) {
    try { if (await evaluate('typeof window.__zhiju !== "undefined"')) return; } catch {}
    await sleep(100);
  }
  throw new Error('app did not initialize');
};
const navigate = async suffix => { await send('Page.navigate', { url: APP + suffix }); await waitReady(); await sleep(350); };
const reload = async () => {
  await evaluate('window.__acceptReloadMarker = Math.random()');
  const marker = await evaluate('window.__acceptReloadMarker');
  await send('Page.reload');
  for (let i = 0; i < 80; i++) {
    try { if (await evaluate(`window.__acceptReloadMarker !== ${JSON.stringify(marker)} && typeof window.__zhiju !== "undefined"`)) { await sleep(350); return; } } catch {}
    await sleep(100);
  }
  throw new Error('reload did not complete');
};
const doc = () => evaluate('window.__zhiju.getDocument()');
const stored = () => evaluate('JSON.parse(localStorage.getItem("zhiju.document.v2"))');
const setField = (id, value, change = true) => evaluate(`(() => { const el=document.getElementById(${JSON.stringify(id)}); el.focus(); el.value=${JSON.stringify(value)}; el.dispatchEvent(new Event('input',{bubbles:true})); ${change ? "el.dispatchEvent(new Event('change',{bubbles:true}));" : ''} return { value:el.value, error:document.getElementById('plan-error').textContent, hidden:document.getElementById('plan-error').hidden, invalid:el.getAttribute('aria-invalid'), status:document.getElementById('save-status').textContent, state:document.getElementById('save-status').dataset.state }; })()`);
const click = selector => evaluate(`(() => { const el=document.querySelector(${JSON.stringify(selector)}); if(!el) throw new Error('missing ${selector}'); el.click(); return true; })()`);
const screenshot = async name => {
  await sleep(250);
  const result = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(result.data, 'base64'));
  console.log('  screenshot', name);
};
const step = async (title, fn) => { console.log('▪ ' + title); await fn(); checkErrors(); };
const setFileInput = (name, text) => evaluate(`(() => { const input=document.getElementById('file-input'); const dt=new DataTransfer(); dt.items.add(new File([${JSON.stringify(text)}], ${JSON.stringify(name)}, {type:'application/json'})); input.files=dt.files; input.dispatchEvent(new Event('change',{bubbles:true})); return input.files.length; })()`);

await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false });
await send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'local_storage' });
await navigate('?accept=1');

let base;
await step('首次启动：空白本地存储 → 示例方案基线并落盘', async () => {
  base = await doc();
  assert.equal(base.schemaVersion, 2);
  assert.equal(base.rooms.length, 7);
  assert.equal(base.items.length, 31);
  assert.equal(base.devices.length, 23);
  assert.equal(base.brief.budgetYuan, null);
  assert.equal(base.brief.priority, 'balanced');
  assert.equal(await evaluate('document.getElementById("save-status").dataset.state'), 'saved');
  assert.equal(await evaluate('!!localStorage.getItem("zhiju.document.v2") && localStorage.getItem("shd-state") === null'), true);
  assert.equal((await stored()).items.length, 31);
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
});

await step('方案名称：空白拒绝保留原值；有效输入去空格、落盘、支持撤销重做', async () => {
  let r = await setField('plan-name', '   ');
  assert.equal(r.error.includes('方案名称'), true, r.error);
  assert.equal(r.invalid, 'true');
  assert.equal((await doc()).name, base.name);
  assert.equal((await stored()).name, base.name);
  r = await setField('plan-name', '  林湾三居 · 全屋智能方案  ');
  assert.equal(r.hidden, true);
  assert.equal((await doc()).name, '林湾三居 · 全屋智能方案');
  assert.equal((await stored()).name, '林湾三居 · 全屋智能方案');
  assert.equal(await evaluate('document.getElementById("plan-name").value'), '林湾三居 · 全屋智能方案');
  assert.equal(r.status, '已保存到本机');
  await click('#btn-undo'); await sleep(80);
  assert.equal((await doc()).name, base.name);
  assert.equal(await evaluate('document.getElementById("plan-name").value'), base.name);
  assert.equal((await stored()).name, base.name);
  await click('#btn-redo'); await sleep(80);
  assert.equal((await doc()).name, '林湾三居 · 全屋智能方案');
  assert.equal(await evaluate('document.getElementById("plan-name").value'), '林湾三居 · 全屋智能方案');
});

await step('目标预算：负数/小数/非数字/超额均拒绝；0 与 50000 合法并更新汇总', async () => {
  for (const value of ['-1', '1.5', 'abc', '100000001']) {
    const r = await setField('plan-budget', value);
    assert.equal(r.invalid, 'true', value);
    assert.equal(r.error.includes('预算'), true, value + ' ' + r.error);
    assert.equal((await doc()).brief.budgetYuan, null, value);
    assert.equal((await stored()).brief.budgetYuan, null, value);
    assert.equal((await evaluate('document.getElementById("budget").textContent')).includes('未设置'), true);
  }
  let r = await setField('plan-budget', '0');
  assert.equal(r.invalid, null);
  assert.equal((await doc()).brief.budgetYuan, 0);
  assert.equal((await evaluate('document.getElementById("budget").textContent')).includes('超出预算'), true);
  r = await setField('plan-budget', '50000');
  assert.equal((await doc()).brief.budgetYuan, 50000);
  assert.equal((await stored()).brief.budgetYuan, 50000);
  const view = await evaluate('document.getElementById("budget").textContent');
  assert.equal(view.includes('目标预算'), true);
  assert.equal(view.includes('¥50,000'), true);
  assert.equal(view.includes('超出预算'), true);
  await setField('plan-budget', '100000');
  assert.equal((await doc()).brief.budgetYuan, 100000);
  const generous = await evaluate('document.getElementById("budget").textContent');
  assert.equal(generous.includes('¥100,000'), true);
  assert.equal(generous.includes('预算余量'), true);
  r = await setField('plan-budget', '');
  assert.equal((await doc()).brief.budgetYuan, null);
  await setField('plan-budget', '50000');
  assert.equal((await stored()).brief.budgetYuan, 50000);
});

await step('目标偏好 + 刷新恢复 + 撤销同步受控表单', async () => {
  const r = await setField('plan-priority', 'safety');
  assert.equal(r.invalid, null);
  assert.equal((await doc()).brief.priority, 'safety');
  assert.equal((await stored()).brief.priority, 'safety');
  assert.equal((await evaluate('document.getElementById("budget").textContent')).includes('安全优先'), true);
  await click('#btn-undo'); await sleep(80);
  assert.equal((await doc()).brief.priority, 'balanced');
  assert.equal(await evaluate('document.getElementById("plan-priority").value'), 'balanced');
  await click('#btn-redo'); await sleep(80);
  assert.equal((await doc()).brief.priority, 'safety');
  await navigate('?accept=2');
  const restored = await doc();
  assert.equal(restored.name, '林湾三居 · 全屋智能方案');
  assert.equal(restored.brief.budgetYuan, 50000);
  assert.equal(restored.brief.priority, 'safety');
  assert.equal(await evaluate('document.getElementById("plan-name").value'), restored.name);
  assert.equal(await evaluate('document.getElementById("plan-budget").value'), '50000');
  assert.equal(await evaluate('document.getElementById("plan-priority").value'), 'safety');
  assert.equal(await evaluate('document.getElementById("save-status").textContent'), '已从本机恢复');
  assert.equal(await evaluate('document.getElementById("boot-warning").hidden'), true);
  base = restored;
  await screenshot('stage2-desktop.png');
});

await step('真实指针：点卡放置、移动、旋转柄、缩放柄、Delete、撤销/重做与落盘', async () => {
  const card = await evaluate('(() => { const r=document.querySelector(".card[data-kind=furniture]").getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()');
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: card.x, y: card.y, button: 'left', buttons: 1, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: card.x, y: card.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(80);
  assert.equal((await evaluate('document.getElementById("pill-info").textContent')).includes('在画布上点击放置'), true);
  const point = await evaluate('(() => { const r=document.getElementById("cv").getBoundingClientRect(); return {x:r.x+r.width*0.22,y:r.y+r.height*0.65}; })()');
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(150);
  let current = await doc();
  assert.equal(current.items.length, base.items.length + 1);
  assert.equal((await stored()).items.length, current.items.length);
  assert.equal((await evaluate('document.getElementById("props").textContent')).includes('旋转角度'), true);
  assert.equal((await evaluate('document.getElementById("stats").textContent')).includes(String(current.items.length)), true);
  await click('#btn-undo'); await sleep(100);
  assert.equal((await doc()).items.length, base.items.length);
  await click('#btn-redo'); await sleep(100);
  assert.equal((await doc()).items.length, base.items.length + 1);
  current = await doc();
  const placed = current.items.at(-1);
  const viewport = await evaluate('window.__zhiju.getViewport()');
  const rect = await evaluate('(() => { const r=document.getElementById("cv").getBoundingClientRect(); return {x:r.x,y:r.y}; })()');
  const screenOf = world => ({ x: rect.x + (world.x - viewport.x) * viewport.scale, y: rect.y + (world.y - viewport.y) * viewport.scale });
  const clickAt = async point => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(100);
  };
  const drag = async (from, to) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x, y: from.y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: from.x, y: from.y, button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 4; i++) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + (to.x - from.x) * i / 4, y: from.y + (to.y - from.y) * i / 4, button: 'left', buttons: 1 });
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: to.x, y: to.y, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(140);
  };
  const itemById = (document, id) => document.items.find(item => item.id === id);
  const center = screenOf(placed);
  await clickAt(center);
  assert.equal((await evaluate('document.getElementById("props").textContent')).includes('旋转角度'), true);
  await drag(center, { x: center.x + 56, y: center.y + 38 });
  const moved = itemById(await doc(), placed.id);
  assert.ok(moved.x !== placed.x || moved.y !== placed.y, '真实拖动后家具坐标应发生变化');
  assert.deepEqual(itemById(await stored(), placed.id), moved, '移动结果应已落盘');
  await click('#btn-undo'); await sleep(100);
  assert.deepEqual(itemById(await doc(), placed.id), placed, '撤销移动应恢复原坐标');
  await click('#btn-redo'); await sleep(100);
  assert.deepEqual(itemById(await doc(), placed.id), moved, '重做移动应恢复新坐标');

  // 旋转柄在对象轮廓之外，必须用真实指针从柄中心开始拖动。
  let freshView = await evaluate('window.__zhiju.getViewport()');
  let freshRect = await evaluate('(() => { const r=document.getElementById("cv").getBoundingClientRect(); return {x:r.x,y:r.y}; })()');
  const screenFor = (world, vp, r) => ({ x: r.x + (world.x - vp.x) * vp.scale, y: r.y + (world.y - vp.y) * vp.scale });
  let middle = screenFor(moved, freshView, freshRect);
  await clickAt(middle);
  const rotateHandle = screenFor(handlePos(moved, 'rotate', freshView.scale), freshView, freshRect);
  await drag(rotateHandle, { x: middle.x + 110, y: middle.y });
  const rotated = itemById(await doc(), placed.id);
  assert.notEqual(rotated.rot, moved.rot, '拖动旋转柄应改变角度');
  assert.equal(rotated.rot % 15, 0, '旋转角度应吸附到 15°');
  assert.deepEqual(itemById(await stored(), placed.id), rotated, '旋转结果应已落盘');
  await click('#btn-undo'); await sleep(100);
  assert.equal(itemById(await doc(), placed.id).rot, moved.rot, '撤销旋转应恢复原角度');
  await click('#btn-redo'); await sleep(100);
  assert.deepEqual(itemById(await doc(), placed.id), rotated, '重做旋转应恢复新角度');

  // 缩放柄位于旋转后的角点，沿局部 (w/2, d/2) 的外向方向拖，宽深都应增大。
  freshView = await evaluate('window.__zhiju.getViewport()');
  freshRect = await evaluate('(() => { const r=document.getElementById("cv").getBoundingClientRect(); return {x:r.x,y:r.y}; })()');
  middle = screenFor(rotated, freshView, freshRect);
  await clickAt(middle);
  const sizeHandle = screenFor(handlePos(rotated, 'size', freshView.scale), freshView, freshRect);
  const rad = rotated.rot * Math.PI / 180;
  const outward = { x: (Math.cos(rad) - Math.sin(rad)) * 42, y: (Math.sin(rad) + Math.cos(rad)) * 42 };
  await drag(sizeHandle, { x: sizeHandle.x + outward.x, y: sizeHandle.y + outward.y });
  const resized = itemById(await doc(), placed.id);
  assert.ok(resized.w > rotated.w && resized.d > rotated.d, '拖动缩放柄应同时增大宽深 ' + JSON.stringify({ rotated, resized }));
  assert.deepEqual(itemById(await stored(), placed.id), resized, '缩放结果应已落盘');
  await click('#btn-undo'); await sleep(100);
  assert.deepEqual(itemById(await doc(), placed.id), rotated, '撤销缩放应恢复原尺寸');
  await click('#btn-redo'); await sleep(100);
  assert.deepEqual(itemById(await doc(), placed.id), resized, '重做缩放应恢复新尺寸');

  // Delete 是全局键盘路径；先用真实指针重新选中重做后的家具。
  freshView = await evaluate('window.__zhiju.getViewport()');
  freshRect = await evaluate('(() => { const r=document.getElementById("cv").getBoundingClientRect(); return {x:r.x,y:r.y}; })()');
  await clickAt(screenFor(resized, freshView, freshRect));
  for (const type of ['keyDown', 'keyUp']) {
    await send('Input.dispatchKeyEvent', { type, key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46, nativeVirtualKeyCode: 46 });
  }
  await sleep(120);
  const afterDelete = await doc();
  assert.equal(afterDelete.items.length, base.items.length, 'Delete 应移除选中的新增家具');
  assert.equal(itemById(afterDelete, placed.id), undefined);
  assert.equal(itemById(await stored(), placed.id), undefined, '删除结果应已落盘');
  await click('#btn-undo'); await sleep(100);
  assert.deepEqual(itemById(await doc(), placed.id), resized, '撤销删除应恢复缩放后的家具');
  await click('#btn-redo'); await sleep(100);
  assert.equal(itemById(await doc(), placed.id), undefined, '重做删除应再次移除家具');
  await click('#btn-undo'); await sleep(100);
  base = await doc();
  assert.deepEqual(itemById(base, placed.id), resized);
});

await step('智能建议添加设备并编辑设备坐标；重复操作不依赖随机数', async () => {
  assert.equal((await evaluate('document.getElementById("suggestions").textContent')).includes('配置已比较完整'), true);
  // 示例本身配置较全；用受支持的 JSON 导入制造“缺少智能音箱”的缺口，再从建议中一键补齐。
  const withGap = structuredClone(base);
  withGap.devices = withGap.devices.filter(device => device.type !== 'speaker');
  await setFileInput('gap.json', JSON.stringify(withGap));
  await sleep(450);
  assert.equal(dialogs.length, 1);
  assert.equal(dialogs[0].type, 'confirm');
  assert.ok(dialogs[0].message.includes('gap.json'));
  assert.equal((await doc()).devices.length, base.devices.length - 1);
  const label = await evaluate('(() => { const b=document.querySelector("#suggestions button[data-add]"); return b ? b.closest(".sug").textContent : null; })()');
  assert.ok(label && label.includes('智能音箱'), 'expected a speaker suggestion, got ' + label);
  await click('#suggestions button[data-add]'); await sleep(100);
  let current = await doc();
  assert.equal(current.devices.length, base.devices.length);
  assert.equal((await stored()).devices.length, current.devices.length);
  assert.equal((await evaluate('document.getElementById("props").textContent')).includes('设备类型'), true);
  const newDev = current.devices[current.devices.length - 1];
  let r = await setField('p-x', '1.2');
  assert.equal(r.invalid, null);
  current = await doc();
  assert.equal(current.devices[current.devices.length - 1].x, 1.2);
  assert.equal((await stored()).devices[current.devices.length - 1].x, 1.2);
  await click('#btn-undo'); await sleep(100);
  current = await doc();
  assert.equal(current.devices[current.devices.length - 1].x, newDev.x);
  await click('#btn-redo'); await sleep(100);
  current = await doc();
  assert.equal(current.devices[current.devices.length - 1].x, 1.2);
  base = current;
});

await step('导出 JSON 集成：blob 为规范 v2，名称与预算一致', async () => {
  await evaluate(`(() => { window.__zhijuExport = {}; const originalURL = URL.createObjectURL; const originalClick = HTMLAnchorElement.prototype.click; URL.createObjectURL = blob => { window.__zhijuExport.blob = blob; return 'blob:about:blank'; }; HTMLAnchorElement.prototype.click = function() { window.__zhijuExport.name = this.download; }; document.getElementById('btn-save').click(); URL.createObjectURL = originalURL; HTMLAnchorElement.prototype.click = originalClick; return true; })()`);
  await sleep(150);
  const exported = await evaluate('(async () => ({ name:window.__zhijuExport.name, size:window.__zhijuExport.blob.size, text:await window.__zhijuExport.blob.text() }))()');
  const parsed = JSON.parse(exported.text);
  assert.equal(parsed.schemaVersion, 2);
  assert.equal(parsed.name, base.name);
  assert.equal(parsed.brief.budgetYuan, 50000);
  assert.equal(parsed.items.length, base.items.length);
  assert.equal(parsed.devices.length, base.devices.length);
  assert.equal(exported.name.endsWith('.json'), true);
});

await step('导入 JSON 集成：非法文件不改状态；有效文件可恢复且可撤销', async () => {
  const beforeText = JSON.stringify(await evaluate('localStorage.getItem("zhiju.document.v2")'));
  const bad = structuredClone(base); bad.rooms[0].w = -1;
  await setFileInput('bad.json', JSON.stringify(bad));
  await sleep(350);
  assert.equal(dialogs.length, 1, 'invalid JSON must not prompt to overwrite');
  assert.equal((await doc()).rooms[0].w, base.rooms[0].w);
  assert.equal((await evaluate('localStorage.getItem("zhiju.document.v2")')).length, JSON.parse(beforeText).length);
  assert.equal((await evaluate('document.getElementById("pill-info").textContent')).includes('导入失败'), true);
  const imported = structuredClone(base); imported.name = '导入回归方案'; imported.brief.priority = 'comfort'; imported.brief.budgetYuan = 68000;
  const before = await doc();
  await setFileInput('valid.json', JSON.stringify(imported));
  await sleep(500);
  assert.equal(dialogs.length, 2);
  assert.ok(dialogs[1].message.includes('valid.json'));
  const after = await doc();
  assert.equal(after.name, '导入回归方案');
  assert.equal(after.brief.priority, 'comfort');
  assert.equal(after.brief.budgetYuan, 68000);
  assert.equal(await evaluate('document.getElementById("plan-name").value'), '导入回归方案');
  assert.equal((await stored()).name, '导入回归方案');
  assert.equal((await evaluate('document.getElementById("pill-info").textContent')).includes('方案导入成功'), true);
  await click('#btn-undo'); await sleep(100);
  assert.equal((await doc()).name, before.name);
  assert.equal((await doc()).devices.length, before.devices.length);
  await click('#btn-redo'); await sleep(100);
  assert.equal((await doc()).name, '导入回归方案');
  base = await doc();
});

await step('载入示例前确认，确认后可撤销恢复原方案', async () => {
  const before = await doc();
  const beforeDialogs = dialogs.length;
  await click('#btn-demo'); await sleep(300);
  assert.equal(dialogs.length, beforeDialogs + 1);
  assert.ok(dialogs.at(-1).message.includes('载入示例'));
  const demo = await doc();
  assert.equal(demo.name, '两室两厅智能住宅示例');
  assert.equal(demo.rooms.length, 7);
  assert.equal(demo.items.length, 31);
  assert.equal(demo.devices.length, 23);
  await click('#btn-undo'); await sleep(150);
  assert.deepEqual(await doc(), before);
  assert.deepEqual(await stored(), before);
});

await step('3D 场景渲染与切回 2D，无运行时错误', async () => {
  await click('#view-seg button[data-view="3d"]'); await sleep(700);
  assert.equal(await evaluate('document.querySelector(".stage").classList.contains("mode3d")'), true);
  assert.equal(await evaluate('getComputedStyle(document.getElementById("btn-reset3d")).display !== "none"'), true);
  await screenshot('stage2-3d.png');
  await click('#view-seg button[data-view="2d"]'); await sleep(250);
  assert.equal(await evaluate('document.querySelector(".stage").classList.contains("mode3d")'), false);
});

await step('390px 移动端：左右栏可达、无横向溢出、顶栏保存反馈可见', async () => {
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(450);
  const m = await evaluate('(() => { const q=s=>document.querySelector(s); const visible=el=>{const c=getComputedStyle(el); return c.display!=="none" && c.visibility!=="hidden";}; const r=q("#save-status").getBoundingClientRect(); return {innerWidth, scrollWidth:document.documentElement.scrollWidth, left:visible(q(".left")), right:visible(q(".right")), stageW:q(".stage").getBoundingClientRect().width, saveRight:r.right, saveW:r.width, topbarW:q(".topbar").getBoundingClientRect().width, leftTop:q(".left").getBoundingClientRect().top, stageBottom:q(".stage").getBoundingClientRect().bottom}; })()');
  assert.equal(m.innerWidth, 390);
  assert.equal(m.scrollWidth <= 390, true, JSON.stringify(m));
  assert.equal(m.left && m.right, true);
  assert.equal(m.stageW <= 390 && m.stageW > 0, true);
  assert.equal(m.saveRight <= 390 && m.saveRight > 0 && m.saveW > 0, true, JSON.stringify(m));
  await screenshot('stage2-mobile.png');
  const reached = await evaluate('(() => { const el=document.querySelector(".right"); el.scrollIntoView({block:"start"}); const r=el.getBoundingClientRect(); const name=document.getElementById("plan-name").getBoundingClientRect(); return {scrollY:window.scrollY, top:r.top, height:r.height, innerHeight, nameTop:name.top}; })()');
  assert.ok(reached.scrollY > 0 && reached.top < reached.innerHeight && reached.height > 0, JSON.stringify(reached));
  assert.ok(reached.nameTop >= 0 && reached.nameTop < reached.innerHeight, JSON.stringify(reached));
  await screenshot('stage2-mobile-plan.png');
  await evaluate('window.scrollTo(0, 0)');
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false });
  await sleep(250);
});

await step('保存失败反馈：setItem 抛异常时仍可编辑，但明确提示仅本次会话有效', async () => {
  const result = await evaluate(`(() => { const original=Storage.prototype.setItem; window.__restoreSetItem=()=>{Storage.prototype.setItem=original;}; Storage.prototype.setItem=function(){throw new DOMException('QuotaExceededError: test','QuotaExceededError');}; const el=document.getElementById('plan-name'); el.value='暂存失败仍可编辑'; el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); return {name:window.__zhiju.getDocument().name,status:document.getElementById('save-status').textContent,state:document.getElementById('save-status').dataset.state,title:document.getElementById('save-status').title}; })()`);
  assert.equal(result.name, '暂存失败仍可编辑');
  assert.equal(result.state, 'error');
  assert.equal(result.status.includes('本地保存失败'), true, result.status);
  assert.equal(result.title.includes('QuotaExceededError'), true);
  assert.equal((await stored()).name, '导入回归方案');
  await evaluate('window.__restoreSetItem()');
  // 恢复存储后再次编辑会重新成功。
  const r = await setField('plan-name', '林湾三居 · 全屋智能方案');
  assert.equal(r.state, 'saved');
  assert.equal((await stored()).name, '林湾三居 · 全屋智能方案');
});

await step('本地 v2 损坏：不覆盖原文，明确错误横幅，会话编辑不再写坏档', async () => {
  const corrupt = '{"schemaVersion":2,"name":"broken"';
  await evaluate(`localStorage.setItem('zhiju.document.v2', ${JSON.stringify(corrupt)})`);
  await reload();
  assert.equal(await evaluate('document.getElementById("save-status").dataset.state'), 'error');
  assert.equal((await evaluate('document.getElementById("save-status").textContent')).includes('本地记录损坏'), true);
  assert.equal(await evaluate('document.getElementById("boot-warning").hidden'), false);
  assert.equal((await evaluate('document.getElementById("boot-warning").textContent')).includes('原记录保持不变'), true);
  assert.equal(await evaluate('localStorage.getItem("zhiju.document.v2")'), corrupt);
  const before = await doc();
  await setField('plan-name', '保护期间改名');
  assert.equal((await doc()).name, '保护期间改名');
  assert.equal(await evaluate('localStorage.getItem("zhiju.document.v2")'), corrupt);
  assert.equal((await evaluate('document.getElementById("save-status").textContent')).includes('会话保护中'), true);
  assert.equal(before.rooms.length, 7);
});

await step('旧版本地记录：只读迁移到 v2、旧键原文不动、默认值补齐', async () => {
  const legacy = { version: 1, rooms: [{ id: 'legacy-room', type: 'living', name: '旧版客厅', x: 0, y: 0, w: 4, h: 3 }], items: [{ id: 'legacy-sofa', kind: 'furniture', type: 'sofa', name: '旧沙发', x: 1, y: 1, rot: 0, w: 2.2, d: 0.95, price: 3000 }], devices: [{ id: 'legacy-light', kind: 'device', type: 'light', name: '主灯', x: 2, y: 1.5, price: 299 }] };
  const legacyText = JSON.stringify(legacy);
  await evaluate(`(() => { localStorage.removeItem('zhiju.document.v2'); localStorage.setItem('shd-state', ${JSON.stringify(legacyText)}); return true; })()`);
  await reload();
  const migrated = await doc();
  assert.equal(migrated.schemaVersion, 2);
  assert.equal(migrated.name, '我的智能家居方案');
  assert.equal(migrated.brief.budgetYuan, null);
  assert.equal(migrated.brief.priority, 'balanced');
  assert.equal(migrated.rooms[0].name, '旧版客厅');
  assert.equal(migrated.items[0].price, 3000);
  assert.equal(migrated.devices[0].price, 299);
  assert.equal(await evaluate('localStorage.getItem("shd-state")'), legacyText);
  assert.equal((await stored()).rooms[0].name, '旧版客厅');
  assert.equal((await evaluate('document.getElementById("save-status").textContent')).includes('旧版已迁移'), true);
  assert.equal(await evaluate('document.getElementById("boot-warning").hidden'), false);
});

checkErrors();
console.log('\nALL BROWSER ACCEPTANCE STEPS PASSED');
await fetch(CDP + '/json/close/' + target.id).catch(() => {});
await new Promise(resolve => {
  const timer = setTimeout(resolve, 600);
  ws.addEventListener('close', () => { clearTimeout(timer); resolve(); }, { once: true });
  ws.close();
});
