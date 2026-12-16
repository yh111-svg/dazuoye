// 纯几何与数值工具：不读写 DOM，不依赖全局状态。长度单位为米，角度单位为度。

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function snapToGrid(value, enabled = true) {
  return enabled ? Number((Math.round(value / 0.1) * 0.1).toFixed(10)) : value;
}

export function worldToScreen(wx, wy, view) {
  return { x: (wx - view.x) * view.scale, y: (wy - view.y) * view.scale };
}

export function screenToWorld(point, view) {
  return { x: point.x / view.scale + view.x, y: point.y / view.scale + view.y };
}

export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** 旋转后对象在轴对齐世界坐标中的包围盒。 */
export function aabbOf(item) {
  const radians = (item.rot || 0) * Math.PI / 180;
  const c = Math.abs(Math.cos(radians));
  const s = Math.abs(Math.sin(radians));
  const w = item.w * c + item.d * s;
  const d = item.w * s + item.d * c;
  return { x: item.x - w / 2, y: item.y - d / 2, w, d };
}

export function rectsOverlap(a, b, pad = 0) {
  return a.x < b.x + b.w + pad && a.x + a.w + pad > b.x
    && a.y < b.y + b.d + pad && a.y + a.d + pad > b.y;
}

/** 把世界点变换到对象局部坐标（含对象旋转）。 */
export function toLocal(point, item) {
  const dx = point.x - item.x;
  const dy = point.y - item.y;
  const angle = -(item.rot || 0) * Math.PI / 180;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}

/** 2D 选中框的缩放/旋转手柄位置。scale 为像素/米。 */
export function handlePos(item, which, scale = 60) {
  const radians = (item.rot || 0) * Math.PI / 180;
  const lx = which === 'rotate' ? 0 : item.w / 2;
  const ly = which === 'rotate' ? (-item.d / 2 - 20 / scale) : item.d / 2;
  return {
    x: item.x + lx * Math.cos(radians) - ly * Math.sin(radians),
    y: item.y + lx * Math.sin(radians) + ly * Math.cos(radians),
  };
}
