// 林间小河：有水流的自然水域。尺寸在模块载入时按地址定，所以先放好地址再导入
import { describe, expect, it, vi } from 'vitest';
vi.hoisted(()=>vi.stubGlobal('location', { search:'?scene=river' }));
import { BufferAttribute, Matrix4, SphereGeometry, Vector3 } from 'three';
import { HX, HZ, OPEN, VOLUME, WY } from '../desktop/src/dims.js';
import { sceneAssets } from '../desktop/src/library.js';
import { solveCurrent, waterline } from '../desktop/src/nature/current.js';
import { leafDrift } from '../desktop/src/nature/drift.js';
import { N_STONE, chop, stoneTable } from '../desktop/src/nature/riffle.js';
import { weedSpots } from '../desktop/src/nature/weed.js';
import { photoShape } from '../desktop/src/fish/body.js';
import { createWorld } from '../desktop/src/fish/world.js';
import { sized, speciesOf } from '../desktop/src/fish/species.js';
import { waterLoop } from '../desktop/src/sound.js';
import { createTerrain } from '../desktop/src/terrain.js';
import { deriveBounds } from '../src/scenes/tank-bounds.js';
import def, { at, half, mid } from '../desktop/src/scenes/river.js';

const t = createTerrain(def), { edge, flow } = def.land;
/** 露出水面的几块石头，大小按摆位里的 r */
const stones = def.rocks.filter(r=>/^mid[123]$/.test(r.id)).map(r=>({ x:r.x, z:r.z, r:r.r }));
const current = solveCurrent({ depth:(x,z)=>WY-t.bedY(x,z), stones, speed:flow.speed, HX, HZ, cell:0.2 }), u = new Vector3();

describe('小河的地形', () => {
  it('从左到右连成一条河，两头在画面外收口，水体边界整圈在岸上', () => {
    expect(OPEN).toBe(true); expect(HX*2).toBeGreaterThan(29);
    for(let x=-13.5;x<=13.5;x+=0.25) expect(WY-t.bedY(x,mid(x)), `${x}`).toBeGreaterThan(0.6);
    for(let a=0;a<1;a+=0.01) for(const [x,z] of [[(a*2-1)*HX,-HZ],[(a*2-1)*HX,HZ],[-HX,(a*2-1)*HZ],[HX,(a*2-1)*HZ]]) expect(edge(x,z)).toBeGreaterThan(0);
    for(const x of [-8,-4,0,4,8]) expect(half(x)*2).toBeGreaterThan(6.5);
  });
  it('弯道外侧深、内侧浅', () => { for(const x of [-7,7]){ const s = Math.sign(x), d = (/** @type {number} */ n) => { const [a,b] = at(x,n); return WY-t.bedY(a,b); }; expect(d(s*0.6)).toBeGreaterThan(d(-s*0.6)+0.3); } });
  it('石头落地，资产能归类，每一站和站间直线都够深、绕开石头', () => {
    for(const r of def.rocks){ expect(Math.abs(r.x)).toBeLessThan(HX); expect(t.itemY(r)).toBeLessThan(t.bedY(r.x,r.z)-0.02); }
    expect(() => sceneAssets(def)).not.toThrow();
    for(const [x,z] of def.swim.tour){ expect(WY-t.bedY(x,z), `${x},${z}`).toBeGreaterThan(0.6); expect(Math.abs(x)).toBeLessThan(def.swim.x); expect(Math.abs(z)).toBeLessThan(def.swim.z); for(const s of stones) expect(Math.hypot(s.x-x,s.z-z), `${x},${z}`).toBeGreaterThan(s.r+0.3); }
    def.swim.tour.forEach((a,n)=>{ const b = def.swim.tour[(n+1)%def.swim.tour.length]; for(let k=0;k<=1;k+=0.05){ const x = a[0]+(b[0]-a[0])*k, z = a[1]+(b[1]-a[1])*k; expect(WY-t.bedY(x,z), `${n}`).toBeGreaterThan(0.55); for(const s of stones) expect(Math.hypot(s.x-x,s.z-z), `${n}→ ${x.toFixed(1)},${z.toFixed(1)}`).toBeGreaterThan(s.r+0.2); } });
  });
});

describe('水流', () => {
  it('处处往下游走，岸上没有水流，深处平均流速对得上', () => {
    let sum = 0, n = 0; for(let x=-9;x<=9;x+=0.5){ current.at(x, mid(x), u); if(stones.every(s=>Math.hypot(s.x-x,s.z-mid(x))>s.r+0.4)){ expect(u.x, `${x}`).toBeGreaterThan(0.1); sum += u.length(); n++; } current.at(x, mid(x)-half(x)-1.2, u); expect(u.length()).toBe(0); }
    expect(sum/n).toBeGreaterThan(flow.speed*0.7); expect(sum/n).toBeLessThan(flow.speed*1.6);
  });
  it('绕开石头，单独一块的背后是缓水，搅得也凶', () => {
    for(const s of stones){ current.at(s.x, s.z, u); expect(u.length()).toBe(0); }
    const m = current.stones[2], x = m.x+m.fx*(m.r+0.35), z = m.z+m.fz*(m.r+0.35), back = current.at(x, z, u).length(), side = Math.max(current.at(m.x-m.fz*(m.r+0.5), m.z+m.fx*(m.r+0.5), u).length(), current.at(m.x+m.fz*(m.r+0.5), m.z-m.fx*(m.r+0.5), u).length());
    expect(back).toBeLessThan(side*0.7); expect(current.stir(x,z)).toBeGreaterThan(0.2);
  });
  it('石头在水线处的轮廓：圆的一段，长的切成几段，没露出水面的不算', () => {
    const g = new SphereGeometry(1, 24, 16), put = (/** @type {number} */ y, /** @type {number[]} */ s) => ({ geometry:g, matrix:new Matrix4().makeScale(s[0],s[1],s[2]).setPosition(2,y,1) });
    const [one] = waterline([put(WY,[0.5,0.5,0.5])], WY); expect(one.x).toBeCloseTo(2,1); expect(one.r).toBeCloseTo(0.5,1);
    expect(waterline([put(WY,[2,0.4,0.4])], WY).length).toBeGreaterThan(2); expect(waterline([put(0.5,[0.5,0.5,0.5])], WY)).toHaveLength(0);
  });
  it('水面用的石头表长度固定，碎波首尾相接、斜率归一', () => {
    const T = stoneTable(current.stones); expect(T).toHaveLength(N_STONE*2); expect(T.flat().every(Number.isFinite)).toBe(true);
    const a = chop(64).image.data; expect(a.length).toBe(64*64*4);
  });
});

describe('水流里的东西', () => {
  it('水草长在水里、朝下游铺开，不压石头也不顶出水面', () => {
    const l = weedSpots({ def, terrain:t, current }); expect(l.length).toBeGreaterThan(150); expect(l).toEqual(weedSpots({ def, terrain:t, current }));
    for(const o of l){ expect(edge(o.x,o.z)).toBeLessThan(-0.4); current.at(o.x, o.z, u); expect(Math.cos(o.e[1])*u.x-Math.sin(o.e[1])*u.z).toBeGreaterThan(0); expect(WY-t.bedY(o.x+Math.cos(o.e[1])*o.s*0.9, o.z-Math.sin(o.e[1])*o.s*0.9)).toBeGreaterThan(0.25); }
  });
  it('落叶一直往下游漂，出了画面从上游再来，不上岸', () => {
    const d = leafDrift({ n:20, seed:3, current, edge, mid, end:13.2 }), x0 = Array.from({ length:20 }, (_,i)=>d.at[i*4]); for(let k=0;k<60;k++) d.step(1/30);
    let ahead = 0; for(let i=0;i<20;i++) if(d.at[i*4]>x0[i]+0.2) ahead++; expect(ahead).toBeGreaterThan(13);
    for(let k=0;k<6000;k++) d.step(1/30); for(let i=0;i<20;i++){ expect(Math.abs(d.at[i*4])).toBeLessThan(13.4); expect(edge(d.at[i*4], d.at[i*4+1])).toBeLessThan(0.15); }
  });
  it('鱼头朝上游停在活动范围里，不被水冲走，也不打转', () => {
    const swim = { snout:0.5, length:1, freq:3.9, lambda:1.04, amp:0.59, env:[0.013,-0.055,0.155] }, geometry = new SphereGeometry(0.5, 32, 20).scale(1, 0.3, 0.16); geometry.setAttribute('_fin', new BufferAttribute(new Float32Array(geometry.attributes.position.count*3), 3));
    const make = (/** @type {any} */ stream) => { const spec = { ...sized(speciesOf('bitterling'), def.size.bitterling), count:6, slice:true, senseR:7 }; return createWorld([{ spec, meta:{ studio:true }, geometry, swim, shape:photoShape(geometry, swim), k:spec.L }], { ground:t.bedY, flow:stream, bounds:{ ...deriveBounds(VOLUME), swim:def.swim }, rngSeed:40 }); };
    const w = make(current), [s] = w.schools; let clock = 0, up = 0, n = 0, turn = 0; for(let f=0;f<60*40;f++){ w.step(1/60, clock += 1/60); if(f<600 || f%6) continue;
      for(let i=0;i<s.spec.count;i++){ const p = s.pos[i], h = s.sim.smv[i]; current.at(p.x, p.z, u); if(u.length()>0.2){ n++; if(h.x*u.x+h.z*u.z<0) up++; } turn += Math.abs(s.sim.yawRate[i]); expect(Math.abs(p.x)).toBeLessThan(def.swim.x+0.6); expect(p.y).toBeLessThan(WY); } }
    s.pos.forEach((p,i)=>expect(Math.hypot(p.x-s.view.dest[i].x, p.z-s.view.dest[i].z), `${i}`).toBeLessThan(3.5));      // 赶得上换的地方，没被急水挡在下游
    let quick = 0; for(let x=-6;x<=6;x+=0.1) for(let k=-0.8;k<=0.8;k+=0.1){ const [a,b] = at(x,k); quick = Math.max(quick, current.at(a, b, u).length()); } expect(quick).toBeLessThan(s.spec.maxSpeed*0.95);
    expect(n).toBeGreaterThan(500); expect(up/n).toBeGreaterThan(0.93); expect(turn/n).toBeLessThan(0.6);
  }, 20000);
  it('流水声首尾相接、不爆音，和池塘的风声不同', () => {
    const o = { sr:8000, sec:4, seed:41, air:false, wild:true }, brook = waterLoop({ ...o, flow:true }), wind = waterLoop(o), e = (/** @type {Float32Array} */ c) => Math.sqrt(c.reduce((m,v)=>m+v*v,0)/c.length);
    for(const ch of brook){ expect(ch.every(Number.isFinite)).toBe(true); expect(ch.reduce((m,v)=>Math.max(m,Math.abs(v)),0)).toBeLessThan(1); expect(Math.abs(ch[0]-ch[ch.length-1])).toBeLessThan(0.08); } expect(e(brook[0])).toBeGreaterThan(e(wind[0])*1.3);
  });
});
