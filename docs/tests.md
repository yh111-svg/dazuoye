# 测试策略与阶段实测记录

> 主责：黄篁（测试/部署支撑，P3），乔铭宇（P0 门禁）；各工作流作者负责自己的测试。2026-12-16 阶段 2、阶段 3，2026-12-17 阶段 4、阶段 5 的实现、自测与发布验证由受项目组指令的 AI 协作助手执行，待责任人复核；第 4 节保留阶段 1 的基线观察，第 7–10 节分别记录阶段 2–5 实际执行检查。S2–S5 均为 AI 自测/候选交付待复核，S6 的成员复核、报告、课堂演讲与答辩尚未完成；测试通过不是成员会签。

## 1. 测试要回答的问题

不只问“界面能打开吗”，而是：

1. **核心计算是否正确**：硬约束失败不会被高分掩成可行；评分、预算、候选差异可解释且同输入可复现。
2. **用户数据是否安全**：导入/加载示例/自动保存失败不覆盖已有方案；迁移不丢字段；已采纳修改可撤销。
3. **用户任务是否真的完成**：非专业用户能从任务输入走到理解问题、比较与采纳候选、看清场景缺项并导出交付物。
4. **证据是否诚实**：测了什么环境、没测什么、性能是否达标、结果能否复现。

## 2. 测试层次与责任

| 层 | 对象 | 方式 | 主导/评审 | 何时成为门禁 |
|---|---|---|---|---|
| L0 文档/契约一致性 | tasks、成员/依赖、证据/本地链接、schema 字段 | 零依赖 Node 脚本；阶段 1 先做任务/链接检查 | P0 自检，P3 复核 | 每阶段提交前 |
| L1 核心单元测试 | geometry、rules、score、generate、catalog | Node 内置 `node:test` 与 `assert`；纯输入输出 | P1 编写，P3/P2 独立评审 | 核心纯模块合入前 |
| L2 数据/平台测试 | schema/migration、坏档、BOM/报告转义与合计、场景映射 | Node 测试＋固定 fixture；对导出物做解析/重载断言 | P3 编写，P1/P2 独立评审 | 平台模块合入前 |
| L3 浏览器交互回归 | HTTP 打开、2D/3D、输入、问题高亮、比较/采纳/撤销、导入导出、窄屏 | 本机 Edge/Chrome 实际事件/截图/控制台；可脚本化 CDP 或清单人工走查，记录版本与结果 | P2 主写，P3 走查，P0 验收 | 阶段 2 起每阶段 + 发布前 |
| L4 端到端/非功能 | 从零输入到报告/BOM；性能、确定性与前后对比 | 固定种子/输入重跑；重复计时取中位数/范围；异常场景 | P3 平台回归，P1 性能分析，P0 发布验收 | 阶段 5 发布前 |

**分层理由**：把规则和金额放在纯函数里，几个毫秒就能测很多边界，也不会因 Canvas 像素/字体不同误报；浏览器层专门抓 DOM、状态接线、布局、下载与用户流程，不能用 jsdom 或截图替代所有真实交互。

## 3. 核心测试用例设计（阶段 2–5 逐项落地）

### 3.1 几何/目录

- 四类旋转（含 90/270 宽深交换）和任意角度的边界计算；拿原型 `getRotatedBBox/getItemBBox` 行为作对照。
- 家具刚好贴墙/在房间内、越界 1mm、旋转后越界；家具跨房间；房间重叠/留缝/退化尺寸。
- 负尺寸、NaN、Infinity、缺少 id、重复 id、未知类型、负价；0 元/空列表不非法。
- 校验为纯函数：深比较调用前后入参未修改；无 DOM 全局也能导入运行。

### 3.2 规则/评分

- 每条规则至少一个正例、一个反例、一个边界（例如净距恰等于阈值、椅子拉出缺空间、门扇与家具冲突）。
- `issues.every(i => i.severity !== 'error')` 与候选 `feasible` 一致；硬失败候选评分再高也不可行。
- 分项权重之和/归一处理、0–100 边界、同分稳定排序；改变 priority 时权重与结果确有意变化。
- 预算上限 `null / 0 / 极少 / 充足 / 极大`；无可行解不能返回伪“成功方案”。
- 同输入同 seed 两次结果深度相等；换种稳定顺序输入不导致无意义跳变（按契约定义）。

### 3.3 候选与决策

- 至少三个候选，有量化差异（布局、配置、总价或分项分），不是同一方案换标题。
- 不同 priority 的策略选择有可验证的取舍；tradeoffs 数值与候选/基准实际差值一致。
- 原始方案在生成、切换、取消时完全不变；采纳后进入撤销栈，一次撤销恢复采纳前文档；过期候选不被误采纳。
- 生成失败/超时/无可行解 UI 有清楚说明，不能自动把坏的候选套给用户。

### 3.4 数据生命周期/安全

- v1 合法数据迁移 v2：名称、房间/家具/设备数量、id、坐标、尺寸、旋转、颜色/图标、价格不变；预算默认与 priority 默认显式。
- 损坏 JSON、空字符串、未知版本、字段类型错误、重复 id、NaN/Infinity（JSON 里可为字符串/超范围测试）均返回错误，state/localStorage 前后相等。
- 示例按钮/导入已有方案时是替换还是合并、是否确认/可撤销，以最终规格为准并测；旧自动保存不能覆盖新方案；localStorage 抛错（配额/隐私）时提示且会话内导出仍可用。
- 导出→清空/新会话→导入：几何、数量、价格、方案名和 brief 一致；撤销/重做不把只读派生值写坏。

### 3.5 场景/BOM/报告

- 场景：设备存在但不在相应房间、只有触发缺执行器、只列动作名无实例、无任何设备、跨房间多个实例；预期 ready/partial/not-ready 与缺项、设备引用准确。
- 金额：家具+设备逐行小计/品类合计=总价=评分 cost=界面；空方案 0；重复类型实例数量正确；未落房间对象正确处理。
- CSV：中文、逗号、双引号、换行、以 `= + - @` 开头文本不会被表格当公式；UTF-8 BOM；列数固定。
- 报告：只含已采纳当前文档；修改后重新生成的报告与界面一致；HTML特殊字符转义；断网无外链；含假设/局限。

### 3.6 浏览器/响应式/可访问性

- 1920×1080 左右桌面与 390×844 窄屏；截图需标明视口，不能把桌面截图当移动证据。
- 刷新回读名称/预算/priority；重新打开后 JSON 导入不报错；任务输入非法（负预算/非数）有可读提示且不写坏档。
- Tab 焦点落入关键控件可操作；错误/状态不只靠颜色；文本在常见缩放下不互相遮挡。
- 控制台检查：资源404、未捕获异常、状态更新后旧事件监听器双触发（如撤销一次退两步）需检查。

## 4. 已知基线（v0.1.0）与回归种子

以下为阶段 1 对原始原型静态阅读/浏览器快照确实观察到的现象，作为后续回归起点；**不是全量质量评估**，未测组合不得当通过：

| 编号 | 观察到的事实 | 后续应有验证 |
|---|---|---|
| B-01 | 示例加载后的桌面页面可见 7 个房间、31 件家具、23 个设备，两视图可打开；原始源码中多份等价模板 | 回归保留核心编辑能力；多候选/模板改造后重测 |
| B-02 | 390px 截图中右侧属性/统计区不在可视宽度内，顶部操作条横向被裁切，画布只显示部分户型；页面有横向溢出迹象 | 不能声称已支持手机；阶段 2 修关键裁切并重截图测量 |
| B-03 | 代码审阅发现存储读取后存在自动保存覆盖窗口；加载示例/非法或重复导入的边界需防误覆盖（见规格 FR-04/FR-05） | 阶段 2 用真实浏览器验证坏档/示例/导入前后原档与撤销；保存失败提示 |
| B-04 | 原型的自动布局是固定模板；问题提示只标红/列文字，场景按名称/判断过宽；不能据此宣称满足约束优化、可定位纠错或真实场景可执行性 | 阶段 3/4 对硬约束、可定位问题、候选差异和缺项判定逐项测 |
| B-05 | 原型没有移动端专门布局/用户可用性调研数据；不能编造满意度、效率提升或真实设备兼容性 | 报告只写实测功能/耗时/差异；未来如做用户测试须真实记录 |

阶段 1 实际已跑的检查只有仓库/基线字节校验、公开 Pages HTTP 200、无头 Edge 在线截图、任务 JSON/文档链接脚本检查（详见 [STG-01](evidence/STG-01.md)）。核心/迁移/候选/报告测试尚未存在，不勾选通过。

## 5. 测试数据与可复现性

- fixture 以小型可手算例为主（单房间/单家具/单设备），再加原型的 7 房示例作为较大集成例；避免只用随机模糊测试而无法解释失败。
- 随机/搜索算法接受显式 seed；测试中不依赖 Date 或 Math.random。输出中如含生成时间不参与相等比较。
- 性能测量记录硬件/Node版本/运行方式；同机预热后多次（建议≥7）取中位数和最慢值，与 NFR 目标对照。当前原型约百件级对象是典型量级，不用极端十万对象掩盖正常体验。
- 浏览器检查保存最终 URL、执行时间、Edge/Chrome版本、视口、操作步骤、截图/下载物；脚本失败或环境缺浏览器必须明写，不能跳过算绿。
- 证据原件在 `docs/evidence/`，大型原始日志不必全量提交，但保留可重跑命令/摘要/关键失败截图。

## 6. 阶段验收测试清单（执行后填实测）

| 阶段 | 最低必须通过 | 证据出口 |
|---|---|---|
| S1 | 原样基线 hash、远端 tag/Pages 200/截图、文档/任务结构校验 | STG-01（已做） |
| S2 | 目录/几何/schema/迁移/存储单测；旧主路径浏览器回归；名称/保存回读；窄屏 | STG-02（已执行，待复核） |
| S3 | 每规则正反边界、评分/预算/确定性/≥3候选差异；问题高亮、对比/采纳/撤销 E2E | STG-03（已执行，待复核） |
| S4 | 场景状态与缺项、金额对账、CSV/报告断网、仅已采纳文档、整链演示 | STG-04（AI已执行自测，人工演示待完成） |
| S5 | 最终回归与性能/对比指标、坏档不覆盖、构建/在线/回滚；已知缺陷清楚 | STG-05、CHANGELOG（AI 已执行自测与候选发布，待复核） |
| S6 | 黄篁主讲证据、全组演练、个人报告/贡献核对 | STG-06/答辩复盘 |

## 7. 阶段 2 已执行记录（2026-12-16，AI 执行，待复核）

实际执行环境为 Windows 11 / Node v24.16.0 / Microsoft Edge 138.0.3351.95，经本机 HTTP（8765）与临时无头 Edge/CDP（9333）验收。详细环境、断言、修正过程与截图见 [STG-02](evidence/STG-02.md)；本节只做索引，不把脚本结果当作成员本人复核。

- **L1/L2 核心单测**：`node --test tests/core.test.mjs` → **12 tests / 12 pass / 0 fail**。覆盖目录口径、v2 契约与归一化、预算整数边界、字段错误路径、v1 迁移、JSON 导入/导出、存储故障/坏档/旧键迁移、几何旋转与控制柄、确定性 PRNG、受控表单纯规则。
- **L3 真实浏览器验收**：`node tests/browser/stage2-acceptance.mjs` → **14 个步骤全部通过，exit 0**，无页面运行时错误/控制台错误/资源加载失败。覆盖首次启动、名称/预算/偏好输入与回读、真实鼠标放置/移动/旋转柄/缩放柄/Delete 及撤销重做、建议添加与设备编辑、导出下载/导入/示例替换确认、3D 切换、390×844 窄屏、保存失败、本地 v2 损坏保护和旧记录只读迁移。四张最终截图在 `docs/evidence/assets/stage2-*.png`，其中手机视口单独截图。
- **L0 仓库门禁**：`node tools/validate-repo.mjs` 检查任务 JSON、依赖/证据引用和文档本地文件链接；最终结果见 STG-02 第 6 节。它是静态门禁，不运行单测/浏览器，不代替人工评审。
- **截至阶段 2 记录的未完成项（历史）**：四名成员本人复核及独立评审；真实手机/触屏全流程、Firefox/Safari、屏幕阅读器、公网并发/压力；当时 S3 规则评分与 S4 场景可执行性/BOM/报告尚未实现。S3 已于本轮执行，见第 8 节；S4–S6 仍未完成。

## 8. 阶段 3 已执行记录（2026-12-16，AI 执行，待复核）

实际环境同第 7 节：Windows 11 / Node v24.16.0 / Microsoft Edge 138.0.3351.95，经本机 HTTP（8765）与临时无头 CDP Edge（9333）。详细交付、环境、断言、截图与边界见 [STG-03](evidence/STG-03.md)、[阶段 3 交接](handoffs/2026-12-16-stage-03.md)；原始终端结果保存于 `docs/evidence/logs/`。

- **L1/L2 核心单测**：`node --test tests/core.test.mjs tests/stage3.test.mjs --test-reporter=spec` → **30 tests / 30 pass / 0 fail / 0 skipped**（18 项新 + 12 项旧），耗时约 534 ms。新覆盖规则目录/软硬校验、旋转边界/贴边容差、覆盖规则、预算适配评分单调边界、权重归一与明细复算、四画像确定性与差异、金额账实相符、偏好/预算响应、硬冲突/无房间拒绝不伪造。原始结果：[stage3-unit-tests.txt](evidence/logs/stage3-unit-tests.txt)。
- **L3 真实浏览器验收**：`node tests/browser/stage3-acceptance.mjs` → **7 步全通，exit 0**，9 张截图，无运行时/控制台/资源加载错误。覆盖首次诊断/评分卡/4 候选（默认 79.14、top舒适85.91）；评分明细展开；真实点击定位回 2D 且选中真实对象；受控偏好/预算切换与撤销（含预算优先未设预算的黄框提示、预算优先+¥50,000 首选仍超支）；真实指针应用舒适升级、新增3设备/家具31不变/总价¥86,844/落盘/重新生成3候选/一次撤销；越界硬错误阻断候选与修复恢复；390×844 卡片可达且实际应用按钮成功。原始结果：[stage3-browser.txt](evidence/logs/stage3-browser.txt)。
- **旧流程回归**：`node tests/browser/stage2-acceptance.mjs` → **14 步全通，exit 0**；已重生成当前版本4张 `stage2-*.png`，记录：[stage2-regression-after-stage3.txt](evidence/logs/stage2-regression-after-stage3.txt)。
- **L4 算法实验（候选质量/取舍，不是性能压测）**：`node tools/stage3-experiment.mjs` 真实调用生成器输出四偏好/多预算组合，原始表保存在 [stage3-experiment.txt](evidence/logs/stage3-experiment.txt)，解读/复算/反例在 [algorithms.md](evidence/algorithms.md)。已实测：默认均衡舒适首选85.91略高于安全85.81；安全优先安全首选88.51；安全优先+50k budget撤14件仅降到¥64,017仍超支，没有强制预算内解；预算优先未设目标预算退出预算维并有提示。
- **L0 仓库门禁**：`node tools/validate-repo.mjs` 最终结果见 STG-03/提交附记；不代替单测/浏览器/人工评审。
- **尚未完成/未宣称**：四名成员会签及独立评审；真实手机触屏/全键盘/屏幕阅读器、Firefox/Safari、公网并发/压力；异步候选取消/超时状态（当前为同步计算）；S4 场景就绪度/BOM/报告、S5 最终指标/发布标签、S6 课堂演讲。预算可能全候选超支、预算优先未设目标预算时其他维度领先、空间为 AABB 面积代理等已知边界保留在 STG-03/算法实验，不用“智能”掩盖。

## 9. 阶段 4 已执行记录（2026-12-17，AI 执行，待复核）

环境同前：Windows 11 / Node v24.16.0 / Microsoft Edge 138.0.3351.95，本机静态 HTTP 与临时 CDP Edge。详细交付、设计、边界、真实下载物与逐图观察见 [STG-04](evidence/STG-04.md)、[阶段 4 交接](handoffs/2026-12-17-stage-04.md)、[设计说明](design/04-scenarios-budget-delivery.md)、[真实性评审草稿](design/04-truth-boundaries-review.md)。

- **L1/L2 核心单测**：`node --test tests/core.test.mjs tests/stage3.test.mjs tests/generate-hard-budget.test.mjs tests/platform/bom.test.mjs tests/platform/report.test.mjs tests/scenarios/readiness.test.mjs --test-reporter=spec` → **58 tests / 58 pass / 0 fail / 0 skip**（旧30 + 新28；新增 hard预算10、BOM7、report6、readiness5），约0.68秒。日志 [stage4-node-tests.txt](evidence/logs/stage4-node-tests.txt)。覆盖软/硬策略、无可行解不推荐、¥50,418/¥50,417 差一元边界、保护规则、确定性与金额账实；场景归属/去重/状态；BOM 同源/未分区/CSV转义；离线报告快照/转义/无脚本外链。
- **L3 阶段 4真实浏览器验收**：`node tests/browser/stage4-acceptance.mjs` → **9 步全通、exit 0、无运行时/控制台/资源错误**，禁用缓存后命中 v0.4.0/生成器1.1.0；12 张最终 `stage4-*.png` 覆盖 hard ¥50,000 无解、soft 超支明示、hard ¥52,000 可行、采纳同步与撤销、报告预览/下载同源、真实 BOM CSV 下载对账、旧预览过期提示、导出失败可恢复、390×844 交付/全屏报告。日志 [stage4-browser-acceptance.txt](evidence/logs/stage4-browser-acceptance.txt)。交付真实下载物位于 `docs/evidence/downloads/`。发现并修复隐藏再开 iframe 为空白的集成缺陷，最终人工确认截图真实显示报告。
- **旧流程回归**：阶段2 **14步全通**、阶段3 **7步全通**。stage3测试按真实新变化更新期望版本为0.4.0并显式选择仅提示超支后再检查旧排序，非放宽断言。日志 `stage4-regression-stage2-browser.txt`、`stage4-regression-stage3-browser.txt`；旧截图由当前版本重新捕获。
- **公网发布后真实浏览器只读烟测**：发布提交 `504957f` 的 Pages 最新构建 `built`；全新无头 Edge 138 打开公网地址并禁用缓存，`version=0.4.0 / generator=1.1.0`，默认4候选、就绪度10/12（10 ready、1 partial、1 not-ready）、BOM 47行¥78,647且与核心对账一致；真实点击“就绪与交付”、报告预览 iframe 6,613字符/0脚本/约808px高、内容可见；390×844页面及交付区滚动宽度均390，无横向溢出；无运行时/控制台/资源错误。命令 `ZHIJU_CDP=http://127.0.0.1:9340 node tests/browser/stage4-online-smoke.mjs`，日志 [stage4-online.txt](evidence/logs/stage4-online.txt)，截图 [桌面](evidence/assets/stage4-online-desktop.png)/[预览](evidence/assets/stage4-online-preview.png)/[移动端](evidence/assets/stage4-online-mobile.png)，完整附记见 [STG-04](evidence/STG-04.md) 第9节。该烟测只读，不替代上面的本地写路径验收。
- **L4 可复算实验**：`node tools/stage4-experiment.mjs` 原始输出 [stage4-experiment.txt](evidence/logs/stage4-experiment.txt)。实测¥50,000 hard 0候选/最低¥50,418；¥52,000 hard唯一预算内精简¥51,618；soft全候选标超支并仍按偏好评分；采纳舒适升级原案/后：场景10/1/1→11/1/0、BOM 47行¥78,647→50行¥86,844、核心总价一致；报告固定时间样例无script/外链。
- **仍未完成/未宣称**：成员本人复核、独立评审、真实全组演示与黄篁第一次试讲；S5 最终全链路/线上复核/发布标签、S6课堂答辩；不接真实设备/生态、不保证安装/协议/认证/安防效果，定价非实时采购，hard是保护性启发式非全局最优证明。不能把AI自测当人工签认。

## 10. 阶段 5 已执行记录（2026-12-17，AI 执行与发布候选，待复核）

环境：Windows 11 / Node v24.16.0 / Microsoft Edge 138.0.3351.95（AMD Ryzen 7 7745HX、16 逻辑核），本机静态 HTTP 与临时无头 CDP Edge；被测版本 `1.0.0-rc.1`、生成器 `1.1.0`、schema v2。完整任务、设计理由、环境、原始精确统计、逐图观察与发布/回滚附记见 [STG-05](evidence/STG-05.md)、[CHANGELOG](../CHANGELOG.md)、[交接](handoffs/2026-12-17-stage-05.md)。

- **L1/L2 最终核心、平台、边界测试**：`node --test tests/core.test.mjs tests/stage3.test.mjs tests/generate-hard-budget.test.mjs tests/platform/bom.test.mjs tests/platform/report.test.mjs tests/scenarios/readiness.test.mjs tests/stage5-hardening.test.mjs --test-reporter=spec` → **67 tests / 67 pass / 0 failed / 0 skipped**，约 **1.07s**。旧 58 + 新 9；新增不可序列化/循环/BigInt、极小/极大/一元边界、保护设备与空集合、旋转保真、模式×偏好×预算×种子组合、8 倍规模确定性。日志 [stage5-node-tests.txt](evidence/logs/stage5-node-tests.txt)。入口修复：原值先验证，异常返回 `invalid-input`；不提前 JSON 往返，避免 `NaN/Infinity` 成 `null` 被当未设预算。
- **L3 旧流程全量回归**：真实 Edge/CDP 重跑阶段 2 **14 步全通**、阶段 3 **7 步全通**、阶段 4 **9 步全通**，均 exit 0、无相关运行时/资源错误；stage3/4 仅将预期版本更新为 rc.1，未放宽规则、预算、场景或交付断言。日志 `stage5-regression-stage2.txt`、`stage5-regression-stage3.txt`、`stage5-regression-stage4.txt`；旧流程真实截图/下载物已由 rc.1 重拍。阶段 4 下载样例见 [HTML](evidence/downloads/zhiju-report-20261217-2144.html) 与 [CSV](evidence/downloads/阶段四验收%20_%20远山居-BOM.csv)。
- **L3/L4 发布审计（真实浏览器）**：`node tests/browser/stage5-release-audit.mjs` → 全部通过。首屏 7 房/31 家具/23 设备，21 个本站脚本资源、0 外部源；38 个交互控件未命名 0、无空 alt；真实 Tab 到“预览方案报告”、Enter 打开、Escape 关闭，弹层焦点与 iframe 实绘均可见。五视口 1920×1080 / 1366×768 / 1024×768 / 390×844 / 360×640 无页面横向溢出、无运行时/资源错误、31 个被测交互目标均 ≥24 CSS px。日志摘要 [stage5-release-audit-summary.json](evidence/logs/stage5-release-audit-summary.json)。发现并修复：1366px 操作区裁切 → 981–1560px 顶栏两排；iframe 隐藏再开可能空白 → 保留禁脚本并修正 sandbox/文档注入，重开/过期/移动端截图人工确认有内容。1366 首开户型自动适配 87%，360 首开 30%；工具条 390/360 局部横向滚动属已知边界，部分按钮约32px高只达到项目24px下限。
- **L4 可重复性能基准**：`node tools/stage5-benchmark.mjs`。固定示例、seed `zhiju-public-v1`、同进程冷/热计时；默认均衡 soft 4 候选冷 **14.86ms**、热中位 **1.29ms**、p95 **2.02ms**、max **2.08ms**（31 样本）；hard¥50,000 `budget-infeasible` 0 候选冷8.38ms；hard¥52,000 1 候选¥51,618冷0.96ms；舒适优先 soft冷1.89/热1.02ms；8 倍规模 56房/248家具/184设备冷 **38.04ms**、热中位 **19.23ms**、p95 **23.90ms**（11样本，中位约默认14.91倍，不任意外推）。日志 [stage5-benchmark.txt](evidence/logs/stage5-benchmark.txt)。均为核心函数计算，不含模块加载/整链渲染或用户等待，不是服务SLA。
- **原型对照边界**：`node tools/stage5-compare-prototype.mjs` 在同机 Edge 对 `v0.1.0` 固定模板布局做粒计时（冷约0.1ms、热中位0.0105ms、p95约0.0135ms、max0.022ms；101样本×200迭代）。原型只生成一套固定家具模板，不做设备增补/规则/评分/预算/多候选；v1冷调用还受先前进程调用历史影响。因此仅作量级/功能范围对照，**不声称 v1 全面更快**。原始数据 [stage5-prototype-browser.txt](evidence/logs/stage5-prototype-browser.txt)。
- **L0 门禁与文档**：`node tools/validate-repo.mjs` 验证任务 JSON、成员/依赖、证据文件与文档本地链接（最终输出与线上/回滚结果见 STG-05 第8节）。CHANGELOG、README、证据索引、部署、任务状态同步为 `1.0.0-rc.1` 发布候选；S5 五项均为 `review` 而非 `done`，S6 仍 `pending`。
- **发布、回滚与未完成边界**：GitHub Pages 候选部署、匿名读取、真实 Edge 公网复核（桌面/报告/移动）和临时副本 `git revert --no-commit` 回滚演练在 STG-05 第8节与 [stage5-online.txt](evidence/logs/stage5-online.txt) 留下结果。回滚不移动 `v0.1.0` 基线/候选标签、不强推 main。仅 Edge 138 本机实测，无 Firefox/Safari、真实手机触屏、读屏器、公网并发或渗透测试；自动化静态可访问名称/键盘路径不是完整 WCAG 认证。成员本人复核、独立评审、黄篁课堂演讲/试讲、个人报告、正式 `v1.0.0` 稳定版与课程答辩仍由人工完成，AI 不能代签。
