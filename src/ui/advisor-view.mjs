// 规则诊断、透明评分卡和候选列表的纯展示层：只把 core 的计算结果渲染为 HTML。
// 这里不读写文档、不评分、不生成；所有动态文本先转义，避免把用户命名当作标记执行。

export function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

export function formatYuan(value) {
  return '¥' + Number(value || 0).toLocaleString('zh-CN');
}

function formatDelta(value) {
  if (!value) return '±¥0';
  return (value > 0 ? '+' : '−') + '¥' + Math.abs(value).toLocaleString('zh-CN');
}

function formatScore(value) {
  return value === null || value === undefined ? '—' : Number(value).toFixed(1);
}

export function renderDiagnostics(validation) {
  const { counts, issues, feasible, rulesetVersion } = validation;
  const verdict = feasible
    ? `<div class="advisor-verdict ok" data-feasible="true"><span class="verdict-icon">✓</span><div><strong>硬约束通过 · 可以继续优化</strong><small>${counts.warning} 条软建议不阻止编辑、保存或加载候选</small></div></div>`
    : `<div class="advisor-verdict bad" data-feasible="false"><span class="verdict-icon">!</span><div><strong>发现 ${counts.error} 项硬冲突 · 建议先修复</strong><small>存在硬错误时生成器会拒绝给出候选，不把冲突方案包装成“可行”</small></div></div>`;
  const rows = issues.map(issue => {
    const isError = issue.severity === 'error';
    const label = isError ? '硬错误' : '建议';
    const note = isError ? '这条必须先处理；否则方案不可行。' : '软建议：可按需求取舍，不会阻止编辑。';
    return `<details class="issue ${isError ? 'error' : 'warning'}" data-rule-id="${escapeHTML(issue.ruleId)}" data-issue-id="${escapeHTML(issue.id)}" data-severity="${escapeHTML(issue.severity)}"${isError ? ' open' : ''}>
      <summary><span class="issue-kind">${label}</span><span class="issue-main"><b>${escapeHTML(issue.title)}</b><small>${escapeHTML(issue.message)}</small></span></summary>
      <div class="issue-body"><p>${escapeHTML(note)}</p><p class="issue-suggestion"><b>建议：</b>${escapeHTML(issue.suggestion)}</p>${issue.objectIds?.length ? `<button type="button" class="issue-locate" data-locate-issue="${escapeHTML(issue.id)}">在 2D 中定位相关对象 ↗</button>` : ''}<div class="issue-meta"><code>${escapeHTML(issue.ruleId)}</code><span>关联对象 ID：${issue.objectIds?.length ? escapeHTML(issue.objectIds.join('、')) : '全屋/规则级'}</span></div></div>
    </details>`;
  }).join('');
  return verdict + (rows ? `<div class="issue-list">${rows}</div>` : '<div class="advisor-allclear">✓ 规则目录中未发现待处理项。</div>')
    + `<p class="advisor-source">规则集 v${escapeHTML(rulesetVersion)} · 17 条透明启发式，非国家标准、行业认证或专业安全设计。</p>`;
}

function renderBudgetDetail(dimension) {
  return `<li><b>${escapeHTML(dimension.detail.formula)}</b><br>总价 ${formatYuan(dimension.detail.totalYuan)} · 权重 ${Math.round(dimension.normalizedWeight * 100)}%</li>`;
}

function renderDimensionDetails(evaluation) {
  const d = evaluation.dimensions;
  const budget = d.budgetFit;
  const comfort = d.comfort.detail.components || [];
  const safety = d.safety.detail.checks || [];
  const spatial = d.spatial.detail.rooms || [];
  return `<details class="score-details" data-testid="score-details">
    <summary>查看评分公式、归一权重与逐项明细</summary>
    <p class="score-formula"><b>加权规则：</b>总分 = Σ（可评估维度分 × 归一权重）。各优先级原始权重之和为 100；未评估维度不参与。<br><b>预算适配：</b>${budget.evaluated ? escapeHTML(budget.detail.formula) : '未设置目标预算，预算适配不评估。'}</p>
    <div class="score-detail-block"><h4>当前优先级权重</h4><ul>${Object.values(d).map(dimension => `<li>${escapeHTML(dimension.label)}：原始 ${dimension.rawWeight} → 归一 ${Math.round(dimension.normalizedWeight * 100)}% · ${formatScore(dimension.score)} 分</li>`).join('')}</ul></div>
    <div class="score-detail-block"><h4>舒适覆盖 ${formatScore(d.comfort.score)}</h4><ul>${comfort.map(component => `<li>${escapeHTML(component.label)}：${component.passed}/${component.total} · ${formatScore(component.score)} 分 × 内部权重 ${component.weight}%</li>`).join('')}</ul></div>
    <div class="score-detail-block"><h4>安全覆盖 ${formatScore(d.safety.score)}</h4><ul>${safety.map(check => `<li>${check.passed ? '✓' : '○'} ${escapeHTML(check.label)}</li>`).join('')}</ul><p class="score-caveat">仅统计启发式点位覆盖，不代表真实探测范围、联动、认证或隐私合规。</p></div>
    <div class="score-detail-block"><h4>空间净空 ${formatScore(d.spatial.score)}</h4><ul>${spatial.map(room => `<li>${escapeHTML(room.label)}：非 flat 家具外包盒占房 ${(room.occupancy * 100).toFixed(1)}%</li>`).join('')}</ul><p class="score-caveat">采用保守 AABB 占地率，不是实际通道宽度、开门或疏散仿真。</p></div>
  </details>`;
}

export function renderScorecard(evaluation) {
  const dims = Object.values(evaluation.dimensions);
  const bars = dims.map(dimension => {
    const pct = dimension.evaluated ? Math.max(0, Math.min(100, dimension.score)) : 0;
    const note = dimension.evaluated
      ? `归一权重 ${Math.round(dimension.normalizedWeight * 100)}% · 贡献 ${Number(dimension.contribution).toFixed(2)} 分`
      : (dimension.key === 'budgetFit' ? '未设目标预算，不参与归一化' : '无适用房间，未评估');
    return `<div class="score-dim${dimension.evaluated ? '' : ' na'}" data-dimension="${escapeHTML(dimension.key)}">
      <div class="dim-head"><span>${escapeHTML(dimension.label)}</span><b>${formatScore(dimension.score)}</b></div>
      <div class="dim-bar" aria-hidden="true"><span style="width:${pct.toFixed(2)}%"></span></div>
      <div class="dim-note">${escapeHTML(note)}</div>
    </div>`;
  }).join('');
  const status = evaluation.feasible ? '当前硬约束通过' : `存在 ${evaluation.hardErrorCount} 项硬错误 · 分数仅供诊断`;
  const budgetHint = evaluation.priority === 'budget' && !evaluation.dimensions.budgetFit.evaluated
    ? '<div class="advisor-note" data-testid="budget-missing-hint"><b>预算优先尚未设置目标预算。</b> 预算适配不参与评分，剩余维度会重新归一；请设定可接受的目标预算后再比较。</div>'
    : '';
  return `<div class="score-hero${evaluation.feasible ? '' : ' infeasible'}" data-priority="${escapeHTML(evaluation.priority)}" data-score="${escapeHTML(evaluation.score)}" data-feasible="${evaluation.feasible}">
      <div class="score-number">${formatScore(evaluation.score)}<small>/100</small></div>
      <div class="score-title"><b>${escapeHTML(evaluation.priorityLabel)}加权总分</b><small>${escapeHTML(status)}</small></div>
    </div>
    ${budgetHint}
    <div class="score-dims">${bars}</div>
    ${renderDimensionDetails(evaluation)}
    <p class="advisor-source">评分卡 v${escapeHTML(evaluation.scorecardVersion)} · 目录价合计 ${formatYuan(evaluation.totalYuan)}；价格与覆盖率为课程演示口径。</p>`;
}

function renderChange(change, doc) {
  const room = change.roomId ? doc.rooms.find(entry => entry.id === change.roomId) : null;
  const sign = change.action === 'add' ? '＋' : '－';
  const where = room ? ` → ${escapeHTML(room.name || room.id)}` : '';
  return `<li><span class="${change.action === 'add' ? 'add' : 'remove'}">${sign}</span> ${escapeHTML(change.name)}${where} <span class="change-price">${formatDelta(change.deltaYuan)}</span><small>${escapeHTML(change.reason)}</small></li>`;
}

const PROFILE_LABELS = { balanced: '原案评估', budget: '预算精简', comfort: '舒适升级', safety: '安全加固' };

function renderBudgetPolicy(generation) {
  const hard = generation?.budgetMode === 'hard';
  const policy = generation?.budgetPolicy;
  let note;
  if (hard && policy?.enforced) {
    const target = formatYuan(policy.budgetYuan);
    const floor = formatYuan(policy.floorYuan);
    note = policy.floorGapYuan > 0
      ? `<b>严格预算已启用：</b>只保留合计不超过 ${target} 的候选。按公开保护规则，可撤项穷尽后的最低目录价约为 ${floor}，仍高于目标 ${formatYuan(policy.floorGapYuan)}；不会把超支配置包装成可行推荐。`
      : `<b>严格预算已启用：</b>只保留合计不超过 ${target} 的候选；按公开保护规则最低可至 ${floor}。优先保护核心家具、照明、门锁与安防设备，不代表全局最优或施工预算。`;
  } else if (hard) {
    note = '<b>严格预算当前不启用：</b>尚未设置目标预算，保留可比较候选；预算已花金额仅作参考。设置目标预算后超支候选才会被排除。';
  } else {
    note = '<b>仅提示模式：</b>所有候选都会保留并标注“超预算”；如需让预算真实约束推荐，请切换到“严格预算”。';
  }
  return `<div class="cand-policy" role="group" aria-label="预算策略">
      <span class="cand-policy-title">预算策略</span>
      <div class="cand-policy-switch">
        <button type="button" data-budget-mode="hard" aria-pressed="${hard}" class="${hard ? 'active' : ''}">严格预算</button>
        <button type="button" data-budget-mode="soft" aria-pressed="${!hard}" class="${!hard ? 'active' : ''}">仅提示超支</button>
      </div>
    </div>
    <p class="cand-policy-note" data-mode="${hard ? 'hard' : 'soft'}" data-testid="budget-policy-note">${note}</p>`;
}

function renderExcluded(generation) {
  const excluded = generation?.excluded || [];
  if (!excluded.length) return '';
  const rows = excluded.map(entry => {
    if (typeof entry === 'string') return `<li>${escapeHTML(entry)}</li>`;
    const name = PROFILE_LABELS[entry.profile] || entry.profile || '候选';
    return `<li><b>${escapeHTML(name)}：</b>${escapeHTML(entry.reason || '未满足当前生成条件。')}</li>`;
  }).join('');
  return `<details class="cand-excluded"${generation.ok ? '' : ' open'}><summary>未列入当前推荐的 ${excluded.length} 项及原因</summary><ul>${rows}</ul></details>`;
}

export function renderCandidates(generation) {
  const policy = renderBudgetPolicy(generation);
  const excluded = renderExcluded(generation);
  if (!generation || !generation.ok) {
    const status = generation?.status || 'unknown';
    return `${policy}<div class="cand-notice" data-status="${escapeHTML(status)}"><b>暂未生成候选</b><p>${escapeHTML(generation?.reason || '生成器没有返回可用结果。')}</p></div>
      ${excluded}
      <p class="advisor-source">不会联网、不会调用大模型，也不会用随机重排掩盖硬冲突。</p>`;
  }
  const cards = generation.candidates.map(candidate => {
    const e = candidate.evaluation;
    const dims = Object.values(e.dimensions).map(dimension => `<span title="${escapeHTML(dimension.label)}：${escapeHTML(dimension.description)}">${escapeHTML(dimension.label.replace('覆盖', '').replace('适配', '').replace('净空', ''))} ${dimension.evaluated ? Number(dimension.score).toFixed(1) : '—'}</span>`).join('');
    const budgetText = candidate.withinBudget === null ? '未设目标预算' : (candidate.withinBudget ? '预算内' : '超预算');
    const budgetClass = candidate.withinBudget === null ? 'neutral' : (candidate.withinBudget ? 'within' : 'over');
    const deltaClass = candidate.deltaYuan > 0 ? 'up' : (candidate.deltaYuan < 0 ? 'down' : 'flat');
    const changes = candidate.changes.length
      ? `<details class="cand-changes"><summary>${candidate.changes.length} 项改动：${escapeHTML(candidate.summary)}</summary><ul>${candidate.changes.map(change => renderChange(change, candidate.document)).join('')}</ul></details>`
      : '<p class="cand-nochange">无改动 · 作为比较基线</p>';
    const button = candidate.profile === 'balanced'
      ? '<button class="btn cand-apply" type="button" disabled>当前基线</button>'
      : `<button class="btn primary cand-apply" type="button" data-apply-profile="${escapeHTML(candidate.profile)}">应用此候选</button>`;
    const top = candidate.rank === 1;
    return `<article class="candidate${top ? ' top' : ''}" data-profile="${escapeHTML(candidate.profile)}" data-rank="${candidate.rank}" data-score="${escapeHTML(e.score)}" data-total="${candidate.totalYuan}" data-within="${candidate.withinBudget === null ? 'unknown' : candidate.withinBudget}">
      <div class="cand-head"><span class="cand-rank">${top ? '推荐 #1' : '#' + candidate.rank}</span><span class="cand-label">${escapeHTML(candidate.profileLabel)}</span><b class="cand-score">${Number(e.score).toFixed(2)}<small>分</small></b></div>
      <div class="cand-title">${escapeHTML(candidate.title)}</div>
      <p class="cand-desc">${escapeHTML(candidate.description)}</p>
      <div class="cand-dims">${dims}</div>
      <div class="cand-meta"><span class="cand-total">${formatYuan(candidate.totalYuan)}</span><span class="cand-delta ${deltaClass}">${formatDelta(candidate.deltaYuan)}</span><span class="budget-chip ${budgetClass}">${budgetText}</span></div>
      ${changes}
      <div class="cand-foot"><span class="cand-base-delta">相对原案 ${candidate.scoreDeltaFromBase > 0 ? '+' : ''}${Number(candidate.scoreDeltaFromBase).toFixed(2)} 分</span>${button}</div>
    </article>`;
  }).join('');
  const mode = generation.budgetMode === 'hard' ? '严格预算' : '仅提示超支';
  return `${policy}<div class="cand-toolbar"><span>生成器 v${escapeHTML(generation.generatorVersion)} · ${mode} · 种子 <code>${escapeHTML(generation.seed)}</code></span></div>
    <p class="cand-intro">只做确定性的设备点增补或非核心软装/可选设备撤下；不移动原家具、不生成新房间。排名来自公开评分卡，实际约束与取舍以当前预算策略为准。</p>
    <div class="cand-list">${cards}</div>
    ${excluded}
    <p class="advisor-source">相同文档 + 相同种子 ⇒ 相同候选与顺序。目录价为演示估价，新增点位不是施工图。</p>`;
}
