/* 巡游的节奏：一群鱼有时散开慢慢晃，有时一起往前赶，不会从头到尾一个速度
 * 往前赶的时候有个去处，不然整群会一直窝在缸的一角
 * 共用的 FishSim 只有加速、没有水的阻力，小鱼会一直顶着最高速游。这里给每条鱼一个随时间起伏的目标速度，沿身轴往上带或往下收
 * 目标只由时间和编号算出，不留状态、不占用模拟的随机序列，回放一致。受惊、追食、换气、钻洞和趴停时都不管 */
import { MathUtils, Vector3 } from 'three';

const side = new Vector3();
const hash = n => { const v = Math.sin(n*127.1+311.7)*43758.5453; return v-Math.floor(v); };
/** 0–1 之间平滑起伏的噪声 @param {number} t @param {number} seed */
export function drift(t, seed){ const k = Math.floor(t), f = t-k, w = f*f*(3-2*f); return MathUtils.lerp(hash(k+seed*57.31), hash(k+1+seed*57.31), w); }

/** 赶路的劲头，0 = 散开慢游，1 = 正往前赶
 * @param {any} C @param {number} seed @param {number} i @param {number} t */
export function eager(C, seed, i, t){
  const late = hash(i+seed*13.7)*0.7;                             // 有的先动有的后动，起步像波一样传过去
  return MathUtils.smoothstep(MathUtils.lerp(drift((t-late)/C.every, seed), drift(t/C.every, seed+i*3.17+1.9), C.own), 0.38, 0.72);
}
/** 第 k 趟要去哪。群里一起走的共用一个地方，自己拿主意的各去各的；落在石头、水草里的换一个，都不行就留在原地。
 * 底栖鱼只在附近挑：它贴着底走，远处多半隔着石头和草丛
 * @param {any} C @param {number} seed @param {number} i @param {number} k @param {any} spec @param {{ x:number, z:number }} lim @param {any} space @param {number} room 离硬景至少多远 @param {Vector3} from 现在的位置 @param {Vector3} out */
export function venue(C, seed, i, k, spec, lim, space, room, from, out){
  const who = C.own>=0.5 ? i*7.3+1 : 0, [y0,y1] = spec.band;
  for(let n=0;n<16;n++){
    const h = seed+who+k*17.9+n*5.3;
    if(spec.hug!=null) out.set(MathUtils.clamp(from.x+(hash(h)*2-1)*1.1,-lim.x*0.95,lim.x*0.95), 0, MathUtils.clamp(from.z+(hash(h+0.37)*2-1)*0.7,-lim.z*0.95,lim.z*0.95));
    else out.set((hash(h)*2-1)*lim.x*0.88, 0, (hash(h+0.37)*2-1)*lim.z*0.7);
    const low = space.ground(out.x,out.z);
    out.y = spec.hug!=null ? low+spec.H*0.95 : Math.max(low+spec.H*1.2, y0+(y1-y0)*hash(h+0.71));
    if(!space.field.count || space.field.dist(out.x,out.y,out.z)>room) return out;
  }
  return out.copy(from);
}
/** 大水面的巡游路线：几小群各从路线上不同的地方出发，其中一群反着走。到了一站再去下一站，不看时间，游得慢也不会抄近路全挤到中间
 * @param {number[][]} tour 一圈站点 [x, z] @param {number} seed @param {number} i @param {number} k 走到第几站 @param {any} spec @param {any} space @param {Vector3} out @param {number} [wide] 离站点最多散开多远 */
export function leg(tour, seed, i, k, spec, space, out, wide=0.75){
  const g = i%3, n = tour.length, at = tour[((Math.floor(g*n/3)+(g===1 ? -k : k))%n+n)%n], h = seed+i*7.3+k*17.9, a = hash(h)*Math.PI*2, r = Math.sqrt(hash(h+0.37))*wide, [y0,y1] = spec.band;
  out.set(at[0]+Math.cos(a)*r, 0, at[1]+Math.sin(a)*r); out.y = Math.max(space.ground(out.x,out.z)+spec.H*1.2, y0+(y1-y0)*hash(h+0.71)); return out;
}

/** @typedef {{ tour:number[][], groups:number, long:number, wide:number }} Rank 顶流排队：分几群，每群各绕各的站点；队伍顺着水流的半长和横着的半宽 */
const lane = new Vector3(), way = new Vector3();
/** 顶流排队的位次：同一群共用一站，每条鱼有固定的位子，铺满一块顺着水流弯过去的长条，不会挤成一团
 * @param {Rank} R @param {number} seed @param {number} i @param {number} k 走到第几站 @param {number} count 这种鱼共几条 @param {any} spec @param {any} space @param {Vector3} out @param {number} [tight] 队伍收紧到几成 */
export function rank(R, seed, i, k, count, spec, space, out, tight=1){
  const g = i%R.groups, j = Math.floor(i/R.groups), m = Math.ceil((count-g)/R.groups), n = R.tour.length, at = R.tour[((Math.floor(g*n/R.groups)+k)%n+n)%n];
  const u = ((j*0.618+0.31)%1*2-1)*R.long*tight, w = ((j+0.5)/m*2-1)*R.wide*tight, [y0,y1] = spec.band; lane.set(at[0], space.top-0.3, at[1]); way.set(1,0,0);
  for(let s=0;s<=8;s++){ space.flow(lane, out); const l = Math.hypot(out.x, out.z); if(l>1e-3) way.set(out.x/l, 0, out.z/l); if(s<8) lane.addScaledVector(way, u/8); }
  out.set(lane.x-way.z*w, 0, lane.z+way.x*w); const low = space.ground(out.x,out.z); out.y = Math.max(low+spec.H*1.2, y0+(y1-y0)*hash(seed+i*7.3)); return out;
}

/** 有水流时在第 k 站停多久（秒）：同一小群差不多一起走，几条先走几条后走 @param {number} seed @param {number} i @param {number} k @param {Rank} [R] */
export function stay(seed, i, k, R){ return R ? 16+18*hash(seed+(i%R.groups)*5.1+k*3.3)+2.5*hash(i*3.7+k) : 7+13*hash(seed+(i%3)*5.1+k*3.3)+4*hash(i*3.7+k); }
/** 离这条鱼最近的站是它路线上的第几站（和 leg、rank 用同一套编号） @param {number[][]} tour @param {number} i @param {Vector3} p @param {Rank} [R] */
export function nearest(tour, i, p, R){
  const g = i%(R?.groups ?? 3), n = tour.length, from = Math.floor(g*n/(R?.groups ?? 3)); let best = 0, d = Infinity; tour.forEach(([x,z],k)=>{ const q = Math.hypot(x-p.x, z-p.z); if(q<d){ d = q; best = k; } });
  return (((g===1 && !R ? from-best : best-from)%n)+n)%n;
}

/** 这条鱼此刻想游多快（全长每秒）
 * @param {{ slow:number, fast:number, every:number, own:number }} C slow / fast 散开时和赶路时的速度；every 多少秒换一次主意；own 自己拿主意的成分，0 = 全听群里的；drag 收速多快
 * @param {number} seed 鱼种 @param {number} i @param {number} t */
export function pace(C, seed, i, t){
  return MathUtils.lerp(C.slow, C.fast, eager(C, seed, i, t))*(0.86+0.28*hash(i*2.3+seed));
}

/** 滑行时速度按 e 指数往下掉的时间常数（秒），实测约 0.8，见 plan */
export const GLIDE = 0.8;
/** 小型灯鱼的一轮“摆一两下、滑一段”。提速靠多摆、少滑，不靠越摆越快
 * 依据：红鼻剪刀在缸里自由游动，两次摆尾平均隔 0.5 秒，多数在 0.2–1 秒，摆尾时猛地加速，随后按 0.8 秒的时间常数减速，游得慢时滑得更久（Calovi 等 2018，arXiv 1703.03801）；
 * 摆尾频率不随速度变，游得越快摆尾占的时间越长（Li 等 2021，arXiv 2002.09176）。实测摆尾 5–10 Hz，这里取低一些，60 帧下才看得清
 * @param {{ hz:number, beats:number[], glide:number[] }} P hz 摆尾频率；beats / glide 慢游与快游时一轮摆几下、滑多久（秒） @param {number} want 想要的平均速度（全长每秒） @param {number} r1 @param {number} r2 0–1 的随机数
 * @returns {{ burst:number, glide:number, gain:number }} gain = 摆完那一刻的速度是平均速度的几倍 */
export function plan(P, want, r1, r2){
  const w = MathUtils.smoothstep(want, 0.6, 2.4), burst = MathUtils.lerp(P.beats[0], P.beats[1], w)*(0.8+0.4*r1)/P.hz;
  const glide = MathUtils.lerp(P.glide[0], P.glide[1], w)*(0.55+0.5*r2+0.9*r2**4);            // 多数偏短，偶尔滑很久
  return { burst, glide, gain:Math.min(2, glide/(GLIDE*(1-Math.exp(-glide/GLIDE)))) };
}

/** 侧漂很快被水挡住，速度方向贴着身轴走，不会被一点推力带着乱转 @param {any} C @param {Vector3} v @param {Vector3} h @param {number} dt */
export function keel(C, v, h, dt){
  side.set(h.z,0,-h.x); const l = side.length(); if(l>1e-4){ side.divideScalar(l); v.addScaledVector(side, -v.dot(side)*(1-Math.exp(-dt*(C.keel ?? 1.2)))); }
}
/** @param {any} C MOVE 里的 cruise @param {Vector3} v 速度，原地改 @param {Vector3} h 身轴朝向 @param {number} want 目标速度（场景单位每秒） @param {number} dt */
export function settlePace(C, v, h, want, dt){
  keel(C, v, h, dt);
  const s = v.length(); if(s<1e-6) return;
  if(s>want) v.multiplyScalar(1-(1-want/s)*(1-Math.exp(-dt*(C.drag ?? 1.8))));
  else v.addScaledVector(h, (want-s)*(1-Math.exp(-dt*1.2)));
}
