// 单文件、零脚本、零外链的离线设计方案报告。只快照当前已采纳文档。
import { validateDocumentV2 } from '../core/schema.mjs';
import { validateDocument } from '../core/validate.mjs';
import { scoreDocument } from '../core/score.mjs';
import { evaluateScenarios, SCENARIO_DISCLAIMER, SCENARIO_STATUS_LABELS } from '../scenarios/readiness.mjs';
import { buildBom, BOM_PRICE_NOTE } from './bom.mjs';

export const REPORT_VERSION = '1.0.0';
export const REPORT_TITLE = '智居设计 · 智能家居设计方案报告';

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
}

const money = value => '¥' + Number(value || 0).toLocaleString('zh-CN');
const number = (value, digits = 1) => Number(value).toFixed(digits);
const stamp = value => String(value || '').replace('T', ' ').replace(/\.\d+Z$/, ' UTC').replace(/Z$/, ' UTC');

export function suggestedReportFileName(documentName, now = new Date()) {
  const pad = value => String(value).padStart(2, '0');
  const time = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `zhiju-report-${time}.html`;
}

const STYLE = `
  :root { color-scheme: light; --ink:#16243a; --muted:#5b6b80; --line:#dbe3ed; --soft:#f4f7fb; --brand:#1d4ed8; --good:#0f766e; --warn:#b45309; --bad:#b91c1c; }
  * { box-sizing: border-box; }
  html { background:#edf1f7; }
  body { margin:0; color:var(--ink); background:#edf1f7; font:14px/1.7 "Microsoft YaHei","PingFang SC","Noto Sans CJK SC",system-ui,sans-serif; }
  main { width:min(1080px, calc(100% - 32px)); margin:24px auto 48px; }
  header.hero { background:linear-gradient(125deg,#142d58,#1d4ed8); color:#fff; padding:34px 38px; border-radius:18px 18px 0 0; }
  header.hero h1 { margin:0 0 6px; font-size:28px; letter-spacing:.3px; }
  header.hero p { margin:4px 0; color:#d9e6ff; }
  .sheet { background:#fff; border:1px solid var(--line); border-top:0; border-radius:0 0 18px 18px; padding:30px 38px 38px; }
  h2 { margin:30px 0 12px; padding-bottom:7px; border-bottom:2px solid #e6edf7; font-size:19px; color:#153467; }
  h2:first-child { margin-top:0; }
  h3 { font-size:15px; margin:16px 0 6px; }
  p { margin:7px 0; }
  .muted { color:var(--muted); }
  .small { font-size:12px; }
  .cards { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:12px; margin:14px 0 4px; }
  .card { border:1px solid var(--line); background:var(--soft); padding:13px 15px; border-radius:12px; }
  .card .label { color:var(--muted); font-size:12px; }
  .card .value { font-size:23px; font-weight:750; line-height:1.45; color:#123266; font-variant-numeric:tabular-nums; }
  .card .hint { font-size:11px; color:var(--muted); }
  table { border-collapse:collapse; width:100%; margin:10px 0 16px; font-size:13px; }
  th, td { border:1px solid var(--line); padding:8px 9px; text-align:left; vertical-align:top; }
  th { background:#eef3fa; color:#243f68; font-weight:650; }
  td.num, th.num { text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums; }
  tfoot td { font-weight:700; background:#f5f8fc; }
  .badge { display:inline-block; padding:1px 8px; border-radius:999px; font-size:11px; font-weight:700; vertical-align:1px; white-space:nowrap; border:1px solid transparent; }
  .badge.ready { background:#def7ee; color:#0b654f; border-color:#a6e2cf; }
  .badge.partial { background:#fff1d6; color:#8a4b06; border-color:#f1d298; }
  .badge.not-ready { background:#fee7e7; color:#9b1c1c; border-color:#f4b9b9; }
  .badge.error { background:#fee7e7; color:#9b1c1c; border-color:#f4b9b9; }
  .badge.warning { background:#fff1d6; color:#8a4b06; border-color:#f1d298; }
  .notice { border:1px solid #cbdaf0; background:#f0f6ff; border-left:4px solid #2e62c9; border-radius:8px; padding:11px 14px; margin:10px 0; }
  .notice.warn { border-color:#f1d298; background:#fff9ed; border-left-color:#d38a19; }
  .scenario { border:1px solid var(--line); border-radius:11px; padding:12px 15px; margin:10px 0; break-inside:avoid; }
  .scenario h4 { margin:0 0 4px; font-size:14px; }
  .scenario .meta { color:var(--muted); font-size:12px; margin:3px 0 6px; }
  .scenario ul { margin:4px 0 7px 20px; padding:0; }
  .scenario li { margin:2px 0; }
  .issue { border-left:3px solid #e2a540; padding:5px 11px; margin:8px 0; background:#fffaf1; border-radius:0 7px 7px 0; }
  .issue.error { border-left-color:#c83131; background:#fff3f3; }
  .grid2 { display:grid; grid-template-columns:1fr 1fr; gap:8px 26px; }
  .kv { display:flex; gap:10px; border-bottom:1px dashed #e1e8f0; padding:5px 0; }
  .kv b { min-width:92px; color:#45566e; font-weight:600; }
  footer { margin-top:24px; padding-top:12px; border-top:1px solid var(--line); color:var(--muted); font-size:11px; }
  @media (max-width:720px) { main { width:100%; margin:0; } header.hero { border-radius:0; padding:24px 20px; } .sheet { border-radius:0; padding:22px 18px 28px; border-left:0; border-right:0; } .cards { grid-template-columns:1fr 1fr; } .grid2 { grid-template-columns:1fr; } table { display:block; overflow-x:auto; } }
  @media print { html, body { background:#fff; } main { width:auto; margin:0; } header.hero { border-radius:0; -webkit-print-color-adjust:exact; print-color-adjust:exact; } .sheet { border:0; border-radius:0; padding:22px 0 0; } h2 { break-after:avoid; } .scenario, .issue { break-inside:avoid; } }
`;

function dimensionsTable(evaluation) {
  const rows = Object.values(evaluation.dimensions).map(dimension => {
    const note = !dimension.evaluated
      ? '未设置目标预算，不参与归一化'
      : (dimension.key === 'comfort' ? '核心家具、照明、空调、窗帘、中控覆盖率'
        : (dimension.key === 'safety' ? '五项防护点位覆盖率；启发式，不是安全认证'
          : (dimension.key === 'spatial' ? '主要活动房间非家具外包盒占地余量；非真实通道宽度'
            : '预算适配；越低越省，超预算按比例衰减')));
    const score = dimension.evaluated ? number(dimension.score, 1) : '—';
    const weight = dimension.evaluated ? number(dimension.normalizedWeight * 100, 1) + '%' : '0%';
    const contribution = dimension.evaluated ? number(dimension.contribution, 2) : '—';
    return `<tr><td>${escapeHtml(dimension.label)}</td><td>${escapeHtml(note)}</td><td class="num">${score}</td><td class="num">${escapeHtml(weight)}</td><td class="num">${contribution}</td></tr>`;
  }).join('');
  return `<table><thead><tr><th>维度</th><th>本报告采用的计量口径</th><th class="num">维度分</th><th class="num">归一权重</th><th class="num">贡献</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function scenarioBlock(result) {
  const missingRequired = result.missingRequired.length
    ? `<p><span class="badge not-ready">缺必需</span> 缺少必需设备：${result.missingRequired.map(item => escapeHtml(item.label)).join('、')}</p>` : '';
  const missingOptional = result.missingOptional.length
    ? `<p class="muted"><span class="badge partial">可选缺项</span> 缺少可选设备：${result.missingOptional.map(item => escapeHtml(item.label)).join('、')}</p>` : '';
  const actions = result.availableActions.length
    ? '<div><b>当前设备清单可支撑的动作建议：</b><ul>' + result.availableActions.map(action =>
      `<li>${escapeHtml(action.text)} <span class="muted small">— 依据：${escapeHtml(action.deviceNames.join('、'))}</span></li>`).join('') + '</ul></div>'
    : '<p class="muted">没有可执行的演示动作建议。</p>';
  const triggers = result.triggerAssumptions.length
    ? `<p class="small"><b>触发假设：</b>${result.triggerAssumptions.map(escapeHtml).join('；')}</p>` : '';
  const assumptions = result.assumptions.length
    ? `<p class="small muted"><b>联动边界：</b>${result.assumptions.map(escapeHtml).join('；')}</p>` : '';
  return `<article class="scenario"><h4>${escapeHtml(result.name)} <span class="badge ${escapeHtml(result.status)}">${escapeHtml(SCENARIO_STATUS_LABELS[result.status] || result.label)}</span></h4><div class="meta">必需设备 ${result.requiredSatisfied}/${result.requiredTotal} 类就绪 · 可选设备 ${result.optionalSatisfied}/${result.optionalTotal} 类已有 · 依据设备实例 ${result.presentDeviceIds.length} 个</div>${missingRequired}${missingOptional}${actions}${triggers}${assumptions}</article>`;
}

function renderReadiness(scenario) {
  const parts = [];
  parts.push('<h3>全屋级场景</h3>');
  for (const result of scenario.wholeHome) parts.push(scenarioBlock(result));
  for (const room of scenario.byRoom) {
    if (!room.results.length) continue;
    parts.push(`<h3>${escapeHtml(room.roomName || '未命名房间')}</h3>`);
    for (const result of room.results) parts.push(scenarioBlock(result));
  }
  if (!scenario.results.length) parts.push('<p class="muted">当前文档没有可评估的房间或设备，无法给出场景就绪度。</p>');
  return parts.join('');
}

/**
 * 返回完整独立 HTML 字符串。所有来自文档/规则字段的内容都经过 HTML 转义；无外链、无脚本。
 */
export function buildReportHtml(input, options = {}) {
  const normalized = validateDocumentV2(structuredClone(input));
  if (!normalized.ok) throw new Error('无法生成报告：' + normalized.errors.join('；'));
  const doc = normalized.value;
  const generatedAt = options.generatedAt instanceof Date ? options.generatedAt.toISOString() : String(options.generatedAt || new Date().toISOString());
  const validation = validateDocument(doc);
  const evaluation = scoreDocument(doc, { validation });
  const scenario = evaluateScenarios(doc);
  const bom = buildBom(doc);
  if (!bom.ok) throw new Error('无法生成报告：BOM 计价失败（' + bom.errors.join('；') + '）');
  const budget = doc.brief.budgetYuan;
  const total = bom.totals.grandTotalYuan;
  const over = budget === null ? null : total - budget;
  const budgetText = budget === null ? '未设置目标预算' : (over > 0 ? '超出目标 ' + money(over) : '预算内，剩余 ' + money(-over));
  const summaryClass = validation.feasible ? 'notice' : 'notice warn';
  const issuesHtml = validation.issues.length === 0
    ? '<p class="muted">规则验证未发现问题。</p>'
    : validation.issues.map(issue => `<div class="issue ${issue.severity === 'error' ? 'error' : ''}"><span class="badge ${issue.severity === 'error' ? 'error' : 'warning'}">${issue.severity === 'error' ? '硬错误' : '建议'}</span> <b>${escapeHtml(issue.title)}</b> <span class="muted small">${escapeHtml(issue.ruleId)} · ${escapeHtml(issue.group || '')}</span><div>${escapeHtml(issue.message)}</div><div class="small muted">处理建议：${escapeHtml(issue.suggestion || '无')}</div></div>`).join('');
  const rowsHtml = bom.rows.map(row => `<tr><td>${row.lineNo}</td><td>${escapeHtml(row.roomName)}</td><td>${escapeHtml(row.categoryLabel)}</td><td>${escapeHtml(row.name)}</td><td>${escapeHtml(row.type)}</td><td class="num">${row.quantity}</td><td class="num">${money(row.unitPriceYuan)}</td><td class="num">${money(row.subtotalYuan)}</td></tr>`).join('');
  const roomSummaryHtml = bom.byRoom.map(room => `<tr><td>${escapeHtml(room.roomName)}</td><td class="num">${room.furnitureQuantity}</td><td class="num">${money(room.furnitureSubtotalYuan)}</td><td class="num">${room.deviceQuantity}</td><td class="num">${money(room.deviceSubtotalYuan)}</td><td class="num"><b>${money(room.subtotalYuan)}</b></td></tr>`).join('');
  const scoreText = evaluation.feasible ? '' : '（存在硬错误，分数仅供诊断，不代表可行方案）';
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Zhiju Design ${escapeHtml(REPORT_VERSION)}">
<title>${escapeHtml(doc.name)} · 设计方案报告</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<header class="hero">
  <h1>${escapeHtml(doc.name)}</h1>
  <p>智居设计 · 智能家居设计方案报告（离线快照）</p>
  <p class="small">生成时间：${escapeHtml(stamp(generatedAt))} · 报告版本 ${escapeHtml(REPORT_VERSION)} · 数据版本 schema v${doc.schemaVersion}</p>
</header>
<div class="sheet">
  <section aria-label="方案摘要">
    <h2>一、方案目标与摘要</h2>
    <div class="cards">
      <div class="card"><div class="label">当前方案总价</div><div class="value">${money(total)}</div><div class="hint">${bom.totals.furnitureQuantity} 件家具 + ${bom.totals.deviceQuantity} 个设备</div></div>
      <div class="card"><div class="label">目标预算</div><div class="value">${budget === null ? '未设置' : money(budget)}</div><div class="hint">${escapeHtml(budgetText)}</div></div>
      <div class="card"><div class="label">优化偏好</div><div class="value">${escapeHtml(evaluation.priorityLabel)}</div><div class="hint">加权评分 ${escapeHtml(number(evaluation.score, 1))} / 100 ${escapeHtml(scoreText)}</div></div>
      <div class="card"><div class="label">方案可行性</div><div class="value">${validation.feasible ? '通过' : '有硬冲突'}</div><div class="hint">${validation.counts.error} 个硬错误 · ${validation.counts.warning} 条建议</div></div>
    </div>
    <div class="${summaryClass}"><b>范围声明：</b>本报告只读当前已采纳方案的一个快照，不包含未采纳候选、旧版本或撤销历史；所有文字、数字均在本机由当前文档现场计算，不请求网络。</div>
    <div class="grid2">
      <div class="kv"><b>方案名称</b><span>${escapeHtml(doc.name)}</span></div>
      <div class="kv"><b>房间 / 家具 / 设备</b><span>${doc.rooms.length} / ${doc.items.length} / ${doc.devices.length}</span></div>
      <div class="kv"><b>计价口径</b><span>固定目录展示价，沿用文档保存价；非实时报价</span></div>
      <div class="kv"><b>场景静态匹配</b><span>就绪 ${scenario.counts.ready} · 部分 ${scenario.counts.partial} · 未就绪 ${scenario.counts['not-ready']}</span></div>
    </div>
  </section>

  <section aria-label="透明评分">
    <h2>二、透明评分卡</h2>
    <p>总分 = Σ（已评估维度的维度分 × 归一化权重），四舍五入显示；未设置的预算维度不评估、不参与归一化。评分是可解释的启发式设计辅助，不是用户满意度或商业收益预测。</p>
    ${dimensionsTable(evaluation)}
  </section>

  <section aria-label="规则诊断">
    <h2>三、规则诊断与修改建议</h2>
    <p>规则版本 ${escapeHtml(validation.rulesetVersion)}：${validation.counts.error} 个硬错误、${validation.counts.warning} 条建议。规则只检查当前列表可计算的几何与配置覆盖；不验证真实施工、电气或产品认证。</p>
    ${issuesHtml}
  </section>

  <section aria-label="场景就绪度">
    <h2>四、智能场景就绪度（静态匹配）</h2>
    <div class="notice warn">${escapeHtml(SCENARIO_DISCLAIMER)}</div>
    ${renderReadiness(scenario)}
  </section>

  <section aria-label="物料清单与预算">
    <h2>五、统一计价清单（BOM）与预算</h2>
    <p>${escapeHtml(BOM_PRICE_NOTE)}</p>
    <div class="cards">
      <div class="card"><div class="label">家具小计</div><div class="value">${money(bom.totals.furnitureTotalYuan)}</div><div class="hint">${bom.totals.furnitureQuantity} 件 · ${bom.byRoom.length} 个分区</div></div>
      <div class="card"><div class="label">设备小计</div><div class="value">${money(bom.totals.deviceTotalYuan)}</div><div class="hint">${bom.totals.deviceQuantity} 个设备</div></div>
      <div class="card"><div class="label">清单合计</div><div class="value">${money(bom.totals.grandTotalYuan)}</div><div class="hint">${bom.reconciliation.matchesCore ? '与界面总价同源，对账一致' : '存在对账差异，请核对'}</div></div>
      <div class="card"><div class="label">未分区金额</div><div class="value">${money(bom.totals.unassignedAmountYuan)}</div><div class="hint">${bom.totals.unassignedCount} 个对象未唯一分区</div></div>
    </div>
    <h3>分区小计</h3>
    <table><thead><tr><th>区域</th><th class="num">家具件数</th><th class="num">家具小计</th><th class="num">设备数量</th><th class="num">设备小计</th><th class="num">区域合计</th></tr></thead><tbody>${roomSummaryHtml}</tbody></table>
    <h3>分类明细</h3>
    <table><thead><tr><th>#</th><th>区域</th><th>类别</th><th>名称</th><th>类型</th><th class="num">数量</th><th class="num">单价</th><th class="num">小计</th></tr></thead><tbody>${rowsHtml}</tbody><tfoot><tr><td colspan="7">合计（${bom.rows.length} 行明细）</td><td class="num">${money(bom.totals.grandTotalYuan)}</td></tr></tfoot></table>
  </section>

  <section aria-label="假设与边界">
    <h2>六、假设、边界与复算口径</h2>
    <ul>
      <li><b>数据范围：</b>只含当前已采纳文档；未采纳候选、其他方案或旧版本不会进入报告。</li>
      <li><b>计价口径：</b>${escapeHtml(BOM_PRICE_NOTE)} 报告总价、界面总价、候选成本与 BOM 合计使用同一文档金额。</li>
      <li><b>规则与评分：</b>规则是 17 条公开的启发式检查；评分是基于面积、覆盖率的透明演示口径，不代表真实舒适度、节能率、转售价值或专业认证。</li>
      <li><b>场景：</b>${escapeHtml(SCENARIO_DISCLAIMER)}</li>
      <li><b>未覆盖内容：</b>未做真实无线信号探测、施工图/电路校核、产品兼容性测试、用户调研或商业收益测算；样例价格不是市场询价结果。</li>
    </ul>
  </section>
  <footer>智居设计 · 报告 ${escapeHtml(REPORT_VERSION)} · 由当前浏览器本地生成，单文件可离线阅读。</footer>
</div>
</main>
</body>
</html>
`;
}
