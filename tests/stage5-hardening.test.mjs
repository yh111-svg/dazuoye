// 阶段5最终硬化回归：只断言当前公开核心的真实语义，不把演示数据写成固定成绩。
// 覆盖异常入口、极小/极大预算、保护性撤下、空方案、旋转几何、确定性与规模压力。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { generateCandidates, HARD_BUDGET_PROTECTED_DEVICES, hardBudgetRemovalAllowed } from '../src/core/generate.mjs';
import { validateDocument, documentTotal, insideRoom } from '../src/core/validate.mjs';
import { validateDocumentV2 } from '../src/core/schema.mjs';
import { scoreDocument } from '../src/core/score.mjs';

const DEMO = readFileSync(new URL('./fixtures/demo-clean.json', import.meta.url), 'utf8');
const fresh = () => JSON.parse(DEMO);
const withBrief = (priority, budgetYuan) => {
  const doc = fresh();
  doc.brief = { priority, budgetYuan };
  return doc;
};
const count = (list, predicate) => list.filter(predicate).length;

test('入口抗异常：undefined、循环引用与 BigInt 返回可序列化的 invalid-input，而非抛错', () => {
  const circular = fresh();
  circular.self = circular;
  for (const [label, input] of [['undefined', undefined], ['circular', circular], ['bigint', { ...fresh(), budget: 1n }]]) {
    let result;
    assert.doesNotThrow(() => { result = generateCandidates(input); }, label);
    assert.equal(result.ok, false, label);
    assert.equal(result.status, 'invalid-input', label);
    assert.deepEqual(result.candidates, [], label);
    assert.ok(result.reason && result.reason.length > 0, label);
    assert.doesNotThrow(() => JSON.stringify(result), label);
  }
  for (const value of [null, [], 42, 'text']) {
    const result = generateCandidates(value);
    assert.equal(result.ok, false);
    assert.equal(result.status, 'invalid-input');
    assert.deepEqual(result.candidates, []);
  }
});

test('极小预算：soft 不崩溃且诚实标超预算；hard 无解不伪装候选', () => {
  for (const budgetYuan of [0, 1, 100, 1000, 50000, 50417]) {
    const soft = generateCandidates(withBrief('balanced', budgetYuan), { budgetMode: 'soft' });
    assert.equal(soft.ok, true, `soft ${budgetYuan}`);
    assert.equal(soft.candidates.length, 4, `soft ${budgetYuan}`);
    for (const candidate of soft.candidates) {
      assert.equal(candidate.withinBudget, false);
      assert.ok(candidate.totalYuan > budgetYuan);
      assert.ok(Number.isFinite(candidate.evaluation.score));
      assert.equal(candidate.validation.feasible, true);
    }
    const hard = generateCandidates(withBrief('balanced', budgetYuan), { budgetMode: 'hard' });
    assert.equal(hard.ok, false, `hard ${budgetYuan}`);
    assert.equal(hard.status, 'budget-infeasible', `hard ${budgetYuan}`);
    assert.deepEqual(hard.candidates, []);
    assert.equal(hard.excluded.length, 4);
    assert.equal(hard.budgetPolicy.enforced, true);
    assert.equal(hard.budgetPolicy.floorYuan, 50418);
    assert.equal(hard.budgetPolicy.floorGapYuan, 50418 - budgetYuan);
    assert.ok(hard.excluded.every(entry => entry.code === 'over-budget' && entry.totalYuan > budgetYuan));
    assert.match(hard.reason, /目标预算/);
    assert.match(hard.reason, /提高预算|调整配置/);
  }
});

test('硬预算边界真值表：差一元无解、恰好最低价可得、预算内永不夹带超支', () => {
  const floor = generateCandidates(withBrief('balanced', 0), { budgetMode: 'hard' }).budgetPolicy.floorYuan;
  const below = generateCandidates(withBrief('balanced', floor - 1), { budgetMode: 'hard' });
  assert.equal(below.status, 'budget-infeasible');
  const exact = generateCandidates(withBrief('balanced', floor), { budgetMode: 'hard' });
  assert.equal(exact.ok, true);
  assert.equal(exact.status, 'ok');
  assert.deepEqual(exact.candidates.map(candidate => candidate.profile), ['budget']);
  assert.equal(exact.candidates[0].totalYuan, floor);
  assert.equal(exact.candidates[0].withinBudget, true);
  assert.equal(exact.candidates[0].changes.length, 26);
  for (const budgetYuan of [floor, floor + 1, 51618, 52000, 60000, 78647, 100000, 100000000]) {
    const result = generateCandidates(withBrief('balanced', budgetYuan), { budgetMode: 'hard' });
    assert.equal(result.ok, true, `hard ${budgetYuan}`);
    assert.ok(result.candidates.length >= 1 && result.candidates.length <= 4);
    for (const candidate of result.candidates) {
      assert.ok(candidate.totalYuan <= budgetYuan, `${candidate.profile} ${candidate.totalYuan}>${budgetYuan}`);
      assert.equal(candidate.withinBudget, true);
      assert.equal(candidate.validation.feasible, true);
    }
    for (const entry of result.excluded) {
      if (entry.code === 'over-budget') assert.equal(entry.totalYuan - budgetYuan, entry.overYuan);
    }
  }
});

test('最大预算与非法预算：¥100,000,000 可比较四案，越界/负值/非整数由 schema 明确拒绝', () => {
  const max = generateCandidates(withBrief('balanced', 100000000), { budgetMode: 'hard' });
  assert.equal(max.ok, true);
  assert.equal(max.candidates.length, 4);
  assert.ok(max.candidates.every(candidate => candidate.totalYuan <= 100000000 && Number.isFinite(candidate.evaluation.score)));
  for (const budgetYuan of [100000001, -1, 12.5, '50000', Number.POSITIVE_INFINITY, Number.NaN]) {
    const result = generateCandidates(withBrief('balanced', budgetYuan), { budgetMode: 'hard' });
    assert.equal(result.ok, false, String(budgetYuan));
    assert.equal(result.status, 'invalid-input', String(budgetYuan));
    assert.deepEqual(result.candidates, []);
    assert.ok(result.errors.length > 0);
  }
});

test('最低价方案遵守保护承诺：保护设备一个不少，基本家具与备餐/寝居配置仍在', () => {
  const base = fresh();
  const result = generateCandidates({ ...base, brief: { priority: 'balanced', budgetYuan: 50418 } }, { budgetMode: 'hard' });
  assert.equal(result.ok, true);
  const { document: doc, changes } = result.candidates[0];
  assert.equal(validateDocument(doc).feasible, true);
  for (const type of HARD_BUDGET_PROTECTED_DEVICES) {
    assert.equal(count(doc.devices, device => device.type === type), count(base.devices, device => device.type === type), type);
  }
  for (const device of doc.devices) {
    assert.equal(HARD_BUDGET_PROTECTED_DEVICES.includes(device.type), true, '仅保护品类应留在穷尽方案：' + device.type);
  }
  for (const room of base.rooms) {
    if (room.type === 'dining') assert.ok(count(doc.items, item => item.type === 'dining_chair' && insideRoom(room, item)) >= 2);
    if (room.type === 'bedroom') {
      assert.ok(count(doc.items, item => item.type === 'nightstand' && insideRoom(room, item)) >= 1);
      assert.ok(count(doc.items, item => item.type === 'wardrobe' && insideRoom(room, item)) >= 1);
    }
    if (room.type === 'kitchen') assert.ok(count(doc.items, item => item.type === 'fridge' && insideRoom(room, item)) >= 1);
  }
  for (const item of doc.items) {
    assert.equal(hardBudgetRemovalAllowed(doc, item), false, '最低价方案不应还留有按公开规则可撤的家具：' + item.type);
  }
  const removedIds = new Set(changes.filter(change => change.action === 'remove').map(change => change.objectId));
  assert.equal(removedIds.size, 26);
  assert.ok(base.items.some(item => removedIds.has(item.id)));
  assert.equal(doc.items.length, base.items.length - count(changes, change => change.objectKind === 'furniture'));
});

test('空房间与全空集合：合法空方案有有限评分与保守候选；无房间明确拒绝不编造', () => {
  const empty = fresh();
  empty.rooms = [empty.rooms[0]];
  empty.items = [];
  empty.devices = [];
  assert.equal(validateDocumentV2(empty).ok, true);
  const soft = generateCandidates({ ...empty, brief: { priority: 'budget', budgetYuan: null } });
  assert.equal(soft.ok, true);
  assert.equal(soft.candidates.length, 3);
  assert.equal(soft.excluded.length, 1);
  assert.equal(soft.excluded[0].profile, 'budget');
  const baseline = soft.candidates.find(candidate => candidate.profile === 'balanced');
  assert.equal(baseline.document.items.length + baseline.document.devices.length, 0);
  for (const candidate of soft.candidates) {
    assert.ok(Number.isFinite(candidate.evaluation.score));
    assert.equal(candidate.validation.feasible, true);
    if (candidate.profile === 'balanced') assert.deepEqual(candidate.changes, []);
    else {
      assert.ok(candidate.changes.length >= 1);
      assert.ok(candidate.changes.every(change => change.action === 'add'));
    }
  }
  const hardZero = generateCandidates({ ...empty, brief: { priority: 'balanced', budgetYuan: 0 } }, { budgetMode: 'hard' });
  assert.equal(hardZero.ok, true);
  assert.deepEqual(hardZero.candidates.map(candidate => [candidate.profile, candidate.totalYuan]), [['balanced', 0]]);
  const noRooms = fresh();
  noRooms.rooms = [];
  noRooms.items = [];
  noRooms.devices = [];
  const none = generateCandidates(noRooms);
  assert.equal(none.ok, false);
  assert.equal(none.status, 'no-rooms');
  assert.deepEqual(none.candidates, []);
  assert.match(none.reason, /没有房间/);
});

test('旋转与几何保真：原家具保留原角度/位置；生成器只增设备或删家具，不偷转不改框', () => {
  const base = fresh();
  const angles = new Set(base.items.map(item => item.rot));
  assert.deepEqual([...angles].sort((a, b) => a - b), [0, 90, 180, 270], '真实夹具应包含多种旋转');
  for (const candidate of generateCandidates(base).candidates) {
    for (const original of base.items) {
      const kept = candidate.document.items.find(item => item.id === original.id);
      if (kept) assert.deepEqual(kept, original, `${candidate.profile} 改了原家具几何：${original.id}`);
    }
    assert.equal(candidate.changes.some(change => change.action === 'edit'), false);
    assert.equal(validateDocument(candidate.document).feasible, true);
  }
  const unsafe = fresh();
  unsafe.items.find(item => item.type === 'coffee_table').rot = 90;
  assert.equal(validateDocument(unsafe).feasible, false, '这个旋转样本应真实越界/冲突，不能为了测试伪造通过');
  const rejected = generateCandidates(unsafe);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.status, 'infeasible-input');
  assert.deepEqual(rejected.candidates, []);
  assert.ok(rejected.issues.length > 0);
  assert.match(rejected.reason, /不伪造可行布局/);
});

test('组合性质回归：模式×偏好×预算×种子的候选都合法、账实一致、稳定排序且二次调用逐字节一致', () => {
  const modes = ['soft', 'hard'];
  const priorities = ['balanced', 'budget', 'comfort', 'safety'];
  const budgets = [null, 0, 50418, 52000, 86844, 100000000];
  const seeds = ['zhiju-public-v1', 'stress-seed-β', '重复种子'];
  let runs = 0;
  for (const priority of priorities) for (const mode of modes) for (const budgetYuan of budgets) for (const seed of seeds) {
    const input = withBrief(priority, budgetYuan);
    const before = JSON.stringify(input);
    const first = generateCandidates(input, { budgetMode: mode, seed });
    const second = generateCandidates(input, { budgetMode: mode, seed });
    assert.equal(JSON.stringify(first), JSON.stringify(second), `${priority}/${mode}/${budgetYuan}/${seed}`);
    assert.equal(JSON.stringify(input), before, '生成器不得改写输入');
    assert.ok(first.candidates.length >= 0 && first.candidates.length <= 4, first.status);
    assert.equal(first.ok, first.candidates.length > 0);
    if (!first.ok) {
      assert.equal(first.status, 'budget-infeasible');
      assert.equal(mode, 'hard');
      assert.equal(budgetYuan, 0);
      assert.ok(first.excluded.length >= 1);
    }
    assert.equal(new Set(first.candidates.map(candidate => candidate.profile)).size, first.candidates.length);
    let previous = null;
    for (let i = 0; i < first.candidates.length; i++) {
      const candidate = first.candidates[i];
      assert.equal(candidate.rank, i + 1);
      assert.equal(validateDocumentV2(candidate.document).ok, true);
      assert.equal(candidate.validation.feasible, true);
      assert.equal(candidate.totalYuan, documentTotal(candidate.document));
      assert.equal(candidate.evaluation.totalYuan, candidate.totalYuan);
      assert.deepEqual(candidate.evaluation, scoreDocument(candidate.document, { validation: candidate.validation }));
      assert.equal(candidate.deltaYuan, candidate.totalYuan - first.base.totalYuan);
      assert.equal(candidate.changes.reduce((sum, change) => sum + change.deltaYuan, 0), candidate.deltaYuan);
      assert.ok(Number.isFinite(candidate.evaluation.score));
      if (mode === 'hard' && budgetYuan !== null) {
        assert.ok(candidate.totalYuan <= budgetYuan, `${priority}/${budgetYuan}/${candidate.profile}`);
        assert.equal(candidate.withinBudget, true);
      }
      if (previous) {
        const byScore = candidate.evaluation.score <= previous.evaluation.score;
        const tied = candidate.evaluation.score === previous.evaluation.score;
        assert.ok(byScore);
        if (tied) assert.ok(candidate.totalYuan >= previous.totalYuan);
      }
      previous = candidate;
    }
    runs++;
  }
  assert.equal(runs, 2 * 4 * 6 * 3);
});

test('规模压力与冷/热稳定性：8倍户型（56房/248家具/184设备）仍每案硬错误0、结果确定', () => {
  const base = fresh();
  const doc = { ...base, name: '阶段5规模压力 · 8倍户型', rooms: [], items: [], devices: [] };
  for (let copy = 0; copy < 8; copy++) {
    const shift = copy * 20;
    const suffix = '-stress-' + copy;
    for (const room of base.rooms) doc.rooms.push({ ...structuredClone(room), id: room.id + suffix, name: room.name + '-' + copy, x: room.x + shift });
    for (const item of base.items) doc.items.push({ ...structuredClone(item), id: item.id + suffix, x: item.x + shift });
    for (const device of base.devices) doc.devices.push({ ...structuredClone(device), id: device.id + suffix, x: device.x + shift });
  }
  assert.equal(doc.rooms.length, 56);
  assert.equal(doc.items.length, 248);
  assert.equal(doc.devices.length, 184);
  assert.equal(validateDocumentV2(doc).ok, true);
  const start = performance.now();
  const result = generateCandidates(doc);
  const elapsedMs = performance.now() - start;
  assert.equal(result.ok, true);
  assert.equal(result.candidates.length, 4);
  assert.ok(elapsedMs < 15000, `规模压力回归过慢：${elapsedMs.toFixed(1)}ms`);
  for (const candidate of result.candidates) {
    assert.equal(candidate.validation.feasible, true);
    assert.equal(validateDocumentV2(candidate.document).ok, true);
    assert.equal(candidate.totalYuan, documentTotal(candidate.document));
    assert.ok(Number.isFinite(candidate.evaluation.score));
  }
  const again = generateCandidates(doc);
  assert.equal(JSON.stringify(result), JSON.stringify(again));
});
