# 本地运行、部署与回滚

> 主责：乔铭宇 P0（发布），黄篁 P3（部署/测试支撑）。2026-12-16 阶段 1 基线记录保留；阶段 2–4 预览与 2026-12-17 阶段 5 候选 `1.0.0-rc.1` 由受项目组授权的 AI 协作助手实现、自测并发布验证，待责任人复核。仍保持零构建静态托管；rc.1 不是经成员会签的正式稳定版。

## 1. 环境与运行

- 需要：现代桌面浏览器；本地运行建议 Python 3 或任意静态文件服务器。Node.js 仅跑纯模块测试/校验用（本机 v24.x）。**正式应用不需要 npm install、打包或 CDN。**
- 仓库：`https://github.com/yh111-svg/dazuoye.git`；在成员自己的工作目录执行：

```powershell
git clone https://github.com/yh111-svg/dazuoye.git
cd dazuoye
python -m http.server 8080
# 打开 http://localhost:8080/
```

- 阶段 1 的 `v0.1.0` 是单 HTML，可以无服务器打开作回滚；阶段 2 预览已是 ES 模块，需要 HTTP（`file://` 的模块/跨源限制不保证），统一用本地服务器或 Pages。
- 停止本地服务器用 Ctrl+C；不要将调试用的临时服务器/隧道当正式发布地址。

## 2. 正式托管（当前已生效）

- GitHub 仓库为 public；GitHub Pages 从 `main` 根目录发布，`html_url = https://yh111-svg.github.io/dazuoye/`。
- `.nojekyll` 保持静态文件原样发布；不需要构建步骤。推送新 `main` 后 Pages 自动更新，尚未验证构建完成时不能宣称已上线。
- 发布验收：实际请求线上 URL 返回 200，打开关键页面/截图，确认不是旧缓存错版；记录日期、目标提交、HTTP状态与截图。
- 阶段 1 已确认：Pages 创建成功；匿名 GET 返回 HTTP 200；无头 Edge 线上截图成功，见 [证据](evidence/STG-01.md)。
- 阶段 2 提交 `828fe67` 已推送到 `main`；推送后最初 CDN 仍短暂返回旧原型，2026-12-16 23:24:46（Asia/Shanghai）起匿名 GET 返回 200、6168 bytes 且含 `src/app.mjs`，模块 200/48336 bytes；CDP Edge 线上打开确认 `window.__zhiju.version = 0.2.0`、12 个本站资源、无运行时/控制台/资源错误，并保存实测截图。完整记录见 [STG-02 第 8 节](evidence/STG-02.md)。它是阶段 2 **待评审预览**，不是正式稳定版；不能把阶段 1 的检查当作阶段 2 已生效。

## 3. 推荐发布流程

1. 在干净克隆或确认工作区无未提交的意外文件；`git status`、`git log --oneline -5`。
2. 运行当前版本的全部测试与验收清单：`node --test tests/core.test.mjs tests/stage3.test.mjs tests/generate-hard-budget.test.mjs tests/platform/bom.test.mjs tests/platform/report.test.mjs tests/scenarios/readiness.test.mjs tests/stage5-hardening.test.mjs --test-reporter=spec`、`node tools/validate-repo.mjs`、`node tests/browser/stage2-acceptance.mjs`、`stage3-acceptance.mjs`、`stage4-acceptance.mjs`、`stage5-release-audit.mjs`（需按脚本约定启动临时 Edge/CDP；见 [测试记录](tests.md)）。
3. 更新 [CHANGELOG](../CHANGELOG.md)/发布说明/任务/证据，作者≠独立评审通过，P0 合入 `main`；不将已知失败、待人工验收草稿或 AI 自测标正式稳定版。
4. 推送 `main`，观察 GitHub Actions/Pages 状态（如可读取 API）或匿名请求线上并禁用缓存；等待构建完成，核对实际版本/内容与目标提交，不以“推送成功”代替“线上正确”。
5. 成功后给版本 tag：正式稳定版由 P0/课程交付决定；阶段 1 保留 `v0.1.0`，阶段 2–4 是 `review` 预览，阶段 5 只能先使用候选标签 `v1.0.0-rc.1`，待人工门禁满足才另议 `v1.0.0`。
6. 在证据中记录：版本/提交范围、tag 目标、URL、环境、检查结果、已知限制、回滚演练。

## 4. 回滚

- 发布提交有回归：优先 `git revert <坏提交>` 生成新提交并推送，让历史可审计、可再次回滚；或恢复上一已验收 tag 对应内容后新提交。不要强推 `main`。
- 紧急线上急救可用已验收 tag 的静态文件（GitHub Pages 前一个部署或本地静态服务器）支撑演示，并在复盘明确“这是备份版本”，不冒充新版本运行成功。
- v0.1.0 基线永久可由 tag 访问；正式版继续保留该 tag，不重打、不移动。

原则示例（实际演练的坏提交、恢复基线、命令和结果见 [STG-05 发布附记](evidence/STG-05.md#8-发布附记)；占位符不可当真实记录）：

```powershell
git fetch origin
git log --oneline --decorate -8
git revert --no-edit <bad-commit-sha>
git push origin main
# 在临时副本先行演练可加 --no-commit，检查差异/测试后再决定是否推送
# 若只是重新部署已验收基线：从 revert 提交发布，而不是改写历史或移动旧tag
```

## 5. 健康检查与证据命令

```powershell
# 匿名访问线上
$r = Invoke-WebRequest -Uri 'https://yh111-svg.github.io/dazuoye/' -UseBasicParsing -TimeoutSec 20
"HTTP=$($r.StatusCode) bytes=$($r.RawContentLength)"

# 重新查看已验收的基线 tag
git show v0.1.0:index.html | Measure-Object -Line -Character
```

阶段 1 实际所用无头 Edge 截图命令（仅本机有 Edge 时；输出路径按成员环境调整）：

```powershell
& 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe' `
  --headless=new --disable-gpu --no-first-run --hide-scrollbars `
  --user-data-dir="$env:TEMP\zhiju-edge-stage1" --window-size=1440,900 `
  --virtual-time-budget=3000 `
  --screenshot="docs\evidence\assets\stage1-pages.png" `
  'https://yh111-svg.github.io/dazuoye/'
```

Edge 可能输出与页面无关的浏览器内部导入器/任务管理器提示；需看截图与 HTTP 实际结果，不把无关 stderr 当页面故障，也不隐去真正失败。

## 6. 安全边界

- 不在仓库提交 GitHub/GCM token、cookie、私钥、飞书密钥或个人敏感数据；截图/日志先检查。
- 本机凭据仅通过 git credential helper 使用，不将 `git credential fill` 输出到聊天/证据。收尾撤销不再需要的临时访问。
- 静态站完全本地运行应用逻辑与原型的示例价；当前没有后端账户、真实智能设备凭证或网络采集。
- 阶段 1 交接保留在 [阶段 1 交接](handoffs/2026-12-16-stage-01.md)，阶段 2 的模块边界、验证结果与回滚边界见 [阶段 2 交接](handoffs/2026-12-16-stage-02.md)；任何“已上线”只在页面可访问且内容正确时写。

## 7. 阶段 5 候选发布与回滚记录

2026-12-17 已执行候选发布并实测：tag `v1.0.0-rc.1` 指向 `89ee140`，GitHub Actions Pages 构建 [`50068692340`](https://github.com/yh111-svg/dazuoye/actions/runs/50068692340) 成功；匿名响应与真实 Edge/CDP 禁用缓存复核确认线上 `1.0.0-rc.1 / 生成器1.1.0`，无本站之外资源请求。实际目标提交、标签、HTTP 数据、三张公网截图及回滚演练统一在 [STG-05 第 8 节](evidence/STG-05.md#8-发布附记)、[公网日志](evidence/logs/stage5-online.txt) 与 [回滚日志](evidence/logs/stage5-rollback.txt)。这是 AI 自测的发布候选，不是人工会签或正式稳定版。

- **静态健康检查**：匿名请求线上首页、`src/app.mjs` 与 `CHANGELOG.md`（若应为新版本）状态码/内容；核对线上 `window.__zhiju.version = 1.0.0-rc.1`、生成器 `1.1.0`；Page 资源均本站、无外部脚本、无运行时/资源错误；默认示例 7房/31家具/23设备、评分/候选/就绪度/BOM 对账仍正确。
- **真实用户路径**：禁用缓存后以临时 Edge 打开公网，点击“就绪与交付”，点击报告预览并确认 iframe 实际内容可见，切 390×844 确认交付卡片无横向溢出；保留三张公网截图和日志。只读烟测脚本为 [`stage4-online-smoke.mjs`](../tests/browser/stage4-online-smoke.mjs)，用 `ZHIJU_CDP` 指定临时 Edge 的调试地址；其历史文件名为阶段 4 沿用，期望已更新到 rc.1，不冒称新增云端写入测试。
- **回滚演练**：不直接改线上历史；用临时 worktree/副本从候选提交通过 `git revert --no-commit` 生成反向改动，确认树恢复到上一已验收提交且测试可运行/版本回退；正式发生故障时才用 `git revert` 新提交推送。不得移动 `v0.1.0` 基线或已发布候选 tag，不强推 `main`。
- **人工门禁**：候选发布不等于正式稳定版；S5 仍 `review`，S6 材料/黄篁演讲/全组试讲与答辩未完成。
