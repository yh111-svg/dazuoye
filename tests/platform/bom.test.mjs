import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildBom, bomToCsv, csvCell, BOM_VERSION, BOM_PRICE_NOTE, UNASSIGNED_ROOM_NAME } from '../../src/platform/bom.mjs';
import { validateDocumentV2 } from '../../src/core/schema.mjs';

const fixture = JSON.parse(fs.readFileSync(new URL('../fixtures/demo-clean.json', import.meta.url), 'utf8'));
const fresh = () => structuredClone(fixture);

test('统一 BOM：示例 31 件家具 + 23 个设备聚合为 47 行，七个分区与核心总价逐分对账', () => {
  const before = JSON.stringify(fixture);
  const bom = buildBom(fixture);
  assert.equal(JSON.stringify(fixture), before, '不修改调用方文档');
  assert.equal(bom.ok, true);
  assert.equal(bom.status, 'ok');
  assert.equal(bom.version, BOM_VERSION);
  assert.equal(BOM_VERSION, '1.0.0');
  assert.equal(bom.priceNote, BOM_PRICE_NOTE);
  assert.match(BOM_PRICE_NOTE, /非实时报价/);
  assert.match(BOM_PRICE_NOTE, /沿用文档价格/);
  assert.equal(bom.totals.furnitureQuantity, 31);
  assert.equal(bom.totals.deviceQuantity, 23);
  assert.equal(bom.totals.furnitureTotalYuan, 64000);
  assert.equal(bom.totals.deviceTotalYuan, 14647);
  assert.equal(bom.totals.grandTotalYuan, 78647);
  assert.equal(bom.totals.rowCount, 47);
  assert.equal(bom.rows.length, 47);
  assert.equal(bom.totals.unassignedCount, 0);
  assert.equal(bom.totals.unassignedAmountYuan, 0);
  assert.equal(bom.reconciliation.matchesCore, true);
  assert.equal(bom.reconciliation.rowSumYuan, 78647);
  assert.equal(bom.reconciliation.coreDocumentTotalYuan, 78647);
  assert.equal(bom.reconciliation.categorySumYuan, 78647);
  assert.deepEqual(bom.rows.map(row => row.lineNo), Array.from({ length: 47 }, (_, index) => index + 1));
  assert.equal(bom.rows.reduce((total, row) => total + row.quantity, 0), 54);
  assert.equal(bom.rows.reduce((total, row) => total + row.subtotalYuan, 0), 78647);
  assert.ok(bom.rows.every(row => Math.abs(row.quantity * row.unitPriceYuan - row.subtotalYuan) < 0.005));
  assert.equal(new Set(bom.rows.flatMap(row => row.objectIds)).size, 54, '每个对象恰计入一个明细行');
  assert.ok(bom.rows.every(row => row.objectIds.length === row.quantity));
  assert.ok(bom.rows.every(row => row.unit === (row.category === 'furniture' ? '件' : '个')));
  assert.equal(bom.byRoom.length, 7);
  assert.deepEqual(bom.byRoom.map(room => room.roomName), ['客厅', '餐厅', '主卧', '次卧', '厨房', '卫生间', '书房']);
  assert.equal(bom.byRoom.reduce((total, room) => total + room.subtotalYuan, 0), 78647);
  assert.equal(bom.byRoom.reduce((total, room) => total + room.furnitureQuantity, 0), 31);
  assert.equal(bom.byRoom.reduce((total, room) => total + room.deviceQuantity, 0), 23);
  for (const room of bom.byRoom) {
    const rows = bom.rows.filter(row => row.roomId === room.roomId);
    assert.equal(rows.length, room.rowCount);
    assert.equal(rows.reduce((total, row) => total + row.subtotalYuan, 0), room.subtotalYuan);
    assert.equal(rows.filter(row => row.category === 'furniture').reduce((total, row) => total + row.quantity, 0), room.furnitureQuantity);
    assert.equal(rows.filter(row => row.category === 'device').reduce((total, row) => total + row.quantity, 0), room.deviceQuantity);
    assert.equal(room.furnitureSubtotalYuan + room.deviceSubtotalYuan, room.subtotalYuan);
  }
});

test('同区同类同价同名的对象聚合，但保留对象 ID 可回溯；金额与数量均不丢', () => {
  const bom = buildBom(fixture);
  const chairs = bom.rows.find(row => row.type === 'dining_chair');
  assert.equal(chairs.roomName, '餐厅');
  assert.equal(chairs.name, '餐椅');
  assert.equal(chairs.quantity, 6);
  assert.equal(chairs.unitPriceYuan, 400);
  assert.equal(chairs.subtotalYuan, 2400);
  assert.equal(chairs.objectIds.length, 6);
  assert.equal(new Set(chairs.objectIds).size, 6);
  assert.equal(chairs.priceBasis, '固定目录展示价');
  assert.ok(chairs.objectIds.every(id => fixture.items.some(item => item.id === id && item.type === 'dining_chair')));
  assert.ok(bom.rows.some(row => row.quantity > 1));
  assert.ok(bom.rows.every(row => row.roomName && row.categoryLabel && row.type && row.name && row.unitPriceYuan >= 0));
});

test('导入文档保存价沿用统一口径：总价、汇总和明细同步变化', () => {
  const baseline = buildBom(fixture);
  const changed = fresh();
  const delta = 123;
  changed.items[0].price += delta;
  const normalized = validateDocumentV2(structuredClone(changed));
  assert.equal(normalized.ok, true);
  assert.equal(normalized.value.items[0].price, fixture.items[0].price + delta);
  const bom = buildBom(changed);
  assert.equal(bom.ok, true);
  assert.equal(bom.totals.grandTotalYuan, baseline.totals.grandTotalYuan + delta);
  assert.equal(bom.totals.furnitureTotalYuan, baseline.totals.furnitureTotalYuan + delta);
  assert.equal(bom.totals.deviceTotalYuan, baseline.totals.deviceTotalYuan);
  assert.equal(bom.reconciliation.matchesCore, true);
  assert.equal(bom.reconciliation.coreDocumentTotalYuan, baseline.totals.grandTotalYuan + delta);
  assert.equal(bom.reconciliation.rowSumYuan, baseline.totals.grandTotalYuan + delta);
  assert.equal(bom.rows.reduce((total, row) => total + row.subtotalYuan, 0), baseline.totals.grandTotalYuan + delta);
  const customRows = bom.rows.filter(row => row.priceBasis.includes('文档保存价'));
  assert.equal(customRows.length, 1);
  assert.equal(customRows[0].unitPriceYuan, fixture.items[0].price + delta);
  assert.equal(customRows[0].priceBasis, '文档保存价（沿用统一计价）');
});

test('无归属对象进入未分区行：总价不丢、分区不误算，越界硬冲突仍由规则层独立诊断', () => {
  const baseline = buildBom(fixture);
  const changed = fresh();
  const outsideFurniture = changed.items[0];
  const outsideDevice = changed.devices[0];
  outsideFurniture.x = -100;
  outsideFurniture.y = -100;
  outsideDevice.x = -1;
  outsideDevice.y = -1;
  assert.equal(validateDocumentV2(structuredClone(changed)).ok, true);
  const bom = buildBom(changed);
  assert.equal(bom.ok, true);
  assert.equal(bom.totals.grandTotalYuan, baseline.totals.grandTotalYuan);
  assert.equal(bom.totals.unassignedCount, 2);
  assert.equal(bom.byRoom.length, 8);
  const unassignedRoom = bom.byRoom.at(-1);
  assert.equal(unassignedRoom.roomId, null);
  assert.equal(unassignedRoom.roomName, UNASSIGNED_ROOM_NAME);
  assert.equal(unassignedRoom.furnitureQuantity, 1);
  assert.equal(unassignedRoom.deviceQuantity, 1);
  assert.equal(unassignedRoom.furnitureSubtotalYuan, outsideFurniture.price);
  assert.equal(unassignedRoom.deviceSubtotalYuan, outsideDevice.price);
  assert.equal(unassignedRoom.subtotalYuan, outsideFurniture.price + outsideDevice.price);
  assert.equal(unassignedRoom.subtotalYuan, bom.totals.unassignedAmountYuan);
  assert.deepEqual(bom.unassigned.map(item => [item.category, item.objectId]), [['furniture', outsideFurniture.id], ['device', outsideDevice.id]]);
  assert.equal(bom.rows.filter(row => row.roomId === null).length, 2);
  assert.equal(bom.reconciliation.matchesCore, true);
  assert.equal(bom.rows.reduce((total, row) => total + row.subtotalYuan, 0), baseline.totals.grandTotalYuan);
  assert.equal(bom.byRoom.reduce((total, room) => total + room.subtotalYuan, 0), baseline.totals.grandTotalYuan);
});

test('共享边界/房间之外设备不归任何房间；仅唯一包含时归区', () => {
  const doc = fresh();
  const roomA = { ...doc.rooms[0], id: 'bom-a', name: '甲房', type: 'living', x: 0, y: 0, w: 4, h: 3 };
  const roomB = { ...doc.rooms[1], id: 'bom-b', name: '乙房', type: 'dining', x: 4, y: 0, w: 4, h: 3 };
  doc.rooms = [roomA, roomB];
  doc.items = [];
  doc.devices = [
    { ...doc.devices[0], id: 'bom-inside-a', x: 1, y: 1 },
    { ...doc.devices[1], id: 'bom-inside-b', x: 6, y: 1 },
    { ...doc.devices[2], id: 'bom-edge', x: 4, y: 1 },
    { ...doc.devices[3], id: 'bom-outside', x: -1, y: 1 },
  ];
  const bom = buildBom(doc);
  assert.equal(bom.ok, true);
  assert.equal(bom.totals.unassignedCount, 2);
  assert.deepEqual(bom.unassigned.map(item => item.objectId), ['bom-edge', 'bom-outside']);
  assert.equal(bom.byRoom.length, 3);
  assert.equal(bom.byRoom[0].roomId, 'bom-a');
  assert.equal(bom.byRoom[0].deviceQuantity, 1);
  assert.equal(bom.byRoom[1].roomId, 'bom-b');
  assert.equal(bom.byRoom[1].deviceQuantity, 1);
  assert.equal(bom.byRoom[2].roomName, UNASSIGNED_ROOM_NAME);
  assert.deepEqual(bom.rows.filter(row => row.roomId === null).flatMap(row => row.objectIds).sort(), ['bom-edge', 'bom-outside']);
  assert.equal(bom.reconciliation.matchesCore, true);
});

test('中文 CSV：UTF-8 BOM、CRLF、表头+明细行，所有文本转义并防公式注入', () => {
  const bom = buildBom(fixture);
  const csv = bomToCsv(bom);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.equal(csv.endsWith('\r\n'), true);
  const lines = csv.slice(1, -2).split('\r\n');
  assert.equal(lines.length, bom.rows.length + 1);
  assert.equal(lines[0], '"行号","区域","类别","项目名称","规格/类型","数量","单位","单价(元)","小计(元)","计价口径","对象ID"');
  assert.match(lines[1], /^1,"客厅","家具"/);
  assert.equal(bomToCsv(bom), csv, '相同 BOM 导出逐字节确定');
  assert.equal(csvCell(12), '12');
  assert.equal(csvCell(12.5), '12.5');
  assert.equal(csvCell(null), '""');
  assert.equal(csvCell('普通"文本'), '"普通""文本"');
  assert.equal(csvCell('=1+1'), '"\'=1+1"');
  assert.equal(csvCell('+SUM(A1)'), '"\'+SUM(A1)"');
  assert.equal(csvCell('-2+3'), '"\'-2+3"');
  assert.equal(csvCell('@cmd'), '"\'@cmd"');
  assert.equal(csvCell('\tfoo'), '"\'\tfoo"');
  assert.equal(csvCell('正常文本'), '"正常文本"');
});

test('无效输入返回可解释的失败对象，不抛异常；导出无效 BOM 才显式拒绝', () => {
  for (const bad of [null, undefined, {}, { rooms: 'bad' }, []]) {
    const result = buildBom(bad);
    assert.equal(result.ok, false);
    assert.equal(result.status, 'invalid-input');
    assert.ok(Array.isArray(result.errors) && result.errors.length > 0);
    assert.deepEqual(result.rows, []);
    assert.equal(result.totals, null);
    assert.throws(() => bomToCsv(result), /无效的 BOM/);
  }
});
