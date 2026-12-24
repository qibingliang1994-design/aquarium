// 山间溪流：两道急滩夹一汪清潭，有白水，鱼排着队顶流。尺寸在模块载入时按地址定，所以先放好地址再导入
import { describe, expect, it, vi } from 'vitest';
vi.hoisted(()=>vi.stubGlobal('location', { search:'?scene=stream' }));
import { BufferAttribute, SphereGeometry, Vector3 } from 'three';
import { HX, HZ, OPEN, VOLUME, WY } from '../desktop/src/dims.js';
import { sceneAssets } from '../desktop/src/library.js';
import { solveCurrent } from '../desktop/src/nature/current.js';
import { aerate } from '../desktop/src/nature/foam.js';
import { chop, riverWave } from '../desktop/src/nature/riffle.js';
import { photoShape } from '../desktop/src/fish/body.js';
import { rank } from '../desktop/src/fish/tempo.js';
import { createWorld } from '../desktop/src/fish/world.js';
import { sized, speciesOf } from '../desktop/src/fish/species.js';
import { createTerrain } from '../desktop/src/terrain.js';
import { deriveBounds } from '../src/scenes/tank-bounds.js';
import def, { at, half, mid, riffle, thalweg } from '../desktop/src/scenes/stream.js';

const t = createTerrain(def), { edge, flow } = def.land, depth = (/** @type {number} */ x, /** @type {number} */ z) => WY-t.bedY(x,z);
const top = (/** @type {any} */ r) => t.itemY(r)+0.52*r.s[1], dry = def.rocks.filter(r=>top(r)>WY+0.03), sunk = def.rocks.filter(r=>top(r)<=WY+0.03 && top(r)>WY-0.14);
/** 露出水面的和刚没过顶的石头，半径按水线处估一个 */
const stones = dry.map(r=>({ x:r.x, z:r.z, r:r.r*Math.min(1, 0.55+0.6*(top(r)-WY)) })), drowned = sunk.map(r=>({ x:r.x, z:r.z, r:r.r*0.7 }));
const solve = () => solveCurrent({ depth, stones, speed:flow.speed, HX, HZ, cell:0.2 }), still = solve(), current = aerate(solve(), { depth, drowned, HX, HZ, amount:flow.foam }), u = new Vector3();
/** 每一格：位置、流速、白沫 */
const cells = Array.from({ length:current.nx*current.nz }, (_,o)=>({ x:-HX+(o%current.nx+0.5)*HX*2/current.nx, z:-HZ+(Math.floor(o/current.nx)+0.5)*HZ*2/current.nz, u:Math.hypot(current.data[o*4], current.data[o*4+1]), foam:current.data[o*4+3] }));

describe('溪流的地形', () => {
  it('一条水从左到右不断，两头在画面外收口，水体边界整圈在岸上', () => {
    expect(OPEN).toBe(true); expect(HX*2).toBeGreaterThan(25);
    for(let x=-11;x<=11;x+=0.25) expect(Math.max(...[-0.5,-0.25,0,0.25,0.5].map(n=>depth(...at(x,n)))), `${x}`).toBeGreaterThan(0.25);
    for(let a=0;a<1;a+=0.01) for(const [x,z] of [[(a*2-1)*HX,-HZ],[(a*2-1)*HX,HZ],[-HX,(a*2-1)*HZ],[HX,(a*2-1)*HZ]]) expect(edge(x,z)).toBeGreaterThan(0);
  });
  it('急滩又浅又窄，中间的潭有一条深槽', () => {
    const slot = (/** @type {number} */ x) => depth(...at(x, thalweg(x))); for(const x of [-5.1,5.4]){ expect(riffle(x)).toBeGreaterThan(0.95); expect(slot(x)).toBeLessThan(0.5); } for(const x of [-1,0,1,2]) expect(slot(x), `${x}`).toBeGreaterThan(1.0);
    expect(half(0.4)).toBeGreaterThan(half(-5.1)+0.4);
  });
  it('石头落地，资产能归类；鱼群的站点都在深水里，离露出水面的石头够远', () => {
    for(const r of def.rocks){ expect(Math.abs(r.x)).toBeLessThan(HX); expect(t.itemY(r), r.id).toBeLessThan(t.bedY(r.x,r.z)); } expect(new Set(def.rocks.map(r=>r.id)).size).toBe(def.rocks.length); expect(() => sceneAssets(def)).not.toThrow();
    for(const [x,z] of [...def.swim.tour, ...def.swim.shoals.tanichthys.tour]){ expect(depth(x,z), `${x},${z}`).toBeGreaterThan(0.8); for(const s of stones) expect(Math.hypot(s.x-x,s.z-z)).toBeGreaterThan(s.r+0.3); }
    for(const id of Object.keys(def.swim.shoals)) expect(def.fish).toHaveProperty(id);
  });
});

describe('白水', () => {
  it('只在水里，集中在急滩和石头边上，潭中间是清的', () => {
    for(const c of cells){ expect(c.foam).toBeGreaterThanOrEqual(0); expect(c.foam).toBeLessThanOrEqual(1); if(c.u===0) expect(c.foam).toBe(0); }
    const mean = (/** @type {(c:any)=>boolean} */ f) => { const l = cells.filter(c=>c.u>0.05 && f(c)); return l.reduce((s,c)=>s+c.foam,0)/l.length; };
    const rapid = mean(c=>riffle(c.x)>0.7), pool = mean(c=>Math.abs(c.x)<2 && Math.abs(c.z-mid(c.x))<1.8); expect(rapid).toBeGreaterThan(0.08); expect(pool).toBeLessThan(rapid*0.25); expect(Math.max(...cells.map(c=>c.foam))).toBeLessThan(0.66);
  });
  it('只写白沫，不动流速', () => { for(let i=0;i<current.data.length;i+=4){ expect(current.data[i]).toBe(still.data[i]); expect(current.data[i+1]).toBe(still.data[i+1]); } });
  it('平底直水道里一块石头：沫子从两侧翻起，往下游拖，上游没有；慢水不起沫', () => {
    const run = (/** @type {number} */ speed) => { const deep = (/** @type {number} */ x, /** @type {number} */ z) => Math.abs(z)<2 ? 1 : -0.1, c = aerate(solveCurrent({ depth:deep, stones:[{ x:0, z:0, r:0.6 }], speed, HX:6, HZ:3, cell:0.1 }), { depth:deep, drowned:[], HX:6, HZ:3 }); let up = 0, down = 0; for(let o=0;o<c.nx*c.nz;o++){ const x = -6+(o%c.nx+0.5)*12/c.nx; if(x<-0.7) up += c.data[o*4+3]; if(x>0.7) down += c.data[o*4+3]; } return { up, down }; };
    const fast = run(0.8), slow = run(0.1); expect(fast.down).toBeGreaterThan(5); expect(fast.up).toBeLessThan(fast.down*0.05); expect(slow.down).toBeLessThan(fast.down*0.02);
  });
  it('沫子花纹铺满 0..1，左右上下接得上；没有白水的河着色照旧', () => {
    const N = 64, a = chop(N).image.data, h = (/** @type {number} */ v) => { const e = (v>>10)&31, m = v&1023; return e ? 2**(e-15)*(1+m/1024) : 2**-14*(m/1024); }, lace = (/** @type {number} */ x, /** @type {number} */ y) => h(a[(y*N+x)*4+3]); let lo = 9, hi = -9, seam = 0, inner = 0;
    for(let y=0;y<N;y++) for(let x=0;x<N;x++){ const v = lace(x,y); lo = Math.min(lo,v); hi = Math.max(hi,v); } expect(lo).toBeLessThan(0.01); expect(hi).toBeGreaterThan(0.99);
    for(let y=0;y<N;y++){ seam += Math.abs(lace(0,y)-lace(N-1,y)); inner += Math.abs(lace(31,y)-lace(32,y)); } expect(seam).toBeLessThan(inner*2);
    expect(typeof riverWave(true)).toBe('function'); expect(typeof riverWave(false)).toBe('function');
  });
});

describe('排队顶流', () => {
  const R = def.swim.shoals.tanichthys, space = { top:WY-0.004, ground:t.bedY, flow:(/** @type {Vector3} */ p, /** @type {Vector3} */ o) => current.at(p.x, p.z, o) }, spec = sized(speciesOf('tanichthys'), def.size.tanichthys), n = def.fish.tanichthys;
  it('同一群的位子互不重叠，排成顺着水流的长条，整条在水里', () => {
    const l = Array.from({ length:n }, (_,i)=>rank(R, 7, i, 0, n, spec, space, new Vector3())); let near = 9; for(let i=0;i<n;i++){ expect(depth(l[i].x,l[i].z)).toBeGreaterThan(0.4); for(let j=0;j<i;j++) near = Math.min(near, Math.hypot(l[i].x-l[j].x, l[i].z-l[j].z)); } expect(near).toBeGreaterThan(0.1);
    const span = (/** @type {'x'|'z'} */ k) => Math.max(...l.map(p=>p[k]))-Math.min(...l.map(p=>p[k])); expect(span('x')).toBeGreaterThan(R.long*1.5);
  });
  it('一群鱼头朝上游守在队里，不摇头、不打转、不被冲走', () => {
    const swim = { snout:0.5, length:1, freq:3.9, lambda:1.04, amp:0.59, env:[0.013,-0.055,0.155] }, geometry = new SphereGeometry(0.5, 32, 20).scale(1, 0.3, 0.16); geometry.setAttribute('_fin', new BufferAttribute(new Float32Array(geometry.attributes.position.count*3), 3));
    const one = { ...spec, count:16, slice:true, senseR:7 }, w = createWorld([{ spec:one, meta:{ studio:true }, geometry, swim, shape:photoShape(geometry, swim), k:one.L }], { ground:t.bedY, flow:current, bounds:{ ...deriveBounds(VOLUME), swim:def.swim }, rngSeed:40 }), [s] = w.schools; let clock = 0, up = 0, m = 0, turn = 0, off = 0;
    for(let f=0;f<60*40;f++){ w.step(1/60, clock += 1/60); if(f<600 || f%6) continue; for(let i=0;i<16;i++){ const p = s.pos[i], h = s.sim.smv[i]; current.at(p.x, p.z, u); m++; if(h.x*u.x+h.z*u.z<0) up++; turn += Math.abs(s.sim.yawRate[i]); off += Math.hypot(p.x-s.view.dest[i].x, p.z-s.view.dest[i].z); expect(p.y).toBeLessThan(WY); } }
    expect(up/m).toBeGreaterThan(0.95); expect(turn/m).toBeLessThan(0.4); expect(off/m).toBeLessThan(1.6);
  }, 20000);
});
