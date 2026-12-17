// 阶段4真实浏览器验收：默认 Edge CDP 9333、静态服务 8765；由环境变量覆盖。
// 只通过真实 DOM、指针、下载文件与离线 HTML 验证；window.__zhiju 仅作只读观测。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CDP = process.env.ZHIJU_CDP || 'http://127.0.0.1:9333';
const APP = process.env.ZHIJU_URL || 'http://127.0.0.1:8765/index.html';
const ORIGIN = new URL(APP).origin;
const OUT = process.env.ZHIJU_EVIDENCE || path.join(ROOT, 'docs', 'evidence', 'assets');
const DOWNLOADS = path.join(ROOT, 'docs', 'evidence', 'downloads');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(DOWNLOADS, { recursive: true });
// 仅清理本验收脚本自己生成的下载物，不触碰源码或截图。
for (const name of fs.readdirSync(DOWNLOADS)) {
  if (/^zhiju-report-\d{8}-\d{4}\.html$/.test(name) || /^.+?-BOM\.csv$/.test(name)) fs.rmSync(path.join(DOWNLOADS, name));
}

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
const checkErrors = () => {
  const bad = events.filter(e =>
    (e.method === 'Runtime.exceptionThrown') ||
    (e.method === 'Log.entryAdded' && e.params.entry.level === 'error') ||
    (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error'));
  assert.equal(bad.length, 0, 'browser console/runtime errors: ' + JSON.stringify(bad).slice(0, 1800));
};
const waitReady = async () => {
  for (let i = 0; i < 80; i++) {
    try { if (typeof window.__zhiju !== 'undefined' && await evaluate('typeof window.__zhiju !== "undefined"')) return; } catch {}
    await sleep(100);
  }
  throw new Error('app did not initialize');
};
let pageSeq = 0;
const navigateFresh = async () => {
  try { await evaluate('window.__s4Old = Math.random()'); } catch {}
  await send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'local_storage' });
  await send('Page.navigate', { url: APP + '?stage4=' + (++pageSeq) });
  for (let i = 0; i < 100; i++) {
    try {
      const ready = await evaluate('typeof window.__zhiju !== "undefined" && window.__s4Old === undefined');
      if (ready) { await sleep(350); return; }
    } catch {}
    await sleep(100);
  }
  throw new Error('fresh page did not initialize');
};
const doc = () => evaluate('window.__zhiju.getDocument()');
const advisor = () => evaluate('window.__zhiju.getAdvisor()');
const delivery = () => evaluate('window.__zhiju.getDelivery()');
const stored = () => evaluate('JSON.parse(localStorage.getItem("zhiju.document.v2"))');
const text = selector => evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent || ""`);
const count = selector => evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
const waitPreview = async (mustInclude, mustExclude = []) => {
  for (let i = 0; i < 60; i++) {
    const proof = await evaluate(`(() => {
      const frame = document.getElementById('report-frame');
      const doc = frame.contentDocument;
      const body = doc && doc.body;
      return {
        ready: Boolean(body && body.innerText.trim().length > 1000),
        visible: frame.getBoundingClientRect().height > 0,
        text: body ? body.innerText : '',
        iframeHeight: frame.getBoundingClientRect().height,
        contentHeight: doc?.documentElement?.scrollHeight || 0,
        scripts: doc ? doc.scripts.length : -1
      };
    })()`);
    if (proof.ready && proof.visible && mustInclude.every(word => proof.text.includes(word)) && mustExclude.every(word => !proof.text.includes(word))) {
      assert.equal(proof.scripts, 0, '预览文档不得含脚本');
      assert.ok(proof.iframeHeight > 100 && proof.contentHeight > proof.iframeHeight + 100, 'iframe 应真实绘制可滚动报告正文：' + JSON.stringify(proof));
      return proof;
    }
    await sleep(100);
  }
  throw new Error('预览 iframe 没有绘制预期正文：' + JSON.stringify({ mustInclude, mustExclude }));
};
const click = selector => evaluate(`(() => { const el=document.querySelector(${JSON.stringify(selector)}); if(!el) throw new Error('missing selector'); el.click(); return true; })()`);
const setField = (id, value) => evaluate(`(() => { const el=${id === 'file-input' ? 'document.getElementById(id)' : 'document.getElementById(' + JSON.stringify(id) + ')'}; el.value=${JSON.stringify(value)}; el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); return {value:el.value, invalid:el.getAttribute('aria-invalid')}; })()`);
const screenshot = async name => {
  await sleep(260);
  const result = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(result.data, 'base64'));
  console.log('  screenshot', name);
};
const step = async (title, fn) => { console.log('▪ ' + title); await fn(); checkErrors(); };
const pointerClick = async selector => {
  const pos = await evaluate(`(() => { const el=document.querySelector(${JSON.stringify(selector)}); if(!el) throw new Error('missing pointer target'); el.scrollIntoView({block:'center',inline:'center'}); const r=el.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2,left:r.left,top:r.top,w:r.width,h:r.height}; })()`);
  assert.ok(pos.w > 0 && pos.h > 0 && pos.x >= 0 && pos.y >= 0 && pos.x <= 1600 && pos.y <= 950, JSON.stringify(pos));
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pos.x, y: pos.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pos.x, y: pos.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pos.x, y: pos.y, button: 'left', clickCount: 1 });
  await sleep(280);
};
const waitForFile = async predicate => {
  for (let i = 0; i < 100; i++) {
    const hits = fs.readdirSync(DOWNLOADS).filter(name => !name.endsWith('.crdownload') && predicate(name) && fs.statSync(path.join(DOWNLOADS, name)).size > 0);
    if (hits.length) { await sleep(120); return hits[0]; }
    await sleep(100);
  }
  throw new Error('download did not appear: ' + fs.readdirSync(DOWNLOADS).join(', '));
};
const csvRows = source => {
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\r' && source[i + 1] === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; }
    else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
};

await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DOWNLOADS, eventsEnabled: true });
await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false });
await navigateFresh();

let base;
let baseAdvisor;
let previewHtml;
await step('首次启动：就绪度按实际示例重算 10/1/1，旧清单式场景已下线，严格预算默认不误报', async () => {
  base = await doc();
  baseAdvisor = await advisor();
  assert.equal(await evaluate('window.__zhiju.version'), '1.0.0-rc.1');
  assert.equal(await count('#scenes'), 0);
  assert.equal(await count('#scene-count'), 0);
  assert.equal(baseAdvisor.budgetMode, 'hard');
  assert.equal(baseAdvisor.generation.budgetMode, 'hard');
  assert.equal(baseAdvisor.budgetPolicy.enforced, false);
  assert.equal(baseAdvisor.generation.ok, true);
  assert.equal(baseAdvisor.generation.candidates.length, 4);
  let d = await delivery();
  assert.equal(d.ok, undefined);
  assert.equal(d.budgetMode, 'hard');
  assert.equal(d.readiness.ok, true);
  assert.deepEqual(d.readiness.counts, { ready: 10, partial: 1, 'not-ready': 1 });
  assert.equal(d.readiness.total, 12);
  assert.equal(d.bom.ok, true);
  assert.equal(d.bom.totals.grandTotalYuan, 78647);
  assert.equal(d.bom.reconciliation.matchesCore, true);
  assert.equal(await text('#readiness-count'), '10/12 就绪');
  assert.equal(await count('#readiness .ready-card'), 12);
  assert.equal(await count('#readiness .ready-card[data-status="partial"]'), 1);
  assert.equal(await count('#readiness .ready-card[data-status="not-ready"]'), 1);
  assert.equal(await evaluate('document.querySelector("#readiness .ready-card[data-scenario=dining-light]").dataset.status'), 'not-ready');
  assert.equal(await evaluate('document.querySelector("#readiness .ready-card[data-scenario=kitchen-guard]").dataset.status'), 'partial');
  assert.equal(await evaluate('document.querySelector("#readiness .ready-card[data-scenario=kitchen-guard]").open'), true);
  const kitchen = await text('#readiness .ready-card[data-scenario="kitchen-guard"]');
  assert.ok(kitchen.includes('必需设备 1/2'), kitchen);
  assert.ok(kitchen.includes('缺少必需设备') && kitchen.includes('漏水传感器'), kitchen);
  assert.ok(kitchen.includes('烟雾报警器') && kitchen.includes('漏水传感器') && kitchen.includes('触发假设') && kitchen.includes('仅设计假设，非真实控制'), kitchen);
  const dis = await text('#readiness .ready-disclaimer');
  for (const word of ['不连接真实设备', '不执行控制', '设计假设', '需真实部署验证']) assert.ok(dis.includes(word), '缺少边界：' + word);
  const summary = await text('#delivery-summary');
  for (const word of ['统一目录合计', '¥78,647', '47', '金额对账', '一致', '固定目录展示价']) assert.ok(summary.includes(word), '交付摘要缺少：' + word);
  assert.equal(await count('#delivery-feedback'), 1);
  assert.equal(await evaluate('document.querySelector("#readiness").scrollWidth <= document.querySelector("#readiness").clientWidth + 1'), true);
  await click('#btn-delivery'); await sleep(700);
  await screenshot('stage4-desktop.png');
});

await step('预算策略从界面切换：¥50,000 严格预算无解不推荐；仅提示模式明示超支；¥52,000 只列真正预算内候选', async () => {
  await setField('plan-budget', '50000');
  let a = await advisor();
  assert.equal(a.budgetMode, 'hard');
  assert.equal(a.budgetPolicy.enforced, true);
  assert.equal(a.budgetPolicy.floorYuan, 50418);
  assert.equal(a.budgetPolicy.floorGapYuan, 418);
  assert.equal(a.generation.ok, false);
  assert.equal(a.generation.status, 'budget-infeasible');
  assert.equal(a.generation.candidates.length, 0);
  assert.equal(a.generation.excluded.length, 4);
  assert.equal(a.generation.excluded.every(x => x.code === 'over-budget'), true);
  assert.equal(await count('#candidates .candidate'), 0);
  assert.equal(await count('#candidates .cand-notice[data-status="budget-infeasible"]'), 1);
  const notice = await text('#candidates .cand-notice');
  assert.ok(notice.includes('无可行候选') && /50,?418/.test(notice) && notice.includes('418') && notice.includes('提高预算或手动调整'), notice);
  assert.ok((await text('#candidates .cand-policy-note')).includes('不会把超支配置包装成可行推荐'));
  assert.equal(await evaluate('document.querySelector("#candidates button[data-budget-mode=hard]").getAttribute("aria-pressed")'), 'true');
  assert.equal(await count('#candidates .cand-excluded[open]'), 1);
  assert.ok((await text('#candidates .cand-excluded')).includes('预算精简') && /50,?418/.test(await text('#candidates .cand-excluded')));
  await evaluate('document.getElementById("sec-candidates").scrollIntoView({block:"start"})');
  await screenshot('stage4-hard-infeasible.png');

  await click('#candidates button[data-budget-mode="soft"]'); await sleep(260);
  a = await advisor();
  assert.equal(a.budgetMode, 'soft');
  assert.equal(a.generation.budgetMode, 'soft');
  assert.equal(a.generation.ok, true);
  assert.equal(a.generation.candidates.length, 4);
  assert.equal(a.generation.candidates.some(c => c.withinBudget === false), true);
  assert.equal(await count('#candidates .candidate'), 4);
  assert.equal(await evaluate('document.querySelector("#candidates .cand-policy-note").dataset.mode'), 'soft');
  assert.ok((await text('#candidates .cand-policy-note')).includes('仅提示模式') && (await text('#candidates .cand-policy-note')).includes('超预算'));
  assert.equal(await count('#candidates .cand-notice'), 0);
  assert.equal(await evaluate('document.querySelector("#candidates button[data-budget-mode=soft]").getAttribute("aria-pressed")'), 'true');
  await screenshot('stage4-soft-warning.png');

  await click('#candidates button[data-budget-mode="hard"]'); await sleep(260);
  await setField('plan-budget', '52000');
  a = await advisor();
  assert.equal(a.budgetMode, 'hard');
  assert.equal(a.generation.ok, true);
  assert.equal(a.generation.candidates.length, 1);
  assert.equal(a.generation.candidates[0].profile, 'budget');
  assert.equal(a.generation.candidates[0].totalYuan, 51618);
  assert.equal(a.generation.candidates[0].withinBudget, true);
  assert.ok(a.generation.candidates.every(c => c.totalYuan <= 52000));
  assert.equal(await count('#candidates .candidate'), 1);
  assert.equal(await evaluate('document.querySelector("#candidates .candidate").dataset.within'), 'true');
  assert.ok((await text('#candidates .candidate .budget-chip')).includes('预算内'));
  assert.ok((await text('#candidates .cand-policy-note')).includes('¥50,418'));
  assert.equal(await count('#candidates .cand-excluded'), 1);
  assert.equal(await count('#candidates .cand-excluded[open]'), 0);
  await evaluate('document.getElementById("sec-candidates").scrollIntoView({block:"start"})');
  await screenshot('stage4-hard-feasible.png');
});

await step('采纳候选后：文档/保存/就绪度/BOM 同步变化，真实指针操作可撤销', async () => {
  await navigateFresh();
  const before = await delivery();
  assert.equal(before.readiness.counts.ready, 10);
  await pointerClick('.candidate.top .cand-apply');
  const applied = await doc();
  assert.equal(applied.devices.length, 26);
  assert.equal(applied.devices.reduce((s, x) => s + x.price, 0) + applied.items.reduce((s, x) => s + x.price, 0), 86844);
  assert.deepEqual(await stored(), applied);
  const d = await delivery();
  assert.deepEqual(d.readiness.counts, { ready: 11, partial: 1, 'not-ready': 0 });
  assert.equal(d.bom.totals.grandTotalYuan, 86844);
  assert.equal(d.bom.reconciliation.matchesCore, true);
  assert.equal(await text('#readiness-count'), '11/12 就绪');
  assert.equal(await count('#readiness .ready-card[data-scenario="dining-light"][data-status="ready"]'), 1);
  assert.equal(await count('#readiness .ready-card[data-status="not-ready"]'), 0);
  assert.ok((await text('#delivery-summary')).includes('¥86,844'));
  await evaluate('document.getElementById("sec-readiness").scrollIntoView({block:"start"})');
  await screenshot('stage4-applied-readiness.png');
});

await step('导出前使用中文/特殊字符方案名：离线预览与下载 HTML 同源一致、仅含当前采纳方案且无脚本外链', async () => {
  let r = await setField('plan-name', '阶段四验收 / 远山居');
  assert.equal(r.value, '阶段四验收 / 远山居');
  assert.equal((await doc()).name, '阶段四验收 / 远山居');
  assert.equal((await delivery()).bom.totals.grandTotalYuan, 86844);
  await click('#btn-report-preview'); await sleep(500);
  assert.equal(await evaluate('document.getElementById("report-preview").open'), true);
  assert.equal(await count('#preview-stale[hidden]'), 1);
  previewHtml = await evaluate('document.getElementById("report-frame").srcdoc');
  assert.ok(typeof previewHtml === 'string' && previewHtml.length > 15000);
  const shownProof = await waitPreview(['阶段四验收 / 远山居', '¥86,844'], ['¥78,647']);
  assert.ok(shownProof.iframeHeight > 700, '桌面预览正文区域应可见：' + JSON.stringify(shownProof));
  const meta = await text('#report-preview-meta');
  assert.ok(meta.includes('阶段四验收 / 远山居') && meta.includes('自包含离线 HTML'), meta);
  for (const word of ['阶段四验收 / 远山居', '设计方案报告（离线快照）', '¥86,844', '场景就绪度（静态匹配）', '固定目录展示价', '不连接真实设备']) assert.ok(previewHtml.includes(word), '预览缺少：' + word);
  assert.equal(previewHtml.includes('¥78,647'), false, '预览不应混入采纳前的旧合计');
  assert.equal(/<script\b/i.test(previewHtml), false, '报告不允许脚本');
  assert.equal(/\b(?:src|href)\s*=\s*["']https?:/i.test(previewHtml), false, '报告不允许外链资源');
  assert.ok((await text('#delivery-feedback')).includes('已生成当前已采纳方案的单文件离线报告预览'));
  assert.equal(await evaluate('document.getElementById("report-preview").matches(":modal")'), true);
  await screenshot('stage4-report-preview.png');
  await click('#btn-preview-close'); await sleep(260);
  assert.equal(await evaluate('document.getElementById("report-preview").open'), false);
});

await step('真实下载报告 HTML：离线文件与预览内容一致（只忽略生成时间），由当前已采纳文档独立生成', async () => {
  await pointerClick('#btn-report-export');
  const file = await waitForFile(name => /^zhiju-report-\d{8}-\d{4}\.html$/.test(name));
  const html = fs.readFileSync(path.join(DOWNLOADS, file), 'utf8');
  const normalize = value => value.replace(/生成时间：[^<]+/g, '生成时间：[TIME]');
  assert.equal(normalize(html), normalize(previewHtml));
  assert.equal(normalize(html), normalize(await evaluate('document.getElementById("report-frame").srcdoc')), '导出后的新快照应与当前文档重新生成的预览完全一致（仅允许生成时间不同）');
  assert.ok((await text('#delivery-feedback')).includes('已导出单文件离线报告'));
  assert.equal(await evaluate('document.getElementById("delivery-feedback").dataset.kind'), 'success');
  assert.ok(html.length > 20000);
  await screenshot('stage4-delivery-applied.png');
});

await step('真实下载 BOM CSV：UTF-8 BOM、中文可读、47+ 行明细金额与界面及核心逐分对账', async () => {
  const d = await delivery();
  assert.equal(d.bom.ok, true);
  assert.equal(d.bom.totals.grandTotalYuan, 86844);
  await pointerClick('#btn-bom-export');
  const file = await waitForFile(name => name.endsWith('-BOM.csv'));
  assert.equal(file, '阶段四验收 _ 远山居-BOM.csv');
  const buffer = fs.readFileSync(path.join(DOWNLOADS, file));
  assert.deepEqual([...buffer.subarray(0, 3)], [0xef, 0xbb, 0xbf], '必须带 UTF-8 BOM 以便中文 Excel 识别');
  const csv = buffer.toString('utf8');
  assert.ok(csv.includes('\r\n'));
  assert.equal(csv.replace(/\r\n/g, '').includes('\n'), false, 'CSV 使用 CRLF');
  const rows = csvRows(csv.replace(/^\uFEFF/, ''));
  assert.equal(rows.length, d.bom.rows.length + 1);
  assert.deepEqual(rows[0], ['行号', '区域', '类别', '项目名称', '规格/类型', '数量', '单位', '单价(元)', '小计(元)', '计价口径', '对象ID']);
  assert.ok(rows.every(row => row.length === 11));
  assert.ok(rows.slice(1).every(row => row[1] && row[2] && row[3] && Number(row[7]) >= 0 && Number(row[8]) >= 0));
  assert.equal(new Set(rows.slice(1).map(row => row[2])).size, 2);
  const sum = rows.slice(1).reduce((total, row) => total + Number(row[8]), 0);
  assert.equal(sum, 86844);
  assert.equal(sum, d.bom.totals.grandTotalYuan);
  assert.equal(sum, d.bom.reconciliation.coreDocumentTotalYuan);
  assert.ok((await text('#delivery-feedback')).includes('已导出 BOM CSV') && (await text('#delivery-feedback')).includes('¥86,844'));
  assert.equal(await evaluate('document.getElementById("delivery-feedback").dataset.kind'), 'success');
});

await step('预览打开期间方案被撤销/重做：旧预览标为过期，回到快照状态自动清除，不冒称实时一致', async () => {
  await click('#btn-report-preview'); await sleep(350);
  assert.equal(await evaluate('document.getElementById("preview-stale").hidden'), true);
  await click('#btn-undo'); await sleep(250);
  assert.equal((await doc()).name, '两室两厅智能住宅示例');
  assert.equal(await evaluate('document.getElementById("report-preview").open'), true);
  assert.equal(await evaluate('document.getElementById("preview-stale").hidden'), false);
  assert.ok((await text('#preview-stale')).includes('方案已更新') && (await text('#preview-stale')).includes('上次生成的快照'));
  const staleFrame = await evaluate('(() => { const f=document.getElementById("report-frame"); return {srcdoc:f.srcdoc, rect:f.getBoundingClientRect().toJSON()}; })()');
  assert.ok(staleFrame.srcdoc.includes('阶段四验收 / 远山居') && staleFrame.srcdoc.includes('¥86,844'), '标为过期的预览应继续保留上次快照内容');
  assert.ok(staleFrame.rect.height > 700, '提示条不得挤压 iframe 导致重排空白：' + JSON.stringify(staleFrame.rect));
  const staleProof = await waitPreview(['阶段四验收 / 远山居', '¥86,844'], ['两室两厅智能住宅示例', '¥78,647']);
  assert.ok(staleProof.iframeHeight > 700, '过期提示显示时旧报告仍应真实可见：' + JSON.stringify(staleProof));
  await sleep(500);
  await screenshot('stage4-preview-stale.png');
  await click('#btn-redo'); await sleep(250);
  assert.equal((await doc()).name, '阶段四验收 / 远山居');
  assert.equal(await evaluate('document.getElementById("preview-stale").hidden'), true);
  await click('#btn-preview-close'); await sleep(220);
  assert.equal(await evaluate('document.getElementById("report-preview").open'), false);
});

await step('导出失败反馈：下载或预览抛错时保留方案且给出可读错误，恢复后同一按钮可成功', async () => {
  const before = await doc();
  await evaluate('window.__origCreateObjectURL = URL.createObjectURL; URL.createObjectURL = () => { throw new Error("模拟下载失败"); }');
  await click('#btn-bom-export'); await sleep(160);
  assert.equal(await evaluate('document.getElementById("delivery-feedback").dataset.kind'), 'error');
  assert.ok((await text('#delivery-feedback')).includes('BOM 导出失败') && (await text('#delivery-feedback')).includes('模拟下载失败'));
  assert.ok((await text('#pill-info')).includes('BOM 导出失败'));
  await click('#btn-report-export'); await sleep(160);
  assert.equal(await evaluate('document.getElementById("delivery-feedback").dataset.kind'), 'error');
  assert.ok((await text('#delivery-feedback')).includes('报告导出失败') && (await text('#delivery-feedback')).includes('模拟下载失败'));
  await evaluate('URL.createObjectURL = window.__origCreateObjectURL; delete window.__origCreateObjectURL; window.__origShowModal = HTMLDialogElement.prototype.showModal; HTMLDialogElement.prototype.showModal = function(){ throw new Error("模拟预览失败"); }');
  await click('#btn-report-preview'); await sleep(160);
  assert.equal(await evaluate('document.getElementById("report-preview").open'), false);
  assert.equal(await evaluate('document.getElementById("delivery-feedback").dataset.kind'), 'error');
  assert.ok((await text('#delivery-feedback')).includes('报告预览失败') && (await text('#delivery-feedback')).includes('模拟预览失败'));
  await evaluate('HTMLDialogElement.prototype.showModal = window.__origShowModal; delete window.__origShowModal;');
  assert.deepEqual(await doc(), before, '失败不得改动当前方案');
  assert.deepEqual(await stored(), before, '失败不得改动已保存方案');
  await screenshot('stage4-export-error.png');
  await click('#btn-bom-export'); await sleep(800);
  assert.equal(await evaluate('document.getElementById("delivery-feedback").dataset.kind'), 'success');
});

await step('390px 移动端：就绪度/交付卡片可达、无横向溢出；报告弹层全屏且可关闭', async () => {
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(450);
  const m = await evaluate('(() => { const aside=document.querySelector(".right"); const r=aside.getBoundingClientRect(); const ready=document.getElementById("readiness"); const act=document.getElementById("sec-delivery"); return {innerWidth,docWidth:document.documentElement.scrollWidth,asideW:r.width,rightScroll:aside.scrollWidth,readyW:ready.getBoundingClientRect().width,readyScroll:ready.scrollWidth,deliveryW:act.getBoundingClientRect().width,cards:document.querySelectorAll("#readiness .ready-card").length,buttons:[...act.querySelectorAll("button")].map(b=>({w:b.getBoundingClientRect().width,h:b.getBoundingClientRect().height}))}; })()');
  assert.equal(m.innerWidth, 390);
  assert.ok(m.docWidth <= 390 && m.rightScroll <= Math.ceil(m.asideW) + 1 && m.readyScroll <= Math.ceil(m.readyW) + 1, JSON.stringify(m));
  assert.equal(m.cards, 12);
  assert.ok(m.buttons.length === 3 && m.buttons.every(b => b.w > 120 && b.h >= 28), JSON.stringify(m));
  await evaluate('document.getElementById("sec-readiness").scrollIntoView({block:"start"})'); await sleep(260);
  await screenshot('stage4-mobile-readiness.png');
  await evaluate('document.getElementById("sec-delivery").scrollIntoView({block:"start"})'); await sleep(260);
  await screenshot('stage4-mobile-delivery.png');
  await click('#btn-report-preview'); await sleep(450);
  const dims = await evaluate('(() => { const r=document.getElementById("report-preview").getBoundingClientRect(); return {w:r.width,h:r.height,open:document.getElementById("report-preview").open,innerWidth,innerHeight}; })()');
  assert.equal(dims.open, true);
  assert.ok(dims.w <= 390 && dims.h <= 844 && dims.w >= 380 && dims.h >= 830, JSON.stringify(dims));
  const mobileProof = await waitPreview(['阶段四验收 / 远山居', '¥86,844']);
  assert.ok(mobileProof.iframeHeight > 600, '移动端重新打开的预览应真实显示报告正文：' + JSON.stringify(mobileProof));
  await screenshot('stage4-mobile-preview.png');
  await click('#btn-preview-close'); await sleep(220);
  assert.equal(await evaluate('document.getElementById("report-preview").open'), false);
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false });
  await sleep(220);
});

ws.close();
await fetch(CDP + '/json/close/' + target.id).catch(() => {});
console.log('\nALL STAGE 4 BROWSER ACCEPTANCE STEPS PASSED');
