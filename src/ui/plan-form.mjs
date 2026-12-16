// 方案名称与目标偏好的受控草稿规则。DOM 由 app 绑定，本模块不读取或改写页面。
import { MAX_BUDGET_YUAN, PRIORITY_LABELS } from '../core/schema.mjs';

/**
 * 预算输入：空串/全空白 = 暂无预算（null）；否则必须是非负十进制整数人民币元。
 * 不接受负号、千分位、小数、科学计数法、十六进制或超出契约上限的值。
 */
export function parseBudgetInput(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return { ok: true, value: null };
  if (!/^\d+$/.test(text)) return { ok: false, error: '预算只能填写非负整数（元），或留空表示暂无预算' };
  const value = Number(text);
  if (!Number.isFinite(value) || value > MAX_BUDGET_YUAN) {
    return { ok: false, error: `预算不能超过 ${MAX_BUDGET_YUAN.toLocaleString('zh-CN')} 元` };
  }
  return { ok: true, value };
}

export function formatBudgetInput(budgetYuan) {
  return budgetYuan === null ? '' : String(budgetYuan);
}

export function validatePlanName(raw) {
  const value = String(raw ?? '').trim();
  if (value.length < 1 || value.length > 80) {
    return { ok: false, error: '方案名称不能为空，且不超过 80 个字符' };
  }
  return { ok: true, value };
}

export function priorityLabel(priority) {
  return PRIORITY_LABELS[priority] || PRIORITY_LABELS.balanced;
}

