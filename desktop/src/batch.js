/* ================================================================
 * 合批：同材质的多个几何变体拼成一个 InstancedMesh，一次绑定管线与贴图，再按变体分段 drawIndexed
 * WebGPU 没有多段绘制指令，瓶颈在 three 逐物件的 JS 开销（十几微秒一件），分段本身只要一两微秒
 * 一段 = { first, count 索引范围; start, n 实例范围; lod 0 细 / 1 粗 }，按折射像单独剔除
 * ================================================================ */
import { BufferAttribute, BufferGeometry, InstancedBufferAttribute, InstancedMesh } from 'three/webgpu';

const KEEP = ['position','normal','uv','tangent'];
/** @param {import('three').BufferGeometry[]} geos */
export function mergeVariants(geos){
  const names = KEEP.filter(n=>geos.every(g=>g.attributes[n])), nv = geos.reduce((s,g)=>s+g.attributes.position.count,0), ni = geos.reduce((s,g)=>s+g.index.count,0), out = new BufferGeometry(), index = new Uint32Array(ni), parts = [];
  for(const n of names){ const k = geos[0].attributes[n].itemSize, a = new Float32Array(nv*k); let o = 0; for(const g of geos){ const s = g.attributes[n]; for(let i=0;i<s.count;i++) for(let c=0;c<k;c++) a[o++] = s.getComponent(i,c); } out.setAttribute(n, new BufferAttribute(a,k)); }
  let v = 0, i = 0; for(const g of geos){ const s = g.index.array; for(let k=0;k<s.length;k++) index[i+k] = s[k]+v; parts.push({ first:i, count:s.length }); i += s.length; v += g.attributes.position.count; }
  out.setIndex(new BufferAttribute(index,1)); return { geometry:out, parts };
}
/** 铺满整缸的变体按左右、前后分箱，每箱单独剔除：侧面玻璃的折射像只露出一小块，不必把全缸的株都过一遍顶点。箱内保持原序
 * @param {any[]} variants @param {any[][]} lists @param {number} hx 半缸宽 @param {number} hz 半缸深 @param {number} nx @param {number} nz 箱数 */
export function bins(variants, lists, hx, hz, nx, nz){
  const g = [], by = [], at = (v,h,n) => Math.min(n-1, Math.max(0, Math.floor((v/h+1)*0.5*n))); lists.forEach((l,k)=>{ const box = Array.from({ length:nx*nz }, ()=>/** @type {any[]} */ ([])); for(const o of l) box[at(o.z,hz,nz)*nx+at(o.x,hx,nx)].push(o); for(const b of box) if(b.length){ g.push(variants[k]); by.push(b); } });
  return { variants:g, by };
}
/**
 * @param {any[]} variants 每个变体的几何；每件可以是 [细, 粗]，共用同一段实例
 * @param {any[][]} lists 每个变体的实例数据
 * @param {any} material
 * @param {Record<string,{ size:number, of:(o:any)=>ArrayLike<number> }>} attrs 逐实例属性
 * @param {(o:any)=>import('three').Matrix4} matrixOf
 */
export function batch(variants, lists, material, attrs, matrixOf){
  const use = variants.map((g,k)=>({ lods:Array.isArray(g) ? g : [g], l:lists[k] })).filter(u=>u.l.length), all = use.flatMap(u=>u.l); if(!all.length) return null;
  const shapes = [...new Set(use.flatMap(u=>u.lods))], { geometry, parts:ranges } = mergeVariants(shapes), rangeOf = new Map(shapes.map((g,i)=>[g,ranges[i]])), parts = []; let start = 0;          // 分箱后同一个变体会出现多次，几何只存一份
  for(const u of use){ u.lods.forEach((g,lod)=>{ if(!g.boundingSphere) g.computeBoundingSphere(); if(!g.boundingBox) g.computeBoundingBox(); parts.push({ ...rangeOf.get(g), start, n:u.l.length, lod, src:g }); }); start += u.l.length; }
  for(const [name, { size, of }] of Object.entries(attrs)){ const a = new Float32Array(all.length*size); all.forEach((o,i)=>a.set(of(o), i*size)); geometry.setAttribute(name, new InstancedBufferAttribute(a,size)); }
  const mesh = /** @type {any} */ (new InstancedMesh(geometry, material, all.length)); mesh.parts = parts; mesh.drawn = parts.filter(p=>!p.lod);
  const place = () => { all.forEach((o,i)=>mesh.setMatrixAt(i, matrixOf(o))); mesh.instanceMatrix.needsUpdate = true; };
  place(); return { mesh, place };
}
/** 让 WebGPU 后端按 object.drawn 分段绘制，并按所属折射像设裁剪框 @param {any} renderer */
export function installBatch(renderer){
  const B = renderer.backend, draw = B.draw, scissor = new WeakMap();
  B.draw = function(ro, info){
    const { drawn, userData } = ro.object, pass = this.get(ro.context).currentPass, rect = userData.slot?.rect ?? null;
    if((scissor.get(pass) ?? null)!==rect){
      const { width:w, height:h } = ro.context; scissor.set(pass, rect);
      if(rect){ const x = Math.max(0,Math.floor((rect[0]*0.5+0.5)*w)), y = Math.max(0,Math.floor((0.5-rect[3]*0.5)*h)); pass.setScissorRect(x, y, Math.min(w, Math.ceil((rect[2]*0.5+0.5)*w))-x, Math.min(h, Math.ceil((0.5-rect[1]*0.5)*h))-y); } else pass.setScissorRect(0,0,w,h);
    }
    if(!drawn) return draw.call(this, ro, info);
    const raw = pass.drawIndexed; pass.drawIndexed = () => { for(const p of drawn) if(p.n) raw.call(pass, p.count, p.n, p.first, 0, p.start); };
    try { draw.call(this, ro, info); } finally { delete pass.drawIndexed; }
  };
}
