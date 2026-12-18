import { describe, it, expect } from 'vitest';
import { BufferAttribute, BufferGeometry } from 'three';
import { SPECIES as WEB } from '../src/entities/fish/species.js';
import { REAL, SPECIES, fishModels, sizes, speciesOf } from '../desktop/src/fish/species.js';
import { spineAt } from '../desktop/src/fish/body.js';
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
  it('名字写错立刻报错，不会悄悄少一种鱼', () => { expect(()=>speciesOf('bitterlng')).toThrow('没有这种鱼'); expect(()=>fishModels({ bitterlng:3 })).toThrow('没有这种鱼'); expect(fishModels({ bitterling:3 })).toEqual(['fish_bitterling']); expect(fishModels({ bitterling:0 })).toEqual([]); });
  it('九口缸的鱼单都在表里，新鱼的资产登记进各缸名单', async () => { for(const id of Object.keys(SCENES)){ const def = (await SCENES[id]()).default; for(const k of Object.keys(def.fish)) expect(()=>speciesOf(k), id).not.toThrow(); expect(sceneAssets(def).fish, id).toEqual(fishModels(def.fish)); } });
});
describe('重做过的鱼缺什么报什么', () => {
  const spec = speciesOf('bitterling');
  it('齐全时通过', () => { expect(()=>checkReal(spec, good())).not.toThrow(); });
  it('缺模型、缺通道、缺网格属性、缺步态', () => {
    expect(()=>checkReal(spec, undefined)).toThrow('没有鱼模型');
    for(const k of ['alb','nor','orm']) expect(()=>checkReal(spec, { ...good(), [k]:null }), k).toThrow(`缺贴图通道：${k}`);
    expect(()=>checkReal(spec, { ...good(), geometry:geo(['position','normal','uv']) })).toThrow('缺网格属性：_fin'); expect(()=>checkReal(spec, { ...good(), meta:{} })).toThrow('缺步态参数');
  });
});
describe('个体与弯曲（规格 F4.1、F4.2）', () => {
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
