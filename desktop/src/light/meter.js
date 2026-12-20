/* 测光：点缸里一处放探头，标记跟着折射后的位置走，读数换成 PPFD。着色器到第一次放探头才建，不用就没有开销 */
import { Vector3 } from 'three/webgpu';
import { entryPane, warpPoint } from '../optics.js';
import { WY } from '../dims.js';
import { EFF_Y, SEG } from '../lamps.js';
import { createProbe } from './probe.js';
import { perUnit, photonsOf, ppfd, ratedOf, totalPPF } from './photometry.js';
import { kindOf } from './presets.js';

const EVERY = 0.25;                                       // 秒。读数一秒变几次，看得清也不抢戏
/** @param {{ def:any, light:any, lamps:any, renderer:any, gi:any, tank:any, camera:any, dom:HTMLElement, onReading:(v:number|null)=>void }} o */
export function createMeter({ def, light, lamps, renderer, gi, tank, camera, dom, onReading }){
  const table = light.table(), names = light.channels, white = def.lamp.col, pick = k => Object.fromEntries(names.map(c=>[c, table[c][k]]));
  const gain = pick('gain'), colors = pick('color'), photons = photonsOf(names, gain, white), rated = ratedOf(kindOf(names), names, gain, white), ppf = totalPPF(kindOf(names), names, gain, white), unit = perUnit(ppf, rated, SEG, EFF_Y), all = names.reduce((a,n)=>a+(n==='moon' ? 0 : rated[n]),0);
  const mark = document.createElement('div'); mark.className = 'probe'; mark.hidden = true; document.body.append(mark);
  let probe = /** @type {ReturnType<typeof createProbe>|null} */ (null), on = false, at = /** @type {number[]|null} */ (null), wait = 0, turn = 0; const v = new Vector3();
  const tool = () => (probe ??= createProbe({ renderer, gi, lamps, tank, camera }));
  /** 某点的读数：照度、PPFD，以及此刻灯一共发出的光子（µmol/s） @param {number[]} p */
  async function read(p){
    const s = light.state(), c = lamps.color.value, I = lamps.intensity.value, E = await tool().read(p); if(!E) return null;
    const o = { mix:[c.r,c.g,c.b].map(x=>x*I*s.master), intensity:I, ch:Object.fromEntries(names.map(n=>[n, s.ch[n]*s.master])), tint:s.tint, colors, photons, perUnit:unit };
    return { ...E, ppfd:ppfd(E.direct.map((x,i)=>x+E.indirect[i]), o), directPPFD:ppfd(E.direct, o), lamp:ppf*names.reduce((a,n)=>a+o.ch[n]*photons[n],0)/all };
  }
  function place(){
    if(!at){ mark.hidden = true; return; } const c = camera.position.toArray(), d = at.map((x,i)=>x-c[i]), n = Math.hypot(...d), q = at[1]>WY ? at : warpPoint(at, c, Math.max(1, Math.min(4, entryPane(c, d.map(x=>x/n)))));
    v.set(...q).project(camera); const r = dom.getBoundingClientRect(); mark.hidden = v.z>1; mark.style.transform = `translate(${(r.left+(v.x+1)/2*r.width).toFixed(1)}px,${(r.top+(1-v.y)/2*r.height).toFixed(1)}px)`;
  }
  return {
    read, get on(){ return on; }, get at(){ return at; },
    toggle(x){ on = x; at = null; turn++; mark.hidden = true; onReading(null); },
    /** 点到缸里就放下探头，点空了保持原样 @param {number[]} dir @returns {boolean} */
    put(dir){ const p = tool().aim(dir); if(!p) return false; at = p; wait = 0; turn++; place(); return true; },
    update(dt){
      if(!on || !at) return; place(); if((wait -= dt)>0) return; wait = EVERY; const mine = turn;
      read(at).then(x=>{ if(x && mine===turn) onReading(x.ppfd); }).catch(e=>{ if(mine===turn){ at = null; mark.hidden = true; onReading(null); } console.error('测光失败', e); });
    },
  };
}
