// 与 v0.1.0 原型做范围受控的同机浏览器计时：
// 原型只测纯“分房间模板布置”，不测编辑器渲染、规则、评分、生成候选。
// 用法：先把 `git show v0.1.0:index.html` 保存到独立静态目录并在 8767 服务；
// 再运行 node tools/stage5-compare-prototype.mjs > docs/evidence/logs/stage5-prototype-browser.txt
import assert from 'node:assert/strict';
import os from 'node:os';

const CDP = process.env.ZHIJU_CDP || 'http://127.0.0.1:9341';
const PROTOTYPE_URL = process.env.ZHIJU_PROTOTYPE_URL || 'http://127.0.0.1:8767/index.html';
const target = await (await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let seq = 0; const pending = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq; pending.set(id, m => m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result));
  ws.send(JSON.stringify({ id, method, params }));
});
const ev = async expression => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
await send('Runtime.enable'); await send('Page.enable');
await send('Storage.clearDataForOrigin', { origin: new URL(PROTOTYPE_URL).origin, storageTypes: 'local_storage' });
await send('Page.navigate', { url: `${PROTOTYPE_URL}?bench=${Date.now()}` });
for (let i = 0; i < 100; i++) {
  await new Promise(r => setTimeout(r, 100));
  if (await ev(`typeof state !== 'undefined' && state.rooms.length > 0`)) break;
}
const measured = await ev(`(() => {
  const r = performance.now(); const first = state.rooms.flatMap(autoLayoutRoom); const cold = performance.now() - r;
  for (let i = 0; i < 10; i++) state.rooms.forEach(autoLayoutRoom);
  const samples = []; const BATCH = 200;
  for (let i = 0; i < 101; i++) { const s = performance.now(); for (let j = 0; j < BATCH; j++) state.rooms.forEach(autoLayoutRoom); samples.push((performance.now() - s) / BATCH); }
  samples.sort((a, b) => a - b);
  return { rooms: state.rooms.length, generatedFurniture: first.length, cold, median: samples[Math.floor(samples.length / 2)], p95: samples[Math.ceil(samples.length * .95) - 1], min: samples[0], max: samples.at(-1), samples: samples.length, iterationsPerSample: BATCH, scope: 'state.rooms.flatMap(autoLayoutRoom)；不含全量 runAutoLayout 的写回与渲染' };
})()`);
assert.equal(measured.rooms, 7);
assert.ok(measured.generatedFurniture > 0 && measured.median > 0 && measured.max < 1000);
console.log('阶段5 · v0.1.0原型与v1.0.0-rc.1同机计时对照的“原型”侧');
console.log(`measuredAt=${new Date().toISOString()} timezone=Asia/Shanghai node=${process.version} platform=${process.platform} cpu=${os.cpus()[0].model.trim()} logicalCpus=${os.cpus().length}`);
console.log('对照基准：tools/stage5-benchmark.mjs 在 Node 测得默认均衡4候选冷14.86ms/热中位1.29ms/p95 2.02ms；口径见下。');
console.log('共同点：同机、同进程内 performance.now()、冷1次、预热后101样本、中位数与p95按排序取值。');
console.log('原型热调用每个样本循环200次取均值以避开浏览器performance.now约0.1ms的计时粒度。');
console.log('不同点（不可宣称全面更快）：原型只生成一套固定家具模板，不做设备/规则诊断/透明评分/预算/4候选比较，也没有v1的深度校验和确定性候选输出；原型冷调用是首次调用触发JIT，而上述v1默认cold已经包含此前的多组测试调用。因此只比较量级与功能范围。');
console.log(JSON.stringify({ runtime: 'Edge headless 138同机', measured }, null, 2));
await fetch(`${CDP}/json/close/${target.id}`);
ws.close();
