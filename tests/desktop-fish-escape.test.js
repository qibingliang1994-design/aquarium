import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { clearance, poseShape } from '../desktop/src/fish/body.js';
import { FishState } from '../desktop/src/fish/world.js';

const dt = 1/60;
function fish(z=0){
  // 头尾各一球，初始沿 +Z。活动区比玻璃窄，鱼心能先碰到 FishSim 的限位。
  const shape = { n:2, s:[0,0,-0.14,0.04, 0,0,0.14,0.04], R:0.18, body:[1,1] };
  const spec = { count:1, L:0.36, minSpeed:0.09, maxSpeed:0.3, turn:3 };
  const view = new FishState(spec, shape, { k:1 });
  view.space = { half:{ x:1, z:1 }, top:2, ground:()=>0, field:{ count:0, dist:()=>10 } };
  const p = new Vector3(0,1,z), v = new Vector3(0,0,0.2);
  const sim = { pos:[p], vel:[v], growth:[1], smv:[new Vector3(0,0,1)], yaw:[0], bank:[0],
    still:[0], biteT:[0], lim:{ x:0.44, z:0.44 }, yCeil:1.85 };
  view.ok[0] = 1;
  view.orient(sim, 0, 0);
  view.write(sim, 0, 1);
  const step = ()=>view.fish(sim, 0, dt, { time:0, excite:0 });
  return { view, sim, p, v, step };
}

describe('整鱼受阻时的恢复', () => {
  it('窄缝内平移不能消解头尾两侧相撞，仍可保持向前游动', () => {
    const { view, sim, p, step } = fish();
    view.space.half.x = 0.041;
    sim.smv[0].applyAxisAngle(new Vector3(0,1,0), 0.1);
    sim.yaw[0] = 0.1;
    p.z += 0.2*dt;
    step();
    expect(view.stat.frozen).toBe(0);
    expect(p.z).toBeGreaterThan(0);
    const q = new Quaternion().fromArray(view.inst, 4);
    const pose = poseShape(view.shape, q, 1, 0, 0, 0);
    expect(clearance(view.space, view.shape, pose, p).glass).toBeGreaterThan(0);
    expect(sim.yaw[0]).toBeCloseTo(Math.atan2(sim.smv[0].x, sim.smv[0].z));
  });

  it('鱼心持续被活动边界钳住时消去顶墙速度，短时受阻不干涉', () => {
    const { v, step } = fish(0.5);
    for(let j=0;j<3;j++) step();
    expect(v.z).toBe(0.2);
    for(let j=0;j<12;j++) step();
    expect(Math.abs(v.z)).toBeLessThan(0.01);
  });

  it('自由游动、停栖、上浮换气和贴壁各自保留速度', () => {
    for(const kind of ['free','still','breath','cling']){
      const { p, v, sim, step } = fish(kind==='free' ? 0 : 0.5);
      if(kind==='still') sim.still[0] = 1;
      if(kind==='breath') sim.breath = [{ mode:1 }];
      if(kind==='cling') sim.cling = [{ mode:1, w:1, a:p.clone(), f:new Vector3(0,0,1), n:new Vector3(0,1,0) }];
      for(let j=0;j<20;j++){
        if(kind==='free') p.addScaledVector(v,dt);
        step();
      }
      expect(v.toArray()).toEqual([0,0,0.2]);
    }
  });
});
