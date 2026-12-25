/* ================================================================
 * 硬景：石、沉木、珊瑚、器物、碎石。每件是一个实体 { id, kind, def, meshes, place() }，改 def 再 place() 就是编辑
 * ================================================================ */
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { float, vec3, smoothstep, mix, normalize, positionGeometry, positionWorld, pow, sin, texture, uv, varying } from 'three/tsl';
import { batch } from '../batch.js';
import { HX, HZ } from '../dims.js';
import { gMaterial, scanned } from '../gbuffer.js';
import { SOFT, assetInfo } from '../library.js';
import { F } from '../frame.js';
import { topAt } from './column.js';
import { coarse } from '../nature/coarse.js';
import { aged, compose, noise3, rooted, sunk, waterline, weathered } from './kit.js';

/** 扫描枝件沿 z 轴躺着：把粗端挪到原点、枝梢朝 +z */
function limb(src, flip=false){
  const g = src.clone(); if(flip) g.rotateY(Math.PI); g.computeBoundingBox();
  const p = g.attributes.position, z0 = g.boundingBox.min.z, L = g.boundingBox.max.z-z0; let x = 0, y = 0, n = 0;
  for(let i=0;i<p.count;i++) if(p.getZ(i)<z0+L*0.06){ x += p.getX(i); y += p.getY(i); n++; }
  g.translate(-x/n, -y/n, -z0); return g;
}
/** 压弯根梢：bend 的每一项 [x, y, z, 半径, 位移 dx, dy, dz] 是模型坐标、米，附近的顶点平滑挪过去。扫描件的根是按原来的石头长的，换了石面要这样才贴得住 */
function bent(src, bend){
  const g = src.clone(), p = g.attributes.position;
  for(let i=0;i<p.count;i++){ const X = p.getX(i), Y = p.getY(i), Z = p.getZ(i); let a = X, b = Y, c = Z; for(const [x,y,z,r,dx,dy,dz] of bend){ const k = Math.exp(-((X-x)**2+(Y-y)**2+(Z-z)**2)/(r*r)); a += k*dx; b += k*dy; c += k*dz; } p.setXYZ(i,a,b,c); }
  g.computeBoundingBox(); return g;
}
const SWAY_Z = 0.7;
/** 海葵触手、海扇随流轻摆：根不动，越靠尖端越大；相位随水平位置变，触手不是齐刷刷一起倒 */
function soft(name, A){
  const c = SOFT[name]; if(!c) return null; const g = A.geos[0]; g.computeBoundingBox(); const H = g.boundingBox.max.y-g.boundingBox.min.y;
  const k = pow(positionGeometry.y.div(H).clamp(0,1), float(1.7)).mul(c[0]).mul(F.flow), a = positionGeometry.x.mul(46).add(positionGeometry.z.mul(39));
  return t => { const s = t.mul(c[1]); return vec3( sin(s.add(a)).mul(0.6).add(sin(s.mul(1.73).add(a.mul(0.4))).mul(0.4)), 0, sin(s.mul(0.81).add(a.mul(1.3))).mul(SWAY_Z) ).mul(k); };
}
const aim = ({ base, dir, roll=0, s }) => { const q = new Quaternion().setFromUnitVectors(new Vector3(0,0,1), new Vector3(...dir).normalize()).multiply(new Quaternion().setFromAxisAngle(new Vector3(0,0,1), roll)); return new Matrix4().compose(new Vector3(...base), q, new Vector3(s,s,s)); };

export function buildHardscape(c){
  const { def, terrain, lib, add, rng } = c, mats = new Map(), geos = new Map(), list = /** @type {any[]} */ ([]);
  const memo = (m,k,f) => { if(!m.has(k)) m.set(k,f()); return m.get(k); };
  const material = (name, tint) => memo(mats, `${name}|${tint ?? ''}`, ()=>{
    const i = { ...assetInfo(name), ...def.styles?.[name] }, A = lib.models[name], raw = scanned(A, { k:i.k ?? 1, tint:vec3(...(tint ?? i.tint ?? [1,1,1])) }), s = sunk(i.aoMin ? { ...raw, ao:mix(float(i.aoMin), float(1), raw.ao) } : raw, i.sunk);      // 扫描件贴地的一圈遮蔽烘成了全黑，石脚露在水边时要抬起来
    if(i.role==='coral'){                                                        // 肉质：thickness 通道薄处透光，荧光只由蓝光通道激发（见 passes 的 fluor）
      const tone = i.vivid ? mix(vec3(s.albedo.dot(vec3(0.2126,0.7152,0.0722))), s.albedo, float(i.vivid)) : s.albedo;                       // 活体色素比标本照片纯：绕亮度拉开，明暗不变
      return gMaterial({ albedo:tone.clamp(0.02,0.8), normal:s.normal, rough:s.rough.mul(0.6).add(0.12), ao:s.ao, cavity:s.third, trans:mix(float(0.30), float(0.04), smoothstep(0.1,0.8,s.third)), fluor:A.flu, fluorK:i.glow ?? 1, sway:soft(name, A) });
    }
    const age = { film:i.film, grime:i.grime };
    /** 苔毯盖在风化过的木石上，再一起分干湿：跨出水面的苔也有湿带 */
    const mossy = (alb, r, k) => { const w = weathered(s, age); return waterline({ albedo:mix(w.albedo, alb, k).clamp(0.02,0.8), rough:mix(w.rough, float(r), k), sub:mix(w.sub, float(r), k) }, mix(float(1.28), float(1.08), k)); };
    if(i.moss && lib.mossBase){                                                  // 石头上长开的苔毯：朝上和凹缝先长满，陡面只零星几块；绒簇再从毯子里冒出来
      const m = scanned(lib.mossBase, { uvNode:uv().mul(i.mossUV ?? 11), tint:vec3(...(i.mossTint ?? [0.80,0.92,0.62])) }), n = varying(noise3(positionWorld.mul(3.1)).mul(0.55).add(noise3(positionWorld.mul(11)).mul(0.45)));
      const grow = smoothstep(-0.25, 0.75, s.normal.y).mul(0.75).add(s.third.oneMinus().mul(0.30)).add(n.sub(0.5).mul(0.75)), k = smoothstep(0.42, 0.66, grow.add(m.third.sub(0.5).mul(0.40)).add(i.moss-0.75));
      const deep = mix(vec3(0.62,0.70,0.62), vec3(1.18,1.14,0.86), smoothstep(0.1,0.9,s.normal.y).mul(0.6).add(n.mul(0.4)));
      return gMaterial({ ...mossy(m.albedo.mul(deep), 0.82, k), ao:mix(s.ao, m.ao.mul(s.ao), k), cavity:s.third, normal:normalize(mix(s.normal, m.normal, k.mul(0.75))) });
    }
    if(A.mossMask && lib.mossBase){                                              // 先铺一层贴地苔，再由 moss.js 撒绒簇，簇脚才不露光木头
      const m = scanned(lib.mossBase, { uvNode:uv().mul(16), tint:vec3(0.80,0.88,0.66) }), k = smoothstep(0.30, 0.70, texture(A.mossMask, uv()).r.add(m.third.sub(0.5).mul(0.35)));
      return gMaterial({ ...mossy(m.albedo, 0.75, k), ao:mix(s.ao, m.ao, k), cavity:s.third, normal:normalize(mix(s.normal, m.normal, k)) });
    }
    const a = aged(s, age);
    return gMaterial(A.flu ? { ...a, fluor:A.flu, fluorK:smoothstep(0.50, 0.78, varying(noise3(positionWorld.mul(7)))).mul(0.55) } : a);                         // 活石上的珊瑚藻只在蓝光下零星发光
  });
  const geo = (name, lod, piece, w) => memo(geos, `${name}|${lod}|${piece ?? 0}|${w ? `limb${!!w.flip}` : ''}`, ()=>{ const A = lib.models[name], raw = (lod && A.lods.length ? A.lods : A.geos)[piece ?? 0], most = def.styles?.[name]?.tris, g = most ? coarse(raw, most) : raw; return w ? limb(g, w.flip) : rooted(g); });

  /** 竖直向下落到已摆好的硬景表面（on:true 的物件） */
  const drop = (x, z, me) => { const k = list.indexOf(me); return topAt(list.slice(0, k<0 ? list.length : k).flatMap(e=>e.hi ?? []), x, z, !!me) ?? terrain.bedY(x,z); };
  const item = (kind, o, i) => {
    const A = lib.models[o.a], isLimb = !!o.base, mat = material(o.a, o.tint), lite = !!o.lite && A.lods.length>0, hasLod = A.lods.length>0 && !lite, I = new Matrix4();
    const shape = lod => { const g = geo(o.a,lod,o.piece,isLimb ? o : null); return o.bend ? bent(g, o.bend) : g; };
    const hi = add(shape(lite), mat, I, hasLod ? 'rockHi' : kind==='wood' ? 'wood' : 'rockHi'), lo = hasLod ? add(shape(true), mat, I, 'rockLo') : null;
    if(lo && kind==='rock') hi.fine = lo.fine = hi;                              // 石头远看也能用减面版，两版按同一个包围球二选一（images.js）；珊瑚、摆件减面会丢细枝
    if(!hasLod) hi.name = 'wood';                                                // 没有减面版的，直视与镜像画同一个
    const G = A.geos[o.piece ?? 0]; G.computeBoundingBox(); const bb = G.boundingBox;
    // offset：原始模型坐标 → rooted() 归位后的坐标，苔藓撒布点按原始坐标给
    // 精细碰撞覆盖任意相位的最大位移，缩放由物件矩阵统一处理。
    const sway = SOFT[o.a] ? SOFT[o.a][0]*F.flow.value*Math.hypot(1,SWAY_Z) : 0;
    const e = { sway, id:o.id ?? `${kind}-${i}`, kind, def:o, hi, lo, offset:[-(bb.min.x+bb.max.x)/2, -bb.min.y, -(bb.min.z+bb.max.z)/2], solid:[lo ?? hi], albedo:A.mean.rgb.map((v,k)=>Math.min(0.8, v*((o.tint ?? def.styles?.[o.a]?.tint ?? assetInfo(o.a).tint ?? [1,1,1])[k]))),
      place(){
        const y = o.on ? drop(o.x,o.z,e)-(o.sink ?? 0) : isLimb ? 0 : o.y ?? (kind==='rock' ? terrain.itemY(o) : terrain.bedY(o.x,o.z)-(o.sink ?? 0));
        const m = isLimb ? aim(o) : compose([o.x, y, o.z], o.rot ?? [0,0,0], o.s);
        for(const q of [hi,lo]) if(q){ q.matrix.copy(m); q.matrixWorld.copy(m); }
        return e;
      } };
    e.place(); list.push(e); return e;
  };
  (def.rocks ?? []).forEach((o,i)=>item('rock',o,i)); (def.wood ?? []).forEach((o,i)=>item('wood',o,i)); (def.props ?? []).forEach((o,i)=>item('prop',o,i));
  (def.corals ?? []).forEach((o,i)=>item('coral',o,i));

  // 碎石：沿石脚与砂路边散落；落点避开大石实体，不插进木根
  if(def.pebbles && def.rocks?.length){
    const P = def.pebbles, A = lib.models[P.a], src = (A.lods.length ? A.lods : A.geos).map(rooted), mat = material(P.a, P.tint), lists = src.map(()=>/** @type {any[]} */ ([]));
    for(let i=0;i<P.n;i++){
      const r = def.rocks[Math.floor(rng()*def.rocks.length)], rr = r.r || 0.2, a = rng()*6.2832, d = rr*(1.0+rng()*0.9), x = r.x+Math.cos(a)*d, z = r.z+Math.sin(a)*d, s = P.s[0]+(P.s[1]-P.s[0])*rng()**2.4;
      if(Math.abs(x)>HX-0.06 || Math.abs(z)>HZ-0.05 || drop(x,z)>terrain.bedY(x,z)+0.02) { rng(); rng(); rng(); continue; }
      lists[i%src.length].push({ x, z, s, e:[rng()*0.5-0.25, rng()*6.28, rng()*0.5-0.25] });
    }
    // 坐进底床：先顺坡躺平，再沉到底面七成以上都着地，坡上的石子不会只有一个尖角触地；至多埋掉一半
    const tall = src.map(g=>g.boundingBox.max.y-g.boundingBox.min.y), sole = src.map((g,k)=>{                          // 底面：5×5 格里各取最低的顶点，只留下半身的
      const P = g.attributes.position, b = g.boundingBox, cell = new Map(); for(let i=0;i<P.count;i++){ const c = Math.min(4, Math.floor((P.getX(i)-b.min.x)/(b.max.x-b.min.x)*5))*5+Math.min(4, Math.floor((P.getZ(i)-b.min.z)/(b.max.z-b.min.z)*5)), o = cell.get(c); if(!o || P.getY(i)<o.y) cell.set(c, new Vector3(P.getX(i),P.getY(i),P.getZ(i))); }
      return [...cell.values()].filter(v=>v.y<tall[k]*0.45);
    });
    const tip = new Quaternion(), n = new Vector3(), w = new Vector3(), UP = new Vector3(0,1,0);
    const at = p => {
      const d = Math.max(0.02, tall[p.k]*p.s*0.8), g = (a,b) => terrain.bedY(p.x+a,p.z+b), m = compose([0,0,0], p.e, p.s);
      m.premultiply(new Matrix4().makeRotationFromQuaternion(tip.setFromUnitVectors(UP, n.set(g(-d,0)-g(d,0), 2*d, g(0,-d)-g(0,d)).normalize())));
      const y = sole[p.k].map(v=>{ w.copy(v).applyMatrix4(m); return g(w.x,w.z)-w.y; }).sort((a,b)=>a-b), T = tall[p.k]*p.s;
      return m.setPosition(p.x, Math.max(Math.min(y[Math.floor(y.length*0.25)], g(0,0)-T*0.18), g(0,0)-T*0.5), p.z);
    };
    lists.forEach((l,k)=>l.forEach(p=>{ p.k = k; }));
    const b = batch(src, lists, mat, {}, at);
    if(b){ add(b.mesh, null, null, 'pebble'); list.push({ id:'pebbles', kind:'pebbles', solid:[], place:b.place, spheres:()=>lists.flatMap((l,k)=>l.map(p=>{ if(!src[k].boundingSphere) src[k].computeBoundingSphere(); const q = src[k].boundingSphere, c = q.center.clone().applyMatrix4(at(p)); return [c.x,c.y,c.z,q.radius*p.s*0.72]; })), instances:()=>lists.flatMap((l,k)=>l.map(p=>({ geometry:src[k], matrix:at(p) }))) }); }
  }
  return { list, drop, get:id=>list.find(e=>e.id===id) };
}
