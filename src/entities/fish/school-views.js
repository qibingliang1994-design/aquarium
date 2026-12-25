// @ts-check
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { rand, clamp } from '../../utils.js';
import { decorateFishMaterial } from '../../fish/glb-style.js';
import { bakeFishPose } from '../../fish/fish-pose.js';
import { VatFish } from '../../fish/fish-vat.js';
import { PhotoFish } from '../../fish/photo-fish.js';
import { PhotoGait } from '../../fish/photo-gait.js';
import { biteEnvelope, BITE_DUR } from './fish-sim.js';

/* ================================================================
 * 鱼群视图（模型侧）：把 FishSim 的状态摆成姿态、混合动作、上传实例。
 * 照片皮（PhotoView）/ 实例化蒙皮（VatView）/ 逐条骨骼回退（SkinnedView）在这里，
 * 程序化兜底在 school-view-procedural.js。接口见 fish-sim.js 的 FishView：
 *   fish(sim,i,dt,ctx) 每条鱼模拟完立刻调用；finish(sim,dt,ctx) 全部鱼之后；bite(i) 咬食开始；
 *   added(sim,i) 入缸；adopt(sim) 换模型时接手已有模拟；setGloss(k)；dispose()；pickRay(ray,n)
 * 构造顺序不能动：没设种子时 three 对象的 uuid 与 rand() 都消耗 Math.random，改顺序会错开 mock Math.random 的轨迹快照
 *（systems/random.js 设了种子后模拟只吃种子源，多建对象不影响回放）。
 * ================================================================ */

/** @typedef {import('./fish-sim.js').FishSim} FishSim */
/** @typedef {import('./species.js').FishSpec} FishSpec */
/** @typedef {{ sample?:boolean, template:THREE.Object3D, animations:any[], photo?:import('../../fish/photo-fish.js').PhotoSource }} GlbData */

/** 摆姿态用的临时节点，各视图共用这一个（Object3D 的 uuid 也消耗 Math.random，多建一个会错开同种子轨迹） */
export const POSE=new THREE.Object3D();
const _dummy=POSE, _v2=new THREE.Vector3(), _v3=new THREE.Vector3();
const _pm=new THREE.Matrix4(), _po=new THREE.Vector3(), _pd=new THREE.Vector3(), _p0=new THREE.Vector3();
const _q1=new THREE.Quaternion(), _q2=new THREE.Quaternion();
const HALF_PI=Math.PI/2;

/** 模型鱼的基础姿态：位置 → 缩放 → 朝平滑方向 → 侧倾（结果在 _dummy，尚未 updateMatrix）
 * @param {FishSim} sim @param {number} i @param {number} scale @param {THREE.Object3D} [obj] */
function poseTo(sim, i, scale, obj=_dummy){
  const p=sim.pos[i];
  obj.position.copy(p);
  obj.scale.setScalar(scale);
  _v2.copy(p).add(sim.smv[i]);
  obj.lookAt(_v2);
  obj.rotateZ(sim.bank[i]*0.5);
  return obj;
}

/** 亲密度光泽：模型材质的环境反射与清漆随 k 增强（首次记下原值） @param {THREE.Object3D} group @param {number} k */
export function glossModel(group, k){
  group.traverse((/** @type {any} */ o)=>{
    if(!o.isMesh) return;
    (Array.isArray(o.material)?o.material:[o.material]).forEach((/** @type {any} */ m)=>{
      if(!m || !('envMapIntensity' in m)) return;
      m.userData._g0??={ env:m.envMapIntensity, cc:m.clearcoat??0 };
      const g0=m.userData._g0;
      m.envMapIntensity=g0.env*(1+0.9*k);
      if('clearcoat' in m) m.clearcoat=Math.min(1, g0.cc+(1-g0.cc)*0.6*k);
    });
  });
}

/** 射线对每条鱼的椭球求交（实例矩阵之前的局部坐标），返回最近的 { distance, fid }
 * @param {{ matAttr:{ array:ArrayLike<number> } }} inst @param {FishSpec} spec @param {number} k 局部 → 场景缩放
 * @param {boolean} alongX 体长沿 x（照片皮）还是 z（骨骼位姿） @param {THREE.Ray} ray @param {number} n */
function pickEllipsoids(inst, spec, k, alongX, ray, n){
  const aL=spec.L*0.52/k, aT=Math.max(spec.H, spec.L*0.28)*0.6/k;
  const ax=alongX ? aL : aT, ay=aT, az=alongX ? aT : aL;
  /** @type {{distance:number, fid:number}|null} */ let best=null;
  for(let i=0;i<n;i++){
    _pm.fromArray(inst.matAttr.array, i*16).invert();
    _po.copy(ray.origin).applyMatrix4(_pm); _po.set(_po.x/ax, _po.y/ay, _po.z/az);
    _pd.copy(ray.direction).applyMatrix4(_pm).sub(_p0.set(0,0,0).applyMatrix4(_pm)); _pd.set(_pd.x/ax, _pd.y/ay, _pd.z/az);
    const a=_pd.dot(_pd), b=_po.dot(_pd), c=_po.dot(_po)-1, disc=b*b-a*c;
    if(!(disc>=0)) continue;                       // 含 NaN（矩阵退化）一并跳过
    const sq=Math.sqrt(disc);
    let t=(-b-sq)/a; if(t<0) t=(-b+sq)/a;
    if(!(t>=0) || (best && t>=best.distance)) continue;
    best={ distance:t, fid:i };
  }
  return best;
}

/** 照片皮鱼：每物种一个 InstancedMesh，姿态与步态逐实例（步态推力反馈给模拟） */
export class PhotoView {
  kind='photo';
  /** @param {THREE.Group} group @param {FishSpec} spec @param {NonNullable<GlbData['photo']>} src @param {number} capacity */
  constructor(group, spec, src, capacity){
    this.spec=spec;
    this.causticK={ value:0.22 };            // 鱼体焦散强度（applyNight 调节）
    this.photo=new PhotoFish(src, { capacity, causticK:this.causticK, castShadow:spec.L>=0.2, speciesId:spec.id });
    this.gait=new PhotoGait(capacity, src.swim, { pectSwim:spec.pectSwim ?? 0.5, burst:spec.burst ?? 0 });
    this.photoK=spec.L/src.swim.length;      // 照片皮模型（米制）→ 场景的缩放
    this.group=group;
    group.add(this.photo.group);
    this.photo.setCount(spec.count);
  }
  /** 小样换原件：两边同一套步态，相位和鳍的开合接着走，姿势不跳 @param {any} old */
  takeGait(old){ if(old?.kind==='photo') this.gait=old.gait; }
  /** @param {FishSim} sim */
  adopt(sim){ sim.thrust=this.gait.thrust; }
  /** @param {FishSim} sim @param {number} i @param {number} dt @param {any} ctx */
  fish(sim, i, dt, ctx){
    // 模型头朝 +X：lookAt 让 +Z 对准游向，再绕自身 Y 转 -90° 把 +X 转过去
    poseTo(sim, i, this.photoK*sim.growth[i]);
    _dummy.rotateY(-HALF_PI);
    const C=sim.cling ? sim.cling[i] : null;
    if(C && C.w>0.002){                       // 吸在玻璃上：头沿 f、背朝缸内（腹面贴玻璃），啃藻时头轻轻左右摆
      _pm.makeBasis(C.f, C.n, _v3.crossVectors(C.f, C.n));
      _q1.setFromRotationMatrix(_pm).premultiply(_q2.setFromAxisAngle(C.n, Math.sin(ctx.time*5+i)*0.08));
      _dummy.quaternion.slerp(_q1, C.w);
    }
    _dummy.updateMatrix();
    this.photo.setMatrix(i,_dummy.matrix);
    const fear=ctx.fear??0, sleep=ctx.sleep??0;
    this.gait.step(i, dt, sim.spd[i]/sim.spec.L, sim.yawRate[i], fear, biteEnvelope(sim.biteT[i]),
      sim.still[i] || (C && C.w>0.5) ? 1 : 0, (1+0.4*ctx.excite)*(1-0.45*sleep));
  }
  /** @param {FishSim} sim */
  finish(sim){
    this.gait.write(this.photo.swimAttr, this.photo.finAttr, sim.spec.count);
    this.photo.flush();
  }
  /** @param {FishSim} _sim @param {number} i */
  added(_sim, i){ this.gait.reset(i); this.photo.setCount(i+1); }
  /** @param {number} k */
  setGloss(k){ glossModel(this.group, k); }
  /** @param {THREE.Ray} ray @param {number} n */
  pickRay(ray, n){ return pickEllipsoids(this.photo, this.spec, this.photoK, true, ray, n); }
  dispose(){ this.photo.dispose(); }
}

/** 骨骼模型的公共状态：动作片段、尾摆相位、焦散强度、包裹节点缩放
 * @typedef {{ group:THREE.Group, spec:FishSpec, template:THREE.Object3D, swimClip:any, fastClip:any, biteClip:any,
 *   phaseU:{value:number}, causticK:{value:number}, baseScale:number }} ClipState */
/** @param {THREE.Group} group @param {FishSpec} spec @param {GlbData} data @returns {ClipState} */
function clipState(group, spec, data){
  const clips=data.animations||[];
  // 无动画模型（如静态雕塑）也能跑：仅靠 Boids 位移
  const template=data.template;
  return { group, spec, template,
    swimClip:clips.find((/** @type {any} */ c)=>/Swimming_Normal/i.test(c.name))
      ||clips.find((/** @type {any} */ c)=>/swim/i.test(c.name))||clips[0]||null,
    fastClip:clips.find((/** @type {any} */ c)=>/Swimming_Fast/i.test(c.name))||null,   // 受惊冲刺
    biteClip:clips.find((/** @type {any} */ c)=>/Attack/i.test(c.name))||null,          // 咬食
    phaseU:{ value: rand(10) },
    causticK:{ value:0.22 },                 // 鱼体焦散强度（applyNight 调节）
    baseScale:template.scale.x??1 };
}

class ClipView {
  /** @param {ClipState} c */
  constructor(c){
    this.spec=c.spec; this.group=c.group; this.template=c.template;
    this.swimClip=c.swimClip; this.fastClip=c.fastClip; this.biteClip=c.biteClip;
    this.phaseU=c.phaseU; this.causticK=c.causticK; this.baseScale=c.baseScale;
  }
  /** 摆尾频率随速度/兴奋度加快（对应程序化模式的 Strouhal 逻辑）；游动 ↔ 冲刺按惊吓度
   * @param {FishSim} sim @param {any} ctx */
  mixRates(sim, ctx){
    const sleep=ctx.sleep??0, fear=ctx.fear??0;
    return { ts:(0.75+1.5*(sim.avgSpeed/sim.spec.maxSpeed)+0.9*ctx.excite)*(1-0.5*sleep), fastW:clamp(fear*1.5,0,1) };
  }
  /** @param {number} k */
  setGloss(k){ glossModel(this.group, k); }
}

/** 骨骼动画物种的默认路径：实例化蒙皮（骨骼位姿贴图，每个子网格 1 次绘制） */
export class VatView extends ClipView {
  kind='vat';
  /** @param {ClipState} c @param {any} bake @param {number} capacity */
  constructor(c, bake, capacity){
    super(c);
    const spec=c.spec, group=c.group;
    this.vat=new VatFish(bake, { capacity, causticK:this.causticK, castShadow:spec.L>=0.2, tint:spec.id==='koi' });   // 小鱼不投影：同旧路径
    group.add(this.vat.group);
    this.vat.setCount(spec.count);
    this.vatT=new Float32Array(capacity*3);    // 每条鱼三个片段（游动/冲刺/咬食）的相位 0..1
    for(let i=0;i<spec.count;i++) this._initPhase(i);
  }
  // 个体相位错开（游动/冲刺随机，咬食置于片段末尾 = 未在咬）
  /** @param {number} i */
  _initPhase(i){
    this.vatT[i*3]=rand(0.8); this.vatT[i*3+1]=rand(0.8); this.vatT[i*3+2]=1;
    if(this.spec.id==='koi'){                      // 同一张贴图的多条锦鲤：冷暖微调，避免"复制粘贴"（同旧路径）
      const w=(i%2)?-1:1;
      this.vat.setTint(i, 1+w*0.035, 1+w*0.004, 1-w*0.03);
    }
  }
  // 换模型时正在咬的鱼：咬食片段接着已过去的比例播，不从头也不跳到末尾
  /** @param {FishSim} sim */
  adopt(sim){ for(let i=0;i<sim.spec.count;i++) if(sim.biteT[i]>0) this.vatT[i*3+2]=1-sim.biteT[i]/BITE_DUR; }
  /** @param {FishSim} sim @param {number} i */
  fish(sim, i){
    poseTo(sim, i, this.baseScale*sim.growth[i]).updateMatrix();
    this.vat.setMatrix(i,_dummy.matrix);
  }
  // 动作混合：三个片段各自相位前进（同旧 mixer 的 timeScale），咬食按包络临时压过两者（权重和恒为 1）
  /** @param {FishSim} sim @param {number} dt @param {any} ctx */
  finish(sim, dt, ctx){
    this.phaseU.value+=sim.phaseStep;
    const { ts, fastW }=this.mixRates(sim, ctx);
    const vat=this.vat, sl=vat.bake.slots, N=sim.spec.count, T=this.vatT;
    // 小鱼（L<0.2）旧路径的混合器隔帧更新（等效半速）：这里按平均速度等价地每帧推进一半，观感一致且更平滑
    const k=dt*ts*(this.spec.L<0.2 ? 0.5 : 1);
    const iS=k/sl.swim.dur, iF=sl.fast ? k/sl.fast.dur : 0, iB=sl.bite ? k/sl.bite.dur : 0;
    for(let i=0;i<N;i++){
      const o=i*3;
      T[o]=(T[o]+iS)%1;
      if(sl.fast) T[o+1]=(T[o+1]+iF)%1;
      if(sl.bite && T[o+2]<1) T[o+2]=Math.min(1,T[o+2]+iB);
      const b=sl.bite ? biteEnvelope(sim.biteT[i]) : 0;
      const wF=sl.fast ? fastW*(1-b) : 0;
      vat.setAnim(i, T[o], T[o+1], T[o+2], 1-b-wF, wF, b);
    }
    vat.flush();
  }
  /** @param {number} i */
  bite(i){ this.vatT[i*3+2]=0; }                   // 咬食片段从头播
  /** @param {FishSim} _sim @param {number} i */
  added(_sim, i){ this._initPhase(i); this.vat.setCount(i+1); }
  /** @param {THREE.Ray} ray @param {number} n */
  pickRay(ray, n){ return pickEllipsoids(this.vat, this.spec, this.baseScale, false, ray, n); }
  dispose(){ this.vat.dispose(); }   // 材质克隆保留（理由见 SkinnedView.dispose）；几何的逐实例属性随 dispose 释放
}

/** 同一条鱼的多个 SkinnedMesh（按材质拆开的子网格）共用一份骨架：SkeletonUtils.clone 会给每个子网格各克隆一份，
 * 每份都有自己的骨骼纹理、每帧各上传一次（经典缸约 200 次/帧）。骨骼与逆绑定矩阵完全一致时才合并。
 * @param {THREE.Object3D} obj */
function shareSkeleton(obj){
  /** @type {any[]} */ const sk=[];
  obj.traverse((/** @type {any} */ o)=>{ if(o.isSkinnedMesh) sk.push(o); });
  if(sk.length<2) return;
  const s0=sk[0].skeleton;
  for(let k=1;k<sk.length;k++){
    const s=sk[k].skeleton;
    if(s===s0 || s.bones.length!==s0.bones.length) continue;
    if(!s.bones.every((/** @type {any} */ b,/** @type {number} */ j)=>b===s0.bones[j])) continue;
    if(!s.boneInverses.every((/** @type {any} */ m,/** @type {number} */ j)=>m.equals(s0.boneInverses[j]))) continue;
    sk[k].skeleton=s0;
    s.dispose();                                 // 丢掉的那份骨骼贴图不会随 JS 对象回收
  }
}

/** 回退：逐条 SkeletonUtils.clone + AnimationMixer（位姿烘焙失败的骨骼模型 / 无动画的静态模型） */
export class SkinnedView extends ClipView {
  kind='skinned';
  /** @type {THREE.Object3D[]} */ fishes=[];
  /** @type {THREE.AnimationMixer[]} */ mixers=[];
  /** @type {{ swim:any, fast:any, bite:any }[]} */ actions=[];
  /** @type {{ u:{value:number}, off:number }[]} */ swimUniforms=[];
  /** 同物种共享的装饰材质（按模板材质 uuid） @type {Map<string,any>} */ _matCache=new Map();
  _mixPar=0;                                            // 小鱼混合器隔帧更新的相位
  /** @param {ClipState} c */
  constructor(c){
    super(c);
    for(let i=0;i<c.spec.count;i++) this._fish(i);
  }
  // 克隆一条鱼并接好动画（构造与入缸共用）
  /** @param {number} i */
  _fish(i){
    const spec=this.spec;
    const obj=SkeletonUtils.clone(this.template);
    obj.userData.fishIndex=i;
    // 无骨骼动画的静态模型才做程序化尾摆，每条鱼独立相位
    const ph={ value:0 };
    const sway=this.swimClip ? null : { phaseU:ph, L:spec.L, amp:spec.amp, waveK:spec.waveK };
    // 材质共享：动画鱼逐鱼的着色完全一致 → 同物种共用一份装饰材质，three 只在材质切换时重传 uniform。
    // 例外：锦鲤要逐鱼冷暖微调、静态尾摆模型要逐鱼相位 uniform——仍走逐鱼克隆。
    const shared = this.swimClip && spec.id!=='koi';
    obj.traverse((/** @type {any} */ o)=>{
      if(!o.isMesh) return;
      // 小鱼不投影（L<0.2 的鱼群阴影在沙面上几乎不可见，却占阴影 pass 一半的蒙皮绘制）
      o.castShadow=spec.L>=0.2; o.frustumCulled=false;
      const deco=(/** @type {any} */ m)=>{
        if(shared){
          let s=this._matCache.get(m.uuid);
          if(!s){
            s=m.clone();
            s.side=THREE.DoubleSide;           // 鳍片是单面几何：双面渲染，避免背向时整片消失
            decorateFishMaterial(s, { causticK:this.causticK, sway });
            this._matCache.set(m.uuid, s);
          }
          return s;
        }
        const c=m.clone();
        c.side=THREE.DoubleSide;
        if(spec.id==='koi'){                   // 同一张贴图克隆出多条锦鲤：冷暖微调，避免"复制粘贴"
          const w=(i%2)?-1:1;
          c.color.setRGB(1+w*0.035, 1+w*0.004, 1-w*0.03);
        }
        decorateFishMaterial(c, { causticK:this.causticK, sway });
        return c;
      };
      o.material=Array.isArray(o.material)?o.material.map(deco):deco(o.material);
    });
    shareSkeleton(obj);
    if(sway) this.swimUniforms.push({ u:ph, off:rand(6.283) });
    if(this.swimClip){
      const mixer=new THREE.AnimationMixer(obj);
      const swim=mixer.clipAction(this.swimClip);
      swim.time=rand((this.swimClip.duration||1)*0.8);     // 个体相位错开
      swim.play();
      const fast=this.fastClip?mixer.clipAction(this.fastClip):null;
      if(fast){ fast.time=rand(this.fastClip.duration*0.8); fast.setEffectiveWeight(0); fast.play(); }
      const bite=this.biteClip?mixer.clipAction(this.biteClip):null;
      if(bite) bite.setLoop(THREE.LoopOnce,1);
      this.mixers.push(mixer);
      this.actions.push({ swim, fast, bite });
    }
    this.fishes.push(obj);
    this.group.add(obj);
  }
  adopt(){}
  /** @param {FishSim} sim @param {number} i */
  fish(sim, i){ poseTo(sim, i, this.baseScale*sim.growth[i], this.fishes[i]); }
  /** @param {FishSim} sim @param {number} dt @param {any} ctx */
  finish(sim, dt, ctx){
    this.phaseU.value+=sim.phaseStep;
    const { ts, fastW }=this.mixRates(sim, ctx);
    // 小鱼（L<0.2）的动画混合器隔帧更新：30Hz 尾摆在小体型上无感，省一半骨骼矩阵计算
    this._mixPar^=1;
    const step=this.spec.L<0.2 && this._mixPar ? 0 : dt;
    for(let i=0;i<this.mixers.length;i++){
      const a=this.actions[i], b=biteEnvelope(sim.biteT[i]);
      if(a.fast){ a.fast.setEffectiveWeight(fastW*(1-b)); a.swim.setEffectiveWeight((1-fastW)*(1-b)); }
      else a.swim.setEffectiveWeight(1-b);
      a.bite?.setEffectiveWeight(b);
      if(step>0){ const m=this.mixers[i]; m.timeScale=ts; m.update(step); }
    }
    for(const s of this.swimUniforms) s.u.value=this.phaseU.value+s.off;
  }
  /** @param {number} i */
  bite(i){ this.actions[i]?.bite?.reset().play(); }
  /** @param {FishSim} _sim @param {number} i */
  added(_sim, i){ this._fish(i); }
  pickRay(){ return null; }                            // 逐条网格：识鱼走三角形射线（fish-card.js）
  dispose(){
    for(const m of this.mixers) m.stopAllAction();
    // 材质克隆不 dispose：它们没有独占的 GPU 资源，dispose 只会让 three 在最后一个用户释放时删掉着色器程序，
    // 下次切回同一物种又要重新编译（切场景卡顿的主因）。程序按物种 × 变体去重，总数有上限；材质对象随 GC 回收
    for(const f of this.fishes) f.traverse((/** @type {any} */ o)=>{
      if(o.isSkinnedMesh) o.skeleton.dispose();  // 骨骼纹理是独占的 GPU 资源，必须释放（共享骨架重复调用无害）
    });
  }
}

/** 骨骼模型选视图：能烘焙位姿就走实例化蒙皮，否则逐条回退。
 * 顺序同拆分前：先取片段与相位随机数，再烘焙（烘焙会建贴图 = 消耗 uuid 随机数），最后建视图
 * @param {THREE.Group} group @param {FishSpec} spec @param {GlbData} data @param {number} capacity */
export function clipView(group, spec, data, capacity){
  const c=clipState(group, spec, data);
  const bake=c.swimClip ? bakeFishPose(c.template, { swim:c.swimClip, fast:c.fastClip, bite:c.biteClip }) : null;
  return bake ? new VatView(c, bake, capacity) : new SkinnedView(c);
}
