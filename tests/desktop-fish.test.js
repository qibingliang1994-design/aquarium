import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Euler, IcosahedronGeometry, Line3, Matrix4, Quaternion, Triangle, Vector3 } from 'three';
import { buildSDF } from '../desktop/src/fish/sdf.js';
import { CELL, DISC, createField, disc, nested, prepareSync } from '../desktop/src/fish/field.js';
import { photoShape, poseShape, specShape } from '../desktop/src/fish/body.js';
import { createWorld, heightMap, STRIDE } from '../desktop/src/fish/world.js';
import { createTerrain } from '../desktop/src/terrain.js';
import { groundY } from '../src/scene/ground.js';
import { bedY, rockY, ROCKS, WOOD } from '../desktop/src/layout.js';
import { SPECIES } from '../src/entities/fish/species.js';
import { MODEL_FILES } from '../src/entities/fish/catalog.js';
import { enhancePhotoGeometry } from '../src/fish/fish-parts.js';
import { DEFAULT_BOUNDS, deriveBounds } from '../src/scenes/tank-bounds.js';

/* ---------- 读模型：只取几何，不碰贴图 ---------- */
const TYPES = { 5121:Uint8Array, 5123:Uint16Array, 5125:Uint32Array, 5126:Float32Array }, SIZE = { SCALAR:1, VEC2:2, VEC3:3, VEC4:4 };
function accessor(j, bin, i){ const a = j.accessors[i], v = j.bufferViews[a.bufferView], T = TYPES[a.componentType], n = SIZE[a.type], o = bin.byteOffset+(v.byteOffset ?? 0)+(a.byteOffset ?? 0); return new BufferAttribute(new T(bin.buffer.slice(o, o+a.count*n*T.BYTES_PER_ELEMENT)), n); }
const prim = (j, bin, p) => { const g = new BufferGeometry(); for(const [k,i] of Object.entries(p.attributes)) g.setAttribute({ POSITION:'position', NORMAL:'normal', TEXCOORD_0:'uv' }[k] ?? k.toLowerCase(), accessor(j, bin, i)); g.setIndex(accessor(j, bin, p.indices)); return g; };
function scan(name){
  const d = new URL(`../desktop/public/assets/models/${name}/`, import.meta.url), f = [`${name}_lod.gltf`, `${name}.gltf`].map(x=>new URL(x, d)).find(x=>fs.existsSync(x)); if(!f) return null;
  const j = JSON.parse(fs.readFileSync(f, 'utf8')), bin = fs.readFileSync(new URL(j.buffers[0].uri, d)); return j.meshes.map(m=>prim(j, bin, m.primitives[0]));
}
function fishModel(id){ const b = fs.readFileSync(new URL(`../public/${MODEL_FILES[id]}`, import.meta.url)), l = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20+l).toString()), n = j.nodes.find(x=>x.extras?.swim); return { geometry:prim(j, b.subarray(28+l), j.meshes[n.mesh].primitives[0]), swim:n.extras.swim }; }

/* ---------- 硬景：摆法同 build/hardscape.js ---------- */
const place = (p, e, s) => new Matrix4().compose(new Vector3(...p), new Quaternion().setFromEuler(new Euler(...e,'YXZ')), new Vector3(s,s,s));
const rooted = g => { g.computeBoundingBox(); const b = g.boundingBox; return g.translate(-(b.min.x+b.max.x)/2, -b.min.y, -(b.min.z+b.max.z)/2); };
const limb = src => { const g = src.clone(); g.computeBoundingBox(); const p = g.attributes.position, z0 = g.boundingBox.min.z, L = g.boundingBox.max.z-z0; let x = 0, y = 0, n = 0; for(let i=0;i<p.count;i++) if(p.getZ(i)<z0+L*0.06){ x += p.getX(i); y += p.getY(i); n++; } return g.translate(-x/n, -y/n, -z0); };
const aim = w => new Matrix4().compose(new Vector3(...w.base), new Quaternion().setFromUnitVectors(new Vector3(0,0,1), new Vector3(...w.dir).normalize()).multiply(new Quaternion().setFromAxisAngle(new Vector3(0,0,1), w.roll ?? 0)), new Vector3(w.s,w.s,w.s));
function hardscape(load){
  const memo = new Map(), get = a => { if(!memo.has(a)) memo.set(a, load(a)); return memo.get(a); }; if([...ROCKS, ...WOOD].some(o=>!get(o.a))) return null;
  const rocks = new Map(); for(const r of ROCKS) if(!rocks.has(r.a)) rocks.set(r.a, rooted(get(r.a)[0].clone()));
  return [ ...ROCKS.map(r=>({ geometry:rocks.get(r.a), matrix:place([r.x, rockY(r), r.z], r.rot, r.s) })), ...WOOD.map(w=>w.base ? { geometry:limb(get(w.a)[w.piece ?? 0]), matrix:aim(w) } : { geometry:rooted(get(w.a)[w.piece ?? 0].clone()), matrix:place([w.x, w.y ?? bedY(w.x,w.z)-(w.sink ?? 0), w.z], w.rot ?? [0,0,0], w.s) }) ];
}
/** 合成替身：带凹凸的石头与弯曲细枝，尺寸接近扫描件（资产没下载的机器也能测） */
const lumpy = (g, k) => { const p = g.attributes.position; for(let i=0;i<p.count;i++){ const x = p.getX(i), y = p.getY(i), z = p.getZ(i), s = 1+k*Math.sin(x*5+y*3)*Math.cos(z*4-y*6); p.setXYZ(i, x*s, y*s, z*s); } g.computeVertexNormals(); return g; };
const driftwood = () => { const g = new CylinderGeometry(0.010, 0.036, 0.56, 12, 30), p = g.attributes.position; for(let k=0;k<p.count;k++){ const u = p.getY(k)/0.56; p.setX(k, p.getX(k)+0.05*Math.sin(u*5)); p.setZ(k, p.getZ(k)+0.03*Math.sin(u*7)); } g.rotateZ(-0.95); g.computeVertexNormals(); return g; };   // 整根沉木的替身：米制，斜倚
const fake = a => /^wood_/.test(a) ? [driftwood()] : /branch|root/.test(a) ? Array.from({ length:3 }, (_,i)=>{ const g = new CylinderGeometry(0.018, 0.05, 1.1, 10, 24).rotateX(Math.PI/2), p = g.attributes.position; for(let k=0;k<p.count;k++) p.setX(k, p.getX(k)+0.09*Math.sin(p.getZ(k)*4+i)); g.computeVertexNormals(); return g; }) : [lumpy(new IcosahedronGeometry(/^stone_/.test(a) ? 0.085 : 0.62, 5), 0.16)];

/* ---------- 独立裁判：三角形精确距离（不用被测的距离场） ---------- */
function referee(solids){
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

const kindOf = (id, n) => { const s = SPECIES.find(q=>q.id===id), spec = { ...s, count:n }; if(id==='koi') return { spec, shape:specShape(spec), k:1, swim:{ snout:spec.L/2, length:spec.L, lambda:0.95, freq:1.8, amp:0.5 } }; const m = fishModel(id), { geometry } = enhancePhotoGeometry(m, id); return { spec, shape:photoShape(geometry, m.swim), k:spec.L/m.swim.length, swim:m.swim }; };
const MIXED = { tetra:24, gold:2, cory:5, guppy:6, betta:1, harlequin:12, rummy:10, koi:2, oto:2 }, REEF = { angel:3, clown:4, mandarin:2, ytang:3, btang:3, idol:2, scalare:3, gourami:2, ram:2, ember:20 };
const q = new Quaternion();
/** 跑 n 步，每一帧检查画出来的那个姿态 */
function run(world, n, far, { bounds=DEFAULT_BOUNDS, each=null, env=null }={}){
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
const ZERO = { solid:0, out:0, sand:0 };

describe('桌面端鱼群：距离场', () => {
  it('盒子：内外号与距离正确，尖棱不判反', () => {
    const g = new BoxGeometry(1, 0.6, 0.4), s = buildSDF({ pos:g.attributes.position.array, nor:g.attributes.normal.array, idx:g.index.array, cell:0.05 }); let worst = 0;
    for(let i=0;i<s.d.length;i++){ const p = [i%s.n[0], Math.floor(i/s.n[0])%s.n[1], Math.floor(i/s.n[0]/s.n[1])].map((v,k)=>Math.abs(s.o[k]+v*0.05)-[0.5,0.3,0.2][k]), e = Math.hypot(...p.map(v=>Math.max(v,0)))+Math.min(0, Math.max(...p)); worst = Math.max(worst, Math.abs(e-s.d[i])); }
    expect(worst).toBeLessThan(0.004);
  });
  it('避障球盖住形体，又几乎不外凸（石缝不会被堵）', () => {
    const geometry = fake('stone')[0], matrix = place([0,0.9,0], [0.2,1,0], 0.5), f = createField({ x:2.265, y:1.84, z:0.865 }, ()=>0.1); prepareSync([{ geometry, matrix }]); f.set([{ geometry, matrix }], (x,y,z,r)=>({ c:new Vector3(x,y,z), r }));
    const far = referee([{ geometry, matrix }]), p = new Vector3(), n = new Vector3(), pos = geometry.attributes.position, nor = geometry.attributes.normal;
    expect(f.spheres.length).toBeGreaterThan(5); expect(f.spheres.length).toBeLessThan(200);
    for(let i=0;i<pos.count;i+=37){ p.fromBufferAttribute(pos,i).applyMatrix4(matrix); expect(Math.min(...f.spheres.map(s=>p.distanceTo(s.c)-s.r))).toBeLessThan(0.085); n.fromBufferAttribute(nor,i).transformDirection(matrix); p.addScaledVector(n, 0.05); if(far(p.x,p.y,p.z,0.05)>0.045) expect(Math.min(...f.spheres.map(s=>p.distanceTo(s.c)-s.r))).toBeGreaterThan(0); }
  });
  it('查询只会偏保守：不大于到三角形的真实距离', () => {
    const solids = hardscape(fake); prepareSync(solids); const f = createField({ x:2.265, y:1.84, z:0.865 }, bedY), far = referee(solids); f.set(solids, (x,y,z,r)=>({ c:new Vector3(x,y,z), r })); let n = 0, loose = 0;
    for(let i=0;i<9000;i++){ const x = (i*0.7548777%1*2-1)*2.1, y = 0.3+(i*0.5698403%1)*1.4, z = (i*0.3247179%1*2-1)*0.8, d = f.dist(x,y,z); if(d<0 || d>0.12) continue; const t = far(x,y,z,0.25); expect(d).toBeLessThanOrEqual(t+1e-4); n++; loose += t-d; }
    expect(n).toBeGreaterThan(200); expect(loose/n).toBeLessThan(CELL*1.6);
  });
});

describe('桌面端鱼群：60 秒逐帧零穿模', () => {
  const real = hardscape(scan);
  // 默认每组跑 1200 步、一个种子，不拖慢提交前钩子；FISH_FULL=1 跑规格要求的完整 3600 步与全部种子（交付与复审前必跑）
  const full = process.env.FISH_FULL==='1', STEPS = full ? 3600 : 1200;
  const suite = (name, solids, seeds) => { for(const [label, counts] of [['混养 + 锦鲤', MIXED], ['海水 + 其余淡水', REEF]]) for(const seed of seeds) it(`${name} · ${label} · 种子 ${seed}`, () => {
    const world = createWorld(Object.entries(counts).map(([id,n])=>kindOf(id,n)), { ground:bedY, solids, rngSeed:seed }), r = run(world, STEPS, referee(solids));
    expect(r.bad).toEqual(ZERO); expect(r.leap).toBeLessThan(2); expect(r.turnback).toBeLessThan(60);       // 不瞬移（≤ 2 倍最高速），不来回抖（20 多万鱼帧里的急掉头次数）
  }, 180000); };
  it('负对照：模拟不知道有石头时，裁判必须报穿模', () => { const world = createWorld([kindOf('tetra',12), kindOf('cory',4)], { ground:bedY, rngSeed:3 }); expect(run(world, 900, referee(hardscape(fake))).bad.solid).toBeGreaterThan(50); }, 60000);
  suite('合成硬景', hardscape(fake), [3]);
  if(real) suite('扫描网格', real, full ? [1, 40] : [1]); else it.skip('扫描网格：desktop/public/assets 未下载，先运行 npm run assets', () => {});
});

describe('桌面端鱼群：编辑、洞与缸型', () => {
  const rock = fake('stone')[0], few = () => ['tetra','gold','cory'].map(id=>kindOf(id, 4));
  it('石头压到鱼身上：不瞬移，几秒内自己游出来，之后恢复零穿模；避障球数组原地更新', async () => {
    const a = [{ geometry:rock, matrix:place([-1.2,0.5,0], [0,0,0], 0.5) }], world = createWorld(few(), { ground:bedY, solids:a, rngSeed:5 }), balls = world.obstacles; run(world, 120, null);
    const p = world.schools[1].pos[0], b = [{ geometry:rock, matrix:place([p.x, p.y, p.z], [0,0.5,0], 0.5) }]; expect(await world.rebuild(b)).toBe(true); expect(world.obstacles).toBe(balls); expect(world.schools.some(s=>s.view.ok.includes(0))).toBe(true);
    const out = run(world, 300, null); expect(out.leap).toBeLessThan(2); expect(world.schools.every(s=>!s.view.ok.slice(0,s.spec.count).includes(0))).toBe(true); expect(run(world, 600, referee(b)).bad).toEqual(ZERO);
  }, 60000);
  it('挪石之后床面高度图原地更新：只重算变了的块，结果与整张重采样一致', () => {
    const def = /** @type {any} */ ({ rocks:[{ x:-0.8, z:0.1, r:0.5 },{ x:1.2, z:-0.2, r:0.3 }], bed:{ path:()=>0, height:(x,z)=>0.2+0.05*Math.sin(x*2)-0.06*z } }), t = createTerrain(def), half = { x:2.265, z:0.865 }, f = heightMap(t.bedY, half), old = f(-0.8,0.56); expect(f.refresh()).toBe(0);
    def.rocks[0].x = 0.4; const n = f.refresh(), whole = heightMap(t.bedY, half); expect(n).toBeGreaterThan(0); expect(n).toBeLessThan(91*35*0.75); expect(Math.abs(f(-0.8,0.56)-old)).toBeGreaterThan(0.01);
    let worst = 0; for(let i=0;i<20000;i++){ const x = (i*0.7548777%1*2-1)*half.x, z = (i*0.5698403%1*2-1)*half.z; worst = Math.max(worst, Math.abs(f(x,z)-whole(x,z))); } expect(worst).toBeLessThan(1e-5);
  });
  it('挪石之后鱼按新堆沙走：模拟、碰撞、坡度都换成新床面，不进砂', async () => {
    const def = /** @type {any} */ ({ rocks:[{ x:-1.2, z:0, r:0.9 }], bed:{ mound:1.6, path:()=>0, height:()=>0.2 } }), t = createTerrain(def), world = createWorld([kindOf('cory',8), kindOf('gold',2)], { ground:t.bedY, rngSeed:6 }), P = [1.2,0.74], at = () => [groundY(...P), world.space.ground(...P), world.space.rise(P[0]+0.2,P[1])], a = at();
    def.rocks[0].x = 1.2; expect(Math.abs(t.bedY(...P)-a[0])).toBeGreaterThan(0.02); expect(await world.rebuild([])).toBe(true); const b = at(); expect(b[0]).toBeCloseTo(t.bedY(...P),3); expect(b[1]-b[0]).toBeCloseTo(a[1]-a[0],6); expect(b[2]).not.toBeCloseTo(a[2],2);
    for(let k=0;k<240;k++) world.step(1/60, 20+k/60); let sand = 0; for(let k=0;k<900;k++){ world.step(1/60, 24+k/60); for(const s of world.schools){ const I = s.view.inst, G = s.view.gait; for(let i=0;i<s.spec.count;i++){ const o = i*STRIDE, Q = poseShape(s.view.shape, q.set(I[o+4],I[o+5],I[o+6],I[o+7]), I[o+3], G ? I[o+8] : 0, G ? I[o+9] : 0, G ? I[o+10] : 0); for(let m=0;m<s.view.shape.n;m++) if(I[o+1]+Q[m*4+1]-Q[m*4+3]<t.bedY(I[o]+Q[m*4], I[o+2]+Q[m*4+2])-0.004) sand++; } } }
    expect(sand).toBe(0);
  }, 60000);
  it('礁拱：鱼会从洞里穿过去，不碰拱脚与拱顶', () => {
    const solids = [[-0.42,0.75,0.18,1.1],[0.42,0.75,0.18,1.1],[0,1.28,1.02,0.2]].map(([x,y,w,h])=>({ geometry:new BoxGeometry(w,h,0.3), matrix:new Matrix4().makeTranslation(x,y,0) })), hole = { c:new Vector3(0,0.82,0), n:new Vector3(0,0,1), w:0.66, h:0.72, len:0.15 };
    const world = createWorld([kindOf('gold',4), kindOf('tetra',8)], { ground:bedY, solids, passages:[hole], rngSeed:9 }); let through = 0;
    const r = run(world, 3600, referee(solids), { each:t=>{ for(const s of world.schools) s.sim.thread.forEach(T=>{ if(t%300===0 && !T.mode) T.t = 0; if(T.mode===2) through++; }); } });
    expect(r.bad).toEqual(ZERO); expect(through).toBeGreaterThan(60);
  }, 60000);
  it('受惊、换气、换缸型时同样不越界', () => {
    const big = deriveBounds({ W:9, H:3, D:4, glass:0.05, waterY:2.6 }), kinds = () => ['tetra','betta','oto','scalare'].map(id=>kindOf(id, 2));
    for(const bounds of [DEFAULT_BOUNDS, big]){ const world = createWorld(kinds(), { ground:bedY, solids:hardscape(fake), bounds, rngSeed:2 }), r = run(world, 1500, null, { bounds, env:t=>({ fear:t>300 && t<420 ? 1 : 0 }) }); expect(r.bad).toEqual(ZERO); }
  }, 60000);
  it('小丑鱼守着海葵：平时不离开，海葵挪走就跟过去，仍不穿模', async () => {
    const at = x => [{ geometry:rock, matrix:place([x,0.2,0.1], [0,0,0], 0.5) }], home = x => [{ c:new Vector3(x,0.62,0.1), r:0.3 }], world = createWorld([kindOf('clown',4), kindOf('ytang',2)], { ground:bedY, solids:at(-1.2), hosts:home(-1.2), rngSeed:4 });
    const near = (x, far) => { let n = 0, all = 0; const r = run(world, 1200, far, { each:t=>{ if(t>300) for(const p of world.schools.find(s=>s.spec.id==='clown').pos){ all++; if(Math.hypot(p.x-x, p.y-0.62, p.z-0.1)<0.75) n++; } } }); return { k:n/all, bad:r.bad }; };
    const a = near(-1.2, referee(at(-1.2))); expect(a.k).toBeGreaterThan(0.9); expect(a.bad).toEqual(ZERO);
    await world.rebuild(at(0.9), [], home(0.9)); run(world, 400, null); const b = near(0.9, referee(at(0.9))); expect(b.k).toBeGreaterThan(0.9); expect(b.bad).toEqual(ZERO);
  }, 60000);
  it('小丑鱼钻得进海葵触手、穿不过口盘；别的鱼照整丛绕开', () => {
    const bush = new CylinderGeometry(0.30,0.30,0.36,24,6).translate(0,0.18,0), matrix = place([0,0.6,0], [0,0,0], 1), low = disc(bush), solids = [{ geometry:bush, matrix, den:{ geometry:low } }], top = 0.96, deep = 0.36*(1-DISC);
    const world = createWorld([kindOf('clown',4), kindOf('tetra',8)], { ground:bedY, solids, hosts:[{ c:new Vector3(0,top,0), r:0.3, deep }], rngSeed:4 }), clown = world.schools.find(s=>s.spec.id==='clown'), rest = world.schools.find(s=>s.spec.id!=='clown'); let inside = 0, all = 0, other = 0;
    const r = run(world, 2400, referee(nested(solids)), { each:t=>{ if(t<300) return; const into = p => Math.hypot(p.x,p.z)<0.28 && p.y<top; for(const p of clown.pos){ all++; if(into(p)) inside++; } for(const p of rest.pos) if(into(p)) other++; } });
    expect(inside/all).toBeGreaterThan(0.3); expect(other).toBe(0); expect(r.bad).toEqual(ZERO);
  }, 60000);
  it('上一帧数据就是前一步的当前帧；暂停（dt = 0）时两者相等', () => {
    const world = createWorld(few(), { ground:bedY, rngSeed:3 }); world.step(1/60, 1); const a = world.schools[0].view.inst, cur = a.slice(0,16); world.step(1/60, 1+1/60); expect(Array.from(a.slice(16,32))).toEqual(Array.from(cur)); expect(Math.hypot(a[0]-a[16], a[2]-a[18])).toBeGreaterThan(1e-5);
    world.step(0, 1+1/60); for(let k=0;k<3;k++) expect(a[k]).toBeCloseTo(a[16+k], 5);
  });
});
