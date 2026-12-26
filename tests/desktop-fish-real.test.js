import { describe, it, expect } from 'vitest';
import { BufferAttribute, BufferGeometry, Quaternion, Vector3 } from 'three';
import { SPECIES as WEB } from '../src/entities/fish/species.js';
import { REAL, SPECIES, fishModels, sizes, speciesOf } from '../desktop/src/fish/species.js';
import { photoShape, specShape, spineAt } from '../desktop/src/fish/body.js';
import { createWorld, FishState } from '../desktop/src/fish/world.js';
import { checkReal } from '../desktop/src/fish/check.js';
import { sceneAssets } from '../desktop/src/library.js';
import { SCENES } from '../desktop/src/scenes/index.js';

const geo = (names = ['position','normal','uv','_fin','_piv','_detail','_eye']) => { const g = new BufferGeometry(); for(const n of names) g.setAttribute(n, new BufferAttribute(new Float32Array(12), 3)); return g; };
const good = () => ({ alb:{}, nor:{}, orm:{}, geometry:geo(), meta:{ swim:{ snout:0.5, length:1 } } });

describe('桌面版鱼种表', () => {
  it('开阔缸内六尾琉金起游时正面留有间距，游向和初速一致', ()=>{
    const spec = { ...speciesOf('gold'), slice:true };
    const { sim } = createWorld([{ spec, shape:specShape(spec), k:1, meta:{studio:true}, swim:{ length:1, freq:2.12 } }], { ground:()=>0.2, rngSeed:42 }).schools[0];
    for(const [i,p] of sim.pos.entries()){
      expect(sim.vel[i].dot(sim.smv[i])).toBeCloseTo(sim.vel[i].length(),6);
      for(const q of sim.pos.slice(0,i)) expect(Math.hypot(p.x-q.x,p.y-q.y)).toBeGreaterThan(spec.L);
    }
  });
  it.each([['gold',2.12],['ranchu',1.85]])('%s 发力时头和背随半拍换侧，滑行收稳，不改变导航朝向', (id,freq)=>{
    const spec = { ...speciesOf(id), count:1, slice:true };
    const { sim, view } = createWorld([{ spec, shape:specShape(spec), k:1, meta:{ studio:true }, swim:{ length:1, freq } }], { ground:()=>0.2 }).schools[0];
    sim.smv[0].set(0,0,1);
    const sway = (phase,amp)=>{
      view.gait.tail[0] = phase; view.gait.amp[0] = amp;
      view.orient(sim,0,0); view.write(sim,0,1);
      const q = new Quaternion().fromArray(view.inst,4);
      return [new Vector3(1,0,0),new Vector3(0,1,0)].map(v=>v.applyQuaternion(q).x);
    };
    const left = sway(0.35,0.8), right = sway(0.85,0.8), glide = sway(0.35,0.1);
    for(let i=0;i<2;i++){
      expect(left[i]*right[i]).toBeLessThan(0);
      expect(Math.abs(glide[i])).toBeLessThan(Math.abs(left[i])/4);
    }
    expect(sim.smv[0].toArray()).toEqual([0,0,1]);
  });
  it('琉金转弯时横漂受阻，保持前进速度，追食时让出控制', ()=>{
    const spec = speciesOf('gold'), dt = 1/60;
    const view = new FishState(spec, specShape(spec), { k:1, swim:{ length:1, freq:2.12 } });
    const v = new Vector3(0.12,0,0.08), sim = { vel:[v], smv:[new Vector3(1,0,0)], thread:[], yawRate:[1.5] };
    view.goldfish(sim,0,dt,{ pellets:[] },false);
    expect(v.x).toBe(0.12);
    expect(v.z).toBeLessThan(0.08);
    const before = v.clone();
    sim.yawRate[0] = 0;
    view.gait.next[0] = -0.3;
    view.goldfish(sim,0,dt,{ pellets:[{}] },false);
    expect(v).toEqual(before);
    expect(view.gait.thrust[0]).toBe(0);
  });
  it.each(['gold','ranchu'])('%s 实拍只在开阔巡游时混入，保留历史帧，近壁和追食时让回原姿态', id=>{
    const spec = { ...speciesOf(id), slice:true, count:1 };
    const { sim, view } = createWorld([{ spec, shape:specShape(spec), k:spec.L, meta:{ studio:true }, swim:{ length:1, freq:2.12 }, motion:true }], { ground:()=>0.2 }).schools[0];
    sim.pos[0].set(0,1,0);
    sim.smv[0].set(1,0,0);
    sim.vel[0].set(0.4*spec.L,0,0);
    const step = (pellets=[])=>view.goldfish(sim,0,1/60,{ pellets },false);
    for(let j=0;j<60;j++) step();
    const cruise = view.jaw[2];
    expect(cruise).toBeGreaterThan(0.95);
    step([{}]);
    expect(view.jaw[3]).toBe(cruise);
    expect(view.jaw[2]).toBeLessThan(cruise);
    sim.pos[0].x = view.space.half.x-0.1*spec.L;
    step();
    expect(view.jaw[2]).toBe(0);
  });
  it('兰寿启用实拍后自主路线与原步态一致，受惊时淡出实拍', ()=>{
    const spec = { ...speciesOf('ranchu'), slice:true, count:1 };
    // 仿真共用随机源。每次从同一随机种子跑完一整段再比轨迹。
    const run = motion=>{
      const world = createWorld([{ spec:{ ...spec }, shape:specShape(spec), k:spec.L, meta:{ studio:true }, swim:{ length:1, freq:1.85 }, motion }], { ground:()=>0.2, rngSeed:42 });
      const { sim, view } = world.schools[0], path = [], weights = [];
      for(let i=0;i<330;i++){
        world.step(1/60,i/60,{ fear:i>=300 ? 1 : 0 });
        path.push(sim.pos[0].toArray());
        weights.push(view.jaw[2]);
      }
      return { path, weights };
    };
    const live = run(true);
    expect(live.path).toEqual(run(false).path);
    expect(Math.max(...live.weights)).toBeGreaterThan(0.5);
    expect(live.weights.at(-1)).toBeLessThan(0.001);
  });
  it.each([30,60])('琉金慢游时先摆尾再提速，收尾后仍能滑行（%i Hz）', hz=>{
    const spec = { ...speciesOf('gold'), slice:true, count:1, wander:0 };
    const world = createWorld([{ spec, shape:specShape(spec), k:1, meta:{ studio:true }, swim:{ length:1, freq:2.12 } }], { ground:()=>0.2 });
    const { sim, view } = world.schools[0], g = view.gait;
    sim.pos[0].set(0,1,0); sim.smv[0].set(1,0,0); sim.yaw[0] = Math.PI/2;
    sim.vel[0].set(spec.L*0.28,0,0);
    view.orient(sim,0,0); view.write(sim,0,1);
    g.next[0] = 0.5;
    const samples = [];
    for(let j=0;j<hz*2;j++){
      world.step(1/hz,j/hz,{ current:0 });
      samples.push({ amp:g.amp[0], speed:sim.spd[0]/spec.L, x:sim.pos[0].x });
    }
    const peak = key=>samples.reduce((a,b)=>a[key]>b[key] ? a : b);
    const stroke = peak('amp'), fast = peak('speed'), coast = samples[Math.round(1.45*hz)];
    expect(fast.speed).toBeGreaterThan(0.45);
    expect(stroke.x).toBeLessThan(fast.x);
    expect(coast.amp).toBeLessThan(stroke.amp/3);
    expect(coast.speed).toBeLessThan(fast.speed);
    expect(coast.speed).toBeGreaterThan(fast.speed*0.6);
    expect(coast.x).toBeGreaterThan(fast.x+spec.L*0.1);
  });
  it.each([['gold',2.12],['ranchu',1.85]])('%s 慢游时胸鳍主划，巡游时交给尾鳍，滑行时不强迫尾巴继续大摆', (id,freq)=>{
    const spec = speciesOf(id), dt = 1/60;
    const view = new FishState(spec, specShape(spec), { k:1, swim:{ length:1, freq } });
    const g = view.gait, sim = { vel:[{}], yawRate:[0] };
    g.next[0] = 10;
    const run = (speed,steps)=>{
      for(let j=0;j<steps;j++){
        g.step(0,dt,speed,0,0,0,0);
        view.lively(sim,0,dt,0,0);
      }
      return { tail:g.amp[0], pec:g.flapAmp[0] };
    };
    const slow = run(0.15,120), cruise = run(0.83,120);
    expect(slow.pec).toBeGreaterThan(cruise.pec*1.5);
    expect(cruise.tail).toBeGreaterThan(slow.tail*3);
    g.glide[0] = 1;
    expect(run(0.6,48).tail).toBeLessThan(slow.tail);
  });
  it.each([['cardinal',4.2,0.6],['rummy',4.2,0.6],['harlequin',4,0.6],['tanichthys',4,0.6],['koi',1.55,0.56]])('%s 巡游时尾尖扫过的宽度落在真鱼范围，头跟着轻晃，滑行和停住时收住', (id,freq,amp)=>{
    const spec = speciesOf(id), dt = 1/60, swim = { snout:0.5, length:1, freq, amp, pect_rest:0.2, ...spec.wave };
    const view = new FishState(spec, specShape(spec), { k:1, swim }), g = view.gait, sim = { vel:[new Vector3()], yawRate:[0] }, G = { ...view.shape.gait, snout:0.5, len:1, lam:swim.lambda, amp, env:swim.env };
    const run = (speed, steps, glide=0)=>{ for(let j=0;j<steps;j++){ g.next[0] = 10; g.kick[0] = 0; g.glide[0] = glide; g.step(0,dt,speed,0,0,0,0); view.lively(sim,0,dt,0,0); } };
    // 某一处一拍里左右扫过多宽（占全长）
    const sweep = a=>{ let lo = 9, hi = -9; for(let c=0;c<1;c+=0.02){ const { z } = spineAt(G, a, c, g.amp[0], 0); lo = Math.min(lo,z); hi = Math.max(hi,z); } return hi-lo; };
    const wide = [0.4,1,2].map(v=>{ run(v,120); return sweep(-0.5); });
    // 实测 0.5–2 全长/秒：尾尖 0.10–0.23（十分位到九十分位）
    for(const w of wide){ expect(w).toBeGreaterThan(0.10); expect(w).toBeLessThan(0.23); }
    run(1,120); expect(sweep(0.5)).toBeGreaterThan(0.015); expect(sweep(0.5)).toBeLessThan(0.05);
    run(1,40,1); expect(sweep(-0.5)).toBeLessThan(wide[1]*0.35);
    run(0.02,240); expect(sweep(-0.5)).toBeLessThan(wide[0]*0.5);         // 悬停时的小幅摆动仍归原步态管
  });
  it('网页版的鱼种原样沿用、顺序不变，新鱼接在后面', () => { expect(SPECIES.slice(0, WEB.length).map(s=>s.id)).toEqual(WEB.map(s=>s.id)); expect(new Set(SPECIES.map(s=>s.id)).size).toBe(SPECIES.length); });
  it('新鱼的尺寸按厘米写：体长不超过文献最大值，同种有个体差', () => {
    for(const s of REAL){ const max = s.max.of==='SL' ? s.max.v : s.max.v/s.ratio; expect(s.sl*(1+2*s.cv), s.name).toBeLessThanOrEqual(max); expect(s.ratio).toBeGreaterThan(1.1); expect(s.L).toBeCloseTo(s.sl*s.ratio/26, 5); expect(s.cv).toBeGreaterThan(0.03); expect(s.temp[0]).toBeLessThan(s.temp[1]); }
  });
  it.each([['koi',5,11,14],['gold',6,8,9]])('%s 每尾实际全长均落在设计范围', (id,count,lo,hi)=>{
    const s = speciesOf(id), fish = sizes(s);
    expect(fish).toHaveLength(count);
    for(const v of fish){
      const cm = s.L*26*v;
      expect(cm).toBeGreaterThanOrEqual(lo-1e-5);
      expect(cm).toBeLessThanOrEqual(hi+1e-5);
    }
  });
  it('名字写错立刻报错，不会悄悄少一种鱼', () => { expect(()=>speciesOf('bitterlng')).toThrow('没有这种鱼'); expect(()=>fishModels({ bitterlng:3 })).toThrow('没有这种鱼'); expect(fishModels({ bitterling:3 })).toEqual(['fish_bitterling']); expect(fishModels({ bitterling:0 })).toEqual([]); });
  it('经典混养的珍珠马甲会上浮换气，再游回水层', ()=>{
    const spec = speciesOf('pearl');
    const world = createWorld([{ spec, shape:specShape(spec), k:1 }], { ground:()=>0.2, rngSeed:40 });
    const breaths = new Set(), back = new Set();
    const env = { onGulp:p=>breaths.add(p) };
    for(let i=1;i<=3600;i++){
      world.step(1/60, i/60, env);
      for(const p of breaths) if(p.y<=spec.band[1]) back.add(p);
    }
    expect(breaths.size).toBeGreaterThan(0);
    expect(back.size).toBeGreaterThan(0);
  });
  it('吸附超时中断时保留上一帧姿态，不会一帧翻身', ()=>{
    const spec = speciesOf('stiphodon'), world = createWorld([{ spec, shape:specShape(spec), k:1 }], { ground:()=>0 });
    const {sim,view} = world.schools[0], c = sim.cling[0], p = sim.pos[0], a = view.inst;
    c.f.set(0,1,0); c.n.set(-1,0,0); c.a.copy(p); c.a.x += spec.L*0.4;
    c.mode = 1; c.dur = 0.4;
    let minDot = 1;
    for(let i=0;i<60;i++){
      world.step(1/60,i/60);
      minDot = Math.min(minDot, Math.abs(a[4]*a[20]+a[5]*a[21]+a[6]*a[22]+a[7]*a[23]));
    }
    expect(c.mode).toBe(0);
    expect(minDot).toBeGreaterThanOrEqual(Math.cos(Math.PI/60)-1e-6);
  });
  const stock = {
    classic:{ cardinal:24, pearl:3, panda:6 },
    planted:{ angelfish:5, rummy:18 },
    reef:{ clown:6, chromis:12, ytang:1, btang:1, mandarin:2 },
    iwagumi:{ harlequin:24 },
    donha:{ tanichthys:28 },
    yururi:{ guppy:10 },
    ashy:{ bitterling:12, panda:6 },
    pond:{ koi:5 },
    garden:{ gold:6, ranchu:2 },
    lotus:{ koi:12 }, river:{ bitterling:44 }, stream:{ tanichthys:64 }, outdoor:{ koi:22 },
  };
  it.each(Object.keys(SCENES))('%s 放养与当前鱼单一致，水温有交集，资产覆盖每种鱼', async id=>{
    const def = (await SCENES[id]()).default;
    expect(def.fish).toEqual(stock[id]);
    const group = Object.keys(def.fish).map(speciesOf);
    expect(Math.max(...group.map(s=>s.temp[0]))).toBeLessThanOrEqual(Math.min(...group.map(s=>s.temp[1])));
    expect(sceneAssets(def).fish).toEqual(fishModels(def.fish));
    expect(sceneAssets(def).fish).toHaveLength(group.length);
    for(const s of group){
      const g = sizes({ ...s, count:def.fish[s.id] }), mean = g.reduce((x,y)=>x+y,0)/g.length;
      expect(Math.max(...g)*s.sl*(s.max.of==='TL' ? s.ratio : 1), s.name).toBeLessThanOrEqual(s.max.v);
      if(g.length>1) expect(Math.sqrt(g.reduce((t,x)=>t+(x-mean)**2,0)/g.length)/mean, s.name).toBeGreaterThanOrEqual(0.05-1e-9);                                              // 只养一条的谈不上个体差异
    }
  });
});
describe('重做过的鱼缺什么报什么', () => {
  const spec = speciesOf('bitterling');
  it('齐全时通过', () => { expect(()=>checkReal(spec, good())).not.toThrow(); });
  it('个体花色的颜色和反光图同为 3×2，法线只存一份', ()=>{
    const fish = good(), koi = speciesOf('koi');
    fish.meta.coats = ['红白','大正三色','昭和','丹顶','芥子'];
    fish.nor.image = {width:2432,height:2240};
    fish.orm.image = fish.alb.image = {width:7296,height:4480};
    expect(()=>checkReal(koi,fish)).not.toThrow();
    fish.orm.image = fish.nor.image;
    expect(()=>checkReal(koi,fish)).toThrow('图集尺寸');
  });
  it.each([['guppy',2],['ranchu',2],['koi',5],['gold',6],['bitterling',2],['panda',6],['pearl',3]])('%s 独立花色每行两格，不多读空行', (id,n)=>{
    const fish = good(), spec = speciesOf(id);
    fish.meta.studio = true;
    fish.meta.coats = Array.from({ length:n }, (_,i)=>String(i));
    fish.nor.image = {width:2048,height:1024};
    fish.orm.image = fish.alb.image = {width:4096,height:Math.ceil(n/2)*1024};
    expect(()=>checkReal(spec,fish)).not.toThrow();
    fish.orm.image = fish.alb.image = {width:4096,height:5120};
    expect(()=>checkReal(spec,fish)).toThrow('图集尺寸');
  });
  it('青麒麟两套体纹共用法线，拒绝缺一格或错用六格尺寸', ()=>{
    const fish = good(), mandarin = speciesOf('mandarin');
    fish.meta.coats = ['个体一','个体二'];
    fish.nor.image = {width:2048,height:2688};
    fish.orm.image = fish.alb.image = {width:4096,height:2688};
    expect(()=>checkReal(mandarin,fish)).not.toThrow();
    fish.orm.image = fish.nor.image;
    expect(()=>checkReal(mandarin,fish)).toThrow('图集尺寸');
    fish.orm.image = fish.alb.image = {width:6144,height:5376};
    expect(()=>checkReal(mandarin,fish)).toThrow('图集尺寸');
  });
  it('五条神仙鱼共用鳍和眼，后四条只占相邻的两列躯干图', ()=>{
    const fish = good(), angel = speciesOf('angelfish');
    fish.meta.coats = ['甲','乙','丙','丁','戊'];
    fish.meta.coatBodyHeight = 2764;
    fish.nor.image = {width:2048,height:5824};
    fish.orm.image = fish.alb.image = {width:6144,height:5824};
    expect(()=>checkReal(angel,fish)).not.toThrow();
    fish.meta.coatBodyHeight = 2913;
    expect(()=>checkReal(angel,fish)).toThrow('图集尺寸');
    delete fish.meta.coatBodyHeight;
    expect(()=>checkReal(angel,fish)).toThrow('图集尺寸');
  });
  it('缺模型、缺通道、缺网格属性、缺步态', () => {
    expect(()=>checkReal(spec, undefined)).toThrow('没有鱼模型');
    for(const k of ['alb','nor','orm']) expect(()=>checkReal(spec, { ...good(), [k]:null }), k).toThrow(`缺贴图通道：${k}`);
    expect(()=>checkReal(spec, { ...good(), geometry:geo(['position','normal','uv']) })).toThrow('缺网格属性：_fin'); expect(()=>checkReal(spec, { ...good(), meta:{} })).toThrow('缺步态参数');
  });
});
describe('个体与弯曲（规格 F4.1、F4.2）', () => {
  it('只把长腹鳍触丝纳入避障侧影，普通软鳍仍可收拢', () => {
    const { geometry, meta:{ swim } } = good();
    geometry.attributes.position.array.set([0.5,0,0, -0.5,0,0, 0,-0.8,0.05, 0,-1,0]);
    geometry.attributes._fin.setX(2, 5);
    geometry.attributes._fin.setX(3, 4);
    const low = ({ s }) => Math.min(...s.filter((_,i)=>i%4===1).map((y,i)=>y-s[i*4+3]));
    const base = photoShape(geometry, swim), sh = photoShape(geometry, { ...swim, filament:true });
    expect(low(base)).toBeGreaterThan(-0.1);
    expect(low(sh)).toBeCloseTo(-0.85);
    expect(sh.R).toBe(base.R);
    expect(sh.reach).toBeGreaterThan(sh.R);
    expect(sh.body[sh.n-1]).toBe(0);
  });
  it('同群体长的变异系数等于 cv，条条不同，不超过两倍标准差', () => {
    for(const s of REAL){ const g = sizes(s), m = g.reduce((a,b)=>a+b,0)/g.length, sd = Math.sqrt(g.reduce((a,b)=>a+(b-m)**2,0)/g.length);
      expect(m, s.name).toBeCloseTo(1, 2); expect(sd/m, s.name).toBeGreaterThan(s.cv*0.95); expect(new Set(g.map(v=>v.toFixed(5))).size).toBe(g.length); for(const v of g) expect(Math.abs(v-1)).toBeLessThanOrEqual(2*s.cv+1e-9); }
    expect(sizes({ count:5 })).toEqual([1,1,1,1,1]);
  });
  it('弯到最大时体轴不伸长：相邻点的弧长与静止时一样', () => {
    const G = { snout:0.5, len:1, lam:1, amp:0.6, env:[0.015,-0.07,0.16] };
    for(const [amp,bend,cyc] of [[1.6,0,0.1],[0.4,0.9,0.6],[1.2,-0.9,0.35]]){
      let prev = null, len = 0; for(let i=0;i<=200;i++){ const l = spineAt(G, 0.5-i/200*0.95, cyc, amp, bend), p = [l.x, l.z]; if(prev) len += Math.hypot(p[0]-prev[0], p[1]-prev[1]); prev = p; expect(l.c**2+l.s**2).toBeCloseTo(1, 9); }
      expect(len).toBeCloseTo(0.95, 3);
    }
  });
});
