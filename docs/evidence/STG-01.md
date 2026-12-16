# STG-01：阶段 1 启动与基线发布实测

- **日期/时区**：2026-12-16，Asia/Shanghai。
- **授权/执行**：乔铭宇授权 AI 协作助手在本工作区执行；不是甘晨阳、何祉瑞、黄篁的提交或会签。分工为 P0 提案，其他成员确认仍为 `S1-ALL-00`（todo）。
- **范围**：公开 GitHub 仓库、原样归档、tag、GitHub Pages、在线访问与截图、规格/架构/协同/任务文档、静态仓库校验。**不含**任何新功能实现、跨人评审、真实用户测试或课堂演讲。

## 1. 仓库与原样基线

| 检查 | 实际结果 |
|---|---|
| 远端可访问 | `https://github.com/yh111-svg/dazuoye` 为 public，初始为空，默认分支 main |
| 原文件 | 组员前期目录中的 `smart-home-designer.html`，108,365 字节 |
| 入仓文件 | `index.html`，108,365 字节；`index.html` 2750 行（`git show --stat v0.1.0`） |
| 原文件 SHA-256 | `CD86972E7BB6968BF7353C39AC331398E7C8EBDF7655E94D16DB83EC79BCD62C` |
| 入仓/HEAD SHA-256 | 同原文件；`Get-FileHash -Algorithm SHA256 -LiteralPath 'index.html'` |
| 基线提交 | `118c6e3316e54e537ec5a7a0d0d715a5036da8fa`，`chore: import verified v0.1.0 prototype baseline` |
| 注解 tag | `v0.1.0` → 解引用为上述提交；`git ls-remote` 返回 tag 对象 `9fafe72b9b23cfc5013fcc06b308212dc684bead` 与 peeled commit |
| 远端同步 | 基线提交与 tag 已推送；阶段 1 后续文档另有提交，`v0.1.0` 始终指向原始基线 |

对比命令：

```powershell
$src = 'D:\deepseek工作区\期末小组作业\2026-12-16-21-35-07\2026-12-16-21-35-07\smart-home-designer.html'
(Get-FileHash -Algorithm SHA256 -LiteralPath $src).Hash
(Get-FileHash -Algorithm SHA256 -LiteralPath 'index.html').Hash
git rev-parse 'v0.1.0^{commit}'
git ls-remote origin refs/heads/main refs/tags/v0.1.0 'refs/tags/v0.1.0^{}'
```

## 2. GitHub Pages 在线访问与渲染

- 通过 GitHub REST Pages API 为 `yh111-svg/dazuoye` 创建站点，source=`main`、path=`/`；响应 `html_url=https://yh111-svg.github.io/dazuoye/`。
- 创建后首次状态曾为 `null`（构建未完成），**没有在此时声称上线**；随后匿名 `Invoke-WebRequest` 得到 **HTTP 200**。
- 再取回线上 HTML 保存到本机临时文件：108,365 字节，SHA-256 与入仓及原始文件相同，证明当时线上是可核对的原始基线，而非仅相似页面。
- 使用本机 Microsoft Edge 无头模式访问真实线上 URL，得到 1440×900 PNG：[stage1-pages.png](assets/stage1-pages.png)。人工查看截图：页面标题“智居设计 / SMART HOME STUDIO”、2D/3D 切换、家具目录、示例平面图、预算统计、智能场景侧栏均完整呈现，无整页白屏。
- 截图文件 SHA-256：`E7D19F39704F0845C037EB23A40C367938FF78634135C2511E2CA653FCC13E2E`。截图是初始桌面状态观察，不证明所有按钮/窄屏/导入导出通过。

```powershell
$tmp = Join-Path $env:TEMP 'zhiju-stage1-online.html'
Invoke-WebRequest -Uri 'https://yh111-svg.github.io/dazuoye/' -OutFile $tmp -UseBasicParsing -TimeoutSec 20
(Get-Item $tmp).Length
(Get-FileHash -Algorithm SHA256 -LiteralPath $tmp).Hash
# 截图命令与注意事项见 docs/deploy.md 第 5 节
```

说明：无头 Edge 的 stderr 有浏览器自身的导入器/任务管理器诊断提示；截图文件实际写出且页面可见，HTTP/字节校验通过。没有把 stderr 隐藏成“零警告”，也没有把无关浏览器提示当页面业务错误。

## 3. 文档与任务结构校验

零依赖只读脚本 `tools/validate-repo.mjs` 检查：任务 JSON 可解析、41 个任务 ID 唯一、41 项 owner/role/状态/阶段/依赖/证据引用、6 个阶段、4 位成员；Markdown 本地文件链接；入口文件存在。它不运行应用功能测试。

```powershell
node tools/validate-repo.mjs
```

实际结果（最终复跑见本次阶段 1 发布交接）：

```text
tasks: 41 项；状态 todo=37，in_progress=0，review=0，done=4，blocked=0
tasks: 6 个阶段；4 位成员；ID/依赖/阶段/证据引用检查完成
docs: 13 个Markdown文件；检查本地文件链接 31 个
entry: index.html 108365 bytes
OK：任务结构/引用与文档本地链接全部通过（此脚本不运行应用测试）。
```

## 4. 真实结论与未做事项

- **已做**：P0 授权基线、Pages 可用性/同字节验证、在线渲染截图、文档草拟、静态校验。`tasks.json` 中阶段 1 P0 的 4 项完成；其余 37 项仍 todo（包括全组确认、阶段 2–6）。
- **未做**：未修改原始功能代码；未完成模块化、迁移、多候选、场景、报告或正式课程版本；未进行独立 P4 评审；其他三位成员尚未确认/执行其分配任务；无课堂演讲和PPT。
- **当前线上仍是 v0.1.0**。本阶段交付价值在于真实基线与可执行协同计划，不是功能升级。
