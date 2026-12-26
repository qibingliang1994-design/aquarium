import { it, expect } from 'vitest';
import fs from 'node:fs';
import { BufferAttribute, BufferGeometry, CylinderGeometry, Euler, IcosahedronGeometry, Line3, Matrix4, Quaternion, Triangle, Vector3 } from 'three';
import { photoShape, poseShape, specShape } from '../../desktop/src/fish/body.js';
import { createWorld, STRIDE } from '../../desktop/src/fish/world.js';
import { bedY, rockY, ROCKS, WOOD } from '../../desktop/src/layout.js';
import { SPECIES } from '../../src/entities/fish/species.js';
import { MODEL_FILES } from '../../src/entities/fish/catalog.js';
import { enhancePhotoGeometry } from '../../src/fish/fish-parts.js';
import { DEFAULT_BOUNDS } from '../../src/scenes/tank-bounds.js';

/* ---------- 读模型：只取几何，不碰贴图 ---------- */
const TYPES = { 5121:Uint8Array, 5123:Uint16Array, 5125:Uint32Array, 5126:Float32Array }, SIZE = { SCALAR:1, VEC2:2, VEC3:3, VEC4:4 };
function accessor(j, bin, i){ const a = j.accessors[i], v = j.bufferViews[a.bufferView], T = TYPES[a.componentType], n = SIZE[a.type], o = bin.byteOffset+(v.byteOffset ?? 0)+(a.byteOffset ?? 0); return new BufferAttribute(new T(bin.buffer.slice(o, o+a.count*n*T.BYTES_PER_ELEMENT)), n); }
const prim = (j, bin, p) => { const g = new BufferGeometry(); for(const [k,i] of Object.entries(p.attributes)) g.setAttribute({ POSITION:'position', NORMAL:'normal', TEXCOORD_0:'uv' }[k] ?? k.toLowerCase(), accessor(j, bin, i)); g.setIndex(accessor(j, bin, p.indices)); return g; };
export function scan(name){
  const d = new URL(`../../desktop/public/assets/models/${name}/`, import.meta.url), f = [`${name}_lod.gltf`, `${name}.gltf`].map(x=>new URL(x, d)).find(x=>fs.existsSync(x)); if(!f) return null;
  const j = JSON.parse(fs.readFileSync(f, 'utf8')), bin = fs.readFileSync(new URL(j.buffers[0].uri, d)); return j.meshes.map(m=>prim(j, bin, m.primitives[0]));
}
function fishModel(id){ const b = fs.readFileSync(new URL(`../../public/${MODEL_FILES[id]}`, import.meta.url)), l = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20+l).toString()), n = j.nodes.find(x=>x.extras?.swim); return { geometry:prim(j, b.subarray(28+l), j.meshes[n.mesh].primitives[0]), swim:n.extras.swim }; }

/* ---------- 硬景：摆法同 build/hardscape.js ---------- */
export const place = (p, e, s) => new Matrix4().compose(new Vector3(...p), new Quaternion().setFromEuler(new Euler(...e,'YXZ')), new Vector3(s,s,s));
const rooted = g => { g.computeBoundingBox(); const b = g.boundingBox; return g.translate(-(b.min.x+b.max.x)/2, -b.min.y, -(b.min.z+b.max.z)/2); };
const limb = src => { const g = src.clone(); g.computeBoundingBox(); const p = g.attributes.position, z0 = g.boundingBox.min.z, L = g.boundingBox.max.z-z0; let x = 0, y = 0, n = 0; for(let i=0;i<p.count;i++) if(p.getZ(i)<z0+L*0.06){ x += p.getX(i); y += p.getY(i); n++; } return g.translate(-x/n, -y/n, -z0); };
const aim = w => new Matrix4().compose(new Vector3(...w.base), new Quaternion().setFromUnitVectors(new Vector3(0,0,1), new Vector3(...w.dir).normalize()).multiply(new Quaternion().setFromAxisAngle(new Vector3(0,0,1), w.roll ?? 0)), new Vector3(w.s,w.s,w.s));
export function hardscape(load){
  const memo = new Map(), get = a => { if(!memo.has(a)) memo.set(a, load(a)); return memo.get(a); }; if([...ROCKS, ...WOOD].some(o=>!get(o.a))) return null;
  const rocks = new Map(); for(const r of ROCKS) if(!rocks.has(r.a)) rocks.set(r.a, rooted(get(r.a)[0].clone()));
  return [ ...ROCKS.map(r=>({ geometry:rocks.get(r.a), matrix:place([r.x, rockY(r), r.z], r.rot, r.s) })), ...WOOD.map(w=>w.base ? { geometry:limb(get(w.a)[w.piece ?? 0]), matrix:aim(w) } : { geometry:rooted(get(w.a)[w.piece ?? 0].clone()), matrix:place([w.x, w.y ?? bedY(w.x,w.z)-(w.sink ?? 0), w.z], w.rot ?? [0,0,0], w.s) }) ];
}
/** 合成替身：带凹凸的石头与弯曲细枝，尺寸接近扫描件（资产没下载的机器也能测） */
const lumpy = (g, k) => { const p = g.attributes.position; for(let i=0;i<p.count;i++){ const x = p.getX(i), y = p.getY(i), z = p.getZ(i), s = 1+k*Math.sin(x*5+y*3)*Math.cos(z*4-y*6); p.setXYZ(i, x*s, y*s, z*s); } g.computeVertexNormals(); return g; };
const driftwood = () => { const g = new CylinderGeometry(0.010, 0.036, 0.56, 12, 30), p = g.attributes.position; for(let k=0;k<p.count;k++){ const u = p.getY(k)/0.56; p.setX(k, p.getX(k)+0.05*Math.sin(u*5)); p.setZ(k, p.getZ(k)+0.03*Math.sin(u*7)); } g.rotateZ(-0.95); g.computeVertexNormals(); return g; };   // 整根沉木的替身：米制，斜倚
export const fake = a => /^wood_/.test(a) ? [driftwood()] : /branch|root/.test(a) ? Array.from({ length:3 }, (_,i)=>{ const g = new CylinderGeometry(0.018, 0.05, 1.1, 10, 24).rotateX(Math.PI/2), p = g.attributes.position; for(let k=0;k<p.count;k++) p.setX(k, p.getX(k)+0.09*Math.sin(p.getZ(k)*4+i)); g.computeVertexNormals(); return g; }) : [lumpy(new IcosahedronGeometry(/^stone_/.test(a) ? 0.085 : 0.62, 5), 0.16)];

/* ---------- 独立裁判：三角形精确距离（不用被测的距离场） ---------- */
export function referee(solids){
  const H = 0.06, map = new Map(), key = (i,j,k) => (i+200)*160000+(j+200)*400+k+200, tris = [], v = [new Vector3(), new Vector3(), new Vector3()], lo = new Vector3(), hi = new Vector3();
  for(const { geometry:g, matrix } of solids){ const p = g.attributes.position, idx = g.index?.array ?? Array.from({ length:p.count }, (_,i)=>i); for(let t=0;t<idx.length;t+=3){ v.forEach((q,k)=>q.fromBufferAttribute(p, idx[t+k]).applyMatrix4(matrix)); lo.copy(v[0]).min(v[1]).min(v[2]).divideScalar(H).floor(); hi.copy(v[0]).max(v[1]).max(v[2]).divideScalar(H).floor(); if(hi.y*H<0.1 || lo.y*H>1.95) continue; const id = tris.push(...v[0].toArray(), ...v[1].toArray(), ...v[2].toArray())/9-1; for(let i=lo.x;i<=hi.x;i++) for(let j=lo.y;j<=hi.y;j++) for(let k=lo.z;k<=hi.z;k++){ const q = key(i,j,k), l = map.get(q); if(l) l.push(id); else map.set(q, [id]); } } }
  const T = Float64Array.from(tris), tri = new Triangle(), p = new Vector3(), c = new Vector3(), seg = new Line3();
  const d2 = t => {                                           // three 自带的最近点；扫描件里零面积的碎面会算出 NaN，改按三条边算
    const o = t*9; tri.a.fromArray(T,o); tri.b.fromArray(T,o+3); tri.c.fromArray(T,o+6); tri.closestPointToPoint(p, c); let m = c.distanceToSquared(p); if(m>=0) return m;
    m = Infinity; for(const [u,v] of [[tri.a,tri.b],[tri.b,tri.c],[tri.c,tri.a]]){ seg.set(u,v).closestPointToPoint(p, true, c); m = Math.min(m, u.equals(v) ? u.distanceToSquared(p) : c.distanceToSquared(p)); } return m;
  };
  /** 以 (x,y,z) 为心、r 为半径的球里有没有三角形；返回最近距离（没有就是 r） */
  return (x, y, z, r) => { p.set(x,y,z); let m = r*r; const f = v => Math.floor(v/H); for(let i=f(x-r);i<=f(x+r);i++) for(let j=f(y-r);j<=f(y+r);j++) for(let k=f(z-r);k<=f(z+r);k++){ const l = map.get(key(i,j,k)); if(l) for(const t of l) m = Math.min(m, d2(t)); } return Math.sqrt(m); };
}

export const kindOf = (id, n) => { const s = SPECIES.find(q=>q.id===id), spec = { ...s, count:n }; if(id==='koi') return { spec, shape:specShape(spec), k:1, swim:{ snout:spec.L/2, length:spec.L, lambda:0.95, freq:1.8, amp:0.5 } }; const m = fishModel(id), { geometry } = enhancePhotoGeometry(m, id); return { spec, shape:photoShape(geometry, m.swim), k:spec.L/m.swim.length, swim:m.swim }; };
const MIXED = { tetra:24, gold:2, cory:5, guppy:6, betta:1, harlequin:12, rummy:10, koi:2, oto:2 }, REEF = { angel:3, clown:4, mandarin:2, ytang:3, btang:3, idol:2, scalare:3, gourami:2, ram:2, ember:20 };
const q = new Quaternion();
/** 跑 n 步，每一帧检查画出来的那个姿态 */
export function run(world, n, far, { bounds=DEFAULT_BOUNDS, each=null, env=null }={}){
  const bad = { solid:0, out:0, sand:0 }; let leap = 0, turnback = 0; const last = new Map(), g = bounds.glassInner;
  for(let t=0;t<n;t++){
    world.step(1/60, 20+t/60, env?.(t)); each?.(t);
    for(const s of world.schools){ const a = s.view.inst, G = s.view.gait; for(let i=0;i<s.spec.count;i++){
      const o = i*STRIDE, P = poseShape(s.view.shape, q.set(a[o+4],a[o+5],a[o+6],a[o+7]), a[o+3], G ? a[o+8] : 0, G ? a[o+9] : 0, G ? a[o+10] : 0);
      for(let k=0;k<s.view.shape.n;k++){ const x = a[o]+P[k*4], y = a[o+1]+P[k*4+1], z = a[o+2]+P[k*4+2], r = P[k*4+3]; if(Math.abs(x)+r>g.x || Math.abs(z)+r>g.z || (s.view.shape.body[k] && y+r>bounds.waterY)) bad.out++; if(y-r<bedY(x,z)-0.004) bad.sand++; if(far && far(x,y,z,r)<r-1e-4) bad.solid++; }
      const d = [a[o]-a[o+16], a[o+1]-a[o+17], a[o+2]-a[o+18]], l = Math.hypot(...d), id = `${s.spec.id}${i}`, b = last.get(id); leap = Math.max(leap, l*60/s.spec.maxSpeed); if(b && d[0]*b[0]+d[1]*b[1]+d[2]*b[2]<-0.5*l*Math.hypot(...b) && l>2e-4) turnback++; last.set(id, d);
    } }
  }
  return { bad, leap, turnback };
}
export const ZERO = { solid:0, out:0, sand:0 };

// 每个文件只建一份不随鱼群和种子变化的三角形索引。每个用例重新建世界。
export const full = process.env.FISH_FULL==='1';
export function collisionCases(name, solids, seeds){
  let far;
  for(const [label, counts] of [['混养 + 锦鲤', MIXED], ['海水 + 其余淡水', REEF]]) for(const seed of seeds){
    it(`${name} · ${label} · 种子 ${seed}`, () => {
      const world = createWorld(Object.entries(counts).map(([id,n])=>kindOf(id,n)), { ground:bedY, solids, rngSeed:seed });
      const r = run(world, full ? 3600 : 1200, far ??= referee(solids));
      expect(r.bad).toEqual(ZERO);
      expect(r.leap).toBeLessThan(2);
      expect(r.turnback).toBeLessThan(60);
    }, 180000);
  }
}
