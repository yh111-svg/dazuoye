import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  generateCandidates, GENERATOR_VERSION, BUDGET_MODES, HARD_BUDGET_PROTECTED_DEVICES,
  HARD_BUDGET_RESERVE, hardBudgetRemovalAllowed
} from '../src/core/generate.mjs';
import { ESSENTIAL_FURNISHINGS, insideRoom, documentTotal } from '../src/core/validate.mjs';
import { validateDocumentV2 } from '../src/core/schema.mjs';

const DEMO = readFileSync(new URL('./fixtures/demo-clean.json', import.meta.url), 'utf8');
const fresh = () => JSON.parse(DEMO);
const withBudget = budgetYuan => {
  const doc = fresh();
  doc.brief.budgetYuan = budgetYuan;
  return doc;
};
const runHard = (budgetYuan, extra = {}) => generateCandidates(withBudget(budgetYuan), { budgetMode: 'hard', ...extra });
const countFurniture = (doc, room, types) => doc.items.filter(item => types.includes(item.type) && insideRoom(room, item)).length;
const countDevices = (doc, type) => doc.devices.filter(device => device.type === type).length;

test('硬预算模式：显式版本、策略枚举与非法选项拒绝', () => {
  assert.equal(GENERATOR_VERSION, '1.1.0');
  assert.deepEqual(BUDGET_MODES, ['soft', 'hard']);
  assert.deepEqual(HARD_BUDGET_PROTECTED_DEVICES, ['light', 'light_strip', 'lock', 'smoke', 'leak', 'camera', 'motion']);
  assert.deepEqual(HARD_BUDGET_RESERVE, { diningChairPerDiningRoom: 2, nightstandPerBedroom: 1, wardrobePerBedroom: 1, fridgePerKitchen: 1 });
  const bad = generateCandidates(fresh(), { budgetMode: 'aggressive' });
  assert.equal(bad.ok, false);
  assert.equal(bad.status, 'invalid-options');
  assert.equal(bad.budgetMode, 'aggressive');
  assert.deepEqual(bad.candidates, []);
  assert.match(bad.reason, /无法识别预算策略/);
});

test('默认仍为 soft：不改变阶段 3 候选数量、金额、评分与排除结果', () => {
  const input = withBudget(50000);
  const before = JSON.stringify(input);
  const implicit = generateCandidates(input);
  const explicit = generateCandidates(input, { budgetMode: 'soft' });
  assert.deepEqual(implicit, explicit);
  assert.equal(implicit.budgetMode, 'soft');
  assert.equal(implicit.ok, true);
  assert.equal(implicit.candidates.length, 4);
  assert.equal(implicit.budgetPolicy, null);
  assert.deepEqual(implicit.excluded, []);
  const byProfile = Object.fromEntries(implicit.candidates.map(candidate => [candidate.profile, candidate.totalYuan]));
  assert.deepEqual(byProfile, { comfort: 86844, safety: 78746, budget: 64017, balanced: 78647 });
  assert.equal(implicit.candidates.find(candidate => candidate.profile === 'budget').totalYuan > 50000, true);
  assert.equal(JSON.stringify(input), before);
});

test('无目标预算的 hard：不启用撤下约束，四个比较候选仍公开', () => {
  const soft = generateCandidates(fresh(), { budgetMode: 'soft' });
  const hard = generateCandidates(fresh(), { budgetMode: 'hard' });
  assert.equal(hard.ok, true);
  assert.equal(hard.status, 'ok');
  assert.equal(hard.candidates.length, 4);
  assert.deepEqual(hard.excluded, []);
  assert.equal(hard.budgetMode, 'hard');
  assert.equal(hard.budgetPolicy.mode, 'hard');
  assert.equal(hard.budgetPolicy.enforced, false);
  assert.equal(hard.budgetPolicy.floorYuan, 50418);
  assert.equal(hard.budgetPolicy.floorGapYuan, 0);
  assert.match(hard.budgetPolicy.statement, /未设置目标预算/);
  assert.deepEqual(
    hard.candidates.map(candidate => [candidate.profile, candidate.totalYuan, candidate.evaluation.score]),
    soft.candidates.map(candidate => [candidate.profile, candidate.totalYuan, candidate.evaluation.score])
  );
});

test('估算预算 ¥50,000 诚实返回无可行候选：最低 ¥50,418，缺口 ¥418', () => {
  const result = runHard(50000);
  assert.equal(result.ok, false);
  assert.equal(result.status, 'budget-infeasible');
  assert.deepEqual(result.candidates, []);
  assert.equal(result.budgetMode, 'hard');
  assert.equal(result.budgetPolicy.enforced, true);
  assert.equal(result.budgetPolicy.floorYuan, 50418);
  assert.equal(result.budgetPolicy.floorGapYuan, 418);
  assert.match(result.reason, /¥50000/);
  assert.match(result.reason, /¥50418/);
  assert.match(result.reason, /¥418/);
  assert.match(result.reason, /提高预算/);
  assert.equal(result.excluded.length, 4);
  assert.deepEqual(result.excluded.map(entry => entry.profile).sort(), ['balanced', 'budget', 'comfort', 'safety']);
  for (const entry of result.excluded) {
    assert.equal(entry.code, 'over-budget');
    assert.equal(entry.budgetYuan, 50000);
    assert.equal(entry.overYuan, entry.totalYuan - 50000);
    assert.ok(entry.totalYuan > 50000);
  }
  assert.equal(result.excluded.find(entry => entry.profile === 'budget').totalYuan, 50418);
  assert.equal(result.excluded.find(entry => entry.profile === 'budget').overYuan, 418);
  assert.match(result.excluded.find(entry => entry.profile === 'budget').reason, /最低可至 ¥50418/);
  assert.match(result.excluded.find(entry => entry.profile === 'budget').reason, /不把该配置包装成可行推荐/);
});

test('精确边界：预算为最低目录价时可行；¥0 和 ¥1 均如实拒绝', () => {
  const exact = runHard(50418);
  assert.equal(exact.ok, true);
  assert.equal(exact.status, 'ok');
  assert.equal(exact.candidates.length, 1);
  assert.equal(exact.candidates[0].profile, 'budget');
  assert.equal(exact.candidates[0].totalYuan, 50418);
  assert.equal(exact.candidates[0].totalYuan, exact.budgetPolicy.floorYuan);
  assert.ok(exact.candidates[0].totalYuan <= 50418);
  assert.equal(exact.budgetPolicy.floorGapYuan, 0);

  for (const budget of [0, 1]) {
    const none = runHard(budget);
    assert.equal(none.ok, false);
    assert.equal(none.status, 'budget-infeasible');
    assert.deepEqual(none.candidates, []);
    assert.equal(none.budgetPolicy.floorYuan, 50418);
    assert.equal(none.budgetPolicy.floorGapYuan, 50418 - budget);
    assert.match(none.reason, /无可行候选/);
  }
});

test('逐步放宽预算：候选总价不超过目标、只有一个预算候选、金额单调且账实相符', () => {
  let previous = 0;
  for (const budget of [50418, 51000, 52000, 60000, 70000, 75000, 78000]) {
    const result = runHard(budget);
    assert.equal(result.ok, true, '预算 ' + budget);
    assert.equal(result.candidates.length, 1, '预算 ' + budget);
    const candidate = result.candidates[0];
    assert.equal(candidate.profile, 'budget');
    assert.ok(candidate.totalYuan <= budget);
    assert.ok(candidate.totalYuan >= result.budgetPolicy.floorYuan);
    assert.ok(candidate.totalYuan > previous, '候选最低可达价格应随预算单调不降');
    previous = candidate.totalYuan;
    assert.equal(candidate.totalYuan, documentTotal(candidate.document));
    assert.equal(candidate.evaluation.feasible, true);
    assert.equal(candidate.deltaYuan, candidate.totalYuan - result.base.totalYuan);
    assert.ok(candidate.changes.length > 0);
    for (const change of candidate.changes) {
      assert.notEqual(change.action, 'add');
      assert.ok(change.deltaYuan < 0, '预算候选只能撤下正价物件');
      assert.ok(change.reason.length > 0);
    }
    assert.equal(candidate.changes.reduce((sum, change) => sum + change.deltaYuan, 0), candidate.deltaYuan);
    assert.equal(validateDocumentV2(structuredClone(candidate.document)).ok, true);
  }
});

test('硬预算不拆掉基本生活配置：每房核心家具、餐椅/床头柜保留下限，关键设备 ID 原样保留', () => {
  const base = fresh();
  for (const budget of [50418, 51000, 52000, 60000, 70000, 75000, 80000, 100000, null]) {
    const result = runHard(budget);
    for (const candidate of result.candidates) {
      const doc = candidate.document;
      for (const room of doc.rooms) {
        for (const requirement of ESSENTIAL_FURNISHINGS[room.type] || []) {
          assert.ok(countFurniture(doc, room, requirement.types) >= 1,
            `预算 ${budget} / ${candidate.profile} 撤掉了 ${room.name} 的核心${requirement.label}`);
        }
        if (room.type === 'dining') assert.ok(countFurniture(doc, room, ['dining_chair']) >= 2);
        if (room.type === 'bedroom') {
          assert.ok(countFurniture(doc, room, ['nightstand']) >= 1);
          assert.ok(countFurniture(doc, room, ['wardrobe']) >= 1);
        }
        if (room.type === 'kitchen') assert.ok(countFurniture(doc, room, ['fridge']) >= 1);
      }
      for (const type of HARD_BUDGET_PROTECTED_DEVICES) {
        // 安全/舒适候选可以补装保护类设备，但任何候选都不能撤掉原案中的保护设备。
        assert.ok(countDevices(doc, type) >= countDevices(base, type), `${candidate.profile} 减少了保护设备 ${type}`);
        const retainedIds = new Set(doc.devices.map(device => device.id));
        for (const original of base.devices.filter(device => device.type === type)) {
          assert.ok(retainedIds.has(original.id), `${candidate.profile} 删除了保护设备 ${type}/${original.id}`);
        }
      }
      // 硬预算不添加物品、不改位置/价格，也不删除房间。
      const countChanges = (action, kind) => candidate.changes.filter(change => change.action === action && change.objectKind === kind).length;
      assert.equal(doc.items.length, base.items.length + countChanges('add', 'furniture') - countChanges('remove', 'furniture'));
      assert.equal(doc.devices.length, base.devices.length + countChanges('add', 'device') - countChanges('remove', 'device'));
      assert.deepEqual(doc.rooms, base.rooms);
    }
  }
});

test('硬预算可撤边界：最后一套客厅座椅与最后一组基础家具不可撤；可选择撤下多项改善型家具', () => {
  const doc = fresh();
  const bedrooms = doc.rooms.filter(room => room.type === 'bedroom');
  const dining = doc.rooms.find(room => room.type === 'dining');
  for (const room of bedrooms) {
    const stands = doc.items.filter(item => item.type === 'nightstand' && insideRoom(room, item));
    assert.equal(stands.length, 2);
    assert.equal(hardBudgetRemovalAllowed(doc, stands[0]), true);
    const simulated = structuredClone(doc);
    simulated.items = simulated.items.filter(item => item.id !== stands[0].id);
    assert.equal(hardBudgetRemovalAllowed(simulated, stands[1]), false, '每卧室最后一件床头柜受保护');
  }
  const chairs = doc.items.filter(item => item.type === 'dining_chair' && insideRoom(dining, item));
  assert.equal(chairs.length, 6);
  assert.equal(hardBudgetRemovalAllowed(doc, chairs[0]), true);
  const twoLeft = structuredClone(doc);
  twoLeft.items = twoLeft.items.filter(item => item.type !== 'dining_chair' || [chairs[4].id, chairs[5].id].includes(item.id));
  assert.equal(hardBudgetRemovalAllowed(twoLeft, chairs[4]), false, '每餐厅最后两把餐椅受保护');
  assert.equal(hardBudgetRemovalAllowed(doc, doc.items.find(item => item.type === 'sofa')), false, '沙发不在改善型撤下池中');
  // 若客厅只剩单人沙发，最后一件座位也受保护。
  const onlyArmchair = structuredClone(doc);
  onlyArmchair.items = onlyArmchair.items.filter(item => item.type !== 'sofa');
  assert.equal(hardBudgetRemovalAllowed(onlyArmchair, onlyArmchair.items.find(item => item.type === 'armchair')), false, '最后一件客厅座位不可撤');
});

test('较高预算：硬约束过滤所有超支候选后按评分重排，差一元仍可筛除低分高配', () => {
  const budget = 80000;
  const result = runHard(budget);
  assert.equal(result.ok, true);
  assert.equal(result.candidates.length, 3);
  assert.deepEqual(result.candidates.map(candidate => candidate.rank), [1, 2, 3]);
  assert.ok(result.candidates.every(candidate => candidate.totalYuan <= budget));
  for (let index = 1; index < result.candidates.length; index += 1) {
    assert.ok(result.candidates[index - 1].evaluation.score >= result.candidates[index].evaluation.score);
  }
  assert.deepEqual(result.candidates.map(candidate => candidate.profile), ['safety', 'budget', 'balanced']);
  assert.equal(result.excluded.length, 1);
  assert.equal(result.excluded[0].profile, 'comfort');
  assert.equal(result.excluded[0].code, 'over-budget');
  assert.equal(result.excluded[0].totalYuan, 86844);
  assert.equal(result.excluded[0].overYuan, 6844);
  assert.equal(result.budgetPolicy.floorGapYuan, 0);

  const relaxed = runHard(100000);
  assert.equal(relaxed.ok, true);
  assert.equal(relaxed.candidates.length, 4);
  assert.deepEqual(relaxed.excluded, []);
  assert.ok(relaxed.candidates.every(candidate => candidate.totalYuan <= 100000));
});

test('相同种子和预算可复现：所有候选的文档、变更、排名和说明逐项一致', () => {
  const first = runHard(60000, { seed: 'defense-seed' });
  const second = runHard(60000, { seed: 'defense-seed' });
  assert.deepEqual(first, second);
});
