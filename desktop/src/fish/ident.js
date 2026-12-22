/* 点鱼：水里的射线碰到了哪一条。视线已经按折射折进水里（pick.js 的 waterRay），点到的就是眼睛看见的那条 */
import { Vector3 } from 'three';

const o = new Vector3(), d = new Vector3(), a = new Vector3(), w = new Vector3();
/** 射线与一段体轴最近处的距离，和沿射线走了多远 @param {Vector3} o @param {Vector3} d 单位向量 @param {Vector3} a 体轴起点 @param {Vector3} u 体轴向量 */
function gap(o, d, a, u){
  w.subVectors(o, a); const uu = u.dot(u), ud = u.dot(d), uw = u.dot(w), dw = d.dot(w), k = uu-ud*ud;
  const s = Math.max(0, Math.min(1, k>1e-9 ? (uw-ud*dw)/k : 0)), t = Math.max(0, s*ud-dw);
  return { t, r:w.addScaledVector(d, t).addScaledVector(u, -s).length() };
}
const axis = new Vector3();
/** @param {{ o:number[], d:number[] }} ray 水里的射线 @param {any[]} schools @param {{ dist:(x:number,y:number,z:number)=>number, count:number }} [field] 硬景距离场，挡在石头后面的点不到
 * @returns {{ school:any, i:number, t:number }|null} */
export function pickFish(ray, schools, field){
  o.fromArray(ray.o); d.fromArray(ray.d).normalize(); let best = null;
  for(const school of schools){
    const { spec, sim } = school;
    for(let i=0;i<spec.count;i++){
      const L = spec.L*sim.growth[i], h = sim.smv[i]; axis.copy(h).multiplyScalar(L*0.7); a.copy(sim.pos[i]).addScaledVector(h, -L*0.35);
      const { t, r } = gap(o, d, a, axis);
      if(r<Math.max(spec.H*sim.growth[i]*0.5, 0.025)+0.012 && (!best || t<best.t)) best = { school, i, t };       // 小鱼放宽一点，不用瞄得很准
    }
  }
  if(best && field?.count) for(let t=0.02;t<best.t-0.03;){ const g = field.dist(o.x+d.x*t, o.y+d.y*t, o.z+d.z*t); if(g<-0.002) return null; t += Math.max(0.012, g*0.9); }
  return best;
}
