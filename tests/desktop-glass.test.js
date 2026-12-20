import { describe, expect, it, vi } from 'vitest';
import { grow, merge, spring, stretch } from '../desktop/src/glass/motion.js';
import { createGlass, MAX } from '../desktop/src/glass/pass.js';
import { texture, uniform, vec2 } from 'three/tsl';
import { Texture } from 'three/webgpu';

describe('玻璃的弹簧与形变', ()=>{
  it('不同帧率走到同一处，最后停稳', ()=>{
    const run = fps => { const s = spring(0, 2.1, 0.8); for(let i=0;i<fps*0.2;i++) s.step(1, 1/fps); return s.x; };
    expect(Math.abs(run(30)-run(120))).toBeLessThan(0.02);
    const s = spring(0, 2.1, 0.8); let top = 0; for(let i=0;i<240;i++) top = Math.max(top, s.step(1, 1/60));
    expect(s.x).toBe(1); expect(s.still).toBe(true); expect(top).toBeLessThan(1.05);
  });
  it('卡住很久再来一帧也不发散', ()=>{ const s = spring(0, 4.2, 0.7); for(let i=0;i<50;i++) expect(Math.abs(s.step(1, 5))).toBeLessThan(2); });
  it('面板从按钮长出来：两头与实际位置重合，中途和回弹时尺寸不为负', ()=>{
    const a = { x:100, y:50, w:58, h:54, r:18 }, b = { x:10, y:10, w:246, h:670, r:26 };
    for(const [t, o] of /** @type {const} */ ([[0,a],[1,b]])) for(const k of Object.keys(o)) expect(grow(a, b, t)[k]).toBeCloseTo(o[k], 9);
    for(let t=-0.1;t<1.1;t+=0.01){ const g = grow(a, b, t); for(const k of ['w','h','r']) expect(g[k]).toBeGreaterThanOrEqual(0); expect(g.r).toBeLessThanOrEqual(Math.min(g.w, g.h)/2+1e-9); }
  });
  it('静止时粘连半径小于间距，两块玻璃互不牵连', ()=>{ for(const t of [0,1]) expect(merge(14, t)).toBeLessThan(14); expect(merge(14, 0.5)).toBeGreaterThan(28); });
  it('水滴拉长时面积不变、中心不动', ()=>{ const b = { x:0, y:0, w:58, h:54, r:15 }, s = stretch(b, -12); expect(s.h).toBeGreaterThan(54); expect(s.x+s.w/2).toBeCloseTo(29); expect(s.y+s.h/2).toBeCloseTo(27); expect(stretch(b, 0)).toEqual(b); });
});

describe('玻璃通道', ()=>{
  const make = () => createGlass({ tC:texture(new Texture()), tB:texture(new Texture()), res:uniform(vec2(1,1)), exposure:uniform(1), grade:c=>c, bloomK:uniform(0) });
  const renderer = () => ({ render:vi.fn(), getDrawingBufferSize:v=>v.set(1920,1080) }), opt = { scale:1, unit:1, merge:12, wave:[0,0,0,0], pointer:[0,0,0] }, one = { x:1800, y:300, w:70, h:400, r:26 };
  it('没有形状就不画', ()=>{ const g = make(), r = renderer(); g.render(r); expect(r.render).not.toHaveBeenCalled(); g.set([one], opt); g.render(r); expect(r.render).toHaveBeenCalledTimes(1); g.set([], opt); g.render(r); expect(r.render).toHaveBeenCalledTimes(1); });
  it('零尺寸的形状丢掉，数量不越界', ()=>{ const g = make(); g.set([{ ...one, w:0 }], opt); expect(g.count).toBe(0); g.set(Array(MAX+4).fill(one), opt); expect(g.count).toBe(MAX); });
});
