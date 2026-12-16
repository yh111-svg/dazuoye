import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  RULE_DEFINITIONS, RULES, HARD_RULE_IDS, SOFT_RULE_IDS, RULES_VERSION, RULE_LIMITS,
} from '../src/core/rules.mjs';
import {
  validateDocument, documentTotal, roomOccupancy, insideRoom, aabbInsideRoom, axisOverlap,
  furnitureOverlapDepth, CLEARANCE_LIMIT, OVERLAP_TOLERANCE,
} from '../src/core/validate.mjs';
import {
  scoreDocument, budgetFitScore, comfortDetails, safetyDetails, spatialDetails,
  PRIORITY_WEIGHTS, PRIORITY_LABELS, DIMENSION_DEFINITIONS, SCORECARD_VERSION,
} from '../src/core/score.mjs';
import {
  generateCandidates, CANDIDATE_PROFILES, GENERATOR_VERSION, DEFAULT_GENERATOR_SEED,
} from '../src/core/generate.mjs';
import { validateDocumentV2, serializeDocument } from '../src/core/schema.mjs';

const DEMO_TEXT = readFileSync(new URL('./fixtures/demo-clean.json', import.meta.url), 'utf8');
const fresh = () => JSON.parse(DEMO_TEXT);
const clone = value => structuredClone(value);
const cloneDemo = () => clone(fresh());
const demoWithBrief = brief => ({ ...fresh(), brief: { ...fresh().brief, ...brief } });
const ruleIds = result => new Set(result.issues.map(issue => issue.ruleId));
const issueIds = (result, ruleId) => result.issues.filter(issue => issue.ruleId === ruleId).map(issue => issue.id);

function miniDoc({ rooms, items = [], devices = [], budgetYuan = null, priority = 'balanced' }) {
  return { schemaVersion: 2, name: '规则单测', brief: { budgetYuan, priority }, rooms, items, devices };
}
function room(id, type, x, y, w, h) {
  return { id, kind: 'room', type, name: id, x, y, w, h };
}
function item(id, type, x, y, w, d, extra = {}) {
  return { id, kind: 'furniture', type, name: type, x, y, w, d, rot: 0, price: 100, ...extra };
}
function dev(id, type, x, y, price = 100) {
  return { id, kind: 'device', type, name: type, x, y, price };
}

test('规则目录：版本、数量、唯一性、软硬分类与启发式声明完整', () => {
  assert.equal(RULES_VERSION, '1.0.0');
  assert.equal(RULE_DEFINITIONS.length, 17);
  assert.equal(HARD_RULE_IDS.length, 4);
  assert.equal(SOFT_RULE_IDS.length, 13);
  assert.equal(new Set(RULE_DEFINITIONS.map(rule => rule.id)).size, 17);
  assert.deepEqual(HARD_RULE_IDS, ['H-GEO-01', 'H-GEO-02', 'H-GEO-03', 'H-GEO-04']);
  for (const rule of RULE_DEFINITIONS) {
    assert.equal(RULES[rule.id], rule);
    assert.ok(rule.title && rule.description && rule.basis && rule.limitations);
    assert.ok(rule.limitations.includes('不') || rule.limitations.includes('只'));
    if (rule.severity === 'warning') assert.match(rule.basis + rule.limitations, /启发式|不|非|只/);
  }
  assert.match(RULE_LIMITS.note, /不替代.*专业评估/);
  assert.match(RULE_LIMITS.noActualRuntimeClaim, /不声称已接入真实硬件/);
});

test('校验器：真实示例零硬错误四项软建议，返回排序稳定、可读且不修改输入', () => {
  const doc = fresh();
  const before = JSON.stringify(doc);
  const result = validateDocument(doc);
  assert.equal(JSON.stringify(doc), before);
  assert.equal(result.rulesetVersion, RULES_VERSION);
  assert.equal(result.feasible, true);
  assert.deepEqual(result.counts, { error: 0, warning: 4, total: 4 });
  assert.deepEqual([...ruleIds(result)].sort(), ['S-CONF-01', 'S-LIGHT-01', 'S-SAFE-02']);
  assert.equal(result.issues.filter(issue => issue.ruleId === 'S-CONF-01').length, 2);
  assert.deepEqual(validateDocument(clone(doc)), result);
  const known = new Set([...doc.rooms, ...doc.items, ...doc.devices].map(object => object.id));
  for (const issue of result.issues) {
    assert.ok(RULES[issue.ruleId]);
    assert.equal(issue.severity, RULES[issue.ruleId].severity);
    assert.ok(issue.id.startsWith(issue.ruleId + ':'));
    assert.ok(issue.message && issue.suggestion);
    assert.ok(Array.isArray(issue.objectIds));
    assert.ok(issue.objectIds.every(id => known.has(id)));
  }
  assert.equal(new Set(result.issues.map(issue => issue.id)).size, result.issues.length);
});

test('H-GEO-01：房间实质重叠报硬错误，小于等于 0.02 m 只是贴边容差', () => {
  for (const depth of [0.02, 0.021]) {
    const doc = miniDoc({ rooms: [room('a', 'living', 0, 0, 4, 3), room('b', 'bedroom', 3, 0, 3, 3)] });
    doc.rooms[1].x = 4 - depth;
    const result = validateDocument(doc);
    assert.equal(ruleIds(result).has('H-GEO-01'), depth > OVERLAP_TOLERANCE);
    if (depth > OVERLAP_TOLERANCE) {
      const issue = result.issues.find(entry => entry.ruleId === 'H-GEO-01');
      assert.deepEqual(issue.objectIds, ['a', 'b']);
      assert.equal(issue.severity, 'error');
      assert.equal(issue.observed.overlapX, 0.021);
      assert.equal(result.feasible, false);
    }
  }
});

test('H-GEO-02：越界与旋转后外包盒超界报错，边界容差内仍可行', () => {
  const base = () => miniDoc({ rooms: [room('r', 'living', 0, 0, 4, 4)] });
  const outside = base();
  outside.items.push(item('far', 'sofa', 8, 8, 2, 1));
  let result = validateDocument(outside);
  assert.ok(issueIds(result, 'H-GEO-02').includes('H-GEO-02:far'));
  assert.equal(result.feasible, false);

  const rotated = base();
  rotated.items.push(item('rot', 'bed_double', 1, 0.8, 2, 0.5, { rot: 45 }));
  result = validateDocument(rotated);
  assert.ok(issueIds(result, 'H-GEO-02').includes('H-GEO-02:rot'));

  const within = base();
  within.items.push(item('edge', 'dining_table', 3.5 + 0.015, 2, 1, 1));
  assert.equal(validateDocument(within).feasible, true);
  assert.equal(aabbInsideRoom({ x: 3.515, y: 2, w: 1, d: 1, rot: 0 }, within.rooms[0]), true);
  assert.equal(aabbInsideRoom({ x: 3.525, y: 2, w: 1, d: 1, rot: 0 }, within.rooms[0]), false);
});

test('H-GEO-03/H-GEO-04：设备点位越界、实体家具重叠；flat 家具与容差贴边不报硬冲突', () => {
  const mini = () => miniDoc({
    rooms: [room('r', 'living', 0, 0, 6, 4)],
    devices: [dev('inside', 'light', 6, 4), dev('outside', 'light', 6.001, 4)],
  });
  const doc = mini();
  let result = validateDocument(doc);
  assert.ok(issueIds(result, 'H-GEO-03').includes('H-GEO-03:outside'));
  assert.ok(!ruleIds(result).has('H-GEO-02'));

  const two = miniDoc({
    rooms: [room('r', 'living', 0, 0, 6, 4)],
    items: [item('b', 'bed_double', 2, 2, 2, 1), item('a', 'sofa', 3.979, 2, 2, 1), item('rug', 'rug', 2.5, 2, 2, 2, { flat: true })],
  });
  result = validateDocument(two);
  let overlap = result.issues.find(issue => issue.ruleId === 'H-GEO-04');
  assert.ok(overlap);
  assert.deepEqual(overlap.objectIds, ['a', 'b']);
  assert.equal(overlap.observed.overlapX, 0.021);
  assert.equal(result.issues.some(issue => issue.ruleId === 'H-GEO-04' && issue.objectIds.includes('rug')), false);
  const touching = axisOverlap({ x: 0, y: 0, w: 2, d: 1 }, { x: 1.98, y: 0, w: 2, d: 1 });
  assert.ok(Math.abs(touching.x - 0.02) < 1e-12);
  assert.equal(touching.y, 1);
  const roomTouching = axisOverlap(room('r', 'living', 0, 0, 4, 3), room('s', 'bedroom', 3.98, 0, 3, 3));
  assert.ok(Math.abs(roomTouching.x - 0.02) < 1e-12);
  assert.equal(roomTouching.y, 3);
  assert.equal(furnitureOverlapDepth(two.items[0], two.items[2]).x > 0, true);
  assert.equal(two.items[2].flat, true);
  two.items[1].x = 3.98;
  assert.equal(ruleIds(validateDocument(two)).has('H-GEO-04'), false);
  assert.equal(insideRoom(two.rooms[0], { x: 0, y: 0 }), true);
});

test('S-FURN-01 / S-LIGHT-01 / S-CONF / S-HUB：按房型和全屋覆盖逐项提醒', () => {
  const doc = miniDoc({ rooms: [room('living1', 'living', 0, 0, 5, 4), room('bath1', 'bath', 5, 0, 2, 3)] });
  let result = validateDocument(doc);
  let ids = issueIds(result, 'S-FURN-01');
  assert.ok(ids.includes('S-FURN-01:living1:seating'));
  assert.ok(ids.includes('S-FURN-01:bath1:toilet'));
  assert.ok(ids.includes('S-FURN-01:bath1:basin'));
  assert.ok(issueIds(result, 'S-LIGHT-01').includes('S-LIGHT-01:living1'));
  assert.ok(issueIds(result, 'S-LIGHT-01').includes('S-LIGHT-01:bath1'));
  assert.deepEqual(issueIds(result, 'S-CONF-01'), ['S-CONF-01:living1']);
  assert.deepEqual(issueIds(result, 'S-CONF-02'), ['S-CONF-02:living1']);
  assert.deepEqual(issueIds(result, 'S-HUB-01'), ['S-HUB-01:global']);
  doc.items.push(item('sofa1', 'sofa', 1, 1, 2, 1));
  doc.devices.push(dev('light1', 'light', 1, 1), dev('ac1', 'ac', 2, 2), dev('curtain1', 'curtain', 3, 1), dev('hub1', 'hub', 4, 1));
  result = validateDocument(doc);
  for (const rule of ['S-FURN-01', 'S-LIGHT-01', 'S-CONF-01', 'S-CONF-02', 'S-HUB-01']) {
    if (rule === 'S-FURN-01') assert.ok(!issueIds(result, rule).some(id => id.includes('living1')));
    else if (rule === 'S-LIGHT-01') assert.ok(!issueIds(result, rule).includes('S-LIGHT-01:living1'));
    else assert.equal(issueIds(result, rule).some(id => id.includes('living1')), false);
  }
});

test('S-CLEAR-01：只按非 flat 的保守占地代理计算，超过 0.58 才提示', () => {
  const doc = miniDoc({
    rooms: [room('r', 'bedroom', 0, 0, 3, 3)],
    items: [
      item('bed', 'bed_double', 0.95, 1, 1.8, 1.8),
      item('sofa', 'sofa', 2.4, 1, 1.1, 1.8),
      item('desk', 'desk', 0.7, 2.4, 1.2, 1.0),
    ],
  });
  let occupancy = roomOccupancy(doc, doc.rooms[0]);
  assert.ok(Math.abs(occupancy.occupied - 6.42) < 1e-9);
  assert.equal(occupancy.area, 9);
  assert.ok(occupancy.ratio > CLEARANCE_LIMIT);
  let result = validateDocument(doc);
  let issue = result.issues.find(entry => entry.ruleId === 'S-CLEAR-01');
  assert.ok(issue);
  assert.deepEqual(issue.objectIds, ['r']);
  assert.equal(issue.observed.threshold, 0.58);
  assert.ok(issue.observed.occupancy > 0.58);

  doc.items.push(item('bigrug', 'rug', 1.5, 1.5, 2.8, 2.8, { flat: true }));
  const ignored = roomOccupancy(doc, doc.rooms[0]);
  assert.equal(ignored.occupied, occupancy.occupied);
  assert.equal(ignored.ratio, occupancy.ratio);
  doc.items.pop();
  doc.items[1].w = 0.3;
  result = validateDocument(doc);
  issue = result.issues.find(entry => entry.ruleId === 'S-CLEAR-01');
  assert.equal(issue, undefined);
  assert.ok(Math.abs(roomOccupancy(doc, doc.rooms[0]).ratio - 4.98 / 9) < 1e-12);
});

test('S-WET-01 与五项安全、照明、空调、窗帘规则可按真实 objectIds 解释', () => {
  const doc = cloneDemo();
  const kitchen = doc.rooms.find(candidate => candidate.type === 'kitchen');
  const bath = doc.rooms.find(candidate => candidate.type === 'bath');
  const living = doc.rooms.find(candidate => candidate.type === 'living');
  const dining = doc.rooms.find(candidate => candidate.type === 'dining');
  const master = doc.rooms.find(candidate => candidate.id !== living.id && candidate.type === 'bedroom');
  const rug = item('rug-wet', 'rug', kitchen.x + kitchen.w / 2, kitchen.y + kitchen.h / 2, 0.8, 0.6, { flat: true });
  doc.items.push(rug);
  doc.devices = doc.devices.filter(device => !['smoke', 'camera', 'motion', 'hub', 'light', 'ac', 'curtain'].includes(device.type)
    || device.type === 'light' && device.type && false);
  // 给每个主要房间留一盏灯，单独验证照明缺口的边界。
  for (const roomItem of doc.rooms.filter(entry => ['living', 'bedroom', 'kitchen', 'bath', 'study'].includes(entry.type))) {
    doc.devices.push(dev('light-extra-' + roomItem.id, 'light', roomItem.x + roomItem.w / 2, roomItem.y + roomItem.h / 2));
  }
  let result = validateDocument(doc);
  const wet = result.issues.find(entry => entry.ruleId === 'S-WET-01');
  assert.ok(wet);
  assert.deepEqual(wet.objectIds, ['rug-wet', kitchen.id]);
  assert.ok(issueIds(result, 'S-LIGHT-01').includes('S-LIGHT-01:' + dining.id));
  for (const ruleId of ['S-SAFE-01', 'S-SAFE-02', 'S-SAFE-04', 'S-SAFE-05', 'S-HUB-01']) assert.ok(ruleIds(result).has(ruleId), ruleId);
  assert.equal(result.issues.filter(entry => entry.ruleId === 'S-SAFE-01').every(entry => entry.objectIds.length === 1 && entry.objectIds[0] === kitchen.id), true);
  // 浴室仍有 leak 时不报 S-SAFE-03。
  assert.equal(result.issues.some(entry => entry.ruleId === 'S-SAFE-03' && entry.objectIds.includes(bath.id)), false);
  doc.devices = doc.devices.filter(entry => entry.type !== 'leak');
  result = validateDocument(doc);
  assert.ok(issueIds(result, 'S-SAFE-02').includes('S-SAFE-02:' + kitchen.id));
  assert.ok(issueIds(result, 'S-SAFE-03').includes('S-SAFE-03:' + bath.id));
  const before = documentTotal(doc);
  doc.devices.push(dev('smoke1', 'smoke', kitchen.x + 1, kitchen.y + 1), dev('camera1', 'camera', living.x + 1, living.y + 1),
    dev('motion1', 'motion', master.x + 1, master.y + 1), dev('hub1', 'hub', living.x + 1, living.y + 1),
    dev('leak-k', 'leak', kitchen.x + 2, kitchen.y + 1), dev('leak-b', 'leak', bath.x + 1, bath.y + 1));
  result = validateDocument(doc);
  for (const rule of ['S-SAFE-01', 'S-SAFE-02', 'S-SAFE-03', 'S-SAFE-04', 'S-SAFE-05', 'S-HUB-01']) {
    assert.equal(ruleIds(result).has(rule), false, rule);
  }
  assert.equal(documentTotal(doc), before + 600);
});

test('预算仅作软偏好：超出一元提示且仍可行，等于预算不提示；规则不改输入或价格', () => {
  const doc = fresh();
  const total = documentTotal(doc);
  assert.equal(total, 78647);
  doc.brief.budgetYuan = total - 1;
  let result = validateDocument(doc);
  let issue = result.issues.find(entry => entry.ruleId === 'S-BUDGET-01');
  assert.ok(issue);
  assert.equal(issue.severity, 'warning');
  assert.deepEqual(issue.objectIds, []);
  assert.deepEqual(issue.observed, { totalYuan: total, budgetYuan: total - 1, overYuan: 1 });
  assert.equal(result.feasible, true);
  doc.brief.budgetYuan = total;
  assert.equal(ruleIds(validateDocument(doc)).has('S-BUDGET-01'), false);
  doc.brief.budgetYuan = null;
  assert.equal(ruleIds(validateDocument(doc)).has('S-BUDGET-01'), false);
});

test('评分：预算适配公式分段连续单调、无穷边界有限且低预算仍保持更便宜更高分', () => {
  assert.equal(budgetFitScore(100, null), null);
  assert.equal(budgetFitScore(0, 0), 100);
  assert.equal(budgetFitScore(1, 0), 0);
  assert.equal(budgetFitScore(0, 1000), 100);
  assert.equal(budgetFitScore(250, 1000), 87.5);
  assert.equal(budgetFitScore(500, 1000), 75);
  assert.equal(budgetFitScore(999, 1000), 50.05);
  assert.equal(budgetFitScore(1000, 1000), 50);
  assert.equal(budgetFitScore(1001, 1000), 49.95);
  assert.equal(budgetFitScore(1500, 1000), 33.33);
  assert.equal(budgetFitScore(2000, 1000), 25);
  let previous = Infinity;
  for (const total of [0, 1, 250, 500, 999, 1000, 1001, 1500, 2000, 5000, 1250000, Number.MAX_SAFE_INTEGER]) {
    const value = budgetFitScore(total, 1000);
    assert.ok(Number.isFinite(value) && value >= 0 && value <= 100);
    assert.ok(value <= previous);
    previous = value;
  }
  assert.ok(budgetFitScore(5000, 5000) > budgetFitScore(99999, 5000));
  assert.ok(Number.isFinite(budgetFitScore(100, 1)));
});

test('评分：公开权重每行和为 100，未设预算剔除并按剩余权重归一，明细可复算', () => {
  assert.equal(SCORECARD_VERSION, '1.0.0');
  assert.deepEqual(Object.keys(PRIORITY_WEIGHTS), ['balanced', 'budget', 'comfort', 'safety']);
  assert.deepEqual(Object.keys(DIMENSION_DEFINITIONS), ['budgetFit', 'comfort', 'safety', 'spatial']);
  for (const [priority, weights] of Object.entries(PRIORITY_WEIGHTS)) {
    assert.equal(Object.values(weights).reduce((sum, value) => sum + value, 0), 100);
    assert.ok(Object.keys(PRIORITY_LABELS).includes(priority));
    const evaluation = scoreDocument(demoWithBrief({ priority, budgetYuan: null }));
    const active = Object.values(evaluation.dimensions).filter(dimension => dimension.evaluated);
    assert.ok(Math.abs(active.reduce((sum, dimension) => sum + dimension.normalizedWeight, 0) - 1) < 1e-12);
    assert.equal(evaluation.dimensions.budgetFit.evaluated, false);
    assert.equal(evaluation.dimensions.budgetFit.normalizedWeight, 0);
    assert.deepEqual(evaluation.excludedDimensions, ['budgetFit']);
    const recomputed = Math.round(active.reduce((sum, dimension) => sum + dimension.score * dimension.normalizedWeight, 0) * 100) / 100;
    assert.equal(evaluation.score, recomputed);
    assert.ok(evaluation.score >= 0 && evaluation.score <= 100);
  }
  const budgeted = demoWithBrief({ priority: 'balanced', budgetYuan: 80000 });
  const a = scoreDocument(budgeted);
  assert.equal(a.activeWeightSum, 100);
  assert.ok(a.dimensions.budgetFit.evaluated && a.dimensions.budgetFit.normalizedWeight === 0.25);
  assert.match(a.dimensions.budgetFit.detail.formula, /预算内/);
  assert.equal(a.score, 72.07);
  const over = demoWithBrief({ priority: 'balanced', budgetYuan: 50000 });
  const b = scoreDocument(over);
  assert.equal(b.feasible, true);
  assert.match(b.dimensions.budgetFit.detail.formula, /超预算/);
  assert.equal(b.totalYuan, 78647);
  assert.equal(b.dimensions.budgetFit.detail.overYuan, undefined);
  assert.equal(b.dimensions.budgetFit.detail.deltaYuan, -28647);
});

test('评分：示例四维分可解释，舒适/安全覆盖缺项、空间与硬错误边界正确', () => {
  const doc = fresh();
  const raw = JSON.stringify(doc);
  const score = scoreDocument(doc);
  assert.equal(JSON.stringify(doc), raw);
  assert.equal(score.score, 79.14);
  assert.equal(score.feasible, true);
  assert.equal(score.totalYuan, 78647);
  assert.equal(score.priorityLabel, '均衡');
  assert.equal(score.dimensions.budgetFit.score, null);
  assert.equal(score.dimensions.comfort.score, 83.09);
  assert.equal(score.dimensions.safety.score, 80);
  assert.equal(score.dimensions.spatial.score, 72.15);
  assert.equal(score.dimensions.comfort.detail.components.reduce((sum, component) => sum + component.weight, 0), 100);
  assert.equal(score.dimensions.safety.detail.checks.length, 5);
  assert.equal(score.dimensions.safety.detail.passed, 4);
  assert.equal(score.dimensions.spatial.detail.rooms.length, 5);
  assert.ok(score.dimensions.spatial.detail.rooms.every(entry => entry.score >= 0 && entry.score <= 100));

  const comfort = comfortDetails(doc);
  assert.equal(comfort.find(component => component.key === 'furnishing').items.length, 8);
  assert.equal(comfort.find(component => component.key === 'climate').passed, 1);
  assert.equal(comfort.find(component => component.key === 'climate').total, 3);
  assert.equal(safetyDetails(doc).find(check => check.key === 'kitchenLeak').passed, false);
  assert.equal(spatialDetails(doc).rooms.every(entry => entry.freeRatio === Math.round((1 - entry.occupancy) * 10000) / 10000), true);

  const broken = cloneDemo();
  broken.rooms[1].y = broken.rooms[0].y + broken.rooms[0].h - 0.1;
  const bad = scoreDocument(broken);
  assert.equal(bad.feasible, false);
  assert.ok(bad.hardErrorCount >= 1);
  assert.equal(typeof bad.score, 'number');
  assert.throws(() => scoreDocument(doc, { priority: 'unknown' }), /未知评分偏好/);

  const emptyPriority = miniDoc({ rooms: [], budgetYuan: 1000, priority: 'balanced' });
  const emptyScore = scoreDocument(emptyPriority);
  assert.equal(emptyScore.activeWeightSum, 50);
  assert.equal(emptyScore.dimensions.budgetFit.evaluated, true);
  assert.equal(emptyScore.dimensions.budgetFit.normalizedWeight, 0.5);
  assert.equal(emptyScore.dimensions.safety.evaluated, true);
  assert.equal(emptyScore.dimensions.safety.score, 0);
  assert.equal(emptyScore.score, 50);
});

test('生成器：确定性四候选只读、排名降序、schema 与硬约束保持、变更金额账实相符', () => {
  const doc = demoWithBrief({ priority: 'balanced', budgetYuan: 80000 });
  const before = JSON.stringify(doc);
  const first = generateCandidates(doc);
  assert.equal(JSON.stringify(doc), before);
  assert.equal(first.ok, true);
  assert.equal(first.status, 'ok');
  assert.equal(first.generatorVersion, GENERATOR_VERSION);
  assert.equal(first.seed, DEFAULT_GENERATOR_SEED);
  assert.equal(first.candidates.length, 4);
  assert.equal(first.excluded.length, 0);
  assert.deepEqual(first.candidates.map(candidate => candidate.profile).sort(), CANDIDATE_PROFILES.map(profile => profile.key).sort());
  const second = generateCandidates(doc, { seed: DEFAULT_GENERATOR_SEED });
  assert.deepEqual(second, first);
  assert.deepEqual(first.candidates.map(candidate => candidate.rank), [1, 2, 3, 4]);
  assert.deepEqual([...first.candidates].sort((a, b) => b.evaluation.score - a.evaluation.score).map(candidate => candidate.rank), [1, 2, 3, 4]);

  const known = new Set([...doc.rooms, ...doc.items, ...doc.devices].map(object => object.id));
  for (const candidate of first.candidates) {
    assert.equal(validateDocumentV2(clone(candidate.document)).ok, true);
    assert.equal(candidate.feasible, true);
    assert.equal(candidate.validation.feasible, true);
    assert.equal(candidate.evaluation.feasible, true);
    assert.equal(candidate.validation.counts.error, 0);
    assert.equal(candidate.scoreDeltaFromBase, Math.round((candidate.evaluation.score - first.base.evaluation.score) * 100) / 100);
    const delta = candidate.changes.reduce((sum, change) => sum + change.deltaYuan, 0);
    assert.equal(candidate.totalYuan, first.base.totalYuan + delta);
    assert.equal(candidate.deltaYuan, delta);
    assert.equal(candidate.withinBudget, candidate.totalYuan <= 80000);
    assert.ok(candidate.summary.length > 0);
    for (const change of candidate.changes) {
      assert.ok(['add', 'remove'].includes(change.action));
      assert.ok(['furniture', 'device'].includes(change.objectKind));
      assert.equal(change.deltaYuan, change.action === 'add' ? change.priceYuan : -change.priceYuan);
      assert.ok(change.reason.length > 0);
      const inCandidate = [...candidate.document.items, ...candidate.document.devices].some(object => object.id === change.objectId);
      assert.equal(inCandidate, change.action === 'add');
      assert.equal(known.has(change.objectId), change.action === 'remove');
    }
    const ids = [...candidate.document.rooms, ...candidate.document.items, ...candidate.document.devices].map(object => object.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(serializeDocument(candidate.document).length > 0, true);
  }
  const original = first.candidates.find(candidate => candidate.profile === 'balanced');
  assert.equal(original.changes.length, 0);
  assert.equal(original.deltaYuan, 0);
  assert.deepEqual(original.document, doc);
});

test('生成器：四类候选语义可审计，舒适/安全补缺后相应维度提升，预算候选不乱删基础设备', () => {
  const doc = demoWithBrief({ priority: 'balanced', budgetYuan: 80000 });
  const generated = generateCandidates(doc, { seed: 'audit-seed-01' });
  const byProfile = Object.fromEntries(generated.candidates.map(candidate => [candidate.profile, candidate]));
  const comfort = byProfile.comfort;
  assert.ok(comfort.changes.every(change => change.action === 'add'));
  assert.equal(comfort.changes.filter(change => change.type === 'light').length, 1);
  assert.equal(comfort.changes.filter(change => change.type === 'ac').length, 2);
  assert.equal(comfort.changes.filter(change => change.type === 'curtain').length, 0);
  assert.equal(comfort.evaluation.dimensions.comfort.score, 100);
  assert.ok(comfort.evaluation.dimensions.comfort.score > generated.base.evaluation.dimensions.comfort.score);
  for (const change of comfort.changes) {
    const device = comfort.document.devices.find(object => object.id === change.objectId);
    assert.ok(device);
    assert.equal(insideRoom(doc.rooms.find(room => room.id === change.roomId), device), true);
    assert.equal(comfort.document.devices.filter(object => Math.hypot(object.x - device.x, object.y - device.y) < 0.26).length, 1);
  }
  const safety = byProfile.safety;
  assert.ok(safety.changes.every(change => change.action === 'add'));
  assert.deepEqual(safety.changes.map(change => change.type), ['leak']);
  assert.equal(safety.evaluation.dimensions.safety.score, 100);
  assert.ok(safety.evaluation.dimensions.safety.score > generated.base.evaluation.dimensions.safety.score);
  const budget = byProfile.budget;
  assert.ok(budget.changes.every(change => change.action === 'remove'));
  assert.ok(budget.totalYuan <= 80000);
  assert.deepEqual(budget.changes.map(change => change.type).sort(), ['coffee_table', 'plant', 'rug']);
  assert.equal(budget.evaluation.dimensions.safety.score, generated.base.evaluation.dimensions.safety.score);
  assert.equal(safety.withinBudget, true);
});

test('生成器：更紧预算先撤可选家具/舒适设备但保留照明与防护点位；预算候选不重复已有改动', () => {
  const doc = demoWithBrief({ priority: 'budget', budgetYuan: 50000 });
  const g = generateCandidates(doc, { seed: 'tight-budget' });
  const b = g.candidates.find(candidate => candidate.profile === 'budget');
  assert.ok(b.totalYuan < doc.items.concat(doc.devices).reduce((sum, object) => sum + object.price, 0));
  assert.equal(b.withinBudget, b.totalYuan <= 50000);
  assert.equal(b.withinBudget, false, '仅撤可删对象仍不足时，应如实显示超预算而非强行达标');
  assert.ok(b.changes.length > 3);
  const removedIds = new Set(b.changes.map(change => change.objectId));
  assert.ok(b.changes.some(change => change.objectKind === 'device'));
  assert.equal(b.changes.every(change => change.action === 'remove'), true);
  assert.equal(b.changes.every(change => !['light', 'smoke', 'leak', 'camera', 'motion', 'lock'].includes(change.type)), true);
  assert.equal(b.document.devices.filter(object => object.type === 'light').length, doc.devices.filter(object => object.type === 'light').length);
  assert.equal(b.changes.filter(change => change.type === 'ac').every(change => change.priceYuan === 3999), true);
  assert.ok(removedIds.size === b.changes.length);
  const seedB = g.candidates.find(candidate => candidate.profile === 'safety');
  if (seedB) assert.equal(seedB.changes.length, 1);
});

test('生成器：相同种子可复现、不同种子只改变新对象 ID/坐标，原文档 ID 稳定', () => {
  const doc = demoWithBrief({ priority: 'balanced', budgetYuan: 80000 });
  const a = generateCandidates(doc, { seed: 'seed-alpha' });
  const b = generateCandidates(doc, { seed: 'seed-alpha' });
  const c = generateCandidates(doc, { seed: 'seed-beta' });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  const ca = a.candidates.find(candidate => candidate.profile === 'comfort');
  const cb = c.candidates.find(candidate => candidate.profile === 'comfort');
  assert.deepEqual(ca.document.rooms, cb.document.rooms);
  assert.deepEqual(ca.document.items, cb.document.items);
  assert.deepEqual(ca.document.devices.filter(device => !device.id.startsWith('gen-')), cb.document.devices.filter(device => !device.id.startsWith('gen-')));
  assert.ok(ca.document.devices.some(device => device.id.startsWith('gen-')));
  assert.equal(cb.document.devices.some(device => ca.document.devices.some(original => original.id === device.id && device.id.startsWith('gen-'))), false);
  assert.notDeepEqual(ca.changes.map(change => change.objectId), cb.changes.map(change => change.objectId));
  assert.equal(a.base.evaluation.score, c.base.evaluation.score);
  assert.deepEqual(generateCandidates(doc, { seed: 'seed-alpha' }).candidates.map(candidate => candidate.id), a.candidates.map(candidate => candidate.id));
  assert.equal(ca.changes.every(change => change.objectId.startsWith('gen-')), true);
});

test('生成器：优先级与目标预算显著影响推荐；预算、舒适、安全在典型设置各自首位', () => {
  const top = (priority, budgetYuan) => generateCandidates(demoWithBrief({ priority, budgetYuan })).candidates[0];
  for (const budgetYuan of [null, 100000, 80000, 50000]) {
    assert.equal(top('comfort', budgetYuan).profile, 'comfort', '舒适 ' + budgetYuan);
  }
  for (const budgetYuan of [null, 100000, 80000, 50000, 30000]) {
    assert.equal(top('safety', budgetYuan).profile, 'safety', '安全 ' + budgetYuan);
  }
  for (const budgetYuan of [100000, 80000, 70000, 60000, 50000, 30000]) {
    assert.equal(top('budget', budgetYuan).profile, 'budget', '预算 ' + budgetYuan);
    assert.ok(top('budget', budgetYuan).totalYuan < top('balanced', budgetYuan).totalYuan);
  }
  // 未设目标预算时，预算维度退出归一化；页面与报告必须说明这一点。
  const noTarget = top('budget', null);
  assert.equal(noTarget.evaluation.dimensions.budgetFit.evaluated, false);
  assert.deepEqual(noTarget.evaluation.excludedDimensions, ['budgetFit']);
  // 同样的示例更改 priority 改变的是排序结果而不是硬可行性。
  const comfort = top('comfort', 50000);
  const safety = top('safety', 50000);
  assert.notEqual(comfort.profile, safety.profile);
  assert.notEqual(comfort.evaluation.dimensions.comfort.normalizedWeight, safety.evaluation.dimensions.comfort.normalizedWeight);
  assert.equal(comfort.evaluation.feasible, true);
  assert.equal(safety.evaluation.feasible, true);
});

test('生成器：无房间、缺 schema 字段、原始硬冲突均明确拒绝且不编造候选', () => {
  const noRooms = generateCandidates({ ...fresh(), rooms: [], items: [], devices: [] });
  assert.equal(noRooms.ok, false);
  assert.equal(noRooms.status, 'no-rooms');
  assert.deepEqual(noRooms.candidates, []);
  const invalid = generateCandidates({ schemaVersion: 2, name: 'bad' });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.status, 'invalid-input');
  assert.ok(invalid.errors.length > 0);
  const overlap = cloneDemo();
  overlap.rooms[1].y = overlap.rooms[0].y + overlap.rooms[0].h - 0.2;
  const conflict = generateCandidates(overlap);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.status, 'infeasible-input');
  assert.equal(conflict.candidates.length, 0);
  assert.ok(conflict.issues.length > 0);
  assert.equal(conflict.issues.every(issue => issue.severity === 'error'), true);
  assert.match(conflict.reason, /不伪造可行布局/);
});
