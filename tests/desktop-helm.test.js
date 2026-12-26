import { describe, expect, it } from 'vitest';
import { BoxGeometry, BufferAttribute, Matrix4, SphereGeometry, Vector3 } from 'three';
import { photoShape, lagOf, pack, phaseOf, spineAt } from '../desktop/src/fish/body.js';
import { LOOK, lag, shore, turn, yieldTo } from '../desktop/src/fish/helm.js';
import { speciesOf } from '../desktop/src/fish/species.js';
import { plan } from '../desktop/src/fish/tempo.js';
import { createWorld } from '../desktop/src/fish/world.js';

const swim = { snout:0.5, length:1, freq:3.9, lambda:1.04, amp:0.59, env:[0.013,-0.055,0.155] }, DT = 1/60;
const fish = () => { const g = new SphereGeometry(0.5, 32, 20).scale(1, 0.3, 0.16); g.setAttribute('_fin', new BufferAttribute(new Float32Array(g.attributes.position.count*3), 3)); return g; };
const rocks = [[-0.9,0.45,0,0.5,0.6,0.5],[0.8,0.4,-0.2,0.4,0.45,0.4]].map(([x,y,z,a,b,c])=>({ geometry:new BoxGeometry(a,b,c), matrix:new Matrix4().makeTranslation(x,y,z) }));
const tank = (fishes, solids=[]) => createWorld(Object.entries(fishes).map(([id,count])=>{ const geometry = fish(), spec = { ...speciesOf(id), count, slice:true }, own = { ...swim, ...spec.wave }; return { spec, meta:{ studio:true }, geometry, swim:own, shape:photoShape(geometry, own), k:spec.L }; }), { ground:()=>0.2, rngSeed:40, solids });
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/** 每条每分钟摇几次头：一秒内左摆右摆各 8° 以上（与 habit.py 同一口径），和转向加速度九五位（度/秒²） */
function shake(w, sec){
  let t = 0; for(let f=0;f<480;f++) w.step(DT, t += DT);
  const all = w.schools.flatMap(s=>s.pos.map((_,i)=>({ s, i, yaw:s.sim.yaw[i], ang:0, far:0, sign:0, at:-99, rate:0 }))), jerk = []; let n = 0;
  for(let f=0;f<sec*60;f++){ w.step(DT, t += DT); for(const q of all){
    const { sim } = q.s, yaw = sim.yaw[q.i]; q.ang += wrap(yaw-q.yaw); q.yaw = yaw; const back = q.ang-q.far;
    if(q.sign*back>0 || !q.sign){ q.far = q.ang; q.sign ||= Math.sign(back); } else if(Math.abs(back)>0.14){ if(f-q.at<60) n++; q.at = f; q.sign = Math.sign(back); q.far = q.ang; }
    if(f%6===0){ jerk.push(Math.abs(sim.yawRate[q.i]-q.rate)*573); q.rate = sim.yawRate[q.i]; }
  } }
  jerk.sort((a,b)=>a-b); return { shake:n/all.length/sec*60, jerk:jerk[Math.floor(jerk.length*0.95)] };
}

describe('转向', () => {
  it('起转要时间，转得有上限，推力换边也不会当场掰反', () => {
    const tau = lag(0.13); let w = turn(0, 5, 0, 0.47, 1, 2.3, tau, DT); expect(w).toBeGreaterThan(0); expect(w).toBeLessThan(0.2);
    for(let i=0;i<120;i++) w = turn(w, 5, 0, 0.47, 1, 2.3, tau, DT); expect(w).toBeGreaterThan(2.2); expect(w).toBeLessThanOrEqual(2.3);
    let f = 0; while(w>0){ w = turn(w, -5, 0, 0.47, 1, 2.3, tau, DT); f++; } expect(f*DT).toBeGreaterThan(0.12);
    expect(lag(0.5)).toBeGreaterThan(lag(0.12));
  });
  it('正面顶住时按选定的一侧转，不随横向分量的正负来回跳', () => {
    for(const side of [1,-1]){ let w = 0; for(let i=0;i<60;i++){ w = turn(w, i%2 ? 0.05 : -0.05, 0.6, 0.47, side, 2.3, 0.28, DT); expect(w*side).toBeGreaterThanOrEqual(0); } expect(w*side).toBeGreaterThan(0.4); }
  });
});

describe('看路', () => {
  const lim = { x:2, z:0.7 }, out = new Vector3(), flat = () => 0;
  it('快到边才提醒，越近越急，方向朝里', () => {
    const at = (x, vx) => shore(new Vector3(x,1,0), new Vector3(vx,0,0), lim, 0.13, flat, 1.8, 0.1, out);
    expect(at(0,0.3)).toBe(0); expect(at(1.9,-0.3)).toBe(0); const far = at(1.7,0.25), near = at(1.9,0.25); expect(far).toBeGreaterThan(0); expect(near).toBeGreaterThan(far); expect(out.x).toBe(-1);
  });
  it('池塘的岸：前面水太浅也算到边，往深处拐', () => {
    const bank = x => Math.max(0, x-1)*2; expect(shore(new Vector3(1.6,1.7,0), new Vector3(0.3,0,0), { x:4, z:4 }, 0.4, bank, 1.8, 0.2, out)).toBeGreaterThan(0.3); expect(out.x).toBeLessThan(-0.9);
  });
  it('迎面碰上时各往自己的右手边让，同向并游不管；大鱼不让小鱼', () => {
    const mk = (x, z, dir, key, L=0.2) => ({ p:new Vector3(x,1,z), v:new Vector3(dir*0.3,0,0), h:new Vector3(dir,0,0), L, key }), push = (a, b) => { const g = new Vector3(); yieldTo(a, b, 5, g); return g; };
    const a = mk(-0.3,0,1,1), b = mk(0.3,0,-1,2); expect(push(a,b).z).toBeGreaterThan(0); expect(push(b,a).z).toBeLessThan(0);
    expect(push(mk(0,0,1,1), mk(0.5,0.1,1,1)).length()).toBe(0); expect(push(mk(-0.3,0,1,1,0.4), mk(0.3,0,-1,2,0.1)).length()).toBe(0);
  });
});

describe('放进缸里', () => {
  it('群游鱼和底栖鱼都不再摇头，转弯不生硬', () => {
    const r = shake(tank({ cardinal:16, panda:5 }, rocks), 60); expect(r.shake).toBeLessThan(3); expect(r.jerk).toBeLessThan(250);   // 改之前是 12 次、1000 上下
  });
  it('大小混养、互相碰上时也一样，彼此不叠', () => {
    const w = tank({ chromis:10, ytang:2, clown:2 }, rocks), r = shake(w, 60); expect(r.shake).toBeLessThan(3); expect(r.jerk).toBeLessThan(250); expect(w.overlap().depth).toBeLessThan(1e-3);
  });
  it('到了边不贴着玻璃走，也不停在那里', () => {
    const w = tank({ rummy:14 }), s = w.schools[0], { lim } = s.view; let out = 0, n = 0, slow = 0, t = 0;
    for(let f=0;f<90*60;f++){ w.step(DT, t += DT); if(f<480) continue; for(let i=0;i<14;i++){ n++; const p = s.pos[i]; if(Math.abs(p.x)>lim.x+s.spec.L*0.7 || Math.abs(p.z)>lim.z+s.spec.L*0.7) out++; if(s.vel[i].length()<s.spec.L*0.2) slow++; } }
    expect(out/n).toBeLessThan(0.02); expect(slow/n).toBeLessThan(0.05); expect(LOOK.max).toBeLessThan(1);
  });
});

describe('一阵一阵地游', () => {
  const P = { hz:4.4, beats:[1,1.7], glide:[0.75,0.32] };
  it('游得快就多摆少滑，摆完的速度足够补上滑行时掉的', () => {
    const slow = plan(P, 0.5, 0.5, 0.5), fast = plan(P, 2.5, 0.5, 0.5);
    expect(fast.burst).toBeGreaterThan(slow.burst); expect(fast.glide).toBeLessThan(slow.glide); expect(slow.gain).toBeGreaterThan(fast.gain); expect(fast.gain).toBeGreaterThan(1);
  });
  it.each(['cardinal','rummy','harlequin','tanichthys'])('%s：不到一秒一轮，摆尾时提速，滑行时身子收直', id => {
    const w = tank({ [id]:10 }), s = w.schools[0], { view, sim } = s, up = [], down = [], still = []; let t = 0, on = 0, n = 0, rounds = 0;
    for(let f=0;f<480;f++) w.step(DT, t += DT);
    const r0 = Array.from(view.round), v0 = new Float32Array(10);
    for(let f=0;f<40*60;f++){ w.step(DT, t += DT); for(let i=0;i<10;i++){
      const v = sim.vel[i].length()/s.spec.L; if(view.pulsing[i]){ n++; if(view.stage[i]>0) on++; (view.stage[i]>0 ? up : down).push(v-v0[i]); if(view.stage[i]<0 && view.stage[i]>-0.05) still.push(view.gait.amp[i]); } v0[i] = v;
    } }
    const mean = a => a.reduce((x,y)=>x+y,0)/a.length; for(let i=0;i<10;i++) rounds += view.round[i]-r0[i];
    expect(n/(40*60*10)).toBeGreaterThan(0.6); expect(n*DT/rounds).toBeGreaterThan(0.4); expect(n*DT/rounds).toBeLessThan(1.1);
    expect(mean(still)).toBeLessThan(0.15); expect(mean(up)).toBeGreaterThan(0.01); expect(mean(down)).toBeLessThan(0); expect(on/n).toBeGreaterThan(0.2); expect(on/n).toBeLessThan(0.6);
    expect(tank({ ytang:4 }).schools[0].view.pulses(false)).toBe(false);
  });
});
describe('转弯时弯曲从身体中段传到尾巴', () => {
  const G = { snout:0.5, len:1, lam:0.95, amp:0.6, env:[0.018,-0.057,0.144], hinge:[0.15,0.46,0.46,0.8] };
  // 体轴上 u 处的朝向（0 = 吻端，1 = 尾尖），不摆尾
  const at = (cyc, bend, u, g=G) => { const l = spineAt(g, g.snout-u*g.len, cyc, 0, bend); return Math.atan2(l.s, l.c); };
  it('相位的整数部分存尾段晚弯的量，不影响摆尾波形', () => {
    for(const lag of [-1.7,-0.2,0,0.4,1.5]) for(const c of [0,0.25,0.999]){ const v = new Float32Array([pack(c,lag)])[0]; expect(phaseOf(v)).toBeCloseTo(c, 3); expect(lagOf(v)).toBeCloseTo(lag, 2); }
    const a = { ...spineAt(G, -0.4, 0.3, 1, 0) }, plain = { ...G, hinge:undefined }, b = { ...spineAt(plain, -0.4, 0.3, 1, 0) }, c = { ...spineAt(plain, -0.4, 7.3, 1, 0) };
    for(const k of ['x','z','c','s']){ expect(a[k]).toBeCloseTo(b[k], 9); expect(c[k]).toBeCloseTo(b[k], 6); }
  });
  it('头骨那一段不弯，尾段没跟上时只有前半弯', () => {
    expect(at(0,1,0)).toBeCloseTo(at(0,1,0.14), 6); expect(Math.abs(at(0,1,1)-at(0,1,0))).toBeGreaterThan(0.5);
    const late = pack(0,-1), front = Math.abs(at(late,1,0.5)-at(late,1,0.05)), rear = Math.abs(at(late,1,0.98)-at(late,1,0.8)); expect(front).toBeGreaterThan(0.15); expect(rear).toBeLessThan(0.02);
  });
  it.each(['cardinal','koi'])('%s：身子先弯，头跟着转，尾巴最后', id => {
    const w = tank({ [id]:6 }), s = w.schools[0], a = s.view.inst, H = s.view.shape.gait, yaw = [], fore = [], aft = []; let t = 0;
    expect(H.hinge).toBeDefined();
    for(let f=0;f<50*60;f++){ w.step(DT, t += DT); if(f<300) continue; for(let i=0;i<6;i++){ const o = i*32; yaw.push(-s.sim.yawRate[i]); fore.push(a[o+10]); aft.push(a[o+10]+lagOf(a[o+8])/H.len); } }
    const late = x => { let best = -1, at = 0; for(let d=-20;d<=30;d++){ let c = 0, n = 0; for(let k=240;k<yaw.length-240;k++){ c += x[k+d*6]*yaw[k]; n += x[k+d*6]**2; } c /= Math.sqrt(n); if(c>best){ best = c; at = d; } } return at; };
    const f = late(fore), b = late(aft); expect(f).toBeLessThanOrEqual(3); expect(b).toBeGreaterThanOrEqual(f+3);
  });
});
