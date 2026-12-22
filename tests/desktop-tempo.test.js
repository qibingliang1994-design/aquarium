import { describe, expect, it } from 'vitest';
import { BoxGeometry, BufferAttribute, Matrix4, SphereGeometry, Vector3 } from 'three';
import { photoShape } from '../desktop/src/fish/body.js';
import { speciesOf } from '../desktop/src/fish/species.js';
import { drift, eager, pace, settlePace, venue } from '../desktop/src/fish/tempo.js';
import { createWorld } from '../desktop/src/fish/world.js';

const swim = { snout:0.5, length:1, freq:3.9, lambda:1.04, amp:0.59, env:[0.013,-0.055,0.155] }, BED = 0.2, DT = 1/60;
const fish = () => { const g = new SphereGeometry(0.5, 32, 20).scale(1, 0.3, 0.16); g.setAttribute('_fin', new BufferAttribute(new Float32Array(g.attributes.position.count*3), 3)); return g; };
const tank = (fishes, extra={}) => createWorld(Object.entries(fishes).map(([id,count])=>{ const geometry = fish(), spec = { ...speciesOf(id), count, slice:true }; return { spec, meta:{ studio:true }, geometry, swim, shape:photoShape(geometry, swim), k:spec.L }; }), { ground:()=>BED, rngSeed:40, ...extra });
const run = (w, sec, each, from=0) => { for(let f=0;f<sec*60;f++){ const t = from+(f+1)*DT; w.step(DT, t); each?.(t, f); } };
const C = { slow:0.6, fast:2, every:6, own:0.2 };

describe('巡游的节奏', () => {
  it('起伏平滑、在 0–1 之间，同一时刻结果相同', () => {
    for(let t=0;t<40;t+=0.01){ const v = drift(t, 5); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); expect(Math.abs(drift(t+0.01, 5)-v)).toBeLessThan(0.02); }
    expect(pace(C, 7, 3, 12.3)).toBe(pace(C, 7, 3, 12.3));
  });
  it('有慢有快：一群鱼五分钟里两头都占到，不会一直一个速度', () => {
    const e = Array.from({ length:3000 }, (_,k)=>eager(C, 7, 0, k*0.1));
    expect(e.filter(v=>v<0.1).length/3000).toBeGreaterThan(0.15); expect(e.filter(v=>v>0.9).length/3000).toBeGreaterThan(0.15);
  });
  it('太快就收，太慢就沿身轴带一把，侧漂衰减', () => {
    const h = new Vector3(1,0,0), fast = new Vector3(3,0,0), slow = new Vector3(0.1,0,0.2);
    for(let i=0;i<120;i++){ settlePace(C, fast, h, 1, DT); settlePace(C, slow, h, 1, DT); }
    expect(fast.x).toBeGreaterThan(1); expect(fast.x).toBeLessThan(1.5); expect(slow.x).toBeGreaterThan(0.7); expect(Math.abs(slow.z)).toBeLessThan(0.05);
  });
  it('去处避开硬景，找不到就留在原地；底栖鱼只挑近处', () => {
    const lim = { x:2, z:0.7 }, from = new Vector3(0.3,1,0.1), out = new Vector3(), open = { ground:()=>BED, field:{ count:1, dist:x=>Math.abs(x)-0.5 } }, shut = { ground:()=>BED, field:{ count:1, dist:()=>-1 } };
    for(let k=0;k<30;k++){
      venue(C, 7, 0, k, speciesOf('cardinal'), lim, open, 0.1, from, out); expect(Math.abs(out.x)).toBeGreaterThan(0.6); expect(Math.abs(out.x)).toBeLessThan(2);
      expect(venue(C, 7, 0, k, speciesOf('cardinal'), lim, shut, 0.1, from, out).equals(from)).toBe(true);
      venue(C, 7, 0, k, speciesOf('panda'), lim, { ground:()=>BED, field:{ count:0 } }, 0.1, from, out); expect(Math.abs(out.x-from.x)).toBeLessThanOrEqual(1.1);
    }
  });
});

describe('放进缸里', () => {
  it('小型群游鱼快慢有起伏，整群能从一头走到另一头', () => {
    const w = tank({ cardinal:12 }), s = w.schools[0], v = [], x = []; run(w, 120, (_,f)=>{ if(f%30) return; v.push(s.vel.reduce((a,q)=>a+q.length(),0)/12/s.spec.L); x.push(s.pos.reduce((a,p)=>a+p.x,0)/12); });
    v.sort((a,b)=>a-b); expect(v[Math.floor(v.length*0.9)]/v[Math.floor(v.length*0.1)]).toBeGreaterThan(1.6);
    expect(Math.max(...x)).toBeGreaterThan(0.6); expect(Math.min(...x)).toBeLessThan(-0.6);
  });
  it('趴着的熊猫鼠身子不转，起身朝原来的方向走', () => {
    const w = tank({ panda:6 }), { sim, view } = w.schools[0], was = new Float32Array(6), down = new Uint8Array(6); let rest = 0, spin = 0, start = 0;
    run(w, 60, ()=>{ for(let i=0;i<6;i++){ const d = Math.abs(Math.atan2(Math.sin(sim.yaw[i]-was[i]), Math.cos(sim.yaw[i]-was[i]))); if(sim.still[i] && down[i]){ rest++; spin = Math.max(spin, d); } if(!sim.still[i] && down[i]) start = Math.max(start, d); was[i] = sim.yaw[i]; down[i] = sim.still[i]; } });
    expect(rest).toBeGreaterThan(200); expect(spin).toBe(0); expect(start).toBeLessThan(0.02); expect(view.inst.every(Number.isFinite)).toBe(true);
  });
  it('几乎停住的鱼不会原地打转', () => {
    const w = tank({ mandarin:2 }), { sim, spec } = w.schools[0], was = new Float32Array(2), slow = [];
    run(w, 60, (_,f)=>{ for(let i=0;i<2;i++){ const d = Math.abs(Math.atan2(Math.sin(sim.yaw[i]-was[i]), Math.cos(sim.yaw[i]-was[i])))*60; if(f>60 && !sim.still[i] && sim.vel[i].length()<spec.L*0.1) slow.push(d); was[i] = sim.yaw[i]; } });
    if(slow.length>30){ slow.sort((a,b)=>a-b); expect(slow[Math.floor(slow.length*0.95)]).toBeLessThan(1.2); }
  });
  it('受惊时不管节奏，照样窜开', () => {
    const w = tank({ cardinal:6 }), s = w.schools[0]; run(w, 5); let top = 0; for(let f=0;f<60;f++){ w.step(DT, 5+f*DT, { fear:1 }); for(const q of s.vel) top = Math.max(top, q.length()/s.spec.L); }
    expect(top).toBeGreaterThan(4);
  });
  it('石头挡在中间也走得通，不插进去', () => {
    const solids = [{ geometry:new BoxGeometry(0.5,0.9,0.5), matrix:new Matrix4().makeTranslation(0,0.6,0) }], w = tank({ harlequin:8 }, { solids }), s = w.schools[0], side = new Set(); let deep = 9;
    run(w, 90, ()=>{ for(const p of s.pos){ deep = Math.min(deep, w.space.field.dist(p.x,p.y,p.z)); side.add(Math.sign(Math.round(p.x*2))); } });
    expect(deep).toBeGreaterThan(0); expect(side.has(1) && side.has(-1)).toBe(true);
  });
});
