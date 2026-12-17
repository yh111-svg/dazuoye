// 阶段5可复算性能基线。只测纯 Node 核心生成入口，不把静态页首屏或浏览器渲染混入。
// 运行：node tools/stage5-benchmark.mjs > docs/evidence/logs/stage5-benchmark.txt
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import {
  generateCandidates, GENERATOR_VERSION, DEFAULT_GENERATOR_SEED,
  HARD_BUDGET_PROTECTED_DEVICES, HARD_BUDGET_RESERVE
} from '../src/core/generate.mjs';
import { validateDocumentV2 } from '../src/core/schema.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'demo-clean.json'), 'utf8'));

function withBrief({ priority = 'balanced', budgetYuan = null } = {}) {
  return { ...fixture, brief: { priority, budgetYuan } };
}
function stressDocument(copies = 8) {
  const doc = { ...fixture, name: '阶段5规模压力 · 8倍户型', rooms: [], items: [], devices: [] };
  for (let copy = 0; copy < copies; copy++) {
    const shift = copy * 20, suffix = '-stress-' + copy;
    for (const room of fixture.rooms) doc.rooms.push({ ...structuredClone(room), id: room.id + suffix, name: room.name + '-' + copy, x: room.x + shift });
    for (const item of fixture.items) doc.items.push({ ...structuredClone(item), id: item.id + suffix, x: item.x + shift });
    for (const device of fixture.devices) doc.devices.push({ ...structuredClone(device), id: device.id + suffix, x: device.x + shift });
  }
  return doc;
}
const round = n => Math.round(n * 100) / 100;
function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = p => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
  const median = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  return {
    count: sorted.length, medianMs: round(median), minMs: round(sorted[0]), p95Ms: round(at(0.95)),
    maxMs: round(sorted[sorted.length - 1]), samples
  };
}
function bench(label, input, options, { warmups = 5, samples = 31 } = {}) {
  // 冷调用在首次预热之前；各场景共享进程模块缓存与 V8 JIT，故结果只代表此脚本运行方式。
  let started = performance.now();
  const cold = generateCandidates(input, options);
  const coldMs = performance.now() - started;
  for (let i = 0; i < warmups; i++) generateCandidates(input, options);
  const elapsed = [];
  for (let i = 0; i < samples; i++) {
    started = performance.now();
    const result = generateCandidates(input, options);
    elapsed.push(performance.now() - started);
    assert.equal(JSON.stringify(result), JSON.stringify(cold), '同输入同选项须与冷调用逐字节一致');
  }
  assert.equal(validateDocumentV2(input).ok, true, label + ': 输入 schema 不合法');
  return { label, coldMs: round(coldMs), ...stats(elapsed), result: cold };
}

const rows = [
  bench('默认均衡 / soft / 未设预算', withBrief(), { budgetMode: 'soft' }),
  bench('均衡 / hard / ¥50,000（无可行解）', withBrief({ budgetYuan: 50000 }), { budgetMode: 'hard' }),
  bench('均衡 / hard / ¥52,000（预算内精简）', withBrief({ budgetYuan: 52000 }), { budgetMode: 'hard' }),
  bench('舒适优先 / soft / 未设预算', withBrief({ priority: 'comfort' }), { budgetMode: 'soft' }),
  bench('8倍规模 / 均衡 / soft / 未设预算', stressDocument(), { budgetMode: 'soft' }, { warmups: 2, samples: 11 })
];

console.log('智居设计 · 阶段5核心性能基线（可重复脚本）');
console.log(`measuredAt=${new Date().toISOString()} timezone=${Intl.DateTimeFormat().resolvedOptions().timeZone}`);
console.log(`node=${process.version} platform=${process.platform} arch=${process.arch} cpu=${os.cpus()[0]?.model || 'unknown'} logicalCpus=${os.cpus().length}`);
console.log(`generatorVersion=${GENERATOR_VERSION} defaultSeed=${DEFAULT_GENERATOR_SEED} fixtureHash=${JSON.stringify(fixture).length}chars`);
console.log('口径：同进程首次冷调用1次；之后预热；再记录每次 generateCandidates(input, options) 的 performance.now() 毫秒。中位数按排序后中心值；p95为最近秩（ceil(p*n)）。不含模块加载、JSON序列化、浏览器渲染或用户等待。');
console.log('目标（阶段5任务）：默认示例首个结果≤1000ms，全部结果≤3000ms。');
console.log('');
console.log('场景 | 状态 | 候选数 | 冷调用ms | 热调用中位数ms | 最小ms | p95ms | 最大ms | 样本数');
console.log('---|---|---:|---:|---:|---:|---:|---:|---:');
for (const row of rows) console.log(`${row.label} | ${row.result.ok ? row.result.status : row.result.status} | ${row.result.candidates.length} | ${row.coldMs} | ${row.medianMs} | ${row.minMs} | ${row.p95Ms} | ${row.maxMs} | ${row.count}`);
console.log('');
for (const row of rows) {
  const r = row.result;
  console.log(`[${row.label}] status=${r.status} seed=${r.seed} ok=${r.ok} 超预算=${r.candidates.filter(c => c.withinBudget === false || c.overBudget).length} 候选=${r.candidates.map(c => `${c.profile}:${c.totalYuan}元/${c.evaluation.score}分/${c.changes.length}项`).join('；') || '无'}${r.excluded?.length ? '；排除=' + r.excluded.map(e => `${e.profile}:${e.reasonCode || e.reason}`).join('、') : ''}`);
  assert.ok(row.coldMs <= 1000, `${row.label} 首个结果超过1000ms: ${row.coldMs}`);
  assert.ok(row.maxMs <= 3000, `${row.label} 热调用全部结果超过3000ms: ${row.maxMs}`);
}
assert.equal(rows[0].result.ok, true); assert.equal(rows[0].result.candidates.length, 4);
assert.equal(rows[1].result.ok, false); assert.equal(rows[1].result.status, 'budget-infeasible'); assert.equal(rows[1].result.candidates.length, 0);
assert.equal(rows[2].result.ok, true); assert.deepEqual(rows[2].result.candidates.map(c => c.profile), ['budget']);
assert.ok(rows[2].result.candidates.every(c => c.totalYuan <= 52000 && c.withinBudget === true));
assert.equal(rows[3].result.candidates.length, 4);
assert.equal(rows[3].result.candidates[0].profile, 'comfort');
assert.equal(rows[4].result.ok, true); assert.equal(rows[4].result.candidates.length, 4);
assert.ok(rows[4].result.candidates.every(c => c.document.rooms.length === 56 && c.document.items.length <= 248 && c.document.devices.length >= 184));
assert.equal(rows[4].result.candidates.find(c => c.profile === 'balanced').document.items.length, 248);
assert.equal(rows[4].result.candidates.find(c => c.profile === 'balanced').document.devices.length, 184);
assert.ok(rows[4].result.candidates.every(c => c.validation.counts.error === 0 && c.validation.feasible === true));
console.log('');
console.log(`budgetProtection: devices=${HARD_BUDGET_PROTECTED_DEVICES.join(',')} reserve=${JSON.stringify(HARD_BUDGET_RESERVE)}`);
console.log(`observedScaling: 8x默认均衡热调用中位数约为1x的${round(rows[4].medianMs / rows[0].medianMs)}倍；仅说明本机本输入，不外推任意规模。`);
console.log('STAGE5 BENCHMARK PASS');
