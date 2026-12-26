import { describe, expect, it, vi } from 'vitest';
import { spring } from '../desktop/src/glass/motion.js';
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
});

describe('玻璃通道', ()=>{
  const make = () => createGlass({ tC:texture(new Texture()), tB:texture(new Texture()), res:uniform(vec2(1,1)), exposure:uniform(1), grade:c=>c, bloomK:uniform(0) });
  const renderer = () => ({ render:vi.fn(), getDrawingBufferSize:v=>v.set(1920,1080) }), opt = { scale:1, unit:1, merge:12, wave:[0,0,0,0], pointer:[0,0,0] }, one = { x:1800, y:300, w:70, h:400, r:26 };
  it('零尺寸或清空时不画，满载时只画一次且数量不越界', ()=>{
    const g = make(), r = renderer();
    g.set([{ ...one, w:0 }], opt);
    expect(g.count).toBe(0);
    g.render(r);
    expect(r.render).not.toHaveBeenCalled();
    g.set(Array(MAX+4).fill(one), opt);
    expect(g.count).toBe(MAX);
    g.render(r);
    expect(r.render).toHaveBeenCalledTimes(1);
    g.set([], opt);
    g.render(r);
    expect(r.render).toHaveBeenCalledTimes(1);
  });
});
