// 二维矢量家具图形，从 v0.1.0 原样抽离；只通过传入 Canvas2D 上下文绘制。
function rrPath(c, x, y, w, h, r){
  r = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
function box(c, x, y, w, h, r, fill, stroke, lw){
  rrPath(c, x, y, w, h, r);
  if(fill){ c.fillStyle = fill; c.fill(); }
  if(stroke){ c.strokeStyle = stroke; c.lineWidth = lw || 1.2; c.stroke(); }
}

/* ---- 家具图形 ---- */
const DRAW = {};

DRAW.sofa = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.09*s, '#e8dfcc', '#c3ae8e');
  box(c, -W/2, -D/2, W, D*0.26, 0.08*s, '#dccfb6', '#c3ae8e');
  box(c, -W/2, -D/2, W*0.08, D, 0.06*s, '#e2d6c0', '#c3ae8e');
  box(c, W/2 - W*0.08, -D/2, W*0.08, D, 0.06*s, '#e2d6c0', '#c3ae8e');
  c.beginPath();
  c.moveTo(0, -D/2 + D*0.26); c.lineTo(0, D/2);
  c.strokeStyle = '#c3ae8e'; c.lineWidth = 1; c.stroke();
};
DRAW.armchair = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.12*s, '#e8dfcc', '#c3ae8e');
  box(c, -W/2, -D/2, W, D*0.3, 0.1*s, '#dccfb6', '#c3ae8e');
  box(c, -W/2, -D/2, W*0.14, D, 0.08*s, '#e2d6c0', '#c3ae8e');
  box(c, W/2 - W*0.14, -D/2, W*0.14, D, 0.08*s, '#e2d6c0', '#c3ae8e');
};
DRAW.coffee_table = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.07*s, '#e6d8bf', '#c3ae8e');
  box(c, -W/2 + 0.09*s, -D/2 + 0.07*s, W - 0.18*s, D - 0.14*s, 0.04*s, null, '#d3c1a2', 1);
};
DRAW.tv_stand = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.05*s, '#ddd5c6', '#b3a894');
  const tw = Math.min(W * 0.78, 1.25 * s);
  box(c, -tw/2, -D/2 + 0.05*s, tw, Math.max(0.06*s, D*0.3), 0.02*s, '#3f4654', '#2b303b', 1);
};
DRAW.rug = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.06*s, '#edf1f7', '#ccd6e2', 1);
  c.setLineDash([4, 4]);
  box(c, -W/2 + 0.1*s, -D/2 + 0.1*s, W - 0.2*s, D - 0.2*s, 0.04*s, null, '#c2cedc', 1);
  c.setLineDash([]);
};
DRAW.bed_double = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.05*s, '#eef1f6', '#b9c2d0');
  box(c, -W/2 + 0.03*s, -D/2 + 0.5*s, W - 0.06*s, D - 0.53*s, 0.05*s, '#dbe6f5', '#a9bdd8');
  box(c, -W/2 + 0.1*s, -D/2 + 0.2*s, W*0.36, 0.26*s, 0.07*s, '#ffffff', '#c3ccd9');
  box(c, W/2 - 0.1*s - W*0.36, -D/2 + 0.2*s, W*0.36, 0.26*s, 0.07*s, '#ffffff', '#c3ccd9');
  box(c, -W/2, -D/2, W, 0.15*s, 0.04*s, '#c9b79c', '#a89476');
};
DRAW.bed_single = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.05*s, '#eef1f6', '#b9c2d0');
  box(c, -W/2 + 0.03*s, -D/2 + 0.5*s, W - 0.06*s, D - 0.53*s, 0.05*s, '#dbe6f5', '#a9bdd8');
  box(c, -W*0.32, -D/2 + 0.2*s, W*0.64, 0.26*s, 0.07*s, '#ffffff', '#c3ccd9');
  box(c, -W/2, -D/2, W, 0.15*s, 0.04*s, '#c9b79c', '#a89476');
};
DRAW.nightstand = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.04*s, '#e6d8bf', '#c3ae8e');
  c.beginPath(); c.moveTo(-W/2 + 0.05*s, 0); c.lineTo(W/2 - 0.05*s, 0);
  c.strokeStyle = '#c3ae8e'; c.lineWidth = 1; c.stroke();
  c.beginPath(); c.arc(0, D*0.18, Math.max(1.5, 0.025*s), 0, 7); c.fillStyle = '#b3a084'; c.fill();
};
DRAW.wardrobe = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.03*s, '#e0d3bc', '#bda78a');
  c.beginPath(); c.moveTo(0, -D/2 + 0.02*s); c.lineTo(0, D/2 - 0.02*s);
  c.strokeStyle = '#bda78a'; c.lineWidth = 1; c.stroke();
  c.beginPath();
  c.moveTo(-0.06*s, -D*0.12); c.lineTo(-0.06*s, D*0.12);
  c.moveTo(0.06*s, -D*0.12); c.lineTo(0.06*s, D*0.12);
  c.strokeStyle = '#9c8a6e'; c.lineWidth = 2; c.stroke();
};
DRAW.dresser = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.03*s, '#e6d8bf', '#c3ae8e');
  c.beginPath();
  c.ellipse(0, 0, Math.min(W * 0.22, 0.24 * s), D * 0.3, 0, 0, 7);
  c.fillStyle = '#eaf1f8'; c.fill();
  c.strokeStyle = '#c3ae8e'; c.lineWidth = 1; c.stroke();
};
DRAW.dining_table = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.06*s, '#e6d8bf', '#c3ae8e');
  box(c, -W/2 + 0.08*s, -D/2 + 0.08*s, W - 0.16*s, D - 0.16*s, 0.03*s, null, '#d3c1a2', 1);
};
DRAW.dining_chair = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.05*s, '#e6d8bf', '#c3ae8e');
  box(c, -W/2, -D/2, W, D*0.24, 0.04*s, '#d9c8a8', '#c3ae8e');
};
DRAW.sideboard = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.03*s, '#e6d8bf', '#c3ae8e');
  for(let i = 1; i < 3; i++){
    const x = -W/2 + W * i / 3;
    c.beginPath(); c.moveTo(x, -D/2 + 0.02*s); c.lineTo(x, D/2 - 0.02*s);
    c.strokeStyle = '#cdb99a'; c.lineWidth = 1; c.stroke();
  }
};
DRAW.kitchen_cabinet = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.02*s, '#e9edf2', '#b8c2ce');
  box(c, -W*0.34, -D*0.22, W*0.26, D*0.44, 0.02*s, '#f7fafc', '#a8b6c6');
  const cx2 = W * 0.22, rr = Math.min(0.11 * s, D * 0.18);
  c.beginPath(); c.arc(cx2, -D*0.13, rr, 0, 7); c.strokeStyle = '#8f9aa8'; c.lineWidth = 1.2; c.stroke();
  c.beginPath(); c.arc(cx2, D*0.15, rr * 0.85, 0, 7); c.stroke();
};
DRAW.fridge = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.04*s, '#eef2f7', '#b8c2ce');
  c.beginPath(); c.moveTo(-W/2 + 0.02*s, 0); c.lineTo(W/2 - 0.02*s, 0);
  c.strokeStyle = '#b8c2ce'; c.lineWidth = 1; c.stroke();
  c.beginPath(); c.moveTo(W/2 - 0.1*s, -D*0.36); c.lineTo(W/2 - 0.1*s, -D*0.16);
  c.strokeStyle = '#94a3b8'; c.lineWidth = 2.4; c.stroke();
};
DRAW.island = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.04*s, '#e9edf2', '#b8c2ce');
  box(c, -W/2 + 0.07*s, -D/2 + 0.07*s, W - 0.14*s, D - 0.14*s, 0.03*s, null, '#c8d1dc', 1);
};
DRAW.toilet = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D*0.28, 0.03*s, '#f2f5f9', '#b8c2ce');
  c.beginPath(); c.ellipse(0, D*0.16, W*0.44, D*0.32, 0, 0, 7);
  c.fillStyle = '#fbfdff'; c.fill(); c.strokeStyle = '#b8c2ce'; c.lineWidth = 1.2; c.stroke();
  c.beginPath(); c.ellipse(0, D*0.16, W*0.3, D*0.2, 0, 0, 7);
  c.strokeStyle = '#dbe3ec'; c.lineWidth = 1; c.stroke();
};
DRAW.basin = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.02*s, '#eef2f7', '#b8c2ce');
  c.beginPath(); c.ellipse(0, D*0.08, W*0.32, D*0.28, 0, 0, 7);
  c.fillStyle = '#fbfdff'; c.fill(); c.strokeStyle = '#b8c2ce'; c.lineWidth = 1.2; c.stroke();
  c.beginPath(); c.arc(0, -D*0.3, Math.max(1.5, 0.03*s), 0, 7);
  c.fillStyle = '#94a3b8'; c.fill();
};
DRAW.shower = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.03*s, '#eef6fa', '#a8c4d4');
  c.beginPath();
  c.moveTo(-W/2, -D/2); c.lineTo(W/2, D/2);
  c.moveTo(W/2, -D/2); c.lineTo(-W/2, D/2);
  c.strokeStyle = '#cfe2ec'; c.lineWidth = 1; c.stroke();
  c.beginPath(); c.arc(0, 0, Math.max(2, 0.05*s), 0, 7); c.fillStyle = '#a8c4d4'; c.fill();
};
DRAW.bathtub = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.12*s, '#eef6fa', '#a8c4d4');
  box(c, -W/2 + 0.1*s, -D/2 + 0.1*s, W - 0.2*s, D - 0.2*s, 0.1*s, '#fbfeff', '#cfe2ec');
  c.beginPath(); c.arc(W/2 - 0.2*s, 0, Math.max(1.5, 0.03*s), 0, 7); c.fillStyle = '#a8c4d4'; c.fill();
};
DRAW.washer = (c, s, w, d) => {
  const W = w * s, D = d * s, m = Math.min(W, D);
  box(c, -W/2, -D/2, W, D, 0.03*s, '#eef2f7', '#b8c2ce');
  c.beginPath(); c.arc(0, 0, m * 0.32, 0, 7); c.fillStyle = '#fbfdff'; c.fill();
  c.strokeStyle = '#b8c2ce'; c.lineWidth = 1.2; c.stroke();
  c.beginPath(); c.arc(0, 0, m * 0.2, 0, 7); c.strokeStyle = '#dbe3ec'; c.lineWidth = 1; c.stroke();
};
DRAW.desk = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.03*s, '#e6d8bf', '#c3ae8e');
  box(c, -W/2 + 0.07*s, -D/2 + 0.07*s, W - 0.14*s, D - 0.14*s, 0.02*s, null, '#d3c1a2', 1);
};
DRAW.office_chair = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.16*s, '#dfe7f2', '#a9bbd3');
  box(c, -W/2, -D/2, W, D*0.24, 0.1*s, '#cfdcec', '#a9bbd3');
};
DRAW.bookshelf = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.02*s, '#e6d8bf', '#c3ae8e');
  const n = Math.max(3, Math.round(W / (0.32 * s)));
  for(let i = 1; i < n; i++){
    const x = -W/2 + W * i / n;
    c.beginPath(); c.moveTo(x, -D/2 + 0.02*s); c.lineTo(x, D/2 - 0.02*s);
    c.strokeStyle = '#cdb99a'; c.lineWidth = 1; c.stroke();
  }
};
DRAW.plant = (c, s, w, d) => {
  const m = Math.min(w, d) * s;
  c.beginPath(); c.arc(0, 0, m * 0.45, 0, 7);
  c.fillStyle = '#dcecd6'; c.fill(); c.strokeStyle = '#8fb886'; c.lineWidth = 1.2; c.stroke();
  for(let i = 0; i < 5; i++){
    const a = i / 5 * Math.PI * 2;
    c.beginPath();
    c.arc(Math.cos(a) * m * 0.2, Math.sin(a) * m * 0.2, m * 0.16, 0, 7);
    c.fillStyle = '#b6d9a8'; c.fill();
  }
  c.beginPath(); c.arc(0, 0, m * 0.1, 0, 7); c.fillStyle = '#7fae74'; c.fill();
};
DRAW.door = (c, s, w, d) => {
  const W = w * s, D = Math.max(d * s, 5);
  box(c, -W/2, -D/2, W, D, 0.02*s, '#ffffff', '#b09a78');
  c.beginPath(); c.moveTo(-W/2, 0); c.lineTo(W/2, 0);
  c.strokeStyle = '#d9c9ae'; c.lineWidth = 1; c.stroke();
};
DRAW.window = (c, s, w, d) => {
  const W = w * s, D = Math.max(d * s, 5);
  box(c, -W/2, -D/2, W, D, 0.02*s, '#e8f4fb', '#8ab6d4');
  c.beginPath(); c.moveTo(-W/2, D*0.1); c.lineTo(W/2, D*0.1);
  c.strokeStyle = '#8ab6d4'; c.lineWidth = 1; c.stroke();
};
DRAW.def = (c, s, w, d) => {
  const W = w * s, D = d * s;
  box(c, -W/2, -D/2, W, D, 0.04*s, '#e5e7eb', '#9ca3af');
};

export { rrPath, box, DRAW };
