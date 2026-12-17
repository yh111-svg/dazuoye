// 阶段3真实浏览器验收：默认 Edge CDP 在 9333，静态服务在 8765；可由环境变量覆盖。
// 仅通过真实 DOM 事件/受控表单/导入文件与页面交互，观测口 window.__zhiju 只读。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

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
  assert.equal(bad.length, 0, 'browser console/runtime errors: ' + JSON.stringify(bad).slice(0, 1800));
};
const waitReady = async () => {
  for (let i = 0; i < 80; i++) {
    try { if (await evaluate('typeof window.__zhiju !== "undefined"')) return; } catch {}
    await sleep(100);
  }
  throw new Error('app did not initialize');
};
let pageSeq = 0;
const navigateFresh = async () => {
  const marker = Math.random();
  try { await evaluate('window.__s3Old = Math.random()'); } catch {}
  const oldMarker = await evaluate('window.__s3Old').catch(() => null);
  await send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'local_storage' });
  await send('Page.navigate', { url: APP + '?stage3=' + (++pageSeq) });
  for (let i = 0; i < 100; i++) {
    try {
      const ready = await evaluate(`typeof window.__zhiju !== "undefined" && window.__s3Old === undefined`);
      if (ready) { await sleep(350); return; }
    } catch {}
    await sleep(100);
  }
  throw new Error('fresh page did not initialize');
};
const doc = () => evaluate('window.__zhiju.getDocument()');
const advisor = () => evaluate('window.__zhiju.getAdvisor()');
const stored = () => evaluate('JSON.parse(localStorage.getItem("zhiju.document.v2"))');
const text = selector => evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent || ""`);
const count = selector => evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
const click = selector => evaluate(`(() => { const el=document.querySelector(${JSON.stringify(selector)}); if(!el) throw new Error('missing selector'); el.click(); return true; })()`);
const setField = (id, value) => evaluate(`(() => { const el=document.getElementById(${JSON.stringify(id)}); el.value=${JSON.stringify(value)}; el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); return {value:el.value, invalid:el.getAttribute('aria-invalid')}; })()`);
const setFileInput = (name, value) => evaluate(`(() => { const input=document.getElementById('file-input'); const dt=new DataTransfer(); dt.items.add(new File([${JSON.stringify(JSON.stringify(value))}], ${JSON.stringify(name)}, {type:'application/json'})); input.files=dt.files; input.dispatchEvent(new Event('change',{bubbles:true})); return input.files.length; })()`);
const screenshot = async name => {
  await sleep(220);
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
  await sleep(250);
};

await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false });
await navigateFresh();

let base;
let baseAdvisor;
await step('首次启动：规则诊断 0 硬错误 4 建议，评分卡 79.14，四候选与只读观测一致', async () => {
  base = await doc();
  baseAdvisor = await advisor();
  // 阶段四发布后应用版本前移；此回归仍核验阶段三的诊断、评分与候选行为。
  assert.equal(await evaluate('window.__zhiju.version'), '1.0.0-rc.1');
  assert.deepEqual(baseAdvisor.counts, { error: 0, warning: 4, total: 4 });
  assert.equal(baseAdvisor.feasible, true);
  assert.equal(baseAdvisor.evaluation.score, 79.14);
  assert.equal(baseAdvisor.evaluation.priority, 'balanced');
  assert.equal(baseAdvisor.evaluation.dimensions.budgetFit.evaluated, false);
  assert.equal(baseAdvisor.generation.ok, true);
  assert.deepEqual(baseAdvisor.generation.candidates.map(c => c.profile), ['comfort', 'safety', 'budget', 'balanced']);
  assert.deepEqual(baseAdvisor.generation.candidates.map(c => c.score), [85.91, 85.81, 79.36, 79.14]);
  assert.equal(baseAdvisor.generation.candidates[0].deltaYuan, 8197);

  assert.equal(await count('#diagnostics .advisor-verdict[data-feasible="true"]'), 1);
  assert.equal(await count('#diagnostics .issue.warning'), 4);
  assert.equal(await count('#diagnostics .issue.error'), 0);
  assert.equal(await text('#diagnostic-count'), '4 条建议');
  assert.equal(await evaluate('[...document.querySelectorAll("#diagnostics .issue")].every(el => el.dataset.ruleId && el.dataset.issueId && el.open === false)'), true);
  assert.equal(await evaluate('document.querySelector("#scorecard .score-hero").dataset.score'), '79.14');
  assert.equal(await count('#scorecard .score-dim'), 4);
  assert.equal(await count('#scorecard .score-dim.na'), 1);
  assert.ok((await text('#scorecard .score-dim[data-dimension="budgetFit"]')).includes('未设目标预算'));
  assert.equal(await count('.candidate'), 4);
  assert.equal(await count('.candidate .cand-apply'), 4);
  assert.equal(await count('.candidate .cand-apply[disabled]'), 1);
  assert.equal(await evaluate('document.querySelector(".candidate.top").dataset.profile'), 'comfort');
  assert.equal(await text('#candidate-count'), '4 个可比较方案');
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
  await evaluate('document.getElementById("right-panel").scrollTop = 0');
  await screenshot('stage3-desktop.png');
});

await step('透明评分卡默认折叠，展开可见公式、归一权重、覆盖组件、安全逐项与空间局限', async () => {
  assert.equal(await count('#scorecard .score-details'), 1);
  assert.equal(await evaluate('document.querySelector("#scorecard .score-details").open'), false);
  await click('#scorecard .score-details summary');
  assert.equal(await evaluate('document.querySelector("#scorecard .score-details").open'), true);
  const details = await text('#scorecard .score-details');
  for (const expected of ['加权规则', '未设置目标预算', '归一 40%', '核心家具覆盖', '厨房 · 水浸传感器', '主卧', '保守 AABB', '不代表真实探测范围']) {
    assert.ok(details.includes(expected), '评分明细缺少: ' + expected);
  }
  assert.equal(await count('#scorecard .score-detail-block'), 4);
  await evaluate('document.getElementById("sec-scorecard").scrollIntoView({block:"start"})');
  await screenshot('stage3-score-details.png');
  await evaluate('document.getElementById("right-panel").scrollTop = 0');
  await click('#scorecard .score-details summary');
});

await step('真实指针从建议定位关联对象：自动回到2D、切换选择并同步属性面板', async () => {
  const firstIssue = await evaluate('(() => { const el = document.querySelector("#diagnostics .issue.warning"); return { id: el.dataset.issueId, ruleId: el.dataset.ruleId }; })()');
  await evaluate('document.querySelector("#diagnostics .issue.warning").open = true');
  await click('#view-seg button[data-view="3d"]');
  assert.equal(await evaluate('window.__zhiju.getViewMode()'), '3d');
  await evaluate('document.getElementById("sec-diagnostics").scrollIntoView({block:"start"})');
  await pointerClick('#diagnostics .issue.warning .issue-locate');
  await sleep(120);
  assert.equal(await evaluate('window.__zhiju.getViewMode()'), '2d');
  assert.equal(await evaluate('document.querySelector(".stage").classList.contains("mode3d")'), false);
  const located = await advisor();
  const issue = located.issues.find(item => item.id === firstIssue.id);
  assert.ok(issue && issue.objectIds.length > 0);
  const selection = await evaluate('window.__zhiju.getSelection()');
  assert.equal(selection.id, issue.objectIds.find(id => id.length > 0));
  assert.ok(['room', 'furniture', 'device'].includes(selection.kind));
  assert.ok((await text('#pill-info')).includes('已在 2D 中定位'));
  await evaluate('document.getElementById("right-panel").scrollTop = 0');
  await screenshot('stage3-locate-issue.png');
});

await step('偏好/预算受控改变时，评分卡、候选排序与首选画像真实联动并可撤销', async () => {
  let r = await setField('plan-priority', 'safety');
  assert.equal(r.value, 'safety');
  let a = await advisor();
  assert.equal(a.evaluation.priority, 'safety');
  assert.equal(a.evaluation.score, 78.51);
  assert.equal(a.generation.candidates[0].profile, 'safety');
  assert.equal(a.generation.candidates[0].score, 88.51);
  assert.equal(await evaluate('document.querySelector("#scorecard .score-hero").dataset.priority'), 'safety');
  assert.equal(await evaluate('document.querySelector(".candidate.top").dataset.profile'), 'safety');
  assert.ok((await text('.candidate.top .cand-desc')).length > 0);
  await evaluate('document.getElementById("sec-candidates").scrollIntoView({block:"start"})');
  await screenshot('stage3-priority-safety.png');
  await click('#btn-undo'); await sleep(150);
  assert.equal((await advisor()).evaluation.priority, 'balanced');
  assert.equal(await evaluate('document.querySelector(".candidate.top").dataset.profile'), 'comfort');
  await click('#btn-redo'); await sleep(150);
  assert.equal((await advisor()).evaluation.priority, 'safety');

  await setField('plan-priority', 'budget');
  a = await advisor();
  assert.equal(a.evaluation.dimensions.budgetFit.evaluated, false);
  assert.equal(a.generation.candidates[0].profile, 'safety');
  assert.equal(await evaluate('document.querySelector("[data-testid=budget-missing-hint]").tagName'), 'DIV');
  assert.ok((await text('[data-testid=budget-missing-hint]')).includes('预算优先尚未设置目标预算'));
  await setField('plan-priority', 'safety');

  r = await setField('plan-budget', '80000');
  assert.equal(r.value, '80000');
  a = await advisor();
  assert.equal(a.evaluation.score, 75.74);
  assert.equal(a.evaluation.dimensions.budgetFit.evaluated, true);
  assert.equal(a.generation.candidates[0].profile, 'safety');
  assert.equal(await evaluate('document.querySelector("#scorecard .score-hero").dataset.score'), '75.74');
  assert.equal(await evaluate('document.querySelector(".candidate.top").dataset.profile'), 'safety');
  assert.equal(await evaluate('document.querySelector(".candidate.top").dataset.within'), 'true');
  assert.ok((await text('.candidate.top .budget-chip')).includes('预算内'));

  // 阶段四起默认严格预算；本回归显式选择“仅提示超支”以继续核验阶段三的旧排序行为。
  await setField('plan-priority', 'budget');
  await click('button[data-budget-mode="soft"]');
  assert.equal((await advisor()).generation.budgetMode, 'soft');
  await setField('plan-budget', '50000');
  a = await advisor();
  assert.equal(a.evaluation.score, 38.6);
  assert.equal(a.evaluation.dimensions.budgetFit.detail.withinBudget, false);
  assert.equal(a.evaluation.dimensions.budgetFit.score, 31.79);
  assert.equal(a.generation.candidates[0].profile, 'budget');
  assert.equal(a.generation.candidates[0].score, 43.8);
  assert.equal(a.generation.candidates[0].withinBudget, false);
  assert.equal(a.generation.candidates[0].totalYuan, 64017);
  assert.equal(a.generation.candidates[0].changes.length, 14);
  assert.equal(await evaluate('document.querySelector(".candidate.top").dataset.profile'), 'budget');
  assert.equal(await evaluate('document.querySelector(".candidate.top").dataset.within'), 'false');
  assert.ok((await text('.candidate.top .budget-chip')).includes('超预算'));
  assert.ok((await text('.candidate.top .cand-changes summary')).includes('14 项改动'));
  await evaluate('document.getElementById("sec-candidates").scrollIntoView({block:"start"})');
  await screenshot('stage3-budget-candidate.png');
});

await step('真实指针应用首选候选：只读计算落为文档、保存成功、保持硬约束、可完整撤销', async () => {
  await navigateFresh();
  base = await doc();
  baseAdvisor = await advisor();
  assert.equal(baseAdvisor.generation.candidates[0].profile, 'comfort');
  await pointerClick('.candidate.top .cand-apply');
  const after = await doc();
  assert.equal(after.devices.length, base.devices.length + 3);
  assert.equal(after.devices.length, 26);
  assert.equal(after.items.length, base.items.length);
  assert.deepEqual(after.rooms, base.rooms);
  assert.deepEqual(after.brief, base.brief);
  assert.equal(after.name, base.name);
  assert.equal(after.devices.reduce((sum, item) => sum + item.price, 0) + after.items.reduce((sum, item) => sum + item.price, 0), 86844);
  assert.deepEqual(await stored(), after);
  const savedAdvisor = await advisor();
  assert.equal(savedAdvisor.feasible, true);
  assert.equal(savedAdvisor.counts.error, 0);
  assert.equal(savedAdvisor.evaluation.score, 85.91);
  assert.deepEqual(savedAdvisor.generation.candidates.map(c => c.profile), ['safety', 'budget', 'balanced']);
  assert.equal(savedAdvisor.generation.candidates[0].score, 92.57);
  assert.equal(savedAdvisor.generation.excluded[0].profile, 'comfort');
  assert.equal(await count('.candidate'), 3);
  assert.equal(await count('.candidate[data-profile="comfort"]'), 0);
  assert.equal(await evaluate('document.querySelector(".candidate.top").dataset.profile'), 'safety');
  assert.ok((await text('#pill-info')).includes('已应用「舒适升级」候选（3 项改动）'));
  assert.ok((await text('#save-status')).includes('已保存'));
  await evaluate('document.getElementById("sec-candidates").scrollIntoView({block:"start"})');
  await screenshot('stage3-applied.png');

  await click('#btn-undo'); await sleep(200);
  assert.deepEqual(await doc(), base);
  assert.deepEqual(await stored(), base);
  const undone = await advisor();
  assert.equal(undone.evaluation.score, 79.14);
  assert.equal(undone.generation.candidates.length, 4);
  assert.equal(await count('.candidate'), 4);
  assert.equal(await evaluate('document.querySelector(".candidate.top").dataset.profile'), 'comfort');
});

await step('硬冲突输入：红色硬错误阻断候选并保留诊断，修复撤销后立即恢复推荐', async () => {
  const bad = structuredClone(base);
  bad.devices[0].x = 999; bad.devices[0].y = 999;
  await setFileInput('hard-conflict.json', bad);
  for (let i = 0; i < 30; i++) {
    if ((await doc()).devices[0].x === 999) break;
    await sleep(100);
  }
  assert.equal((await doc()).devices[0].x, 999);
  const a = await advisor();
  assert.equal(a.feasible, false);
  assert.equal(a.counts.error, 1);
  assert.equal(a.issues.find(issue => issue.severity === 'error').ruleId, 'H-GEO-03');
  assert.equal(a.generation.ok, false);
  assert.equal(a.generation.status, 'infeasible-input');
  assert.equal(a.generation.candidates.length, 0);
  assert.equal(await count('#diagnostics .advisor-verdict.bad[data-feasible="false"]'), 1);
  assert.equal(await count('#diagnostics .issue.error[data-rule-id="H-GEO-03"]'), 1);
  assert.equal(await evaluate('document.querySelector("#diagnostics .issue.error").open'), true);
  assert.ok((await text('#diagnostics')).includes('硬冲突') || (await text('#diagnostics')).includes('越界'));
  assert.equal(await evaluate('document.querySelector("#scorecard .score-hero").dataset.feasible'), 'false');
  assert.ok((await text('#scorecard .score-hero')).includes('硬错误'));
  assert.equal(await count('#candidates .candidate'), 0);
  assert.equal(await count('#candidates .cand-notice[data-status="infeasible-input"]'), 1);
  assert.ok((await text('#candidates .cand-notice')).includes('不伪造可行布局'));
  assert.equal(await text('#candidate-count'), '暂不可用');
  await evaluate('document.getElementById("sec-diagnostics").scrollIntoView({block:"start"})');
  await screenshot('stage3-hard-conflict.png');

  await click('#btn-undo'); await sleep(250);
  assert.equal((await advisor()).feasible, true);
  assert.equal(await count('.candidate'), 4);
  assert.equal(await count('#diagnostics .issue.error'), 0);
});

await step('390px 移动端：诊断/评分/候选卡片可达、无横向溢出、按钮可触发应用并保留全部内容', async () => {
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(500);
  const m = await evaluate('(() => { const aside=document.querySelector(".right"); const r=aside.getBoundingClientRect(); return {innerWidth,docWidth:document.documentElement.scrollWidth,asideW:r.width,rightScroll:aside.scrollWidth,overflow:getComputedStyle(aside).overflowY,diag:!!document.querySelector("#diagnostics .advisor-verdict"),score:!!document.querySelector("#scorecard .score-hero"),cards:document.querySelectorAll(".candidate").length,buttons:[...document.querySelectorAll(".cand-apply")].map(b=>b.getBoundingClientRect().width)}; })()');
  assert.equal(m.innerWidth, 390);
  assert.ok(m.docWidth <= 390, JSON.stringify(m));
  assert.ok(m.asideW > 0 && m.rightScroll <= Math.ceil(m.asideW) + 1, JSON.stringify(m));
  assert.equal(m.diag && m.score && m.cards === 4, true, JSON.stringify(m));
  assert.ok(m.buttons.every(width => width > 36), JSON.stringify(m));
  await evaluate('document.getElementById("sec-diagnostics").scrollIntoView({block:"start"})');
  await sleep(250);
  await screenshot('stage3-mobile-diagnostics.png');
  await evaluate('document.getElementById("sec-candidates").scrollIntoView({block:"start"})');
  await sleep(250);
  await screenshot('stage3-mobile-candidates.png');
  assert.ok(await evaluate('window.scrollY > 0 && document.getElementById("sec-candidates").getBoundingClientRect().top < innerHeight'));

  // 390px 下仍通过真实事件应用候选，不能仅有静态卡片。
  await evaluate('document.querySelector(".candidate.top .cand-apply").click()'); await sleep(250);
  assert.equal((await doc()).devices.length, 26);
  assert.equal((await advisor()).generation.candidates.length, 3);
  assert.equal(await count('.candidate'), 3);
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false });
  await sleep(250);
  await evaluate('window.scrollTo(0, 0)');
});

ws.close();
console.log('\nALL STAGE 3 BROWSER ACCEPTANCE STEPS PASSED');
