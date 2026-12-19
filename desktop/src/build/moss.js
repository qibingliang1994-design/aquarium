/* 附生苔藓：按资产自带的撒布点（凹处、朝上、遮蔽，离线算好）贴在指定木石上，跟着宿主一起移动 */
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { attribute, float, mix, positionGeometry, smoothstep, varying, vec3 } from 'three/tsl';
import { makeRng } from '../../../src/systems/random.js';
import { batch, bins } from '../batch.js';
import { HX, HZ } from '../dims.js';
import { gMaterial, scanned } from '../gbuffer.js';
import { waterline } from './kit.js';

/** 两种撒布点格式统一成 { p, q, s, v }（模型空间，米） */
function pointsOf(A, variants, rng){
  const up = new Vector3(0,1,0), J = A.moss; if(!J) return [];
  if(Array.isArray(J)) return J.flatMap(a=>{                                      // 锚点：每处长一小片，中间大边缘小
    const n = new Vector3(...a.normal).normalize(), t = new Vector3(rng()-0.5, rng()-0.5, rng()-0.5).cross(n).normalize(), b = n.clone().cross(t), out = [];
    for(let i=0;i<9;i++){ const r = i ? 0.006+0.016*Math.sqrt(rng()) : 0, w = rng()*6.2832, p = new Vector3(...a.position).addScaledVector(t, Math.cos(w)*r).addScaledVector(b, Math.sin(w)*r).addScaledVector(n, -r*r*9), q = new Quaternion().setFromUnitVectors(up, n).multiply(new Quaternion().setFromAxisAngle(up, rng()*6.2832)); out.push({ p:p.toArray(), q:q.toArray(), s:a.scale*(0.75-r*14+0.25*rng()), v:Math.floor(rng()*variants) }); }
    return out;
  });
  return J.points;
}
/** 在减面网格上按面积撒点：越朝上越密，倒悬面不长。坐标是归位后的模型空间，不再加 offset。near = 只在这些点附近 reach 米内撒：成片不变，簇可以又小又密 */
function spreadOn(e, n, variants, rng, near=null, reach=0.009){
  const g = (near ? e.hi : e.lo ?? e.hi).geometry, P = g.attributes.position, I = g.index.array, m = e.hi.matrix, a = new Vector3(), b = new Vector3(), d = new Vector3(), w = new Vector3(), up = new Vector3(0,1,0), acc = new Float32Array(I.length/3), k = new Vector3().setFromMatrixScale(m), out = []; let sum = 0;
  const tri = t => { a.fromBufferAttribute(P, I[t*3]); b.fromBufferAttribute(P, I[t*3+1]); d.fromBufferAttribute(P, I[t*3+2]); };
  for(let t=0;t<acc.length;t++){
    tri(t); let here = 1; if(near){ here = 0; for(const p of near){ const r = ((a.x-p[0])**2+(a.y-p[1])**2+(a.z-p[2])**2)/(reach*reach); if(r<4) here = Math.max(here, Math.exp(-r*1.5)); } }
    for(const v of [a,b,d]) v.applyMatrix4(m); w.subVectors(b,a).cross(d.sub(a)); const s = w.length(); sum += s>1e-12 && here>0.02 ? s*here*Math.max(0, w.y/s+(near ? 0.45 : 0.18))**1.3 : 0; acc[t] = sum;
  }
  for(let i=0;i<n;i++){
    const r = rng()*sum; let lo = 0, hi = acc.length-1; while(lo<hi){ const c = (lo+hi)>>1; if(acc[c]<r) lo = c+1; else hi = c; }
    tri(lo); let u = rng(), v = rng(); if(u+v>1){ u = 1-u; v = 1-v; } const N = new Vector3().subVectors(b,a).cross(w.subVectors(d,a)).normalize(), p = a.clone().multiplyScalar(1-u-v).addScaledVector(b,u).addScaledVector(d,v).addScaledVector(N,-0.0012);
    const q = new Quaternion().setFromUnitVectors(up, N.lerp(up, 0.25).normalize()).multiply(new Quaternion().setFromAxisAngle(up, rng()*6.2832)); out.push({ p:p.toArray(), q:q.toArray(), s:(0.55+0.45*rng())*4/Math.cbrt(k.x*k.y*k.z), v:Math.floor(rng()*variants) });
  }
  return out;
}
export function buildMoss(c, hard){
  const { def, lib, rng, add, stats } = c, jobs = []; let total = 0;
  for(const M of def.moss ?? []){
    const T = lib.models[M.a], geos = T.geos, s = scanned(T), seed = varying(attribute('aSeed','vec2')), tip = varying(smoothstep(-0.2, 1, positionGeometry.y.div(0.006)));
    const tint = M.tint ?? [1.0,1.0,1.0], mat = gMaterial({ ...waterline({ albedo:s.albedo.mul(mix(vec3(0.62,0.66,0.60), vec3(1.25,1.22,0.95), tip)).mul(mix(vec3(0.80,0.86,0.90), vec3(1.16,1.10,0.86), seed.x)).mul(vec3(...tint)).clamp(0.02,0.8), rough:float(0.72), sub:float(0.72) }, float(1.08)), alpha:s.alpha, normal:s.normal, ao:s.ao.mul(tip.mul(0.5).add(0.5)), trans:float(0.35) });
    const by = geos.map(()=>/** @type {any[]} */ ([])), kinds = M.kinds ?? geos.map((_,k)=>k);
    for(const id of M.on){
      const e = hard.get(id); if(!e) throw new Error(`苔藓找不到宿主：${id}`);
      const near = M.spread==='near', own = near ? makeRng(def.seed*31+by.flat().length) : rng, pts = M.spread===true ? [] : pointsOf(lib.models[e.def.a], geos.length, own).filter(p=>(p.part ?? 0)===(e.def.piece ?? 0));
      const spots = M.spread ? spreadOn(e, M.n ?? 400, kinds.length, own, near ? pts.map(p=>p.p.map((v,i)=>v+e.offset[i])) : null) : pts.slice(0, M.n ?? 400), off = M.spread ? [0,0,0] : e.offset;
      spots.forEach(p=>by[M.spread ? kinds[p.v%kinds.length] : p.v%geos.length].push({ e, m:new Matrix4().compose(new Vector3(...p.p), new Quaternion(...p.q), new Vector3().setScalar(p.s*(M.s ?? 1))), off }));
    }
    const q = new Matrix4(), T0 = new Matrix4(), at = o=>q.copy(o.e.hi.matrix).multiply(T0.makeTranslation(...o.off)).multiply(o.m);
    for(const o of by.flat()){ o.seed = [rng(),rng()]; [o.x,,o.z] = at(o).elements.slice(12); }                  // 种子先按原序取好，分箱不改长相
    const cut = bins(geos, by, HX, HZ, 8, 2), b = batch(cut.variants, cut.by, mat, { aSeed:{ size:2, of:o=>o.seed } }, at);
    if(b){ total += b.mesh.count; add(b.mesh, null, null, 'moss'); jobs.push(b.place); }
  }
  stats.instances.moss = total;
  return { refresh:()=>jobs.forEach(f=>f()) };
}
