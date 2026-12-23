/* 舵：平常巡游时，鱼怎么把受到的推力变成转弯
 * 共用的 FishSim 把分离、聚拢、边界这些力直接加到速度上，头再去追速度的方向。桌面版的鱼游得慢，同样的力 0.1 秒就能把速度掰反，
 * 头跟着左右甩：一群鱼到了玻璃前、两条鱼迎面碰上时最明显。
 * 这里换成真鱼的走法：身子只能沿着头的方向走，推力只决定往哪边转、转多快；转得有上限，起转和收转都要时间；小幅让位靠胸鳍横移，不扭头。
 * 另外提前看路：快到边、快碰上时早早缓缓拐开，一旦选定往哪边拐就拐到底。只算下一步的速度，整鱼碰撞照旧兜底 */
import { MathUtils, Vector3 } from 'three';

const { clamp } = MathUtils;
/** 看多远：到边的秒数、两鱼相遇的秒数；横移每秒最多几个体长、多快停住；平常转弯最快用到转向上限的几成 */
export const LOOK = { wall:1.3, meet:1.4, slip:0.22, still:3.5, max:0.72 };
/** 起转、收转要多久（秒）：小鱼灵活，大鱼沉 @param {number} L */
export const lag = L => clamp(0.22+0.52*L, 0.26, 0.55);

/** 一步转向。rate 是正在转的角速度，返回新的角速度
 * @param {number} rate @param {number} lat 横着推身子的加速度，正 = 往航向角增大的一侧 @param {number} back 正对着身子往回顶的加速度 @param {number} ref 参考速度，越快越难掰。共用模拟的力是按最高速配的，慢游时也拿最高速折算，不然头会来回摆 @param {number} side 顶住时往哪边转 @param {number} max 最快转多快 @param {number} tau @param {number} dt */
export function turn(rate, lat, back, ref, side, max, tau, dt){
  // 正面顶着的时候横向分量很小，正负会来回跳：改按选定的一侧转
  const ask = lat+side*Math.max(0, back-Math.abs(lat))*0.6;
  return rate+(max*Math.tanh(ask/(ref*max))-rate)*(1-Math.exp(-dt/tau));
}

/** 前面快到边了没有：→ 0–1 的急迫程度，朝里的方向写进 out（水平，单位长）
 * @param {Vector3} p @param {Vector3} v @param {{ x:number, z:number }} lim @param {number} L @param {(x:number,z:number)=>number} ground @param {number} ceil 鱼心最高能到哪 @param {number} need 最少要多深的水 @param {Vector3} out */
export function shore(p, v, lim, L, ground, ceil, need, out){
  const x = p.x+v.x*LOOK.wall, z = p.z+v.z*LOOK.wall, ox = Math.max(0, Math.abs(x)-lim.x), oz = Math.max(0, Math.abs(z)-lim.z);
  out.set(-Math.sign(x)*ox, 0, -Math.sign(z)*oz); let far = Math.hypot(ox, oz)/(L*0.9);
  // 池塘的岸是斜坡：前面的水浅到游不过去，也算到边
  const thin = need-(ceil-ground(clamp(x,-lim.x,lim.x), clamp(z,-lim.z,lim.z)));
  if(thin>0){ const e = 0.06, gx = ground(x+e,z)-ground(x-e,z), gz = ground(x,z+e)-ground(x,z-e), l = Math.hypot(gx,gz); if(l>1e-5){ const k = Math.min(1, thin/need); out.x -= gx/l*k*L; out.z -= gz/l*k*L; far = Math.max(far, k); } }
  const l = Math.hypot(out.x, out.z); if(l<1e-6) return 0; out.divideScalar(l); return clamp(far, 0, 1);
}

const r = new Vector3(), w = new Vector3();
/** 给同缸的鱼让位：太近时从零渐渐加大的推力，加上按两条鱼的去向预判的避让。加速度累加进 acc
 * @param {{ p:Vector3, v:Vector3, h:Vector3, L:number, key:any }} a @param {{ p:Vector3, v:Vector3, L:number, key:any }} b @param {number} gain 一个体长每秒平方的倍数 @param {Vector3} acc */
export function yieldTo(a, b, gain, acc){
  if(b.L<a.L*0.7 && a.key!==b.key) return;                                   // 大鱼不给小鱼让路
  const own = a.key===b.key, room = own ? Math.max(0.235, 1.28*a.L) : Math.max(0.22, 0.52*(a.L+b.L)); r.subVectors(a.p, b.p); const d = r.length();
  if(d<room && d>1e-5){ const k = 1-d/room; acc.addScaledVector(r, gain*a.L*k*(1+k)/d); }
  if(d>room*4) return;
  w.subVectors(a.v, b.v); const s2 = w.lengthSq(); if(s2<1e-6) return; const t = -r.dot(w)/s2; if(t<=0 || t>LOOK.meet) return;
  r.addScaledVector(w, t); const safe = 0.45*(a.L+b.L), miss = r.length(); if(miss>=safe) return;
  // 正对着来的都往自己右手边让，不会同时往一边躲
  if(miss<safe*0.25) r.set(-a.h.z, 0, a.h.x).multiplyScalar(safe*0.25); r.y *= 0.5; const l = r.length(); if(l<1e-6) return;
  acc.addScaledVector(r, gain*a.L*0.8*(1-miss/safe)*(1-t/LOOK.meet)/l);
}
