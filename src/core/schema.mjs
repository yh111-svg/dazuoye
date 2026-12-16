// 方案的唯一数据契约（schemaVersion 2）。所有导入、保存和迁移都经过同一套校验。
import { ROOM_TYPES, FURN_MAP, DEV_MAP } from './catalog.mjs';

export const SCHEMA_VERSION = 2;
export const DEFAULT_NAME = '我的智能家居方案';
export const PRIORITY_VALUES = Object.freeze(['balanced', 'budget', 'comfort', 'safety']);
export const PRIORITY_LABELS = Object.freeze({
  balanced: '均衡',
  budget: '预算优先',
  comfort: '舒适优先',
  safety: '安全优先',
});
export const MAX_BUDGET_YUAN = 100000000;
export const DEFAULT_BRIEF = Object.freeze({ budgetYuan: null, priority: 'balanced' });

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isFiniteNumber = value => typeof value === 'number' && Number.isFinite(value);
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const isId = value => typeof value === 'string' && value.trim().length > 0;

function resultError(errors) {
  return { ok: false, error: errors[0] || '方案数据无效', errors };
}

function checkIdAndKind(value, expectedKind, path, ids, errors) {
  if (!isObject(value)) {
    errors.push(`${path} 必须是对象`);
    return false;
  }
  if (!isId(value.id)) errors.push(`${path}.id 必须是非空字符串`);
  else if (ids.has(value.id)) errors.push(`${path}.id 与其他对象重复：${value.id}`);
  else ids.add(value.id);
  if (value.kind !== expectedKind) errors.push(`${path}.kind 必须为 ${expectedKind}`);
  return true;
}

function readPos(value, path, errors) {
  for (const key of ['x', 'y']) {
    if (!isFiniteNumber(value[key])) errors.push(`${path}.${key} 必须为有限数`);
  }
}

function readPositive(value, key, path, errors) {
  if (!isFiniteNumber(value[key]) || value[key] <= 0) errors.push(`${path}.${key} 必须为大于 0 的有限数`);
}

function readPrice(value, path, errors) {
  if (!isFiniteNumber(value.price) || value.price < 0) errors.push(`${path}.price 必须为不小于 0 的有限数`);
}

function readRoom(value, index, ids, errors, options) {
  const path = `rooms[${index}]`;
  if (!checkIdAndKind(value, 'room', path, ids, errors)) return null;
  if (typeof value.type !== 'string' || !has(ROOM_TYPES, value.type)) errors.push(`${path}.type 不是支持的空间类型`);
  if (typeof value.name !== 'string' || value.name.trim().length === 0) errors.push(`${path}.name 必须为非空字符串`);
  readPos(value, path, errors);
  readPositive(value, 'w', path, errors);
  readPositive(value, 'h', path, errors);
  const typeDef = typeof value.type === 'string' && has(ROOM_TYPES, value.type) ? ROOM_TYPES[value.type] : null;
  if (has(value, 'color') && value.color !== undefined && (typeof value.color !== 'string' || !value.color.trim())) errors.push(`${path}.color 必须为非空字符串或省略`);
  if (has(value, 'wall') && value.wall !== undefined && (typeof value.wall !== 'string' || !value.wall.trim())) errors.push(`${path}.wall 必须为非空字符串或省略`);
  if (!typeDef) return null;
  return {
    id: value.id, kind: 'room', type: value.type, name: value.name,
    x: value.x, y: value.y, w: value.w, h: value.h,
    color: typeof value.color === 'string' && value.color.trim() ? value.color : typeDef.fill,
    wall: typeof value.wall === 'string' && value.wall.trim() ? value.wall : typeDef.wall,
  };
}

function readFurniture(value, index, ids, errors, options) {
  const path = `items[${index}]`;
  if (!checkIdAndKind(value, 'furniture', path, ids, errors)) return null;
  if (typeof value.type !== 'string' || !has(FURN_MAP, value.type)) errors.push(`${path}.type 不是支持的家具类型`);
  if (options.nameOptional !== true && typeof value.name !== 'string') errors.push(`${path}.name 必须为字符串（可为空）`);
  readPos(value, path, errors);
  readPositive(value, 'w', path, errors);
  readPositive(value, 'd', path, errors);
  readPrice(value, path, errors);
  if (!isFiniteNumber(value.rot)) errors.push(`${path}.rot 必须为有限数`);
  if (has(value, 'flat') && value.flat !== undefined && typeof value.flat !== 'boolean') errors.push(`${path}.flat 必须为布尔值`);
  return {
    id: value.id, kind: 'furniture', type: value.type,
    name: typeof value.name === 'string' ? value.name : (FURN_MAP[value.type]?.name || value.type),
    x: value.x, y: value.y, rot: value.rot, w: value.w, d: value.d,
    price: value.price, flat: value.flat === true,
  };
}

function readDevice(value, index, ids, errors, options) {
  const path = `devices[${index}]`;
  if (!checkIdAndKind(value, 'device', path, ids, errors)) return null;
  const def = typeof value.type === 'string' && has(DEV_MAP, value.type) ? DEV_MAP[value.type] : null;
  if (!def) errors.push(`${path}.type 不是支持的设备类型`);
  if (typeof value.name !== 'string' || value.name.trim().length === 0) errors.push(`${path}.name 必须为非空字符串`);
  readPos(value, path, errors);
  readPrice(value, path, errors);
  return {
    id: value.id, kind: 'device', type: value.type, name: value.name,
    icon: def?.icon, color: def?.color, price: value.price, x: value.x, y: value.y,
  };
}

function readArray(input, key, errors) {
  if (!Array.isArray(input[key])) {
    errors.push(`${key} 必须为数组`);
    return [];
  }
  return input[key];
}

function validateCollection(input, options) {
  const errors = [];
  if (!isObject(input)) return resultError(['方案必须是 JSON 对象']);
  if (options.nameDefault !== true) {
    if (typeof input.name !== 'string') errors.push('name 必须为字符串');
    else if (input.name.trim().length < 1 || input.name.trim().length > 80) errors.push('name 去除首尾空白后长度必须为 1–80');
  }
  const brief = input.brief;
  if (!isObject(brief)) errors.push('brief 必须为对象');
  else {
    if (!(brief.budgetYuan === null || (Number.isInteger(brief.budgetYuan) && brief.budgetYuan >= 0 && brief.budgetYuan <= MAX_BUDGET_YUAN))) {
      errors.push(`brief.budgetYuan 必须为 null 或 0–${MAX_BUDGET_YUAN} 的整数（元）`);
    }
    if (!PRIORITY_VALUES.includes(brief.priority)) errors.push(`brief.priority 必须为 ${PRIORITY_VALUES.join(' / ')} 之一`);
  }
  const ids = new Set();
  const rooms = readArray(input, 'rooms', errors).map((r, i) => readRoom(r, i, ids, errors, options));
  const items = readArray(input, 'items', errors).map((r, i) => readFurniture(r, i, ids, errors, options));
  const devices = readArray(input, 'devices', errors).map((r, i) => readDevice(r, i, ids, errors, options));
  if (errors.length) return resultError(errors);
  return {
    ok: true,
    value: {
      schemaVersion: SCHEMA_VERSION,
      name: (typeof input.name === 'string' && input.name.trim()) ? input.name.trim() : DEFAULT_NAME,
      brief: { budgetYuan: brief.budgetYuan, priority: brief.priority },
      rooms, items, devices,
    },
  };
}

/** 校验 v2 并返回一份只含契约字段的新对象；不修改 input。 */
export function validateDocumentV2(input) {
  if (!isObject(input)) return resultError(['方案必须是 JSON 对象']);
  if (input.schemaVersion !== SCHEMA_VERSION) {
    return resultError([`schemaVersion 必须为 ${SCHEMA_VERSION}`]);
  }
  return validateCollection(input, {});
}

/** 接受 v0.1.0 的原始存储（无版本、仅三数组）与 version:1 导出对象。 */
export function migrateV1ToV2(input) {
  if (!isObject(input)) return resultError(['旧版方案必须是 JSON 对象']);
  if (input.schemaVersion === SCHEMA_VERSION) return validateDocumentV2(input);
  if (has(input, 'version') && input.version !== 1) return resultError([`不支持的旧版版本号：${String(input.version)}`]);
  if (input.schemaVersion !== undefined && input.schemaVersion !== 1) return resultError([`不支持的 schemaVersion：${String(input.schemaVersion)}`]);
  const keys = ['rooms', 'items', 'devices'];
  if (!keys.some(key => has(input, key))) return resultError(['旧版方案缺少 rooms、items、devices 数据']);
  for (const key of keys) {
    if (has(input, key) && !Array.isArray(input[key])) return resultError([`旧版方案 ${key} 必须为数组`]);
  }
  const normalized = {
    schemaVersion: SCHEMA_VERSION,
    name: typeof input.name === 'string' && input.name.trim() && input.name.trim().length <= 80 ? input.name : DEFAULT_NAME,
    brief: { ...DEFAULT_BRIEF },
    rooms: Array.isArray(input.rooms) ? input.rooms.map(r => (isObject(r) ? { ...r, kind: r.kind ?? 'room' } : r)) : [],
    items: Array.isArray(input.items) ? input.items.map(r => (isObject(r) && !has(r, 'rot') ? { ...r, rot: 0 } : r)) : [],
    devices: Array.isArray(input.devices) ? input.devices : [],
  };
  const checked = validateCollection(normalized, { nameDefault: true, nameOptional: true });
  if (!checked.ok) return checked;
  return { ...checked, migratedFrom: 1 };
}

/** 导入入口：只接受有效 v2 或可迁移 v1；未知版本和损坏数据明确拒绝。 */
export function parseDocumentJson(text) {
  if (typeof text !== 'string') return resultError(['导入内容必须为文本']);
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return resultError(['不是有效的 JSON 文件']);
  }
  if (!isObject(parsed)) return resultError(['方案必须是 JSON 对象']);
  if (parsed.schemaVersion === SCHEMA_VERSION) return validateDocumentV2(parsed);
  if (parsed.version === 1 || parsed.version === undefined) return migrateV1ToV2(parsed);
  if (parsed.schemaVersion !== undefined) return resultError([`不支持的 schemaVersion：${String(parsed.schemaVersion)}`]);
  return resultError([`不支持的方案版本：${String(parsed.version)}`]);
}

export function serializeDocument(document) {
  const checked = validateDocumentV2(document);
  if (!checked.ok) throw new Error(checked.error);
  return JSON.stringify(checked.value, null, 2);
}

export function cloneDocument(document) {
  const checked = validateDocumentV2(document);
  if (!checked.ok) throw new Error(checked.error);
  return checked.value;
}
