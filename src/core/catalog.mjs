// 从 v0.1.0 的目录常量原样抽离；单位 m / 元，价格仅用于演示。
const FONT = '"Inter","PingFang SC","Microsoft YaHei",system-ui,sans-serif';

const FURN_LIST = [
  { type:'sofa',            name:'三人沙发',  cat:'客厅', w:2.20, d:0.95, price:4500, icon:'🛋️' },
  { type:'armchair',        name:'单人沙发',  cat:'客厅', w:0.85, d:0.85, price:1800, icon:'🪑' },
  { type:'coffee_table',    name:'茶几',      cat:'客厅', w:1.20, d:0.60, price:900,  icon:'🟫' },
  { type:'tv_stand',        name:'电视柜',    cat:'客厅', w:1.80, d:0.45, price:2200, icon:'📺' },
  { type:'rug',             name:'地毯',      cat:'客厅', w:2.60, d:1.80, price:800,  icon:'🧶', flat:true },
  { type:'bed_double',      name:'双人床',    cat:'卧室', w:1.80, d:2.00, price:5200, icon:'🛏️' },
  { type:'bed_single',      name:'单人床',    cat:'卧室', w:1.20, d:2.00, price:2600, icon:'🛌' },
  { type:'nightstand',      name:'床头柜',    cat:'卧室', w:0.50, d:0.45, price:600,  icon:'🗄️' },
  { type:'wardrobe',        name:'衣柜',      cat:'卧室', w:1.80, d:0.60, price:3800, icon:'🚪' },
  { type:'dresser',         name:'梳妆台',    cat:'卧室', w:1.10, d:0.50, price:1600, icon:'🪞' },
  { type:'dining_table',    name:'餐桌',      cat:'餐厅', w:1.60, d:0.90, price:2800, icon:'🍽️' },
  { type:'dining_chair',    name:'餐椅',      cat:'餐厅', w:0.46, d:0.48, price:400,  icon:'💺' },
  { type:'sideboard',       name:'餐边柜',    cat:'餐厅', w:1.40, d:0.42, price:2000, icon:'🗃️' },
  { type:'kitchen_cabinet', name:'橱柜台面',  cat:'厨房', w:2.40, d:0.60, price:6000, icon:'🍳' },
  { type:'fridge',          name:'冰箱',      cat:'厨房', w:0.75, d:0.72, price:5500, icon:'🧊' },
  { type:'island',          name:'厨房岛台',  cat:'厨房', w:1.60, d:0.85, price:4200, icon:'🧑‍🍳' },
  { type:'toilet',          name:'马桶',      cat:'卫浴', w:0.42, d:0.72, price:1500, icon:'🚽' },
  { type:'basin',           name:'洗手台',    cat:'卫浴', w:0.90, d:0.50, price:1800, icon:'🚿' },
  { type:'shower',          name:'淋浴房',    cat:'卫浴', w:0.95, d:0.95, price:3200, icon:'💦' },
  { type:'bathtub',         name:'浴缸',      cat:'卫浴', w:1.70, d:0.75, price:4800, icon:'🛁' },
  { type:'washer',          name:'洗衣机',    cat:'卫浴', w:0.60, d:0.60, price:3200, icon:'🌀' },
  { type:'desk',            name:'书桌',      cat:'书房', w:1.40, d:0.70, price:1500, icon:'🖥️' },
  { type:'office_chair',    name:'办公椅',    cat:'书房', w:0.62, d:0.62, price:900,  icon:'💺' },
  { type:'bookshelf',       name:'书架',      cat:'书房', w:1.20, d:0.35, price:1400, icon:'📚' },
  { type:'plant',           name:'绿植',      cat:'其他', w:0.50, d:0.50, price:200,  icon:'🪴' },
  { type:'door',            name:'房门',      cat:'门窗', w:0.90, d:0.12, price:1200, icon:'🚪' },
  { type:'window',          name:'窗户',      cat:'门窗', w:1.50, d:0.12, price:1600, icon:'🪟' },
];
const FURN_MAP = {};
FURN_LIST.forEach(f => FURN_MAP[f.type] = f);

const DEV_LIST = [
  { type:'light',       name:'智能吸顶灯',      icon:'💡', color:'#f59e0b', price:199 },
  { type:'light_strip', name:'氛围灯带',        icon:'🌈', color:'#a855f7', price:129 },
  { type:'switch',      name:'智能面板',        icon:'🎛️', color:'#64748b', price:159 },
  { type:'ac',          name:'智能空调',        icon:'❄️', color:'#0ea5e9', price:3999 },
  { type:'thermostat',  name:'温湿度传感器',    icon:'🌡️', color:'#ef4444', price:99 },
  { type:'motion',      name:'人体存在传感器',  icon:'👁️', color:'#8b5cf6', price:149 },
  { type:'camera',      name:'智能摄像头',      icon:'📷', color:'#475569', price:299 },
  { type:'curtain',     name:'窗帘电机',        icon:'🪟', color:'#14b8a6', price:699 },
  { type:'speaker',     name:'智能音箱',        icon:'🔊', color:'#3b82f6', price:399 },
  { type:'lock',        name:'智能门锁',        icon:'🔒', color:'#f97316', price:1599 },
  { type:'socket',      name:'智能插座',        icon:'🔌', color:'#22c55e', price:89 },
  { type:'vacuum',      name:'扫地机器人',      icon:'🤖', color:'#6366f1', price:2799 },
  { type:'hub',         name:'智能中控屏',      icon:'🧠', color:'#0f172a', price:1299 },
  { type:'smoke',       name:'烟雾报警器',      icon:'🔥', color:'#dc2626', price:129 },
  { type:'leak',        name:'水浸传感器',      icon:'💧', color:'#06b6d4', price:99 },
];
const DEV_MAP = {};
DEV_LIST.forEach(d => DEV_MAP[d.type] = d);

const ROOM_TYPES = {
  living:  { name:'客厅',   fill:'#eef4fb', wall:'#8fa9c9', icon:'🛋️' },
  bedroom: { name:'卧室',   fill:'#f5f0fb', wall:'#a894c4', icon:'🛏️' },
  dining:  { name:'餐厅',   fill:'#fdf6ec', wall:'#c9a87c', icon:'🍽️' },
  kitchen: { name:'厨房',   fill:'#eef8f4', wall:'#8ab8a6', icon:'🍳' },
  bath:    { name:'卫生间', fill:'#eaf6f9', wall:'#8ab6c4', icon:'🚿' },
  study:   { name:'书房',   fill:'#f4f4ef', wall:'#a8a894', icon:'📚' },
  balcony: { name:'阳台',   fill:'#f0f8ea', wall:'#9dbd8a', icon:'🌿' },
  entry:   { name:'玄关',   fill:'#f3f4f6', wall:'#9aa3ad', icon:'🚪' },
};

const ROOM_PRESETS = [
  { type:'living',  name:'客厅',   w:5.8, h:4.0 },
  { type:'bedroom', name:'卧室',   w:3.8, h:4.0 },
  { type:'dining',  name:'餐厅',   w:4.0, h:3.6 },
  { type:'kitchen', name:'厨房',   w:3.0, h:3.6 },
  { type:'bath',    name:'卫生间', w:2.2, h:3.6 },
  { type:'study',   name:'书房',   w:3.0, h:3.6 },
  { type:'balcony', name:'阳台',   w:3.0, h:1.8 },
  { type:'entry',   name:'玄关',   w:2.0, h:2.0 },
];

const SCENES = [
  { name:'回家模式', icon:'🏠', trigger:'智能门锁指纹 / 人脸识别开锁', actions:[
    { type:'lock',       text:'门锁开锁，并自动撤防' },
    { type:'light',      text:'玄关与客厅主灯亮起（3000K 暖白）' },
    { type:'ac',         text:'空调开启，制冷 26℃' },
    { type:'curtain',    text:'客厅窗帘缓缓打开' },
    { type:'speaker',    text:'音箱播报「欢迎回家，室内 24℃」' },
  ]},
  { name:'离家模式', icon:'🚪', trigger:'一键离家 / 最后一人离开 5 分钟后', actions:[
    { type:'light',      text:'全屋灯光关闭' },
    { type:'ac',         text:'空调关闭' },
    { type:'socket',     text:'非必要插座自动断电' },
    { type:'vacuum',     text:'扫地机器人开始全屋清扫' },
    { type:'camera',     text:'摄像头开启布防录像' },
    { type:'lock',       text:'门锁自动上锁' },
  ]},
  { name:'睡眠模式', icon:'🌙', trigger:'23:00 定时 或 语音「晚安」', actions:[
    { type:'light',      text:'卧室主灯关闭，夜灯保持 5% 亮度' },
    { type:'curtain',    text:'全屋窗帘关闭' },
    { type:'ac',         text:'空调切换睡眠模式 26℃ 静音' },
    { type:'lock',       text:'门锁反锁并开启防猫眼' },
    { type:'speaker',    text:'播放 30 分钟白噪音' },
  ]},
  { name:'观影模式', icon:'🎬', trigger:'语音「观影模式」 / 面板场景键', actions:[
    { type:'light',      text:'客厅灯光调暗至 15%' },
    { type:'curtain',    text:'窗帘关闭，进入遮光模式' },
    { type:'speaker',    text:'切换影院环绕音效' },
    { type:'ac',         text:'空调静音运行' },
  ]},
  { name:'起床模式', icon:'☀️', trigger:'工作日 07:00 定时', actions:[
    { type:'curtain',    text:'窗帘缓缓打开至 80%' },
    { type:'light',      text:'灯光渐亮至 60%' },
    { type:'speaker',    text:'播报天气与今日日程' },
    { type:'thermostat', text:'联动空调预热 / 预冷至 24℃' },
  ]},
  { name:'安防模式', icon:'🛡️', trigger:'离家布防 或 夜间自动开启', actions:[
    { type:'motion',     text:'有人移动即时推送告警' },
    { type:'camera',     text:'自动录像并抓拍推送' },
    { type:'smoke',      text:'烟雾异常联动声光报警' },
    { type:'leak',       text:'漏水即时推送并关闭阀门' },
    { type:'hub',        text:'中控屏弹出告警画面' },
  ]},
];

export { FONT, FURN_LIST, FURN_MAP, DEV_LIST, DEV_MAP, ROOM_TYPES, ROOM_PRESETS, SCENES };
