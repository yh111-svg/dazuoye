// 纯规则引擎：validateDocument(document) 不修改输入，不依赖浏览器、随机数或时间。
import { aabbOf } from './geometry.mjs';
import { FURN_MAP, DEV_MAP } from './catalog.mjs';
import { RULES_VERSION, RULES } from './rules.mjs';

const EPS = 1e-9;
export const OVERLAP_TOLERANCE = 0.02;
export const BOUNDARY_TOLERANCE = 0.02;
export const CLEARANCE_LIMIT = 0.58;

export const ESSENTIAL_FURNISHINGS = Object.freeze({
  living: [{ key: 'seating', label: '客厅休闲座椅（三人沙发或单人沙发）', types: ['sofa', 'armchair'] }],
  dining: [{ key: 'table', label: '餐桌', types: ['dining_table'] }],
  bedroom: [{ key: 'bed', label: '卧室床具（双人床或单人床）', types: ['bed_double', 'bed_single'] }],
  kitchen: [{ key: 'cabinet', label: '厨房橱柜台面', types: ['kitchen_cabinet'] }],
  bath: [
    { key: 'toilet', label: '卫生间马桶', types: ['toilet'] },
    { key: 'basin', label: '卫生间洗手台', types: ['basin'] }
  ],
  study: [{ key: 'desk', label: '书房书桌', types: ['desk'] }]
});
export const LIGHT_ROOM_TYPES = Object.freeze(['living', 'bedroom', 'dining', 'kitchen', 'bath', 'study']);
export const COMFORT_ROOM_TYPES = Object.freeze(['living', 'bedroom']);
export const CLEARANCE_ROOM_TYPES = Object.freeze(['living', 'bedroom', 'dining', 'study']);
export const WET_ROOM_TYPES = Object.freeze(['kitchen', 'bath']);

const FALLBACK_FURN = { name: '家具', price: 0 };
const FALLBACK_DEV = { name: '设备', price: 0 };

export function insideRoom(room, point) {
  return point.x >= room.x - EPS && point.x <= room.x + room.w + EPS
    && point.y >= room.y - EPS && point.y <= room.y + room.h + EPS;
}

export function aabbInsideRoom(item, room, tolerance = BOUNDARY_TOLERANCE) {
  const b = aabbOf(item);
  return b.x >= room.x - tolerance - EPS && b.y >= room.y - tolerance - EPS
    && b.x + b.w <= room.x + room.w + tolerance + EPS
    && b.y + b.d <= room.y + room.h + tolerance + EPS;
}

export function axisOverlap(a, b) {
  const aDepth = a.d ?? a.h ?? 0;
  const bDepth = b.d ?? b.h ?? 0;
  return {
    x: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)),
    y: Math.max(0, Math.min(a.y + aDepth, b.y + bDepth) - Math.max(a.y, b.y))
  };
}

export function furnitureOverlapDepth(a, b) {
  return axisOverlap(aabbOf(a), aabbOf(b));
}

/** 保守占地代理：仅统计非 flat 家具 AABB 与房间的交集，旋转外包盒可能高估。 */
export function roomOccupancy(doc, room) {
  let occupied = 0;
  for (const item of doc.items) {
    if (item.flat) continue;
    const b = aabbOf(item);
    const ow = Math.max(0, Math.min(b.x + b.w, room.x + room.w) - Math.max(b.x, room.x));
    const od = Math.max(0, Math.min(b.y + b.d, room.y + room.h) - Math.max(b.y, room.y));
    occupied += ow * od;
  }
  const area = room.w * room.h;
  return { occupied: round(occupied), area: round(area), ratio: area > 0 ? occupied / area : 0 };
}

export function devicesInRoom(doc, room, type = null) {
  return doc.devices.filter(device => insideRoom(room, device) && (type === null || device.type === type));
}

export function hasDevice(doc, type) {
  return doc.devices.some(device => device.type === type);
}

export function furniturePrice(item) {
  const price = Number.isFinite(item?.price) ? item.price : (FURN_MAP[item?.type] || FALLBACK_FURN).price;
  return Number.isFinite(price) ? price : 0;
}

export function devicePrice(device) {
  const price = Number.isFinite(device?.price) ? device.price : (DEV_MAP[device?.type] || FALLBACK_DEV).price;
  return Number.isFinite(price) ? price : 0;
}

export function documentTotal(doc) {
  return doc.items.reduce((sum, item) => sum + furniturePrice(item), 0)
    + doc.devices.reduce((sum, device) => sum + devicePrice(device), 0);
}

function round(value, digits = 4) {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function roomName(room) {
  return room.name || room.id;
}

function objectName(object, fallback) {
  return object.name || fallback;
}

function pushIssue(list, ruleId, objectIds, suffix, message, suggestion, observed = null) {
  const rule = RULES[ruleId];
  if (!rule) throw new Error('未知规则: ' + ruleId);
  const stableSuffix = suffix || objectIds.join('+') || 'global';
  list.push({
    id: ruleId + ':' + stableSuffix,
    ruleId,
    severity: rule.severity,
    group: rule.group,
    title: rule.title,
    message,
    suggestion,
    objectIds: [...objectIds],
    observed
  });
}

/**
 * @typedef {Object} ValidationIssue
 * @property {string} id 稳定且在本快照内唯一
 * @property {string} ruleId 对应 rules.mjs
 * @property {'error'|'warning'} severity
 * @property {string} group
 * @property {string} title
 * @property {string} message
 * @property {string} suggestion
 * @property {string[]} objectIds 真实对象 ID；空数组表示全屋性提示
 * @property {Object|null} observed 仅保存本次实测的有限数值
 */

/**
 * 对符合 v2 形状的文档执行规则；不负责 schema 类型校验且不抛异常给 UI。
 * 返回的 issues 按硬错误优先、规则编号、对象 ID 稳定排序。
 */
export function validateDocument(doc) {
  const rooms = Array.isArray(doc?.rooms) ? doc.rooms : [];
  const items = Array.isArray(doc?.items) ? doc.items : [];
  const devices = Array.isArray(doc?.devices) ? doc.devices : [];
  const issues = [];

  // H-GEO-01：房间重叠。
  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      const a = rooms[i], b = rooms[j];
      const depth = axisOverlap(a, b);
      if (depth.x > OVERLAP_TOLERANCE + EPS && depth.y > OVERLAP_TOLERANCE + EPS) {
        const ids = [a.id, b.id].sort();
        pushIssue(issues, 'H-GEO-01', ids, ids.join('+'),
          `房间「${roomName(a)}」与「${roomName(b)}」重叠（X ${depth.x.toFixed(2)} m，Y ${depth.y.toFixed(2)} m）。`,
          '调整其中一个房间的位置或尺寸，使两个房间不再实质重叠。',
          { overlapX: round(depth.x, 3), overlapY: round(depth.y, 3) });
      }
    }
  }

  // H-GEO-02：家具边界（旋转后 AABB）。
  for (const item of items) {
    if (!rooms.some(room => aabbInsideRoom(item, room))) {
      pushIssue(issues, 'H-GEO-02', [item.id], item.id,
        `家具「${objectName(item, item.type)}」的旋转外包盒超出所有房间边界。`,
        '将家具移入房间内或缩小尺寸；旋转家具按旋转后的外包盒判定。',
        { x: round(item.x, 3), y: round(item.y, 3), rotation: round(item.rot || 0, 2) });
    }
  }

  // H-GEO-03：设备点位边界。
  for (const device of devices) {
    if (!rooms.some(room => insideRoom(room, device))) {
      pushIssue(issues, 'H-GEO-03', [device.id], device.id,
        `设备「${objectName(device, device.type)}」不在任何房间内。`,
        '将设备点位拖入或添加到目标房间内。',
        { x: round(device.x, 3), y: round(device.y, 3) });
    }
  }

  // H-GEO-04：实体家具旋转外包盒重叠。
  const solid = items.filter(item => !item.flat);
  for (let i = 0; i < solid.length; i++) {
    for (let j = i + 1; j < solid.length; j++) {
      const depth = furnitureOverlapDepth(solid[i], solid[j]);
      if (depth.x > OVERLAP_TOLERANCE + EPS && depth.y > OVERLAP_TOLERANCE + EPS) {
        const ids = [solid[i].id, solid[j].id].sort();
        pushIssue(issues, 'H-GEO-04', ids, ids.join('+'),
          `家具「${objectName(solid[i], solid[i].type)}」与「${objectName(solid[j], solid[j].type)}」实质重叠（X ${depth.x.toFixed(2)} m，Y ${depth.y.toFixed(2)} m）。`,
          '移动或旋转其中一件家具，使旋转外包盒之间至少留出 0.02 m 容差。',
          { overlapX: round(depth.x, 3), overlapY: round(depth.y, 3) });
      }
    }
  }

  // 软规则：逐房间功能、照明、空调、窗帘、湿区建议。
  for (const room of rooms) {
    for (const requirement of ESSENTIAL_FURNISHINGS[room.type] || []) {
      const satisfied = items.some(item => insideRoom(room, item) && requirement.types.includes(item.type));
      if (!satisfied) {
        pushIssue(issues, 'S-FURN-01', [room.id], room.id + ':' + requirement.key,
          `「${roomName(room)}」缺少核心家具：${requirement.label}。`,
          `可手工添加或从左侧目录放置${requirement.label}；原型自动布局仅供参考。`);
      }
    }

    if (CLEARANCE_ROOM_TYPES.includes(room.type)) {
      const occupancy = roomOccupancy(doc, room);
      if (occupancy.ratio > CLEARANCE_LIMIT + EPS) {
        pushIssue(issues, 'S-CLEAR-01', [room.id], room.id,
          `「${roomName(room)}」非 flat 家具外包盒占房间面积 ${(occupancy.ratio * 100).toFixed(1)}%，高于 ${(CLEARANCE_LIMIT * 100).toFixed(0)}% 提示线。`,
          '考虑减少非必要家具或调整尺寸，为走动与开门留出空间；此数值不是实测通道宽度。',
          { occupancy: round(occupancy.ratio, 4), threshold: CLEARANCE_LIMIT });
      }
    }

    if (WET_ROOM_TYPES.includes(room.type)) {
      const rugs = items.filter(item => item.flat && item.type === 'rug' && insideRoom(room, item));
      for (const rug of rugs) {
        pushIssue(issues, 'S-WET-01', [rug.id, room.id], rug.id + '+' + room.id,
          `「${roomName(room)}」内放置了「${objectName(rug, '地毯')}」，湿区织物易受潮。`,
          '建议将地毯移出厨房/卫生间；若确需防滑垫，请在后续版本记录专用材质。');
      }
    }

    if (LIGHT_ROOM_TYPES.includes(room.type) && devicesInRoom(doc, room, 'light').length === 0) {
      pushIssue(issues, 'S-LIGHT-01', [room.id], room.id,
        `「${roomName(room)}」未发现智能吸顶灯点位。`,
        '可在房间内添加智能吸顶灯；照度与色温仍需专业照明设计。');
    }
    if (COMFORT_ROOM_TYPES.includes(room.type) && devicesInRoom(doc, room, 'ac').length === 0) {
      pushIssue(issues, 'S-CONF-01', [room.id], room.id,
        `「${roomName(room)}」未配置空调点位。`,
        '如以热舒适为优先，可为该房间增加智能空调并留意预算与安装条件。');
    }
    if (COMFORT_ROOM_TYPES.includes(room.type) && devicesInRoom(doc, room, 'curtain').length === 0) {
      pushIssue(issues, 'S-CONF-02', [room.id], room.id,
        `「${roomName(room)}」未配置窗帘电机。`,
        '如希望自动遮阳，可增加窗帘电机；请先核对轨道类型与窗户尺寸。');
    }

    if (room.type === 'kitchen') {
      if (devicesInRoom(doc, room, 'smoke').length === 0) {
        pushIssue(issues, 'S-SAFE-01', [room.id], room.id,
          `「${roomName(room)}」未配置烟雾报警器点位。`,
          '建议补充烟雾报警器，并由专业人员核定安装位置与联动方式。');
      }
      if (devicesInRoom(doc, room, 'leak').length === 0) {
        pushIssue(issues, 'S-SAFE-02', [room.id], room.id,
          `「${roomName(room)}」未配置水浸传感器点位。`,
          '建议补充水浸传感器，重点核查水槽、龙头及用水设备附近的实际风险。');
      }
    }
    if (room.type === 'bath' && devicesInRoom(doc, room, 'leak').length === 0) {
      pushIssue(issues, 'S-SAFE-03', [room.id], room.id,
        `「${roomName(room)}」未配置水浸传感器点位。`,
        '建议在卫生间补充水浸传感器；注意选用适合潮湿环境的产品。');
    }
  }

  if (!hasDevice(doc, 'camera')) {
    pushIssue(issues, 'S-SAFE-04', [], 'global',
      '全屋未配置智能摄像头。', '如确有远程巡查需求可评估增加摄像头，并尊重隐私、征得同住人同意。');
  }
  if (!hasDevice(doc, 'motion')) {
    pushIssue(issues, 'S-SAFE-05', [], 'global',
      '全屋未配置人体存在传感器。', '可评估在公共区域增加人体存在传感器，用于夜间提醒与场景联动。');
  }
  if (!hasDevice(doc, 'hub')) {
    pushIssue(issues, 'S-HUB-01', [], 'global',
      '全屋未配置智能中控屏。', '可增加中控屏作为统一交互入口；也可保留其他控制方式。');
  }

  const budgetYuan = doc?.brief?.budgetYuan;
  if (budgetYuan !== null && budgetYuan !== undefined) {
    const total = documentTotal({ items, devices });
    if (total > budgetYuan) {
      pushIssue(issues, 'S-BUDGET-01', [], 'global',
        `方案目录价合计 ¥${total.toLocaleString('zh-CN')}，超出目标预算 ¥${(total - budgetYuan).toLocaleString('zh-CN')}。`,
        '可减少非必要配置、调高预算或接受当前的软偏好扣分；超预算不会被误判为硬约束失败。',
        { totalYuan: total, budgetYuan, overYuan: total - budgetYuan });
    }
  }

  issues.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'error' ? -1 : 1;
    if (a.ruleId !== b.ruleId) return a.ruleId.localeCompare(b.ruleId);
    return a.id.localeCompare(b.id);
  });
  const errorCount = issues.filter(issue => issue.severity === 'error').length;
  const warningCount = issues.filter(issue => issue.severity === 'warning').length;
  return {
    rulesetVersion: RULES_VERSION,
    feasible: errorCount === 0,
    issues,
    counts: { error: errorCount, warning: warningCount, total: issues.length }
  };
}
