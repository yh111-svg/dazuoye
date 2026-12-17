// 场景就绪度的纯函数实现：只读当前已采纳方案，不访问网络、不控制任何真实设备。
import { DEV_MAP } from '../core/catalog.mjs';
import { insideRoom } from '../core/validate.mjs';

export const SCENARIO_ENGINE_VERSION = '1.0.0';

export const SCENARIO_DISCLAIMER = '场景就绪度只按当前已采纳方案中的设备类型与几何归属做静态匹配；不连接真实设备、不执行控制，也不代表兼容任何品牌或协议。触发条件、参数与联动均为设计假设，需真实部署验证。';

export const SCENARIO_STATUS_LABELS = Object.freeze({
  ready: '就绪',
  partial: '部分就绪',
  'not-ready': '未就绪',
  'not-applicable': '不适用'
});

const req = (type, role, label, action) => ({ type, role, label, count: 1, action });
const R = (type, label, action) => req(type, 'required', label, action);
const O = (type, label, action) => req(type, 'optional', label, action);

/**
 * 场景是“可演示的设计假设”，不是已经验证过的自动化方案。
 * required 决定是否就绪；optional 只提高体验且不会阻塞就绪。
 */
export const SCENARIO_DEFINITIONS = Object.freeze([
  {
    id: 'cinema', name: '观影模式', scope: 'room', roomTypes: ['living'],
    summary: '在客厅调暗灯光、合上窗帘并布置影音环境。',
    triggers: ['用户主动选择“观影模式”（不自动识别正在观影）'],
    assumptions: ['假设调光、窗帘和音响支持所描述的动作；具体功率、亮度和协议未校核。'],
    requirements: [
      R('light', '可调客厅照明', '将客厅灯光调暗至约 15% 的演示亮度目标'),
      R('curtain', '客厅窗帘电机', '合上客厅窗帘，进入遮光状态'),
      O('speaker', '客厅音箱', '切换至环绕音效（仅在假设支持多声道时）'),
      O('ac', '客厅空调', '空调转为静音运行')
    ]
  },
  {
    id: 'sleep', name: '睡眠模式', scope: 'room', roomTypes: ['bedroom'],
    summary: '为卧室提供夜灯、遮光与安睡环境。',
    triggers: ['23:00 定时，或用户语音“晚安”（仅作触发假设，不校时也不识别语音）'],
    assumptions: ['假设灯具可调光、窗帘可电动关闭；不推导实际助眠效果。'],
    requirements: [
      R('light', '可调卧室照明', '关闭卧室主灯并保留约 5% 的夜灯亮度（假设支持调光）'),
      R('curtain', '卧室窗帘电机', '关闭卧室窗帘'),
      O('ac', '卧室空调', '切换至 26℃ 静音睡眠模式'),
      O('thermostat', '卧室温湿度传感器', '提供温湿度反馈，供后续联动假设使用'),
      O('speaker', '卧室音箱', '播放 30 分钟白噪音（内容与音量需确认）')
    ]
  },
  {
    id: 'wakeup', name: '晨起模式', scope: 'room', roomTypes: ['bedroom'],
    summary: '在卧室逐步透光、提亮，并准备晨间信息。',
    triggers: ['工作日 07:00 定时（仅作触发假设，不读取日历）'],
    assumptions: ['假设灯光可渐变、窗帘可开合；不校核设备真实执行能力。'],
    requirements: [
      R('curtain', '卧室窗帘电机', '将卧室窗帘逐步打开至约 80%'),
      R('light', '可调卧室照明', '将卧室灯光渐亮至约 60%'),
      O('speaker', '卧室音箱', '播报天气与今日日程（需另行授权数据源）'),
      O('thermostat', '卧室温湿度传感器', '作为空调预热/预冷 24℃ 联动的反馈假设')
    ]
  },
  {
    id: 'dining-light', name: '用餐照明', scope: 'room', roomTypes: ['dining'],
    summary: '只使用餐厅内真实存在的设备，组织就餐照明与氛围。',
    triggers: ['用户主动开启“用餐照明”'],
    assumptions: ['不推断用餐占用状态；只用灯具点位做就绪判断。'],
    requirements: [
      R('light', '餐厅照明', '点亮餐厅灯具并按就餐场景设定亮度'),
      O('speaker', '餐厅音箱', '播放轻柔背景音乐')
    ]
  },
  {
    id: 'study-focus', name: '书房专注', scope: 'room', roomTypes: ['study'],
    summary: '为书房阅读或办公准备照明，不把其他房间的设备借来充数。',
    triggers: ['用户主动选择“书房专注”'],
    assumptions: ['不评价照度是否达标或护眼效果。'],
    requirements: [
      R('light', '书房照明', '点亮书房灯具至阅读/工作亮度'),
      O('curtain', '书房窗帘电机', '调节窗帘以控制眩光'),
      O('speaker', '书房音箱', '播放专注白噪音或轻音乐')
    ]
  },
  {
    id: 'kitchen-guard', name: '厨房安全守护', scope: 'room', roomTypes: ['kitchen'],
    summary: '只按厨房内的烟雾与漏水点位判断，不用卫生间传感器替代。',
    triggers: ['由厨房内烟雾或漏水传感器触发（仅作报警联动假设）'],
    assumptions: ['不校核传感器认证、探测范围与可靠性；关闭阀门假设有配套执行器。'],
    requirements: [
      R('smoke', '厨房烟雾报警器', '烟雾异常时触发声光报警建议'),
      R('leak', '厨房漏水传感器', '漏水异常时提示断水/关阀（假设存在可用阀控）'),
      O('hub', '智能中控/网关', '作为集中告警与消息推送的展示载体')
    ]
  },
  {
    id: 'bath-leak', name: '卫浴漏水守护', scope: 'room', roomTypes: ['bath'],
    summary: '只使用卫生间内部的漏水与人体存在点位。',
    triggers: ['卫生间内漏水传感器触发（仅作报警联动假设）'],
    assumptions: ['不将卫生间外的漏水点位计入本房间；不保证真实关阀。'],
    requirements: [
      R('leak', '卫生间漏水传感器', '检测到漏水时推送告警并建议关闭进水'),
      O('motion', '卫生间人体存在传感器', '提供有人/无人状态用于联动假设'),
      O('hub', '智能中控/网关', '显示集中告警')
    ]
  },
  {
    id: 'homecoming', name: '回家迎宾', scope: 'whole-home',
    summary: '以全屋已放置设备评估迎宾氛围，不声称已接入真实门锁。',
    triggers: ['假设门锁识别到合法入户事件（本系统不读取门锁或人脸数据）'],
    assumptions: ['开锁、调光、空调温控等均为演示动作建议；不代表真实联动。'],
    requirements: [
      R('lock', '智能门锁', '门锁开锁并自动撤防（假设存在已授权的联动）'),
      R('light', '全屋任一照明点位', '玄关与客厅主灯亮起（约 3000K 暖白为设计目标）'),
      O('ac', '空调', '开启制冷至 26℃'),
      O('curtain', '窗帘电机', '缓缓打开窗帘'),
      O('speaker', '智能音箱', '播报“欢迎回家，室内 24℃”（24℃ 为文案示例，非实时测温）')
    ]
  },
  {
    id: 'away', name: '离家布防', scope: 'whole-home',
    summary: '按全屋实际设备列出离家时可用的关停/清扫/记录动作，缺少的设备不杜撰。',
    triggers: ['用户一键启动“离家”，或最后一人离开约 5 分钟（后者仅作联动假设）'],
    assumptions: ['假设存在可关闭的灯具、空调、插座与可记录的摄像头；不保证隐私合规或真实安防效果。'],
    requirements: [
      R('lock', '智能门锁', '门锁自动上锁（假设支持远程/自动上锁）'),
      R('hub', '智能中控/网关', '由中控推送布防状态并协调动作'),
      O('light', '照明点位', '关闭全屋灯光'),
      O('ac', '空调', '关闭空调'),
      O('socket', '智能插座', '非必要插座自动断电（需逐项确认负载）'),
      O('vacuum', '扫地机器人', '开始全屋清扫（需确认无缠绕风险）'),
      O('camera', '智能摄像头', '开启布防录像（需注意隐私与授权）')
    ]
  },
  {
    id: 'night-guard', name: '全屋安防', scope: 'whole-home',
    summary: '把分散在不同房间的摄像头、人体存在、烟雾与漏水点位汇总为全屋安防准备度。',
    triggers: ['用户出门布防或夜间自动开启（自动条件仅作假设）'],
    assumptions: ['仅按设备清单给出演示告警策略；不是安防认证，也不代表已实现真实推送、录像或阀控。'],
    requirements: [
      R('camera', '摄像头', '有人移动时推送告警，并抓拍/录像（需真实设备与存储支持）'),
      R('motion', '人体存在传感器', '检测到移动后推送告警'),
      O('smoke', '烟雾报警器', '烟雾异常联动声光报警'),
      O('leak', '漏水传感器', '漏水异常时推送并提示关闭阀门'),
      O('hub', '智能中控/网关', '在面板上弹出告警画面'),
      O('lock', '智能门锁', '离家布防时联动上锁')
    ]
  }
]);

function deviceLabel(device) {
  return device.name || DEV_MAP[device.type]?.name || device.type || '未命名设备';
}

/**
 * 将每个设备实例唯一归属到房间：
 * - 仅被一个房间包含：assigned；
 * - 不在任何房间：unplaced；
 * - 恰好压在两房交界/重叠处：ambiguous，房间级评估两边都不计入，避免“同一设备跨房间”双算。
 * 全屋评估使用去重后的已放置实例（assigned 或 ambiguous，仍只算一次）。
 */
export function assignDeviceRooms(doc) {
  const byDevice = {};
  const byRoom = {};
  for (const room of doc.rooms || []) byRoom[room.id] = [];
  for (const device of doc.devices || []) {
    const rooms = (doc.rooms || []).filter(room => insideRoom(room, device));
    const state = rooms.length === 0 ? 'unplaced' : (rooms.length === 1 ? 'assigned' : 'ambiguous');
    const roomId = state === 'assigned' ? rooms[0].id : null;
    byDevice[device.id] = { state, roomId, candidateRoomIds: rooms.map(room => room.id) };
    if (state === 'assigned') byRoom[roomId].push(device);
  }
  return { byDevice, byRoom };
}

function evaluateDefinition(definition, doc, room, assignment) {
  const applicable = definition.scope === 'whole-home' || (room && definition.roomTypes.includes(room.type));
  if (!applicable) {
    return {
      scenarioId: definition.id, name: definition.name, scope: definition.scope,
      roomId: room?.id ?? null, roomName: room?.name ?? null,
      status: 'not-applicable', label: SCENARIO_STATUS_LABELS['not-applicable'],
      applicable: false, summary: definition.summary, requirements: [],
      triggerAssumptions: [], assumptions: definition.assumptions,
      requiredSatisfied: 0, requiredTotal: 0, optionalSatisfied: 0, optionalTotal: 0,
      presentDeviceIds: [], missingRequired: [], missingOptional: [], missing: [],
      availableActions: [], unavailableActions: []
    };
  }
  const pool = definition.scope === 'whole-home'
    ? (doc.devices || []).filter(device => ['assigned', 'ambiguous'].includes(assignment.byDevice[device.id]?.state))
    : (assignment.byRoom[room.id] || []);
  const usedIds = new Set();
  const requirements = definition.requirements.map(requirement => {
    const devices = pool.filter(device => device.type === requirement.type && !usedIds.has(device.id));
    for (const device of devices) usedIds.add(device.id);
    const satisfied = devices.length >= requirement.count;
    return {
      type: requirement.type, role: requirement.role, label: requirement.label, action: requirement.action,
      requiredCount: requirement.count, presentCount: devices.length, satisfied,
      deviceIds: devices.map(device => device.id),
      deviceNames: devices.map(deviceLabel),
      roomIds: [...new Set(devices.map(device => assignment.byDevice[device.id]?.roomId).filter(Boolean))]
    };
  });
  const required = requirements.filter(requirement => requirement.role === 'required');
  const optional = requirements.filter(requirement => requirement.role === 'optional');
  const requiredSatisfied = required.filter(requirement => requirement.satisfied).length;
  const optionalSatisfied = optional.filter(requirement => requirement.satisfied).length;
  const status = requiredSatisfied === required.length ? 'ready' : (requiredSatisfied > 0 ? 'partial' : 'not-ready');
  const missing = requirements.filter(requirement => !requirement.satisfied);
  return {
    scenarioId: definition.id, name: definition.name, scope: definition.scope,
    roomId: room?.id ?? null, roomName: room?.name ?? null,
    status, label: SCENARIO_STATUS_LABELS[status], applicable: true, summary: definition.summary,
    requiredSatisfied, requiredTotal: required.length,
    optionalSatisfied, optionalTotal: optional.length,
    requirements,
    presentDeviceIds: [...new Set(requirements.flatMap(requirement => requirement.deviceIds))],
    missingRequired: missing.filter(requirement => requirement.role === 'required').map(requirement => ({
      type: requirement.type, label: requirement.label, role: 'required'
    })),
    missingOptional: missing.filter(requirement => requirement.role === 'optional').map(requirement => ({
      type: requirement.type, label: requirement.label, role: 'optional'
    })),
    missing: missing.map(requirement => ({ type: requirement.type, label: requirement.label, role: requirement.role })),
    availableActions: requirements.filter(requirement => requirement.satisfied).map(requirement => ({
      text: requirement.action, requirementType: requirement.type,
      deviceIds: requirement.deviceIds, deviceNames: requirement.deviceNames,
      roomIds: requirement.roomIds, availability: 'static-design-suggestion'
    })),
    unavailableActions: missing.map(requirement => ({
      text: requirement.action, requirementType: requirement.type,
      role: requirement.role, reason: `缺少${requirement.role === 'required' ? '必需' : '可选'}设备：${requirement.label}`
    })),
    triggerAssumptions: [...definition.triggers], assumptions: [...definition.assumptions]
  };
}

/**
 * 评估全屋与每个房间。房间级场景只在适用房型中返回；全屋场景只返回一次，不按房间重复计数。
 */
export function evaluateScenarios(doc) {
  if (!doc || !Array.isArray(doc.rooms) || !Array.isArray(doc.devices)) {
    return {
      ok: false, status: 'invalid-input', version: SCENARIO_ENGINE_VERSION,
      disclaimer: SCENARIO_DISCLAIMER, results: [], byRoom: [], wholeHome: [],
      errors: ['输入缺少 rooms 或 devices 数组。']
    };
  }
  const assignment = assignDeviceRooms(doc);
  const results = [];
  const byRoom = (doc.rooms || []).map(room => ({
    roomId: room.id, roomName: room.name, roomType: room.type,
    results: SCENARIO_DEFINITIONS.filter(definition => definition.scope === 'room' && definition.roomTypes.includes(room.type))
      .map(definition => evaluateDefinition(definition, doc, room, assignment))
  }));
  for (const roomEntry of byRoom) results.push(...roomEntry.results);
  const wholeHome = SCENARIO_DEFINITIONS.filter(definition => definition.scope === 'whole-home')
    .map(definition => evaluateDefinition(definition, doc, null, assignment));
  results.push(...wholeHome);
  const counts = { ready: 0, partial: 0, 'not-ready': 0 };
  for (const result of results) counts[result.status] += 1;
  return {
    ok: true, status: 'ok', version: SCENARIO_ENGINE_VERSION,
    disclaimer: SCENARIO_DISCLAIMER, counts, total: results.length,
    results, byRoom, wholeHome,
    assignments: {
      byDevice: assignment.byDevice,
      unplacedDeviceIds: (doc.devices || []).filter(device => assignment.byDevice[device.id]?.state === 'unplaced').map(device => device.id),
      ambiguousDeviceIds: (doc.devices || []).filter(device => assignment.byDevice[device.id]?.state === 'ambiguous').map(device => device.id)
    },
    assumptions: SCENARIO_DEFINITIONS.map(definition => ({
      scenarioId: definition.id, triggers: [...definition.triggers], assumptions: [...definition.assumptions]
    }))
  };
}
