import { describe, it, expect } from 'vitest';
import { BoxGeometry, CylinderGeometry, Matrix4, Quaternion, Vector3 } from 'three';
import { DISC, disc, nested } from '../desktop/src/fish/field.js';
import { poseShape } from '../desktop/src/fish/body.js';
import { createWorld, heightMap, STRIDE } from '../desktop/src/fish/world.js';
import { createTerrain } from '../desktop/src/terrain.js';
import { groundY } from '../src/scene/ground.js';
import { bedY } from '../desktop/src/layout.js';
import { deriveBounds } from '../src/scenes/tank-bounds.js';
import { fake, full, hardscape, kindOf, place, referee, run, ZERO } from './fixtures/fish-world.js';

describe('桌面端鱼群：编辑、洞与缸型', () => {
  const q = new Quaternion(), rock = fake('stone')[0], few = () => ['tetra','gold','cory'].map(id=>kindOf(id, 4));
  it('石头压到鱼身上：不瞬移，几秒内自己游出来，之后恢复零穿模；避障球数组原地更新', async () => {
    const a = [{ geometry:rock, matrix:place([-1.2,0.5,0], [0,0,0], 0.5) }], world = createWorld(few(), { ground:bedY, solids:a, rngSeed:5 }), balls = world.obstacles; run(world, 120, null);
    const p = world.schools[1].pos[0], b = [{ geometry:rock, matrix:place([p.x, p.y, p.z], [0,0.5,0], 0.5) }]; expect(await world.rebuild(b)).toBe(true); expect(world.obstacles).toBe(balls); expect(world.schools.some(s=>s.view.ok.includes(0))).toBe(true);
    // 同一份独立三角网格应先查出压身，再确认鱼游出来了。
    const far = referee(b), out = run(world, 300, far);
    expect(out.bad.solid).toBeGreaterThan(50);
    expect(out.leap).toBeLessThan(2);
    expect(world.schools.every(s=>!s.view.ok.slice(0,s.spec.count).includes(0))).toBe(true);
    expect(run(world, 600, far).bad).toEqual(ZERO);
  }, 60000);
  it('挪石之后床面高度图原地更新：只重算变了的块，结果与整张重采样一致', () => {
    const def = /** @type {any} */ ({ rocks:[{ x:-0.8, z:0.1, r:0.5 },{ x:1.2, z:-0.2, r:0.3 }], bed:{ path:()=>0, height:(x,z)=>0.2+0.05*Math.sin(x*2)-0.06*z } }), t = createTerrain(def), half = { x:2.265, z:0.865 }, f = heightMap(t.bedY, half), old = f(-0.8,0.56); expect(f.refresh()).toBe(0);
    def.rocks[0].x = 0.4; const n = f.refresh(), whole = heightMap(t.bedY, half); expect(n).toBeGreaterThan(0); expect(n).toBeLessThan(91*35*0.75); expect(Math.abs(f(-0.8,0.56)-old)).toBeGreaterThan(0.01);
    let worst = 0; for(let i=0;i<20000;i++){ const x = (i*0.7548777%1*2-1)*half.x, z = (i*0.5698403%1*2-1)*half.z; worst = Math.max(worst, Math.abs(f(x,z)-whole(x,z))); } expect(worst).toBeLessThan(1e-5);
  });
  it('挪石之后鱼按新堆沙走：模拟、碰撞、坡度都换成新床面，不进砂', async () => {
    const def = /** @type {any} */ ({ rocks:[{ x:-1.2, z:0, r:0.9 }], bed:{ mound:1.6, path:()=>0, height:()=>0.2 } }), t = createTerrain(def), world = createWorld([kindOf('cory',8), kindOf('gold',2)], { ground:t.bedY, rngSeed:6 }), P = [1.2,0.74], at = () => [groundY(...P), world.space.ground(...P), world.space.rise(P[0]+0.2,P[1])], a = at();
    def.rocks[0].x = 1.2; expect(Math.abs(t.bedY(...P)-a[0])).toBeGreaterThan(0.02); expect(await world.rebuild([])).toBe(true); const b = at(); expect(b[0]).toBeCloseTo(t.bedY(...P),3); expect(b[1]-b[0]).toBeCloseTo(a[1]-a[0],6); expect(b[2]).not.toBeCloseTo(a[2],2);
    for(let k=0;k<240;k++) world.step(1/60, 20+k/60); let sand = 0; for(let k=0;k<900;k++){ world.step(1/60, 24+k/60); for(const s of world.schools){ const I = s.view.inst, G = s.view.gait; for(let i=0;i<s.spec.count;i++){ const o = i*STRIDE, Q = poseShape(s.view.shape, q.set(I[o+4],I[o+5],I[o+6],I[o+7]), I[o+3], G ? I[o+8] : 0, G ? I[o+9] : 0, G ? I[o+10] : 0); for(let m=0;m<s.view.shape.n;m++) if(I[o+1]+Q[m*4+1]-Q[m*4+3]<t.bedY(I[o]+Q[m*4], I[o+2]+Q[m*4+2])-0.004) sand++; } } }
    expect(sand).toBe(0);
  }, 60000);
  it('礁拱：鱼会从洞里穿过去，不碰拱脚与拱顶', () => {
    const solids = [[-0.42,0.75,0.18,1.1],[0.42,0.75,0.18,1.1],[0,1.28,1.02,0.2]].map(([x,y,w,h])=>({ geometry:new BoxGeometry(w,h,0.3), matrix:new Matrix4().makeTranslation(x,y,0) })), hole = { c:new Vector3(0,0.82,0), n:new Vector3(0,0,1), w:0.66, h:0.72, len:0.15 };
    const world = createWorld([kindOf('gold',4), kindOf('tetra',8)], { ground:bedY, solids, passages:[hole], rngSeed:9 }); let through = 0;
    const r = run(world, full ? 3600 : 1200, referee(solids), { each:t=>{ for(const s of world.schools) s.sim.thread.forEach(T=>{ if(t%300===0 && !T.mode) T.t = 0; if(T.mode===2) through++; }); } });
    expect(r.bad).toEqual(ZERO); expect(through).toBeGreaterThan(60);
  }, 60000);
  it('大缸里受惊和换气时同样不越界', () => {
    const bounds = deriveBounds({ W:9, H:3, D:4, glass:0.05, waterY:2.6 });
    const kinds = ['tetra','betta','oto','scalare'].map(id=>kindOf(id, 2));
    const world = createWorld(kinds, { ground:bedY, solids:hardscape(fake), bounds, rngSeed:2 });
    const r = run(world, 1500, null, { bounds, env:t=>({ fear:t>300 && t<420 ? 1 : 0 }) });
    expect(r.bad).toEqual(ZERO);
  }, 60000);
  it('小丑鱼守着海葵：平时不离开，海葵挪走就跟过去，仍不穿模', async () => {
    const at = x => [{ geometry:rock, matrix:place([x,0.2,0.1], [0,0,0], 0.5) }], home = x => [{ c:new Vector3(x,0.62,0.1), r:0.3 }], world = createWorld([kindOf('clown',4), kindOf('ytang',2)], { ground:bedY, solids:at(-1.2), hosts:home(-1.2), rngSeed:4 });
    const near = (x, far) => { let n = 0, all = 0; const r = run(world, 1200, far, { each:t=>{ if(t>300) for(const p of world.schools.find(s=>s.spec.id==='clown').pos){ all++; if(Math.hypot(p.x-x, p.y-0.62, p.z-0.1)<0.75) n++; } } }); return { k:n/all, bad:r.bad }; };
    const a = near(-1.2, referee(at(-1.2))); expect(a.k).toBeGreaterThan(0.9); expect(a.bad).toEqual(ZERO);
    await world.rebuild(at(0.9), [], home(0.9)); run(world, 400, null); const b = near(0.9, referee(at(0.9))); expect(b.k).toBeGreaterThan(0.9); expect(b.bad).toEqual(ZERO);
  }, 60000);
  it('小丑鱼钻得进海葵触手、穿不过口盘；别的鱼照整丛绕开', () => {
    const bush = new CylinderGeometry(0.30,0.30,0.36,24,6).translate(0,0.18,0), matrix = place([0,0.6,0], [0,0,0], 1), low = disc(bush), solids = [{ geometry:bush, matrix, den:{ geometry:low } }], top = 0.96, deep = 0.36*(1-DISC);
    const world = createWorld([kindOf('clown',4), kindOf('tetra',8)], { ground:bedY, solids, hosts:[{ c:new Vector3(0,top,0), r:0.3, deep }], rngSeed:4 }), clown = world.schools.find(s=>s.spec.id==='clown'), rest = world.schools.find(s=>s.spec.id!=='clown'); let inside = 0, all = 0, other = 0;
    const r = run(world, 2400, referee(nested(solids)), { each:t=>{ if(t<300) return; const into = p => Math.hypot(p.x,p.z)<0.28 && p.y<top; for(const p of clown.pos){ all++; if(into(p)) inside++; } for(const p of rest.pos) if(into(p)) other++; } });
    expect(inside/all).toBeGreaterThan(0.3); expect(other).toBe(0); expect(r.bad).toEqual(ZERO);
  }, 60000);
  it('上一帧数据就是前一步的当前帧；暂停（dt = 0）时两者相等', () => {
    const world = createWorld(few(), { ground:bedY, rngSeed:3 }); world.step(1/60, 1); const a = world.schools[0].view.inst, cur = a.slice(0,16); world.step(1/60, 1+1/60); expect(Array.from(a.slice(16,32))).toEqual(Array.from(cur)); expect(Math.hypot(a[0]-a[16], a[2]-a[18])).toBeGreaterThan(1e-5);
    world.step(0, 1+1/60); for(let k=0;k<3;k++) expect(a[k]).toBeCloseTo(a[16+k], 5);
  });
});
