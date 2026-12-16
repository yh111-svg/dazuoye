# STG-03 · 阶段 3 规则、透明评分、候选生成与采纳

> 日期：2026-12-16（Asia/Shanghai）  
> 状态：**AI 协作助手完成实现、实验与自测；8 项 S3 任务为 `review`，待责任人及独立评审复核**。自测不是成员本人会签，本阶段不创建 `v0.3.0` 稳定 tag。  
> 授权/执行：用户（项目组）指示继续按阶段推进，AI 协作助手在本会话完成代码、浏览器验收、文档与实验结果；所有成员判断/会签仍留待本人。

## 1. 交付范围

| 层 | 产物 | 说明 |
|---|---|---|
| 规则与约束 | [rules.mjs](../../src/core/rules.mjs)、[validate.mjs](../../src/core/validate.mjs) | 17 条规则元数据（4 硬 / 13 软），统一 `ValidationIssue`；几何、功能覆盖与预算建议；不修改输入 |
| 透明评分 | [score.mjs](../../src/core/score.mjs) | 四偏好的公开原始权重；仅评估可用维度后归一；硬错误仍可诊断但不把方案变可行 |
| 候选生成 | [generate.mjs](../../src/core/generate.mjs) | 固定种子、四画像的确定性局部配置搜索；可比较分数/总价/改动/预算标签；只读原文档 |
| 界面与事务 | [advisor-view.mjs](../../src/ui/advisor-view.mjs)、[app.mjs](../../src/app.mjs)、[styles.css](../../src/styles.css)、[index.html](../../index.html) | 规则诊断、评分可展开明细、2D 定位、候选比较/差异、预算提示、应用候选入撤销栈；公开 `__zhiju.version = 0.3.0` 与只读观测 |
| 设计与评审 | [规则/评分/候选设计](../design/03-rules-scoring-candidates.md)、[ADR-002](../design/adr/ADR-002-rules-scoring-deterministic-candidates.md)、[AI 自查与待会签清单](../design/03-rules-scoring-review.md) | 阈值出处/假设、公式推导、跨阶段口径、反例与局限；自查不冒充人工评审 |
| 实验 | [algorithms.md](algorithms.md)、[实验原始输出](logs/stage3-experiment.txt)、[实验脚本](../../tools/stage3-experiment.mjs) | 真实函数重跑优先级/预算实验，表格可复算 |
| 测试 | [stage3.test.mjs](../../tests/stage3.test.mjs)、[stage3-acceptance.mjs](../../tests/browser/stage3-acceptance.mjs)、[最终单测日志](logs/stage3-unit-tests.txt)、[最终浏览器日志](logs/stage3-browser.txt) | 18 项新核心测试 + 7 步真实浏览器验收；含旧 12 项回归 |

阶段 3 的 8 个任务（S3-P1-01/02/03、S3-P2-01/02、S3-P3-01、S3-P0-01/02）统一记为 `review`，工作流 owner 仍分别是甘晨阳、何祉瑞、黄篁、乔铭宇；`executor` 如实记 AI 协作助手。阶段 2 的 8 项仍为 `review`，本轮没有替成员签字或改成 `done`。

## 2. 环境与基线

| 项 | 实际值 |
|---|---|
| 代码基线 | `main` 的 `2032c33aca81f4ba0760bf84853b9072f3dd9a41`（阶段 2 发布证据）；阶段 3 改动提交见发布附记 |
| 系统 | Windows 11，`Microsoft Windows NT 10.0.26300.0` |
| Node.js | `v24.16.0`；仅内置模块，无 npm 依赖 |
| 浏览器 | Microsoft Edge `138.0.3351.95`，无头 CDP，临时资料目录 `Temp\zhiju-edge-stage2` |
| 本地预览 | `127.0.0.1:8765`，CDP `127.0.0.1:9333`；仅本机测试，非公网调试端点 |
| 数据 | 原型示例归一化 fixture；演示目录价是固定占位数据，不是市场报价 |

复跑命令（仓库根目录）：

```powershell
node --test tests/core.test.mjs tests/stage3.test.mjs --test-reporter=spec
node tools/stage3-experiment.mjs
node tools/validate-repo.mjs
# 先按 docs/tests.md/STG-02 启动本地 HTTP 与临时 CDP Edge，再运行：
node tests/browser/stage3-acceptance.mjs
node tests/browser/stage2-acceptance.mjs
```

## 3. L1/L2 核心单测（最终复跑）

`node --test tests/core.test.mjs tests/stage3.test.mjs --test-reporter=spec` → **30 tests / 30 pass / 0 fail / 0 skipped**，耗时约 534 ms；最终原始记录在 [stage3-unit-tests.txt](logs/stage3-unit-tests.txt)。前 12 项为阶段 2 目录/契约/存储/几何基线，新增 18 项覆盖：

1. **规则目录**：版本、条数、唯一 ID、软硬分类、启发式与可追溯元数据完整。
2. **校验器**：真实示例 0 硬错误、4 软建议，排序稳定、可读、纯函数不修改输入。
3. **H-GEO-01**：房间实质重叠报错，≤0.02 m 属贴边容差。
4. **H-GEO-02**：旋转后的家具外包盒越界与边界容差正反例。
5. **H-GEO-03/04**：设备点位越界、实体家具重叠；flat 家具/容差贴边不误报为硬冲突。
6. **软覆盖规则**：S-FURN-01、S-LIGHT-01、S-WET-01、S-CURTAIN、S-AC、S-HUB、S-CONF 按真实房型/设备实例逐项提醒。
7. **S-CLEAR-01**：按非 flat 家具的保守占地代理；占地比例超过 0.58 才提醒。它是面积启发式，不是通道实测。
8. **对象引用**：安全、照明、空调、窗帘等建议携带真实 `objectIds`；界面不靠名称猜测关联对象。
9. **预算仅作软偏好**：超出 1 元给出建议且仍可行，等于预算不提示；规则不修改价格。
10. **预算适配评分**：分段连续单调、极端边界有限；低预算仍更便宜者得分更高。
11. **权重与复算**：四优先级原始权重行和均为 100；预算未设置时退出并按剩余权重归一；分项贡献可复算。
12. **评分语义**：示例四维分、覆盖组件、硬错误时 `feasible=false` 且不伪装、空间分/舒适安全解释可核对。
13. **生成契约**：四候选确定性、只读、降序、经 v2 schema 与硬约束复核；新增设备金额账实相符。
14. **生成语义**：舒适/安全/预算画像各自补缺或撤减，舒适/安全维度确因补点提升，预算候选不乱删基础设备。
15. **收紧预算**：优先撤下表内可选家具/舒适设备，保留照明与防护点位；不重复已有改动。
16. **种子**：同 seed 两次深相等；换 seed 只改变新对象 ID/示意坐标，原对象 ID/稳定语义不变。
17. **偏好/预算联动**：典型设置下预算、舒适、安全偏好各自让对应画像居首；输出随目标预算变化。
18. **拒绝与不伪造**：无房间、缺 schema 字段、原始硬冲突时返回明确失败/不可生成，不输出伪可行布局。

这里的“正反例/边界”主要覆盖代表性规则与契约；不是形式化证明，也不表示每条规则都另写了穷举输入。`tests/stage3.test.mjs` 是实际可审计来源。

**仓库门禁**：最终执行 `node tools/validate-repo.mjs` → exit 0，41 项任务状态为 `todo=21, review=16, done=4, blocked=0`，S1=done、S2=review、S3=review、S4–S6=pending；6 个阶段/4 位成员引用与 22 个 Markdown 的 156 个本地链接均通过。原始记录见 [stage3-repo-validation.txt](logs/stage3-repo-validation.txt)。门禁首次发现两处文档相对链接错误，已改正后复跑通过；此脚本不运行应用测试，应用结果以第 1–4 节为准。

## 4. L3 真实浏览器验收（最终复跑）

`node tests/browser/stage3-acceptance.mjs` → 7 个步骤全部通过，进程 exit 0；最终终端记录在 [stage3-browser.txt](logs/stage3-browser.txt)。脚本通过 CDP 的输入、滚动、点击、截图与状态读取执行，不是只打开首页截图；检查浏览器控制台/未捕获异常/资源加载失败。每步主要断言：

1. **首次启动**：版本 `0.3.0`；`counts={error:0,warning:4,total:4}`、`feasible=true`；评分 79.14，默认均衡、预算未评估；生成 `ok=true`，四画像顺序 comfort/safety/budget/balanced、分数 85.91/85.81/79.36/79.14；界面一条通过 verdict、4 条警告、0 错误；可展开评分与候选均显示，预算维度“不适用”、4 张候选卡、当前基线按钮禁用。
2. **透明评分明细**：默认折叠可真实点击展开，界面含公式、权重、原始/归一权重、舒适各覆盖组件与安全逐项、旋转 AABB/空间代理局限等。
3. **2D 定位**：先切到 3D，使用真实指针定位一条建议的“在 2D 中定位相关对象”；自动切回 2D，选中与 `objectIds[0]` 对应的真实对象，属性面板同步，提示已定位。
4. **偏好/预算联动**：受控字段切到安全优先 → 原案评分 78.51、首选安全加固 88.51、UI 同步；撤销/重做恢复。切到预算优先且目标未设 → 预算维度未评估并出现黄框提示（理由见局限）；目标设 80,000 → 原案 75.74、安全加固首选且预算内。再切预算优先+目标 50,000 → 原案 38.60、预算适配 31.79，首选预算精简 43.80、总价 ¥64,017、14 项改动、仍标“超预算”，没有把超预算候选假装成预算内或无解。
5. **应用候选（真实指针）**：重新载入基线后点界面按钮应用舒适升级；设备从 23→26（+3），家具仍 31、房间 7、名称/brief 不变；逐项目录价之和 ¥86,844，落盘文档与内存一致；硬错误仍 0、评分 85.91。应用后重新生成只余 3 个未无改动的候选：同为 comfort 的升级因已应用而被列为“无改动、不重复推荐”，首选安全加固 92.57（总价 ¥86,943，+¥99）。一次撤销完整恢复原文档、原档存储与 4 张候选。
6. **硬冲突与恢复**：将设备放入越界输入（x=999）后，诊断显示 1 项 H-GEO-03 硬错误且默认展开；评分 hero 标不可行；候选区不生成卡（0 张），提示“不伪造可行布局”；修复并撤销后恢复 4 个候选。
7. **390×844 窄屏**：真实移动视口宽 390，整页 `scrollWidth ≤ 390`、右栏内部有界滚动；诊断、评分、4 候选卡可达、按钮宽 >36 px；实际点移动端按钮应用首选，设备 23→26，重新生成剩 3 候选，全部内容保留，无横向溢出。该检查不等于完整触屏/屏幕阅读器无障碍认证。

**旧流程回归**：最终复跑 `node tests/browser/stage2-acceptance.mjs` → 14 步全部通过、exit 0，记录在 [stage2-regression-after-stage3.txt](logs/stage2-regression-after-stage3.txt)。2D/3D、移动旋转缩放、导出导入、撤销、窄屏、存储失败/损坏/迁移仍通过；脚本重新生成同内容的 `stage2-*.png` 作为当前版本实拍。没有将新增面板当成“旧功能不再需要回归”。

## 5. 实测截图（1600×950 桌面 / 390×844 窄屏）

全部由验收脚本以 Edge CDP `Page.captureScreenshot` 原样保存，未后期改图；人工用图像工具查看，既用作演示也保留数值断言为准。

| 文件 | 画面与证据价值 |
|---|---|
| [stage3-desktop.png](assets/stage3-desktop.png) | 默认示例：右栏规则诊断（0 硬错误 / 4 建议）、透明评分卡 79.1、候选区与四画像；2D 平面未改动 |
| [stage3-score-details.png](assets/stage3-score-details.png) | 展开评分：归一权重、贡献、覆盖组件、安全逐项、空间分与假设声明 |
| [stage3-locate-issue.png](assets/stage3-locate-issue.png) | 点击建议后回 2D 定位主卧（蓝色选中框与控制柄/尺寸标签），显示“已在 2D 中定位…”和对象 ID |
| [stage3-priority-safety.png](assets/stage3-priority-safety.png) | 安全优先：首选安全加固 88.51、总价 ¥78,746、+¥99、预算未设；与默认舒适首选不同 |
| [stage3-budget-candidate.png](assets/stage3-budget-candidate.png) | 预算优先+目标 ¥50,000：首选预算精简 43.80/¥64,017/14 项改动仍标红“超预算”；未伪造预算内候选 |
| [stage3-applied.png](assets/stage3-applied.png) | 采纳舒适升级后：顶栏“已应用…3 项改动，已保存，可撤销”，新增设备点显示，评分 85.91，原舒适画像去重并重新生成 |
| [stage3-hard-conflict.png](assets/stage3-hard-conflict.png) | 人为越界设备：红色 H-GEO-03 硬错误、评分卡不可行提示、候选区不生成卡，演示“先诊断、无可行不伪造” |
| [stage3-mobile-diagnostics.png](assets/stage3-mobile-diagnostics.png) | 390×844：规则诊断/评分卡上下堆叠，无横向裁切；可滚动至候选 |
| [stage3-mobile-candidates.png](assets/stage3-mobile-candidates.png) | 390×844：四候选卡与预算/总价/改动摘要、应用按钮完整可操作 |

## 6. 算法实验与本阶段结论

[算法实验全文](algorithms.md) 由 `tools/stage3-experiment.mjs` 的实际返回写成，并保存 [原始输出](logs/stage3-experiment.txt)。核心可复核结论：

- 默认均衡无预算：舒适升级 85.91（¥86,844）略高于安全加固 85.81（¥78,746）0.10 分，但前者多花 ¥8,098；预算精简只撤 3 项纯软装省 ¥1,900，不强行推为第一，原案 79.14 作基准。
- 舒适优先/安全优先分别让舒适升级 88.93、安全加固 88.51 居首；安全+预算 80k/100k 时首仍安全加固，预算分数/标签变化；安全+50k 时四位候选仍超支，预算精简只能从 ¥78,647 降到 ¥64,017（撤 14 项）仍高于 50k。边界公开，不声称总有预算内最优解。
- 预算优先但未设目标预算时预算维度退出，本轮示例由安全加固领先；界面黄框+浏览器断言已经公开说明并建议设预算。没有偷偷虚构预算为 0 或把预算说成硬约束。
- 固定输入/seed 深度可复现；舒适升级应用后，同一确定性生成器基于新文档不再推荐“无改动”的同画像，只留三种有实际改动候选并重新排序。这体现候选相对当前文档实时生成，而非静态推荐。

**评分口径**：默认均衡未设预算时舒适 raw30→归一40%×83.09贡献33.24；安全 raw25→1/3×80贡献26.67；空间 raw20→26.67%×72.15贡献19.24（界面分显示1位72.2）；合计四舍五入79.14。明细见 [algorithms.md](algorithms.md) 第4节。展示到 1 位小数与内部 2 位用于加权的舍入差不等于错账，但界面/报告不得把它宣称为精确到百分位的计量。

## 7. 失败边界、局限与未宣称事项

- **规则是课程启发式**：17 条元数据均注明假设/依据，未引用或冒充国标、行业认证、消防审图；AABB 相交/包含与面积占比不能代替真实通道净宽、门扇/湿区流体或设备性能计算。
- **评分权重未做用户验证**：优先级原始权重、覆盖比例、空间代理分是公开可辩论的工程选择；不是实测用户满意度、销量、节能或真实健康收益。预算适配为软分段函数，范围/公式全文见设计文档。
- **预算不一定有低价可行组**：默认示例在很紧预算下四候选可全部超支；候选预算精简只撤白名单可选对象，不是全屋组合优化。界面标注超预算并保留用户决定；不宣称满足硬预算约束。
- **候选有限、局部、不是 ML**：只生成四个策略画像，固定 PRNG 与确定性动作表；不生成新房间、不移动用户原家具、不换布局、不用大模型推理给方案打分；无可行/无改动就如实排除。不同 seed 只改变新设备 ID/示意位置，不把随机性包装成智能提升。
- **无真实控制**：智能设备只是目录实例与点位；不接米家/鸿蒙/HomeKit/真实协议，不宣称控制家电。阶段 4 才做房间级场景就绪度、BOM 与报告。
- **验证边界**：仅当前 Windows/Edge 138 headless CDP 实测与本机 Node 24.16；未做 Firefox/Safari/真手机触屏/屏幕阅读器/公网并发。390 px 是响应式基线，不是完整移动端 App。加载/生成/取消/过期状态在单页同步计算下主要是同步事务与重新生成；尚未有异步任务/超时 UI。
- **人工复核/发布**：8 项 S3 均为 `review`、尚未会签；成员本人须复核规则/权重、亲自试讲等后续仍按原计划 remain todo。阶段 4–6 尚未完成；发布/线上验证见第 8 节附记。

## 8. 发布附记

- **发布提交**：`dd1c6d05d1a4a7d3139e8407f4840ef77157c6e2`（`feat(stage3): add explainable rules, scoring and candidate assistance`），已推送 `origin/main`，本地 HEAD 与远端跟踪 ref 一致。此提交之后的本证据附记/截图属于发布后证据补录，不改变应用代码；应用发布仍以该提交为准。
- **Pages 部署**：GitHub Actions `pages build and deployment` run `49837748277`，`head_sha=dd1c6d05…`，2026-12-16 15:50:04 UTC（23:50:04 Asia/Shanghai）`completed/success`。
- **在线入口**：<https://yh111-svg.github.io/dazuoye/>。部署完成后用 Node `fetch`（带 cache-busting）实际核对：首页 HTTP 200、5978 字符、包含 `sec-diagnostics`；`src/app.mjs` HTTP 200、50248 字符、包含版本 `0.3.0`；`src/core/generate.mjs` HTTP 200。
- **线上真实浏览器复验**：将阶段 3 验收脚本的 `ZHIJU_URL` 指向线上入口，真实无头 Edge/CDP 跑完全部 **7 步通过，exit 0**；仍观察默认 0 硬错误/4 建议、79.14、四候选 85.91/85.81/79.36/79.14，并实际应用/撤销/硬错误阻断/390×844 候选操作。记录：[stage3-online-browser.txt](logs/stage3-online-browser.txt)；线上实拍：[stage3-online.png](assets/stage3-online.png)（1600×950，内容哈希与本地 `stage3-desktop.png` 相同）。
- **仍然保留的边界**：线上复验只覆盖本次 7 步与当前静态托管环境；未宣称公网多用户并发/压力、其他浏览器或移动真机；阶段 2/3 的 16 项任务仍为 `review`，需各责任人人工复核。
