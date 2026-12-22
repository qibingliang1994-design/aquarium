// 自然水域（睡莲池塘）：没有玻璃，只从水面看进去。尺寸在模块载入时按地址定，所以先放好地址再导入
import { describe, expect, it, vi } from 'vitest';
vi.hoisted(()=>vi.stubGlobal('location', { search:'?scene=lotus' }));
import { BoxGeometry } from 'three';
import { HW, HX, HZ, OPEN, REACH, WY } from '../desktop/src/dims.js';
import { sized, speciesOf } from '../desktop/src/fish/species.js';
import { DEFAULT_TIMES, cleanSaved, kindOf, planFor } from '../desktop/src/light/presets.js';
import { channelsOf } from '../desktop/src/light/rig.js';
import { lightAt } from '../desktop/src/light/schedule.js';
import { sceneAssets } from '../desktop/src/library.js';
import { lureSpot } from '../desktop/src/lure.js';
import { strew } from '../desktop/src/nature/scatter.js';
import { swimFloor } from '../desktop/src/nature/flora.js';
import { lilies } from '../desktop/src/nature/lily.js';
import { SUN_AIR, SUN_WATER } from '../desktop/src/nature/sun.js';
import { OPTICS_WGSL, activeImages, entryPane, mirrorsAt } from '../desktop/src/optics.js';
import { slapClip, waterLoop } from '../desktop/src/sound.js';
import { createTerrain } from '../desktop/src/terrain.js';
import { makeRng } from '../src/utils.js';
import def from '../desktop/src/scenes/lotus.js';

const t = createTerrain(def), { edge } = def.land;

describe('池塘的地形', () => {
  it('岸线就是地面穿出水面的那条线，水体边界整圈在岸上', () => {
    expect(OPEN).toBe(true);
    for(let x=-HX;x<=HX;x+=0.1) for(let z=-HZ;z<=HZ;z+=0.1){
      const d = edge(x,z), y = t.bedY(x,z); expect(y).toBeGreaterThan(0.05);
      if(d>0.05) expect(y, `${x},${z}`).toBeGreaterThan(WY); if(d<-0.35) expect(y, `${x},${z}`).toBeLessThan(WY);
    }
    for(let a=0;a<1;a+=0.01) for(const [x,z] of [[(a*2-1)*HX,-HZ],[(a*2-1)*HX,HZ],[-HX,(a*2-1)*HZ],[HX,(a*2-1)*HZ]]) expect(edge(x,z)).toBeGreaterThan(0);
  });
  it('石头落地、站得稳，资产能归类', () => {
    for(const r of def.rocks){ expect(Math.abs(r.x)).toBeLessThan(HX); expect(Math.abs(r.z)).toBeLessThan(HZ); expect(t.itemY(r)).toBeLessThan(t.bedY(r.x,r.z)-0.02); }
    expect(() => sceneAssets(def)).not.toThrow();
  });
  it('鱼能游的范围都在水里，最深处够翻身', () => {
    let deep = 9; for(let x=-def.swim.x;x<=def.swim.x;x+=0.1) for(let z=-def.swim.z;z<=def.swim.z;z+=0.1) deep = Math.min(deep, t.bedY(x,z));
    expect(WY-deep).toBeGreaterThan(1); expect(edge(0,0)).toBeLessThan(-1);
  });
  it('鱼用的水底不低于床面和石子，并按鱼身半粗滚圆', () => {
    const g = new BoxGeometry(0.2,0.2,0.2), lib = { models:{ [def.land.shingle.a]:{ geos:[g], lods:[] } } }, plain = swimFloor({ def:{ ...def, land:{ ...def.land, shingle:null } }, lib, terrain:t }), full = swimFloor({ def, lib, terrain:t });
    let up = 0, stones = 0; for(let x=-3;x<=3;x+=0.21) for(let z=-2;z<=2;z+=0.17){ const y = t.bedY(x,z); expect(plain(x,z)).toBeGreaterThan(y-0.02); expect(full(x,z)).toBeGreaterThanOrEqual(plain(x,z)-1e-6); up += plain(x,z)-y; if(full(x,z)>plain(x,z)+0.01) stones++; }
    expect(up).toBeGreaterThan(0); expect(stones).toBeGreaterThan(20);
  });
});

describe('池塘的草木', () => {
  it('按离岸远近撒，同一种子每次相同', () => {
    const run = () => strew({ rng:makeRng(4), edge, n:200, band:[0.1,1.2] }), a = run(); expect(a).toEqual(run()); expect(a.length).toBeGreaterThan(100);
    for(const o of a){ const d = edge(o.x,o.z); expect(d).toBeGreaterThanOrEqual(0.1); expect(d).toBeLessThanOrEqual(1.2); }
  });
  it('睡莲叶浮在水面上、不上岸，重叠的叶子分层', () => {
    const { pads, blooms } = lilies(def); expect(pads.length).toBeGreaterThan(24); expect(blooms).toHaveLength(def.land.blooms.length);
    for(const p of pads){ expect(edge(p.x,p.z)).toBeLessThan(0); expect(p.y).toBeGreaterThanOrEqual(WY); expect(p.y).toBeLessThan(WY+0.2); }
  });
});

describe('池塘的光学', () => {
  it('只有水面一个入射面，没有玻璃的像和镜像', () => {
    expect(entryPane([0,6,5],[0,-0.8,-0.6])).toBe(4); expect(entryPane([0,WY+1,HZ+3],[0,0,-1])).toBe(-1); expect(entryPane([HW+9,6,0],[0,-1,0])).toBe(-1); expect(entryPane([0,1,0],[0,-1,0])).toBe(5);
    expect(activeImages([0,6,5])).toEqual([[4,0],[0,0]]); expect(mirrorsAt([0,WY,0],[0,6,5],4)).toEqual([0]);
    expect(OPTICS_WGSL).toContain('fn entryBox');
  });
  it('太阳入水后更陡，仍是单位方向', () => {
    for(const v of [SUN_AIR, SUN_WATER]) expect(Math.hypot(...v)).toBeCloseTo(1,6); expect(Math.abs(SUN_WATER[1])).toBeGreaterThan(Math.abs(SUN_AIR[1]));
  });
});

describe('池塘的天色', () => {
  it('只有日光和月光，钟点按日出日落，不受缸灯钟点影响', () => {
    const channels = channelsOf(def); expect(channels).toEqual(['white','moon']); expect(kindOf(channels)).toBe('wild');
    const s = cleanSaved(null, channels); expect(s.times.on).toBe('06:00'); expect(s.times.on).not.toBe(DEFAULT_TIMES.on);
    const plan = planFor('wild'), noon = lightAt(plan, 12*60), moon = lightAt(plan, 21*60), late = lightAt(plan, 3*60);
    expect(noon.ch.white).toBeCloseTo(1,6); expect(noon.ch.moon).toBeCloseTo(0,6); expect(moon.ch.moon).toBeGreaterThan(0.5); expect(late.room).toBeGreaterThan(0.05);
  });
});

describe('池塘里的鱼和互动', () => {
  it('锦鲤按倍数放大，速度和参数仍按同一物种', () => {
    const koi = speciesOf('koi'), big = sized(koi, def.size.koi); expect(def.fish).toEqual({ koi:7 });
    expect(big.L/koi.L).toBeCloseTo(def.size.koi,6); expect(big.id).toBe('koi'); expect(koi.sl).toBe(speciesOf('koi').sl);
  });
  it('逗鱼的光点在水面下一层，仰头看天时没有', () => {
    const p = lureSpot({ o:[0,WY,0], d:[0,-1,0] }); expect(p[1]).toBeLessThan(WY); expect(p[1]).toBeGreaterThan(WY-0.6); expect(lureSpot({ o:[0,WY,0], d:[0,1,0] })).toBe(null); expect(REACH).toBeGreaterThan(Math.hypot(HX,HZ));
  });
  it('风声首尾相接、拍水声不爆音', () => {
    const o = { sr:8000, sec:4, seed:29, air:false }, wind = waterLoop({ ...o, wild:true }), tank = waterLoop(o); expect(wind).toHaveLength(2); expect(wind[0]).not.toEqual(tank[0]);
    for(const ch of [...wind, ...slapClip(8000,1)]){ expect(ch.every(Number.isFinite)).toBe(true); expect(ch.reduce((m,v)=>Math.max(m,Math.abs(v)),0)).toBeLessThan(1); }
    const ch = wind[0]; expect(Math.abs(ch[0]-ch[ch.length-1])).toBeLessThan(0.05);
  });
});
