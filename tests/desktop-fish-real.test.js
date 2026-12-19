import { describe, it, expect } from 'vitest';
import { BufferAttribute, BufferGeometry } from 'three';
import { SPECIES as WEB } from '../src/entities/fish/species.js';
import { REAL, SPECIES, fishModels, sizes, speciesOf } from '../desktop/src/fish/species.js';
import { photoShape, specShape, spineAt } from '../desktop/src/fish/body.js';
import { createWorld } from '../desktop/src/fish/world.js';
import { checkReal } from '../desktop/src/fish/check.js';
import { sceneAssets } from '../desktop/src/library.js';
import { SCENES } from '../desktop/src/scenes/index.js';

const geo = (names = ['position','normal','uv','_fin','_piv','_detail','_eye']) => { const g = new BufferGeometry(); for(const n of names) g.setAttribute(n, new BufferAttribute(new Float32Array(12), 3)); return g; };
const good = () => ({ alb:{}, nor:{}, orm:{}, geometry:geo(), meta:{ swim:{ snout:0.5, length:1 } } });

describe('桌面版鱼种表', () => {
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
    classic:{ cardinal:24, swordtail:3, swordtailF:2, pearl:3, panda:6 },
    planted:{ rummy:24, panda:6, angelfish:5 },
    reef:{ clown:6, chromis:14, ytang:3, btang:3, bannerfish:2, mandarin:2 },
    iwagumi:{ medaka:16, medakaF:12 },
    donha:{ tanichthys:32 },
    yururi:{ harlequin:20, stiphodon:3 },
    ashy:{ bitterling:14, goby:3 },
    pond:{ koi:5 },
    garden:{ gold:6, bitterling:8 },
  };
  it.each(Object.keys(SCENES))('%s 放养与规格 2.2 一致，水温有交集，资产覆盖每种鱼', async id=>{
    const def = (await SCENES[id]()).default;
    expect(def.fish).toEqual(stock[id]);
    const group = Object.keys(def.fish).map(speciesOf);
    expect(Math.max(...group.map(s=>s.temp[0]))).toBeLessThanOrEqual(Math.min(...group.map(s=>s.temp[1])));
    expect(sceneAssets(def).fish).toEqual(fishModels(def.fish));
    expect(sceneAssets(def).fish).toHaveLength(group.length);
    for(const s of group){
      const g = sizes({ ...s, count:def.fish[s.id] }), mean = g.reduce((x,y)=>x+y,0)/g.length;
      expect(Math.max(...g)*s.sl*(s.max.of==='TL' ? s.ratio : 1), s.name).toBeLessThanOrEqual(s.max.v);
      expect(Math.sqrt(g.reduce((t,x)=>t+(x-mean)**2,0)/g.length)/mean, s.name).toBeGreaterThanOrEqual(0.05-1e-9);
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
