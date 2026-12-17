// 可复算的课程演示实验：只调用真实核心，不读取浏览器截图或预先写死成绩。
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { generateCandidates, GENERATOR_VERSION } from '../src/core/generate.mjs';
import { documentTotal } from '../src/core/validate.mjs';
import { evaluateScenarios, SCENARIO_ENGINE_VERSION } from '../src/scenarios/readiness.mjs';
import { buildBom, BOM_VERSION } from '../src/platform/bom.mjs';
import { buildReportHtml, REPORT_VERSION } from '../src/platform/report.mjs';

const input = JSON.parse(readFileSync(new URL('../tests/fixtures/demo-clean.json', import.meta.url), 'utf8'));
const money = value => (value === null || value === undefined ? '—' : `¥${value}`);
const yuan = value => money(value);
const line = text => console.log(text);
const PROFILE_LABELS = { balanced: '原案评估', budget: '预算精简', comfort: '舒适升级', safety: '安全加固' };

line('智居设计 · 阶段四可复算实验（课程演示数据，非真实报价/认证/控制）');
line(`生成器 ${GENERATOR_VERSION} / 场景引擎 ${SCENARIO_ENGINE_VERSION} / BOM ${BOM_VERSION} / 报告 ${REPORT_VERSION}`);
line(`输入：tests/fixtures/demo-clean.json；种子 zhiju-public-v1；房间 ${input.rooms.length}、家具 ${input.items.length}、设备 ${input.devices.length}`);
line('');
line('一、预算策略对照（同一文档；真实调用 generateCandidates）');
line('策略\t偏好\t预算\t状态\t候选数\t推荐数\t结果（标签：总价/较原案/总分/预算标签/改动数）');
const cases = [
  ['soft', 'balanced', null],
  ['hard', 'balanced', null],
  ['soft', 'balanced', 50000],
  ['soft', 'safety', 50000],
  ['hard', 'balanced', 50000],
  ['hard', 'balanced', 50418],
  ['hard', 'balanced', 52000],
  ['hard', 'balanced', 80000],
  ['hard', 'budget', 50000],
  ['hard', 'balanced', 1],
  ['hard', 'balanced', 0],
];
for (const [mode, priority, budget] of cases) {
  const doc = structuredClone(input);
  doc.brief.priority = priority;
  doc.brief.budgetYuan = budget;
  const result = generateCandidates(doc, { budgetMode: mode });
  const rows = result.candidates.map(candidate => {
    const delta = candidate.deltaYuan >= 0 ? `+${yuan(candidate.deltaYuan)}` : `-${yuan(Math.abs(candidate.deltaYuan))}`;
    return `${candidate.profileLabel} ${money(candidate.totalYuan)}/${delta}/${candidate.evaluation.score}/${candidate.withinBudget === null ? '未设目标' : candidate.withinBudget ? '预算内' : '超预算'}/${candidate.changes.length}`;
  });
  line(`${mode}\t${priority}\t${budget === null ? '未设' : yuan(budget)}\t${result.status}\t${result.candidates.length}\t${result.candidates.filter(candidate => candidate.rank === 1).length}\t${rows.join('；') || result.reason}`);
}
line('');
line('二、硬预算无解时仍公开的解释（不是推荐超支）');
{
  const doc = structuredClone(input);
  doc.brief.budgetYuan = 50000;
  const result = generateCandidates(doc, { budgetMode: 'hard' });
  line(`status=${result.status}；候选数=${result.candidates.length}；排除 ${result.excluded.length} 项。`);
  line(result.reason);
  for (const item of result.excluded) line(`  ${PROFILE_LABELS[item.profile] || item.profile}：${item.reason}`);
}
line('');
line('三、最低目录价与边界（只改变目标，不改原案）');
for (const budget of [50417, 50418, 50419, 51617, 51618]) {
  const doc = structuredClone(input);
  doc.brief.budgetYuan = budget;
  const result = generateCandidates(doc, { budgetMode: 'hard' });
  line(`${money(budget)} → ${result.status}，可行 ${result.candidates.length}；${result.candidates.map(candidate => `${candidate.profileLabel} ${money(candidate.totalYuan)}`).join('、') || result.reason}`);
}
const floor = generateCandidates(Object.assign(structuredClone(input), { brief: { ...input.brief, budgetYuan: 50418 } }), { budgetMode: 'hard' }).candidates[0];
line(`最低价候选 ${floor.profileLabel}：${money(floor.totalYuan)}；${floor.changes.length} 项改动；摘要：${floor.summary}`);
line('');
line('四、场景就绪度（真实采纳文档快照，非清单宣传）');
for (const [label, doc] of [['原案', input], ['采纳舒适升级后', generateCandidates(input, { budgetMode: 'hard' }).candidates[0].document]]) {
  const readiness = evaluateScenarios(doc);
  line(`${label}：${readiness.total} 项实例 / 就绪 ${readiness.counts.ready} / 部分 ${readiness.counts.partial} / 未就绪 ${readiness.counts['not-ready']}`);
  for (const item of readiness.results) {
    const missing = [...(item.missingRequired || []).map(x => `必需:${x.label || x.name || x}`), ...(item.missingOptional || []).map(x => `可选:${x.label || x.name || x}`)];
    line(`  [${item.status}] ${item.roomName ? item.roomName + ' · ' : '全屋 · '}${item.name}：${missing.length ? missing.join('、') : '无声明依赖缺项'}`);
  }
}
line('');
line('五、统一计价 BOM（与候选成本同源）');
for (const [label, doc] of [['原案', input], ['采纳舒适升级后', generateCandidates(input, { budgetMode: 'hard' }).candidates[0].document]]) {
  const bom = buildBom(doc);
  line(`${label}：${bom.ok ? 'ok' : bom.errors?.join(';')}；行 ${bom.totals.rowCount}；家具 ${bom.totals.furnitureQuantity} 件 ${money(bom.totals.furnitureTotalYuan)} + 设备 ${bom.totals.deviceQuantity} 件 ${money(bom.totals.deviceTotalYuan)} = ${money(bom.totals.grandTotalYuan)}；核心 documentTotal=${money(documentTotal(doc))}；未分区 ${bom.totals.unassignedCount} 行 ${money(bom.totals.unassignedAmountYuan)}；分区 ${bom.byRoom.length}`);
}
line('');
line('六、离线报告（同一采纳文档生成；仅作结构核查）');
const reportDoc = generateCandidates(input, { budgetMode: 'hard' }).candidates[0].document;
const html = buildReportHtml(reportDoc, { generatedAt: '2026-12-17T03:00:00.000Z' });
line(`长度 ${html.length} 字符；SHA-256 ${createHash('sha256').update(html).digest('hex')}`);
line(`内联 <style> ${/<style[\s>]/i.test(html) ? '有' : '无'}；<script> ${/<script[\s>]/i.test(html) ? '有（不应出现）' : '无'}；外链 http(s) 资源 ${/<(?:script|link|img|iframe)[^>]+(?:src|href)=["']https?:/i.test(html) ? '有' : '无'}；包含当前方案名 ${html.includes(reportDoc.name) ? '是' : '否'}`);
line('');
line('结论：以上数值均由当前源码重新计算；是课程可解释的启发式演示，不是标准认证、采购报价或真实设备控制证明。');
