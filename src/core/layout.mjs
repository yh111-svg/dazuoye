// 保留 v0.1.0 的启发式房间布置规则；家具工厂由调用方注入，便于单测与复用。
import { aabbOf, rectsOverlap } from './geometry.mjs';

export function autoLayoutRoom(room, makeItem){
  const out = [];
  const W = room.w, H = room.h, x0 = room.x, y0 = room.y;
  const cx = x0 + W / 2, cy = y0 + H / 2;

  const add = (type, x, y, rot, size) => {
    const it = makeItem(type, x, y, rot, size);
    const b = aabbOf(it);
    if(b.x < x0 - 0.005 || b.y < y0 - 0.005 || b.x + b.w > x0 + W + 0.005 || b.y + b.d > y0 + H + 0.005) return null;
    if(!it.flat && out.some(o => !o.flat && rectsOverlap(aabbOf(o), b, -0.02))) return null;
    out.push(it);
    return it;
  };

  switch(room.type){
    case 'living': {
      add('rug', cx, y0 + H - 1.9, 0, { w: Math.min(2.8, W - 0.6), d: 2.0 });
      add('sofa', cx, y0 + H - 0.06 - 0.475, 0, { w: Math.min(2.4, W - 0.9) });
      add('coffee_table', cx, y0 + H - 0.06 - 0.95 - 0.55);
      add('tv_stand', cx, y0 + 0.06 + 0.225, 0, { w: Math.min(1.8, W - 0.8) });
      if(W >= 4.2) add('armchair', x0 + 0.06 + 0.425, y0 + H - 1.25, 0);
      if(W >= 3.4) add('plant', x0 + W - 0.45, y0 + 0.45);
      break;
    }
    case 'bedroom': {
      const double = W >= 3.0;
      const bw = double ? 1.8 : 1.2;
      const bed = add(double ? 'bed_double' : 'bed_single', cx, y0 + 0.06 + 1.0, 0);
      if(bed){
        const nw = 0.5, nd = 0.45;
        const sideSpace = W / 2 - bw / 2 - 0.06;
        if(sideSpace >= nw + 0.04){
          add('nightstand', cx - bw / 2 - 0.06 - nw / 2, y0 + 0.06 + nd / 2, 0);
          add('nightstand', cx + bw / 2 + 0.06 + nw / 2, y0 + 0.06 + nd / 2, 0);
        }
        add('wardrobe', cx, y0 + H - 0.06 - 0.3, 0, { w: Math.min(1.8, W - 0.8) });
        if(W >= 3.6 && H >= 4.2) add('dresser', x0 + W - 0.06 - 0.25, y0 + 2.4, 90);
      }
      break;
    }
    case 'dining': {
      const tw = Math.min(1.6, W - 1.4);
      const t = add('dining_table', cx, cy, 0, { w: tw, d: 0.9 });
      if(t){
        const chW = 0.46, chD = 0.48, gap = 0.06;
        const seats = tw >= 1.5 ? 2 : 1;
        for(let i = 0; i < seats; i++){
          const px = seats === 2 ? cx + (i === 0 ? -0.42 : 0.42) : cx;
          add('dining_chair', px, cy - 0.45 - gap - chD / 2, 0);
          add('dining_chair', px, cy + 0.45 + gap + chD / 2, 180);
        }
        add('dining_chair', cx - tw / 2 - gap - chW / 2, cy, 270);
        add('dining_chair', cx + tw / 2 + gap + chW / 2, cy, 90);
      }
      add('sideboard', cx, y0 + H - 0.06 - 0.21, 0, { w: Math.min(1.4, W - 1.0) });
      break;
    }
    case 'kitchen': {
      const cw = Math.min(2.4, W - 1.3);
      add('kitchen_cabinet', x0 + 0.06 + cw / 2, y0 + 0.06 + 0.3, 0, { w: cw });
      add('fridge', x0 + W - 0.06 - 0.375, y0 + 0.06 + 0.36);
      if(H >= 3.0 && W >= 2.6) add('island', cx, y0 + H - 0.06 - 0.425, 0, { w: Math.min(1.6, W - 1.0) });
      break;
    }
    case 'bath': {
      add('toilet', x0 + 0.06 + 0.36, y0 + 0.06 + 0.21, 270);
      add('basin', x0 + W - 0.06 - 0.25, y0 + 0.06 + 0.45, 90, { w: Math.min(0.9, H - 0.3), d: 0.5 });
      if(W >= 2.0 && H >= 2.6) add('shower', x0 + 0.06 + 0.475, y0 + H - 0.06 - 0.475, 0);
      if(H >= 3.4) add('washer', x0 + W - 0.06 - 0.3, y0 + H - 0.06 - 0.3, 0);
      break;
    }
    case 'study': {
      add('desk', cx, y0 + 0.06 + 0.35, 0, { w: Math.min(1.4, W - 0.4) });
      add('office_chair', cx, y0 + 0.06 + 0.7 + 0.36, 0);
      add('bookshelf', cx, y0 + H - 0.06 - 0.175, 0, { w: Math.min(1.2, W - 0.4) });
      break;
    }
    case 'balcony': {
      add('plant', x0 + 0.4, y0 + 0.4, 0);
      add('plant', x0 + W - 0.4, y0 + 0.4, 0);
      add('armchair', cx, y0 + H - 0.7, 0);
      break;
    }
    case 'entry': {
      add('sideboard', cx, y0 + H - 0.06 - 0.21, 0, { w: Math.min(1.2, W - 0.5) });
      add('plant', x0 + W - 0.4, y0 + 0.4, 0);
      break;
    }
  }
  return out;
}

function runAutoLayout(){
  if(!state.rooms.length){ toast('还没有房间，先画一个房间吧'); return; }
  const sel = getSelected();
  const targets = (sel && selection.kind === 'room') ? [sel] : state.rooms.slice();
  targets.forEach(room => {
    state.items = state.items.filter(it =>
      !(it.x >= room.x && it.x <= room.x + room.w && it.y >= room.y && it.y <= room.y + room.h));
    state.items.push(...autoLayoutRoom(room));
  });
  pushHistory(); saveLocal();
  refreshRight(); render();
  toast('已为 ' + targets.length + ' 个房间生成家具布局');
}
