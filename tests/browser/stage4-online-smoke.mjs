// 公网只读烟测：连接调用方启动的 Edge CDP，不依赖本地静态服务。
// 用法：ZHIJU_CDP=http://127.0.0.1:9340 node tests/browser/stage4-online-smoke.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CDP = process.env.ZHIJU_CDP || 'http://127.0.0.1:9333';
const APP = process.env.ZHIJU_ONLINE || 'https://yh111-svg.github.io/dazuoye/';
const OUT = process.env.ZHIJU_EVIDENCE || path.join(ROOT, 'docs', 'evidence', 'assets');
fs.mkdirSync(OUT, { recursive: true });

const target = await (await fetch(CDP + '/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let nextId = 1;
const pending = new Map();
const events = [];
ws.onmessage = event => {
  const msg = JSON.parse(event.data);
  if (msg.id) {
    const p = pending.get(msg.id); pending.delete(msg.id);
    if (msg.error) p.reject(new Error(JSON.stringify(msg.error))); else p.resolve(msg.result);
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
const badEvents = () => events.filter(e =>
  e.method === 'Runtime.exceptionThrown' ||
  (e.method === 'Log.entryAdded' && e.params.entry.level === 'error') ||
  (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error'));
const screenshot = async name => {
  await sleep(300);
  const result = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(result.data, 'base64'));
  console.log('  screenshot', name);
};

try {
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false });
  const url = APP + '?online-smoke=' + Date.now();
  const response = await send('Page.navigate', { url });
  assert.equal(response.errorText, undefined, JSON.stringify(response));
  for (let i = 0; i < 120; i++) {
    try { if (await evaluate('window.__zhiju?.version === "1.0.0-rc.1"')) break; } catch {}
    await sleep(150);
  }
  assert.equal(await evaluate('window.__zhiju?.version'), '1.0.0-rc.1', '公网页面未加载 1.0.0-rc.1');
  await sleep(450);

  const snap = await evaluate(`(() => {
    const z = window.__zhiju, a = z.getAdvisor(), d = z.getDelivery(), doc = z.getDocument();
    return {
      href: location.href, title: document.title, version: z.version,
      rooms: doc.rooms.length, furniture: doc.items.length, devices: doc.devices.length,
      generatorVersion: a.generatorVersion || a.generation?.generatorVersion,
      budgetMode: a.budgetMode, policyEnforced: a.budgetPolicy?.enforced,
      candidates: a.generation?.candidates?.length,
      readinessCounts: d.readiness?.counts, readinessTotal: d.readiness?.total,
      bomOk: d.bom?.ok, bomTotal: d.bom?.totals?.grandTotalYuan,
      reconciled: d.bom?.reconciliation?.matchesCore,
      deliveryButton: document.getElementById('btn-delivery')?.textContent.trim(),
      readinessCount: document.getElementById('readiness-count')?.textContent
    };
  })()`);
  console.log('PUBLIC_SNAPSHOT ' + JSON.stringify(snap));
  assert.equal(snap.title, '智居设计 · 智能家居设计系统');
  assert.equal(snap.version, '1.0.0-rc.1');
  assert.equal(snap.generatorVersion, '1.1.0');
  assert.equal(snap.budgetMode, 'hard');
  assert.equal(snap.policyEnforced, false);
  assert.equal(snap.candidates, 4);
  assert.deepEqual(snap.readinessCounts, { ready: 10, partial: 1, 'not-ready': 1 });
  assert.equal(snap.readinessTotal, 12);
  assert.equal(snap.bomOk, true);
  assert.equal(snap.bomTotal, 78647);
  assert.equal(snap.reconciled, true);
  assert.ok(snap.deliveryButton.includes('就绪与交付'));
  assert.equal(snap.readinessCount, '10/12 就绪');

  await evaluate('document.getElementById("btn-delivery").click()');
  await sleep(650);
  const ui = await evaluate(`(() => ({
    cards: document.querySelectorAll('#readiness .ready-card').length,
    partial: document.querySelectorAll('#readiness .ready-card[data-status="partial"]').length,
    notReady: document.querySelectorAll('#readiness .ready-card[data-status="not-ready"]').length,
    summary: document.getElementById('delivery-summary').innerText,
    hidden: document.getElementById('sec-delivery').hidden,
    overflow: document.querySelector('.right').scrollWidth - Math.ceil(document.querySelector('.right').getBoundingClientRect().width),
    externalResources: performance.getEntriesByType('resource').map(r => r.name).filter(n => n.startsWith('http') && new URL(n).origin !== location.origin)
  }))()`);
  console.log('PUBLIC_UI ' + JSON.stringify({ ...ui, summary: ui.summary.replace(/\s+/g, ' ').slice(0, 260) }));
  assert.equal(ui.cards, 12);
  assert.equal(ui.partial, 1);
  assert.equal(ui.notReady, 1);
  for (const word of ['统一目录合计', '¥78,647', '金额对账', '一致']) assert.ok(ui.summary.includes(word), '交付摘要缺少 ' + word);
  assert.equal(ui.hidden, false);
  assert.ok(ui.overflow <= 1, '桌面右栏横向溢出 ' + ui.overflow);
  assert.deepEqual(ui.externalResources, [], '页面出现额外第三方资源请求');
  assert.deepEqual(badEvents(), [], '公网页面控制台/运行时错误');
  await screenshot('stage4-online-desktop.png');

  await evaluate('document.getElementById("btn-report-preview").click()');
  let preview;
  for (let i = 0; i < 60; i++) {
    preview = await evaluate(`(() => {
      const f = document.getElementById('report-frame'), d = f?.contentDocument, b = d?.body;
      return { open: document.getElementById('report-preview')?.open, height: f?.getBoundingClientRect().height || 0,
        textLength: b?.innerText.trim().length || 0, scripts: d?.scripts.length ?? -1,
        hasTitle: b?.innerText.includes('两室两厅智能住宅示例') || false };
    })()`);
    if (preview.open && preview.height > 100 && preview.textLength > 1000) break;
    await sleep(100);
  }
  console.log('PUBLIC_PREVIEW ' + JSON.stringify(preview));
  assert.equal(preview.open, true);
  assert.equal(preview.scripts, 0);
  assert.ok(preview.height > 100 && preview.textLength > 1000, '公网报告预览未真实显示正文');
  assert.equal(preview.hasTitle, true);
  await screenshot('stage4-online-preview.png');
  await evaluate('document.getElementById("btn-preview-close").click()');
  await sleep(200);

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(450);
  const mobile = await evaluate(`(() => {
    document.getElementById('sec-delivery').scrollIntoView({ block: 'start' });
    const aside = document.querySelector('.right'), delivery = document.getElementById('sec-delivery');
    return { innerWidth, docWidth: document.documentElement.scrollWidth,
      asideWidth: aside.getBoundingClientRect().width, asideScroll: aside.scrollWidth,
      deliveryWidth: delivery.getBoundingClientRect().width, deliveryScroll: delivery.scrollWidth,
      buttons: [...delivery.querySelectorAll('button')].map(b => Math.round(b.getBoundingClientRect().width)) };
  })()`);
  await sleep(300);
  console.log('PUBLIC_MOBILE ' + JSON.stringify(mobile));
  assert.equal(mobile.innerWidth, 390);
  assert.ok(mobile.docWidth <= 390 && mobile.asideScroll <= Math.ceil(mobile.asideWidth) + 1, '390px 横向溢出 ' + JSON.stringify(mobile));
  assert.ok(mobile.deliveryScroll <= Math.ceil(mobile.deliveryWidth) + 1, '390px 交付卡片溢出 ' + JSON.stringify(mobile));
  assert.equal(mobile.buttons.length, 3);
  assert.deepEqual(badEvents(), [], '公网页面控制台/运行时错误');
  await screenshot('stage4-online-mobile.png');
  console.log('\nSTAGE 4 PUBLIC SMOKE PASSED');
} finally {
  ws.close();
  await fetch(CDP + '/json/close/' + target.id).catch(() => {});
}
