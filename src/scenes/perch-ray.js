// @ts-check
import * as THREE from 'three';

/* ================================================================
 * 附着用的向下求交：结果与 Raycaster.intersectObjects 的第一个命中逐位相同，只是少测三角形
 * - 每份几何按局部坐标的 xz 投影分格，射线只测它经过的格子。索引与物件变换无关：移动、旋转、缩放宿主都不用重建
 * - 包围球 / 包围盒的取舍仍由 three 的 Mesh.raycast 做，这里只替换它最后一步"逐个测三角形"
 * - 唯一的例外：三角形正好侧对射线时，three 会因舍入误报一个不在该三角形上的命中；它不在射线经过的格子里就不会报。
 *   真实物件的几何没碰到过（14 种宿主抽查 4.6 万条射线，逐位相同）
 * - 索引随几何 dispose 删除；换了顶点 / 索引属性或 version 变了就重建
 * ================================================================ */

/** @typedef {{ pos:any, pv:number, idx:any, iv:number, from:number, to:number, arr:Float32Array, ia:any,
 *   lo:number[], hi:number[], pad:number, n:number, kx:number, kz:number, start:Uint32Array, tris:Uint32Array }} Grid */
/** @type {WeakMap<THREE.BufferGeometry, Grid>} */ const grids=new WeakMap();
const drop=(/** @type {any} */ e)=>{ grids.delete(e.target); e.target.removeEventListener('dispose', drop); };
const cellOf=(/** @type {number} */ v, /** @type {number} */ lo, /** @type {number} */ k, /** @type {number} */ n)=>Math.min(n-1, Math.max(0, Math.floor((v-lo)*k)));

/** 取几何的网格索引，没有或过期就现建 @param {THREE.BufferGeometry} geo @returns {Grid} */
export function gridOf(geo){
  const pos=/** @type {any} */ (geo.attributes.position), idx=/** @type {any} */ (geo.index);
  const from=Math.max(0, geo.drawRange.start), to=Math.min(idx ? idx.count : pos.count, geo.drawRange.start+geo.drawRange.count);
  const old=grids.get(geo);
  if(old && old.pos===pos && old.pv===pos.version && old.idx===idx && old.iv===(idx?.version ?? 0) && old.from===from && old.to===to) return old;

  const arr=/** @type {Float32Array} */ (pos.array), ia=idx?.array, lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<arr.length;i++){ const a=i%3, v=arr[i]; if(v<lo[a]) lo[a]=v; if(v>hi[a]) hi[a]=v; }
  // 边界外扩一点：求交有舍入误差，压在格线或三角形边上的射线不能漏
  const pad=1e-9+1e-5*Math.max(...lo.map(Math.abs), ...hi.map(Math.abs));
  for(let a=0;a<3;a++){ lo[a]-=pad; hi[a]+=pad; }
  const count=Math.max(0, Math.ceil((to-from)/3)), n=Math.min(96, Math.max(1, Math.round(Math.sqrt(count/8))));
  const kx=n/(hi[0]-lo[0]), kz=n/(hi[2]-lo[2]);
  // 两遍计数排序：先记每个三角形占的格子，再按三角形顺序填表
  const box=new Uint8Array(count*4), start=new Uint32Array(n*n+1);
  for(let t=0;t<count;t++){
    const i=from+t*3, a=(ia ? ia[i] : i)*3, b=(ia ? ia[i+1] : i+1)*3, c=(ia ? ia[i+2] : i+2)*3;
    const ax=arr[a], bx=arr[b], cx=arr[c], az=arr[a+2], bz=arr[b+2], cz=arr[c+2], o=t*4;
    if(!Number.isFinite(ax+bx+cx+az+bz+cz+arr[a+1]+arr[b+1]+arr[c+1])){ box[o]=1; continue; }     // 顶点不是有限数：three 会报出全 NaN 的命中，这里起点大于终点，不入格
    box[o]=cellOf(Math.min(ax,bx,cx)-pad, lo[0], kx, n); box[o+1]=cellOf(Math.max(ax,bx,cx)+pad, lo[0], kx, n);
    box[o+2]=cellOf(Math.min(az,bz,cz)-pad, lo[2], kz, n); box[o+3]=cellOf(Math.max(az,bz,cz)+pad, lo[2], kz, n);
    for(let v=box[o+2];v<=box[o+3];v++) for(let u=box[o];u<=box[o+1];u++) start[v*n+u+1]++;
  }
  for(let i=0;i<n*n;i++) start[i+1]+=start[i];
  const tris=new Uint32Array(start[n*n]), at=start.slice(0, n*n);
  for(let t=0;t<count;t++){
    const o=t*4;
    for(let v=box[o+2];v<=box[o+3];v++) for(let u=box[o];u<=box[o+1];u++) tris[at[v*n+u]++]=from+t*3;
  }
  const grid={ pos, pv:pos.version, idx, iv:idx?.version ?? 0, from, to, arr, ia, lo, hi, pad, n, kx, kz, start, tris };
  geo.addEventListener('dispose', drop);        // 同一监听器重复添加无效果
  grids.set(geo, grid);
  return grid;
}

const A=new THREE.Vector3(), B=new THREE.Vector3(), C=new THREE.Vector3(), P=new THREE.Vector3(), W=new THREE.Vector3(), bestP=new THREE.Vector3();

/** 顶替 Mesh._computeIntersections：只报最近的一个命中，同距离取编号小的三角形（与 three 稳定排序后的第一个一致）
 * @this {any} @param {THREE.Raycaster} rc @param {any[]} out @param {THREE.Ray} ray 局部射线 */
function nearest(rc, out, ray){
  const g=gridOf(this.geometry), { arr, ia, lo, hi, pad, n, kx, kz }=g, side=this.material.side;
  const o=ray.origin.toArray(), d=ray.direction.toArray();
  let t0=0, t1=Infinity;                         // 射线落在包围盒里的一段
  for(let a=0;a<3;a++){
    if(d[a]===0){ if(o[a]<lo[a] || o[a]>hi[a]) return; continue; }
    const p=(lo[a]-o[a])/d[a], q=(hi[a]-o[a])/d[a];
    t0=Math.max(t0, Math.min(p, q)); t1=Math.min(t1, Math.max(p, q));
  }
  if(!(t0<=t1) || t1===Infinity) return;
  let best=Infinity, tri=-1;
  const xa=o[0]+d[0]*t0, xb=o[0]+d[0]*t1, u0=cellOf(Math.min(xa,xb)-pad, lo[0], kx, n), u1=cellOf(Math.max(xa,xb)+pad, lo[0], kx, n);
  for(let u=u0;u<=u1;u++){
    let ta=t0, tb=t1;
    if(Math.abs(xb-xa)>pad){                     // 斜射线：只取它经过这一列的那段；竖直射线整段都在一两列里
      const p=(lo[0]+u/kx-pad-o[0])/d[0], q=(lo[0]+(u+1)/kx+pad-o[0])/d[0];
      ta=Math.max(ta, Math.min(p, q)); tb=Math.min(tb, Math.max(p, q));
      if(ta>tb) continue;
    }
    const za=o[2]+d[2]*ta, zb=o[2]+d[2]*tb, v1=cellOf(Math.max(za,zb)+pad, lo[2], kz, n);
    for(let v=cellOf(Math.min(za,zb)-pad, lo[2], kz, n);v<=v1;v++) for(let k=g.start[v*n+u], e=g.start[v*n+u+1];k<e;k++){
      const i=g.tris[k];
      A.fromArray(arr, (ia ? ia[i] : i)*3); B.fromArray(arr, (ia ? ia[i+1] : i+1)*3); C.fromArray(arr, (ia ? ia[i+2] : i+2)*3);
      const hit=side===THREE.BackSide ? ray.intersectTriangle(C, B, A, true, P) : ray.intersectTriangle(A, B, C, side===THREE.FrontSide, P);
      if(!hit) continue;
      const dist=rc.ray.origin.distanceTo(W.copy(P).applyMatrix4(this.matrixWorld));
      if(dist<rc.near || dist>rc.far || !(dist<best || (dist===best && i<tri))) continue;
      best=dist; tri=i; bestP.copy(W);
    }
  }
  if(tri<0) return;
  A.fromArray(arr, (ia ? ia[tri] : tri)*3); B.fromArray(arr, (ia ? ia[tri+1] : tri+1)*3); C.fromArray(arr, (ia ? ia[tri+2] : tri+2)*3);
  out.push({ distance:best, point:bestP.clone(), object:this.object, face:{ normal:THREE.Triangle.getNormal(A, B, C, new THREE.Vector3()) } });
}

/** 网格索引只认普通网格：单材质、无形变、Float32 三分量顶点；其余交回 three 逐个测 @param {any} o */
function indexable(o){
  const p=o.geometry.attributes.position;
  return o.raycast===THREE.Mesh.prototype.raycast && !Array.isArray(o.material) && !o.geometry.morphAttributes.position
    && p?.array instanceof Float32Array && p.itemSize===3 && !p.isInterleavedBufferAttribute && !p.normalized;
}

/** 射线打到的第一个实心面；苔藓壳和实例化网格（草叶、触手）不算。打不中返回 null
 * @param {THREE.Raycaster} rc @param {THREE.Object3D[]} roots @returns {{ distance:number, point:THREE.Vector3, object:THREE.Object3D, face:{ normal:THREE.Vector3 } }|null} */
export function firstSolidHit(rc, roots){
  /** @type {any} */ let best=null;
  const visit=(/** @type {any} */ o)=>{
    if(o.isMesh && !o.isInstancedMesh && !o.userData.mossShell && o.material && o.layers.test(rc.layers)){
      /** @type {any[]} */ const hits=[];
      if(indexable(o)) THREE.Mesh.prototype.raycast.call(/** @type {any} */ ({ object:o, geometry:o.geometry, material:o.material, matrixWorld:o.matrixWorld, _computeIntersections:nearest }), rc, hits);
      else o.raycast(rc, hits);
      for(const h of hits) if(h.face && (!best || h.distance<best.distance)) best=h;
    }
    for(const c of o.children) visit(c);
  };
  for(const r of roots) visit(r);
  return best;
}
