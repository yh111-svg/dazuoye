import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SCENARIO_DEFINITIONS, SCENARIO_DISCLAIMER, SCENARIO_ENGINE_VERSION,
  SCENARIO_STATUS_LABELS, assignDeviceRooms, evaluateScenarios,
} from '../../src/scenarios/readiness.mjs';

const fixture = JSON.parse(fs.readFileSync(new URL('../fixtures/demo-clean.json', import.meta.url), 'utf8'));

function boundaryDoc() {
  return {
    rooms: [
      { id: 'living', type: 'living', name: '客厅边界测试', x: 0, y: 0, w: 5, h: 4 },
      { id: 'bedroom', type: 'bedroom', name: '卧室边界测试', x: 5, y: 0, w: 3, h: 4 },
    ],
    devices: [
      { id: 'living-light', type: 'light', x: 2, y: 2 },
      { id: 'living-curtain', type: 'curtain', x: 3, y: 2 },
      { id: 'bedroom-light', type: 'light', x: 6, y: 2 },
      { id: 'bedroom-curtain', type: 'curtain', x: 7, y: 2 },
      { id: 'shared-ac', type: 'ac', x: 5, y: 1 },
      { id: 'outside-speaker', type: 'speaker', x: -1, y: 2 },
      { id: 'living-lock', type: 'lock', x: 2, y: 3 },
      { id: 'living-hub', type: 'hub', x: 3, y: 3 },
    ],
  };
}

test('场景引擎元数据：版本、十条定义、唯一 ID、状态与静态边界声明', () => {
  assert.equal(SCENARIO_ENGINE_VERSION, '1.0.0');
  assert.equal(SCENARIO_DEFINITIONS.length, 10);
  assert.equal(new Set(SCENARIO_DEFINITIONS.map(item => item.id)).size, 10);
  assert.deepEqual(SCENARIO_DEFINITIONS.map(item => item.id), [
    'cinema', 'sleep', 'wakeup', 'dining-light', 'study-focus',
    'kitchen-guard', 'bath-leak', 'homecoming', 'away', 'night-guard',
  ]);
  assert.equal(SCENARIO_DEFINITIONS.filter(item => item.scope === 'whole-home').length, 3);
  assert.ok(SCENARIO_DEFINITIONS.every(item => item.summary && item.triggers.length && item.assumptions.length));
  assert.match(SCENARIO_DISCLAIMER, /静态匹配/);
  assert.match(SCENARIO_DISCLAIMER, /不连接真实设备/);
  assert.match(SCENARIO_DISCLAIMER, /设计假设/);
  assert.deepEqual(SCENARIO_STATUS_LABELS, {
    ready: '就绪', partial: '部分就绪', 'not-ready': '未就绪', 'not-applicable': '不适用',
  });
});

test('示例文档：逐房与全屋共 12 项，就绪 10 / 部分 1 / 未就绪 1，缺项以实际设备为准', () => {
  const before = JSON.stringify(fixture);
  const result = evaluateScenarios(fixture);
  assert.equal(JSON.stringify(fixture), before, '输入不被修改');
  assert.equal(result.ok, true);
  assert.equal(result.status, 'ok');
  assert.equal(result.total, 12);
  assert.deepEqual(result.counts, { ready: 10, partial: 1, 'not-ready': 1 });
  assert.equal(result.byRoom.length, 7);
  assert.equal(result.wholeHome.length, 3);
  assert.ok(result.byRoom.every(room => room.results.every(item => item.scope === 'room' && item.scope !== 'whole-home')));
  assert.ok(result.wholeHome.every(item => item.scope === 'whole-home'));
  assert.deepEqual(result.wholeHome.map(item => item.name), ['回家迎宾', '离家布防', '全屋安防']);
  assert.ok(result.wholeHome.every(item => item.status === 'ready'));

  const living = result.byRoom.find(room => room.roomType === 'living');
  const cinema = living.results.find(item => item.scenarioId === 'cinema');
  assert.equal(cinema.status, 'ready');
  assert.equal(cinema.requiredSatisfied, 2);
  assert.equal(cinema.requiredTotal, 2);
  assert.equal(cinema.optionalSatisfied, 2);
  assert.equal(cinema.requirements.find(item => item.type === 'light').presentCount >= 1, true);

  const dining = result.byRoom.find(room => room.roomType === 'dining');
  const diningLight = dining.results.find(item => item.scenarioId === 'dining-light');
  assert.equal(diningLight.status, 'not-ready');
  assert.deepEqual(diningLight.missingRequired.map(item => item.type), ['light']);
  assert.equal(diningLight.availableActions.length, 0);
  assert.equal(diningLight.unavailableActions.some(item => item.requirementType === 'light' && item.role === 'required'), true);

  const kitchen = result.byRoom.find(room => room.roomType === 'kitchen');
  const kitchenGuard = kitchen.results.find(item => item.scenarioId === 'kitchen-guard');
  assert.equal(kitchenGuard.status, 'partial');
  assert.equal(kitchenGuard.requiredSatisfied, 1);
  assert.deepEqual(kitchenGuard.missingRequired.map(item => item.type), ['leak']);
  assert.equal(kitchenGuard.requirements.find(item => item.type === 'smoke').satisfied, true);
  assert.equal(kitchenGuard.requirements.find(item => item.type === 'leak').satisfied, false);
  assert.ok(kitchenGuard.availableActions.some(item => item.requirementType === 'smoke'));
  assert.ok(kitchenGuard.unavailableActions.some(item => item.requirementType === 'leak' && item.role === 'required'));

  const bath = result.byRoom.find(room => room.roomType === 'bath');
  assert.equal(bath.results[0].scenarioId, 'bath-leak');
  assert.equal(bath.results[0].status, 'ready');
  assert.equal(bath.results[0].requirements.find(item => item.type === 'leak').presentCount >= 1, true);
});

test('设备唯一归属：共享边界记歧义，房外记未放置，不跨房借用或重复计入', () => {
  const doc = boundaryDoc();
  const assignment = assignDeviceRooms(doc);
  assert.equal(assignment.byDevice['living-light'].state, 'assigned');
  assert.equal(assignment.byDevice['living-light'].roomId, 'living');
  assert.equal(assignment.byDevice['bedroom-light'].state, 'assigned');
  assert.equal(assignment.byDevice['bedroom-light'].roomId, 'bedroom');
  assert.deepEqual(assignment.byDevice['shared-ac'], { state: 'ambiguous', roomId: null, candidateRoomIds: ['living', 'bedroom'] });
  assert.deepEqual(assignment.byDevice['outside-speaker'], { state: 'unplaced', roomId: null, candidateRoomIds: [] });
  assert.deepEqual(assignment.byRoom.living.map(item => item.id), ['living-light', 'living-curtain', 'living-lock', 'living-hub']);
  assert.deepEqual(assignment.byRoom.bedroom.map(item => item.id), ['bedroom-light', 'bedroom-curtain']);
  assert.ok(!assignment.byRoom.living.some(item => item.id === 'shared-ac'));
  assert.ok(!assignment.byRoom.bedroom.some(item => item.id === 'outside-speaker'));

  const result = evaluateScenarios(doc);
  assert.equal(result.ok, true);
  assert.equal(result.total, 6, '客厅1 + 卧室2 + 全屋3');
  assert.deepEqual(result.assignments.ambiguousDeviceIds, ['shared-ac']);
  assert.deepEqual(result.assignments.unplacedDeviceIds, ['outside-speaker']);
  assert.equal(result.byRoom.find(room => room.roomId === 'living').results.length, 1);
  assert.equal(result.byRoom.find(room => room.roomId === 'bedroom').results.length, 2);

  const cinema = result.byRoom.find(room => room.roomId === 'living').results[0];
  assert.equal(cinema.status, 'ready');
  assert.equal(cinema.optionalSatisfied, 0, '客厅内没有音箱或空调，不用房外/共享边界设备补数');
  assert.deepEqual(cinema.presentDeviceIds.sort(), ['living-curtain', 'living-light']);
  assert.deepEqual(cinema.missingOptional.map(item => item.type).sort(), ['ac', 'speaker']);
  assert.equal(cinema.requirements.every(item => item.deviceIds.every(id => !['shared-ac', 'outside-speaker', 'bedroom-light'].includes(id))), true);

  const bedroomSurfaces = result.byRoom.find(room => room.roomId === 'bedroom').results;
  assert.deepEqual(bedroomSurfaces.map(item => [item.scenarioId, item.status]), [['sleep', 'ready'], ['wakeup', 'ready']]);
  assert.ok(bedroomSurfaces.every(item => item.presentDeviceIds.every(id => !['shared-ac', 'outside-speaker', 'living-light', 'living-curtain'].includes(id))));
  assert.ok(bedroomSurfaces.every(item => item.optionalSatisfied === 0));

  const homecoming = result.wholeHome.find(item => item.scenarioId === 'homecoming');
  assert.equal(homecoming.status, 'ready');
  assert.equal(homecoming.requirements.find(item => item.type === 'ac').satisfied, true, '全屋可使用已放置的歧义实例一次');
  assert.equal(homecoming.requirements.find(item => item.type === 'ac').presentCount, 1);
  assert.equal(homecoming.requirements.find(item => item.type === 'speaker').satisfied, false, '房外未放置设备不计入');
  assert.equal(new Set(homecoming.presentDeviceIds).size, homecoming.presentDeviceIds.length);
  assert.ok(homecoming.presentDeviceIds.includes('shared-ac'));
  assert.ok(!homecoming.presentDeviceIds.includes('outside-speaker'));
  const allPresentances = result.results.flatMap(item => item.requirements.flatMap(requirement => requirement.deviceIds));
  for (const id of ['living-light', 'bedroom-light', 'shared-ac']) {
    assert.ok(allPresentances.includes(id));
  }
  assert.ok(result.results.every(item => item.availableActions.every(action => action.availability === 'static-design-suggestion')));
  assert.ok(result.results.every(item => item.requirements.every(requirement => requirement.type && requirement.action)));
  assert.equal(result.results.some(item => item.status === 'not-applicable'), false);
  const nightGuard = result.wholeHome.find(item => item.scenarioId === 'night-guard');
  assert.equal(nightGuard.status, 'not-ready');
  assert.deepEqual(nightGuard.missingRequired.map(item => item.type).sort(), ['camera', 'motion']);
});

test('缺失必需项未满足时，即使可选设备齐全也只按 required 判定；未知房型不生成房间场景', () => {
  const doc = boundaryDoc();
  doc.rooms.push({ id: 'garage', type: 'garage', name: '未知房型', x: 10, y: 0, w: 3, h: 3 });
  doc.devices.push(
    { id: 'only-smoke', type: 'smoke', x: 1, y: 1 },
    { id: 'optional-audio', type: 'speaker', x: 1, y: 1 },
  );
  const result = evaluateScenarios(doc);
  assert.equal(result.ok, true);
  const garage = result.byRoom.find(room => room.roomId === 'garage');
  assert.deepEqual(garage.results, []);
  const living = result.byRoom.find(room => room.roomId === 'living');
  assert.equal(living.results[0].status, 'ready');
  assert.ok(living.results[0].presentDeviceIds.includes('optional-audio'));
  const original = boundaryDoc();
  original.rooms.push({ id: 'wet', type: 'kitchen', name: '仅有烟雾传感器的厨房', x: 10, y: 0, w: 3, h: 3 });
  original.devices.push({ id: 'only-smoke', type: 'smoke', x: 11, y: 1 });
  const kitchen = evaluateScenarios(original).byRoom.find(room => room.roomId === 'wet').results[0];
  assert.equal(kitchen.status, 'partial');
  assert.equal(kitchen.optionalSatisfied, 0);
  assert.equal(kitchen.requiredSatisfied, 1);
  assert.equal(kitchen.availableActions.length, 1);
});

test('无效输入明确返回 invalid-input，不抛异常、不编造场景结果', () => {
  for (const bad of [null, undefined, {}, { rooms: [] }, { rooms: [], devices: 'bad' }]) {
    const result = evaluateScenarios(bad);
    assert.equal(result.ok, false);
    assert.equal(result.status, 'invalid-input');
    assert.match(result.errors[0], /rooms.*devices/);
    assert.deepEqual(result.results, []);
  }
});
