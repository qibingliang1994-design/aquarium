/* ================================================================
 * 缸内硬景的距离查询：局部距离场（sdf.js，按几何体缓存）+ 物件矩阵 + 粗网格分桶
 * dist() 返回保守值：插值结果减去 0.87 格（节点到格内任一点的最大距离 × 1-Lipschitz），所以只会偏小、不会漏报
 * ================================================================ */
import { Matrix4, Vector3 } from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { buildSDF, fitSpheres } from './sdf.js';
import { GRID } from '../voxelize.js';
import { HW, HD, cm } from '../dims.js';

export const CELL = 0.015;                                // 场景单位 ≈ 3.9 mm
const TOL = 0.06;                                         // 避障球允许漏盖的深度；steering 的斥力从球面外 0.13 就开始，盖得住
export const REACH = 0.4;                                 // 比这更远一律返回 REACH
const BIN = 0.16;

/** 硬景的仿射逆矩阵。落点和距离场都保留 r180 的余子式运算顺序，避免求逆的末位差经避障逐帧放大。 */
export function inversePlacement(matrix){
  const a = new Vector3().setFromMatrixColumn(matrix, 0), b = new Vector3().setFromMatrixColumn(matrix, 1), c = new Vector3().setFromMatrixColumn(matrix, 2), t = new Vector3().setFromMatrixPosition(matrix);
  const u = new Vector3().crossVectors(b,c), v = new Vector3().crossVectors(c,a), w = new Vector3().crossVectors(a,b), det = a.dot(u);
  if(det===0) return new Matrix4().multiplyScalar(0);
  // 末列的四个余子式按六项展开。最后一项与 det 数学等价，但不能直接把齐次分量写成 1。
  const minor = (p,q,r) => q.x*r.y*p.z-r.x*q.y*p.z+r.x*p.y*q.z-p.x*r.y*q.z-q.x*p.y*r.z+p.x*q.y*r.z;
  return new Matrix4().set(
    u.x,u.y,u.z,-minor(b,c,t), v.x,v.y,v.z,minor(a,c,t), w.x,w.y,w.z,-minor(a,b,t), 0,0,0,minor(a,b,c)
  ).multiplyScalar(1/det);
}

function squaredDistance(d){
  const {x,y,z} = GRID, line = new Float32Array(Math.max(x,y,z));
  // 每轴向左按格号递增、向右递减传播原值 v+h²。已有值不大于它时就停。
  // 已有值的源点在当前源点的前进一侧，越往前越占优。反扫仍从原始行取值。
  const spread = (g,step,count,v) => {
    for(let h=1;h<=count;h++){
      g += step;
      const q = v+h*h;
      if(d[g]<=q) break;
      d[g] = q;
    }
  };
  for(const [n,s] of [[x,1],[y,x],[z,x*y]]){
    for(let base=0;base<d.length;base+=n*s) for(let j=base;j<base+s;j++){
      for(let i=0;i<n;i++){
        const v = line[i] = d[j+i*s];
        if(i && v<line[i-1]) spread(j+i*s,-s,i,v);
      }
      for(let i=n-2;i>=0;i--) if(line[i]<line[i+1]) spread(j+i*s,s,n-1-i,line[i]);
    }
  }
}

/** 复用 GI 采样，合并草叶和硬景之间的窄缝。硬景原有的精细碰撞仍单独保留。 */
export function withClearance(solids, vox){
  const all = clearanceOf(vox); if(!all) return solids;
  const layer = { sdf:all, matrix:new Matrix4() };
  // 只在粗网格里跳过海葵，避免闭运算封住触手间隙。精细碰撞始终保留整株网格。
  if(vox.solid.includes(2)){
    const own = clearanceOf(vox, 2);
    layer.den = own && { sdf:own };
  }
  return [...solids, layer];
}
/** @param {{ N:Float32Array, solid:Uint8Array, sweep:Uint8Array }} vox @param {number} [skip] 不当成障碍的标记（见 voxelize.js 的 nest） */
function clearanceOf({ N, solid, sweep }, skip=-1){
  const { x, y, z, cell } = GRID;
  // 闭运算只比较两个阈值，前两遍的初值截到各自的上界；最后两遍仍算完整距离。
  const r = Math.ceil(cm(7)/cell), shell = Math.ceil((r+0.87)**2), far = (x+y+z)**2;
  const d = new Float32Array(x*y*z).fill(shell);
  let any = false;
  for(let i=0;i<d.length;i++){
    const leaf = N[i*4+3];    // 叶面积占比，发光物的标记大于 2
    const plant = leaf>0 && leaf<=1;
    if(!plant && (!solid[i] || solid[i]===skip)) continue;
    d[i] = 0; any = true;
    const r = plant ? sweep[i] : 0; if(!r) continue;
    const u = i%x, v = Math.floor(i/(x*y));
    for(let k=Math.max(-v,-r);k<=Math.min(z-1-v,r);k++){
      const w = Math.floor(Math.sqrt(r*r-k*k)), j = i+k*x*y;
      d.fill(0, j-Math.min(w,u), j+Math.min(w+1,x-u));
    }
  }
  if(!any) return null;
  // 对障碍物做闭运算。半径按最长 14 cm 的鱼转身取 7 cm。没有球心能进的窄缝会合上，
  // 有余量的洞和草下空间仍开放。仅处理障碍物周围，空的玻璃边不变，虾虎仍能贴壁。
  const water = new Float32Array(d.length);
  squaredDistance(d);
  for(let i=0;i<d.length;i++){
    const u = i%x, v = Math.floor(i/(x*y));
    if(d[i]<r*r || u<r || u>=x-r || v<r || v>=z-r) water[i] = r*r;
  }
  squaredDistance(water);
  // 分别向水中、障碍物内求距离，保留内部的梯度，鱼接近时能提前转弯。
  for(let i=0;i<d.length;i++){
    const occupied = d[i]===0 || (water[i]>=r*r && d[i]<shell);
    d[i] = occupied ? 0 : far;
    water[i] = occupied ? far : 0;
  }
  squaredDistance(d); squaredDistance(water);
  for(let i=0;i<d.length;i++) d[i] = ((d[i] ? Math.sqrt(d[i]) : 1-Math.sqrt(water[i]))-0.87)*cell;
  const sdf = { o:[cell/2-HW,cell/2,cell/2-HD], n:[x,y,z], cell, d };
  sdf.spheres = fitSpheres(sdf,null,null,TOL,water);
  return sdf;
}

/** 海葵口盘的高度占整丛的比例：以下是体柱和触手根，以上全是触手（按模型顶点的高度分布量的） */
export const DISC = 0.40;
const discs = new WeakMap();
/** 用实心占位体模拟海葵时，截取口盘以下的外壳。实景里的独立触手沿用原网格。 @param {any} geometry */
export function disc(geometry){
  if(discs.has(geometry)) return discs.get(geometry);
  geometry.computeBoundingBox(); const p = geometry.attributes.position, b = geometry.boundingBox, top = b.min.y+(b.max.y-b.min.y)*DISC, low = [];
  for(let i=0;i<p.count;i++) if(p.getY(i)<top) low.push(new Vector3().fromBufferAttribute(p,i));
  const step = Math.max(1, Math.floor(low.length/1500)), g = new ConvexGeometry(low.filter((_,i)=>i%step===0)); discs.set(geometry, g); return g;
}
/** 只有海葵的场景扣除粗网格后为空，精细碰撞仍在。 @param {Solid[]} solids @returns {Solid[]} */
export const nested = solids => solids.flatMap(s=>s.den===null ? [] : s.den ? { matrix:s.matrix, ...s.den } : s);

/** den 是小丑鱼用的替身，null 表示略过这一层。 @typedef {{ geometry?:any, matrix:Matrix4, sway?:number, sdf?:ReturnType<typeof buildSDF>, den?:{ geometry?:any, sdf?:any }|null }} Solid */
/** 几何体 → 已算好的场（含当时的格距）。物件放大到格距超过 1.5 倍时重算 @type {WeakMap<any, { sdf:any, cell:number }>} */
const cache = new WeakMap();
const scaleOf = m => m.getMaxScaleOnAxis();
const arr = a => { if(a.isInterleavedBufferAttribute || a.itemSize!==3 || a.normalized){ const o = new Float32Array(a.count*3); for(let i=0;i<a.count;i++){ o[i*3] = a.getX(i); o[i*3+1] = a.getY(i); o[i*3+2] = a.getZ(i); } return o; } return a.array; };

/* 线程池：各几何体互不相干。给主线程和显卡进程留两个核；每次派给手头三角形最少的那个 */
const POOL = Math.min(8, Math.max(1, (globalThis.navigator?.hardwareConcurrency ?? 4)-2)), pool = /** @type {{ w:Worker, load:number }[]} */ ([]), wait = new Map(); let seq = 0;
function release(me){
  if(me.load) return;
  const i = pool.indexOf(me);
  if(i>=0){ pool.splice(i, 1); me.w.terminate(); }
}
function hire(){
  const me = { w:new Worker(new URL('./sdf.worker.js', import.meta.url), { type:'module' }), load:0 }, mine = f => { for(const [id, t] of wait) if(t.me===me) f(id, t); };
  me.w.onmessage = ({ data }) => { const t = wait.get(data.id); if(t){ wait.delete(data.id); me.load -= t.size; t.ok(data.r); release(me); } };
  me.w.onerror = e => { mine((id, t)=>{ wait.delete(id); t.fail(new Error(`距离场线程失败：${e.message}`)); }); me.load = 0; release(me); };
  me.w.onmessageerror = me.w.onerror;
  pool.push(me); return me;
}
/** 有 Worker 就放后台（浏览器），否则同步算（Node 单测） */
function run(mesh){
  if(typeof Worker==='undefined' || typeof window==='undefined') return Promise.resolve(buildSDF(mesh));
  const idle = pool.find(p=>!p.load), me = idle ?? (pool.length<POOL ? hire() : pool.reduce((a,b)=>b.load<a.load ? b : a)), size = (mesh.idx?.length ?? mesh.pos.length/3)+1; me.load += size;
  return new Promise((ok, fail)=>{
    const id = ++seq; wait.set(id, { ok, fail, me, size });
    try{ me.w.postMessage({ id, mesh }); }
    catch(e){ wait.delete(id); me.load -= size; release(me); fail(e); }
  });
}
/** 需要新算的几何体清单：Map(geometry → 局部格距) @param {Solid[]} solids */
export function missing(solids){
  const need = new Map(); for(const { geometry, matrix, sdf } of solids.some(s=>s.den) ? [...solids, ...nested(solids.filter(s=>s.den))] : solids){ if(sdf) continue; const c = CELL/scaleOf(matrix), h = cache.get(geometry); if(h && h.cell<=c*1.5) continue; need.set(geometry, Math.min(c, need.get(geometry) ?? Infinity)); }
  return need;
}
const meshOf = (g, cell) => ({ pos:arr(g.attributes.position), nor:g.attributes.normal ? arr(g.attributes.normal) : null, idx:g.index?.array ?? null, cell, tol:TOL/CELL*cell });
// 同一几何的重叠编辑共用计算；小格距更精细，粗场晚到不能把它替换掉。
const pending = new WeakMap();
/** @param {Solid[]} solids */
export async function prepare(solids){
  const size = g => g.index?.count ?? g.attributes.position.count;
  await Promise.all([...missing(solids)].sort(([a],[b])=>size(b)-size(a)).map(([g, cell])=>{
    const prev = pending.get(g);
    if(prev && prev.cell<=cell) return prev.job;
    const job = run(meshOf(g,cell)).then(sdf=>{
      if((cache.get(g)?.cell ?? Infinity)>cell) cache.set(g, { sdf, cell });
    }).finally(()=>{ if(pending.get(g)?.job===job) pending.delete(g); });
    pending.set(g, { cell, job }); return job;
  }));
}
export function prepareSync(solids){ for(const [g, cell] of missing(solids)) cache.set(g, { sdf:buildSDF(meshOf(g, cell)), cell }); }

/** @param {{ x:number, y:number, z:number }} half 水体半宽与水面高，决定分桶范围 @param {(x:number,z:number)=>number} ground */
export function createField(half, ground){
  const lo = [-half.x-0.1, -0.1, -half.z-0.1], n = [half.x*2+0.2, half.y+0.3, half.z*2+0.2].map(v=>Math.ceil(v/BIN)), bins = Array.from({ length:n[0]*n[1]*n[2] }, ()=>[]);
  /** @type {any[]} */ let items = [];
  /** @type {{ c:import('three').Vector3, r:number }[]} */ const spheres = [];
  const itemDist = (it, x, y, z) => {
    const e = it.inv, { o, n:[nx,ny,nz], cell, d } = it.sdf, h = 1/cell;
    let a = (e[0]*x+e[4]*y+e[8]*z+e[12]-o[0])*h, b = (e[1]*x+e[5]*y+e[9]*z+e[13]-o[1])*h, c = (e[2]*x+e[6]*y+e[10]*z+e[14]-o[2])*h, out = 0;
    if(a<0){ out += a*a; a = 0; } else if(a>nx-1){ out += (a-nx+1)**2; a = nx-1; }
    if(b<0){ out += b*b; b = 0; } else if(b>ny-1){ out += (b-ny+1)**2; b = ny-1; }
    if(c<0){ out += c*c; c = 0; } else if(c>nz-1){ out += (c-nz+1)**2; c = nz-1; }
    const i = Math.min(a|0, nx-2), j = Math.min(b|0, ny-2), k = Math.min(c|0, nz-2), u = a-i, v = b-j, w = c-k, g = i+nx*(j+ny*k), gy = g+nx, gz = g+nx*ny, gw = gz+nx;
    const q = (((d[g]*(1-u)+d[g+1]*u)*(1-v)+(d[gy]*(1-u)+d[gy+1]*u)*v)*(1-w)+((d[gz]*(1-u)+d[gz+1]*u)*(1-v)+(d[gw]*(1-u)+d[gw+1]*u)*v)*w)*h-0.87;
    return (out>0 ? Math.sqrt(out+q*q) : q)*cell*it.s-it.sway;       // 盒外：盒面是凸的，√(出盒距离² + 盒面上的距离²) 是真实距离的下界
  };
  const binAt = (x,y,z) => { const i = Math.floor((x-lo[0])/BIN), j = Math.floor((y-lo[1])/BIN), k = Math.floor((z-lo[2])/BIN); return i<0||j<0||k<0||i>=n[0]||j>=n[1]||k>=n[2] ? items : bins[i+n[0]*(j+n[1]*k)]; };
  const dist = (x, y, z) => { let m = REACH; for(const it of binAt(x,y,z)){ const d = itemDist(it,x,y,z); if(d<m) m = d; } return m; };
  return {
    dist, spheres, get count(){ return items.length; },
    /** 指向外侧的单位梯度，写进 g，返回模长（0 = 没有方向） */
    grad(g, x, y, z, e=0.008){
      g.x = dist(x+e,y,z)-dist(x-e,y,z); g.y = dist(x,y+e,z)-dist(x,y-e,z); g.z = dist(x,y,z+e)-dist(x,y,z-e);
      const l = Math.hypot(g.x,g.y,g.z); if(l>1e-9){ g.x /= l; g.y /= l; g.z /= l; } return l;
    },
    /** 换一批物件（场必须已备好）：重排分桶，原地更新避障球（FishSim 持有这个数组的引用） @param {Solid[]} solids @param {(x:number,y:number,z:number,r:number)=>{c:any,r:number}} mk */
    set(solids, mk){
      items = solids.map(({ geometry, matrix, sway=0, sdf=cache.get(geometry).sdf })=>{
        const inv = inversePlacement(matrix), e = matrix.elements, col = k => Math.hypot(e[k],e[k+1],e[k+2]);
        const c = sdf.o.map((v,k)=>v+(sdf.n[k]-1)*sdf.cell/2), ext = sdf.n.map(v=>(v-1)*sdf.cell/2), box = [0,1,2].map(k=>{ const m = e[k]*c[0]+e[4+k]*c[1]+e[8+k]*c[2]+e[12+k], r = Math.abs(e[k])*ext[0]+Math.abs(e[4+k])*ext[1]+Math.abs(e[8+k])*ext[2]; return [m-r, m+r]; });
        const S = Math.max(col(0),col(4),col(8));
        return { sdf, inv:inv.elements, m:e.slice(), s:Math.min(col(0),col(4),col(8)), S, sway:sway*S, box, size:Math.max(...ext.map(v=>v-3*sdf.cell))*col(0) };
      });
      const hd = BIN*Math.sqrt(3)/2, near = [];
      for(let k=0;k<n[2];k++) for(let j=0;j<n[1];j++) for(let i=0;i<n[0];i++){
        const x = lo[0]+(i+0.5)*BIN, y = lo[1]+(j+0.5)*BIN, z = lo[2]+(k+0.5)*BIN, b = []; near.length = 0; let m = REACH;
        for(const it of items){ const B = it.box, R = REACH+hd+it.sway; if(x<B[0][0]-R||x>B[0][1]+R||y<B[1][0]-R||y>B[1][1]+R||z<B[2][0]-R||z>B[2][1]+R) continue; const d = itemDist(it,x,y,z); near.push(it, d); if(d<m) m = d; }
        for(let q=0;q<near.length;q+=2) if(near[q+1]<=m+2*hd) b.push(near[q]);                     // 桶内任一点的最近物件必在其中
        bins[i+n[0]*(j+n[1]*k)] = b;
      }
      spheres.length = 0;
      for(const it of items){
        if(it.size<0.07) continue;                                                                   // 脚边碎石交给距离场，免得把底栖鱼顶离砂面
        const S = it.sdf.spheres, e = it.m;
        for(let q=0;q<S.length;q+=4){
          const x = e[0]*S[q]+e[4]*S[q+1]+e[8]*S[q+2]+e[12], y = e[1]*S[q]+e[5]*S[q+1]+e[9]*S[q+2]+e[13], z = e[2]*S[q]+e[6]*S[q+1]+e[10]*S[q+2]+e[14], r = S[q+3]*it.S+it.sway;
          if(y+r<ground(x,z)-0.02 || y-r>half.y+0.1 || Math.abs(x)-r>half.x || Math.abs(z)-r>half.z) continue;
          spheres.push(mk(x,y,z,r));
        }
      }
    },
  };
}
