# STG-02 · 阶段 2 实现与自测证据

> 日期：2026-12-16（Asia/Shanghai）  
> 状态：**实现完成，自测通过，待负责人及独立评审复核**。本证据不把自测写成成员会签，不宣称正式移动端或设计智能能力。  
> 执行：受项目组指令的 AI 协作助手；代码及本证据随阶段 2 提交进入 `main`。

## 1. 交付范围

- 入口：[index.html](../../index.html) + [src/app.mjs](../../src/app.mjs) + [src/styles.css](../../src/styles.css)，原生 ES 模块，经 HTTP 加载，不依赖打包器、CDN 或第三方运行时。
- 核心：[core/catalog.mjs](../../src/core/catalog.mjs)、[geometry.mjs](../../src/core/geometry.mjs)、[random.mjs](../../src/core/random.mjs)、[schema.mjs](../../src/core/schema.mjs)、[storage.mjs](../../src/core/storage.mjs)。
- 交互/渲染：[plan-form.mjs](../../src/ui/plan-form.mjs)、[scene2d.mjs](../../src/render/scene2d.mjs)、[scene3d.mjs](../../src/render/scene3d.mjs)、[shapes2d.mjs](../../src/render/shapes2d.mjs)。
- 核对与说明：[设计说明](../design/02-controlled-editing-and-persistence.md)、[阶段交接](../handoffs/2026-12-16-stage-02.md)、[任务清单](../tasks/tasks.json)。
- 回归脚本：[核心单元测试](../../tests/core.test.mjs)、[浏览器验收](../../tests/browser/stage2-acceptance.mjs)、[仓库自检](../../tools/validate-repo.mjs)。

阶段 2 的 8 项任务统一记为 `review`：AI 已交代码、测试与交接，但负责人本人复核/独立评审尚未发生。阶段状态为 `review`，不创建 `v0.2.0` 稳定 tag。

## 2. 环境与基线

| 项 | 实际值 |
|---|---|
| 起点 | `main` 的 `c231b44c32dbbf18c26561d57350aa951a5998d4`（阶段 1 文档提交）；`v0.1.0` 原始原型仍可用 `git show v0.1.0:index.html` 恢复 |
| 操作系统 | Windows 11，`Microsoft Windows NT 10.0.26300.0` |
| Node.js | `v24.16.0`；只用内置 `node:test`、`node:assert/strict`、`fetch`、`WebSocket` |
| 浏览器 | Microsoft Edge `138.0.3351.95`，无头 Chromium/CDP，临时用户资料目录 `Temp\zhiju-edge-stage2` |
| 预览 | 仅本机 `127.0.0.1:8765` 静态预览 + `127.0.0.1:9333` CDP；公网检查另见部署附记 |

## 3. L1/L2 核心单元测试

在仓库根目录执行：

```powershell
node --test tests/core.test.mjs
```

最终结果：**12 tests / 12 pass / 0 fail / 0 skipped**，最近一次耗时约 283 ms（复跑波动约 0.28–0.30 s）。通过项：

1. `catalog: 27 furniture, 15 devices, 8 rooms; keys match types; legacy snapshot counts` —— 目录口径与原型 27 家具/15 设备/8 房间、7 房示例 31 件家具/23 个设备一致。
2. `schema v2: valid document is normalized, display fields corrected, not mutated` —— 归一化、目录显示字段纠偏、输入不被原地修改。
3. `schema v2: top-level contract, budget boundaries, priorities and names` —— 版本、名称、四优先级、预算边界；整数人民币元；未知版本/非白名单被拒绝。
4. `schema v2: malformed rooms are rejected with path-specific errors`。
5. `schema v2: furniture and device field constraints` —— 家具/设备类型、尺寸、价格、位置、重复 ID 等约束。
6. `migration: raw old storage and version:1 exports preserve geometry and prices` —— 旧键/旧导出只读迁移，几何与价格保留，默认值补齐。
7. `import parsing and serialization: round trip, invalid JSON, unknown/suffixed fields`。
8. `storage: valid v2 saves only to new key; failures are explicit and non-writing`。
9. `storage: read order, legacy is read-only, corrupt records preserved and rejected`。
10. `geometry: round trips, rotation-aware bounds and hit helpers` —— 旋转边界、命中/控制柄与局部坐标、吸附等。
11. `random: deterministic, seed-sensitive, uniform range` —— 同 seed 可复现，不同 seed 分流，FNV-1a 散列基准值。
12. `plan form: controlled budget/name parsing matches the v2 contract` —— UI 解析与 v2 同口径；空白→`null`，`0`/上限合法；负数/小数/科学计数/千分位/全角数字等拒绝；名称去空白 1–80。

过程中发现并修正：核心 schema 最初允许小数预算而 UI 拒绝小数。最终把核心条件收紧为 `Number.isInteger(...)`，加入 `1.5`、`49999.99` 拒绝断言及表单纯规则测试。上表为修正后的最终复跑结果。

## 4. L3 真实浏览器验收

运行前提：仓库根目录由 HTTP 提供（端口 8765），已启动一个带 `--remote-debugging-port=9333` 的 Edge 临时无头实例。示例命令：

```powershell
# 终端 A：在 dazuoye 根目录
python -m http.server 8765 --bind 127.0.0.1

# 终端 B：仅测试使用的独立配置目录，不接触日常浏览器资料
& 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe' --headless=new `
  --remote-debugging-port=9333 --user-data-dir="$env:TEMP\zhiju-edge-stage2" `
  --no-first-run --disable-gpu --window-size=1600,950 about:blank

# 终端 C：读取页面真实事件、断言并更新截图
node tests/browser/stage2-acceptance.mjs
```

可用环境变量 `ZHIJU_URL`、`ZHIJU_CDP` 覆盖预览/CDP 地址；未指定第二参数时截图写入 `docs/evidence/assets/`（见第 5 节）。脚本使用 CDP 的鼠标/键盘/对话框/下载/Binding 事件，不是只 `evaluate` 一次快照。最终结果：**ALL BROWSER ACCEPTANCE STEPS PASSED**，进程 exit 0。14 个步骤：

1. **首次启动**：清空源后本地两键均空 → 载入示例基线（7 房/31 家具/23 设备，95.8㎡）并写合法 v2；页面可用。
2. **方案名称**：真实输入控件中空白被拒并保留旧值；有效值去首尾空格、写回/落盘；撤销/重做同步更新受控表单。
3. **目标预算**：输入负数、小数、非数字、超 `100000000` 被拒绝且不改主状态/持久化；`0` 与 `50000` 合法并更新摘要；留空为 `null`。
4. **目标偏好**：四种枚举受控，切到其他值落盘并刷新后回读保持一致；撤销回到原值并更新 UI。
5. **真实指针编辑**：用 CDP 鼠标事件点选左侧组件卡，再点画布放置；验证当前文档新增对象并落盘，撤销/重做正确。随后重新点选新增家具，真实拖动移动（坐标变化且落盘、可撤销/重做）；从旋转柄拖到右侧（角度按 15° 吸附并落盘、可撤销/重做）；从旋转后的缩放柄沿外向拖动（宽深同时增大并落盘、可撤销/重做）；以真实 `Delete` 键删除并验证撤销/重做。最终恢复该家具，供后续步骤作为基线。全程无控制台错误。
6. **建议添加与设备编辑**：固定示例上建议列表为空；导入移除某执行器的夹具后建议出现，采纳后添加对应设备且结果确定；设备坐标受控更新并落盘。
7. **导出 JSON**：触发实际导出，校验下载 Blob 为规范 v2，名称/预算/偏好与当前一致；无派生统计字段。
8. **导入 JSON**：非法文件不改当前文档/存储且不弹覆盖确认；合法 v2 文件弹一次确认，确认后恢复内容并可一次撤销回旧方案。
9. **载入示例替换**：点击示例出现确认；取消不改；确认替换，再撤销恢复完全等于替换前文档与存储。
10. **3D 与切回**：切到自研 3D 场景完成渲染并切回 2D，保持无运行时错误、无资源加载失败。
11. **390×844 窄屏**：页面宽度断言无整页横向溢出；左右栏纵向堆叠、核心方案表单和底部抽屉可达；滚动到方案信息截取 [stage2-mobile-plan.png](assets/stage2-mobile-plan.png)；恢复桌面视口。
12. **保存失败**：故障注入使 `localStorage.setItem` 抛异常；仍能修改内存文档，但状态明确变成“本地保存失败 · 本次会话有效”，不显示已保存。
13. **v2 损坏**：写入无效 v2 后重载；显示可读错误横幅、载入示例仅供会话、原字符串原样保留；后续编辑不触发覆盖写。
14. **旧版本地记录迁移**：只写旧键 `shd-state` 后打开；迁移为 v2 默认值并写新键，旧键原文逐字不动；旧数据含家具、设备、房间的几何/价格得以保留。

过程中实际失败与修复：

- 首次运行在旧版迁移夹具失败：夹具漏了 v1 必需的 `kind`（先提示 `items[0].kind`，补齐后又提示 `devices[0].kind`）；修正夹具后通过。产品迁移代码没有被放宽。
- 示例总价高于 50000 时，旧断言把“超预算”误期待为“预算余量”；最终按实际金额校验超预算提示，并用 100000 校验有余量。建议列表在示例灯具/窗帘已齐全时为空的预期改为用缺执行器夹具触发。
- 快速连续 `Page.reload` 曾读到上一文档；验收改为轮询新页面标记与模块初始化完成后才断言。不是产品刷新失败。
- 完成后把核心预算契约收紧为整数并补测试，随后再次完整跑过 12 项核心测试与 14 步浏览器验收。
- 补真实控制柄编辑时发现：普通对象命中先于已选家具的控制柄判断，而旋转柄在对象轮廓外，可能落入空选/平移或误拖背后对象。已在 `src/app.mjs` 的 `pointerdown` 中改为优先检查已选家具的旋转/缩放柄，再用普通命中；扩充后的真实指针步骤通过。为让 CDP 按实际视口定位控制柄，`window.__zhiju` 增加只读的 `getViewport()`（视口对象的浅拷贝），不提供文档写入或内部方法。

## 5. 截图与人工查看

以下为本次脚本最终复跑产生的 PNG；已用图像查看工具人工核对可见内容，图片未后期编辑。它们是实测辅助，不代替状态断言。

| 文件 | 视口/内容 |
|---|---|
| [stage2-desktop.png](assets/stage2-desktop.png) | 1600×950，桌面 2D 平面、示例、受控方案信息/属性/统计/清单和持久化状态 |
| [stage2-3d.png](assets/stage2-3d.png) | 1600×950，同一应用切到 3D 场景并回存当前文档 |
| [stage2-mobile.png](assets/stage2-mobile.png) | 390×844，窄屏顶栏换行、画布与底部组件抽屉；不是只有桌面截图 |
| [stage2-mobile-plan.png](assets/stage2-mobile-plan.png) | 390×844，窄屏滚动到方案名/预算/偏好与统计区，证明右侧内容未被裁掉而是纵向堆叠 |

诚实限制：390 px 需要滚动，画布仍然更适合桌面指针操作；没有移动端全键盘/触屏全流程或真实手机硬件测试。界面上的静态场景数量不是阶段 4 的审查结论。

## 6. 文档/仓库门禁

执行 `node tools/validate-repo.mjs`。该脚本检查任务 JSON/状态/依赖/证据引用和 README/文档的本地链接；阶段状态允许 `pending/in_progress/review/done`，任务 `review/done` 均必须有实际存在的证据。它不运行应用测试、更不替代人工评审。最终输出如下：

```text
tasks: 41 项；状态 todo=29，in_progress=0，review=8，done=4，blocked=0
stages: S1=done，S2=review，S3=pending，S4=pending，S5=pending，S6=pending
tasks: 6 个阶段；4 位成员；ID/依赖/阶段/证据引用检查完成
docs: 16 个Markdown文件；检查本地文件链接 75 个（发布附记与实测截图纳入后复核）
entry: index.html 6168 bytes
OK：任务结构/引用与文档本地链接全部通过（此脚本不运行应用测试）。
```

以上门禁实际 exit 0。完整测试、真实指针、下载/导入与仓库门禁均由项目组授权 AI 助手执行，不是四名成员本人会签。

## 7. 证据边界与下一步

- 自测通过不代表四人已复核，也不等于正式 `done`；建议各负责人按任务清单的验收项复核，有问题在飞书/GitHub 记录后由负责人修订。
- 阶段 3 只在阶段 2 已自测的规范文档/几何/确定性 PRNG 上继续；不会把现有静态“智能布局”换成宣称有优化能力的评分/候选。
- 线上 Pages 如指向本阶段提交，它仍是“待评审预览”。回滚点是原始原型 `v0.1.0` 或上一阶段提交，不使用强推。

## 8. 发布附记：阶段 2 Pages 预览已核验（2026-12-16）

- 首次提交发布：`828fe67 feat(stage2): deliver modular reliable editing preview`，已推送到 `origin/main`（远端前一条为阶段 1 的 `c231b44`）；未创建稳定发布 tag，`v0.1.0` 基线未移动。
- 推送后轮询匿名请求 `https://yh111-svg.github.io/dazuoye/index.html?poll=…`：起初 CDN 仍返回旧原型 108365 bytes；至 2026-12-16 23:24:46（Asia/Shanghai）起返回 HTTP 200、6168 bytes、包含 `src/app.mjs`；同一时刻 `src/app.mjs` 返回 HTTP 200、48336 bytes，含阶段 2 的 `getViewport` 与优先命中控制柄修正。随后用无缓存 CDP Edge 打开线上地址，页面 `window.__zhiju.version === '0.2.0'`，加载 12 个本站资源，无运行时/控制台错误/资源加载失败，显示“已保存到本机”与受控方案表单。
- 线上实际截图 [stage2-pages.png](assets/stage2-pages.png)（1570×854，CDP `Page.captureScreenshot` 原样保存；已人工查看可见阶段 2 顶部/右侧方案信息、平面与统计）。它是当前预览的实际截图，不替代本机可重复验收。
- 以上说明 Pages 已发布阶段 2 **待评审预览**，不等于独立评审通过或正式 `v1.0` 发布；如后续页面回滚，优先按 `docs/deploy.md` 用 revert，不修改基线 tag。
