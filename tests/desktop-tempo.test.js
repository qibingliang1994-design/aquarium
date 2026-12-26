import { describe, expect, it } from 'vitest';
import { BufferAttribute, SphereGeometry, Vector3 } from 'three';
import { photoShape } from '../desktop/src/fish/body.js';
import { LOOK } from '../desktop/src/fish/helm.js';
import { speciesOf } from '../desktop/src/fish/species.js';
import { venue } from '../desktop/src/fish/tempo.js';
import { createWorld } from '../desktop/src/fish/world.js';

const swim = { snout:0.5, length:1, freq:3.9, lambda:1.04, amp:0.59, env:[0.013,-0.055,0.155] }, BED = 0.2, DT = 1/60;
const fish = () => { const g = new SphereGeometry(0.5, 32, 20).scale(1, 0.3, 0.16); g.setAttribute('_fin', new BufferAttribute(new Float32Array(g.attributes.position.count*3), 3)); return g; };
const tank = (fishes, extra={}) => createWorld(Object.entries(fishes).map(([id,count])=>{ const geometry = fish(), spec = { ...speciesOf(id), count, slice:true }; return { spec, meta:{ studio:true }, geometry, swim, shape:photoShape(geometry, swim), k:spec.L }; }), { ground:()=>BED, rngSeed:40, ...extra });
const run = (w, sec, each) => { for(let f=0;f<sec*60;f++){ const t = (f+1)*DT; w.step(DT, t); each(t, f); } };
const turnAngle = d => Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
const C = { slow:0.6, fast:2, every:6, own:0.2 };

describe('巡游的节奏', () => {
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
  it('小型群游鱼快慢有起伏，能横穿鱼缸，受惊时立刻窜开', () => {
    const w = tank({ cardinal:12 }), s = w.schools[0], v = [], x = [], cruise = 120;
    run(w, cruise, (_,f)=>{ if(f%30) return; v.push(s.vel.reduce((a,q)=>a+q.length(),0)/12/s.spec.L); x.push(s.pos.reduce((a,p)=>a+p.x,0)/12); });
    v.sort((a,b)=>a-b); expect(v[Math.floor(v.length*0.9)]/v[Math.floor(v.length*0.1)]).toBeGreaterThan(1.6);
    expect(Math.max(...x)).toBeGreaterThan(0.6); expect(Math.min(...x)).toBeLessThan(-0.6);
    let top = 0;
    for(let f=1;f<=60;f++){
      w.step(DT, cruise+f*DT, { fear:1 });
      for(const q of s.vel) top = Math.max(top, q.length()/s.spec.L);
    }
    expect(top).toBeGreaterThan(4);
  });
  it('趴着的熊猫鼠身子不转，起身朝原来的方向走', () => {
    const w = tank({ panda:6 }), { sim, view } = w.schools[0], was = new Float32Array(6), down = new Uint8Array(6); let rest = 0, spin = 0, start = 0;
    run(w, 60, ()=>{ for(let i=0;i<6;i++){ const d = turnAngle(sim.yaw[i]-was[i]); if(sim.still[i] && down[i]){ rest++; spin = Math.max(spin, d); } if(!sim.still[i] && down[i]) start = Math.max(start, d); was[i] = sim.yaw[i]; down[i] = sim.still[i]; } });
    expect(rest).toBeGreaterThan(200); expect(spin).toBe(0); expect(start).toBeLessThan(0.02); expect(view.inst.every(Number.isFinite)).toBe(true);
  });
  it('青麒麟几乎停住时不原地打转，贴壁转弯后游回活动区', () => {
    const slow = [];
    let returns = 0;
    // 种子 2 在开阔水域减速，40 重现贴壁时航向跨过 ±π 的转弯。
    for(const rngSeed of [2, 40]){
      const w = tank({ mandarin:2 }, { rngSeed }), { sim, view, spec } = w.schools[0];
      const { lim } = view, turns = sim.pos.map((_,i)=>({ yaw:sim.yaw[i], arc:0, avoiding:false }));
      run(w, 60, (_,f)=>{
        for(let i=0;i<spec.count;i++){
          const turn = turns[i], d = turnAngle(sim.yaw[i]-turn.yaw), { x, z } = sim.pos[i];
          turn.yaw = sim.yaw[i];
          const low = f>60 && !sim.still[i] && sim.vel[i].length()<spec.L*0.1;
          const inside = Math.abs(x)<=lim.x && Math.abs(z)<=lim.z;
          if(low && !inside && view.veer[i]){
            turn.avoiding = true;
            expect(d/DT, '低速避墙超出巡游转速').toBeLessThanOrEqual(spec.turn*LOOK.max);
          } else if(low) slow.push(d/DT);

          // 连续低速时最多掉头半圈。避墙时即使提速也要追踪到游回活动区。
          if(!low && !turn.avoiding){ turn.arc = 0; continue; }
          turn.arc += d;
          expect(turn.arc, '累计转角超过半圈').toBeLessThanOrEqual(Math.PI);
          if(turn.avoiding && inside){
            turn.avoiding = false;
            returns++;
          }
        }
      });
      expect(turns.some(t=>t.avoiding), '避墙后仍未游回活动区').toBe(false);
    }
    expect(returns, '没有采到低速避墙').toBeGreaterThan(0);
    expect(slow.length, '普通低速样本不足').toBeGreaterThan(30);
    slow.sort((a,b)=>a-b);
    expect(slow[Math.floor(slow.length*0.95)], '普通低速转向 P95').toBeLessThan(1.2);
  });
});
