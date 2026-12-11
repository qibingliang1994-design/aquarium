import * as THREE from 'three';
import { rand, clamp, wrapPI } from '../../utils.js';
import { scaleNormalTex, finAlphaTex } from '../../fish/textures.js';
import { buildFishBody, buildFishFins, profileSampler, injectSwim, fishEyeLayout } from '../../fish/body.js';
import { boidsAccumulate, crossSeparate, wanderAcc, boundaryAcc, obstacleAcc, huntTarget, lureAcc, swimLimits, columnBand, wallFlat, SWIM } from './steering.js';
import { decorateFishMaterial } from '../../fish/glb-style.js';
import { injectCaustics } from '../../scene/caustics.js';
import { bakeFishPose } from '../../fish/fish-pose.js';
import { VatFish } from '../../fish/fish-vat.js';
import { PhotoFish } from '../../fish/photo-fish.js';
import { PhotoGait } from '../../fish/photo-gait.js';
import { clingState, stepCling, breathState, stepBreath } from './habits.js';
import { TANK } from '../../scene/tank.js';
import { groundY } from '../../scene/ground.js';
// @ts-check
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

/** @typedef {import('./species.js').FishSpec} FishSpec */
/** @typedef {{ c:THREE.Vector3, r:number }} Obstacle */
/** @typedef {{ template:THREE.Object3D, animations:any[], photo?:import('../../fish/photo-fish.js').PhotoSource }} GlbData */
/** glass：玻璃内壁半宽（自然水域为 null：没有玻璃可吸附）
 * @typedef {{ growth?:number[], capacity?:number, gloss?:number, swim?:{x:number,z:number}, yCeil?:number, waterY?:number, glass?:{x:number,z:number}|null }} SchoolOpts */

/* ---------- 鱼群（Boids + 转弯侧倾） ---------- */
const _v1=new THREE.Vector3(), _v2=new THREE.Vector3(), _v3=new THREE.Vector3(),
      _acc=new THREE.Vector3(), _sep=new THREE.Vector3(), _ali=new THREE.Vector3(),
      _coh=new THREE.Vector3(), _dummy=new THREE.Object3D();
const _eyeLocal=new THREE.Matrix4(), _eyeM=new THREE.Matrix4();
const _pm=new THREE.Matrix4(), _po=new THREE.Vector3(), _pd=new THREE.Vector3(), _p0=new THREE.Vector3();
const _hab=new THREE.Vector3(), _q1=new THREE.Quaternion(), _q2=new THREE.Quaternion();
/** @type {[number,number]} */ const _band=[0,0];
const HALF_PI=Math.PI/2;
const PITCH_MAX=0.9;                // 照片皮鱼的俯仰上限（tan，约 42°）：上浮换气、下沉觅食也是斜着游，不会竖成一根

const BITE_DUR=0.35;                // 咬食动作时长（秒）
const NIBBLE_R=0.14;                // 距光点这么近算"咬到"（逗鱼模式）
const FLOW_PUSH=0.55;               // 水流把鱼往下游推的比例（相对 env.current）
const REGROUP_SECS=6;               // 惊散后向鱼群中心回聚的时长
const _center=new THREE.Vector3();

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

export class School {
  /** GLB 模式与程序化模式的实例字段在两个分支里分别赋值，统一声明避免模式耦合的类型纠缠 */
  /** @type {any} */ mesh;          // 程序化：体网格 InstancedMesh
  /** @type {any} */ finMesh;
  /** @type {any} */ eyeMesh;
  /** @type {any} */ template;      // GLB 模板与动画片段（GLB 模式）
  /** @type {any} */ swimClip=null;
  /** @type {any} */ fastClip=null;
  /** @type {any} */ biteClip=null;
  /** @type {any[]} */ swimUniforms=[];
  /** @type {{ value:number }} */ phaseU={ value:0 };
  /** @type {any} */ causticK=null;
  /** @type {any} */ rest=null;
  /** @type {THREE.Object3D[]} */ fishes=[];
  /** @type {VatFish|null} */ vat=null;                     // 实例化蒙皮（骨骼位姿贴图）：骨骼动画物种的默认路径
  /** @type {PhotoFish|null} */ photo=null;                 // 照片皮鱼：顶点着色器游动（尾、身体弯曲、各鳍、眼、鳃）
  /** @type {PhotoGait|null} */ gait=null;                  // 照片皮鱼的步态（由真实运动推出）
  photoK=1;                                                 // 照片皮模型（米制）→ 场景的缩放
  /** @type {import('./habits.js').ClingState[]|null} */ cling=null;
  /** @type {import('./habits.js').BreathState[]|null} */ breath=null;
  /** @type {{x:number,z:number}|null} */ glass=null;
  /** @type {Float32Array} */ vatT=new Float32Array(0);     // 每条鱼三个片段（游动/冲刺/咬食）的相位 0..1
  /** @type {THREE.AnimationMixer[]} */ mixers=[];
  /** @type {{ swim:any, fast:any, bite:any }[]} */ actions=[];
  /** @type {Map<string,any>|null} */ _matCache=null;   // 同物种共享的装饰材质（按模板材质 uuid）
  _mixPar=0;                                            // 小鱼混合器隔帧更新的相位

  // capacity：可容纳的最大条数（预分配实例/状态数组，addFish 原地入缸不用重建）
  /** @param {FishSpec} spec @param {Obstacle[]} obstacles @param {GlbData|null} glbData @param {SchoolOpts} [opts] */
  constructor(spec, obstacles, glbData, { growth, capacity, gloss, swim, yCeil, waterY, glass }={}){
    this.spec=spec;
    this.glbMode=!!glbData;
    const N=spec.count;
    this.capacity=Math.max(N, Math.floor(capacity??N), 1);
    this.spawnObstacles=obstacles;               // addFish 出生避让岩石时复用
    this.yCeil=yCeil ?? 1.66;                    // 硬高度上限（默认缸 = 水面下 0.18）
    this.waterY=waterY ?? TANK.waterY;
    this.glass=glass ?? null;
    this.lim=swimLimits(spec.L, swim ?? SWIM);   // 水平活动半宽（按体长离玻璃留距）
    this._refreshSpawn();
    this.group=new THREE.Group();
    this.causticK=null;
    const photoSrc=glbData?.photo;
    if(photoSrc){
      // —— 照片皮模式：每物种一个 InstancedMesh，姿态与步态逐实例 ——
      this.causticK={ value:0.22 };            // 鱼体焦散强度（applyNight 调节）
      this.photo=new PhotoFish(photoSrc, { capacity:this.capacity, causticK:this.causticK, castShadow:spec.L>=0.2, speciesId:spec.id });
      this.gait=new PhotoGait(this.capacity, photoSrc.swim, { pectSwim:spec.pectSwim ?? 0.5, burst:spec.burst ?? 0 });
      this.photoK=spec.L/photoSrc.swim.length;
      this.group.add(this.photo.group);
      this.photo.setCount(N);
    } else if(this.glbMode){
      // —— 骨骼动画模型模式 ——
      const clips=(/** @type {GlbData} */ (glbData)).animations||[];
      // 无动画模型（如静态雕塑）也能跑：仅靠 Boids 位移
      this.template=(/** @type {GlbData} */ (glbData)).template;
      this.swimClip=clips.find((/** @type {any} */ c)=>/Swimming_Normal/i.test(c.name))
        ||clips.find((/** @type {any} */ c)=>/swim/i.test(c.name))||clips[0]||null;
      this.fastClip=clips.find((/** @type {any} */ c)=>/Swimming_Fast/i.test(c.name))||null;   // 受惊冲刺
      this.biteClip=clips.find((/** @type {any} */ c)=>/Attack/i.test(c.name))||null;          // 咬食
      this.fishes=[]; this.mixers=[]; this.actions=[]; this.swimUniforms=[];
      this.phaseU={ value: rand(10) };
      this.causticK={ value:0.22 };            // 鱼体焦散强度（applyNight 调节）
      // 骨骼动画物种走实例化蒙皮（每个子网格 1 次绘制）；静态模型 / 超大网格（锦鲤）退回逐条 SkinnedMesh
      const bake=this.swimClip ? bakeFishPose(this.template, { swim:this.swimClip, fast:this.fastClip, bite:this.biteClip }) : null;
      if(bake){
        this.vat=new VatFish(bake, { capacity:this.capacity, causticK:this.causticK, castShadow:spec.L>=0.2, tint:spec.id==='koi' });   // 小鱼不投影：同旧路径
        this.group.add(this.vat.group);
        this.vat.setCount(N);
        this.vatT=new Float32Array(this.capacity*3);
        for(let i=0;i<N;i++) this._initVatPhase(i);
      } else for(let i=0;i<N;i++) this._glbFish(i);
    } else {
    // —— 程序化模式（GLB 加载失败的兜底） ——
    const bodyGeo=buildFishBody(spec);          // 眼睛已烘入体网格
    const finGeo=buildFishFins(spec, profileSampler(spec.profileH), profileSampler(spec.profileW));
    const anim=new Float32Array(this.capacity*2);
    for(let i=0;i<N;i++){ anim[i*2]=rand(6.283); anim[i*2+1]=rand(0.8,1.2); }
    for(const g of [bodyGeo, finGeo])
      g.setAttribute('aAnim', new THREE.InstancedBufferAttribute(anim,2));

    this.phaseU={ value: rand(10) };
    const matBody=new THREE.MeshPhysicalMaterial({
      vertexColors:true, roughness:spec.rough, metalness:spec.metal, envMapIntensity:0.9,
      normalMap:scaleNormalTex, normalScale:new THREE.Vector2(spec.scaleI,spec.scaleI),
      iridescence:spec.irid, iridescenceIOR:1.3,
      clearcoat:0.55, clearcoatRoughness:0.35 });
    injectSwim(matBody, spec, this.phaseU, spec.id, false);
    const matFin=new THREE.MeshStandardMaterial({
      vertexColors:true, roughness:0.6, metalness:0.05,
      transparent:true, opacity:spec.finOpacity, alphaMap:finAlphaTex,
      side:THREE.DoubleSide, depthWrite:false });
    injectSwim(matFin, spec, this.phaseU, spec.id, true);

    // 焦散叠加到鱼体（与游动形变合成同一个 onBeforeCompile）
    const swimCompile=matBody.onBeforeCompile;
    injectCaustics(matBody, 0.22, 'fish_'+spec.id);
    const causticCompile=matBody.onBeforeCompile;
    matBody.onBeforeCompile=(/** @type {any} */ sh)=>{ (/** @type {any} */ (causticCompile))(sh); (/** @type {any} */ (swimCompile))(sh); };
    matBody.customProgramCacheKey=()=> 'swimcau_'+spec.id;
    const depthMat=new THREE.MeshDepthMaterial({ depthPacking:THREE.RGBADepthPacking });
    injectSwim(depthMat, spec, this.phaseU, spec.id, false);

    this.mesh=new THREE.InstancedMesh(bodyGeo, matBody, this.capacity);
    this.mesh.count=N;
    this.mesh.castShadow=true;
    this.mesh.customDepthMaterial=depthMat;
    this.mesh.frustumCulled=false;
    this.finMesh=new THREE.InstancedMesh(finGeo, matFin, this.capacity);
    this.finMesh.count=N;
    this.finMesh.frustumCulled=false;
    const eye=fishEyeLayout(spec);
    const eyeGeo=new THREE.SphereGeometry(1,10,8);
    const eyeMat=new THREE.MeshPhysicalMaterial({color:0x111216,roughness:0.22,metalness:0.05,clearcoat:0.9,clearcoatRoughness:0.12});
    this.eyeMesh=new THREE.InstancedMesh(eyeGeo, eyeMat, this.capacity*2);
    this.eyeMesh.count=N*2;
    this.eyeMesh.castShadow=true;
    this.eyeMesh.frustumCulled=false;
    this.eyeInfo=eye;
    this.causticK=matBody.userData.causticK||null;
    this.group.add(this.mesh); this.group.add(this.finMesh); this.group.add(this.eyeMesh);
    }

    this.avgSpeed=spec.minSpeed*2;
    this.pos=[]; this.vel=[]; this.yaw=[]; this.bank=[]; this.smv=[];
    for(let i=0;i<N;i++){
      // 默认缸保持 ±1.7/±0.5（lim.x 最大 2.13，不跨过 2.2）。更大的水体才按活动范围铺开
      const wide=this.lim.x>2.2, h=this.spawnHalf;
      const p=new THREE.Vector3(wide?rand(-h.x,h.x):rand(-1.7,1.7), rand(spec.band[0]+0.05,spec.band[1]-0.05), wide?rand(-h.z,h.z):rand(-0.5,0.5));
      for(let k=0;k<8;k++){                       // 避免出生在岩石里
        if(!obstacles.some(o=>p.distanceTo(o.c)<o.r+0.12)) break;
        p.set(wide?rand(-h.rx,h.rx):rand(-1.3,1.3), rand(spec.band[0]+0.05,spec.band[1]-0.05), wide?rand(-h.rz,h.rz):rand(-0.4,0.4));
      }
      this.pos.push(p);
      const a=rand(6.283);
      this.vel.push(new THREE.Vector3(Math.sin(a),0,Math.cos(a)).multiplyScalar(spec.minSpeed*2));
      this.smv.push(new THREE.Vector3(Math.sin(a),0,Math.cos(a)));   // 平滑朝向（单位向量）
      this.yaw.push(a); this.bank.push(0);
    }
    // 底栖贴底停顿状态（bottomRest 物种启用）
    this.rest = spec.bottomRest
      ? Array.from({length:N},()=>({t:rand(4,10),on:0,dur:0,p:new THREE.Vector3()}))
      : null;
    this.cling = spec.cling ? Array.from({length:N},()=>clingState()) : null;     // 吸玻璃啃藻（小精灵）
    this.breath = spec.breathe ? Array.from({length:N},()=>breathState()) : null; // 迷鳃鱼上水面换气
    this._clingSp={ glass:{x:0,z:0}, gap:spec.H*0.5+0.006, y0:0, y1:0 };
    // 成长体型（当前值缓动到目标值）与咬食计时（容量预分配，addFish 原地追加）
    const cap=this.capacity;
    this.growth=new Float32Array(cap).fill(1);
    if(growth) for(let i=0;i<N;i++) this.growth[i]=growth[i]??1;
    this.growthTarget=new Float32Array(this.growth);
    this.biteT=new Float32Array(cap); this.gulpCool=new Float32Array(cap);   // 刚吃过：短暂不抢，饲料分散到更多鱼
    // 个性统计：均速/转向频率/水层 的指数滑动平均（identity.js 据此出标签）
    this.pSpd=new Float32Array(cap).fill(0.5);
    this.pTurn=new Float32Array(cap).fill(0.3);
    this.pY=new Float32Array(cap).fill(0.5);
    this.obsT=0;
    this.regroupT=0;
    this.baseScale=this.template ? (this.template.scale.x??1) : 1;   // 照片皮没有包裹节点（缩放在 photoK）
    this.glossK=-1; this.setGloss(gloss??0);
    this.update(0.016, { obstacles, pellets:[], excite:0, time:0, schools:[] });
  }

  // 实例化蒙皮：个体相位错开（游动/冲刺随机，咬食置于片段末尾 = 未在咬）
  _initVatPhase(/** @type {number} */ i){
    this.vatT[i*3]=rand(0.8); this.vatT[i*3+1]=rand(0.8); this.vatT[i*3+2]=1;
    if(this.spec.id==='koi'){                      // 同一张贴图的多条锦鲤：冷暖微调，避免"复制粘贴"（同旧路径）
      const w=(i%2)?-1:1;
      this.vat?.setTint(i, 1+w*0.035, 1+w*0.004, 1-w*0.03);
    }
  }

  /** 射线选鱼（实例化路径：骨骼位姿 / 照片皮）：对每条鱼的椭球体求交，返回最近的 { distance, fid } @param {THREE.Ray} ray */
  pickRay(ray){
    const spec=this.spec, inst=this.vat ?? this.photo;
    if(!inst) return null;
    // 椭球半轴按实例矩阵之前的局部坐标：骨骼位姿是"包裹节点内"（体长沿 z，÷baseScale），照片皮是模型米制（体长沿 x，÷photoK）
    const k=this.photo ? this.photoK : this.baseScale;
    const aL=spec.L*0.52/k, aT=Math.max(spec.H, spec.L*0.28)*0.6/k;
    const ax=this.photo ? aL : aT, ay=aT, az=this.photo ? aT : aL;
    /** @type {{distance:number, fid:number}|null} */ let best=null;
    _p0.set(0,0,0);
    for(let i=0;i<spec.count;i++){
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

  // 克隆一条 GLB 鱼并接好动画（构造与 addFish 共用；仅静态模型 / 超大网格走这里）
  _glbFish(/** @type {number} */ i){
    const spec=this.spec;
    const obj=SkeletonUtils.clone(this.template);
    obj.userData.fishIndex=i;
    // 无骨骼动画的静态模型才做程序化尾摆，每条鱼独立相位
    const ph={ value:0 };
    const sway=this.swimClip ? null : { phaseU:ph, L:spec.L, amp:spec.amp, waveK:spec.waveK };
    // 材质共享：动画鱼逐鱼的着色完全一致 → 同物种共用一份装饰材质（196 个材质实例 → 每物种 ~4 份），
    // three 只在材质切换时重传 uniform，蒙皮鱼群的绘制提交开销大幅下降。
    // 例外：锦鲤要逐鱼冷暖微调、静态尾摆模型要逐鱼相位 uniform——仍走逐鱼克隆。
    const shared = this.swimClip && spec.id!=='koi';
    this._matCache ??= new Map();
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
        c.side=THREE.DoubleSide;               // 鳍片是单面几何：双面渲染，避免背向时整片消失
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

  // 大水体才放宽出生点；默认缸的 lim.x≤2.13，仍是原来的中心一小片
  _refreshSpawn(){
    const x=this.lim.x, z=this.lim.z;
    this.spawnHalf = x>2.2
      ? { x:x*0.82, z:z*0.72, rx:x*0.82*0.76, rz:z*0.72*0.8 }
      : { x:1.7, z:0.5, rx:1.3, rz:0.4 };
  }
  /** 换缸但不重建鱼群时更新活动范围 @param {{x:number,z:number}} swim @param {number} yCeil @param {number} waterY @param {{x:number,z:number}|null} [glass] */
  setLimits(swim, yCeil, waterY, glass=null){
    this.lim=swimLimits(this.spec.L, swim);
    this.yCeil=yCeil;
    this.waterY=waterY;
    this.glass=glass;
    this._refreshSpawn();
  }

  // 亲密度入缸：原地追加一条（容量内），从小长大完成"入缸动画"；返回新鱼下标，满了返回 -1
  addFish(){
    const spec=this.spec, i=spec.count;
    if(i>=this.capacity) return -1;
    spec.count=i+1;
    const wide=this.lim.x>2.2, h=this.spawnHalf;
    const p=new THREE.Vector3(wide?rand(-h.x,h.x):rand(-0.6,0.6), spec.band[1]-0.18, wide?rand(-h.z,h.z):rand(-0.3,0.3));
    for(let k=0;k<8;k++){                       // 与出生时一样避开岩石
      if(!this.spawnObstacles.some(o=>p.distanceTo(o.c)<o.r+0.12)) break;
      p.set(wide?rand(-h.rx,h.rx):rand(-1.3,1.3), spec.band[1]-0.18, wide?rand(-h.rz,h.rz):rand(-0.4,0.4));
    }
    const a=rand(6.283);
    this.pos.push(p);
    this.vel.push(new THREE.Vector3(Math.sin(a),0,Math.cos(a)).multiplyScalar(spec.minSpeed*2));
    this.smv.push(new THREE.Vector3(Math.sin(a),0,Math.cos(a)));
    this.yaw.push(a); this.bank.push(0);
    this.rest?.push({t:rand(4,10),on:0,dur:0,p:new THREE.Vector3()});
    this.cling?.push(clingState()); this.breath?.push(breathState());
    this.growth[i]=0.45; this.growthTarget[i]=1;   // 0.45 → 1：几秒内长大
    this.biteT[i]=0; this.gulpCool[i]=rand(0.5,1.5);
    this.pSpd[i]=0.5; this.pTurn[i]=0.3;
    this.pY[i]=(p.y-0.35)/(this.waterY-0.35);
    if(this.photo){ this.gait?.reset(i); this.photo.setCount(i+1); }
    else if(this.vat){ this._initVatPhase(i); this.vat.setCount(i+1); }
    else if(this.glbMode) this._glbFish(i);
    else { this.mesh.count=i+1; this.finMesh.count=i+1; this.eyeMesh.count=(i+1)*2; }
    return i;
  }

  // 亲密度的"光泽度"加成：环境反射与水膜清漆随 k 增强（0..1）
  setGloss(/** @type {number} */ k){
    k=clamp(k,0,1);
    if(k===this.glossK) return;
    this.glossK=k;
    if(this.glbMode){
      this.group.traverse((/** @type {any} */ o)=>{
        if(!o.isMesh) return;
        (Array.isArray(o.material)?o.material:[o.material]).forEach((/** @type {any} */ m)=>{
          if(!m || !('envMapIntensity' in m)) return;
          m.userData._g0??={ env:m.envMapIntensity, cc:m.clearcoat??0 };
          const g0=m.userData._g0;
          m.envMapIntensity=g0.env*(1+0.9*k);
          if('clearcoat' in m) m.clearcoat=Math.min(1, g0.cc+(1-g0.cc)*0.6*k);
        });
      });
      return;
    }
    this.mesh.material.envMapIntensity=0.9+0.7*k;
    this.mesh.material.clearcoat=Math.min(1,0.55+0.3*k);
  }

  /** 个体行为统计（归一化） @param {number} i */
  persona(/** @type {number} */ i){ return { spd:this.pSpd[i], turn:this.pTurn[i], layer:this.pY[i], obs:this.obsT }; }
  /** 全群平均（个性标签的相对基准） */
  personaAvg(){
    const n=this.spec.count;
    if(!n) return { spd:0, turn:0 };
    let s=0,t=0;
    for(let i=0;i<n;i++){ s+=this.pSpd[i]; t+=this.pTurn[i]; }
    return { spd:s/n, turn:t/n };
  }

  setGrowth(/** @type {number} */ i,/** @type {number} */ g){ this.growthTarget[i]=g; }

  // 场景切换/改鱼群时释放：GLB 模式只释放克隆出来的材质（几何与模板共享），程序化模式全部释放
  dispose(){
    this.group.removeFromParent();
    if(this.photo){ this.photo.dispose(); return; }
    if(this.vat){ this.vat.dispose(); return; }   // 材质克隆保留（理由同下）；几何的逐实例属性随 dispose 释放
    if(this.glbMode){
      for(const m of this.mixers) m.stopAllAction();
      // 材质克隆不 dispose：它们没有独占的 GPU 资源，dispose 只会让 three 在最后一个用户释放时删掉着色器程序，
      // 下次切回同一物种又要重新编译（切场景卡顿的主因）。程序按物种 × 变体去重，总数有上限；材质对象随 GC 回收
      for(const f of this.fishes) f.traverse((/** @type {any} */ o)=>{
        if(o.isSkinnedMesh) o.skeleton.dispose();  // 骨骼纹理是独占的 GPU 资源，必须释放（共享骨架重复调用无害）
      });
      return;
    }
    for(const mesh of [this.mesh, this.finMesh, this.eyeMesh]){
      mesh.geometry.dispose(); mesh.material.dispose(); mesh.customDepthMaterial?.dispose(); mesh.dispose();
    }
  }

  // 敲玻璃惊吓：背离敲击点的冲量（越近越猛），趴底的鱼一并惊醒
  startle(/** @type {THREE.Vector3} */ point){
    const spec=this.spec;
    this.regroupT=REGROUP_SECS;
    for(let i=0;i<spec.count;i++){
      _v1.subVectors(this.pos[i],point);
      const d=Math.max(_v1.length(),0.05);
      _v1.divideScalar(d); _v1.y*=0.4;
      _v1.x+=rand(-0.35,0.35); _v1.z+=rand(-0.35,0.35); _v1.normalize();
      const k=spec.maxSpeed*(1.2+1.6*clamp(1.2-d*0.4,0,1));
      this.vel[i].addScaledVector(_v1,k);
      if(this.rest){ const R=this.rest[i]; R.on=0; R.dur=0; R.t=rand(6,12); }
    }
  }

  // 实例化蒙皮的动作混合：三个片段各自相位前进（同旧 mixer 的 timeScale），权重同旧逻辑（和恒为 1）
  _animVat(/** @type {number} */ dt,/** @type {number} */ ts,/** @type {number} */ fastW){
    const vat=/** @type {VatFish} */ (this.vat), sl=vat.bake.slots, N=this.spec.count, T=this.vatT;
    // 小鱼（L<0.2）旧路径的混合器隔帧更新（等效半速）：这里按平均速度等价地每帧推进一半，观感一致且更平滑
    const k=dt*ts*(this.spec.L<0.2 ? 0.5 : 1);
    const iS=k/sl.swim.dur, iF=sl.fast ? k/sl.fast.dur : 0, iB=sl.bite ? k/sl.bite.dur : 0;
    for(let i=0;i<N;i++){
      const o=i*3;
      T[o]=(T[o]+iS)%1;
      if(sl.fast) T[o+1]=(T[o+1]+iF)%1;
      if(sl.bite && T[o+2]<1) T[o+2]=Math.min(1,T[o+2]+iB);
      const b=sl.bite && this.biteT[i]>0 ? Math.sin(Math.PI*(1-this.biteT[i]/BITE_DUR)) : 0;
      const wF=sl.fast ? fastW*(1-b) : 0;
      vat.setAnim(i, T[o], T[o+1], T[o+2], 1-b-wF, wF, b);
    }
    vat.flush();
  }

  // 咬食：向前小冲刺 + （GLB）Attack 动作单次播放
  _bite(/** @type {number} */ i){
    this.biteT[i]=BITE_DUR;
    this.gulpCool[i]=rand(1.4,2.4);
    this.vel[i].addScaledVector(this.smv[i], this.spec.maxSpeed*0.5);
    this.actions?.[i]?.bite?.reset().play();
    if(this.vat) this.vatT[i*3+2]=0;                 // 咬食片段从头播
  }

  update(/** @type {number} */ dt, /** @type {any} */ ctx){
    const spec=this.spec, N=spec.count;
    this.obsT+=dt;
    const fear=ctx.fear??0, sleep=ctx.sleep??0, appetite=ctx.appetite??1, flow=ctx.current??0;
    // 摆频耦合游速（Strouhal 关系）：速度快 → 摆尾快；睡眠减缓、惊吓加快
    this.phaseU.value += dt*spec.beat
      *(0.55+0.95*this.avgSpeed/spec.maxSpeed)*(1+0.7*ctx.excite)*(1-0.5*sleep)*(1+fear);
    const calm=1-0.6*sleep;                       // 夜间睡眠：整体减速 60%
    const maxS=spec.maxSpeed*(1+0.8*ctx.excite+1.6*fear)*calm;
    const minS=spec.minSpeed*calm*(1+2*fear);
    const social=1-0.85*fear;                     // 惊吓削弱群聚 → 四散，衰减后重新聚拢
    const wander=spec.wander*(1-0.85*sleep);
    // 食欲决定是否觅食与感知半径；惊吓期间不觅食
    const hunting=spec.hunts && ctx.pellets.length>0 && fear<0.15 && appetite>0.02;
    const senseR=spec.senseR*appetite;
    const lure=ctx.lure && ctx.lure.k>0.02 ? ctx.lure : null;   // 逗鱼光点（受惊的鱼不玩）
    const sleepK=0.3;
    // 惊吓消退后：短时向全群中心回聚（局部 Boids 聚合半径不足以把散开的鱼拉回）
    let regroup=0;
    if(this.regroupT>0){
      this.regroupT-=dt;
      if(fear<0.2){
        regroup=0.9*spec.wCoh*Math.min(1,this.regroupT/REGROUP_SECS*2);
        _center.set(0,0,0); for(const q of this.pos) _center.add(q); _center.divideScalar(N);
      }
    }
    let speedSum=0;

    for(let i=0;i<N;i++){
      const p=this.pos[i], v=this.vel[i];
      _acc.set(0,0,0);
      // 底栖贴底停顿：定时趴沙 2~3 秒
      const R=this.rest?this.rest[i]:null;
      // 水层下界：底栖种（hug）贴着沙面起伏，其余按 band
      const sandHere=groundY(p.x,p.z);
      const col=columnBand(spec.band, sandHere, this.yCeil, spec.H, spec.hug);
      const floorY=spec.hug!=null ? sandHere+spec.hug+spec.H*0.5 : col.band[0];
      let resting=false;
      // 吸玻璃（小精灵）：自然水域没有玻璃、受惊时松开
      const C=this.cling ? this.cling[i] : null;
      let clinging=false;
      if(C){
        const sp=this._clingSp;
        if(this.glass){ sp.glass.x=this.glass.x; sp.glass.z=this.glass.z; sp.y0=col.floor+0.1; sp.y1=this.yCeil-0.2; }
        clinging=stepCling(C, p, v, _hab, dt, ctx.time*0.9+i*1.7, this.glass && fear<0.3 ? sp : null, Math.random);
      }
      const stuck=clinging && /** @type {any} */ (C).mode===2;
      if(R && !clinging){
        R.t-=dt;
        if(!R.on){
          if(R.t<=0 && p.y<floorY+0.25){ R.on=1; R.dur=rand(2,3.2);
            R.p.set(p.x,0,p.z); R.p.y=groundY(p.x,p.z)+0.03; }
          else if(R.t<=0){ R.t=2; }
        }
        if(R.on){ R.dur-=dt; resting=R.dur>0; if(!resting){ R.on=0; R.t=rand(9,18); } }
      }

      boidsAccumulate(i, this.pos, this.vel, spec, social, _acc, _sep, _ali, _coh, ctx.grid, this, wallFlat(p, this.lim));   // 墙边压扁，免得立成竖柱
      crossSeparate(this, i, ctx.schools, _acc, ctx.grid);   // 异种：仅分离（体型悬殊时小鱼推不动大鱼）
      wanderAcc(_acc, ctx.time, i, wander);       // 漫游：低频缓变，直线巡航为主
      if(flow && !resting){                       // 顶流（趋流性）：迎着水流游、对地速度约为 0，前后缓缓进退
        // 相对水的目标速度 = 水流推送量 ×(1±0.35)：平均对地静止（此前恒逆游 minS×2.2，比水流快，全挤到上游玻璃）
        const hold=FLOW_PUSH*Math.abs(flow)*(1+0.35*Math.sin(ctx.time*0.35+i*2.3));
        _acc.x+=(-Math.sign(flow)*hold-v.x)*1.2*social;
      }
      if(sleep>0) _acc.y+=(col.band[0]+(col.band[1]-col.band[0])*sleepK-p.y)*0.8*sleep;  // 夜间沉向水层带下部休息
      if(regroup>0) _acc.addScaledVector(_v1.subVectors(_center,p), regroup);
      if(spec.territory && !hunting){                // 领地盘旋（觅食时让位）：椭圆，缸深方向窄，整圈都在活动范围内
        const [tx, , tz, rx, rzRaw]=spec.territory;     // [x, y(未用), z, x 半径, z 半径]
        const rz=rzRaw??rx;
        const ex=(p.x-tx)/rx, ez=(p.z-tz)/rz;           // 归一化到单位圆
        const d=Math.hypot(ex,ez)||1e-4;
        if(d>1){ const s=(d-1)*3; _acc.x-=ex/d*s*rx; _acc.z-=ez/d*s*rz; }     // 越界弹簧拉回
        else if(d<0.5){ _acc.x+=ex/d*0.5; _acc.z+=ez/d*0.5; }                  // 防塌中心
        _acc.x+=(-ez/d)*0.45*rx/Math.max(rx,rz); _acc.z+=(ex/d)*0.45*rz/Math.max(rx,rz);   // 切向绕圈
      }
      // 迷鳃鱼换气：上浮期间水层上限放到水面
      const B=this.breath ? this.breath[i] : null;
      const surfY=this.waterY-spec.H*0.35;
      const breathing=B ? stepBreath(B, p, v, _acc, dt, surfY, fear<0.1 && !resting, Math.random, ctx.onGulp) : false;
      let band=col.band;
      if(breathing){ _band[0]=col.band[0]; _band[1]=surfY+0.1; band=_band; }
      boundaryAcc(p, band, _acc, this.lim, floorY, v);   // 边界软约束 + 贴墙侧向转弯
      obstacleAcc(p, ctx.obstacles, _acc);        // 障碍
      if(resting){                                // 趴底：忽略社交力，弹簧锚定沙面
        _acc.set(0,0,0);
        _acc.add(_v1.subVectors((/** @type {any} */ R).p,p).multiplyScalar(3));
      }
      if(clinging) _acc.copy(_hab);               // 吸附：游向吸附点 / 贴在玻璃上（群游力全部让位）
      if(this.gulpCool[i]>0) this.gulpCool[i]-=dt;
      let targeting=false;
      if(hunting && !resting && !clinging && !breathing && this.gulpCool[i]<=0){   // 觅食
        const bottomFeeder=spec.hug!=null;
        const best=huntTarget(p, ctx.pellets, senseR, bottomFeeder ? -Infinity : spec.band[0]+0.05, bottomFeeder);
        if(best){
          targeting=true;
          const bd=p.distanceTo(best.p);
          _acc.addScaledVector(_v1.subVectors(best.p,p).normalize(), 2.6);
          if(bd<0.13 && ctx.feeder.consume(best)){ this._bite(i); ctx.onEat?.(this,i); }
        }
      }
      if(lure && !resting && !clinging && !breathing && !targeting && fear<0.3){   // 逗鱼：追光点盘旋，凑近轻咬一口
        const d=lureAcc(p, lure, _acc);
        if(d>=0 && d<NIBBLE_R && Math.random()<dt*1.6){
          this.biteT[i]=BITE_DUR;
          this.vel[i].addScaledVector(this.smv[i], spec.maxSpeed*0.35);
          lure.nibble();
        }
      }

      v.addScaledVector(_acc, dt);
      if(this.gait && !resting && !clinging) v.addScaledVector(this.smv[i], this.gait.thrust[i]*spec.maxSpeed*0.6*dt);   // 冲刺-滑行的速度节奏
      let s=v.length();
      if(s<1e-5 && !stuck){ v.set(rand(-1,1),0,rand(-1,1)).normalize().multiplyScalar(spec.minSpeed); s=v.length(); }
      if(s>maxS) v.multiplyScalar(maxS/s);
      else if(!resting && !stuck && s<minS){
        // 顶流时最低游速放宽到水流推送量附近：否则被抬到 minS，又变成整群往上游挤
        const lo=flow ? Math.min(minS, FLOW_PUSH*Math.abs(flow)*0.65) : minS;
        if(s<lo) v.multiplyScalar(lo/s);
      }
      v.y*=1-Math.min(0.5, dt*0.8);               // 保持水平姿态
      p.addScaledVector(v, dt);
      if(flow && !resting && !stuck) p.x+=flow*dt*FLOW_PUSH; // 水流推送（鱼要一直逆游才能保持位置）
      if(resting) v.multiplyScalar(1-Math.min(1,dt*3));   // 趴底阻尼
      // 硬约束：不出玻璃、不钻沙（沙面按高度场，趴底时可以贴近）
      const sandY=sandHere;
      // 吸玻璃的鱼可以贴到玻璃内壁（鱼心离玻璃 = 半个体高），换气的鱼可以碰到水面
      const gx=clinging && this.glass ? this.glass.x-this._clingSp.gap : this.lim.x+0.06;
      const gz=clinging && this.glass ? this.glass.z-this._clingSp.gap : this.lim.z+0.06;
      p.x=clamp(p.x,-gx,gx);
      p.y=clamp(p.y, resting ? sandY+0.03 : col.floor, breathing ? surfY : this.yCeil);
      p.z=clamp(p.z,-gz,gz);
      speedSum+=v.length();

      // 平滑朝向：速度方向低通滤波（帧率无关），转弯呈弧线而非瞬时甩头
      const sLen=v.length();
      if(sLen>1e-5){
        _v3.copy(v).divideScalar(sLen);
        this.smv[i].lerp(_v3, 1-Math.exp(-dt*(spec.turn||3.2))).normalize();
      }
      const hd=this.smv[i];
      const yaw=Math.atan2(hd.x,hd.z);
      const yawRate=wrapPI(yaw-this.yaw[i])/Math.max(dt,1e-4);
      this.yaw[i]=yaw;
      const bankT=clamp(-yawRate*0.45,-0.6,0.6);
      this.bank[i]+=(bankT-this.bank[i])*Math.min(1,dt*5);
      // 个性统计：均速/转向频率/水层 的滑动平均（≈12 秒时间常数，帧率无关）
      // 水层按整个水柱归一（0.35≈沙面 .. 水面），底栖种的"底栖宅"才名副其实
      const pk=1-Math.exp(-dt*0.085);
      this.pSpd[i]+=(Math.min(s/spec.maxSpeed,1.5)-this.pSpd[i])*pk;
      this.pTurn[i]+=(Math.min(Math.abs(yawRate),8)/8-this.pTurn[i])*pk;
      this.pY[i]+=((p.y-0.35)/(this.waterY-0.35)-this.pY[i])*pk;
      this.growth[i]+=(this.growthTarget[i]-this.growth[i])*Math.min(1,dt*1.5);
      if(this.biteT[i]>0) this.biteT[i]=Math.max(0,this.biteT[i]-dt);

      if(this.photo){
        // 模型头朝 +X：lookAt 让 +Z 对准游向，再绕自身 Y 转 -90° 把 +X 转过去
        _dummy.position.copy(p);
        _dummy.scale.setScalar(this.photoK*this.growth[i]);
        const hl=Math.hypot(hd.x,hd.z);
        if(hl>1e-3) _v2.set(p.x+hd.x, p.y+clamp(hd.y,-PITCH_MAX*hl,PITCH_MAX*hl), p.z+hd.z);
        else _v2.set(p.x+Math.sin(this.yaw[i]), p.y, p.z+Math.cos(this.yaw[i]));
        _dummy.lookAt(_v2);
        _dummy.rotateZ(this.bank[i]*0.5);
        _dummy.rotateY(-HALF_PI);
        if(C && C.w>0.002){                       // 吸在玻璃上：头沿 f、背朝缸内（腹面贴玻璃），啃藻时头轻轻左右摆
          _pm.makeBasis(C.f, C.n, _v3.crossVectors(C.f, C.n));
          _q1.setFromRotationMatrix(_pm).premultiply(_q2.setFromAxisAngle(C.n, Math.sin(ctx.time*5+i)*0.08));
          _dummy.quaternion.slerp(_q1, C.w);
        }
        _dummy.updateMatrix();
        this.photo.setMatrix(i,_dummy.matrix);
        const bite=this.biteT[i]>0 ? Math.sin(Math.PI*(1-this.biteT[i]/BITE_DUR)) : 0;
        /** @type {PhotoGait} */ (this.gait).step(i, dt, sLen/spec.L, yawRate, fear, bite,
          resting || (C && C.w>0.5) ? 1 : 0, (1+0.4*ctx.excite)*(1-0.45*sleep));
      } else if(this.vat){
        _dummy.position.copy(p);
        _dummy.scale.setScalar(this.baseScale*this.growth[i]);
        _v2.copy(p).add(hd);
        _dummy.lookAt(_v2);
        _dummy.rotateZ(this.bank[i]*0.5);
        _dummy.updateMatrix();
        this.vat.setMatrix(i,_dummy.matrix);
      } else if(this.glbMode){
        const obj=this.fishes[i];
        obj.position.copy(p);
        obj.scale.setScalar(this.baseScale*this.growth[i]);
        _v2.copy(p).add(hd);
        obj.lookAt(_v2);
        obj.rotateZ(this.bank[i]*0.5);
      } else {
      _dummy.position.copy(p);
      _dummy.scale.setScalar(this.growth[i]);
      _v2.copy(p).add(hd);
      _dummy.lookAt(_v2);
      _dummy.rotateZ(this.bank[i]);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i,_dummy.matrix);
      this.finMesh.setMatrixAt(i,_dummy.matrix);
      for(let ei=0;ei<2;ei++){
        const side=ei===0?1:-1;
        const eye=(/** @type {any} */ (this.eyeInfo));
        _eyeLocal.makeTranslation(side*eye.x,eye.y,eye.z);
        _eyeLocal.scale(_v3.set(eye.re*0.74,eye.re*0.74,eye.re*0.74));
        _eyeM.multiplyMatrices(_dummy.matrix,_eyeLocal);
        this.eyeMesh.setMatrixAt(i*2+ei,_eyeM);
      }
      }
    }
    this.avgSpeed+=((speedSum/N)-this.avgSpeed)*Math.min(1,dt*2);
    if(this.photo){
      /** @type {PhotoGait} */ (this.gait).write(this.photo.swimAttr, this.photo.finAttr, N);
      this.photo.flush();
      return;
    }
    if(this.glbMode){
      // 摆尾频率随速度/兴奋度加快（对应程序化模式的 Strouhal 逻辑）
      const ts=(0.75+1.5*(this.avgSpeed/spec.maxSpeed)+0.9*ctx.excite)*(1-0.5*sleep);
      // 动作混合：游动 ↔ 冲刺按惊吓度，咬食按包络临时压过两者（权重归一化混合）
      const fastW=clamp(fear*1.5,0,1);
      if(this.vat){ this._animVat(dt, ts, fastW); return; }
      // 小鱼（L<0.2）的动画混合器隔帧更新：30Hz 尾摆在小体型上无感，省一半骨骼矩阵计算
      this._mixPar^=1;
      const step=this.spec.L<0.2 && this._mixPar ? 0 : dt;
      for(let i=0;i<this.mixers.length;i++){
        const a=this.actions[i], b=this.biteT[i]>0 ? Math.sin(Math.PI*(1-this.biteT[i]/BITE_DUR)) : 0;
        if(a.fast){ a.fast.setEffectiveWeight(fastW*(1-b)); a.swim.setEffectiveWeight((1-fastW)*(1-b)); }
        else a.swim.setEffectiveWeight(1-b);
        a.bite?.setEffectiveWeight(b);
        if(step>0){ const m=this.mixers[i]; m.timeScale=ts; m.update(step); }
      }
      for(const s of /** @type {any[]} */ (this.swimUniforms)) s.u.value=this.phaseU.value+s.off;
      return;
    }
    this.mesh.instanceMatrix.needsUpdate=true;
    this.finMesh.instanceMatrix.needsUpdate=true;
    this.eyeMesh.instanceMatrix.needsUpdate=true;
  }
}
