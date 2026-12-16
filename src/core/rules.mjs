// 规则目录：只描述“检查什么、为什么、边界在哪里”，不读写文档或 DOM。
// 所有阈值都是本课程项目的透明启发式，不冒充国家标准、行业认证或真实法规。

export const RULES_VERSION = '1.0.0';

const heuristics = '项目组自定启发式，非国家/行业标准或专业安全认证；演示估价，非真实报价。';

export const RULE_DEFINITIONS = Object.freeze([
  {
    id: 'H-GEO-01', title: '房间不得明显重叠', severity: 'error', group: '几何硬约束',
    description: '任意两个房间矩形的重叠深度在 X、Y 轴均超过 0.02 m 时判冲突。',
    threshold: { value: 0.02, unit: 'm', operator: '>' },
    basis: '同一地面区域不应被重复计入两个房间；这是数据一致性底线。',
    limitations: '只比较轴对齐房间矩形；不验证建筑承重、门窗或真实测绘精度。'
  },
  {
    id: 'H-GEO-02', title: '家具旋转外包盒须完整落在某个房间内', severity: 'error', group: '几何硬约束',
    description: '按家具旋转角计算轴对齐外包盒（AABB），四边须在某个房间边界内；容差 0.02 m。',
    threshold: { value: 0.02, unit: 'm', operator: '≤ 越界容差' },
    basis: '家具必须有所属室内空间，才能参与面积、净空与设备归属计算。',
    limitations: '保守使用旋转外包盒，不计算真实多边形边界；斜放家具可能被偏严地提示。'
  },
  {
    id: 'H-GEO-03', title: '设备点位须位于某个房间内', severity: 'error', group: '几何硬约束',
    description: '设备坐标点必须落在至少一个房间闭合矩形内；边界点算在内。',
    threshold: { value: 0, unit: 'm', operator: '闭合矩形边界内' },
    basis: '没有房间归属的设备无法可靠参与光、空调、遮阳或湿区防护评估。',
    limitations: '仅验证平面点位，不证明安装高度、供电、通信或防水施工可行。'
  },
  {
    id: 'H-GEO-04', title: '非地面铺设家具不得实质重叠', severity: 'error', group: '几何硬约束',
    description: '两件 flat 不为 true 的家具，旋转外包盒在 X、Y 轴的重叠深度均超过 0.02 m 时判冲突；地毯等 flat 家具不参与。',
    threshold: { value: 0.02, unit: 'm', operator: '>' },
    basis: '实体家具互占空间会使布局无法落地；0.02 m 只过滤贴边误差。',
    limitations: '不检查柜门、抽屉、座椅拉出等动态操作空间，也不把此处当作完整碰撞仿真。'
  },
  {
    id: 'S-FURN-01', title: '房间缺少核心功能家具', severity: 'warning', group: '功能完整',
    description: '按房间类型启发式检查：客厅至少一件沙发/单人沙发；餐厅至少一张餐桌；卧室至少一张床；厨房至少橱柜台面；卫生间至少马桶和洗手台；书房至少书桌。',
    threshold: null, basis: heuristics, limitations: '只检查类型存在，不评价风格、档次、收纳容量或无障碍适配。'
  },
  {
    id: 'S-CLEAR-01', title: '主要活动房间家具占地偏高', severity: 'warning', group: '活动净空',
    description: '客厅、卧室、餐厅、书房中，非 flat 家具的旋转外包盒面积之和 ÷ 房间面积超过 0.58 时提示。',
    threshold: { value: 0.58, unit: '面积占比', operator: '>' },
    basis: '用保守占地率作活动净空的代理指标。' + heuristics,
    limitations: '不是通道宽度、门扇开启、疏散或无障碍合规验证；重叠面积可能重复计入。'
  },
  {
    id: 'S-WET-01', title: '厨房或卫生间铺设了地毯', severity: 'warning', group: '湿区建议',
    description: 'flat 家具的类型为 rug，且其中心点位于厨房或卫生间内。',
    threshold: null, basis: '湿区易积水，建议减少不易干燥的织物铺设。' + heuristics,
    limitations: '不判断实际防水分区、排水坡度或材质；未覆盖全部湿区风险。'
  },
  {
    id: 'S-SAFE-01', title: '厨房未配置烟雾报警器', severity: 'warning', group: '安全覆盖',
    description: '厨房内没有 type 为 smoke 的设备点位。',
    threshold: null, basis: '厨房用火场景的烟雾探测建议。' + heuristics,
    limitations: '点位存在不等于联动、供电、安装位置或产品认证通过。'
  },
  {
    id: 'S-SAFE-02', title: '厨房未配置水浸传感器', severity: 'warning', group: '安全覆盖',
    description: '厨房内没有 type 为 leak 的设备点位。',
    threshold: null, basis: '厨房水槽、龙头与用水设备的漏水提醒建议。' + heuristics,
    limitations: '不验证阀门自动关闭、安装位置或防水等级。'
  },
  {
    id: 'S-SAFE-03', title: '卫生间未配置水浸传感器', severity: 'warning', group: '安全覆盖',
    description: '卫生间内没有 type 为 leak 的设备点位。',
    threshold: null, basis: '卫生间用水区域的漏水提醒建议。' + heuristics,
    limitations: '不验证阀门自动关闭、安装位置或防水等级。'
  },
  {
    id: 'S-SAFE-04', title: '全屋未配置摄像头', severity: 'warning', group: '安全覆盖',
    description: '文档中不存在 type 为 camera 的设备。',
    threshold: null, basis: '远程视频巡查建议；仅作为安全评分的一个启发式观察。' + heuristics,
    limitations: '摄像头存在不代表布防有效或隐私合规；卧室、卫生间部署应另行征得同意。'
  },
  {
    id: 'S-SAFE-05', title: '全屋未配置人体存在传感器', severity: 'warning', group: '安全覆盖',
    description: '文档中不存在 type 为 motion 的设备。',
    threshold: null, basis: '夜间起夜与异常徘徊提醒建议。' + heuristics,
    limitations: '不验证探测范围、误报率、遮挡或隐私影响。'
  },
  {
    id: 'S-LIGHT-01', title: '主要房间缺少照明点位', severity: 'warning', group: '舒适覆盖',
    description: '客厅、卧室、餐厅、厨房、卫生间、书房内若没有 type 为 light 的设备则提示。',
    threshold: null, basis: '基础人工照明覆盖建议。' + heuristics,
    limitations: '不计算照度、色温、显色指数、回路或日光补偿。'
  },
  {
    id: 'S-CONF-01', title: '起居空间缺少空调点位', severity: 'warning', group: '舒适覆盖',
    description: '客厅或卧室内没有 type 为 ac 的设备。',
    threshold: null, basis: '热舒适设备覆盖建议。' + heuristics,
    limitations: '不校核制冷量、能耗、安装条件或实际温度场。'
  },
  {
    id: 'S-CONF-02', title: '起居空间缺少窗帘电机', severity: 'warning', group: '舒适覆盖',
    description: '客厅或卧室内没有 type 为 curtain 的设备。',
    threshold: null, basis: '遮阳与采光自动化覆盖建议。' + heuristics,
    limitations: '不验证遮光率、噪声、轨道适配或日光方向。'
  },
  {
    id: 'S-HUB-01', title: '缺少智能中控屏', severity: 'warning', group: '舒适覆盖',
    description: '文档中不存在 type 为 hub 的设备。',
    threshold: null, basis: '统一交互入口建议。' + heuristics,
    limitations: '不证明所选设备之间的真实通信协议、网关或云端兼容性。'
  },
  {
    id: 'S-BUDGET-01', title: '方案总价超过目标预算', severity: 'warning', group: '预算',
    description: '目标预算已设置且家具与设备目录价合计严格大于预算时提示。',
    threshold: null, basis: '目标预算为软偏好，不阻止编辑或方案可行性；价格口径见 docs/design/03-rules-scoring-candidates.md。',
    limitations: '目录价为演示估价，不含安装、运输、税费、折扣或涨价；性价比不等于质量。'
  }
]);

export const RULES = Object.freeze(Object.fromEntries(RULE_DEFINITIONS.map(rule => [rule.id, rule])));
export const HARD_RULE_IDS = Object.freeze(RULE_DEFINITIONS.filter(rule => rule.severity === 'error').map(rule => rule.id));
export const SOFT_RULE_IDS = Object.freeze(RULE_DEFINITIONS.filter(rule => rule.severity === 'warning').map(rule => rule.id));

export const RULE_LIMITS = Object.freeze({
  note: '规则是课程项目内的可解释启发式：硬约束只处理可计算的数据一致性；软规则不替代注册消防、电气、无障碍或隐私专业评估。',
  noActualRuntimeClaim: '本版本不模拟设备通信、不计算照度/温度场、不验证通道宽度，也不声称已接入真实硬件。'
});
