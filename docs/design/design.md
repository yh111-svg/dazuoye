# 技术方案与接口契约：智居设计 v1.0

> 文档状态：阶段 1 冻结建议稿（contract v1.0，2026-12-16）。负责：乔铭宇（P0），核心算法条款供稿：甘晨阳（P1）。
> 本稿由 AI 协作助手起草，供阶段 2 并行开发；接口若变更，走文末变更流程并记 ADR。

## 1. 设计原则

1. **确定性工具做硬判断，解释层不编造事实。** 几何、规则、评分、预算全部是本地可测试的确定性计算；若引入任何语言模型，只能帮助把自然语言需求转成明确字段或润色说明，不能直接决定坐标、遮挡规则或合格结论。
2. **候选不是对现有方案的静默破坏。** 生成返回独立候选；只有用户选择“采纳”后才进入当前方案，并进入撤销栈。
3. **每个结论可追溯。** 一条问题至少包含规则编号、涉及对象、严重度、解释和建议；一个候选分数能拆回各维度及权重。
4. **零运行时依赖、静态可部署。** 保留自研 2D/3D 和无构建 ES 模块，GitHub Pages 可直接托管。测试工具优先 Node 内置与现有浏览器，不为工具链增加用户运行负担。
5. **渐进重构，不抛弃已验证原型。** v0.1.0 以 tag 永久保留，先抽离核心、修可靠性，再替换算法和界面。

## 2. 逻辑架构与数据流

```text
                            ┌─────────────────────────────┐
  用户操作 / 示例 / 导入 →  │ UI 交互层  src/ui, render   │ ← 何祉瑞（P2）
                            └──────────────┬──────────────┘
                                           │ DesignDocumentV2
                                           ▼
  ┌──────────────────────────────────────────────────────────────┐
  │ 核心设计内核  src/core （纯函数、无 DOM、可 Node 单测）       │ ← 甘晨阳（P1）
  │ catalog → geometry → rules/validate → score → generate        │
  │          ↑ DesignBrief                ↓                       │
  │          └──────── CandidatePlan[]（文档副本+问题+分项分）    │
  └──────────────────────────────────────────────────────────────┘
             │ DesignDocumentV2                  │ CandidatePlan[]
             ▼                                  ▼
  ┌─────────────────────────┐        ┌───────────────────────────┐
  │ 场景与平台  src/scenarios│        │ 采纳后更新编辑器+撤销栈    │
  │ src/platform            │        │ 报告/BOM 从已采纳文档生成  │
  │ schema/storage/report   │        └───────────────────────────┘
  └───────────┬─────────────┘
              ▼
    localStorage / JSON / CSV / HTML 报告
                  黄篁（P3，智能场景与平台；课堂演讲）

  乔铭宇（P0）→ 契约、任务分解、ADR、集成门禁、发布与验收；不越界代写其他角色核心业务。
```

### 2.1 模块边界与目录（阶段 2 起逐步落地）

| 模块/目录 | 主责 | 职责 | 明确不碰 |
|---|---|---|---|
| `docs/specs`, `docs/design/design.md`, `docs/tasks` | P0 | 做什么、契约、任务唯一真相、变更裁决 | 不替 P1/P2/P3 写核心实现 |
| `src/core/**`, `tests/core/**` | P1 | 目录、几何、规则元数据/校验、评分、候选生成；无 DOM | 不读 localStorage、不操作 Canvas、不改 schema |
| `src/ui/**`, `src/render/**`, `src/styles.css`, `index.html` | P2 | 交互状态、属性面板、2D/3D 绘制、问题/候选 UI、响应式 | 不自创判定规则或重算价格，只显示 core/platform 结果 |
| `src/scenarios/**`, `src/platform/**`, `tests/platform/**` | P3 | 场景就绪、schema/迁移/存储、BOM/报告、部署测试支撑 | 不改设计规则和 core 评分权重 |
| `src/app.mjs` 集成入口 | P0 主持，P2/P3 协作 | 组成应用、事件绑定；保持模块边界 | 不塞入第二套业务规则 |
| `docs/evidence`, `docs/review`, `docs/handoffs` | 全员 | 真实证据、轮转评审、交接 | 不用 agent 私有记忆代替 |

> 目录是职责边界，不要求一上来拆出许多空文件。阶段 2 先用最少文件抽出纯内核和平台适配，再逐步拆分 UI；每次合并必须保持可运行。

## 3. 冻结数据契约（v1.0）

单位约定：几何坐标、宽、深全部为**米（m）**，坐标系与现有原型一致（x 向右、y 向下，原点在左上）；旋转为**度（deg）**，绕对象中心；价格为**人民币元（Yuan）**，非负整数，仅代表原型演示目录价。角度/面积/金额派生指标不写回持久化对象，避免过期状态。

### 3.1 `DesignDocumentV2`

v0.1.0 导出数据是 `{version:1,name,rooms,items,devices}`；新版统一为：

```json
{
  "schemaVersion": 2,
  "name": "我的智能家居方案",
  "brief": {
    "budgetYuan": 80000,
    "priority": "balanced"
  },
  "rooms": [
    {"id":"r_demo","kind":"room","name":"客厅","type":"living","x":0,"y":0,"w":5.8,"h":4,"color":"#eef4fb","wall":"#8fa9c9"}
  ],
  "items": [
    {"id":"o_demo","kind":"furniture","type":"sofa","name":"三人沙发","x":1.2,"y":1.6,"rot":0,"w":2.2,"d":0.95,"price":4500,"flat":false}
  ],
  "devices": [
    {"id":"d_demo","kind":"device","type":"light","name":"智能吸顶灯","icon":"💡","color":"#f59e0b","price":199,"x":2.9,"y":2.0}
  ]
}
```

| 字段 | 类型 | 必填 | 约束/说明 |
|---|---|---|---|
| `schemaVersion` | integer | 是 | 固定为 `2`；只有文件导入/导出层负责版本识别与迁移 |
| `name` | string | 是 | 去除首尾空白后 1–80 字符；默认“我的智能家居方案” |
| `brief.budgetYuan` | number \| null | 是 | `null` = 未设上限；否则有限数，目标范围 0–100,000,000 元；0 合法且表示零预算。UI 可另提示合理性，不把低预算当格式错误 |
| `brief.priority` | enum | 是 | `balanced` / `budget` / `comfort` / `safety` |
| `rooms[]` | Room[] | 是 | 可为空；不能是 null；每项见下 |
| `items[]` | FurnitureItem[] | 是 | 可为空；旧版允许门窗作为家具对象，v2 仍兼容，语义归为建筑构件 |
| `devices[]` | DeviceInstance[] | 是 | 可为空；显示名称/颜色可编辑但校验时以可信 catalog 类型为准 |

**Room**：`id` 非空且文档内唯一；`kind:"room"`；`type` ∈ catalog 的 8 类房间；`name` 非空字符串；`x,y,w,h` 为有限数且 `w>0,h>0`；颜色为字符串（缺失可由渲染层取类型默认值）。房间不足 1㎡ 合法但会提示过小；房间重叠/之间留缝仅提示，不擅自移动。

**FurnitureItem**：`id` 文档内唯一（跨集合建议也唯一）；`kind:"furniture"`；`type` ∈ 27 个家具类型（含门/窗）；`x,y` 有限数；`rot` 有限数；`w,d` 有限且 >0；`price` 有限且 ≥0；`flat` 为 boolean，缺省 false。`name` 必须为字符串，空时显示层回退 catalog 名称。类型/尺寸非法优先拒绝导入；数值可由属性面板修改但不得保存 NaN/Infinity。

**DeviceInstance**：`id` 唯一；`kind:"device"`；`type` ∈ 15 个设备类型；`x,y` 有限；`price` 有限且 ≥0；`name` 非空字符串；`icon,color` 为显示字段，可由 catalog 校正。设备没有旋转语义（当前原型没有设备 w/d/rot），覆盖率规则以位置/类型为准并须声明为示意。

**文档不变量**：所有 id 非空且全局唯一（建议前缀 r_/f_/d_ 或沿用原型 id，只要求唯一）；不存 `selected/pending/history/derived area`；JSON 可序列化；任意模块不得原地修改入参文档；UI 状态的“选中/当前工具/缩放/视角”不属于文档。

### 3.2 兼容迁移与安全存储

- 新存储键：`zhiju.document.v2`（仅存 `DesignDocumentV2`）；保留旧键 `shd-state` 只读兼容。
- 读取顺序：新键有效 → 使用；否则尝试旧键（无 schemaVersion 的 `{rooms,items,devices}`）或导入 `version:1` → `migrateV1ToV2` 补名称、空预算/均衡目标、默认数组，保留原 id/坐标/价格。
- 未知 `schemaVersion`、结构性错误、空/损坏 JSON：返回错误结果，**不得修改当前 state / 当前 localStorage**。
- 迁移/导入成功才替换 state；进入撤销栈，可撤销回到导入前。自动保存失败返回可观察状态，UI 提示本次仅会话保存；导出仍可用。

### 3.3 `ValidationIssue`

```json
{
  "ruleId": "GEO_ITEM_OUT_OF_ROOM",
  "severity": "error",
  "title": "家具超出所在房间",
  "message": "三人沙发 超出 客厅 的边界",
  "suggestion": "把家具移回房间内，或调整房间尺寸",
  "entityRefs": [{"kind":"furniture","id":"o_demo"},{"kind":"room","id":"r_demo"}],
  "metrics": {"overflowM": 0.18}
}
```

- `ruleId`：稳定大写 ID，与规则元数据一一对应；`severity` ∈ `error | warning | info`。只有 `error` 代表硬约束未满足，会阻止候选标为可行；warning/info 是建议或信息。
- `title/message/suggestion` 必须可读且不含 `undefined`；`entityRefs` 每项指向文档中实际存在对象，可高亮定位；`metrics` 可选，仅放用于解释的数值。
- 无问题时返回 `issues: []`，不得省略结构。

### 3.4 `CandidatePlan`

```json
{
  "id": "cand:budget:seed-17",
  "strategy": "budget",
  "label": "预算优先",
  "feasible": true,
  "document": { "schemaVersion": 2, "name": "我的智能家居方案", "brief": {}, "rooms": [], "items": [], "devices": [] },
  "issues": [],
  "score": {
    "total": 82.4,
    "dimensions": [
      {"key": "budget", "label": "预算", "rawValue": 62000, "score": 95, "weight": 0.4, "contribution": 38}
    ],
    "summary": ["在预算上限内保留 18000 元余量"]
  },
  "cost": {"totalYuan": 62000, "budgetYuan": 80000, "remainingYuan": 18000, "overBudget": false},
  "tradeoffs": ["比均衡方案少配置 1 类非必要设备，预算余量更大"]
}
```

- `strategy` ∈ 四种 priority；候选 `id` 在固定输入/种子下稳定；`document` 是与当前方案独立的深拷贝，且 `name/brief` 继承输入；`feasible === (issues.every(i => i.severity !== 'error'))`。
- `score.total` 为 0–100 的加权归一结果，`dimensions` 给出原始值、0–100 子分、权重、贡献；无预算上限时 `budget` 维度不虚构节省，应按文档化策略重归一或标为不适用。
- `cost.remainingYuan = budgetYuan - totalYuan` 或 `null`；`overBudget = budgetYuan !== null && totalYuan > budgetYuan`，超预算可为 warning 而不是硬错误，由策略决定。
- `tradeoffs` 和 `summary` 来自实际计算差值，不得模板化编造不存在优势；分数相同用稳定 ID 排序。

### 3.5 `ScenarioReadiness`（阶段 4）

```json
{
  "scenarioId": "home",
  "name": "回家模式",
  "status": "partial",
  "trigger": {"satisfied": true, "deviceTypes": ["lock"], "missingDeviceTypes": [], "reason": "检测到智能门锁"},
  "actions": [
    {"type":"light","text":"玄关与客厅主灯亮起","status":"ready","deviceIds":["d_1"],"roomIds":["r_living"]},
    {"type":"ac","text":"空调开启","status":"missing","deviceIds":[],"roomIds":[]}
  ],
  "missingConditions": ["缺少智能空调设备"],
  "note": "基于已登记设备类型与房间位置的方案就绪度；不代表真实配网、协议兼容或可执行控制。"
}
```

`status`：触发和全部动作已知设备到位 = `ready`；至少一个已知条件成立但不完整 = `partial`；触发不满足或没有任何可满足动作 = `not-ready`。每条动作列出匹配的设备实例及所在房间，无法定位的触发明确说明假设（如“假设存在可配置的语音/定时入口”），不能默算具备。

### 3.6 BOM 与报告

- **BOM CSV**：UTF-8（带 BOM 以便中文 Excel）、至少列 `区域/类别/品类/数量/单价(元)/小计(元)/说明`；家具/设备按当前文档实例汇总，区域由对象中心落点判定，未归属标“未分区”；门窗也计入对应行但说明其原型属性。总价必须与预算摘要同一计算函数。
- **设计报告 HTML**：单文件可离线打开，不依赖外部资源；包含方案名、生成时间、输入目标/预算、平面摘要（可在阶段 4 用表格/内嵌快照）、分项评分、规则问题、场景就绪、BOM 及总价、固定假设与边界声明。报告只描述已采纳的当前文档，不把未采纳候选混入。
- **JSON**：导出 `DesignDocumentV2`，重新导入后几何/价格/数量一致（允许派生字段/空白格式化差异）；历史与视图状态不导出。

## 4. 规则与评分口径（阶段 3 冻结具体参数）

规则目录将有稳定 ID、类别、严重度、适用对象、解释/建议、依据。类别建议：

- `GEO_*`：有限数值、正尺寸、唯一 ID、家具是否完全落在合适房间/房间重叠等；
- `CIR_*`：入口/门扇开启区、主要通道、餐椅拉出、床边/沙发前净距等，阈值标为课程启发式或注记出处；
- `SAFE_*`：湿区附近设备、烟雾/水浸等场景适用性，仅表达“建议/缺项”，不冒充消防验收；
- `SMART_*`：设备所在房间/类型依赖、场景缺项（阶段 4）；
- `BUDGET_*`：总价与上限比较及预算解释。

每个数值规则须记录来源类型（`standard` / `manufacturer` / `course_heuristic`）与可核查引用；未能给出出处的只作透明启发式，不声称符合国标。评分维度首版从**预算、空间利用/通行、舒适、安全、便利/智能**中选可计算者，不把没有实现的维度包装成已评估。权重由 `priority` 决定并公开；候选策略必须导致可观察的差别，最终数值在 `docs/design/rules.md` 和实验证据中列明。

## 5. 状态、错误与性能边界

- 生成器输出是独立的 `CandidatePlan[]`，UI 持有 `candidates` 会话状态；取消/重新生成/采纳才改变它们，不改当前文档直到显式采纳。
- 纯核心不抛含糊异常给 UI：预期输入问题以带字段的错误结果或 issues 返回；编程错误让测试失败，不用 `catch` 静默吞掉。
- 随机/启发式搜索须接受显式 `seed` 并可复现；禁止用 `Math.random()`/`Date.now()` 影响内容决策。
- 时间/版本等元数据由平台层生成，不进入候选排序比较。
- 目标性能见 spec；先对典型示例测量多次取中位数与范围，再决定是否优化。

## 6. 契约变更流程

1. 提出者在 PR/交接文档写：改哪个字段、为什么、影响模块、兼容/迁移、需要谁审。
2. P0 裁决；P1/P3 确认实现与测试影响，涉及 UI 时 P2 确认；记一条 ADR。
3. 同步更新本文件、类型/校验测试和消费者；未同步的 schema 改动不合入。
4. 已导出的旧版本不能因契约升级而失效：必须提供迁移或明确版本拒绝语义。

**阶段 1 冻结基线**：v1.0 的“做/不做范围”、职责边界、`schemaVersion:2` 顶层结构、问题/候选/场景核心字段。具体规则阈值、评分权重、算法选型属于 P1 的受控实现决策，经 ADR 与测试确定，不视为可在代码里暗改的接口。
