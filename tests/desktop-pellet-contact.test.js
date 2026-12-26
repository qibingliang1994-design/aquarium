import { describe, expect, it } from 'vitest';
import { BufferAttribute, SphereGeometry, Vector3 } from 'three';
import { photoShape } from '../desktop/src/fish/body.js';
import { createFeed } from '../desktop/src/feed.js';
import { fitHull, pelletDepth, pushSchoolPellet, swallowPoint } from '../desktop/src/fish/pellet-contact.js';
import { speciesOf } from '../desktop/src/fish/species.js';
import { createWorld } from '../desktop/src/fish/world.js';

const swim = { snout:0.5, length:1, freq:3.9, lambda:1.04, amp:0.59, env:[0.013,-0.055,0.155] };
/** 体长 1、高 0.36、厚 0.18 的椭球鱼 */
const fish = () => { const g = new SphereGeometry(0.5, 64, 40).scale(1, 0.36, 0.18); g.setAttribute('_fin', new BufferAttribute(new Float32Array(g.attributes.position.count*3), 3)); return g; };
const inst = (over={}) => { const a = new Float32Array(32); a.set([0,1,0,0.2, 0,0,0,1]); for(const [k,v] of Object.entries(over)) a[+k] = v; return a; };
const any = () => true;

describe('饵料与新公子小丑的接触', () => {
  const H = fitHull(fish(), swim);
  it('侧向吸入时从实际接触点连续进入唇缝', () => {
    const mouth = { hull:H, inst:inst(), offset:0 };
    const start = new Vector3(0.103,1.003,0.002), p = start.clone();
    swallowPoint(mouth,0,0.001,p);
    expect(p.distanceTo(start)).toBeLessThan(1e-7);
    for(let i=1;i<=4;i++){
      const prev = p.clone();
      swallowPoint(mouth,i/7.5,0.001,p);
      expect(p.distanceTo(prev)).toBeLessThan(0.002);
    }
    expect(Math.abs(p.z)).toBeLessThan(1e-6);
    expect(p.x).toBeLessThan(0.1);
  });
  it('两尾并排夹住颗粒时能从两者之间让出', () => {
    const a = new Float32Array([...inst({ 2:-0.023 }), ...inst({ 2:0.023 })]);
    const pel = { p:new Vector3(0,1,0), r:0.011 };
    for(const o of [0,32]) expect(pelletDepth(H, a, o, pel)).toBeGreaterThan(0);
    pushSchoolPellet(H, a, 2, 32, pel, any);
    for(const o of [0,32]) expect(pelletDepth(H, a, o, pel)).toBeLessThanOrEqual(0);
  });
  const world = (slice, studio=slice) => { const geometry = fish(), spec = { ...speciesOf('clown'), count:6, slice }; return createWorld([{ spec, meta:{ studio }, geometry, swim, shape:photoShape(geometry, swim), k:spec.L }], { ground:()=>0.2, hosts:[{ c:new Vector3(0,1,0), r:0.15 }], rngSeed:40 }); };
  it('邻鱼尾部贴近小丑头部时，两者按当前姿态分开并同步渲染', () => {
    const geometry = fish(), shape = photoShape(geometry, swim);
    const w = createWorld(['clown','chromis'].map((id,i)=>({
      spec:{ ...speciesOf(id), count:1, slice:i===0 }, meta:{ studio:i===0 }, geometry, swim, shape, k:0.3,
    })), { ground:()=>0.2 });
    for(const [i,s] of w.schools.entries()){
      s.sim.step = () => {};
      s.pos[0].set(i*0.24,1,0);
      s.view.inst.set([i*0.24,1,0,0.3,0,0,0,1]);
    }
    w.step(1/60,1);
    const [a,b] = w.schools;
    // 第 39 批起按胶囊外形求最深交叠，推开方向可以带侧向分量，不再要求沿体轴拉满 0.30
    expect(w.overlap().depth).toBeLessThanOrEqual(0);
    expect(a.pos[0].distanceTo(b.pos[0])).toBeGreaterThan(0.2);
    for(const s of w.schools){
      expect(new Vector3().fromArray(s.view.inst).distanceTo(s.pos[0])).toBeLessThan(1e-6);
      expect(s.view.inst[16]).toBeCloseTo(s===a ? 0 : 0.24);
    }
  });
  it('嘴按画面里的头算：头摆开以后，饵料在游动方向正前方不算到嘴', () => {
    const s = world(true).schools[0], { sim, spec } = s, L = spec.L*sim.growth[0], turn = 0.5;
    const eats = at => {
      let hit = false; sim.pos[0].set(0,1,0); sim.smv[0].set(1,0,0); sim.gulpCool.fill(9); sim.gulpCool[0] = 0; sim.still[0] = 0; sim.vel[0].set(0.1,0,0);
      s.view.inst.set([0,1,0,L, 0,Math.sin(turn/2),0,Math.cos(turn/2), 0,0,0]);
      const pel = { p:new Vector3(...at), r:0.004*L }; s.view.feed(s,{ fear:0, appetite:1, pellets:[pel], feeder:{ consume:()=>{ hit = true; return true; } } },1/60); return hit;
    };
    expect(eats([Math.cos(turn)*L*0.505,1,-Math.sin(turn)*L*0.505])).toBe(true);
    expect(eats([L*0.505,1,0])).toBe(false);
  });
  it('接触后鱼头转向，颗粒随吻端收入口中，不留在原地缩小', () => {
    const s = world(true).schools[0], { sim, spec } = s, L = spec.L*sim.growth[0];
    const feeder = createFeed({ bedY:()=>0.2, studio:true });
    feeder.drop(0,0,{ n:1, seed:3 }); feeder.update(1/60,0);
    const [pel] = feeder.pellets;
    expect(2*pel.r/L).toBeLessThan(0.025);
    sim.pos[0].set(0,1,0); sim.smv[0].set(1,0,0); sim.gulpCool[0] = 0; sim.still[0] = 0; s.view.inst.set([0,1,0,L, 0,0,0,1, 0,0,0]);
    pel.p.set(L*0.5+pel.r,1,0);
    s.view.feed(s,{ fear:0, appetite:1, pellets:[pel], feeder },1/60);
    expect(pel.eaten).toBeTruthy();
    sim.smv[0].set(0,0,1);
    s.view.inst.set([0,1,0,L, 0,-Math.SQRT1_2,0,Math.SQRT1_2, 0,0,0]);
    feeder.update(1/60,1/60); feeder.sync();
    const first = new Vector3().fromArray(feeder.mesh.geometry.getAttribute('aNow').array);
    expect(feeder.mesh.geometry.getAttribute('aNow').array[3]).toBeCloseTo(pel.r,7);
    expect(first.x).toBeCloseTo(0,5);
    expect(first.z/L).toBeGreaterThan(0.5);
    feeder.update(0.1-1/60,0.1); feeder.sync();
    const p = new Vector3().fromArray(feeder.mesh.geometry.getAttribute('aNow').array);
    expect(p.x).toBeCloseTo(0,5);
    expect(p.z/L).toBeGreaterThan(0.43); expect(p.z/L).toBeLessThan(0.5);
  });
  it('整段投喂没有颗粒陷进鱼身，照样吃得到，画面位置与模拟同帧：小浮料', () => {
    const w = world(true), s = w.schools[0], feed = createFeed({ bedY:()=>0.2, studio:true }), now = feed.mesh.geometry.getAttribute('aNow').array; let eat = 0, deep = -Infinity;
    for(let f=0;f<1200;f++){
      const t = f/60; if(f%240===0){ const p = s.pos[(f/240)%6]; feed.drop(p.x, p.z, { n:12, seed:40+f }); }
      feed.update(1/60, t); w.step(1/60, t, { pellets:feed.pellets, feeder:feed, onEat:()=>eat++ }); feed.sync();
      expect(s.view.inst.every(Number.isFinite)).toBe(true);
      for(const p of feed.pellets) for(let i=0;i<6;i++) deep = Math.max(deep, pelletDepth(H, s.view.inst, i*32, p));
    }
    expect(deep).toBeLessThanOrEqual(1e-4); expect(eat).toBeGreaterThan(0);
    const p = feed.pellets[0]; expect(p).toBeTruthy(); let hit = false; for(let i=0;i<now.length;i+=4) hit ||= Math.hypot(now[i]-p.p.x, now[i+1]-p.p.y, now[i+2]-p.p.z)<1e-6; expect(hit).toBe(true);
  });
});

describe('独立样板鱼间硬接触（第 39 批）', () => {
  const swim = { snout:0.5, length:1, freq:3, lambda:1.1, amp:0.45, env:[0.01,-0.05,0.12] };
  /** 高扁菱形：体长 1、高 1.1、厚 0.12，近似神仙鱼连背臀鳍的侧影 */
  const deep = () => { const g = new SphereGeometry(0.5, 64, 40).scale(1, 1.1, 0.12); g.setAttribute('_fin', new BufferAttribute(new Float32Array(g.attributes.position.count*3), 3)); return g; };
  const slim = () => { const g = new SphereGeometry(0.5, 48, 24).scale(1, 0.3, 0.14); g.setAttribute('_fin', new BufferAttribute(new Float32Array(g.attributes.position.count*3), 3)); return g; };
  it('小鱼横穿高身鱼背侧，以及同种 studio 鱼叠成一摞，一步内全部分开', () => {
    const big = deep(), small = slim();
    const w = createWorld([
      { spec:{ ...speciesOf('angelfish'), count:1, slice:true }, meta:{ studio:true }, geometry:big, swim, shape:photoShape(big, swim), k:0.14 },
      { spec:{ ...speciesOf('cardinal'), count:3, slice:true }, meta:{ studio:true }, geometry:small, swim, shape:photoShape(small, swim), k:0.04 },
      { spec:{ ...speciesOf('rummy'), count:1, slice:false }, meta:{}, geometry:small, swim, shape:photoShape(small, swim), k:0.045 },
    ], { ground:()=>0.2 });
    const put = (s,i,x,y,z) => { s.sim.step = () => {}; s.pos[i].set(x,y,z); s.view.inst.set([x,y,z,s.view.k*s.sim.growth[i],0,0,0,1], i*32); };
    const [angel, card, rummy] = w.schools;
    put(angel,0,0,1,0);
    for(let i=0;i<3;i++) put(card,i,0.5,1,0.004*i);                      // 三尾同一位置叠放
    put(rummy,0,0.01,1.05,0.003);                                       // 从神仙鱼背上半身穿过，横向球串只包躯干中段时漏掉
    expect(w.overlap().depth).toBeGreaterThan(0);
    w.step(1/60,1);
    expect(w.overlap().depth).toBeLessThanOrEqual(1e-6);
    expect(w.contact.pairs).toBeGreaterThan(0);
  });
});

describe('孔雀鱼追食的身轴', () => {
  const build = () => { const geometry = fish(), s = createWorld([{ spec:{ ...speciesOf('guppy'), count:2, slice:true }, meta:{ studio:true }, geometry, swim, shape:photoShape(geometry, swim), k:0.3 }], { ground:()=>0.2 }).schools[0]; s.view.studio = true; return s; };
  it('张嘴的位置和画面上压平后的吻端是同一点', () => {
    const { sim, view } = build(), out = new Vector3(); view.pitch[0] = 0.5; sim.pos[0].set(0,1.1,0); sim.smv[0].set(0.8,0.6,0); sim.bank[0] = 0; view.gait.amp[0] = 0;
    view.orient(sim,0,0); view.write(sim,0,1);
    const a = view.inst, drawn = new Vector3(1,0,0).applyQuaternion({ x:a[4], y:a[5], z:a[6], w:a[7] });
    expect(view.facing(sim,0,out).distanceTo(drawn)).toBeLessThan(1e-3); expect(Math.asin(out.y)*180/Math.PI).toBeCloseTo(20.6,0);
  });
});
