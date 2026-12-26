/* ================================================================
 * 鱼群世界（不碰渲染，Node 可跑）：FishSim + 步态 + 鱼体碰撞 → 逐实例数据
 * FishSim 每算完一条鱼立刻回调 FishState.fish：推进步态、摆姿态、从障碍里推出、改速度。画面用的就是检查过的那个姿态，
 * 推不出来就整条鱼退回上一帧的姿态（上一帧必然合法），所以「每帧零穿模」是归纳成立的，不靠概率
 *
 * 逐实例 32 个 float = 8 个 vec4：前 4 个是当前帧，后 4 个是上一帧（算运动向量）
 *   [0] 位置, 缩放   [1] 四元数   [2][3] 照片鱼 = (尾相位, 尾幅, 弯曲, 胸鳍张开)(划水相位, 划幅, 背鳍竖起, 腹鳍张开)
 *                                        锦鲤   = 三个片段的相位, 体色偏移 / 三个片段的权重, 0
 * ================================================================ */
import { MathUtils, Matrix4, Object3D, Quaternion, Vector3 } from 'three';
import { FishSim, biteEnvelope, BITE_DUR } from '../../../src/entities/fish/fish-sim.js';
import { createFishGrid, rebuildFishGrid, huntTarget } from '../../../src/entities/fish/steering.js';
import { DEFAULT_BOUNDS } from '../../../src/scenes/tank-bounds.js';
import { setGround } from '../../../src/scene/ground.js';
import { makeRng, seedRandom } from '../../../src/systems/random.js';
import { PhotoGait } from '../../../src/fish/photo-gait.js';
import { createField, missing, nested, prepare, prepareSync } from './field.js';
import { clearance, poseShape, resolve, spineAt, lagOf, pack, phaseOf } from './body.js';
import { sizes } from './species.js';
import { fitHull, pushSchoolPellet } from './pellet-contact.js';
import { fitCapsules, schoolContact } from './school-contact.js';
import { LOOK, lag, shore, turn, yieldTo } from './helm.js';
import { GLIDE, eager, keel, leg, nearest, pace, plan, rank, settlePace, stay, venue } from './tempo.js';
import { edible, pursue, reachLow } from './pursuit.js';
/** 底床颗粒高出高度场的厚度：鱼落在颗粒上，不是陷进去 */
const GRAIN = 0.010;

export const STRIDE = 32, HALF = 16;
const dummy = new Object3D(), ahead = new Vector3(), p0 = new Vector3(), side = new Vector3(), g = new Vector3(), dir = new Vector3(), heading = new Vector3(), mat = new Matrix4(), q1 = new Quaternion(), q2 = new Quaternion();
// 碰撞时的试转量，按物种每步转角计。先试左右与直行，再试俯仰。
const PIVOT = [1.5,-1.5,0.75,-0.75,0,-1.5,1.5,-0.75,0.75];
// 平常巡游时转得慢，先顺着选定的一侧，不行就保持朝向，最后才换边
const CALM = [0.6,0.3,0,-0.3,-0.6,-0.6,0.6,-0.3,0.3];
/** 这条鱼所在处的水流；没有水把它带走时该在的位置 */ const U = new Vector3(), base = new Vector3(), toward = new Vector3();
const push = { n:new Vector3(), hit:false, k:1 };
/** 让位时的两条鱼，每帧上千次，复用同一对对象 */ const SELF = /** @type {any} */ ({}), OTHER = /** @type {any} */ ({});
const clamp = (v,a,b) => v<a ? a : v>b ? b : v, { smoothstep } = MathUtils;
const UP = new Vector3(0,1,0);
/** 独立样板的动作补充（只作用于 studio 资产，默认的 Phase 4 鱼不经过这里）。共用步态按速度和转向连续混合，三处读起来像木偶：
 *  巡游时躯干和胸鳍几乎不动；转向时弯体又慢又浅，像直棍整体转；受惊只改节奏，没有 C 形起动，整群同一帧同向。
 *  amp / flap：不贴底时尾摆与胸鳍划幅的下限。gain / limit / rate：转向弯体的增益、上限（× 1/体长）与响应速率（1/s）。
 *  delay：受惊后逐条错开的最长反应延迟（秒）。curl / kick：C 形弯体与反向甩尾各占多久。bend：起动弯体。
 *  turn：起动转角范围（弧度）。speed：起动速度（× 最大速度）。level：受惊时压平竖直速度的速率。lean：转体侧倾（弧度）。
 *  pitch：巡游时身体跟着升降抬头、低头的比例，缺省 0.42。慢速升降靠鳔和胸鳍，身轴只微微倾斜；追食、换气、钻洞时照旧对准去向。
 *  aim：追食时身轴跟随升降的比例，缺省 0.54。只给离饵料不到三个体长的那几条，其余照常平游，整群就不会一起斜过来。底栖鱼低头拱食，用 1。
 *  cruise：巡游时的快慢起伏，见 tempo.js。小丑鱼守着海葵，青麒麟一步一停，只用快慢、不给去处（pull:0）；琉金一拍一滑，收速放缓（drag）。
 *  stroke：摆尾时尾尖左右扫过多宽（全长的几成，峰峰值），[慢游, 快游]。真鱼提速主要靠加快频率，幅度变化不大；不给就沿用步态按速度折算的幅度，慢游时会小到看不出在划水。滑行和停住时照旧收住。
 *  pulse：平常巡游时一阵一阵地游，摆一两下、身子收直滑一段，见 tempo.js 的 plan。有水流的缸里要一直顶水，不用。
 *  sway：尾柄横推时吻端反摆的角度（弧度），尾摆越大越明显。 */
/** 转弯时弯体有多少跟着舵的意图、多少跟着已经转起来的角速度 */ const LEAD = 0.45;
/** 头骨不弯之后，能弯的一段短了，要弯得更紧，首尾夹角才和原来差不多（实测略大一成） */ const SHARP = 1.3;
const MOVE = {
  // 锦鲤用躯干带尾巡游。两种金鱼靠胸鳍稳姿，兰寿的短尾和厚身限制急转幅度。
  koi:{ amp:0.31, flap:0.24, gain:0.62, limit:1.23, rate:5, delay:0.13, curl:0.16, kick:0.32, bend:1.12, turn:[0.73,1.55], speed:1.34, level:3, lean:0.09, stroke:[0.125,0.165], cruise:{ slow:0.22, fast:0.62, every:9, own:0.4 } },
  gold:{ amp:0.08, flap:0.78, gain:0.40, limit:0.84, rate:6, delay:0.14, curl:0.15, kick:0.31, bend:0.78, turn:[0.66,1.28], speed:1.18, level:2, lean:0.2, cruise:{ slow:0.35, fast:0.95, every:8, own:0.7, pull:0.5, drag:0.4 } },
  ranchu:{ amp:0.12, flap:0.72, gain:0.34, limit:0.72, rate:5, delay:0.16, curl:0.18, kick:0.36, bend:0.64, turn:[0.55,1.15], speed:1.12, level:2, lean:0.16, cruise:{ slow:0.3, fast:0.8, every:9, own:0.9, pull:0.5, drag:0.8 } },
  cardinal:{ amp:0.16, flap:0, gain:0.6, limit:1.3, rate:10, delay:0.09, curl:0.07, kick:0.17, bend:1.5, turn:[0.9,1.9], speed:1.7, level:5, lean:0, stroke:[0.145,0.19], pulse:{ hz:4.4, beats:[1,1.7], glide:[0.75,0.32] }, cruise:{ slow:0.8, fast:2.2, every:6, own:0.2 } },
  // 小丑鱼摇着整个身子游，头尾反向摆，胸鳍一直在划
  clown:{ amp:0.95, flap:0.55, gain:0.62, limit:1.3, rate:8, delay:0.12, curl:0.10, kick:0.22, bend:1.1, turn:[0.7,1.6], speed:1.3, level:2, lean:0.15, pitch:0.32, sway:0.09, cruise:{ slow:0.5, fast:1.5, every:3, own:0.9, pull:0 } },
  // 孔雀鱼尾柄细长、大尾拖水，靠快而浅的摆尾往前拱，转向时身体弯得很深
  guppy:{ amp:0.85, flap:0.42, gain:0.75, limit:1.6, rate:10, delay:0.10, curl:0.08, kick:0.18, bend:1.4, turn:[0.8,1.8], speed:1.5, level:4, lean:0.05, pitch:0.36, sway:0.07, cruise:{ slow:0.8, fast:2.0, every:4, own:0.75 } },
  // 小型群游鱼：摆尾带滑行，受惊窜散
  rummy:{ amp:0.18, flap:0, gain:0.6, limit:1.3, rate:10, delay:0.08, curl:0.07, kick:0.17, bend:1.5, turn:[0.9,1.9], speed:1.7, level:5, lean:0, stroke:[0.145,0.19], pulse:{ hz:4.4, beats:[1,1.7], glide:[0.75,0.32] }, sway:0.03, cruise:{ slow:0.98, fast:2.15, every:5, own:0.1 } },
  harlequin:{ amp:0.18, flap:0.16, gain:0.6, limit:1.3, rate:10, delay:0.09, curl:0.07, kick:0.17, bend:1.4, turn:[0.9,1.9], speed:1.6, level:5, lean:0, stroke:[0.135,0.18], pulse:{ hz:4.2, beats:[1,1.6], glide:[0.75,0.34] }, sway:0.03, cruise:{ slow:0.72, fast:1.9, every:7, own:0.25 } },
  tanichthys:{ amp:0.20, flap:0.10, gain:0.62, limit:1.35, rate:10, delay:0.09, curl:0.07, kick:0.17, bend:1.5, turn:[0.9,1.9], speed:1.7, level:5, lean:0, stroke:[0.145,0.19], pulse:{ hz:4.4, beats:[1,1.7], glide:[0.75,0.32] }, sway:0.035, cruise:{ slow:1.0, fast:2.2, every:5, own:0.3 } },
  bitterling:{ amp:0.20, flap:0.28, gain:0.52, limit:1.1, rate:8, delay:0.11, curl:0.09, kick:0.21, bend:1.15, turn:[0.8,1.7], speed:1.4, level:4, lean:0.06, sway:0.03, cruise:{ slow:0.45, fast:1.35, every:6, own:0.55 } },
  panda:{ amp:0.30, flap:0.10, gain:0.6, limit:1.3, rate:9, delay:0.10, curl:0.08, kick:0.19, bend:1.25, turn:[0.8,1.7], speed:1.5, level:2, lean:0.04, pitch:0.6, aim:1, sway:0.04, cruise:{ slow:0.35, fast:1.3, every:4, own:0.6 } },
  // 珍珠马甲慢游，胸鳍稳姿
  pearl:{ amp:0.14, flap:0.42, gain:0.45, limit:1.0, rate:6, delay:0.15, curl:0.16, kick:0.32, bend:0.9, turn:[0.7,1.5], speed:1.2, level:2, lean:0.10, cruise:{ slow:0.25, fast:0.75, every:7, own:0.9 } },
  // 雀鲷与两种吊主要靠胸鳍划水，尾巴只在加速时出力
  chromis:{ amp:0.14, flap:0.52, gain:0.52, limit:1.1, rate:9, delay:0.09, curl:0.08, kick:0.19, bend:1.25, turn:[0.8,1.8], speed:1.6, level:4, lean:0.05, sway:0.025, cruise:{ slow:0.7, fast:2.0, every:7, own:0.3 } },
  ytang:{ amp:0.10, flap:0.62, gain:0.42, limit:0.9, rate:7, delay:0.12, curl:0.12, kick:0.26, bend:0.85, turn:[0.7,1.5], speed:1.35, level:2, lean:0.16, cruise:{ slow:0.35, fast:0.95, every:6, own:0.8 } },
  btang:{ amp:0.12, flap:0.60, gain:0.45, limit:0.95, rate:7, delay:0.12, curl:0.12, kick:0.26, bend:0.9, turn:[0.7,1.5], speed:1.4, level:2, lean:0.16, cruise:{ slow:0.35, fast:0.95, every:6, own:0.5 } },
  // 青麒麟贴底，胸鳍不停扇动，尾巴几乎不用
  mandarin:{ amp:0.06, flap:0.72, gain:0.5, limit:1.1, rate:6, delay:0.18, curl:0.14, kick:0.28, bend:0.9, turn:[0.6,1.3], speed:1.1, level:1, lean:0.04, pitch:1, aim:1, cruise:{ slow:0.25, fast:0.85, every:2, own:1, pull:0 } },
  angelfish:{ amp:0, flap:0.45, gain:0.45, limit:1.0, rate:6, delay:0.15, curl:0.18, kick:0.34, bend:0.85, turn:[0.9,1.8], speed:1.15, level:2, lean:0.38, cruise:{ slow:0.12, fast:0.42, every:8, own:0.5 } },
};
const AIM = 0.54;
/** 逐条、逐次受惊的确定性随机数，不占用模拟的随机序列，回放一致 */
const chance = (i,n,k) => { const v = Math.sin(i*12.9898+n*78.233+k*37.719)*43758.5453; return v-Math.floor(v); };

/** 家鱼：这些种认定一株海葵，两条一对守着，平时不离开，喂食才放远，受惊缩回触手丛 */
export const HOME_FISH = new Set(['clown']);

export class FishState {
  /** @param {any} spec @param {import('./body.js').Shape} shape @param {{ k:number, swim?:any, clips?:{ swim:number, fast:number, bite:number } }} m k = 模型 → 场景缩放；swim = 照片鱼步态参数，clips = 骨骼鱼三个片段的时长 @param {number} cap */
  constructor(spec, shape, { k, swim=null, clips=null }, cap=spec.count){
    this.jaw = spec.slice ? new Float32Array(cap*4) : null;
    this.spec = spec; this.shape = shape; this.k = k; this.clips = clips; this.cap = cap;
    this.gait = swim ? new PhotoGait(cap, swim, { pectSwim:spec.pectSwim ?? 0.5, burst:spec.burst ?? 0 }) : null;
    this.inst = new Float32Array(cap*STRIDE); this.ok = new Uint8Array(cap); this.stuck = new Uint16Array(cap); this.yaw = new Float32Array(cap); this.bank = new Float32Array(cap); this.smv = Array.from({ length:cap }, ()=>new Vector3());
    /** 合法位置被新硬景占掉后的去处 @type {(Vector3|null)[]} */ this.goal = new Array(cap).fill(null); /** @type {{ c:Vector3, r:number, deep?:number }[]} */ this.hosts = [];
    this.press = new Float32Array(cap); /** 转弯：舵想要的角速度，和尾段此刻的弯曲，见 swing */ this.ask = new Float32Array(cap); this.aft = new Float32Array(cap); /** 实测摆幅的当前值，见 MOVE.stroke */ this.beat = new Float32Array(cap);
    /** 一阵一阵地游，见 MOVE.pulse：这一阶段还剩几秒（正 = 在摆尾，负 = 在滑行）、接下来滑多久、摆完要到多快（平均速度的倍数）、第几轮、平均速度、这一帧用没用上 */
    this.stage = Float32Array.from({ length:cap }, (_,i)=>-0.1-0.9*((i*0.618+0.3)%1)); this.coast = new Float32Array(cap); /** 这一轮摆尾共几秒、起摆时的速度 */ this.push = new Float32Array(cap).fill(1); this.from = new Float32Array(cap); this.gain = new Float32Array(cap).fill(1); this.round = new Uint32Array(cap); this.mean = new Float32Array(cap); this.pulsing = new Uint8Array(cap);
    /** 独立样板的受惊起动：计时（秒，负数 = 还在反应延迟里）、转向侧、受惊次数、是否已平静、附加侧倾 */
    /** @type {any} */ this.contact = null;
    this.tap = /** @type {Vector3|null} */ (null); this.studio = false; this.flee = new Float32Array(cap).fill(9); this.turnSide = new Int8Array(cap).fill(1); this.scares = new Uint16Array(cap); this.calm = new Uint8Array(cap).fill(1); this.lean = new Float32Array(cap);
    /** 赶路的趟次和去处 */ this.trip = new Int32Array(cap).fill(-1); this.dest = Array.from({ length:cap }, ()=>new Vector3());
    /** 舵：上一步末的速度、正在转的角速度、到边时选定的拐弯方向；活动范围（见 createWorld） */ this.vel0 = Array.from({ length:cap }, ()=>new Vector3()); this.rate = new Float32Array(cap); this.veer = new Int8Array(cap); /** 有水流时停在原处要游多快 */ this.need = new Float32Array(cap); /** 到站后停了多久；离站多久了还没到 */ this.held = new Float32Array(cap); this.late = new Float32Array(cap); /** 是不是平常巡游 */ this.easy = new Uint8Array(cap); /** 顶住硬景后往一侧让开，还要让几秒，正负是方向 */ this.peel = new Float32Array(cap); /** 连着卡了多久；还要倒退几秒 */ this.jam = new Float32Array(cap); this.astern = new Float32Array(cap); this.lim = /** @type {any} */ (null); this.mates = /** @type {any[]} */ ([]);
    /** 上一步是不是趴着 */ this.down = new Uint8Array(cap); /** 鱼种编号，给节奏错开用 */ this.seed = [...(spec.id ?? '')].reduce((a,c)=>(a*31+c.charCodeAt(0))%997, 7);
    /** 身轴跟随升降的比例，见 MOVE.pitch */ this.pitch = new Float32Array(cap).fill(1);
    this.phase = new Float32Array(cap*3); this.space = /** @type {any} */ (null); /** 顶流排队的队形，见 tempo.js 的 rank */ this.rank = /** @type {import('./tempo.js').Rank|null} */ (null); this.stat = { hits:0, frozen:0, maxCorr:0 };
    const r = makeRng(cap*977+31); for(let i=0;i<cap;i++){ this.phase[i*3] = r()*0.8; this.phase[i*3+1] = r()*0.8; this.phase[i*3+2] = 1; }
  }
  /** 吻端朝向，和画面上的身轴一致。压平过俯仰的鱼按压平后的方向算，嘴才不会离开饵料 */
  facing(sim, i, out){ out.copy(sim.smv[i]); if(this.studio && MOVE[this.spec.id]){ out.y *= this.pitch[i]; out.normalize(); } return out; }
  /** 嘴在哪：画面里这一刻的吻端，弯体、摆头和侧倾都算上。只按游动方向推会差到一成体长，看着像隔空吃掉。
   * 底栖鱼的嘴开在头下面，按体高放低，贴着砂面才够得到沉底的饵料 */
  mouth(sim, i, face, out){
    const s = sim.growth[i], G = this.studio && this.shape.gait, a = this.inst, o = i*STRIDE;
    if(G && a[o+3]>0){ const l = spineAt(G, G.snout, a[o+8], a[o+9], a[o+10]); out.set(l.x, 0, l.z).multiplyScalar(a[o+3]).applyQuaternion(q1.fromArray(a, o+4)); out.x += a[o]; out.y += a[o+1]; out.z += a[o+2]; }
    else out.copy(sim.pos[i]).addScaledVector(face, this.spec.L*s*0.5);
    if(this.studio && this.spec.hug!=null) out.y -= this.spec.H*s*0.45; return out;
  }
  /** 姿态 → dummy.quaternion @param {FishSim} sim */
  orient(sim, i, time, dt=0){
    const p = sim.pos[i];
    ahead.copy(sim.smv[i]); ahead.y *= this.pitch[i];
    // 近底巡游时胸鳍提供下潜力，身轴沿坡度摆正，避免一直俯冲使长吻顶砂撑高整条鱼。
    if(this.forage && this.spec.id==='mandarin' && !this.entering(sim,i)){
      const y = this.space.ground(p.x,p.z), h = this.spec.H*sim.growth[i];
      const w = 1-MathUtils.smoothstep(p.y-y, 1.3*h, 3*h);
      const run = this.spec.L*sim.growth[i]*0.4;
      const slope = (this.space.ground(p.x+ahead.x*run,p.z+ahead.z*run)-y)/run;
      ahead.y += (clamp(slope,-0.35,0.35)-ahead.y)*w;
    }
    dummy.position.copy(p); dummy.lookAt(ahead.add(p));
    if(this.studio && (this.spec.id==='gold' || this.spec.id==='ranchu')){
      // 尾柄横推时吻端反摆。兰寿短尾换侧时头摆更明显，圆背的横摇比琉金小。
      const ranchu = this.spec.id==='ranchu';
      const phase = 2*Math.PI*(0.61-this.gait.tail[i]), effort = Math.min(1,this.gait.amp[i]);
      dummy.rotateY((ranchu ? 0.065 : 0.044)*effort*Math.sin(phase));
      dummy.rotateZ((ranchu ? 0.078 : 0.15-0.05*effort)*effort*Math.sin(phase+0.75));
    }
    const sway = this.studio && MOVE[this.spec.id]?.sway;
    if(sway) dummy.rotateY(sway*Math.min(1,this.gait.amp[i])*Math.sin(2*Math.PI*(0.61-this.gait.tail[i])));
    dummy.rotateZ(sim.bank[i]*0.5+this.lean[i]); if(this.gait) dummy.rotateY(-Math.PI/2);
    const C = sim.cling?.[i]; if(!C) return;
    // 长鱼若一直头朝玻璃，吻尖会先抵住，鱼心到不了吸附点。最后一个体长内逐渐转腹，离开沿用原收权。
    const length = this.spec.L*sim.growth[i];
    const w = C.mode ? Math.max(C.w, 1-MathUtils.smoothstep(sim.pos[i].distanceTo(C.a), length*0.25, length)) : C.w;
    if(w>0.002){
      mat.makeBasis(C.f, C.n, side.crossVectors(C.f, C.n)); q1.setFromRotationMatrix(mat).premultiply(q2.setFromAxisAngle(C.n, Math.sin(time*5+i)*0.08)); dummy.quaternion.slerp(q1, w);
    }
    // 目标超时或离壁时，按上一帧真实朝向平滑转回，最快每秒一圈。
    if(dt) dummy.quaternion.copy(q1.fromArray(this.inst, i*STRIDE+4).normalize().rotateTowards(dummy.quaternion, 2*Math.PI*dt));
  }
  /** 写进逐实例数据的相位：连同尾段比前段晚弯多少，见 body.js 的 pack */
  twist(i){ const G = this.gait; return this.shape.gait?.hinge ? pack(G.tail[i], (this.aft[i]-G.bend[i])*G.swim.length) : G.tail[i]; }
  shapeAt(sim, i, scale){ const G = this.gait; return poseShape(this.shape, dummy.quaternion, scale, G ? this.twist(i) : 0, G ? G.amp[i] : 0, G ? G.bend[i] : 0); }
  write(sim, i, scale){
    const a = this.inst, o = i*STRIDE, p = sim.pos[i], q = dummy.quaternion, G = this.gait;
    a[o] = p.x; a[o+1] = p.y; a[o+2] = p.z; a[o+3] = scale; a[o+4] = q.x; a[o+5] = q.y; a[o+6] = q.z; a[o+7] = q.w;
    if(G){ a[o+8] = this.twist(i); a[o+9] = G.amp[i]; a[o+10] = G.bend[i]; a[o+11] = G.open[i]; a[o+12] = G.flap[i]; a[o+13] = G.flapAmp[i]; a[o+14] = G.dorsal[i]; a[o+15] = G.pelvic[i]; }
    if(this.jaw){ this.jaw[4*i+1] = this.jaw[4*i]; this.jaw[4*i] = biteEnvelope(sim.biteT[i]); }
    this.yaw[i] = sim.yaw[i]; this.bank[i] = sim.bank[i]; this.smv[i].copy(sim.smv[i]);
  }
  // 先追逐，再按当前朝向和体长在吻端接触。小颗粒靠近时预张口，吞咽从峰值回落。
  feed(s, ctx, dt){
    const { sim, spec } = s;
    if(ctx.fear>=0.15 || ctx.appetite<=0.02) return;
    if(this.studio) pursue(this, sim, ctx, dt);
    for(let i=0;i<spec.count;i++){
      if(sim.gulpCool[i]>0 || sim.still[i]) continue;
      const L = spec.L*sim.growth[i], face = this.facing(sim, i, heading), nose = this.mouth(sim, i, face, ahead);
      const pellet = huntTarget(nose, ctx.pellets, L*(spec.id==='angelfish' ? 0.70 : 0.40), this.studio ? reachLow(spec) : spec.band[0]+0.05, this.studio && spec.hug!=null);
      if(!pellet) continue;
      // 大型缓游鱼靠近饵料时主动对准吻端，保留下一步原有转速与碰撞约束。
      if(spec.id==='angelfish'){
        // 朝吻端对准而不是鱼心：鱼心冲向饵料时颗粒停在侧腹，吻端越过它，永远进不了口（第 39 批 planted 投喂窗口零吞咽）
        dir.subVectors(pellet.p,nose).normalize();
        sim.vel[i].lerp(dir.multiplyScalar(Math.min(spec.maxSpeed,nose.distanceTo(pellet.p)*3)),1-Math.exp(-dt*10));
      }else if(this.hull){
        // 小浮料的可吞范围只剩吻前一点，快速掠过时吸流追不上。进嘴前对准并减到半速以内。
        dir.subVectors(pellet.p,sim.pos[i]).normalize();
        sim.vel[i].lerp(dir.multiplyScalar(Math.min(sim.vel[i].length(),spec.maxSpeed*0.5)),1-Math.exp(-dt*10));
      }
      const gap = nose.distanceTo(pellet.p) - pellet.r;
      this.jaw[i*4] = 1-MathUtils.smoothstep(gap, L*0.02, L*0.35);
      // 张口形成近场吸流，颗粒需实际到达唇边才能吞下。
      if(gap>L*0.02){
        const front = dir.subVectors(pellet.p,nose).dot(face);
        // 吸流能带动多靠后的颗粒由口部大小决定，不随颗粒变小而收窄（0.05 取自旧浮料半径 0.040–0.064 体长）。
        if(gap<L*0.25 && front>=(this.hull ? -L*0.05 : -pellet.r)){
          // 侧面的颗粒先绕到吻前再入口。直线拉向吻端会穿过头侧，随后又被接触处理推出来。
          const lead = this.hull ? Math.sqrt(Math.max(0,dir.lengthSq()-front*front))*0.5 : 0;
          pellet.p.lerp(dir.copy(nose).addScaledVector(face,lead), 1-Math.exp(-32*dt*Math.sqrt(this.jaw[i*4])));
        }
        // 本步吸流已把饵料送到吻端时立即吞咽，不能等体表碰撞将它推走后再判。
        if(!this.hull || nose.distanceTo(pellet.p)-pellet.r>L*0.02) continue;
        this.jaw[i*4] = 1;
      }
      if(!ctx.feeder.consume(pellet)) continue;
      if(this.hull) pellet.mouth = { hull:this.hull, inst:this.inst, offset:i*STRIDE };
      sim._bite(i, this);
      sim.biteT[i] = BITE_DUR*0.5;
      ctx.onEat?.(s,i);
    }
  }
  /** 这条鱼此刻该待的点：多数时候半埋在触手里小幅挪动，隔一阵出来在上方转一圈再回去；同一对错开相位，不叠在一起 */
  spot(i, time, out){
    const h = this.hosts[(i>>1)%this.hosts.length], a = time*(0.21+0.05*(i%3))+i*2.4, r = h.r*(0.45+0.35*Math.sin(time*0.13+i*1.7));
    const above = this.spec.H*(0.9+0.8*Math.sin(time*0.17+i)); if(!h.deep) return out.set(h.c.x+Math.cos(a)*r, h.c.y+above, h.c.z+Math.sin(a)*r);
    const away = MathUtils.smoothstep(Math.sin(time*0.11+i*2.6), 0.15, 0.75), low = Math.max(this.spec.H*0.75-h.deep, -this.spec.H*1.3), R = MathUtils.lerp(Math.min(r, h.r*0.42), r, away);
    return out.set(h.c.x+Math.cos(a)*R, h.c.y+MathUtils.lerp(low+this.spec.H*0.15*Math.sin(time*0.6+i), above, away), h.c.z+Math.sin(a)*R);
  }
  /** 往家拉：越远越用力，绳长内不管，让它自己晃 */
  homeward(v, p, i, dt, ctx){
    this.spot(i, ctx.time, g).sub(p); const d = g.length(), fear = ctx.fear ?? 0, food = ctx.pellets?.length ? 1 : 0, leash = this.spec.L*(0.35+food*5)*(1-0.7*fear), w = clamp((d-leash)/(this.spec.L*2), 0, 1); if(w<=0) return;
    g.divideScalar(d); v.lerp(g.multiplyScalar(this.spec.maxSpeed*(0.35+0.6*w+fear)), Math.min(1, dt*(1.2+3.5*w)));
  }
  /** 开场 / 入缸：原地推不出来就在活动范围里另找一处 */
  settle(sim, i, rng){
    const p = sim.pos[i], [y0,y1] = sim.spec.band, scale = this.k*sim.growth[i]; push.k = scale; if(this.hosts.length) this.spot(i, 0, p); else if(this.rank) rank(this.rank, this.seed, i, 0, sim.spec.count, sim.spec, this.space, p); else if(this.space.tour) leg(this.space.tour, this.seed, i, 0, sim.spec, this.space, p);
    const gold = this.studio && this.spec.id==='gold';
    if(this.space.flow){ this.space.flow(p, U); if(U.length()>1e-3){ const h = sim.smv[i].copy(U).multiplyScalar(-1).normalize(); sim.yaw[i] = Math.atan2(h.x,h.z); sim.vel[i].copy(U).multiplyScalar(-1); } }
    if(gold){
      // 沿缸长分散起游，保留各自的进深方向。
      const h = sim.smv[i];
      h.x += Math.sign(h.x)*0.65; h.normalize();
      sim.yaw[i] = Math.atan2(h.x,h.z);
      sim.vel[i].copy(h).multiplyScalar(this.spec.minSpeed*2);
    }
    for(let t=0;t<400;t++){
      this.orient(sim, i, 0); const P = this.shapeAt(sim, i, scale);
      if(resolve(this.space, this.shape, P, p, true, push, 40)){
        // 优先避开正面遮挡，造景拥挤时逐步放宽间距，整鱼碰撞始终保留。
        const crowded = gold && t<24 && sim.pos.some((q,j)=>j<i && Math.hypot(p.x-q.x,(p.y-q.y)*0.75)<this.spec.L*(1.6-0.03*t));
        if(!crowded){ this.ok[i] = 1; break; }
      }
      p.set((rng()*2-1)*this.lim.x*0.9, y0+(y1-y0)*rng(), (rng()*2-1)*this.lim.z*0.9);
    }
    this.orient(sim, i, 0); this.write(sim, i, scale); this.inst.copyWithin(i*STRIDE+HALF, i*STRIDE, i*STRIDE+HALF);
  }
  /** 硬景变了：还合法的不动；被压住的找最近的空位游过去 */
  recheck(sim, rng){
    for(let i=0;i<sim.spec.count;i++){
      const a = this.inst, o = i*STRIDE, scale = a[o+3], q = dummy.quaternion.set(a[o+4],a[o+5],a[o+6],a[o+7]), G = this.gait, P = poseShape(this.shape, q, scale, G ? a[o+8] : 0, G ? a[o+9] : 0, G ? a[o+10] : 0);
      const c = clearance(this.space, this.shape, P, sim.pos[i]); this.ok[i] = Math.min(c.solid, c.sand)>-1e-3 ? 1 : 0; this.goal[i] = null; if(this.ok[i]) continue;
      const best = new Vector3(), t = new Vector3(); let bd = Infinity; push.k = scale;
      for(let k=0;k<260;k++){ const r = 0.05+1.6*(k/260); t.set(rng()*2-1, rng()*2-1, rng()*2-1).normalize().multiplyScalar(r).add(sim.pos[i]); t.x = clamp(t.x,-this.lim.x,this.lim.x); t.z = clamp(t.z,-this.lim.z,this.lim.z); if(!resolve(this.space, this.shape, P, t, true, push, 20)) continue; const d = t.distanceTo(sim.pos[i]); if(d<bd){ bd = d; best.copy(t); } if(bd<r) break; }
      if(bd<Infinity) this.goal[i] = best;
    }
  }
  /** 寻洞时仍沿底床接近，在洞口前一个体长内才抬头对准洞心，穿洞阶段完全让位。 */
  entering(sim,i){
    const t = sim.thread[i];
    if(!t?.mode || t.mode===2 || this.spec.id!=='mandarin') return !!t?.mode;
    const p = sim.pos[i], g = t.at, d = t.side*(g.len+0.16);
    return Math.hypot(p.x-g.c.x-g.n.x*d,p.z-g.c.z-g.n.z*d)<this.spec.L*sim.growth[i];
  }
  /** FishSim 的视图回调 @param {FishSim} sim @param {number} i @param {number} dt @param {any} ctx */
  fish(sim, i, dt, ctx){
    const { space:S, shape:sh, spec } = this, p = sim.pos[i], v = sim.vel[i], a = this.inst, o = i*STRIDE, scale = this.k*sim.growth[i], C = sim.cling?.[i];
    const breathing = !!(sim.breath && sim.breath[i].mode);
    const bite = biteEnvelope(sim.biteT[i]), still = sim.still[i] || (C && C.w>0.5) ? 1 : 0;
    const free = !still && !C?.mode && !(C?.w>0.002) && !breathing;
    const food = ctx.pellets?.length && huntTarget(p, ctx.pellets, spec.senseR*(ctx.appetite ?? 1), reachLow(spec), spec.hug!=null);
    const own = this.studio && free && !food && !(ctx.fear>0.05) && this.flee[i]>=1.5 && !(ctx.lure?.k>0.02), cave = !!sim.thread?.[i]?.mode, easy = own && !cave;
    this.pulsing[i] = 0;
    if(this.studio){ this.easy[i] = easy ? 1 : 0; if(dt>0) this.helm(sim, i, dt, ctx, own, cave); }
    // 鱼的速度是相对水说的，水再带着它走
    U.set(0,0,0); if(S.flow && free){ S.flow(p, U); p.x = clamp(p.x+U.x*dt, -sim.lim.x, sim.lim.x); p.z = clamp(p.z+U.z*dt, -sim.lim.z, sim.lim.z); }
    // 一冲一缓是推进的节奏，不是在刹车：步态按平均速度开合鳍，不然每次滑行都要张鳍
    this.gait?.step(i, dt, this.pulsing[i] ? this.mean[i] : sim.spd[i]/spec.L, sim.yawRate[i], ctx.fear ?? 0, bite, still, (1+0.4*ctx.excite)*(1-0.45*(ctx.sleep ?? 0)));
    if(this.studio && (spec.id==='gold' || this.motion) && dt>0) this.goldfish(sim, i, dt, ctx, still || bite);
    if(this.studio) this.settleDown(sim, i, still && !C);
    if(this.studio) this.lively(sim, i, dt, ctx.fear ?? 0, still, sim.breath?.[i]?.mode || spec.id==='mandarin' && sim.thread[i]?.mode ? 1 : sim.thread[i]?.mode===2 ? 0.6 : this.hunting(sim, i, ctx, bite));
    this.orient(sim, i, ctx.time, dt); const P = this.shapeAt(sim, i, scale);
    p0.set(a[o], a[o+1], a[o+2]); push.n.set(0,0,0); push.hit = false; push.k = scale;
    if(!this.ok[i]){                                        // 被新放下的硬景压住：以不超过常速 1.5 倍游到空位，途中一旦脱离立即恢复正常
      this.press[i] = 0;
      const goal = this.goal[i], s = spec.maxSpeed*1.5*dt; if(goal){ dir.subVectors(goal, p0); const l = dir.length(); p.copy(p0).addScaledVector(dir, l>s ? s/l : 1); v.copy(dir).multiplyScalar(spec.maxSpeed*0.6/Math.max(l,1e-3)); }
      g.copy(p); if(resolve(S, sh, P, p, !breathing, push) && p.distanceTo(p0)<s*1.25+1e-4) this.ok[i] = 1; else p.copy(g);
      dummy.position.copy(p); this.write(sim, i, scale); return;
    }
    // 青麒麟的砂面目标由实际体高决定。替换通用避底弹簧的垂直步长，再让整鱼做原有碰撞解算。
    const forage = this.forage && (!still || spec.id==='mandarin') && !C?.mode && !breathing && !ctx.pellets?.length && !ctx.fear && !this.entering(sim,i);
    if(forage && spec.id==='mandarin'){
      const gap = p0.y-S.ground(p.x,p.z)-spec.H*sim.growth[i]*(still ? 0.72 : 0.95);
      v.y = clamp(-gap*5,-spec.maxSpeed*0.48,spec.maxSpeed*0.48);
      p.y = p0.y+v.y*dt;
    }
    // 走得快时分段推进，避免一步跨过细枝
    // FishSim 在习性切换时（离开玻璃、换完气）会把鱼硬钳回活动范围，一帧跳出两三厘米（实物尺寸）：按速度上限摊开
    const cap = spec.maxSpeed*(1.15+1.6*(ctx.fear ?? 0)+0.8*ctx.excite)*dt+1e-4+U.length()*dt; base.copy(p0).addScaledVector(U, dt); let far = p.distanceTo(p0); if(far>cap){ p.lerpVectors(p0, p, cap/far); far = cap; }
    const steps = Math.max(1, Math.ceil(far/0.02)); let ok = true, corr = 0;
    if(steps===1){ g.copy(p); ok = resolve(S, sh, P, p, !breathing, push); corr = p.distanceTo(g); }
    else { dir.subVectors(p, p0).divideScalar(steps); p.copy(p0); for(let t=0;t<steps && ok;t++){ p.add(dir); g.copy(p); ok = resolve(S, sh, P, p, !breathing, push); corr += p.distanceTo(g); } }
    const n = push.n;
    if(ok && corr>this.stat.maxCorr) this.stat.maxCorr = corr;
    if(push.hit){ this.stat.hits++; if(n.lengthSq()>1e-9){ n.normalize(); const c = v.dot(n); if(c<0) v.addScaledVector(n, -c); } }
    if(!ok || p.distanceTo(p0)>cap*1.6){
      this.press[i] = 0; this.jam[i] += dt*1.4;
      if(!free || cap>0.02) return this.back(sim, i, dt, n, cap, breathing, ctx.time);
      side.copy(n); // 重试会改写 push.n，保留第一次受力方向给回退
      if(!this.turnClear(sim, i, dt, ctx.time, scale, cap)) return this.back(sim, i, dt, side, cap, breathing, ctx.time);
    }
    this.stuck[i] = 0;
    // 鱼心被活动边界钳住或整鱼被推出，速度仍可持续顶墙。只在受阻且持续失速时按实际位移卸力。
    const blocked = corr || Math.abs(p.x)>=sim.lim.x+0.06 || Math.abs(p.z)>=sim.lim.z+0.06 || p.y>=sim.yCeil || Math.abs(p.y-p0.y-v.y*dt)>1e-6;
    if(free && dt>0 && blocked && (p.distanceToSquared(base)<(spec.minSpeed*dt*0.5)**2 || v.dot(dir.subVectors(p,base))<v.lengthSq()*dt*0.5)){
      this.press[i] += dt;
      if(this.press[i]>0.1) v.lerp(dir.subVectors(p,base).divideScalar(dt), 0.9);
    }else this.press[i] = 0;
    // 底栖鱼沿砂面巡游。只给下一步的速度目标，现有整鱼避障与速度上限继续生效。
    if(forage && free && spec.id!=='mandarin'){
      const gap = p.y-S.ground(p.x,p.z)-spec.H*sim.growth[i]*0.92;
      const target = clamp(-gap*4,-spec.maxSpeed*0.55,spec.maxSpeed*0.55);
      v.y += (target-v.y)*(1-Math.exp(-dt*14));
    }
    if(free && this.jaw && spec.id==='angelfish' && !ctx.pellets.length && !ctx.fear){
      // 转身前预判两鱼的相对位置，提前给长鳍留空。
      for(let j=0;j<spec.count;j++) if(j!==i){
        dir.subVectors(p,sim.pos[j]).addScaledVector(v,0.35).addScaledVector(sim.vel[j],-0.35);
        const r = dir.length(), limit = 1.4*spec.L;
        if(r<limit) v.addScaledVector(dir, dt*spec.maxSpeed*6*(1-r/limit)/Math.max(r,1e-4));
      }
      v.clampLength(0,spec.maxSpeed);
    }
    const M = MOVE[spec.id]?.cruise; if(easy && M && M.pull!==0){ if(S.flow) this.hold(sim, i, dt, ctx); else this.travel(M, sim, i, dt, ctx); }
    if(this.hosts.length && !still) this.homeward(v, p, i, dt, ctx);
    if(S.field.count && !still && sim.thread[i]?.mode!==2) this.steer(S.field, v, p, scale, spec, i, dt);
    if(this.studio && free && !sim.thread[i]?.mode) this.foresee(sim, i, dt, ctx, easy);
    this.write(sim, i, scale);
  }
  /** 掌舵，见 helm.js：这一帧速度的变化算作推力，换成转弯和横移，身子沿头的方向走。追食、受惊、换气时照共用模拟的来；钻洞时照样掌舵，只是不管快慢 */
  helm(sim, i, dt, ctx, on, cave){
    const { spec } = this, v = sim.vel[i], u = this.vel0[i], L = spec.L*sim.growth[i], max = (spec.turn || 3.2)*LOOK.max;
    if(!on){ this.ask[i] = this.rate[i] = clamp(sim.yawRate[i],-max,max); this.veer[i] = this.peel[i] = this.jam[i] = this.astern[i] = 0; u.copy(v); return; }
    const p = sim.pos[i], h = sim.smv[i], yaw0 = this.yaw[i], fx = Math.sin(yaw0), fz = Math.cos(yaw0), ax = (v.x-u.x)/dt, az = (v.z-u.z)/dt, lat = ax*fz-az*fx, along = ax*fx+az*fz, go = Math.max(0, u.x*fx+u.z*fz);
    const out = this.peel[i]; this.peel[i] = Math.sign(out)*Math.max(0, Math.abs(out)-dt);
    // 钻进死角转不开身：像真鱼那样用胸鳍倒着退出来，再接着拐
    this.jam[i] = Math.max(0, this.jam[i]-dt*0.4); if(this.jam[i]>0.3 && !cave){ this.jam[i] = 0; this.astern[i] = 0.9; } const aft = this.astern[i] = Math.max(0, this.astern[i]-dt);
    const side = Math.sign(out) || this.veer[i] || Math.sign(Math.abs(this.rate[i])>0.05 ? this.rate[i] : lat) || 1, w0 = this.rate[i], w = this.rate[i] = turn(this.rate[i], aft ? 0 : out ? side*spec.maxSpeed*2 : lat, aft ? 0 : -along, Math.max(go, spec.maxSpeed), side, max, lag(L), dt);
    this.ask[i] = w0+(w-w0)/(1-Math.exp(-dt/lag(L)));
    const yaw = sim.yaw[i] = Math.atan2(Math.sin(yaw0+w*dt), Math.cos(yaw0+w*dt)), sx = Math.sin(yaw), sz = Math.cos(yaw), run = aft ? -L*0.4*Math.min(1, aft*3) : Math.max(0, go+(this.pulses(cave) ? Math.min(0,along*0.5) : Math.max(along,along*0.5))*dt), drift = clamp(((u.x*fz-u.z*fx)+lat*dt*0.5)*Math.exp(-dt*LOOK.still), -L*LOOK.slip, L*LOOK.slip);
    const x = sx*run+sz*drift, z = sz*run-sx*drift; p.x = clamp(p.x+(x-v.x)*dt, -sim.lim.x, sim.lim.x); p.z = clamp(p.z+(z-v.z)*dt, -sim.lim.z, sim.lim.z); v.x = x; v.z = z;
    const flat = Math.sqrt(Math.max(0, 1-h.y*h.y)); h.set(sx*flat, h.y, sz*flat); sim.yawRate[i] = w; sim.bank[i] = this.bank[i]+(clamp(-w*0.45,-0.6,0.6)-this.bank[i])*(1-Math.exp(-dt*5)); sim.spd[i] = aft ? L*0.08 : v.length(); if(aft){ u.copy(v); return; }
    const M = MOVE[spec.id]?.cruise; if(M && !cave) this.tempo(M, sim, i, dt, ctx); u.copy(v);
  }
  /** 看路：给同伴让位、快到边时早点拐。加的是下一步的推力 */
  foresee(sim, i, dt, ctx, easy){
    const { spec, lim, space:S } = this, p = sim.pos[i], v = sim.vel[i], h = sim.smv[i], L = spec.L*sim.growth[i], me = SELF; me.p = p; me.v = v; me.h = h; me.L = L; me.key = sim; g.set(0,0,0);
    for(const s of this.mates) for(let j=0;j<s.spec.count;j++) if(s.sim!==sim || j!==i){ OTHER.p = s.sim.pos[j]; OTHER.v = s.sim.vel[j]; OTHER.L = s.spec.L*s.sim.growth[j]; OTHER.key = s.sim; yieldTo(me, OTHER, 5.5*(spec.wSep/2.2), g); }
    v.addScaledVector(g, dt);
    const near = shore(p, S.flow ? toward.addVectors(v, U) : v, lim, L, this.space.ground, sim.yCeil, spec.H*sim.growth[i]*(this.space.tour ? 2.4 : 1.3), side); if(!(near>0)){ this.veer[i] = 0; return; }
    const out = -(side.x*h.x+side.z*h.z), lat = side.x*h.z-side.z*h.x;
    if(!this.veer[i]) this.veer[i] = Math.abs(lat)>0.12 ? Math.sign(lat) : Math.sign(this.rate[i]) || (i%2 ? 1 : -1);
    const max = (spec.turn || 3.2)*LOOK.max, ref = Math.max(v.length(), spec.maxSpeed), k = near*smoothstep(out,-0.5,0.25)*(easy ? 1.6 : 1)*max*ref*dt*this.veer[i]; v.x += h.z*k; v.z -= h.x*k;
    // 已经过了边：轻轻往里带
    v.x -= Math.sign(p.x)*Math.max(0, Math.abs(p.x)-lim.x)*7*dt; v.z -= Math.sign(p.z)*Math.max(0, Math.abs(p.z)-lim.z)*7*dt;
  }
  /** 平常巡游：散开慢晃和一起赶路交替，见 tempo.js */
  travel(M, sim, i, dt, ctx){
    const { spec, space:S } = this, p = sim.pos[i], v = sim.vel[i], w = Math.max(S.tour ? 0.4 : 0, eager(M, this.seed, i, ctx.time))*(1-0.6*(ctx.sleep ?? 0)), k = Math.round(ctx.time/M.every);
    if(w>0.02){
      if(S.tour){ const at = this.dest[i]; if(this.trip[i]<0 || Math.hypot(at.x-p.x,at.z-p.z)<1.2) leg(S.tour, this.seed, i, ++this.trip[i], spec, S, at); }
      else if(this.trip[i]!==k){ this.trip[i] = k; venue(M, this.seed, i, k, spec, this.lim, S, this.shape.R*this.k*sim.growth[i]*(spec.hug!=null ? 0.25 : 0.5)+(spec.hug!=null ? 0.01 : 0.05), p, this.dest[i]); }
      dir.subVectors(this.dest[i], p); const d = dir.length(); if(d>0.25) v.addScaledVector(dir, w*dt*spec.maxSpeed*(M.pull ?? 0.9)/d);
    }
  }
  /** 有水流：迎着水停在一处，隔一会儿换个地方。往上游顶着水慢慢挪，往下游头朝上游、让水带着退 */
  hold(sim, i, dt, ctx){
    const { spec, space:S } = this, p = sim.pos[i], v = sim.vel[i], L = spec.L*sim.growth[i], at = this.dest[i], away = Math.hypot(at.x-p.x, at.z-p.z);
    // 到了、停够了才去下一站：站与站之间都绕开了石头，隔着几站直奔过去会顶在石头后面。停的地方要够深、离石头够远，不行就往站点正中收
    const R = this.rank, tour = R?.tour ?? S.tour; if(away<0.7+0.6*L) this.held[i] += dt; else this.late[i] += dt;
    if(this.trip[i]<0 || this.held[i]>stay(this.seed, i, this.trip[i], R) || this.late[i]>16 || away>4.8){
      // 被鱼食引开、或半天到不了：先去最近的一站，再接着绕
      let k = this.trip[i]+1; if(this.trip[i]>=0 && this.held[i]<=0.5){ const c = nearest(tour, i, p, R), n = tour.length; k = (this.trip[i]%n+n)%n===c && this.late[i]>16 ? c+1 : c; } this.trip[i] = k; this.held[i] = this.late[i] = 0; for(const wide of R ? [1,0.8,0.6,0.35,0] : [0.75,0.45,0.2,0]){ if(R) rank(R, this.seed, i, k, spec.count, spec, S, at, wide); else leg(tour, this.seed, i, k, spec, S, at, wide); if(S.top-S.ground(at.x,at.z)>spec.H*3 && S.field.dist(at.x,at.y,at.z)>Math.min(0.36, L*0.4)) break; } }
    // 停着也不是钉住：在那一片慢慢左右游移，偶尔往前拱一下
    const a = ctx.time*(0.23+0.06*(i%4))+i*2.4, sway = (0.55*L+0.12)*(R ? 0.45 : 1); dir.subVectors(this.dest[i], p); dir.x += Math.sin(a*0.71)*sway*0.8; dir.z += (Math.sin(a)+0.45*Math.sin(a*2.3+i))*sway; const up = dir.y, d = Math.hypot(dir.x, dir.z), go = Math.min(d*0.4, 0.28*L+0.10)/Math.max(d,1e-6), s = U.length(), idle = 0.16*L; toward.set(dir.x*go-U.x, 0, dir.z*go-U.z);
    // 水浅了往深处让，别搁在滩上
    const need = spec.H*sim.growth[i]*3.2, depth = S.top-S.ground(p.x,p.z); if(depth<need){ const e = 0.25, low = S.ground; g.set(low(p.x-e,p.z)-low(p.x+e,p.z), 0, low(p.x,p.z-e)-low(p.x,p.z+e)); if(g.lengthSq()>1e-8) toward.addScaledVector(g.normalize(), spec.maxSpeed*0.9*(1-depth/need)); }
    if(s>1e-3 && toward.length()<idle) toward.addScaledVector(U, -idle/s).setLength(idle);      // 缓水里也头朝上游，轻轻划着
    const h = sim.smv[i]; this.need[i] = clamp((toward.x*h.x+toward.z*h.z)*1.08, 0.12*L, spec.maxSpeed*0.96); const w = 1-Math.exp(-dt*1.6); v.x += (toward.x-v.x)*w; v.z += (toward.z-v.z)*w; v.y += clamp(up,-1,1)*dt*spec.maxSpeed*0.25;
  }
  /** 快慢。只改沿身子走的速度，要在转向之后、下一步的推力之前做，不然收速会被当成有东西顶着 */
  tempo(M, sim, i, dt, ctx){
    const { spec, space:S } = this, p = sim.pos[i], v = sim.vel[i], calm = 1-0.6*(ctx.sleep ?? 0);
    // 前面一个身长处快贴上东西了就先慢下来，窄地方不横冲直撞
    const L = spec.L*sim.growth[i], h = sim.smv[i], room = S.field.count ? S.field.dist(p.x+h.x*L, p.y+h.y*L, p.z+h.z*L) : L;
    const want = (S.flow ? this.need[i]*(0.93+0.14*Math.sin(ctx.time*0.9+i*2.1)) : pace(M, this.seed, i, ctx.time)*L*calm)*(S.flow ? 0.7+0.3*MathUtils.smoothstep(room, 0.08*L, Math.min(0.5*L, 0.36)) : 0.45+0.55*MathUtils.smoothstep(room, 0.1*L, 0.8*L));
    if(this.pulses(false)) this.pulse(MOVE[spec.id].pulse, i, v, h, want/L, L, dt); else settlePace(M, v, h, want, dt);
  }
  /** 这种鱼平常是不是一阵一阵地游。往前的劲全来自摆尾，共用模拟里往前推的力不算 */
  pulses(cave){ return !!(MOVE[this.spec.id]?.pulse && this.gait && !cave && !this.space.flow); }
  /** 摆尾时加速到这一轮的最高速，滑行时自己慢下来。want 是平均速度（全长每秒） */
  pulse(P, i, v, h, want, L, dt){
    keel(MOVE[this.spec.id].cruise, v, h, dt); this.pulsing[i] = 1; this.mean[i] += (want-this.mean[i])*(1-Math.exp(-dt*3));
    const top = Math.min(want*this.gain[i]*L, this.spec.maxSpeed), s = v.dot(h);
    if(this.stage[i]>0){ this.stage[i] -= dt; v.addScaledVector(h, Math.max(0, MathUtils.lerp(this.from[i], top, smoothstep(1-this.stage[i]/this.push[i],0,0.85))-s)); if(this.stage[i]<=0) this.stage[i] = -this.coast[i]; return; }
    // 前面有东西、要慢下来时收得更快
    v.multiplyScalar(Math.exp(-dt/(s>top*1.05 ? GLIDE*0.45 : GLIDE))); this.stage[i] += dt; if(this.stage[i]<0) return;
    const n = ++this.round[i], next = plan(P, want, chance(i,n,5), chance(i,n,6)); this.stage[i] = this.push[i] = next.burst; this.from[i] = Math.max(0, s); this.coast[i] = next.glide; this.gain[i] = next.gain;
  }
  /** 趴着时身子不转，起身时朝原来的方向游走。共用模拟在趴停时仍按微小的速度算朝向，会原地打转 */
  settleDown(sim, i, down){
    if(down || this.down[i]){ sim.smv[i].copy(this.smv[i]); sim.yaw[i] = this.yaw[i]; sim.yawRate[i] = 0; }
    if(!down && this.down[i]) sim.vel[i].copy(sim.smv[i]).multiplyScalar(this.spec.minSpeed);
    this.down[i] = down ? 1 : 0;
  }
  /** 金鱼共用实拍权重，兰寿保留自己的短尾推进和胸鳍节奏。 */
  goldfish(sim, i, dt, ctx, busy){
    const G = this.gait, v = sim.vel[i], h = sim.smv[i], forward = v.dot(h)/this.spec.L;
    const free = !busy && !(ctx.fear>0.05 || this.flee[i]<1.5 || ctx.sleep>0.3 || ctx.pellets.length ||
      ctx.lure?.k>0.02 || this.press[i] || sim.thread[i]?.mode);
    if(this.motion){
      // jaw.zw 存本帧、上帧的实拍权重。只在开阔水域巡游时叠加，近障仍用碰撞解算的姿态。
      const { space:S, jaw } = this, p = sim.pos[i], j = i*4+2;
      const room = Math.min(S.half.x-Math.abs(p.x), S.half.z-Math.abs(p.z), S.top-p.y,
        (p.y-S.ground(p.x,p.z))/S.rise(p.x,p.z), S.field.dist(p.x,p.y,p.z))/(this.k*sim.growth[i]);
      const target = free && this.ok[i] ? MathUtils.smoothstep(forward,0.08,0.24)*(1-MathUtils.smoothstep(Math.abs(sim.yawRate[i]),0.45,1.1)) : 0;
      jaw[j+1] = jaw[j];
      jaw[j] = Math.min(MathUtils.smoothstep(room,0.66,0.86), MathUtils.lerp(jaw[j], target, 1-Math.exp(-dt*(target>jaw[j] ? 5 : 15))));
    }
    if(this.spec.id!=='gold') return;
    // 琉金平游：一拍发力后收尾，靠余速滑行。沿用步态的倒计时，过零后计本拍用时。
    if(free){
      // 高背宽腹转弯时侧向吃水，只衰减横漂，不削掉沿身轴的余速。
      side.set(h.z,0,-h.x);
      v.addScaledVector(side,-v.dot(side)*(1-Math.exp(-dt*0.85)));
      // 水流会把鱼拉回原地。开阔水域保留一部分纵向惯性，接近端壁时让位给转向。
      if(ctx.current){
        const room = this.lim.x-Math.abs(sim.pos[i].x);
        v.x += v.x*dt*0.75*MathUtils.smoothstep(room,0.55,1.1);
      }
    }
    if(!free || Math.abs(sim.yawRate[i])>1 || forward<0.08){
      G.next[i] = Math.max(G.next[i],0.45);
      return;
    }
    G.next[i] -= dt;
    const t = -G.next[i]; if(t<0) return;
    if(t>=1.55){ G.next[i] = 0.8+G.rng()*1.9; return; }
    // 尾摆先蓄力，推力稍后达到峰值。滑行阻力随前向速度减小，慢下来后由胸鳍稳姿。
    const stroke = MathUtils.smoothstep(t,0,0.16)*(1-MathUtils.smoothstep(t,0.32,0.57));
    const coast = MathUtils.smoothstep(t,0.57,0.85)*(1-MathUtils.smoothstep(t,1.2,1.55));
    const drive = MathUtils.smoothstep(t,0.1,0.29)*(1-MathUtils.smoothstep(t,0.46,0.65));
    G.thrust[i] = 1.15*drive*(1-MathUtils.smoothstep(forward,0.5,1))-coast*forward;
    const k = 1-Math.exp(-dt*14);
    G.amp[i] += ((0.98-G.amp[i])*stroke+(0.06-G.amp[i])*coast)*k;
    G.freq[i] += ((1.26-G.freq[i])*stroke+(0.3-G.freq[i])*coast)*k;
  }
  /** 追食时身轴跟随升降的比例，0 = 没在追食 */
  hunting(sim, i, ctx, bite){
    const k = MOVE[this.spec.id]?.aim ?? AIM, food = ctx.pellets;
    return bite || food?.length && huntTarget(sim.pos[i], food, this.spec.L*3, reachLow(this.spec), this.spec.hug!=null) ? k : 0;
  }
  /** 游着就按实测的宽度摆尾；滑行、停住时放手，由步态收住。自己平滑，不和步态每帧的回落拉锯 */
  stroke([slow,fast], i, dt){
    const G = this.gait, w = G.swim, u = G.spd[i], full = 2*(w.amp ?? 0)*(w.env ?? []).reduce((a,b)=>a+b, 0); if(!(full>0)) return;
    if(this.pulsing[i]){
      // 摆尾时一下甩开，滑行时身子收直，尾巴停在哪就从哪接着摆
      const on = this.stage[i]>0, { hz } = MOVE[this.spec.id].pulse, to = on ? Math.min(1.6, MathUtils.lerp(slow, fast, smoothstep(this.mean[i],0.6,2.4))/full) : 0.05;
      this.beat[i] += (to-this.beat[i])*(1-Math.exp(-dt*(on ? 24 : 9))); G.amp[i] = this.beat[i]; G.tail[i] = (phaseOf(this.inst[i*STRIDE+8])+(on ? hz : 0.5)*dt)%1; return;
    }
    const want = G.glide[i]>0 ? 0 : MathUtils.lerp(slow, fast, smoothstep(u,0.6,2.4))*smoothstep(u,0.08,0.3)/full;
    this.beat[i] += (Math.min(want,1.6)-this.beat[i])*(1-Math.exp(-dt*(want>this.beat[i] ? 7 : 5)));
    G.amp[i] = Math.max(G.amp[i], this.beat[i]);
  }
  /** 转弯的弯曲：身子先弯，头才跟着转过去。前段跟着舵的意图走，不等角速度转起来；尾段隔一段再弯、再收，弯曲就从身体中段传到尾巴，传的速度和摆尾的波一样 */
  swing(M, sim, i, dt, still){
    const G = this.gait, { length, freq=2, lambda=1 } = G.swim, was = this.inst[i*STRIDE+10], turn = still ? 0 : MathUtils.lerp(sim.yawRate[i], this.ask[i], LEAD);
    G.bend[i] = was+(clamp(-turn*M.gain,-M.limit,M.limit)*SHARP/length-was)*(1-Math.exp(-dt*M.rate));
    this.aft[i] += (G.bend[i]-this.aft[i])*(1-Math.exp(-dt*freq*lambda/0.54));
  }
  /** 有人敲玻璃：往背离敲击点的一侧转。远处的反应慢半拍，也有的不当回事 */
  dodge(sim, i, n){
    const p = sim.pos[i], h = sim.smv[i], x = p.x-this.tap.x, z = p.z-this.tap.z, d = p.distanceTo(this.tap);
    this.turnSide[i] = x*h.z-z*h.x>=0 ? 1 : -1; this.flee[i] -= 0.07*d;
    if(chance(i,n,4)>1.3-0.3*d) this.flee[i] = 9;
  }
  /** 独立样板的动作补充：改的是步态量和下一步的速度，之后照常摆姿态、做整鱼碰撞，零穿模的归纳不变 */
  lively(sim, i, dt, fear, still, aim){
    const M = MOVE[this.spec.id], G = this.gait; if(!M || !G || dt<=0) return;
    const len = G.swim.length, v = sim.vel[i];
    this.pitch[i] += ((aim || (M.pitch ?? 0.42))-this.pitch[i])*Math.min(1,dt*3);
    if(!still){
      if(G.amp[i]<M.amp) G.amp[i] += (M.amp-G.amp[i])*Math.min(1,dt*6);
      if(M.stroke) this.stroke(M.stroke, i, dt);
      // 两种金鱼悬停靠胸鳍扇水，巡游时收回。减速时在停下之前就开始撑鳍。
      const flap = this.spec.id==='gold' || this.spec.id==='ranchu' ? M.flap*(1-MathUtils.smoothstep(G.spd[i]+0.2*G.acc[i],0.25,0.8)) : M.flap;
      if(G.flapAmp[i]<flap) G.flapAmp[i] += (flap-G.flapAmp[i])*Math.min(1,dt*4);
    }
    // 收速和拐弯时撑开胸鳍、竖起背鳍。大鱼收速本来就缓，按它自己的巡游速度折算，不和小灯鱼用同一把尺
    if(!still && fear<0.1){
      const slow = clamp(-G.acc[i]/(M.cruise?.fast ?? 0.9)*1.15-0.12,0,1), veer = clamp(Math.abs(sim.yawRate[i])/((this.spec.turn || 3.2)*0.7)-0.2,0,1), open = Math.max(0.85*slow, 0.4*veer), rise = Math.max(slow, 0.85*veer);
      if(G.open[i]<open) G.open[i] += (open-G.open[i])*Math.min(1,dt*6);
      if(G.dorsal[i]<rise) G.dorsal[i] += (rise-G.dorsal[i])*Math.min(1,dt*6);
    }
    const want = clamp(-sim.yawRate[i]*M.gain,-M.limit,M.limit)/len;
    if(this.shape.gait?.hinge) this.swing(M, sim, i, dt, still);
    else if(Math.abs(want)>Math.abs(G.bend[i])) G.bend[i] += (want-G.bend[i])*Math.min(1,dt*M.rate);
    if(fear>0.1 && this.calm[i] && !still){
      const n = ++this.scares[i]; this.calm[i] = 0;
      this.flee[i] = -M.delay*chance(i,n,0); this.turnSide[i] = chance(i,n,1)<0.5 ? -1 : 1;
      if(this.tap) this.dodge(sim, i, n);
    }else if(fear<0.05) this.calm[i] = 1;
    // 小型群游鱼受惊是水平窜散，不成排竖直上浮
    const t0 = this.flee[i], end = M.curl+M.kick;
    if(fear>0.1 || t0<1.5) v.y *= Math.exp(-dt*M.level);
    if(t0>=end){ this.lean[i] *= Math.exp(-dt*6); if(t0<1.5) this.flee[i] = t0+dt; return; }
    const t = this.flee[i] = t0+dt; if(t<0) return;
    const S = this.turnSide[i], n = this.scares[i];
    // C 形起动：先朝转向一侧急弯，再反向甩尾；弯体到位的那一刻换向加速
    const C = this.shape.gait?.hinge ? SHARP : 1; G.bend[i] += ((t<M.curl ? -S*M.bend : S*M.bend*0.7)*C/len-G.bend[i])*Math.min(1,dt*45);
    if(C>1) this.aft[i] += (G.bend[i]-this.aft[i])*Math.min(1,dt*25);             // 受惊时整条身子几乎同时弯，尾巴只慢一点点
    G.amp[i] = Math.max(G.amp[i],1.2);
    this.lean[i] = S*M.lean*Math.sin(Math.PI*Math.min(t/end,1));
    if(t0<M.curl && t>=M.curl){
      dir.copy(sim.smv[i]).setY(0); if(dir.lengthSq()<1e-6) dir.set(1,0,0);
      dir.normalize().applyAxisAngle(UP,S*(M.turn[0]+(M.turn[1]-M.turn[0])*chance(i,n,2)));
      v.copy(dir).multiplyScalar(this.spec.maxSpeed*M.speed); v.y = (chance(i,n,3)-0.5)*0.2*this.spec.maxSpeed;
    }
  }
  /** 头尾同时顶住两面时平移可能无解。从上一帧朝向向切线试转，保留本帧步态，逐次复判整鱼。 */
  turnClear(sim, i, dt, time, scale, cap){
    const { spec, space:S, shape:sh } = this, h = this.smv[i], p = sim.pos[i];
    const turn = (spec.turn || 3.2)*dt, easy = this.studio && this.easy[i], sign = Math.sign(easy && this.peel[i] || (side.z*h.x-side.x*h.z)*side.dot(h)) || 1;
    sim.bank[i] = this.bank[i];
    for(let j=0;j<PIVOT.length;j++){
      const angle = sign*(easy ? CALM : PIVOT)[j]*turn;
      if(j<5) dir.set(0,1,0); else dir.set(h.z,0,-h.x).normalize();
      sim.smv[i].copy(h).applyAxisAngle(dir, angle);
      if(Math.abs(sim.smv[i].y)>0.668) continue; // 同 smoothHeading 的俯仰上限
      sim.yaw[i] = Math.atan2(sim.smv[i].x, sim.smv[i].z);
      if(side.y*side.y>0.5) p.copy(p0).addScaledVector(g.copy(side).setY(0).normalize(), cap*0.4);
      else p.copy(p0).addScaledVector(sim.smv[i], spec.minSpeed*dt);
      this.orient(sim, i, time, dt);
      if(resolve(S, sh, this.shapeAt(sim, i, scale), p, true, push) && p.distanceTo(p0)<=cap){
        // 平常巡游时慢慢转出去，定了方向就转到底；受惊、追食时照旧往外窜
        if(easy){ sim.vel[i].copy(sim.smv[i]).multiplyScalar(spec.minSpeed); this.vel0[i].copy(sim.vel[i]); if(!this.peel[i]) this.peel[i] = Math.sign(angle || this.rate[i] || sign)*1.2; }
        else sim.vel[i].copy(sim.smv[i]).applyAxisAngle(dir, Math.sign(angle)*Math.PI/3).multiplyScalar(spec.maxSpeed*0.5);
        return true;
      }
    }
    return false;
  }
  /** 夹在缝里或转身扫到石头：朝向与鳍姿退回上一帧（必然合法），身子慢慢挪出来；先顺着受力方向，不行就倒退，再不行往上 */
  back(sim, i, dt, n, cap, breathing, time=0){
    const { shape:sh, spec } = this, p = sim.pos[i], v = sim.vel[i], a = this.inst, o = i*STRIDE, G = this.gait, t = this.stuck[i]++; this.stat.frozen++;
    sim.yaw[i] = this.yaw[i]; sim.bank[i] = this.bank[i]; sim.smv[i].copy(this.smv[i]); if(G){ G.tail[i] = phaseOf(a[o+8]); G.amp[i] = a[o+9]; G.bend[i] = a[o+10]; this.aft[i] = a[o+10]+lagOf(a[o+8])/G.swim.length; G.open[i] = a[o+11]; }
    // 自然水域的浅处：身子斜着会同时顶住水底和水面，一直保持原来的姿态就出不来。先慢慢放平
    if(this.space.tour && t>20 && Math.abs(sim.smv[i].y)>0.02){
      const h = sim.smv[i]; h.y *= Math.exp(-dt*3); h.normalize(); this.orient(sim, i, time, dt); p.copy(p0);
      if(resolve(this.space, sh, this.shapeAt(sim, i, a[o+3]), p, !breathing, push) && p.distanceTo(p0)<=cap){ v.set(0,0,0); this.vel0[i].copy(v); this.write(sim, i, a[o+3]); return; }
      h.copy(this.smv[i]);
    }
    const tour = this.space.tour, m = Math.floor(t/15)%(tour ? 4 : 3); if(m===0 && n.lengthSq()>1e-9) dir.copy(n); else if(m===2) dir.set(0,1,0); else dir.copy(this.smv[i]).multiplyScalar(-1);
    // 搁在岸坡的浅水里：往深处滑
    if(m===3){ const e = 0.15, low = this.space.ground; dir.set(low(p0.x-e,p0.z)-low(p0.x+e,p0.z), 0, low(p0.x,p0.z-e)-low(p0.x,p0.z+e)); if(dir.lengthSq()<1e-10) dir.set(-p0.x,0,-p0.z); dir.normalize(); }
    const P = poseShape(sh, dummy.quaternion.set(a[o+4],a[o+5],a[o+6],a[o+7]), a[o+3], G ? a[o+8] : 0, G ? a[o+9] : 0, G ? a[o+10] : 0);
    p.copy(p0).addScaledVector(dir, cap*0.4); if(!resolve(this.space, sh, P, p, !breathing, push, tour && t>30 ? 80 : 14) || p.distanceTo(p0)>cap) p.copy(p0);
    a[o] = p.x; a[o+1] = p.y; a[o+2] = p.z; v.lerp(dir.multiplyScalar(spec.maxSpeed*0.5), Math.min(1, dt*6));
  }
  /** 提前拐弯：看前方半个身长 + 半秒路程，快碰到时沿表面切向转开，碰撞求解只做兜底 */
  steer(field, v, p, scale, spec, i, dt){
    // 有水流时看的是实际去的方向：让水带着往后退，挡在身后的石头也要躲
    const drift = this.space?.flow, m0 = v.length(), s = drift ? dir.addVectors(v, U).length() : m0; if(s<1e-4) return; if(!drift) dir.copy(v); dir.divideScalar(s);
    const l = spec.L*0.55+s*0.45, x = p.x+dir.x*l, y = p.y+dir.y*l, z = p.z+dir.z*l, need = this.shape.R*scale*0.45+0.05, d = field.dist(x,y,z); if(d>=need || field.grad(g,x,y,z)<1e-9) return;
    const w = clamp((need-d)/need, 0, 1), f = g.dot(dir); g.addScaledVector(dir, -f);
    if(g.length()<0.25){ side.set(dir.z, 0, -dir.x); if(side.lengthSq()<1e-4) side.set(1,0,0); g.addScaledVector(side.normalize(), g.dot(side)<-0.02 || (Math.abs(g.dot(side))<=0.02 && i%2) ? -0.5 : 0.5); }
    v.addScaledVector(g.normalize(), w*spec.maxSpeed*4.5*dt).multiplyScalar(1-Math.max(0,-f)*w*1.2*dt); const m = Math.max(m0, spec.minSpeed); v.clampLength(0, m);
  }
  finish(sim, dt, ctx){
    if(!this.clips) return; const T = this.phase, a = this.inst, c = this.clips, k = dt*(0.75+1.5*(sim.avgSpeed/sim.spec.maxSpeed)+0.9*ctx.excite)*(1-0.5*(ctx.sleep ?? 0)), fw = clamp((ctx.fear ?? 0)*1.5, 0, 1);
    for(let i=0;i<sim.spec.count;i++){
      const t = i*3, o = i*STRIDE, b = c.bite ? biteEnvelope(sim.biteT[i]) : 0, f = c.fast ? fw*(1-b) : 0;
      T[t] = (T[t]+k/c.swim)%1; if(c.fast) T[t+1] = (T[t+1]+k/c.fast)%1; if(c.bite && T[t+2]<1) T[t+2] = Math.min(1, T[t+2]+k/c.bite);
      a[o+8] = T[t]; a[o+9] = T[t+1]; a[o+10] = T[t+2]; a[o+11] = i%2 ? -1 : 1; a[o+12] = 1-b-f; a[o+13] = f; a[o+14] = b; a[o+15] = 0;
    }
  }
  bite(i){ this.phase[i*3+2] = 0; }
}

/**
 * @param {{ spec:any, shape:import('./body.js').Shape, k:number, swim?:any, clips?:any }[]} kinds spec.count 已定
 * @param {{ flow?:import('../nature/current.js').Current|null, ground:(x:number,z:number)=>number, solids?:import('./field.js').Solid[], bounds?:import('../../../src/scenes/tank-bounds.js').TankBounds, passages?:any[], hosts?:{ c:Vector3, r:number, deep?:number }[], rngSeed?:number }} o solids 的距离场必须已备好（prepare / prepareSync）
 */
export function createWorld(kinds, { ground, solids=[], bounds:b=DEFAULT_BOUNDS, passages=[], hosts=[], flow=null, rngSeed=40 }){
  seedRandom(rngSeed); const rng = makeRng(rngSeed*131+7), half = { x:b.glassInner.x-0.003, z:b.glassInner.z-0.003 }, floor = heightMap(ground, b.glassInner); setGround(floor);
  const field = createField({ x:b.glassInner.x, y:b.waterY, z:b.glassInner.z }, floor), mk = (x,y,z,r) => ({ c:new Vector3(x,y,z), r }), space = { field, ground:(x,z)=>floor(x,z)+GRAIN, rise:(x,z)=>{ const e = 0.0125; return Math.hypot(1, (floor(x+e,z)-floor(x-e,z))/(2*e), (floor(x,z+e)-floor(x,z-e))/(2*e)); }, half, top:b.waterY-0.004, tour:b.swim.tour ?? null, shoals:b.swim.shoals ?? null };
  // 水流：贴着底慢、靠近水面快，鱼待在低处省力
  if(flow) space.flow = (/** @type {Vector3} */ p, /** @type {Vector3} */ out) => { const low = floor(p.x,p.z), h = clamp((p.y-low)/Math.max(b.waterY-low, 0.05), 0, 1); return flow.at(p.x, p.z, out).multiplyScalar(0.40+0.70*Math.pow(h, 0.45)); };
  prepareSync(solids); field.set(solids, mk);
  // 小丑鱼能钻进触手间隙，实际触手和口盘仍是障碍。
  const lair = solids.some(s=>s.den!==undefined) && kinds.some(s=>HOME_FISH.has(s.spec.id)) ? createField({ x:b.glassInner.x, y:b.waterY, z:b.glassInner.z }, floor) : null, den = lair ? { ...space, field:lair } : space; lair?.set(nested(solids), mk);
  const homes = list => { for(const s of schools) if(HOME_FISH.has(s.spec.id)) s.view.hosts = list; };
  const slice = kinds.some(s=>s.spec.slice);
  const schools = /** @type {any[]} */ ([]); for(const raw of kinds){
    const home = HOME_FISH.has(raw.spec.id) && hosts.length>0, kd = home ? { ...raw, spec:{ ...raw.spec, wCoh:0, wAli:0.1, band:[Math.max(0.15, Math.min(...hosts.map(h=>h.c.y-(h.deep ?? 0)))-0.15), Math.min(b.waterY-0.1, Math.max(...hosts.map(h=>h.c.y))+0.5)] } } : raw;
    // 换气用鱼心寻位，默认只留 0.35 个体高。珍珠马甲仰头时吻端比这个位置还高约 0.2 个全长。碰撞仍取真实水面。
    const waterY = b.waterY-(kd.spec.gulpOffset ?? 0)*kd.spec.L;
    const state = new FishState(kd.spec, kd.shape, kd), sim = new FishSim(kd.spec, (home ? den : space).field.spheres, { growth:kd.spec.cv ? sizes(kd.spec) : undefined, swim:b.swim, yCeil:b.yCeil, waterY, glass:b.glassInner }); sim.thrust = state.gait?.thrust ?? null; state.space = home ? den : space; state.rank = space.shoals?.[kd.spec.id] ?? null; if(home) state.hosts = hosts;
    state.forage = slice && kd.spec.bottomRest; state.studio = !!(kd.meta?.studio && state.jaw);
    state.motion = !!kd.motion;
    // 舵自己管到边和让位：共用模拟的边界弹簧退到玻璃外面，它的分离力关掉（见 helm.js）。有水流时各小群守各处，也不往全体的中心聚，不然顶水往上的几条老被拽回去
    state.lim = sim.lim; if(state.studio){ sim.lim = { x:sim.lim.x+0.49, z:sim.lim.z+0.14 }; sim.spec = { ...sim.spec, wSep:0, ...(flow && { wCoh:0, wAli:0 }) }; state.mates = schools; }
    if(state.studio && kd.spec.id==='gold') state.gait.burst = 0; // 琉金单独安排推力，不叠加灯鱼的冲刺
    if(state.studio && state.pulses(false)) state.gait.burst = 0;                          // 一阵一阵地游的自己管节奏
    /** 鱼间接触用的胶囊外形，独立模型共用（见 school-contact.js） */ state.contact = state.studio && kd.geometry ? fitCapsules(kd.geometry, kd.swim) : null;
    /** 小丑鱼与神仙鱼推开饵料用的侧影厚度图 */ state.hull = kd.meta?.studio && (kd.spec.id==='clown' || kd.spec.id==='angelfish') && kd.geometry ? fitHull(kd.geometry, kd.swim) : null;
    for(let i=0;i<kd.spec.count;i++) state.settle(sim, i, rng);
    schools.push({ spec:kd.spec, sim, view:state, get pos(){ return sim.pos; }, get vel(){ return sim.vel; } });
  }
  const grid = createFishGrid(0.7, b.grid), feeder = { consume:()=>false }; let holes = passages, gen = 0;
  const hulls = schools.filter(s=>s.view.hull), open = (p,r) => Math.abs(p.x)<=half.x-r && Math.abs(p.z)<=half.z-r && p.y<=space.top-r && p.y>=floor(p.x,p.z)+r;
  const separate = schools.some(s=>s.view.studio) ? schoolContact(schools, space) : null; let touch = { pairs:0, depth:0, first:0 };
  let feeding = false;
  const meal = (s, ctx) => s.view.studio && s.spec.hug!=null && ctx.pellets.length ? { ...ctx, pellets:edible(s.spec, ctx.pellets, space.ground) } : ctx;
  const apply = list => { floor.refresh(); field.set(list, mk); lair?.set(nested(list), mk); for(const s of schools) s.view.recheck(s.sim, rng); };
  return {
    schools, space, obstacles:field.spheres, setPassages(list){ holes = list; },
    /** 独立样板鱼间接触：最近一步推开的配对数与剩余交叠；overlap() 量当前姿态（实机探针与单测用） */
    get contact(){ return touch; }, overlap:()=>separate?.measure() ?? null,
    /** env：可选的缸况（fear / sleep / excite / appetite / current / pellets / feeder / lure …），字段同主应用 ctx */
    step(dt, time, env=null){
      const d = Math.min(dt, 0.05), ctx = { obstacles:field.spheres, passages:holes, pellets:[], feeder, excite:0, time, schools, current:slice ? 0.032+0.012*Math.sin(time*0.31) : 0, appetite:1, fear:0, sleep:0, grid, ...env };
      if(space.flow) ctx.current = 0;                       // 共用模拟里那股缸内水流会把鱼的速度往静止拉；这里有真的水流
      rebuildFishGrid(grid, schools);
      // 饵料落到石头、沉木上就顺着表面滑开，不穿进去：穿进去的那几粒谁也吃不到
      if(field.count) for(const { p, r, eaten } of ctx.pellets) if(!eaten){
        const gap = field.dist(p.x,p.y,p.z)-r; if(gap>=0 || field.grad(g,p.x,p.y,p.z)<1e-9) continue;
        p.addScaledVector(g, Math.min(-gap, 0.6*d));
      }
      for(const s of schools){
        const a = s.view.inst;
        for(let o=0;o<a.length;o+=STRIDE) a.copyWithin(o+HALF, o, o+HALF);
        const own = meal(s, ctx);
        const hunting = s.view.jaw && own.pellets.length;
        // 开始投喂时有的先看见、有的后看见；同一海葵的两尾错得更开。只在第一帧错峰，保留已有吞咽冷却。
        if(hunting && !feeding && s.view.studio && s.spec.id==='clown'){
          for(let i=1;i<s.spec.count;i+=2) s.sim.gulpCool[i] = Math.max(s.sim.gulpCool[i],0.55+0.35*chance(i,0,1));
        }else if(hunting && !feeding && s.view.studio){
          for(let i=0;i<s.spec.count;i++) s.sim.gulpCool[i] = Math.max(s.sim.gulpCool[i],0.9*chance(i,0,1)**2);
        }
        s.sim.step(d, { ...own, ...(s.view.space===space ? {} : { obstacles:s.view.space.field.spheres }), ...(hunting ? { feeder } : {}), ...(s.view.studio ? { grid:null, schools:[] } : {}) }, s.view, s);
        if(hunting && !separate) s.view.feed(s,own,d);
      }
      feeding = ctx.pellets.length>0;
      if(separate){
        touch = separate(d);
        if(ctx.pellets.length) for(const s of schools) if(s.view.jaw) s.view.feed(s,meal(s, ctx),d);
      }
      for(const { view, spec } of hulls) for(const pel of ctx.pellets){
        if(!pel.eaten) pushSchoolPellet(view.hull, view.inst, spec.count, STRIDE, pel, open);
      }
    },
    /** 敲玻璃：记下敲在哪，叫醒趴着的鱼。之后几秒的惊慌程度由 step 的 env.fear 给 @param {Vector3} p */
    startle(p){ for(const { sim, view, spec } of schools){ view.tap = p.clone(); sim.regroupT = 6; if(sim.rest) for(let i=0;i<spec.count;i++){ const R = sim.rest[i]; R.on = R.dur = 0; R.t = 6+6*rng(); } } },
    /** 编辑后重算：床面高度（挪石会带着堆沙走）、障碍、鱼的去处。只动了矩阵（拖 / 转 / 小幅缩放）时场都在缓存里，立即生效；有新几何体时在 Worker 里算完再换，期间沿用旧场 */
    async rebuild(list, pass, house){
      const my = ++gen; list = list.map(s=>({ ...s, matrix:s.matrix.clone() })); if(missing(list).size) await prepare(list);
      if(my!==gen) return false; if(pass) holes = pass; if(house) homes(house); apply(list); return true;
    },
  };
}

/** 底床高度预采样（1 cm 场景单位的网格，双线性）：模拟每步要查几百次，原函数含多层噪声。坡度由它现场差分，跟着更新
 * refresh()：原地重采样，拿着这个函数的模拟、碰撞、喂食都立刻用上新床面。先隔 4 格抽查，只重算变了的块（挪一块石头只有石脚一圈），全算一遍要 60–100 ms */
export function heightMap(fn, half, step=0.0125){
  const nx = Math.ceil(half.x*2/step)+1, nz = Math.ceil(half.z*2/step)+1, h = new Float32Array(nx*nz); for(let j=0;j<nz;j++) for(let i=0;i<nx;i++) h[j*nx+i] = fn(-half.x+i*step, -half.z+j*step);
  const B = 4, bx = Math.ceil((nx-1)/B), bz = Math.ceil((nz-1)/B), at = (i,j) => fn(-half.x+i*step, -half.z+j*step), off = new Uint8Array((bx+1)*(bz+1));
  const refresh = () => {
    for(let j=0;j<=bz;j++) for(let i=0;i<=bx;i++){ const x = Math.min(i*B,nx-1), z = Math.min(j*B,nz-1); off[j*(bx+1)+i] = Math.abs(at(x,z)-h[z*nx+x])>1e-6 ? 1 : 0; }
    let n = 0; for(let j=0;j<bz;j++) for(let i=0;i<bx;i++){
      const o = j*(bx+1)+i; if(!(off[o] | off[o+1] | off[o+bx+1] | off[o+bx+2])) continue; n++;
      for(let z=j*B;z<=Math.min(j*B+B,nz-1);z++) for(let x=i*B;x<=Math.min(i*B+B,nx-1);x++) h[z*nx+x] = at(x,z);
    }
    return n;
  };
  return Object.assign((x, z) => { const u = clamp((x+half.x)/step, 0, nx-1.001), w = clamp((z+half.z)/step, 0, nz-1.001), i = u|0, j = w|0, a = u-i, b = w-j, o = j*nx+i; return (h[o]*(1-a)+h[o+1]*a)*(1-b)+(h[o+nx]*(1-a)+h[o+nx+1]*a)*b; }, { refresh });
}
export { BITE_DUR };
