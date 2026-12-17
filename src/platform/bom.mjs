// 统一计价与可分区域下载的物料清单（BOM）：纯前端、无网络依赖。
import { FURN_MAP, DEV_MAP } from '../core/catalog.mjs';
import { validateDocumentV2 } from '../core/schema.mjs';
import { furniturePrice, devicePrice, documentTotal, insideRoom } from '../core/validate.mjs';

export const BOM_VERSION = '1.0.0';
export const UNASSIGNED_ROOM_NAME = '未分区';
export const BOM_PRICE_NOTE = '本清单采用固定目录展示价（非实时报价、非采购承诺）。标准目录项按系统目录价计价；若导入文档为某对象保存了不同价格，则沿用文档价格以确保与界面及候选成本同源。';

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function locate(room, x, y) {
  // 仅当点位恰好属于唯一房间时归属；跨区/边界或不在任何房间时如实标为未分区。
  const matches = room.filter(candidate =>
    Number.isFinite(x) && Number.isFinite(y) && insideRoom(candidate, { x, y }));
  return matches.length === 1 ? matches[0] : null;
}

/**
 * 生成物料清单。aggregated rows 按“区域 + 类别 + 类型 + 名称 + 保留价格”聚合，objectIds 可回溯每个实例。
 * 金额始终用核心 furniturePrice/devicePrice/documentTotal 计算。
 */
export function buildBom(input) {
  let normalized;
  try { normalized = validateDocumentV2(structuredClone(input)); }
  catch (error) { return { ok: false, status: 'invalid-input', version: BOM_VERSION, errors: [String(error?.message || error)], rows: [], totals: null }; }
  if (!normalized.ok) {
    return { ok: false, status: 'invalid-input', version: BOM_VERSION, errors: normalized.errors, rows: [], totals: null };
  }
  const doc = normalized.document || normalized.value || input;
  const rooms = Array.isArray(doc.rooms) ? doc.rooms : [];
  const items = Array.isArray(doc.items) ? doc.items : [];
  const devices = Array.isArray(doc.devices) ? doc.devices : [];
  const roomOrder = new Map(rooms.map((room, index) => [room.id, index]));
  const groups = new Map();
  const unassigned = [];
  const add = (object, category, location) => {
    const isFurniture = category === 'furniture';
    const map = isFurniture ? FURN_MAP : DEV_MAP;
    const unitPrice = isFurniture ? furniturePrice(object) : devicePrice(object);
    const catalog = map[object.type];
    const name = String(object.name || catalog?.name || object.type || '未命名项目');
    const roomName = location ? (location.name || UNASSIGNED_ROOM_NAME) : UNASSIGNED_ROOM_NAME;
    const roomId = location ? location.id : null;
    const key = [roomId ?? '__unassigned__', category, object.type || '', name, unitPrice].join('\u001f');
    if (!groups.has(key)) {
      groups.set(key, {
        roomId, roomName, roomType: location?.type || null, roomIndex: location ? roomOrder.get(location.id) : Number.MAX_SAFE_INTEGER,
        category, categoryLabel: isFurniture ? '家具' : '设备',
        type: object.type || '', name, quantity: 0, unit: isFurniture ? '件' : '个',
        unitPriceYuan: roundMoney(unitPrice), subtotalYuan: 0, objectIds: [],
        priceBasis: catalog && unitPrice === catalog.price ? '固定目录展示价' : '文档保存价（沿用统一计价）'
      });
    }
    const row = groups.get(key);
    row.quantity += 1;
    row.subtotalYuan = roundMoney(row.subtotalYuan + unitPrice);
    row.objectIds.push(object.id ?? null);
    if (!location) unassigned.push({ category, objectId: object.id ?? null, name, reason: '点位或中心未唯一归属任何房间' });
  };
  for (const item of items) {
    const x = (Number(item.x) || 0) + (Number(item.w) || 0) / 2;
    const y = (Number(item.y) || 0) + (Number(item.d) || 0) / 2;
    add(item, 'furniture', locate(rooms, x, y));
  }
  for (const device of devices) add(device, 'device', locate(rooms, Number(device.x), Number(device.y)));
  const categoryOrder = { furniture: 0, device: 1 };
  const rows = [...groups.values()].sort((a, b) =>
    (a.roomIndex - b.roomIndex) || (categoryOrder[a.category] - categoryOrder[b.category])
    || a.type.localeCompare(b.type) || a.name.localeCompare(b.name) || (a.unitPriceYuan - b.unitPriceYuan));
  rows.forEach((row, index) => { row.lineNo = index + 1; });
  const furnitureTotalYuan = roundMoney(items.reduce((sum, item) => sum + furniturePrice(item), 0));
  const deviceTotalYuan = roundMoney(devices.reduce((sum, device) => sum + devicePrice(device), 0));
  const grandTotalYuan = roundMoney(furnitureTotalYuan + deviceTotalYuan);
  const categoryTotals = {
    furniture: roundMoney(rows.filter(row => row.category === 'furniture').reduce((sum, row) => sum + row.subtotalYuan, 0)),
    device: roundMoney(rows.filter(row => row.category === 'device').reduce((sum, row) => sum + row.subtotalYuan, 0))
  };
  const byRoom = [];
  for (const room of [...rooms, null]) {
    const roomRows = rows.filter(row => (room ? row.roomId === room.id : row.roomId === null));
    if (roomRows.length === 0) continue;
    const furniture = roundMoney(roomRows.filter(row => row.category === 'furniture').reduce((sum, row) => sum + row.subtotalYuan, 0));
    const device = roundMoney(roomRows.filter(row => row.category === 'device').reduce((sum, row) => sum + row.subtotalYuan, 0));
    byRoom.push({
      roomId: room?.id ?? null, roomName: room ? (room.name || UNASSIGNED_ROOM_NAME) : UNASSIGNED_ROOM_NAME,
      roomType: room?.type || null, furnitureSubtotalYuan: furniture, deviceSubtotalYuan: device,
      subtotalYuan: roundMoney(furniture + device), rowCount: roomRows.length,
      furnitureQuantity: roomRows.filter(row => row.category === 'furniture').reduce((sum, row) => sum + row.quantity, 0),
      deviceQuantity: roomRows.filter(row => row.category === 'device').reduce((sum, row) => sum + row.quantity, 0)
    });
  }
  const rowSum = roundMoney(rows.reduce((sum, row) => sum + row.subtotalYuan, 0));
  const coreTotal = roundMoney(documentTotal(doc));
  const totals = {
    furnitureTotalYuan, deviceTotalYuan, grandTotalYuan,
    furnitureQuantity: items.length, deviceQuantity: devices.length,
    rowCount: rows.length,
    unassignedCount: unassigned.length,
    unassignedAmountYuan: roundMoney(rows.filter(row => row.roomId === null).reduce((sum, row) => sum + row.subtotalYuan, 0))
  };
  return {
    ok: true, status: 'ok', version: BOM_VERSION,
    documentName: doc.name || '未命名方案',
    generatedAt: new Date().toISOString(),
    priceBasis: '固定目录展示价；自定义保存价沿用统一计价',
    priceNote: BOM_PRICE_NOTE,
    rows, byRoom, totals,
    reconciliation: {
      coreDocumentTotalYuan: coreTotal,
      rowSumYuan: rowSum,
      categorySumYuan: roundMoney(categoryTotals.furniture + categoryTotals.device),
      matchesCore: rowSum === coreTotal && grandTotalYuan === coreTotal && categoryTotals.furniture === furnitureTotalYuan && categoryTotals.device === deviceTotalYuan
    },
    unassigned
  };
}

export function csvCell(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  let text = value === null || value === undefined ? '' : String(value);
  // 防电子表格公式注入：对来自用户文档、以公式引导符开头的文本加前缀单引号。
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

/**
 * 中文 Excel 可读的 UTF-8 BOM + CRLF CSV。所有行都是明细行，金额列可直接求和。
 */
export function bomToCsv(bom) {
  if (!bom || !bom.ok) throw new Error('无法导出无效的 BOM 结果');
  const header = ['行号', '区域', '类别', '项目名称', '规格/类型', '数量', '单位', '单价(元)', '小计(元)', '计价口径', '对象ID'];
  const lines = [header.map(csvCell).join(',')];
  for (const row of bom.rows) {
    lines.push([
      row.lineNo, row.roomName, row.categoryLabel, row.name, row.type, row.quantity, row.unit,
      row.unitPriceYuan, row.subtotalYuan, row.priceBasis, row.objectIds.join('|')
    ].map(csvCell).join(','));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
