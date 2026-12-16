// 自研零依赖透视渲染器，从 v0.1.0 原样抽离并封装为显式依赖的工厂。
export function createScene3D(rt) {
  const { canvas, ctx, state, view, FONT, FURN_MAP, DEV_MAP, rrPath, drawDevBadge, clamp, snapV, getPos } = rt;
  const getSelected = () => rt.getSelected();
const cam3 = { yaw:-0.62, pitch:0.82, dist:16, tx:6, ty:0, tz:3.8 };
let camEye = null, camR = null, camU = null, camF = null, camFocal = 800, camW = 0, camH = 0;
let drag3 = null;
let mouseGround = null;
let cam3Init = false;

const C3 = {
  wood:'#c9b28c', woodDark:'#ad946c', fabric:'#d9ccb4', fabricDark:'#c0ad92',
  white:'#eef2f8', dark:'#3d4553', glass:'#c9e4f2', leaf:'#8cbd7c', blue:'#bcd0ea'
};

const H3 = {
  sofa:0.86, armchair:0.86, coffee_table:0.74, tv_stand:1.24, rug:0.02,
  bed_double:1.02, bed_single:1.02, nightstand:0.5, wardrobe:1.96, dresser:1.4,
  dining_table:0.78, dining_chair:0.9, sideboard:0.85, kitchen_cabinet:0.88,
  fridge:1.8, island:0.9, toilet:0.78, basin:0.84, shower:1.93, bathtub:0.56,
  washer:0.86, desk:0.78, office_chair:0.96, bookshelf:1.9, plant:0.88,
  door:2.05, window:2.2
};

/* 每种家具的 3D 体块组成：x/z 为局部中心偏移，y 为底部高度 */
const FURN3D = {
  sofa: (w, d) => [
    { x:0, y:0, z:0, w, h:0.42, d, c:C3.fabric },
    { x:0, y:0.42, z:-d/2+0.09, w, h:0.4, d:0.18, c:C3.fabricDark },
    { x:-w/2+0.08, y:0, z:0, w:0.16, h:0.66, d, c:C3.fabricDark },
    { x:w/2-0.08, y:0, z:0, w:0.16, h:0.66, d, c:C3.fabricDark },
    { x:0, y:0.42, z:0.04, w:w-0.36, h:0.09, d:d-0.24, c:'#e7ddc9' }
  ],
  armchair: (w, d) => [
    { x:0, y:0, z:0, w, h:0.42, d, c:C3.fabric },
    { x:0, y:0.42, z:-d/2+0.08, w, h:0.38, d:0.16, c:C3.fabricDark },
    { x:-w/2+0.07, y:0, z:0, w:0.14, h:0.64, d, c:C3.fabricDark },
    { x:w/2-0.07, y:0, z:0, w:0.14, h:0.64, d, c:C3.fabricDark },
    { x:0, y:0.42, z:0.03, w:w-0.32, h:0.09, d:d-0.22, c:'#e7ddc9' }
  ],
  coffee_table: (w, d) => [
    { x:0, y:0.68, z:0, w, h:0.06, d, c:C3.wood },
    { x:-w/2+0.09, y:0, z:-d/2+0.09, w:0.07, h:0.68, d:0.07, c:C3.woodDark },
    { x:w/2-0.09, y:0, z:-d/2+0.09, w:0.07, h:0.68, d:0.07, c:C3.woodDark },
    { x:-w/2+0.09, y:0, z:d/2-0.09, w:0.07, h:0.68, d:0.07, c:C3.woodDark },
    { x:w/2-0.09, y:0, z:d/2-0.09, w:0.07, h:0.68, d:0.07, c:C3.woodDark }
  ],
  tv_stand: (w, d) => [
    { x:0, y:0, z:0, w, h:0.45, d, c:C3.wood },
    { x:0, y:0.5, z:-d/2+0.07, w:Math.min(w*0.8, 1.3), h:0.72, d:0.06, c:C3.dark }
  ],
  rug: (w, d) => [
    { x:0, y:0, z:0, w, h:0.02, d, c:'#dde7f2' }
  ],
  bed_double: (w, d) => [
    { x:0, y:0, z:0, w, h:0.26, d, c:C3.wood },
    { x:0, y:0.26, z:0.02, w:w-0.06, h:0.22, d:d-0.06, c:'#f6f9fd' },
    { x:0, y:0.26, z:-d/2+0.06, w, h:0.75, d:0.12, c:C3.woodDark },
    { x:0, y:0.48, z:d*0.13, w:w-0.12, h:0.1, d:d*0.52, c:C3.blue },
    { x:-w*0.23, y:0.48, z:-d/2+0.36, w:w*0.36, h:0.12, d:0.32, c:'#ffffff' },
    { x:w*0.23, y:0.48, z:-d/2+0.36, w:w*0.36, h:0.12, d:0.32, c:'#ffffff' }
  ],
  bed_single: (w, d) => [
    { x:0, y:0, z:0, w, h:0.26, d, c:C3.wood },
    { x:0, y:0.26, z:0.02, w:w-0.06, h:0.22, d:d-0.06, c:'#f6f9fd' },
    { x:0, y:0.26, z:-d/2+0.06, w, h:0.75, d:0.12, c:C3.woodDark },
    { x:0, y:0.48, z:d*0.13, w:w-0.12, h:0.1, d:d*0.52, c:C3.blue },
    { x:0, y:0.48, z:-d/2+0.36, w:w*0.6, h:0.12, d:0.32, c:'#ffffff' }
  ],
  nightstand: (w, d) => [
    { x:0, y:0, z:0, w, h:0.5, d, c:C3.wood }
  ],
  wardrobe: (w, d) => [
    { x:0, y:0, z:0, w, h:1.95, d, c:C3.wood },
    { x:0, y:0, z:d/2-0.02, w:w-0.06, h:1.88, d:0.04, c:C3.woodDark }
  ],
  dresser: (w, d) => [
    { x:0, y:0, z:0, w, h:0.78, d, c:C3.wood },
    { x:0, y:0.78, z:-d/2+0.05, w:w*0.5, h:0.6, d:0.04, c:'#cfe4f2' }
  ],
  dining_table: (w, d) => [
    { x:0, y:0.72, z:0, w, h:0.06, d, c:C3.wood },
    { x:-w/2+0.1, y:0, z:-d/2+0.1, w:0.08, h:0.72, d:0.08, c:C3.woodDark },
    { x:w/2-0.1, y:0, z:-d/2+0.1, w:0.08, h:0.72, d:0.08, c:C3.woodDark },
    { x:-w/2+0.1, y:0, z:d/2-0.1, w:0.08, h:0.72, d:0.08, c:C3.woodDark },
    { x:w/2-0.1, y:0, z:d/2-0.1, w:0.08, h:0.72, d:0.08, c:C3.woodDark }
  ],
  dining_chair: (w, d) => [
    { x:0, y:0, z:0, w:w*0.9, h:0.42, d:d*0.9, c:C3.wood },
    { x:0, y:0.42, z:-d/2+0.04, w:w*0.9, h:0.46, d:0.07, c:C3.woodDark }
  ],
  sideboard: (w, d) => [
    { x:0, y:0, z:0, w, h:0.85, d, c:C3.wood }
  ],
  kitchen_cabinet: (w, d) => [
    { x:0, y:0, z:0, w, h:0.82, d, c:C3.white },
    { x:0, y:0.82, z:0, w, h:0.05, d:d+0.03, c:'#b9c4d2' }
  ],
  fridge: (w, d) => [
    { x:0, y:0, z:0, w, h:1.8, d, c:'#e9eef5' }
  ],
  island: (w, d) => [
    { x:0, y:0, z:0, w, h:0.85, d, c:C3.white },
    { x:0, y:0.85, z:0, w, h:0.05, d:d+0.03, c:'#b9c4d2' }
  ],
  toilet: (w, d) => [
    { x:0, y:0, z:0.08, w:w*0.95, h:0.42, d:d*0.7, c:'#f7fafd' },
    { x:0, y:0, z:-d/2+0.11, w, h:0.76, d:0.22, c:'#eef3f9' }
  ],
  basin: (w, d) => [
    { x:0, y:0, z:0, w, h:0.78, d, c:C3.white },
    { x:0, y:0.78, z:0, w:w+0.02, h:0.05, d:d+0.02, c:'#dbe3ec' }
  ],
  shower: (w, d) => [
    { x:0, y:0, z:0, w, h:0.07, d, c:'#e3edf4' },
    { x:0, y:0.07, z:-d/2+0.03, w, h:1.85, d:0.05, c:C3.glass },
    { x:-w/2+0.03, y:0.07, z:0, w:0.05, h:1.85, d, c:C3.glass }
  ],
  bathtub: (w, d) => [
    { x:0, y:0, z:0, w, h:0.55, d, c:'#f2f7fb' }
  ],
  washer: (w, d) => [
    { x:0, y:0, z:0, w, h:0.85, d, c:'#e9eef5' }
  ],
  desk: (w, d) => [
    { x:0, y:0.72, z:0, w, h:0.06, d, c:C3.wood },
    { x:-w/2+0.1, y:0, z:-d/2+0.1, w:0.07, h:0.72, d:0.07, c:C3.woodDark },
    { x:w/2-0.1, y:0, z:-d/2+0.1, w:0.07, h:0.72, d:0.07, c:C3.woodDark },
    { x:-w/2+0.1, y:0, z:d/2-0.1, w:0.07, h:0.72, d:0.07, c:C3.woodDark },
    { x:w/2-0.1, y:0, z:d/2-0.1, w:0.07, h:0.72, d:0.07, c:C3.woodDark }
  ],
  office_chair: (w, d) => [
    { x:0, y:0, z:0, w:w*0.85, h:0.45, d:d*0.85, c:'#c3d2e6' },
    { x:0, y:0.45, z:-d/2+0.05, w:w*0.85, h:0.5, d:0.08, c:'#a9bbd3' }
  ],
  bookshelf: (w, d) => [
    { x:0, y:0, z:0, w, h:1.9, d, c:C3.wood },
    { x:0, y:0, z:d/2-0.02, w:w-0.06, h:1.84, d:0.04, c:C3.woodDark }
  ],
  plant: (w, d) => [
    { x:0, y:0, z:0, w:0.3, h:0.32, d:0.3, c:'#c9b6a0' },
    { x:0, y:0.32, z:0, w:Math.max(0.42, w*0.8), h:0.55, d:Math.max(0.42, d*0.8), c:C3.leaf }
  ],
  door: (w, d) => [
    { x:0, y:0, z:0, w, h:2.05, d:Math.max(0.08, d), c:C3.woodDark }
  ],
  window: (w, d) => [
    { x:0, y:0.9, z:0, w, h:1.3, d:Math.max(0.06, d), c:'#a9d4ea' }
  ]
};

/* ---- 向量与颜色工具 ---- */
function norm3(v){
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x:v.x/l, y:v.y/l, z:v.z/l };
}
function cross3(a, b){
  return { x:a.y*b.z - a.z*b.y, y:a.z*b.x - a.x*b.z, z:a.x*b.y - a.y*b.x };
}
function hexToRgb(hex){
  hex = String(hex).replace('#', '');
  if(hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  const n = parseInt(hex, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function shadeHex(hex, f){
  const rgb = hexToRgb(hex);
  const c = v => Math.max(0, Math.min(255, Math.round(v * f)));
  return 'rgb(' + c(rgb[0]) + ',' + c(rgb[1]) + ',' + c(rgb[2]) + ')';
}
const L3 = norm3({ x:-0.42, y:0.86, z:0.38 });
function litColor(hex, n){
  const d = Math.max(0, n.x * L3.x + n.y * L3.y + n.z * L3.z);
  return shadeHex(hex, 0.72 + 0.36 * d);
}

/* ---- 相机 ---- */
function setupCam3(W, H){
  camW = W; camH = H;
  const cp = Math.cos(cam3.pitch), sp = Math.sin(cam3.pitch);
  camEye = {
    x: cam3.tx + cam3.dist * cp * Math.sin(cam3.yaw),
    y: cam3.ty + cam3.dist * sp,
    z: cam3.tz + cam3.dist * cp * Math.cos(cam3.yaw)
  };
  camF = norm3({ x: cam3.tx - camEye.x, y: cam3.ty - camEye.y, z: cam3.tz - camEye.z });
  camR = norm3(cross3(camF, { x:0, y:1, z:0 }));
  camU = cross3(camR, camF);
  camFocal = (H / 2) / Math.tan(25 * Math.PI / 180);
}
function projCam(p){
  const dx = p.x - camEye.x, dy = p.y - camEye.y, dz = p.z - camEye.z;
  return {
    x: dx * camR.x + dy * camR.y + dz * camR.z,
    y: dx * camU.x + dy * camU.y + dz * camU.z,
    z: dx * camF.x + dy * camF.y + dz * camF.z
  };
}
function toScreen3(p){
  const c = projCam(p);
  if(c.z <= 0.12) return null;
  return { x: camW / 2 + c.x / c.z * camFocal, y: camH / 2 - c.y / c.z * camFocal, z: c.z };
}
function screenToGround(sx, sy){
  if(!camF) return null;
  const nx = (sx - camW / 2) / camFocal;
  const ny = -(sy - camH / 2) / camFocal;
  const dx = camF.x + camR.x * nx + camU.x * ny;
  const dy = camF.y + camR.y * nx + camU.y * ny;
  const dz = camF.z + camR.z * nx + camU.z * ny;
  if(dy > -1e-5) return null;
  const t = -camEye.y / dy;
  if(t <= 0) return null;
  return { x: camEye.x + dx * t, z: camEye.z + dz * t };
}

/* ---- 几何构建 ---- */
function addBox3(out, cx, y0, cz, w, h, d, color, rotDeg, offX, offZ){
  const r = (rotDeg || 0) * Math.PI / 180;
  const co = Math.cos(r), si = Math.sin(r);
  const hw = w / 2, hd = d / 2, ox = offX || 0, oz = offZ || 0;
  const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  const base = corners.map(([lx, lz]) => {
    const px = lx + ox, pz = lz + oz;
    return { x: cx + px * co - pz * si, z: cz + px * si + pz * co };
  });
  const V = base.map(p => ({ x:p.x, y:y0, z:p.z }))
    .concat(base.map(p => ({ x:p.x, y:y0 + h, z:p.z })));
  const defs = [
    { idx:[4,5,6,7], n:{ x:0, y:1, z:0 } },
    { idx:[0,1,5,4], n:{ x:0, y:0, z:-1 } },
    { idx:[2,3,7,6], n:{ x:0, y:0, z:1 } },
    { idx:[1,2,6,5], n:{ x:1, y:0, z:0 } },
    { idx:[3,0,4,7], n:{ x:-1, y:0, z:0 } }
  ];
  defs.forEach(f => {
    const pts = f.idx.map(i => V[i]);
    const nx = f.n.x * co - f.n.z * si;
    const nz = f.n.x * si + f.n.z * co;
    const n = { x:nx, y:f.n.y, z:nz };
    let sx = 0, sy = 0, sz = 0;
    pts.forEach(p => { sx += p.x; sy += p.y; sz += p.z; });
    const light = 0.72 + 0.36 * Math.max(0, n.x * L3.x + n.y * L3.y + n.z * L3.z);
    out.push({
      pts, n,
      center:{ x:sx / 4, y:sy / 4, z:sz / 4 },
      c: shadeHex(color, light),
      s: shadeHex(color, light * 0.9)
    });
  });
}

function buildItemFaces(it){
  const fn = FURN3D[it.type];
  const parts = fn ? fn(it.w, it.d) : [{ x:0, y:0, z:0, w:it.w, h:0.6, d:it.d, c:C3.white }];
  const out = [];
  parts.forEach(p => addBox3(out, it.x, p.y, it.y, p.w, p.h, p.d, p.c, it.rot || 0, p.x, p.z));
  return out;
}

function addWalls3(out, r){
  const H = 2.55, T = 0.12;
  const defs = [
    { cx:r.x + r.w / 2, cz:r.y - T / 2, w:r.w + T * 2, d:T, nx:0, nz:-1 },
    { cx:r.x + r.w / 2, cz:r.y + r.h + T / 2, w:r.w + T * 2, d:T, nx:0, nz:1 },
    { cx:r.x - T / 2, cz:r.y + r.h / 2, w:T, d:r.h + T * 2, nx:-1, nz:0 },
    { cx:r.x + r.w + T / 2, cz:r.y + r.h / 2, w:T, d:r.h + T * 2, nx:1, nz:0 }
  ];
  defs.forEach(d => {
    const facing = (camEye.x - d.cx) * d.nx + (camEye.z - d.cz) * d.nz;
    if(facing > 0){
      addBox3(out, d.cx, 0, d.cz, d.w, 0.09, d.d, '#c8d4e3', 0, 0, 0);
    } else {
      addBox3(out, d.cx, 0, d.cz, d.w, H, d.d, '#fbfdff', 0, 0, 0);
    }
  });
}

/* ---- 光栅化 ---- */
function fillCamPoly(camPts, color, edge){
  const NEAR = 0.15;
  const out = [];
  const n = camPts.length;
  for(let i = 0; i < n; i++){
    const a = camPts[i], b = camPts[(i + 1) % n];
    const da = a.z - NEAR, db = b.z - NEAR;
    if(da >= 0) out.push(a);
    if((da >= 0) !== (db >= 0)){
      const t = da / (da - db);
      out.push({ x:a.x + (b.x - a.x) * t, y:a.y + (b.y - a.y) * t, z:NEAR });
    }
  }
  if(out.length < 3) return;
  ctx.beginPath();
  for(let i = 0; i < out.length; i++){
    const p = out[i];
    const sx = camW / 2 + p.x / p.z * camFocal;
    const sy = camH / 2 - p.y / p.z * camFocal;
    if(i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = edge || color;
  ctx.lineWidth = edge ? 0.9 : 0.7;
  ctx.stroke();
}

function drawFace3(f){
  const n = f.n, c = f.center;
  const vx = camEye.x - c.x, vy = camEye.y - c.y, vz = camEye.z - c.z;
  if(vx * n.x + vy * n.y + vz * n.z <= 0) return;
  fillCamPoly(f.pts.map(projCam), f.c, f.s);
}

function drawQuad3(pts, color){
  fillCamPoly(pts.map(projCam), color);
}

function drawLine3(a, b){
  const pa = projCam(a), pb = projCam(b);
  if(pa.z < 0.2 || pb.z < 0.2) return;
  ctx.beginPath();
  ctx.moveTo(camW / 2 + pa.x / pa.z * camFocal, camH / 2 - pa.y / pa.z * camFocal);
  ctx.lineTo(camW / 2 + pb.x / pb.z * camFocal, camH / 2 - pb.y / pb.z * camFocal);
  ctx.stroke();
}

function strokePoly3(pts, color, lw){
  const cam = pts.map(projCam);
  if(cam.some(p => p.z < 0.2)) return;
  ctx.beginPath();
  cam.forEach((p, i) => {
    const x = camW / 2 + p.x / p.z * camFocal;
    const y = camH / 2 - p.y / p.z * camFocal;
    if(i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.stroke();
}

function sceneBounds3(){
  if(!state.rooms.length) return { minX:-6, maxX:12, minZ:-6, maxZ:10 };
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  state.rooms.forEach(r => {
    minX = Math.min(minX, r.x); minZ = Math.min(minZ, r.y);
    maxX = Math.max(maxX, r.x + r.w); maxZ = Math.max(maxZ, r.y + r.h);
  });
  return { minX, maxX, minZ, maxZ };
}

function fit3(){
  const b = sceneBounds3();
  cam3.tx = (b.minX + b.maxX) / 2;
  cam3.tz = (b.minZ + b.maxZ) / 2;
  const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
  cam3.dist = clamp(span * 0.9 + 2.5, 7, 80);
  cam3.yaw = -0.62;
  cam3.pitch = 0.82;
  cam3.ty = 0.55;
}

/* ---- 3D 场景绘制 ---- */
function drawGroundPlane(b){
  const x0 = Math.floor(b.minX) - 12, x1 = Math.ceil(b.maxX) + 12;
  const z0 = Math.floor(b.minZ) - 12, z1 = Math.ceil(b.maxZ) + 12;
  drawQuad3([
    { x:x0, y:-0.02, z:z0 }, { x:x1, y:-0.02, z:z0 },
    { x:x1, y:-0.02, z:z1 }, { x:x0, y:-0.02, z:z1 }
  ], '#e8eef7');
  ctx.strokeStyle = '#dbe4ef';
  ctx.lineWidth = 1;
  for(let x = x0; x <= x1; x++) drawLine3({ x, y:-0.012, z:z0 }, { x, y:-0.012, z:z1 });
  for(let z = z0; z <= z1; z++) drawLine3({ x:x0, y:-0.012, z }, { x:x1, y:-0.012, z });
}

function drawShadow3(it){
  const hw = it.w / 2 + 0.05, hd = it.d / 2 + 0.05;
  const r = (it.rot || 0) * Math.PI / 180;
  const c = Math.cos(r), s = Math.sin(r);
  const pts = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([lx, lz]) => ({
    x: it.x + lx * c - lz * s + 0.07,
    y: 0.005,
    z: it.y + lx * s + lz * c + 0.07
  }));
  fillCamPoly(pts.map(projCam), 'rgba(28,42,68,0.085)');
}

function drawRoomTag3(r){
  const p = toScreen3({ x:r.x + r.w / 2, y:0.02, z:r.y + r.h / 2 });
  if(!p) return;
  const label = r.name + '  ' + (r.w * r.h).toFixed(1) + '㎡';
  ctx.font = '600 12px ' + FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(70,86,108,0.42)';
  ctx.fillText(label, p.x, p.y);
}

function drawDevice3(dv){
  const top = toScreen3({ x:dv.x, y:1.55, z:dv.y });
  if(!top) return;
  const base = toScreen3({ x:dv.x, y:0.02, z:dv.y });
  if(base){
    ctx.beginPath();
    ctx.moveTo(base.x, base.y);
    ctx.lineTo(top.x, top.y);
    ctx.strokeStyle = 'rgba(78,98,128,0.3)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(base.x, base.y, 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(78,98,128,0.25)';
    ctx.fill();
  }
  const isSel = rt.selection && rt.selection.kind === 'device' && rt.selection.id === dv.id;
  drawDevBadge(ctx, top.x, top.y, dv, isSel ? 15 : 12);
}

function drawSel3(){
  const sel = getSelected();
  if(!sel) return;

  if(rt.selection.kind === 'furniture'){
    const it = sel;
    const hw = it.w / 2 + 0.04, hd = it.d / 2 + 0.04;
    const r = (it.rot || 0) * Math.PI / 180;
    const c = Math.cos(r), s = Math.sin(r);
    const base = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([lx, lz]) => ({
      x: it.x + lx * c - lz * s, y: 0.03, z: it.y + lx * s + lz * c
    }));
    strokePoly3(base, '#2f6feb', 2);
    const h = Math.min(H3[it.type] || 0.8, 1.4);
    const top = toScreen3({ x:it.x, y:h + 0.35, z:it.y });
    if(top){
      ctx.font = '600 11px ' + FONT;
      const tw = ctx.measureText(it.name).width;
      rrPath(ctx, top.x - tw / 2 - 8, top.y - 10, tw + 16, 20, 6);
      ctx.fillStyle = 'rgba(47,111,235,0.92)';
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(it.name, top.x, top.y + 1);
    }
    return;
  }

  if(rt.selection.kind === 'device'){
    const p = toScreen3({ x:sel.x, y:1.55, z:sel.y });
    if(p){
      ctx.beginPath();
      ctx.arc(p.x, p.y, 20, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(47,111,235,0.75)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}

function drawGhost3(){
  if(!rt.pending || !mouseGround) return;
  if(rt.pending.kind === 'furniture'){
    const def = FURN_MAP[rt.pending.type];
    const x = snapV(mouseGround.x), z = snapV(mouseGround.z);
    const hw = def.w / 2, hd = def.d / 2;
    const h = Math.min(H3[rt.pending.type] || 0.8, 2.1);
    const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
    strokePoly3(corners.map(([lx, lz]) => ({ x:x + lx, y:0.03, z:z + lz })), '#2f6feb', 1.8);
    strokePoly3(corners.map(([lx, lz]) => ({ x:x + lx, y:h, z:z + lz })), 'rgba(47,111,235,0.45)', 1.2);
    corners.forEach(([lx, lz]) => {
      const a = projCam({ x:x + lx, y:0.03, z:z + lz });
      const b = projCam({ x:x + lx, y:h, z:z + lz });
      if(a.z < 0.2 || b.z < 0.2) return;
      ctx.beginPath();
      ctx.moveTo(camW / 2 + a.x / a.z * camFocal, camH / 2 - a.y / a.z * camFocal);
      ctx.lineTo(camW / 2 + b.x / b.z * camFocal, camH / 2 - b.y / b.z * camFocal);
      ctx.strokeStyle = 'rgba(47,111,235,0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
    });
  } else if(rt.pending.kind === 'device'){
    const def = DEV_MAP[rt.pending.type];
    const p = toScreen3({ x:snapV(mouseGround.x), y:0.02, z:snapV(mouseGround.z) });
    if(p){
      ctx.beginPath();
      ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
      ctx.strokeStyle = '#2f6feb';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.font = '12px "Segoe UI Emoji",sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(def.icon, p.x, p.y);
    }
  }
}

function draw3D(W, H){
  setupCam3(W, H);

  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#e7eefb');
  g.addColorStop(0.55, '#f2f6fc');
  g.addColorStop(1, '#fbfcfe');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  const b = sceneBounds3();
  drawGroundPlane(b);

  state.rooms.forEach(r => {
    drawQuad3([
      { x:r.x, y:0, z:r.y }, { x:r.x + r.w, y:0, z:r.y },
      { x:r.x + r.w, y:0, z:r.y + r.h }, { x:r.x, y:0, z:r.y + r.h }
    ], r.color);
  });

  state.items.forEach(it => { if(!it.flat) drawShadow3(it); });

  const walls = [];
  state.rooms.forEach(r => addWalls3(walls, r));
  walls.forEach(f => drawFace3(f));

  const objs = state.items.map(it => {
    const faces = buildItemFaces(it);
    const hh = (H3[it.type] || 0.8) / 2;
    const dx = it.x - camEye.x, dy = hh - camEye.y, dz = it.y - camEye.z;
    return { faces, depth: dx * dx + dy * dy + dz * dz };
  });
  objs.sort((a, c) => c.depth - a.depth);
  objs.forEach(o => o.faces.forEach(f => drawFace3(f)));

  state.rooms.forEach(r => drawRoomTag3(r));
  state.devices.forEach(dv => drawDevice3(dv));
  drawSel3();
  drawGhost3();
}

/* ---- 3D 交互 ---- */
function screenBounds3(it){
  const h = H3[it.type] || 0.8;
  const hw = it.w / 2, hd = it.d / 2;
  const r = (it.rot || 0) * Math.PI / 180;
  const c = Math.cos(r), s = Math.sin(r);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, ok = false;
  [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].forEach(([lx, lz]) => {
    [0, h].forEach(ly => {
      const p = toScreen3({ x:it.x + lx * c - lz * s, y:ly, z:it.y + lx * s + lz * c });
      if(!p) return;
      ok = true;
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
    });
  });
  if(!ok) return null;
  const cen = toScreen3({ x:it.x, y:h / 2, z:it.y });
  return { x0, y0, x1, y1, depth: cen ? cen.z : 9999 };
}

function pick3(sx, sy){
  for(let i = state.devices.length - 1; i >= 0; i--){
    const dv = state.devices[i];
    const p = toScreen3({ x:dv.x, y:1.55, z:dv.y });
    if(p && Math.hypot(p.x - sx, p.y - sy) < 17) return { kind:'device', obj: dv };
  }
  let hit = null, minD = Infinity;
  state.items.forEach(it => {
    const b = screenBounds3(it);
    if(!b) return;
    if(sx >= b.x0 - 2 && sx <= b.x1 + 2 && sy >= b.y0 - 2 && sy <= b.y1 + 2){
      if(b.depth < minD){ minD = b.depth; hit = { kind:'furniture', obj: it }; }
    }
  });
  return hit;
}

function on3DDown(e){
  canvas.setPointerCapture(e.pointerId);
  setupCam3(canvas.clientWidth, canvas.clientHeight);
  const sp = getPos(e);

  if(rt.spaceDown || e.button === 1 || e.button === 2){
    drag3 = { mode:'pan', sx:sp.x, sy:sp.y, tx:cam3.tx, tz:cam3.tz };
    return;
  }
  if(rt.pending){
    const g = screenToGround(sp.x, sp.y);
    if(g) rt.placePending({ x:g.x, y:g.z });
    return;
  }
  const hit = pick3(sp.x, sp.y);
  if(hit){
    rt.selection = { kind:hit.kind, id:hit.obj.id };
    const g = screenToGround(sp.x, sp.y);
    if(g) drag3 = { mode:'move', obj:hit.obj, ox:g.x - hit.obj.x, oz:g.z - hit.obj.y };
    rt.refreshRight();
  } else {
    rt.selection = null;
    drag3 = { mode:'orbit', sx:sp.x, sy:sp.y, yaw:cam3.yaw, pitch:cam3.pitch };
    rt.refreshRight();
  }
  rt.render();
}

function on3DMove(e){
  const sp = getPos(e);
  if(!drag3){
    mouseGround = screenToGround(sp.x, sp.y);
    if(rt.pending) rt.render();
    const hit = pick3(sp.x, sp.y);
    canvas.style.cursor = hit ? 'pointer' : 'grab';
    return;
  }
  if(drag3.mode === 'orbit'){
    cam3.yaw = drag3.yaw - (sp.x - drag3.sx) * 0.008;
    cam3.pitch = clamp(drag3.pitch + (sp.y - drag3.sy) * 0.006, 0.16, 1.42);
    rt.render();
    return;
  }
  if(drag3.mode === 'pan'){
    const k = cam3.dist / camFocal;
    const dx = sp.x - drag3.sx, dy = sp.y - drag3.sy;
    cam3.tx = drag3.tx - camR.x * dx * k + camF.x * dy * k;
    cam3.tz = drag3.tz - camR.z * dx * k + camF.z * dy * k;
    rt.render();
    return;
  }
  if(drag3.mode === 'move'){
    const g = screenToGround(sp.x, sp.y);
    if(g){
      drag3.obj.x = snapV(g.x - drag3.ox);
      drag3.obj.y = snapV(g.z - drag3.oz);
    }
    rt.render();
    return;
  }
}

function end3DDrag(){
  if(!drag3) return;
  if(drag3.mode === 'move'){ rt.pushHistory(); rt.saveLocal(); }
  drag3 = null;
  rt.refreshRight();
  rt.render();
}

  function initializeCamera() {
    if(!cam3Init){ fit3(); cam3Init = true; }
  }
  function zoomBy(factor) {
    cam3.dist = clamp(cam3.dist * factor, 3, 90);
  }
  function clearGround() { mouseGround = null; }
  return { draw3D, on3DDown, on3DMove, end3DDrag, fit3, initializeCamera, zoomBy, clearGround };
}
