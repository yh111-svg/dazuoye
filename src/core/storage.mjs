// 本地存储边界：v2 新键只写有效文档；旧键只读，不删除、不改写。
import {
  SCHEMA_VERSION, validateDocumentV2, migrateV1ToV2, parseDocumentJson,
} from './schema.mjs';

export const STORAGE_KEY = 'zhiju.document.v2';
export const LEGACY_STORAGE_KEY = 'shd-state';

const messageOf = error => (error && typeof error.message === 'string' ? error.message : String(error));

/** 仅将已通过 v2 校验的方案写入新键。返回可判定的结果，调用方不得把失败显示为成功。 */
export function saveDocument(storage, document) {
  const checked = validateDocumentV2(document);
  if (!checked.ok) return { ok: false, error: `保存前校验失败：${checked.error}`, errors: checked.errors };
  if (!storage || typeof storage.setItem !== 'function') return { ok: false, error: '当前环境不支持本地保存' };
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(checked.value));
    return { ok: true, value: checked.value };
  } catch (error) {
    return { ok: false, error: `浏览器本地保存失败：${messageOf(error)}` };
  }
}

/**
 * 读取次序：有效的 v2 新键 → 旧键只读迁移 → 空白。
 * 新键或旧键存在但损坏时明确返回失败，不覆盖原数据，由调用方保留当前内存状态。
 */
export function loadDocument(storage) {
  if (!storage || typeof storage.getItem !== 'function') {
    return { ok: false, source: 'unavailable', document: null, error: '当前环境不支持读取本地保存' };
  }
  let rawV2;
  let rawLegacy;
  try {
    rawV2 = storage.getItem(STORAGE_KEY);
    rawLegacy = rawV2 === null || rawV2 === undefined ? storage.getItem(LEGACY_STORAGE_KEY) : null;
  } catch (error) {
    return { ok: false, source: 'unavailable', document: null, error: `无法读取本地存储：${messageOf(error)}` };
  }

  if (rawV2 !== null && rawV2 !== undefined) {
    let parsed;
    try { parsed = JSON.parse(rawV2); } catch {
      return { ok: false, source: 'v2-invalid', document: null, error: '新的本地保存不是有效 JSON，已保留现场，未改动当前方案', preservedRaw: rawV2 };
    }
    const checked = validateDocumentV2(parsed);
    if (!checked.ok) {
      return { ok: false, source: 'v2-invalid', document: null, error: `新的本地保存未通过校验，已保留现场：${checked.error}`, errors: checked.errors, preservedRaw: rawV2 };
    }
    return { ok: true, source: 'v2', document: checked.value, needsMigration: false, warnings: [] };
  }

  if (rawLegacy !== null && rawLegacy !== undefined) {
    let parsed;
    try { parsed = JSON.parse(rawLegacy); } catch {
      return { ok: false, source: 'legacy-invalid', document: null, error: '旧版本地保存不是有效 JSON，已保留原数据，未改动当前方案', preservedRaw: rawLegacy };
    }
    if (parsed && typeof parsed === 'object' && parsed.schemaVersion === SCHEMA_VERSION) {
      const mistaken = parseDocumentJson(rawLegacy);
      return mistaken.ok
        ? { ok: true, source: 'legacy-v2', document: mistaken.value, needsMigration: false, warnings: ['旧键中发现一份 v2 方案；已读取但未改动旧键'] }
        : { ok: false, source: 'legacy-invalid', document: null, error: `旧键中的方案未通过校验：${mistaken.error}`, errors: mistaken.errors, preservedRaw: rawLegacy };
    }
    const migrated = migrateV1ToV2(parsed);
    if (!migrated.ok) {
      return { ok: false, source: 'legacy-invalid', document: null, error: `旧版方案迁移失败，已保留原数据：${migrated.error}`, errors: migrated.errors, preservedRaw: rawLegacy };
    }
    return {
      ok: true, source: 'legacy', document: migrated.value, needsMigration: true,
      warnings: ['已从旧版只读迁移，补充了方案名、预算与目标偏好；旧版本地记录保留未改动'],
    };
  }

  return { ok: true, source: 'empty', document: null, needsMigration: false, warnings: [] };
}

