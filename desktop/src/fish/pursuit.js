/* 追食：给每条想吃的鱼定目标和下一步的速度。只改速度，转身快慢、避障和碰撞仍由原来的模拟管
 * 共用的 FishSim 只把鱼往最近的饵料拉，不管转不转得过来：小鱼全速冲过头，绕着饵料打转，十秒里六成时间背对着它。
 * 这里按吻端而不是鱼心对准，背对时先慢下来转身，靠近再收速。 */
import { MathUtils, Vector3 } from 'three';

const nose = new Vector3(), face = new Vector3(), dir = new Vector3(), way = new Vector3();
/** 底栖鱼也吃沉到底的，其余只追到水层下缘再低一点 @param {any} spec */
export const reachLow = spec => spec.hug!=null ? -Infinity : spec.band[0]-0.05;

/** 这种鱼眼里的饵料。青麒麟不碰人工饲料，照常在砂面啄食；底栖鱼守在底下，等饵料落到离底两个半体长以内才去，不追到半空
 * 沉底片六秒足够落到底，那时还悬着的是搁在沉木、石头上了，也去吃
 * @param {any} spec @param {any[]} pellets @param {(x:number,z:number)=>number} ground */
export function edible(spec, pellets, ground){
  if(!pellets.length || spec.hug==null) return pellets;
  return spec.id==='mandarin' ? [] : pellets.filter(({ p, bottom, age })=>p.y-ground(p.x,p.z)<spec.L*2.5 || (bottom && age>6));
}

/** 挑目标：近的优先，正前方的占便宜，已经有同伴去的往后排，一撮食就散开吃而不是挤成一团
 * @param {Vector3} at @param {Vector3} ahead @param {any[]} pellets @param {any} spec @param {Map<any,number>} taken */
export function choose(at, ahead, pellets, spec, taken){
  const low = reachLow(spec), bottom = spec.hug!=null; let best = null, cost = spec.senseR;
  for(const p of pellets){
    if(p.eaten || p.p.y<low || (p.bottom && !bottom)) continue;
    const d = way.subVectors(p.p, at).length(); if(d>=spec.senseR) continue;
    const c = d*(1.25-0.25*way.dot(ahead)/Math.max(d,1e-4))*(1+0.45*(taken.get(p) ?? 0));
    if(c<cost){ cost = c; best = p; }
  }
  return best;
}

/** @param {any} view FishState @param {any} sim FishSim @param {any} ctx @param {number} dt */
export function pursue(view, sim, ctx, dt){
  const spec = view.spec, taken = new Map();
  for(let i=0;i<spec.count;i++){
    if(sim.gulpCool[i]>0 || sim.still[i] || sim.rest?.[i]?.on || sim.cling?.[i]?.mode || sim.breath?.[i]?.mode || sim.thread[i]?.mode || !view.ok[i] || view.press[i]>0.1) continue;
    view.facing(sim, i, face); view.mouth(sim, i, face, nose);
    const p = choose(nose, face, ctx.pellets, spec, taken); if(!p) continue;
    taken.set(p, (taken.get(p) ?? 0)+1);
    const d = dir.subVectors(p.p, nose).length(); if(d<1e-4) continue; dir.divideScalar(d);
    // 正对着就全速，侧着、背着先慢下来，转弯半径跟着变小；最后一个体长按距离收速，不冲过头
    const c = MathUtils.clamp(dir.dot(face), 0, 1), run = spec.maxSpeed*(0.3+0.7*c*c), v = Math.min(run, spec.minSpeed*0.8+d*6);
    sim.vel[i].lerp(dir.multiplyScalar(v), 1-Math.exp(-dt*12));
  }
}
