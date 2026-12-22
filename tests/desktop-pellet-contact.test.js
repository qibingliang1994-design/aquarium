import { describe, expect, it } from 'vitest';
import { BufferAttribute, SphereGeometry, Vector3 } from 'three';
import { photoShape } from '../desktop/src/fish/body.js';
import { createFeed } from '../desktop/src/feed.js';
import { fitHull, pelletDepth, pushPellet, pushSchoolPellet, swallowPoint } from '../desktop/src/fish/pellet-contact.js';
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
  it('侧腹里的颗粒从近的一侧让出，弯身摆尾时同样成立', () => {
    for(const a of [inst(), inst({ 8:0.3, 9:1, 10:0.8 }), inst({ 4:0.2, 5:0.5, 6:-0.1, 7:Math.sqrt(0.7), 10:-0.8 })]) for(const z of [0.008,-0.008]){
      const pel = { p:new Vector3(0,0,z).applyQuaternion({ x:a[4], y:a[5], z:a[6], w:a[7] }).add(new Vector3(0,1,0)), r:0.011 }, from = pel.p.clone();
      expect(pelletDepth(H, a, 0, pel)).toBeGreaterThan(0.02);
      expect(pushPellet(H, a, 0, pel, any)).toBe(true);
      expect(pelletDepth(H, a, 0, pel)).toBeLessThanOrEqual(0);
      expect(pel.p.distanceTo(from)).toBeLessThan(0.03);
    }
  });
  it('两尾并排夹住颗粒时能从两者之间让出', () => {
    const a = new Float32Array([...inst({ 2:-0.023 }), ...inst({ 2:0.023 })]);
    const pel = { p:new Vector3(0,1,0), r:0.011 };
    for(const o of [0,32]) expect(pelletDepth(H, a, o, pel)).toBeGreaterThan(0);
    pushSchoolPellet(H, a, 2, 32, pel, any);
    for(const o of [0,32]) expect(pelletDepth(H, a, o, pel)).toBeLessThanOrEqual(0);
  });
  it('没碰到的不动，被玻璃挡住的一侧不去', () => {
    const a = inst(), far = { p:new Vector3(0,1,0.04), r:0.011 }; expect(pushPellet(H, a, 0, far, any)).toBe(false); expect(far.p.z).toBe(0.04);
    const pel = { p:new Vector3(0,1,0.008), r:0.011 }; expect(pushPellet(H, a, 0, pel, p=>p.z<0.015)).toBe(true);
    expect(pel.p.z).toBeLessThan(0.015); expect(pelletDepth(H, a, 0, pel)).toBeLessThanOrEqual(0);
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
  it('吸流在本步到达口沿就吞咽，未到口沿的仍保留', () => {
    for(const gap of [0.04,0.12]){
      const s = world(true).schools[0], { sim, spec } = s, L = spec.L*sim.growth[0];
      sim.pos[0].set(0,1,0); sim.smv[0].set(1,0,0); sim.gulpCool[0] = 0; sim.still[0] = 0; s.view.inst.set([0,1,0,L, 0,0,0,1, 0,0,0]);
      const pel = { p:new Vector3((0.53+gap)*L,1,0), r:0.03*L };
      let eaten = false;
      s.view.feed(s,{ fear:0, appetite:1, pellets:[pel], feeder:{ consume:()=>{ eaten = true; return true; } } },1/60);
      const reached = pel.p.x-L*0.5-pel.r<=0.02*L;
      expect(reached).toBe(gap===0.04); expect(eaten).toBe(reached);
      if(eaten) expect(s.view.jaw[0]).toBe(1);
    }
  });
  it('小浮料在头侧略偏后时绕到吻前吞下，不穿头，够不到的不吸', () => {
    const r = 0.008;                                      // 直径约 0.85 mm
    const bite = (front, side, hull=true) => {
      const s = world(true).schools[0], { sim, spec, view } = s, L = spec.L*sim.growth[0];
      if(!hull) view.hull = null;
      sim.gulpCool.fill(9); sim.gulpCool[0] = 0; sim.still[0] = 0;
      sim.pos[0].set(0,1,0); sim.smv[0].set(1,0,0);
      view.inst.set([0,1,0,L, 0,0,0,1, 0,0,0]);
      const pel = { p:new Vector3((0.5+front)*L,1,side*L), r:r*L }, from = pel.p.clone(); let gap = null, deep = -Infinity;
      const feeder = { consume:p=>{ gap = (p.p.distanceTo(new Vector3(0.5*L,1,0))-p.r)/L; return true; } };
      for(let f=0;f<30 && gap===null;f++){
        view.feed(s,{ fear:0, appetite:1, pellets:[pel], feeder },1/60); if(gap!==null) break;
        pushSchoolPellet(H, view.inst, 1, 32, pel, any); deep = Math.max(deep, pelletDepth(H, view.inst, 0, pel));
      }
      return { gap, deep, moved:pel.p.distanceTo(from)/L };
    };
    for(const front of [-0.03,0]) for(const side of [0.12,-0.12]){
      const b = bite(front,side);
      expect(b.gap, `${front},${side}`).not.toBeNull(); expect(b.gap).toBeLessThanOrEqual(0.02); expect(b.deep).toBeLessThanOrEqual(0);
    }
    expect(bite(-0.08,0.12)).toMatchObject({ gap:null, moved:0 });
    expect(bite(-0.03,0.12,false)).toMatchObject({ gap:null });  // 没有接触外形的鱼沿用原门槛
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
  it.each([['旧浮料',false],['小浮料',true]])('整段投喂没有颗粒陷进鱼身，照样吃得到，画面位置与模拟同帧：%s', (_,studio) => {
    const w = world(true), s = w.schools[0], feed = createFeed({ bedY:()=>0.2, studio }), now = feed.mesh.geometry.getAttribute('aNow').array; let eat = 0, deep = -Infinity;
    for(let f=0;f<1200;f++){
      const t = f/60; if(f%240===0){ const p = s.pos[(f/240)%6]; feed.drop(p.x, p.z, { n:12, seed:40+f }); }
      feed.update(1/60, t); w.step(1/60, t, { pellets:feed.pellets, feeder:feed, onEat:()=>eat++ }); feed.sync();
      expect(s.view.inst.every(Number.isFinite)).toBe(true);
      for(const p of feed.pellets) for(let i=0;i<6;i++) deep = Math.max(deep, pelletDepth(H, s.view.inst, i*32, p));
    }
    expect(deep).toBeLessThanOrEqual(1e-4); expect(eat).toBeGreaterThan(0);
    const p = feed.pellets[0]; expect(p).toBeTruthy(); let hit = false; for(let i=0;i<now.length;i+=4) hit ||= Math.hypot(now[i]-p.p.x, now[i+1]-p.p.y, now[i+2]-p.p.z)<1e-6; expect(hit).toBe(true);
  });
  it('成对小丑只在开餐时错峰，持续投喂不重置等待，也不缩短已有冷却', () => {
    const w = world(true), { gulpCool } = w.schools[0].sim;
    const env = { pellets:[{ p:new Vector3(0,2,0), r:0.001 }] };
    gulpCool.fill(0); gulpCool[3] = 2;
    w.step(1/60,0,env);
    expect(gulpCool[0]).toBe(0);
    expect(gulpCool[1]).toBeGreaterThan(0);
    expect(gulpCool[3]).toBeCloseTo(2-1/60);
    const left = gulpCool[1];
    w.step(1/60,1/60,env);
    expect(gulpCool[1]).toBeCloseTo(left-1/60);
  });
  it('旧小丑不启用', () => { expect(world(false).schools[0].view.hull).toBeNull(); expect(world(true, false).schools[0].view.hull).toBeNull(); });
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
  const food = p => ({ fear:0, appetite:1, excite:1, sleep:0, time:0, pellets:[{ p, r:0.004 }] });
  it('只有离饵料近的抬头，远处的照常平游', () => {
    const { sim, spec, view } = build(); sim.pos[0].set(0,1.1,0); sim.pos[1].set(0.9,1.1,0);
    const ctx = food(new Vector3(0,1.1+spec.L,0));
    expect(view.hunting(sim,0,ctx,0)).toBeGreaterThan(0); expect(view.hunting(sim,0,ctx,0)).toBeLessThan(1);
    expect(view.hunting(sim,1,ctx,0)).toBe(0);
  });
  it('张嘴的位置和画面上压平后的吻端是同一点', () => {
    const { sim, view } = build(), out = new Vector3(); view.pitch[0] = 0.5; sim.pos[0].set(0,1.1,0); sim.smv[0].set(0.8,0.6,0); sim.bank[0] = 0; view.gait.amp[0] = 0;
    view.orient(sim,0,0); view.write(sim,0,1);
    const a = view.inst, drawn = new Vector3(1,0,0).applyQuaternion({ x:a[4], y:a[5], z:a[6], w:a[7] });
    expect(view.facing(sim,0,out).distanceTo(drawn)).toBeLessThan(1e-3); expect(Math.asin(out.y)*180/Math.PI).toBeCloseTo(20.6,0);
  });
});
