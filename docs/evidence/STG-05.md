# STG-05 · 阶段 5 全链路验证与发布候选

> 授权与执行：项目组要求继续按阶段完善并最终交付，本会话的 AI 协作助手于 2026-12-17 执行阶段 5 的防御性修复、回归、性能/前后对比、可访问性审计与候选发布。负责人及成员本人复核、独立评审、全组试讲和课堂答辩尚未发生；AI 的生产与发布证据不能替代人工签认。
>
> 定位：`1.0.0-rc.1` 是可由课程小组直接试讲、演示和继续复核的**发布候选**，不是已完成全部人工门禁的正式稳定版。

## 1. 本阶段交付

| 任务 | 实际交付 | 主要证据 |
|---|---|---|
| S5-P1-01 边界/对抗输入与性能收尾 | 入口异常处理加固；新增 9 项边界/组合/规模测试；最终 67 项 Node 测试通过 | [加固测试](../../tests/stage5-hardening.test.mjs)、[测试日志](logs/stage5-node-tests.txt) |
| S5-P2-01 响应式/可访问性/交互回归 | 981–1560px 顶栏两排、小桌面略收紧工具间距；旧预览 iframe 重开空白修复；五视口与键盘路径审计；旧流程重回归 | [审计脚本](../../tests/browser/stage5-release-audit.mjs)、[审计摘要](logs/stage5-release-audit-summary.json)、[截图](#5-真实页面与审计证据) |
| S5-P3-01 端到端回归/部署健康检查 | 阶段 2/3/4 真实浏览器回归均通过；本地静态服务与真实 Edge/CDP 环境复核；部署健康检查与回滚写入 [部署说明](../deploy.md) | [回归日志](#41-旧流程全量回归)、[部署说明](../deploy.md) |
| S5-P0-01 前后对比/指标复核 | 固定示例 5 场景性能基线；同机 v0.1.0 原型计时对照并明确可比边界 | [基准脚本](../../tools/stage5-benchmark.mjs)、[基准日志](logs/stage5-benchmark.txt)、[原型对照](logs/stage5-prototype-browser.txt) |
| S5-P0-02 候选发布/版本 tag/Pages/回滚 | [CHANGELOG](../../CHANGELOG.md)、版本标识 `1.0.0-rc.1`、候选标签与 Pages 核验、回滚演练记录 | 本文发布附记、[部署说明](../deploy.md) |

阶段 5 未新增算法、页面或数据字段；生成器仍为 `1.1.0`、schema 仍为 v2。应用版本只从 `0.4.0` 前移到候选标识 `1.0.0-rc.1`，避免把待人工验收的候选冒充正式 `v1.0`。

## 2. 改动与设计理由

### 2.1 异常输入是 API 边界，不应该让界面事件崩掉

`src/core/generate.mjs` 的 `generateCandidates(input, options = {})` 现在先对原输入做 schema 验证，再执行隔离用的 JSON 快照：

- `undefined`、循环引用、`BigInt` 等不可序列化值返回 `ok:false, status:'invalid-input'`，可序列化的错误对象包含中文原因，调用方不需要捕获未约定异常。
- 没有先做 JSON 往返再验证，因为那会把 `Infinity`/`NaN` 洗成 `null`，而 `null` 是合法“未设置目标预算”，可能误把坏输入当正常；回归测试检查该区别。
- 正常可序列化输入仍按原来的纯输入语义和固定 seed 工作；异常不生成候选、不修改原方案。

### 2.2 1366px 笔记本不能把关键操作藏进横向滚动

审计先复现了一个实际问题：1366×768 下顶栏被裁切，保存/导入等操作在视口外。调整 `src/styles.css` 后：

- 981–1560px：顶栏自适应两排，品牌/视图切换/保存状态在第一排，工具栏与操作按钮在第二排；区域高度扣减 88px，不盖住画布。
- 981–1180px：工具按钮缩小水平内边距与字号，1024px 下工具条仍不需横向滚动。
- ≤980px 的既有移动底栏逻辑不变；390/360px 顶部工具条是允许的局部横向滚动，不是页面横向溢出。

### 2.3 离线报告 iframe 重开空白

阶段 4 的预览使用 sandbox iframe；在 Edge 的本地真实交互中，隐藏后重新打开时可能为空白。阶段 5 保留报告无脚本性质，调整 sandbox 组合，并在真实展示后把同一份 HTML 文档写入 iframe；验收同时检查实际可见内容/滚动高度，并人工打开最终截图确认，避免只断言 `srcdoc` 非空。旧的快照过期提示、再次预览、下载同源对账仍通过。

### 2.4 从断言版本到完整发布审计

旧阶段 3/4 的脚本只更新了 `0.4.0 → 1.0.0-rc.1` 的真实期望，其余行为断言保留。新增审计以真实浏览器测量页面/关键控件/视口与资源，不用静态计划数字代替运行结果。

## 3. 环境与复现命令

环境：Windows 11、Node v24.16.0、Microsoft Edge 138.0.3351.95、AMD Ryzen 7 7745HX（16 逻辑核）、原生 ES 模块、零构建、零第三方运行时。浏览器审计使用临时 Edge/CDP 连接；被测页面经本机静态 HTTP 服务打开。

在仓库根目录执行：

```powershell
# 最终核心/平台/边界测试（日志 stage5-node-tests.txt）
node --test tests/core.test.mjs tests/stage3.test.mjs tests/generate-hard-budget.test.mjs tests/platform/bom.test.mjs tests/platform/report.test.mjs tests/scenarios/readiness.test.mjs tests/stage5-hardening.test.mjs --test-reporter=spec

# 旧流程全回归（日志 stage5-regression-stage*.txt）
node tests/browser/stage2-acceptance.mjs
node tests/browser/stage3-acceptance.mjs
node tests/browser/stage4-acceptance.mjs

# 阶段 5 发布审计（日志摘要 stage5-release-audit-summary.json）
node tests/browser/stage5-release-audit.mjs

# 可重复基准与同机原型对照
node tools/stage5-benchmark.mjs
node tools/stage5-compare-prototype.mjs

# 文档/任务/本地链接门禁
node tools/validate-repo.mjs
```

浏览器脚本按现有阶段 2–4 脚本的 CDP 方式工作：先启动本地静态 HTTP 与临时无头 Edge，具体调试连接按各脚本的环境变量约定；它们是本项目可复现的本地验收工具，不需要安装 npm 依赖，也不是 CI 已接入的自动流水线。

## 4. 全链路验证结果

### 4.1 旧流程全量回归

真实 Edge/CDP 重跑，均 exit 0、无相关页面运行时或资源错误：

| 流程 | 结果 | 日志 |
|---|---|---|
| 阶段 2：数据/保存/导入导出/手机端 | 14 步全通 | [stage5-regression-stage2.txt](logs/stage5-regression-stage2.txt) |
| 阶段 3：规则/评分/候选/定位/采纳撤销 | 7 步全通 | [stage5-regression-stage3.txt](logs/stage5-regression-stage3.txt) |
| 阶段 4：就绪度/预算/BOM/离线报告/移动端 | 9 步全通 | [stage5-regression-stage4.txt](logs/stage5-regression-stage4.txt) |

对应旧截图和真实下载物由 rc.1 重新生成；阶段 4 样例见 [HTML 报告](downloads/zhiju-report-20261217-2144.html) 与 [BOM CSV](downloads/阶段四验收%20_%20远山居-BOM.csv)。回归保持真实默认 hard 与预算行为，未放宽财务、场景或安全断言。

### 4.2 最终 Node 测试：67/67

`stage5-node-tests.txt`：tests 67 / suites 0 / pass 67 / fail 0 / cancelled 0 / skipped 0，约 1.07 秒（旧 58 + 新 9）。新增覆盖：

1. 入口 `undefined`、循环引用、`BigInt` 等异常输入的结构化拒绝与可序列化结果。
2. 极小预算 soft 诚实超支、hard 不伪造解。
3. hard 预算差一元不可行、恰达最低价可得可行候选。
4. 最大合法预算与越界/负数/非整数预算的 schema 拒绝。
5. 最低价候选不撤保护设备、基本家具与每房必要配置。
6. 空房间与全空集合的有界评分/保守输出及无房间拒绝。
7. 旋转几何保真：生成器不改原家具角度/位置，不虚构房间。
8. 模式×偏好×预算×种子组合性质与两次调用逐字节一致。
9. 8 倍规模（56 房间、248 家具、184 设备）每案零硬错误且结果确定。

### 4.3 真实发布候选审计

[摘要 JSON](logs/stage5-release-audit-summary.json) 记录的真实观测（2026-12-17，Edge 138）：

- 首屏 `version=1.0.0-rc.1`、`generator=1.1.0`；默认示例 7 房间 / 31 家具 / 23 设备。
- 加载本站脚本资源 21 个，外部源 0，页面初始无横向溢出。
- 静态可访问名称审计：38 个交互控件中未命名 0；无空 alt 图片；dialog 的 `aria-labelledby=report-preview-title` 目标存在。
- 真实键盘路径：Tab 到“预览方案报告”，Enter 打开对话框；初始焦点是弹层内“关闭”按钮，实际 iframe 可见并含报告；Escape 关闭。
- 5 个视口：1920×1080、1366×768、1024×768、390×844、360×640。各 `documentElement/body` 宽等于视口，关键元素溢出 0；31 个被审计目标均满足项目 24 CSS px 下限；无运行时/资源错误。
- 1366×768 下工具条宽 1342px 且完整可见；1024×768 工具条 1000px 可见。390/360px 工具条是局部横向滚动（滚动宽 1037，可见约 370/340），页面本身不溢出。360px 移动端首次打开自动适配 30%，全户型可见。
- 弹层实际 iframe 约 1178×808px、`srcdoc` 约 24.6KB；视觉截图与 DOM 检查同时确认，不是仅有属性而无内容。

**诚实边界**：以上是自动化静态审计与真实键盘路径，不是完整 WCAG/屏幕阅读器/真实触屏/全浏览器认证。部分按钮高度约 30–32px，只达到本项目采用的 24px 最低操作尺寸而非 44px 舒适尺寸；移动端顶部工具条仍要横向滚动。未实测 Firefox、Safari、真实手机触屏、屏幕阅读器或公网高并发。

## 5. 真实页面与审计证据

以下为 Edge CDP 截图的真实页面，均由 rc.1 生成、未编辑；既有 `stage2-*`、`stage3-*`、`stage4-*` 也由阶段 5 回归重拍。

| 文件（`docs/evidence/assets/`） | 视口与观察 |
|---|---|
| `stage5-desktop-1920.png` | 1920×1080 首屏；v1.0.0-rc.1，诊断/评分/候选及就绪度、交付区可达 |
| `stage5-keyboard-focus.png` | 1920×1080，真实 Tab/Enter 打开的离线报告预览，对话框焦点与内容均可见 |
| `stage5-laptop-1366.png` | 1366×768 首次打开；顶栏两排，无需横向滚动即可见全部工具/保存等操作，户型按可用画布适配 |
| `stage5-narrow-360.png` | 360×640 首次打开；首屏无页面横向溢出，全户型适配，底部组件抽屉可滚动 |
| `stage5-narrow-report.png` | 360×640 报告弹层；全屏可读、关闭按钮可见，报告标题与摘要真实渲染 |

另外，旧证据截图重拍后以及阶段 5 新截图均为真实页面输出；[审计摘要](logs/stage5-release-audit-summary.json) 的尺寸数据与截图相互对应。

## 6. 性能与前后对比

### 6.1 同机可重复基准

条件：`generateCandidates(input, options)`，固定默认示例（fixture 摘要 8477 字符）、种子 `zhiju-public-v1`、生成器 1.1.0；同进程首次冷调用 1 次，预热后逐次 `performance.now()`，默认场景 31 个热样本，8 倍规模 11 个热样本；不含模块加载、JSON 序列化、浏览器渲染或用户等待。

| 场景 | 状态 | 候选 | 冷调用 ms | 热中位 ms | p95 ms | 最大 ms |
|---|---|---:|---:|---:|---:|---:|
| 默认均衡 / soft / 未设预算 | ok | 4 | 14.86 | 1.29 | 2.02 | 2.08 |
| 均衡 / hard / ¥50,000（无解） | budget-infeasible | 0 | 8.38 | 1.10 | 1.75 | 1.90 |
| 均衡 / hard / ¥52,000 | ok | 1 | 0.96 | 1.29 | 1.96 | 1.97 |
| 舒适优先 / soft / 未设预算 | ok | 4 | 1.89 | 1.02 | 1.54 | 1.62 |
| 8 倍规模 / 均衡 / soft | ok | 4 | 38.04 | 19.23 | 23.90 | 23.90 |

默认场景首个结果冷调用 14.86ms，全部四候选远低于任务目标 ≤1000ms / ≤3000ms（这是核心函数计算时间，不是端到端用户操作时间或服务 SLA）。8 倍规模热中位约为默认的 14.91 倍，仍在本机毫秒级，但不据此外推任意规模；无可行解返回 0 候选是正确行为，不是性能失败。原始逐场景候选构成见 [stage5-benchmark.txt](logs/stage5-benchmark.txt)。

### 6.2 与 v0.1.0 原型：量级对照，不是全面性能竞赛

原型在真实浏览器中只生成一套固定家具模板：7 房、31 家具，计时范围 `state.rooms.flatMap(autoLayoutRoom)`（冷约 0.1ms、热中位约 0.0105ms、p95约0.0135ms、101 样本、每样本循环 200 次抵抗计时粒度），不含全量写回/渲染，也不做设备增补、规则诊断、透明评分、预算、四候选或深度校验。v1 的冷计时也已含进程内前面的调用历史；两边共同点与差异完整写在 [stage5-prototype-browser.txt](logs/stage5-prototype-browser.txt)。

因此结论是：**v1 在增加规则/评分/多候选等能力后仍是本机毫秒级交互基础，没有把轻量模板原型比较包装成“全面更快”**。不报告用户满意度、收入、商业收益、真实节能或未测转化率；没有真实用户试验，就不能编造。

## 7. 已知缺陷、限制与待人工事项

- **已复现并修复**：1366px 顶栏第二个动作区被裁切；报告预览隐藏后再开可能空白。两者均有最终真实截图/审计与旧流程回归。
- **保留为已知限制**：移动端工具条局部横向滚动；部分按钮尺寸仅约 32px 高；极端大户型/任意预算未做全覆盖证明；浏览器内同步计算无异步取消/进度条；仅 Edge 138 桌面实测。
- **规则/场景/价格边界沿用前阶段**：规则/权重是为课程场景定义的公开启发式，不是国家/行业标准或专业安防认证；场景只做文档实例与几何/类型匹配，不控制真实设备、不校核协议/安装/隐私/效果；价格是固定目录展示价，不是实时报价或采购承诺；BOM/报告为当前已采纳文档快照，不保证后续编辑自动同步；hard 是保护性启发式，不是全局最优求解器。
- **人工门禁未完成**：四名成员本人复核各自任务、P0/轮转独立评审、黄篁课堂演讲/试讲与全组计时演练、真实答辩及贡献确认，均需要本人履行，不因本文件或标签改为 rc.1 而消失。S5 各任务只能标 `review`（AI 已交付待复核），S6 保持 `pending`。

## 8. 发布附记

### 8.1 候选提交、标签与 Pages

**已发布并实测（2026-12-17，Asia/Shanghai）。** 候选版本为 `1.0.0-rc.1`，生成器仍为 `1.1.0`。

- **候选提交与标签**：annotated tag `v1.0.0-rc.1` 的标签对象为 `d8feb65441f33feec8df3b5164c98b1c941e75a6`，解引用目标为 `89ee140afdc05c79033d990569d034f2d9bef012`；`git ls-remote --tags origin` 已核对远端标签对象与目标。该目标包含实现/证据提交 `c553941b94942731bcceea605b1710195c59cb9e` 与发布文档提交 `89ee140`。标签不移动；本节回填与后续发布附记提交只更新文档，不改变标签所指候选树或应用版本。
- **Pages 构建**：GitHub Actions `pages build and deployment`，run [`50068692340`](https://github.com/yh111-svg/dazuoye/actions/runs/50068692340)，`head_sha=89ee140afdc05c79033d990569d034f2d9bef012`，`status=completed`、`conclusion=success`。Pages 由 `main` 的仓库根目录直接发布，无构建步骤或第三方运行时。
- **匿名部署健康检查**：对 `https://yh111-svg.github.io/dazuoye/` 匿名请求，首次轮询仍为旧页面，约 30 秒后核对到 `src/app.mjs` HTTP 200、59,063 字节且含 `1.0.0-rc.1`；`CHANGELOG.md` HTTP 200、5,516 字节且含 rc.1 说明。这里记录的是当时实际响应，不以本地通过推断公网已更新。
- **真实 Edge 公网复核**：在全新临时 profile 启动 Edge 138.0.3351.95/CDP，禁用缓存后运行只读烟测 [`stage4-online-smoke.mjs`](../../tests/browser/stage4-online-smoke.mjs)（历史文件名沿用，期望已改为 rc.1）；原始输出见 [stage5-online.txt](logs/stage5-online.txt)。`PUBLIC_SNAPSHOT` 读到 `version=1.0.0-rc.1`、`generatorVersion=1.1.0`、默认示例 7 房间/31 家具/23 设备、`budgetMode=hard`、`policyEnforced=false`、4 个候选、场景就绪 10 项、部分就绪 1 项、未就绪 1 项、合计 ¥78,647 且 BOM 对账一致。`PUBLIC_UI` 读到 12 张就绪卡的汇总、交付区可见、外部资源请求为 0；390px 下页面/左右栏/交付卡宽度均为 390，按钮宽 177/177/360 且交付卡可滚动。报告预览真实渲染，iframe 文本长度 6,613、脚本 0。三张公网实拍已人工查看：[桌面](assets/stage5-online-desktop.png)、[报告预览](assets/stage5-online-preview.png)、[390px 移动交付区](assets/stage5-online-mobile.png)。

以上证明 rc.1 在候选提交对应的 GitHub Pages 地址可匿名访问并完成关键只读路径；不表示四名成员复核、独立评审、全组试讲或正式稳定版 `v1.0.0` 已通过。

### 8.2 回滚方式与演练

正式发生故障时由维护者确认后执行 `git revert <坏提交>` 并推送为新提交，不强推 `main`、不移动已发布标签；紧急降级优先用前一个已验收 Pages 构建或同版本本地副本，并明示降级。本次没有实际撤销线上候选。

2026-12-17 已在不影响主工作区的 detached 临时 worktree 中真实演练，原始输出见 [stage5-rollback.txt](logs/stage5-rollback.txt)：

1. 从 `v1.0.0-rc.1`（`89ee140`）建立隔离 worktree，执行 `git revert --no-commit 89ee140 c553941`，反向应用发布文档与实现两笔提交，exit 0，无冲突。
2. `git diff --exit-code 86a548f --` exit 0：回滚后的工作树与此前已验收的阶段 4 提交 `86a548f` 完全一致；`src/app.mjs` 回到 `APP_VERSION = '0.4.0'`。
3. 用回滚树运行旧核心/阶段 3/硬预算/平台/场景六套 Node 测试，**58/58 pass**、exit 0。
4. `git worktree remove --force` 清理临时目录；主工作区、远端 `main`、`v1.0.0-rc.1` 与原始基线标签均未改动，也未推送回滚提交。本演练验证可恢复性，不将演练当成实际生产回滚。
