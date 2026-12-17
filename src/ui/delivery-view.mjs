// 阶段四的纯展示层：把就绪度与 BOM 计算结果渲染为转义后的 HTML。
// 这里只读结果对象，不取设备真值、不执行控制，也不读写文档。
import { escapeHTML, formatYuan } from './advisor-view.mjs';

const READY_STATUSES = new Set(['ready', 'partial', 'not-ready']);
const STATUS_GLYPH = { ready: '✓', partial: '◐', 'not-ready': '○' };

function statusClass(status) {
  return READY_STATUSES.has(status) ? status : 'not-ready';
}

function joinList(values) {
  return values.map(escapeHTML).join('、');
}

function renderRequirement(requirement) {
  const role = requirement.role === 'required' ? '必需' : '可选';
  const mark = requirement.satisfied ? '✓' : '○';
  const evidence = requirement.satisfied
    ? `实际设备：${requirement.deviceNames.length ? joinList(requirement.deviceNames) : '已匹配'}`
    : '当前方案未匹配';
  return `<li class="${requirement.satisfied ? 'met' : 'missing'}"><span class="ready-mark">${mark}</span><span><b>${escapeHTML(requirement.label || requirement.type)}</b><small>${escapeHTML(role)} · ${evidence}</small></span></li>`;
}

function renderScenarioCard(result) {
  const status = statusClass(result.status);
  const where = result.roomName ? result.roomName : '全屋';
  const requiredMissing = result.missingRequired.length
    ? `<div class="ready-missing"><b>缺少必需设备</b><span>${joinList(result.missingRequired.map(item => item.label))}</span></div>`
    : '';
  const optionalMissing = result.missingOptional.length
    ? `<p class="ready-optional"><b>可选增强：</b>${joinList(result.missingOptional.map(item => item.label))}</p>`
    : '';
  const actions = result.availableActions.length
    ? `<ul class="ready-actions">${result.availableActions.map(action => `<li>${escapeHTML(action.text)}</li>`).join('')}</ul>`
    : '<p class="ready-optional">当前没有可用的静态动作建议。</p>';
  const triggers = result.triggerAssumptions.map(escapeHTML).join('；');
  return `<details class="ready-card status-${status}" data-scenario="${escapeHTML(result.scenarioId)}" data-status="${status}" data-scope="${escapeHTML(result.scope)}"${result.roomId ? ` data-room-id="${escapeHTML(result.roomId)}"` : ''}${status === 'ready' ? '' : ' open'}>
    <summary><span class="ready-glyph" aria-hidden="true">${STATUS_GLYPH[status]}</span><span class="ready-title"><b>${escapeHTML(result.name)}</b><small>${escapeHTML(where)} · ${escapeHTML(result.summary)}</small></span><span class="ready-chip">${escapeHTML(result.label)}</span></summary>
    <div class="ready-body">
      <p class="ready-meter">必需设备 <b>${result.requiredSatisfied}/${result.requiredTotal}</b> · 可选设备 <b>${result.optionalSatisfied}/${result.optionalTotal}</b></p>
      ${requiredMissing}
      <ul class="ready-req">${result.requirements.map(renderRequirement).join('')}</ul>
      ${optionalMissing}
      <div class="ready-action-block"><b>静态动作建议 <small>（仅设计假设，非真实控制）</small></b>${actions}</div>
      <p class="ready-assumption"><b>触发假设：</b>${triggers}</p>
      <p class="ready-assumption">${result.assumptions.map(escapeHTML).join('；')}</p>
    </div>
  </details>`;
}

/**
 * 渲染房间级/全屋场景就绪度。传入的是实时 evaluateScenarios(document) 的结果。
 */
export function renderReadiness(readiness) {
  if (!readiness || !readiness.ok) {
    const errors = readiness?.errors?.map(escapeHTML).join('；') || '没有可用的就绪度结果';
    return `<div class="ready-error" role="alert"><b>无法评估场景就绪度</b><p>${errors}</p></div>`;
  }
  const c = readiness.counts;
  const roomsHtml = readiness.byRoom.map(room => `<div class="ready-room" data-room-id="${escapeHTML(room.roomId)}"><div class="ready-room-head"><b>${escapeHTML(room.roomName)}</b><span>${room.results.length} 个场景</span></div>${room.results.map(renderScenarioCard).join('')}</div>`).join('');
  const wholeHtml = readiness.wholeHome.length
    ? `<div class="ready-room" data-scope="whole-home"><div class="ready-room-head"><b>全屋场景</b><span>${readiness.wholeHome.length} 个场景 · 跨房设备按实例计一次</span></div>${readiness.wholeHome.map(renderScenarioCard).join('')}</div>`
    : '';
  return `<div class="ready-overview" data-total="${readiness.total}">
      <div class="ready-count status-ready"><b>${c.ready}</b><span>就绪</span></div>
      <div class="ready-count status-partial"><b>${c.partial}</b><span>部分就绪</span></div>
      <div class="ready-count status-not-ready"><b>${c['not-ready']}</b><span>未就绪</span></div>
    </div>
    <p class="ready-live">已按当前已采纳方案实时重算 ${readiness.total} 个场景实例 · 引擎 v${escapeHTML(readiness.version)}</p>
    <p class="advisor-source ready-disclaimer">${escapeHTML(readiness.disclaimer)}</p>
    ${wholeHtml}${roomsHtml}`;
}

/**
 * 渲染交付摘要。只展示当前文档的 BOM 对账结果，导出按钮由页面提供。
 */
export function renderDeliverySummary(bom) {
  if (!bom || !bom.ok) {
    const errors = bom?.errors?.map(escapeHTML).join('；') || '没有可用的计价结果';
    return `<div class="delivery-error" role="alert"><b>无法汇总交付清单</b><p>${errors}</p></div>`;
  }
  const t = bom.totals;
  const matched = bom.reconciliation?.matchesCore === true;
  const unassigned = t.unassignedCount > 0
    ? `<p class="delivery-warning" data-unassigned="true"><b>未分区提示：</b>${t.unassignedCount} 个对象未落在任何房间内，金额 ${formatYuan(t.unassignedAmountYuan)} 已计入“未分区”，未从总计中丢弃。</p>`
    : '';
  return `<div class="delivery-kpis">
      <div class="delivery-kpi main"><span>统一目录合计</span><b>${formatYuan(t.grandTotalYuan)}</b><small>家具 ${formatYuan(t.furnitureTotalYuan)} · 设备 ${formatYuan(t.deviceTotalYuan)}</small></div>
      <div class="delivery-kpi"><span>分区 BOM</span><b>${t.rowCount}<small> 行</small></b><small>${bom.byRoom.length} 个分区 · ${t.unassignedCount > 0 ? '含未分区' : '全部已分区'}</small></div>
      <div class="delivery-kpi"><span>金额对账</span><b>${matched ? '一致' : '待核对'}</b><small>明细合计 ${formatYuan(bom.reconciliation?.rowSumYuan)}</small></div>
    </div>
    ${unassigned}
    <p class="delivery-note">${escapeHTML(bom.priceNote || '固定目录展示价，非实时报价。')}</p>
    <p class="delivery-note">清单包含 ${t.furnitureQuantity} 件家具、${t.deviceQuantity} 个设备；界面汇总、候选成本与此处使用同一目录价函数。</p>`;
}
