import { describe, expect, it } from 'vitest';
import { BoxGeometry, BufferAttribute, Matrix4, SphereGeometry, Vector3 } from 'three';
import { photoShape } from '../desktop/src/fish/body.js';
import { createFeed } from '../desktop/src/feed.js';
import { choose, edible, reachLow } from '../desktop/src/fish/pursuit.js';
import { speciesOf } from '../desktop/src/fish/species.js';
import { createWorld } from '../desktop/src/fish/world.js';

const swim = { snout:0.5, length:1, freq:3.9, lambda:1.04, amp:0.59, env:[0.013,-0.055,0.155] }, BED = 0.2, DT = 1/60;
/** 体长 1 的椭球鱼，只用来跑模拟 */
const fish = () => { const g = new SphereGeometry(0.5, 32, 20).scale(1, 0.3, 0.16); g.setAttribute('_fin', new BufferAttribute(new Float32Array(g.attributes.position.count*3), 3)); return g; };
const kind = (id, count) => { const geometry = fish(), spec = { ...speciesOf(id), count, slice:true }; return { spec, meta:{ studio:true }, geometry, swim, shape:photoShape(geometry, swim), k:spec.L }; };
const tank = (fishes, extra={}) => createWorld(Object.entries(fishes).map(([id,n])=>kind(id,n)), { ground:()=>BED, rngSeed:40, ...extra });
/** 撒一次食跑若干秒，each 每步回调 */
function feedOnce(world, { n=10, wafers=0, sec=20, seed=41, each=(_t)=>{} }){
  const feed = createFeed({ bedY:()=>BED, studio:true }); let t = 0;
  const step = () => { t += DT; feed.update(DT, t); world.step(DT, t, { pellets:feed.pellets, feeder:feed }); feed.sync(); };
  for(let i=0;i<120;i++) step();
  feed.drop(0, 0, { n, wafers, seed }); const all = feed.pellets.slice();
  for(let i=0;i<sec*60;i++){ step(); each(all); }
  return all;
}
const pellet = (x, y=1, z=0, more={}) => ({ p:new Vector3(x,y,z), r:0.004, age:0, eaten:0, ...more });

describe('追食挑目标', () => {
  const spec = { senseR:2, band:[0.5,1.3], L:0.2 }, at = new Vector3(0,1,0), ahead = new Vector3(1,0,0);
  it('近的优先，一样远时先吃正前方的', () => {
    const near = pellet(0.2), far = pellet(0.8), back = pellet(-0.2);
    expect(choose(at, ahead, [far, near], spec, new Map())).toBe(near);
    expect(choose(at, ahead, [back, near], spec, new Map())).toBe(near);
  });
  it('已经有同伴去的往后排，差得太远时仍去近的', () => {
    const a = pellet(0.3), b = pellet(0.36), c = pellet(1.5);
    expect(choose(at, ahead, [a, b], spec, new Map([[a,1]]))).toBe(b);
    expect(choose(at, ahead, [a, c], spec, new Map([[a,1]]))).toBe(a);
  });
  it('吃掉的、看不见的、水层以下的和沉底片都不追', () => {
    const list = [pellet(0.2,1,0,{ eaten:0.01 }), pellet(3), pellet(0.1,reachLow(spec)-0.01), pellet(0.2,1,0,{ bottom:true })];
    expect(choose(at, ahead, list, spec, new Map())).toBeNull();
  });
  it('底栖鱼只认离底近的和搁住的沉底片，青麒麟一概不吃', () => {
    const ground = () => BED, panda = speciesOf('panda'), low = pellet(0,BED+panda.L), mid = pellet(0,1), stuck = pellet(0,0.9,0,{ bottom:true, age:8 }), falling = pellet(0,0.9,0,{ bottom:true, age:1 });
    expect(edible(panda, [low, mid, stuck, falling], ground)).toEqual([low, stuck]);
    expect(edible(speciesOf('mandarin'), [low, stuck], ground)).toEqual([]);
    const free = [mid]; expect(edible(speciesOf('guppy'), free, ground)).toBe(free);
  });
});

describe('一次投喂', () => {
  it('真实份量基本吃完，抢食时不竖起来', () => {
    const w = tank({ tanichthys:16 }), s = w.schools[0], tilt = [];
    const all = feedOnce(w, { each:()=>{ for(let i=0;i<16;i++){ const o = i*32+4, a = s.view.inst; tilt.push(Math.abs(Math.asin(Math.max(-1, Math.min(1, 2*(a[o]*a[o+1]+a[o+2]*a[o+3])))))*180/Math.PI); } } });
    expect(all.filter(p=>p.eaten).length).toBeGreaterThanOrEqual(8);
    tilt.sort((a,b)=>a-b); expect(tilt[Math.floor(tilt.length*0.95)]).toBeLessThan(30);
  });
  it('熊猫鼠守在底下吃到沉底片，不追到半空', () => {
    const w = tank({ panda:6 }), s = w.schools[0]; let top = 0;
    const all = feedOnce(w, { wafers:6, each:()=>{ for(const p of s.pos) top = Math.max(top, p.y); } });
    expect(all.filter(p=>p.bottom && p.eaten).length).toBeGreaterThanOrEqual(5);
    expect(top).toBeLessThan(BED+s.spec.L*4);
  });
  it('青麒麟不受投喂影响', () => {
    const track = n => { const w = tank({ mandarin:2 }), out = []; feedOnce(w, { n, sec:6, each:()=>out.push(...w.schools[0].pos.flatMap(p=>p.toArray())) }); return out; };
    expect(track(10)).toEqual(track(0));
  });
  it('饵料落到石头上顺着滑开，不穿进去', () => {
    const solids = [{ geometry:new BoxGeometry(0.5,0.4,0.4), matrix:new Matrix4().makeRotationZ(0.35).setPosition(0,0.8,0) }], w = tank({ panda:1 }, { solids }); let deep = 0;
    const all = feedOnce(w, { n:16, wafers:6, sec:25, each:list=>{ for(const p of list) if(!p.eaten) deep = Math.min(deep, w.space.field.dist(p.p.x,p.p.y,p.p.z)-p.r); } });
    expect(deep).toBeGreaterThan(-0.02); expect(all.some(p=>p.p.y<0.5)).toBe(true);
  });
});
