import test from 'node:test';
import assert from 'node:assert/strict';
import { FURN_LIST, DEV_LIST, ROOM_TYPES, FURN_MAP, DEV_MAP, SCENES } from '../src/core/catalog.mjs';
import {
  validateDocumentV2, migrateV1ToV2, parseDocumentJson, serializeDocument, cloneDocument,
  PRIORITY_VALUES, MAX_BUDGET_YUAN,
} from '../src/core/schema.mjs';
import {
  STORAGE_KEY, LEGACY_STORAGE_KEY, saveDocument, loadDocument,
} from '../src/core/storage.mjs';
import {
  clamp, snapToGrid, worldToScreen, screenToWorld, distance, aabbOf, rectsOverlap, toLocal, handlePos,
} from '../src/core/geometry.mjs';
import { createRng, hashSeed } from '../src/core/random.mjs';
import { parseBudgetInput, formatBudgetInput, validatePlanName } from '../src/ui/plan-form.mjs';

function makeDoc() {
  return {
    schemaVersion: 2,
    name: '测试方案',
    brief: { budgetYuan: 50000, priority: 'comfort' },
    rooms: [
      { id: 'r1', kind: 'room', type: 'living', name: '客厅', x: 0, y: 0, w: 4, h: 3 },
    ],
    items: [
      { id: 'f1', kind: 'furniture', type: 'sofa', name: '三人沙发', x: 2, y: 1.5, rot: 90, w: 2.2, d: 0.95, price: 4500 },
      { id: 'f2', kind: 'furniture', type: 'rug', name: '', x: 2, y: 1.5, rot: 0, w: 2.6, d: 1.8, price: 800, flat: true },
    ],
    devices: [
      { id: 'd1', kind: 'device', type: 'light', name: '主灯', x: 2, y: 1.5, price: 199, icon: '旧图标', color: '#000000' },
    ],
  };
}

class MemoryStorage {
  constructor(initial = {}, options = {}) {
    this.data = new Map(Object.entries(initial));
    this.options = options;
    this.setCalls = [];
  }
  getItem(key) {
    if (this.options.throwOnGet) throw new Error('read blocked');
    return this.data.has(key) ? this.data.get(key) : null;
  }
  setItem(key, value) {
    if (this.options.throwOnSet) throw new Error('quota exceeded');
    this.setCalls.push([key, value]);
    this.data.set(key, String(value));
  }
}

test('catalog: 27 furniture, 15 devices, 8 rooms; keys match types; legacy snapshot counts', () => {
  assert.equal(FURN_LIST.length, 27);
  assert.equal(DEV_LIST.length, 15);
  assert.equal(Object.keys(ROOM_TYPES).length, 8);
  assert.equal(SCENES.length, 6);
  for (const f of FURN_LIST) assert.equal(FURN_MAP[f.type], f);
  for (const d of DEV_LIST) assert.equal(DEV_MAP[d.type], d);
  assert.equal(new Set(FURN_LIST.map(f => f.type)).size, 27);
  assert.equal(new Set(DEV_LIST.map(d => d.type)).size, 15);
});

test('schema v2: valid document is normalized, display fields corrected, not mutated', () => {
  const input = makeDoc();
  const copy = structuredClone(input);
  const checked = validateDocumentV2(input);
  assert.equal(checked.ok, true);
  assert.deepEqual(input, copy);
  assert.notEqual(checked.value, input);
  assert.equal(checked.value.schemaVersion, 2);
  assert.equal(checked.value.rooms[0].color, ROOM_TYPES.living.fill);
  assert.equal(checked.value.rooms[0].wall, ROOM_TYPES.living.wall);
  assert.equal(checked.value.items[0].flat, false);
  assert.equal(checked.value.items[0].rot, 90);
  assert.equal(checked.value.items[0].price, 4500);
  assert.equal(checked.value.items[1].name, '');
  assert.equal(checked.value.devices[0].icon, DEV_MAP.light.icon);
  assert.equal(checked.value.devices[0].color, DEV_MAP.light.color);
  assert.equal(checked.value.devices[0].price, 199);
});

test('schema v2: top-level contract, budget boundaries, priorities and names', () => {
  assert.equal(validateDocumentV2(null).ok, false);
  assert.equal(validateDocumentV2([]).ok, false);
  assert.equal(validateDocumentV2('{}').ok, false);
  assert.equal(validateDocumentV2({ ...makeDoc(), schemaVersion: 1 }).ok, false);
  assert.equal(validateDocumentV2({ ...makeDoc(), schemaVersion: '2' }).ok, false);
  for (const priority of PRIORITY_VALUES) {
    assert.equal(validateDocumentV2({ ...makeDoc(), brief: { budgetYuan: null, priority } }).ok, true);
  }
  assert.equal(validateDocumentV2({ ...makeDoc(), brief: { budgetYuan: 0, priority: 'balanced' } }).ok, true);
  assert.equal(validateDocumentV2({ ...makeDoc(), brief: { budgetYuan: MAX_BUDGET_YUAN, priority: 'balanced' } }).ok, true);
  for (const budgetYuan of [-1, MAX_BUDGET_YUAN + 1, 1.5, 49999.99, NaN, Infinity, '50', undefined]) {
    const r = validateDocumentV2({ ...makeDoc(), brief: { budgetYuan, priority: 'balanced' } });
    assert.equal(r.ok, false, `budget ${String(budgetYuan)} should be rejected`);
  }
  for (const priority of ['fast', '', null, 'BALANCED']) {
    assert.equal(validateDocumentV2({ ...makeDoc(), brief: { budgetYuan: null, priority } }).ok, false);
  }
  for (const brief of [null, [], {}, { priority: 'balanced' }, { budgetYuan: null }]) {
    assert.equal(validateDocumentV2({ ...makeDoc(), brief }).ok, false);
  }
  assert.equal(validateDocumentV2({ ...makeDoc(), name: '  我的方案  ' }).value.name, '我的方案');
  assert.equal(validateDocumentV2({ ...makeDoc(), name: 'x'.repeat(80) }).ok, true);
  for (const name of ['', '   ', 'x'.repeat(81), null, 3]) {
    assert.equal(validateDocumentV2({ ...makeDoc(), name }).ok, false);
  }
  for (const key of ['rooms', 'items', 'devices']) {
    const d = makeDoc(); delete d[key];
    assert.equal(validateDocumentV2(d).ok, false, `${key} missing should be rejected`);
    d[key] = {};
    assert.equal(validateDocumentV2(d).ok, false, `${key} object should be rejected`);
  }
});

test('schema v2: malformed rooms are rejected with path-specific errors', () => {
  const cases = [
    d => { d.rooms[0].type = 'garage'; },
    d => { d.rooms[0].name = '   '; },
    d => { d.rooms[0].x = NaN; },
    d => { d.rooms[0].y = Infinity; },
    d => { d.rooms[0].w = 0; },
    d => { d.rooms[0].h = -1; },
    d => { d.rooms[0].color = ''; },
    d => { d.rooms[0].wall = null; },
    d => { d.rooms[0].kind = 'furniture'; },
    d => { d.rooms.push({ ...d.rooms[0] }); },
    d => { d.rooms.push(null); },
  ];
  for (const mutate of cases) {
    const d = makeDoc(); mutate(d);
    const r = validateDocumentV2(d);
    assert.equal(r.ok, false);
    assert.ok(r.error && r.errors.length > 0);
  }
  const d = makeDoc(); d.rooms[0].id = 'f1';
  assert.match(validateDocumentV2(d).error, /重复/);
});

test('schema v2: furniture and device field constraints', () => {
  const cases = [
    d => { d.items[0].type = 'ufo'; },
    d => { d.items[0].price = -1; },
    d => { d.items[0].price = '4500'; },
    d => { d.items[0].w = 0; },
    d => { d.items[0].d = -2; },
    d => { d.items[0].rot = Infinity; },
    d => { d.items[0].x = NaN; },
    d => { d.items[0].flat = 'yes'; },
    d => { d.items[0].name = 42; },
    d => { d.devices[0].type = 'teleporter'; },
    d => { d.devices[0].name = '  '; },
    d => { d.devices[0].price = -0.01; },
    d => { d.devices[0].y = Infinity; },
    d => { d.devices[0].kind = 'room'; },
  ];
  for (const mutate of cases) {
    const d = makeDoc(); mutate(d);
    assert.equal(validateDocumentV2(d).ok, false);
  }
  const free = makeDoc();
  free.items[0].price = 0;
  free.items[0].rot = -45.5;
  free.devices[0].price = 0;
  assert.equal(validateDocumentV2(free).ok, true);
});

test('migration: raw old storage and version:1 exports preserve geometry and prices', () => {
  const old = {
    version: 1, name: '我的智能家居方案',
    rooms: [{ id: 'r1', kind: 'room', type: 'bedroom', name: '主卧', x: 5.8, y: 0, w: 3.8, h: 4, color: '#f5f0fb', wall: '#a894c4' }],
    items: [{ id: 'f1', kind: 'furniture', type: 'bed_double', name: '双人床', x: 7.7, y: 2.3, rot: 0, w: 1.8, d: 2, price: 5200, flat: false }],
    devices: [{ id: 'd1', kind: 'device', type: 'light', name: '智能吸顶灯', x: 7.7, y: 2.3, price: 199 }],
  };
  for (const input of [old, { rooms: old.rooms, items: old.items, devices: old.devices }, { version: 1, rooms: old.rooms }]) {
    const r = migrateV1ToV2(input);
    assert.equal(r.ok, true);
    assert.equal(r.migratedFrom, 1);
    assert.equal(r.value.schemaVersion, 2);
    assert.equal(r.value.name, '我的智能家居方案');
    assert.deepEqual(r.value.brief, { budgetYuan: null, priority: 'balanced' });
    if (input.rooms === old.rooms && input.items === old.items) {
      assert.deepEqual(r.value.rooms, old.rooms);
      assert.deepEqual(r.value.items, old.items);
      assert.equal(r.value.devices[0].price, 199);
      assert.equal(r.value.devices[0].icon, '💡');
    }
    assert.equal(input.version === undefined ? input.schemaVersion : undefined, undefined);
  }
  const bad = structuredClone(old);
  bad.items[0].price = 'free';
  assert.equal(migrateV1ToV2(bad).ok, false);
  assert.equal(migrateV1ToV2({ ...old, version: 9 }).ok, false);
  assert.equal(migrateV1ToV2({ ...old, schemaVersion: 3 }).ok, false);
  assert.equal(migrateV1ToV2({ ...old, rooms: 'bad' }).ok, false);
});

test('import parsing and serialization: round trip, invalid JSON, unknown/suffixed fields', () => {
  const doc = validateDocumentV2(makeDoc()).value;
  const text = serializeDocument(doc);
  assert.equal(JSON.parse(text).schemaVersion, 2);
  assert.deepEqual(parseDocumentJson(text), { ok: true, value: doc });
  for (const raw of ['', '{', 'null', '[]', '42', '"x"', '{}', '{"schemaVersion":3,"rooms":[]}', '{"version":2,"rooms":[]}']) {
    assert.equal(parseDocumentJson(raw).ok, false, raw);
  }
  const oldText = JSON.stringify({ version: 1, rooms: doc.rooms, items: doc.items, devices: doc.devices });
  assert.equal(parseDocumentJson(oldText).ok, true);
  assert.equal(parseDocumentJson(oldText).value.schemaVersion, 2);
  const withExtra = { ...doc, exportedAt: 'yesterday', ui: { selected: 'x' } };
  const checked = validateDocumentV2(withExtra);
  assert.equal(checked.ok, true);
  assert.deepEqual(Object.keys(checked.value), ['schemaVersion', 'name', 'brief', 'rooms', 'items', 'devices']);
  assert.throws(() => serializeDocument(makeDoc().schemaVersion = 9));
  assert.equal(cloneDocument(doc).name, doc.name);
});

test('storage: valid v2 saves only to new key; failures are explicit and non-writing', () => {
  const s = new MemoryStorage({ [LEGACY_STORAGE_KEY]: '{"rooms":[]}' });
  const r = saveDocument(s, makeDoc());
  assert.equal(r.ok, true);
  assert.deepEqual(s.setCalls.map(c => c[0]), [STORAGE_KEY]);
  assert.equal(s.data.get(LEGACY_STORAGE_KEY), '{"rooms":[]}');
  assert.equal(JSON.parse(s.data.get(STORAGE_KEY)).schemaVersion, 2);
  assert.equal(JSON.parse(s.data.get(STORAGE_KEY)).schemaVersion === undefined, false);
  assert.deepEqual(loadDocument(s).document, r.value);
  const bad = makeDoc(); bad.rooms[0].w = 0;
  const s2 = new MemoryStorage();
  assert.equal(saveDocument(s2, bad).ok, false);
  assert.equal(s2.setCalls.length, 0);
  const s3 = new MemoryStorage({}, { throwOnSet: true });
  const failed = saveDocument(s3, makeDoc());
  assert.equal(failed.ok, false);
  assert.match(failed.error, /保存失败|quota/);
  assert.equal(s3.data.size, 0);
  assert.equal(saveDocument(null, makeDoc()).ok, false);
});

test('storage: read order, legacy is read-only, corrupt records preserved and rejected', () => {
  const empty = loadDocument(new MemoryStorage());
  assert.equal(empty.ok, true);
  assert.equal(empty.source, 'empty');
  assert.equal(empty.document, null);

  const legacyRaw = JSON.stringify({ rooms: makeDoc().rooms, items: makeDoc().items, devices: makeDoc().devices });
  const old = new MemoryStorage({ [LEGACY_STORAGE_KEY]: legacyRaw });
  const migrated = loadDocument(old);
  assert.equal(migrated.ok, true);
  assert.equal(migrated.source, 'legacy');
  assert.equal(migrated.needsMigration, true);
  assert.equal(migrated.document.schemaVersion, 2);
  assert.equal(old.data.get(LEGACY_STORAGE_KEY), legacyRaw);
  assert.equal(old.setCalls.length, 0);
  assert.equal(old.data.has(STORAGE_KEY), false);

  const corruptNew = new MemoryStorage({ [STORAGE_KEY]: '{"schemaVersion":2, "rooms":', [LEGACY_STORAGE_KEY]: legacyRaw });
  const blocked = loadDocument(corruptNew);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.source, 'v2-invalid');
  assert.equal(blocked.document, null);
  assert.equal(corruptNew.data.get(STORAGE_KEY), '{"schemaVersion":2, "rooms":');
  assert.equal(corruptNew.data.get(LEGACY_STORAGE_KEY), legacyRaw);
  assert.equal(corruptNew.setCalls.length, 0);

  const invalidV2 = makeDoc(); invalidV2.devices[0].name = '';
  const invalidNew = new MemoryStorage({ [STORAGE_KEY]: JSON.stringify(invalidV2), [LEGACY_STORAGE_KEY]: legacyRaw });
  const rejected = loadDocument(invalidNew);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.source, 'v2-invalid');
  assert.equal(invalidNew.data.get(LEGACY_STORAGE_KEY), legacyRaw);

  for (const bad of ['not json', JSON.stringify({ rooms: [{ id: 'x' }], items: [], devices: [] }), JSON.stringify(null)]) {
    const s = new MemoryStorage({ [LEGACY_STORAGE_KEY]: bad });
    const r = loadDocument(s);
    assert.equal(r.ok, false);
    assert.equal(r.source, 'legacy-invalid');
    assert.equal(s.data.get(LEGACY_STORAGE_KEY), bad);
    assert.equal(s.setCalls.length, 0);
  }
  assert.equal(loadDocument(new MemoryStorage({}, { throwOnGet: true })).ok, false);

  const valid = validateDocumentV2(makeDoc()).value;
  const both = new MemoryStorage({ [STORAGE_KEY]: JSON.stringify(valid), [LEGACY_STORAGE_KEY]: '{"broken":true}' });
  const fromNew = loadDocument(both);
  assert.equal(fromNew.ok, true);
  assert.equal(fromNew.source, 'v2');
});

test('geometry: round trips, rotation-aware bounds and hit helpers', () => {
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-1, 0, 3), 0);
  assert.equal(snapToGrid(1.24), 1.2);
  assert.equal(snapToGrid(1.24, false), 1.24);
  const view = { x: 2, y: -3, scale: 80 };
  const screen = worldToScreen(7.5, 4.25, view);
  assert.deepEqual(screen, { x: 440, y: 580 });
  const world = screenToWorld(screen, view);
  assert.ok(Math.abs(world.x - 7.5) < 1e-12 && Math.abs(world.y - 4.25) < 1e-12);
  assert.equal(distance({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);

  const a = aabbOf({ x: 1, y: 2, w: 2, d: 1, rot: 90 });
  assert.ok(Math.abs(a.w - 1) < 1e-12 && Math.abs(a.d - 2) < 1e-12);
  assert.ok(Math.abs(a.x - 0.5) < 1e-12 && Math.abs(a.y - 1) < 1e-12);
  const diag = aabbOf({ x: 0, y: 0, w: 2, d: 2, rot: 45 });
  assert.ok(Math.abs(diag.w - 2 * Math.SQRT2) < 1e-12);
  assert.equal(rectsOverlap({ x: 0, y: 0, w: 1, d: 1 }, { x: 1, y: 0, w: 1, d: 1 }), false);
  assert.equal(rectsOverlap({ x: 0, y: 0, w: 1, d: 1 }, { x: 1, y: 0, w: 1, d: 1 }, 0.1), true);
  assert.equal(rectsOverlap({ x: 0, y: 0, w: 1, d: 1 }, { x: 1.01, y: 0, w: 1, d: 1 }, -0.02), false);

  const item = { x: 3, y: 4, w: 2, d: 1, rot: 90 };
  const local = toLocal({ x: 3.5, y: 5 }, item);
  assert.ok(Math.abs(local.x - 1) < 1e-12 && Math.abs(local.y + 0.5) < 1e-12);
  const h = handlePos(item, 'resize', 60);
  assert.ok(Math.abs(h.x - 2.5) < 1e-12 && Math.abs(h.y - 5) < 1e-12);
  const rotate = handlePos(item, 'rotate', 60);
  // 局部偏移 -(d/2 + 20px/scale) = -5/6 m；顺时针转 90° 后世界偏移为 (+5/6, 0)。
  assert.ok(Math.abs(rotate.x - (3 + 5 / 6)) < 1e-12 && Math.abs(rotate.y - 4) < 1e-12);
});

test('random: deterministic, seed-sensitive, uniform range', () => {
  const a = createRng(20261216);
  const b = createRng(20261216);
  const c = createRng(20261217);
  const valuesA = Array.from({ length: 8 }, () => a());
  const valuesB = Array.from({ length: 8 }, () => b());
  const valuesC = Array.from({ length: 8 }, () => c());
  assert.deepEqual(valuesA, valuesB);
  assert.notDeepEqual(valuesA, valuesC);
  for (const v of [...valuesA, ...valuesC]) assert.ok(v >= 0 && v < 1);
  assert.equal(createRng('seed').toString(), createRng('seed').toString());
  assert.notEqual(hashSeed('seed'), hashSeed('seed2'));
  assert.equal(hashSeed('a'), 0xe40c292c);
});

test('plan form: controlled budget/name parsing matches the v2 contract', () => {
  for (const raw of ['', '   ', null, undefined]) {
    assert.deepEqual(parseBudgetInput(raw), { ok: true, value: null });
  }
  assert.deepEqual(parseBudgetInput('0'), { ok: true, value: 0 });
  assert.deepEqual(parseBudgetInput(' 50000 '), { ok: true, value: 50000 });
  assert.deepEqual(parseBudgetInput(String(MAX_BUDGET_YUAN)), { ok: true, value: MAX_BUDGET_YUAN });
  for (const raw of ['-1', '-0', '1.5', '1e5', '0x10', '50,000', '５００', 'abc', String(MAX_BUDGET_YUAN + 1)]) {
    assert.equal(parseBudgetInput(raw).ok, false, `budget input ${raw} should be rejected`);
  }
  assert.equal(formatBudgetInput(null), '');
  assert.equal(formatBudgetInput(50000), '50000');
  assert.deepEqual(validatePlanName('  林湾三居  '), { ok: true, value: '林湾三居' });
  for (const raw of ['', '   ', null, 'x'.repeat(81)]) {
    assert.equal(validatePlanName(raw).ok, false, 'invalid name should be rejected');
  }
});
