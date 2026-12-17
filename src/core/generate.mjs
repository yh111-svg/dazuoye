// 确定性多候选生成器：只做可审计的配置“增/减”启发式，不调用模型、不联网。
// 相同规范输入 + 相同 seed → 相同候选顺位、ID、变更清单与评分。
import { DEV_MAP } from './catalog.mjs';
import { validateDocumentV2 } from './schema.mjs';
import { createRng, hashSeed } from './random.mjs';
import {
  validateDocument, documentTotal, furniturePrice, devicePrice, devicesInRoom,
  hasDevice, insideRoom, LIGHT_ROOM_TYPES, COMFORT_ROOM_TYPES, ESSENTIAL_FURNISHINGS
} from './validate.mjs';
import { scoreDocument, PRIORITY_LABELS } from './score.mjs';

export const GENERATOR_VERSION = '1.1.0';
export const DEFAULT_GENERATOR_SEED = 'zhiju-public-v1';
export const BUDGET_MODES = Object.freeze(['soft', 'hard']);

export const CANDIDATE_PROFILES = Object.freeze([
  { key: 'balanced', label: '原案评估', title: '保留原布局', description: '不增删对象，作为公平比较的基线。' },
  { key: 'budget', label: '预算精简', title: '轻量配置', description: '优先撤下非核心软装与可选舒适设备；不主动移除照明、门锁和安防传感器。' },
  { key: 'comfort', label: '舒适升级', title: '光、空调与遮阳补齐', description: '只补齐缺失的中控、主要房间照明、起居空间空调和窗帘点位。' },
  { key: 'safety', label: '安全加固', title: '补齐启发式防护点位', description: '只补充缺失的烟雾/水浸/摄像头/人体存在点位，不替代专业消防与隐私评估。' }
]);

const SOFT_DECOR_TYPES = new Set(['rug', 'coffee_table', 'plant']);
const REMOVABLE_FURNITURE_TYPES = new Set(['rug', 'coffee_table', 'armchair', 'plant', 'dresser']);
const REMOVABLE_DEVICE_TYPES = new Set(['ac', 'curtain', 'hub', 'speaker', 'vacuum', 'socket', 'switch', 'light_strip']);
// 硬预算模式在上述“演示式精简”故意不够时继续削减的改善型家具；核心家具与关键设备永不由本策略移除。
const AUXILIARY_FURNITURE_TYPES = new Set(['tv_stand', 'sideboard', 'bookshelf', 'island', 'office_chair']);
const OPTIONAL_SENSOR_TYPES = new Set(['thermostat']);
export const HARD_BUDGET_PROTECTED_DEVICES = Object.freeze(['light', 'light_strip', 'lock', 'smoke', 'leak', 'camera', 'motion']);
export const HARD_BUDGET_RESERVE = Object.freeze({
  diningChairPerDiningRoom: 2,
  nightstandPerBedroom: 1,
  wardrobePerBedroom: 1,
  fridgePerKitchen: 1
});
const CAMERA_ROOM_TYPES = ['living', 'dining', 'entry', 'study', 'kitchen'];
const MOTION_ROOM_TYPES = ['living', 'dining', 'entry', 'study', 'bedroom'];
const HUB_ROOM_TYPES = ['living', 'entry', 'study', 'dining', 'bedroom', 'kitchen'];

const clone = value => JSON.parse(JSON.stringify(value));
const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function preferredRoom(doc, preferredTypes) {
  for (const type of preferredTypes) {
    const room = doc.rooms.find(candidate => candidate.type === type);
    if (room) return room;
  }
  return doc.rooms[0] || null;
}

function devicePoint(doc, room, type, rng) {
  const inset = Math.min(0.32, room.w * 0.2, room.h * 0.2);
  const anchors = {
    light: [0.5, 0.5], hub: [0.2, 0.8], ac: [0.34, 0.16], curtain: [0.66, 0.12],
    speaker: [0.78, 0.76], vacuum: [0.25, 0.3], camera: [0.84, 0.16],
    smoke: [0.86, 0.14], leak: [0.86, 0.86], motion: [0.2, 0.76],
    socket: [0.26, 0.26], switch: [0.74, 0.22], thermostat: [0.3, 0.68], lock: [0.5, 0.86]
  };
  const [fx0, fy0] = anchors[type] || [0.5, 0.5];
  let x = room.x + room.w / 2;
  let y = room.y + room.h / 2;
  for (let attempt = 0; attempt < 8; attempt++) {
    const spread = attempt === 0 ? 0.03 : 0.1 + attempt * 0.035;
    const fx = clamp(fx0 + (rng() - 0.5) * 2 * spread, 0, 1);
    const fy = clamp(fy0 + (rng() - 0.5) * 2 * spread, 0, 1);
    x = round2(clamp(room.x + fx * room.w, room.x + inset, room.x + room.w - inset));
    y = round2(clamp(room.y + fy * room.h, room.y + inset, room.y + room.h - inset));
    const clear = doc.devices.every(device => Math.hypot(device.x - x, device.y - y) >= 0.26);
    if (clear) break;
  }
  return { x, y };
}

function makeChanger(doc, profileKey, seedToken, baseName) {
  const rng = createRng(String(baseName) + ':' + profileKey);
  const ids = new Set([...doc.rooms, ...doc.items, ...doc.devices].map(object => object.id));
  let counter = 0;
  function nextId() {
    let id;
    do {
      counter += 1;
      id = 'gen-' + seedToken + '-' + profileKey + '-' + counter;
    } while (ids.has(id));
    ids.add(id);
    return id;
  }
  return {
    addDevice(type, room, reason) {
      const def = DEV_MAP[type];
      if (!def || !room) throw new Error('无法添加未知设备或缺失房间: ' + type);
      const point = devicePoint(doc, room, type, rng);
      const device = {
        id: nextId(), kind: 'device', type, name: def.name, icon: def.icon, color: def.color,
        price: def.price, x: point.x, y: point.y
      };
      doc.devices.push(device);
      return {
        action: 'add', objectKind: 'device', objectId: device.id, type, name: def.name,
        priceYuan: def.price, deltaYuan: def.price, roomId: room.id, reason
      };
    },
    removeItem(item, reason) {
      const index = doc.items.findIndex(candidate => candidate.id === item.id);
      if (index < 0) return null;
      doc.items.splice(index, 1);
      const priceYuan = furniturePrice(item);
      return {
        action: 'remove', objectKind: 'furniture', objectId: item.id, type: item.type,
        name: item.name || item.type, priceYuan, deltaYuan: -priceYuan,
        roomId: null, reason
      };
    },
    removeDevice(device, reason) {
      const index = doc.devices.findIndex(candidate => candidate.id === device.id);
      if (index < 0) return null;
      doc.devices.splice(index, 1);
      const priceYuan = devicePrice(device);
      return {
        action: 'remove', objectKind: 'device', objectId: device.id, type: device.type,
        name: device.name || device.type, priceYuan, deltaYuan: -priceYuan,
        roomId: null, reason
      };
    }
  };
}

function buildBudget(base, baseName, token) {
  const doc = clone(base);
  const changer = makeChanger(doc, 'budget', token, baseName);
  const changes = [];
  const budgetYuan = doc.brief.budgetYuan;
  let total = documentTotal(doc);
  const removeFurniture = item => {
    const change = changer.removeItem(item, '预算精简：撤下非核心软装或次要用具，保留核心功能家具。');
    if (change) changes.push(change);
  };
  const removeDevice = device => {
    const change = changer.removeDevice(device, '预算精简：暂缓非基础舒适设备，保留照明与安防类点位。');
    if (change) changes.push(change);
  };

  if (budgetYuan === null || total <= budgetYuan) {
    // 没有超支压力时也提供一个“轻量”选择，但只撤下纯软装，不动电子设备。
    const softDecor = doc.items.filter(item => SOFT_DECOR_TYPES.has(item.type))
      .sort((a, b) => furniturePrice(b) - furniturePrice(a) || a.id.localeCompare(b.id));
    for (const item of softDecor) {
      total -= furniturePrice(item);
      removeFurniture(item);
    }
    return { doc, changes };
  }

  const furniture = doc.items.filter(item => REMOVABLE_FURNITURE_TYPES.has(item.type))
    .sort((a, b) => furniturePrice(b) - furniturePrice(a) || a.id.localeCompare(b.id));
  for (const item of furniture) {
    if (total <= budgetYuan) break;
    total -= furniturePrice(item);
    removeFurniture(item);
  }
  const devices = doc.devices.filter(device => REMOVABLE_DEVICE_TYPES.has(device.type))
    .sort((a, b) => devicePrice(b) - devicePrice(a) || a.id.localeCompare(b.id));
  for (const device of devices) {
    if (total <= budgetYuan) break;
    total -= devicePrice(device);
    removeDevice(device);
  }
  return { doc, changes };
}

function roomForObject(doc, object) {
  return doc.rooms.find(room => insideRoom(room, object)) || null;
}

function countRoomFurniture(doc, room, types) {
  return doc.items.filter(item => types.includes(item.type) && insideRoom(room, item)).length;
}

/**
 * 硬预算的撤下边界：先保护“基本可用”（每个房间的核心功能家具）；
 * 再为真实居住保留合理的最低配置（每餐厅 2 把餐椅、每卧室 1 个床头柜）。
 * 衣柜、冰箱、洗衣机、卫浴/厨房/卧具等不在撤下池中。
 */
export function hardBudgetRemovalAllowed(doc, item) {
  if (!REMOVABLE_FURNITURE_TYPES.has(item.type) && item.type !== 'dining_chair'
    && item.type !== 'nightstand' && !AUXILIARY_FURNITURE_TYPES.has(item.type)) return false;
  const room = roomForObject(doc, item);
  if (!room) return true;
  for (const requirement of ESSENTIAL_FURNISHINGS[room.type] || []) {
    if (requirement.types.includes(item.type) && countRoomFurniture(doc, room, requirement.types) <= 1) return false;
  }
  if (room.type === 'dining' && item.type === 'dining_chair'
    && countRoomFurniture(doc, room, ['dining_chair']) <= HARD_BUDGET_RESERVE.diningChairPerDiningRoom) return false;
  if (room.type === 'bedroom' && item.type === 'nightstand'
    && countRoomFurniture(doc, room, ['nightstand']) <= HARD_BUDGET_RESERVE.nightstandPerBedroom) return false;
  return true;
}

function buildHardBudget(base, baseName, token, { exhaust = false } = {}) {
  const doc = clone(base);
  const changer = makeChanger(doc, 'budget', token, baseName);
  const changes = [];
  const budgetYuan = doc.brief.budgetYuan;
  let total = documentTotal(doc);
  const removeItem = (item, reason) => {
    const change = changer.removeItem(item, reason);
    if (change) { changes.push(change); total -= change.deltaYuan === 0 ? 0 : Math.abs(change.deltaYuan); }
  };
  const removeDevice = (device, reason) => {
    const change = changer.removeDevice(device, reason);
    if (change) { changes.push(change); total -= Math.abs(change.deltaYuan); }
  };
  const needsCut = () => exhaust || (budgetYuan !== null && total > budgetYuan);

  if (!needsCut()) {
    const softDecor = doc.items.filter(item => SOFT_DECOR_TYPES.has(item.type))
      .sort((a, b) => furniturePrice(b) - furniturePrice(a) || a.id.localeCompare(b.id));
    for (const item of softDecor) removeItem(item, '预算精简：撤下非核心纯软装，保留电子设备与基本家具。');
    return { doc, changes, totalYuan: total, feasible: true };
  }

  // 第一层：与阶段 3 的软预算精简同一顺序，但先检查会不会撤掉最后一组客厅座椅等核心配置。
  const furniture = doc.items.filter(item => REMOVABLE_FURNITURE_TYPES.has(item.type) && hardBudgetRemovalAllowed(doc, item))
    .sort((a, b) => furniturePrice(b) - furniturePrice(a) || a.id.localeCompare(b.id));
  for (const item of furniture) {
    if (!needsCut()) break;
    removeItem(item, '预算精简：撤下非核心软装或次要用具，保留核心功能家具。');
  }
  const devices = doc.devices.filter(device => REMOVABLE_DEVICE_TYPES.has(device.type))
    .sort((a, b) => devicePrice(b) - devicePrice(a) || a.id.localeCompare(b.id));
  for (const device of devices) {
    if (!needsCut()) break;
    removeDevice(device, '预算精简：暂缓非基础舒适设备，保留照明、门锁与安防类点位。');
  }

  // 第二层：仍超支时，才动可选环境传感器与改善型家具；始终不碰保护设备。
  if (needsCut()) {
    const optionalSensors = doc.devices.filter(device => OPTIONAL_SENSOR_TYPES.has(device.type))
      .sort((a, b) => devicePrice(b) - devicePrice(a) || a.id.localeCompare(b.id));
    for (const device of optionalSensors) {
      if (!needsCut()) break;
      removeDevice(device, '硬预算：暂缓非必要环境传感器，保留照明、门锁和安防设备点位。');
    }
  }
  if (needsCut()) {
    const deeperFurniture = doc.items.filter(item => {
      return item.type === 'dining_chair' || item.type === 'nightstand' || AUXILIARY_FURNITURE_TYPES.has(item.type);
    }).sort((a, b) => furniturePrice(b) - furniturePrice(a) || a.id.localeCompare(b.id));
    for (const item of deeperFurniture) {
      if (!needsCut()) break;
      // 必须逐件重新计数：同一房间的两把餐椅/两个床头柜不能因为初始快照都合格而一起撤掉。
      if (!hardBudgetRemovalAllowed(doc, item)) continue;
      const reason = AUXILIARY_FURNITURE_TYPES.has(item.type)
        ? '硬预算：继续撤下改善型家具，保留每房核心功能家具。'
        : (item.type === 'dining_chair'
          ? '硬预算：每餐厅保留至少 ' + HARD_BUDGET_RESERVE.diningChairPerDiningRoom + ' 把餐椅，仅撤下超出配置。'
          : '硬预算：每卧室保留至少 ' + HARD_BUDGET_RESERVE.nightstandPerBedroom + ' 个床头柜，仅撤下超出配置。');
      removeItem(item, reason);
    }
  }
  return { doc, changes, totalYuan: total, feasible: budgetYuan === null || total <= budgetYuan };
}

/** 硬预算策略下可达到的最低目录总价（不声称是数学全局最优；仅按公开的保护/撤下次序穷尽可撤项）。 */
function policyFloorYuan(base, baseName, token) {
  return buildHardBudget(base, baseName, token, { exhaust: true }).totalYuan;
}

function buildComfort(base, baseName, token) {
  const doc = clone(base);
  const changer = makeChanger(doc, 'comfort', token, baseName);
  const changes = [];
  if (!hasDevice(doc, 'hub')) {
    changes.push(changer.addDevice('hub', preferredRoom(doc, HUB_ROOM_TYPES),
      '舒适升级：补齐统一交互入口（对应舒适评分“中控入口”）。'));
  }
  for (const room of doc.rooms) {
    if (LIGHT_ROOM_TYPES.includes(room.type) && devicesInRoom(doc, room, 'light').length === 0) {
      changes.push(changer.addDevice('light', room, '舒适升级：补齐主要房间照明覆盖（对应 S-LIGHT-01）。'));
    }
    if (COMFORT_ROOM_TYPES.includes(room.type) && devicesInRoom(doc, room, 'ac').length === 0) {
      changes.push(changer.addDevice('ac', room, '舒适升级：补齐起居空间空调覆盖（对应 S-CONF-01）。'));
    }
    if (COMFORT_ROOM_TYPES.includes(room.type) && devicesInRoom(doc, room, 'curtain').length === 0) {
      changes.push(changer.addDevice('curtain', room, '舒适升级：补齐起居空间窗帘电机覆盖（对应 S-CONF-02）。'));
    }
  }
  return { doc, changes };
}

function buildSafety(base, baseName, token) {
  const doc = clone(base);
  const changer = makeChanger(doc, 'safety', token, baseName);
  const changes = [];
  for (const room of doc.rooms) {
    if (room.type === 'kitchen') {
      if (devicesInRoom(doc, room, 'smoke').length === 0) {
        changes.push(changer.addDevice('smoke', room, '安全加固：补齐厨房烟雾报警器点位（对应 S-SAFE-01）。'));
      }
      if (devicesInRoom(doc, room, 'leak').length === 0) {
        changes.push(changer.addDevice('leak', room, '安全加固：补齐厨房水浸传感器点位（对应 S-SAFE-02）。'));
      }
    }
    if (room.type === 'bath' && devicesInRoom(doc, room, 'leak').length === 0) {
      changes.push(changer.addDevice('leak', room, '安全加固：补齐卫生间水浸传感器点位（对应 S-SAFE-03）。'));
    }
  }
  if (!hasDevice(doc, 'camera')) {
    changes.push(changer.addDevice('camera', preferredRoom(doc, CAMERA_ROOM_TYPES),
      '安全加固：补齐全屋摄像头覆盖；实际安装请尊重隐私（对应 S-SAFE-04）。'));
  }
  if (!hasDevice(doc, 'motion')) {
    changes.push(changer.addDevice('motion', preferredRoom(doc, MOTION_ROOM_TYPES),
      '安全加固：补齐人体存在感知覆盖（对应 S-SAFE-05）。'));
  }
  return { doc, changes };
}

function candidateSummary(candidate) {
  if (candidate.changes.length === 0) return '未改动，保留原布局。';
  const added = candidate.changes.filter(change => change.action === 'add').length;
  const removed = candidate.changes.filter(change => change.action === 'remove').length;
  const parts = [];
  if (added) parts.push('新增 ' + added + ' 个设备点位');
  if (removed) parts.push('撤下 ' + removed + ' 件非核心对象');
  return parts.join('，') + '。';
}

/**
 * 确定性多候选入口。
 * @returns {{ok:boolean,status:string,generatorVersion:string,seed:*,seedToken:string,priority?:string,priorityLabel?:string,budgetYuan?:number|null,candidates?:Array,excluded?:string[],errors?:string[],reason?:string}}
 */
export function generateCandidates(input, options = {}) {
  const seed = options.seed ?? DEFAULT_GENERATOR_SEED;
  const seedToken = hashSeed(seed).toString(36).slice(0, 8);
  const budgetMode = options.budgetMode ?? 'soft';
  if (!BUDGET_MODES.includes(budgetMode)) {
    return {
      ok: false, status: 'invalid-options', generatorVersion: GENERATOR_VERSION,
      seed, seedToken, budgetMode: String(budgetMode), candidates: [], excluded: [],
      errors: ['budgetMode 必须为 soft 或 hard。'],
      reason: '无法识别预算策略；硬预算模式必须显式指定 budgetMode="hard"。'
    };
  }
  // 候选入口也属于导入/API 边界：undefined、循环引用或 BigInt 不能把异常
  // 抛到界面事件里。先验证原值，不能让 JSON 往返把 Infinity/NaN 洗成 null
  // （null 恰是“未设预算”的合法值）；通过后再用纯 JSON 快照隔离调用方。
  let normalized;
  try {
    normalized = validateDocumentV2(input);
    if (normalized.ok) normalized = validateDocumentV2(clone(input));
  } catch (error) {
    return {
      ok: false, status: 'invalid-input', generatorVersion: GENERATOR_VERSION,
      seed, seedToken, budgetMode, candidates: [], errors: ['输入必须可序列化为 JSON：' + (error?.message || String(error))],
      reason: '输入无法序列化为 JSON，未生成候选。'
    };
  }
  if (!normalized.ok) {
    return {
      ok: false, status: 'invalid-input', generatorVersion: GENERATOR_VERSION,
      seed, seedToken, budgetMode, candidates: [], errors: normalized.errors,
      reason: '输入不符合 schemaVersion 2，未生成候选。'
    };
  }
  const base = normalized.value;
  if (base.rooms.length === 0) {
    return {
      ok: false, status: 'no-rooms', generatorVersion: GENERATOR_VERSION,
      seed, seedToken, priority: base.brief.priority, priorityLabel: PRIORITY_LABELS[base.brief.priority],
      budgetYuan: base.brief.budgetYuan, budgetMode, candidates: [], excluded: [],
      reason: '当前没有房间，无法评估布局或生成有意义的候选；请先绘制或载入示例。'
    };
  }
  const originalValidation = validateDocument(base);
  if (!originalValidation.feasible) {
    return {
      ok: false, status: 'infeasible-input', generatorVersion: GENERATOR_VERSION,
      seed, seedToken, priority: base.brief.priority, priorityLabel: PRIORITY_LABELS[base.brief.priority],
      budgetYuan: base.brief.budgetYuan, budgetMode, candidates: [], excluded: [],
      issues: originalValidation.issues.filter(issue => issue.severity === 'error'),
      reason: '当前方案存在 ' + originalValidation.counts.error + ' 个硬几何冲突；本生成器不伪造可行布局，请先修复错误再生成。'
    };
  }

  const baseScore = scoreDocument(base, { validation: originalValidation });
  const baseTotal = documentTotal(base);
  const baseSignature = JSON.stringify(base);
  const candidates = [];
  const excluded = [];
  const hard = budgetMode === 'hard';
  const enforceBudget = hard && base.brief.budgetYuan !== null;
  const floorYuan = hard ? policyFloorYuan(base, seed, seedToken) : null;
  let budgetPolicy = null;
  if (hard) {
    budgetPolicy = {
      mode: 'hard', enforced: enforceBudget, budgetYuan: base.brief.budgetYuan,
      floorYuan, floorGapYuan: enforceBudget ? Math.max(0, floorYuan - base.brief.budgetYuan) : 0,
      protectedDeviceTypes: [...HARD_BUDGET_PROTECTED_DEVICES],
      reserve: { ...HARD_BUDGET_RESERVE },
      statement: enforceBudget
        ? '硬预算：所有列入推荐的候选必须不超过目标预算；先保护核心功能家具、照明、门锁与安防设备。'
        : '未设置目标预算：硬预算约束不启用，保留全部可比较候选，预算已花金额仅作参考。'
    };
  }
  for (const profile of CANDIDATE_PROFILES) {
    let doc;
    let changes;
    try {
      if (profile.key === 'balanced') {
        doc = clone(base);
        changes = [];
      } else if (profile.key === 'budget') {
        ({ doc, changes } = hard ? buildHardBudget(base, seed, seedToken) : buildBudget(base, seed, seedToken));
      } else if (profile.key === 'comfort') {
        ({ doc, changes } = buildComfort(base, seed, seedToken));
      } else {
        ({ doc, changes } = buildSafety(base, seed, seedToken));
      }
    } catch (error) {
      excluded.push({ profile: profile.key, reason: '生成时跳过：' + (error?.message || String(error)) });
      continue;
    }
    const revalidated = validateDocumentV2(doc);
    if (!revalidated.ok) {
      excluded.push({ profile: profile.key, reason: '生成结果未通过 schema：' + revalidated.errors[0] });
      continue;
    }
    const canonical = revalidated.value;
    if (JSON.stringify(canonical) === baseSignature && profile.key !== 'balanced') {
      excluded.push({ profile: profile.key, reason: '该方案没有可改进项，与原案相同，已去重。' });
      continue;
    }
    const validation = validateDocument(canonical);
    if (!validation.feasible) {
      excluded.push({ profile: profile.key, reason: '生成结果存在硬约束冲突，已排除。' });
      continue;
    }
    const evaluation = scoreDocument(canonical, { validation });
    const total = documentTotal(canonical);
    if (enforceBudget && total > base.brief.budgetYuan) {
      const overYuan = total - base.brief.budgetYuan;
      excluded.push({
        profile: profile.key, code: 'over-budget', totalYuan: total,
        budgetYuan: base.brief.budgetYuan, overYuan,
        reason: profile.key === 'budget'
          ? `硬预算：按保护规则穷尽可撤项后最低可至 ¥${floorYuan}，较目标预算 ¥${base.brief.budgetYuan} 仍高出 ¥${overYuan}，因此不把该配置包装成可行推荐。`
          : `硬预算：该候选合计 ¥${total}，较目标预算 ¥${base.brief.budgetYuan} 高出 ¥${overYuan}，未列入可行推荐。`
      });
      continue;
    }
    const candidate = {
      id: 'cand-' + seedToken + '-' + profile.key,
      profile: profile.key,
      profileLabel: profile.label,
      title: profile.title,
      description: profile.description,
      document: canonical,
      changes,
      summary: '',
      feasible: true,
      validation,
      evaluation,
      totalYuan: total,
      deltaYuan: total - baseTotal,
      withinBudget: canonical.brief.budgetYuan === null ? null : total <= canonical.brief.budgetYuan,
      scoreDeltaFromBase: evaluation.score === null || baseScore.score === null ? null : round2(evaluation.score - baseScore.score)
    };
    candidate.summary = candidateSummary(candidate);
    candidates.push(candidate);
  }

  candidates.sort((a, b) => {
    const sa = a.evaluation.score ?? -1, sb = b.evaluation.score ?? -1;
    if (sb !== sa) return sb - sa;
    if (a.totalYuan !== b.totalYuan) return a.totalYuan - b.totalYuan;
    return CANDIDATE_PROFILES.findIndex(profile => profile.key === a.profile)
      - CANDIDATE_PROFILES.findIndex(profile => profile.key === b.profile);
  });
  candidates.forEach((candidate, index) => { candidate.rank = index + 1; });
  const budgetInfeasible = enforceBudget && candidates.length === 0;
  const noFeasibleReason = budgetInfeasible
    ? `目标预算 ¥${base.brief.budgetYuan} 下无可行候选：按当前硬预算保护规则，最低可至 ¥${floorYuan}，较目标预算仍高出 ¥${Math.max(0, floorYuan - base.brief.budgetYuan)}。请提高预算或手动调整配置后重新评估。`
    : (excluded[0]?.reason || '没有形成可比较的可行候选。');
  return {
    ok: candidates.length > 0,
    status: candidates.length > 0 ? 'ok' : (budgetInfeasible ? 'budget-infeasible' : 'no-feasible-candidates'),
    generatorVersion: GENERATOR_VERSION,
    budgetMode,
    seed, seedToken,
    priority: base.brief.priority, priorityLabel: PRIORITY_LABELS[base.brief.priority],
    budgetYuan: base.brief.budgetYuan,
    base: { totalYuan: baseTotal, evaluation: baseScore },
    budgetPolicy, candidates, excluded,
    reason: candidates.length > 0 ? null : noFeasibleReason
  };
}
