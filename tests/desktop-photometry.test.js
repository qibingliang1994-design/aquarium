// @ts-check
import { describe, expect, it } from 'vitest';
import { flux, perUnit, photonsOf, ppfd, REFERENCE, totalPPF } from '../desktop/src/light/photometry.js';
import { channelTable, GAIN } from '../desktop/src/light/rig.js';
import { EFF_Y, SEG } from '../desktop/src/lamps.js';
import { HX, HZ } from '../desktop/src/dims.js';

const REEF = ['white','blue','royal','violet','moon'], FRESH = ['white','red','green','blue','moon'], WHITE = [0.90,0.96,1];
/** 灯全按 ch 开、没有任何损耗时某点的读数 @param {string[]} names @param {Record<string,number>} ch */
function read(names, ch, E=1, tint=[1,1,1], white=WHITE){
  const t = channelTable(names, white), colors = Object.fromEntries(names.map(c=>[c, t[c].color])), photons = photonsOf(names, GAIN, white), mix = [0,1,2].map(i=>names.reduce((a,c)=>a+t[c].gain*(ch[c] ?? 0)*t[c].color[i],0)*tint[i]*19);
  return ppfd(mix.map(v=>v*E), { mix, intensity:19, ch, colors, photons, perUnit:1, tint });
}

describe('测光换算', ()=>{
  it('水族灯的总光子数：水草灯按流明折算在 100–250 µmol/s，礁灯按功率', ()=>{
    expect(REFERENCE.reef.ppf).toBeCloseTo(396, 6); const p = totalPPF('fresh', FRESH, GAIN, WHITE); expect(p).toBeGreaterThan(100); expect(p).toBeLessThan(250);
  });
  it('落进缸口的光不超过灯发出的光', ()=>{ const f = flux(SEG, EFF_Y); expect(f.into).toBeGreaterThan(0.2*f.all); expect(f.into).toBeLessThan(f.all); });
  it('读数对亮度成正比，通道可相加', ()=>{
    const a = read(REEF, { white:1 }), b = read(REEF, { royal:1 }); expect(read(REEF, { white:0.5 })).toBeCloseTo(a/2, 6); expect(read(REEF, { white:1, royal:1 })).toBeCloseTo(a+b, 6);
  });
  it('暖色滤片只会减少光子', ()=>{ const a = read(FRESH, { white:1 }), b = read(FRESH, { white:1 }, 1, [1,0.8,0.58]); expect(b).toBeLessThan(a); expect(b).toBeGreaterThan(0.58*a); });
  it('灯全灭时只剩室内光，按白光折算，不除以零', ()=>{
    const t = channelTable(REEF, WHITE), colors = Object.fromEntries(REEF.map(c=>[c, t[c].color])), o = { mix:[0,0,0], intensity:19, ch:{ white:0 }, colors, photons:photonsOf(REEF, GAIN, WHITE), perUnit:1 };
    expect(ppfd([0,0,0], o)).toBe(0); expect(ppfd(WHITE.map(v=>v*19), o)).toBeCloseTo(read(REEF, { white:1 }), 6);
  });
  it('每单位换算：灯越强、口径越小，读数越大', ()=>{ const ph = photonsOf(REEF, GAIN, WHITE); expect(perUnit(400, ph, SEG, EFF_Y)/perUnit(200, ph, SEG, EFF_Y)).toBeCloseTo(2, 9); expect(HX*HZ).toBeGreaterThan(0); });
});
