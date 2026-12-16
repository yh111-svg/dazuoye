// 透明评分卡：公开权重 → 归一化 → 只对可测维度加权求和，结果强制落在 0–100。
// 硬约束来自 validateDocument；预算不足或评分高低都不会把硬错误变成可行。
import {
  validateDocument, documentTotal, roomOccupancy, devicesInRoom, hasDevice,
  ESSENTIAL_FURNISHINGS, LIGHT_ROOM_TYPES, COMFORT_ROOM_TYPES, CLEARANCE_ROOM_TYPES
} from './validate.mjs';

export const SCORECARD_VERSION = '1.0.0';

export const PRIORITY_LABELS = Object.freeze({
  balanced: '均衡',
  budget: '预算优先',
  comfort: '舒适优先',
  safety: '安全优先'
});

export const DIMENSION_DEFINITIONS = Object.freeze({
  budgetFit: { label: '预算适配', description: '总价越省越高；预算内线性递减至预算点的 50，超预算后按预算/总价反比衰减，始终保留“更便宜更高分”的方向。' },
  comfort: { label: '舒适覆盖', description: '核心家具、照明、空调、窗帘、中控五个可测覆盖率的加权平均。' },
  safety: { label: '安全覆盖', description: '五项启发式防护点位的覆盖率；并非第三方安全认证。' },
  spatial: { label: '空间净空', description: '主要活动房间平均自由面积比例；非实际通道宽度。' }
});

/** 每行原始权重之和必须为 100；评分时对已评估维度再做归一化。 */
export const PRIORITY_WEIGHTS = Object.freeze({
  balanced: Object.freeze({ budgetFit: 25, comfort: 30, safety: 25, spatial: 20 }),
  budget: Object.freeze({ budgetFit: 85, comfort: 4, safety: 4, spatial: 7 }),
  comfort: Object.freeze({ budgetFit: 10, comfort: 50, safety: 15, spatial: 25 }),
  safety: Object.freeze({ budgetFit: 10, comfort: 20, safety: 45, spatial: 25 })
});

export const COMFORT_COMPONENTS = Object.freeze([
  { key: 'furnishing', label: '核心家具覆盖', weight: 35 },
  { key: 'lighting', label: '主要房间照明覆盖', weight: 25 },
  { key: 'climate', label: '起居空间空调覆盖', weight: 20 },
  { key: 'shading', label: '起居空间窗帘覆盖', weight: 15 },
  { key: 'hub', label: '中控入口', weight: 5 }
]);

export const SAFETY_CHECK_LABELS = Object.freeze({
  kitchenSmoke: '厨房烟雾报警器',
  kitchenLeak: '厨房水浸传感器',
  bathLeak: '卫生间水浸传感器',
  camera: '全屋摄像头',
  motion: '全屋人体存在传感器'
});

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round = (value, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
};

function coverage(parts) {
  const required = parts.length;
  if (required === 0) return null;
  const passed = parts.filter(part => part.passed).length;
  return round(100 * passed / required, 2);
}

export function comfortDetails(doc) {
  const rooms = doc.rooms;
  if (rooms.length === 0) {
    return COMFORT_COMPONENTS.map(component => ({
      ...component, evaluated: false, score: null, passed: 0, total: 0, items: []
    }));
  }

  const furnishingItems = [];
  for (const room of rooms) {
    for (const requirement of ESSENTIAL_FURNISHINGS[room.type] || []) {
      furnishingItems.push({
        id: room.id + ':' + requirement.key,
        roomId: room.id,
        label: (room.name || room.id) + ' · ' + requirement.label,
        passed: doc.items.some(item => requirement.types.includes(item.type)
          && item.x >= room.x - 1e-9 && item.x <= room.x + room.w + 1e-9
          && item.y >= room.y - 1e-9 && item.y <= room.y + room.h + 1e-9)
      });
    }
  }
  const lightingItems = rooms.filter(room => LIGHT_ROOM_TYPES.includes(room.type)).map(room => ({
    id: room.id, label: (room.name || room.id) + ' · 智能吸顶灯',
    passed: devicesInRoom(doc, room, 'light').length > 0
  }));
  const climateItems = rooms.filter(room => COMFORT_ROOM_TYPES.includes(room.type)).map(room => ({
    id: room.id, label: (room.name || room.id) + ' · 空调',
    passed: devicesInRoom(doc, room, 'ac').length > 0
  }));
  const shadingItems = rooms.filter(room => COMFORT_ROOM_TYPES.includes(room.type)).map(room => ({
    id: room.id, label: (room.name || room.id) + ' · 窗帘电机',
    passed: devicesInRoom(doc, room, 'curtain').length > 0
  }));
  const hubPassed = hasDevice(doc, 'hub');
  const raw = {
    furnishing: furnishingItems,
    lighting: lightingItems,
    climate: climateItems,
    shading: shadingItems,
    hub: [{ id: 'global:hub', label: '全屋 · 智能中控屏', passed: hubPassed }]
  };
  return COMFORT_COMPONENTS.map(component => {
    const items = raw[component.key];
    const score = coverage(items);
    return {
      ...component, evaluated: score !== null, score,
      passed: items.filter(item => item.passed).length, total: items.length, items
    };
  });
}

export function safetyDetails(doc) {
  const checks = [];
  for (const room of doc.rooms) {
    if (room.type === 'kitchen') {
      checks.push({ id: room.id + ':smoke', roomId: room.id, key: 'kitchenSmoke',
        label: (room.name || room.id) + ' · 烟雾报警器', passed: devicesInRoom(doc, room, 'smoke').length > 0 });
      checks.push({ id: room.id + ':leak', roomId: room.id, key: 'kitchenLeak',
        label: (room.name || room.id) + ' · 水浸传感器', passed: devicesInRoom(doc, room, 'leak').length > 0 });
    }
    if (room.type === 'bath') {
      checks.push({ id: room.id + ':leak', roomId: room.id, key: 'bathLeak',
        label: (room.name || room.id) + ' · 水浸传感器', passed: devicesInRoom(doc, room, 'leak').length > 0 });
    }
  }
  checks.push({ id: 'global:camera', roomId: null, key: 'camera',
    label: '全屋 · 智能摄像头', passed: hasDevice(doc, 'camera') });
  checks.push({ id: 'global:motion', roomId: null, key: 'motion',
    label: '全屋 · 人体存在传感器', passed: hasDevice(doc, 'motion') });
  return checks;
}

export function spatialDetails(doc) {
  const rooms = doc.rooms.filter(room => CLEARANCE_ROOM_TYPES.includes(room.type)).map(room => {
    const occupancy = roomOccupancy(doc, room);
    return {
      roomId: room.id,
      label: room.name || room.id,
      occupancy: round(occupancy.ratio, 4),
      freeRatio: round(1 - occupancy.ratio, 4),
      score: round(100 * clamp(1 - occupancy.ratio, 0, 1), 2)
    };
  });
  if (rooms.length === 0) return { score: null, rooms };
  return { score: round(rooms.reduce((sum, room) => sum + room.score, 0) / rooms.length, 2), rooms };
}

export function budgetFitScore(totalYuan, budgetYuan) {
  if (budgetYuan === null || budgetYuan === undefined) return null;
  if (budgetYuan === 0) return totalYuan === 0 ? 100 : 0;
  if (totalYuan <= budgetYuan) return round(clamp(100 - 50 * totalYuan / budgetYuan, 0, 100), 2);
  return round(50 * budgetYuan / totalYuan, 2);
}

/**
 * 对一个规范 v2 文档评分。priority 只能取四键之一；不存在或非法由调用方先用 schema 校验。
 * 返回维度分、原始权重、归一权重、贡献分、总分的可审计明细。
 */
export function scoreDocument(doc, options = {}) {
  const priority = options.priority ?? doc?.brief?.priority ?? 'balanced';
  const rawWeights = PRIORITY_WEIGHTS[priority];
  if (!rawWeights) throw new Error('未知评分偏好: ' + priority);
  const budgetYuan = options.budgetYuan !== undefined ? options.budgetYuan : (doc?.brief?.budgetYuan ?? null);
  const validation = options.validation || validateDocument(doc);
  const totalYuan = documentTotal(doc);
  const budgetScore = budgetFitScore(totalYuan, budgetYuan);
  const comfortParts = comfortDetails(doc);
  const comfortApplicable = comfortParts.filter(part => part.evaluated);
  const comfortWeight = comfortApplicable.reduce((sum, part) => sum + part.weight, 0);
  const comfortScore = comfortApplicable.length && doc.rooms.length
    ? round(comfortApplicable.reduce((sum, part) => sum + part.score * part.weight, 0) / comfortWeight, 2)
    : null;
  const safetyChecks = safetyDetails(doc);
  const safetyPassed = safetyChecks.filter(check => check.passed).length;
  const safetyScore = round(100 * safetyPassed / safetyChecks.length, 2);
  const spatial = spatialDetails(doc);

  const scores = {
    budgetFit: budgetScore,
    comfort: comfortScore,
    safety: safetyScore,
    spatial: spatial.score
  };
  const active = Object.keys(rawWeights).filter(key => rawWeights[key] > 0 && scores[key] !== null);
  const activeWeight = active.reduce((sum, key) => sum + rawWeights[key], 0);
  const dimensions = {};
  for (const key of Object.keys(rawWeights)) {
    const score = scores[key];
    const evaluated = score !== null;
    const normalizedWeight = evaluated && activeWeight > 0 ? rawWeights[key] / activeWeight : 0;
    let detail = {};
    if (key === 'budgetFit') {
      detail = {
        totalYuan, budgetYuan,
        deltaYuan: budgetYuan === null ? null : budgetYuan - totalYuan,
        withinBudget: budgetYuan === null ? null : totalYuan <= budgetYuan,
        formula: budgetYuan === null ? '未设置目标预算：不评估、不参与归一化'
          : budgetYuan === 0 ? '预算为 0：总价为 0 得 100，否则 0'
            : totalYuan <= budgetYuan ? '预算内：100 − 50 × 总价 ÷ 预算'
              : '超预算：50 × 预算 ÷ 总价'
      };
    } else if (key === 'comfort') {
      detail = { components: comfortParts, activeComponentWeight: comfortWeight };
    } else if (key === 'safety') {
      detail = { checks: safetyChecks, passed: safetyPassed, total: safetyChecks.length };
    } else if (key === 'spatial') {
      detail = { rooms: spatial.rooms };
    }
    dimensions[key] = {
      key,
      label: DIMENSION_DEFINITIONS[key].label,
      description: DIMENSION_DEFINITIONS[key].description,
      rawWeight: rawWeights[key],
      evaluated,
      score,
      normalizedWeight,
      contribution: evaluated && activeWeight > 0 ? round(score * normalizedWeight, 2) : 0,
      detail
    };
  }

  const weighted = Object.values(dimensions).filter(d => d.evaluated && d.normalizedWeight > 0);
  const totalScore = weighted.length
    ? round(weighted.reduce((sum, d) => sum + d.score * d.normalizedWeight, 0), 2)
    : null;
  return {
    scorecardVersion: SCORECARD_VERSION,
    priority,
    priorityLabel: PRIORITY_LABELS[priority],
    budgetYuan,
    totalYuan,
    feasible: validation.feasible,
    hardErrorCount: validation.counts.error,
    warningCount: validation.counts.warning,
    dimensions,
    activeWeightSum: activeWeight,
    excludedDimensions: Object.keys(rawWeights).filter(key => scores[key] === null),
    score: totalScore
  };
}
