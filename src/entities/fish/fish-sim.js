// @ts-check
import * as THREE from 'three';
import { rand, clamp, wrapPI } from '../../utils.js';
import { makeRng, random } from '../../systems/random.js';
import { smoothHeading, boidsAccumulate, crossSeparate, wanderAcc, boundaryAcc, obstacleAcc, huntTarget, lureAcc, swimLimits, columnBand, wallFlat, SWIM } from './steering.js';
import { clingState, stepCling, breathState, stepBreath, threadState, stepThread } from './habits.js';
import { TANK } from '../../scene/tank-dims.js';
import { groundY } from '../../scene/ground.js';

/* ================================================================
 * 鱼群模拟（Boids + 转弯侧倾 + 觅食 / 停栖 / 吸玻璃 / 换气 / 成长 / 个性统计）
 * 只有状态和步进，不碰网格、材质与 WebGL，Node 里可以直接跑（tests/school-trajectory.test.js）。
 * 渲染由 School 挂的视图负责（school-views.js / school-view-procedural.js），换模型时模拟原样沿用。
 *
 * 计算顺序是契约：step 每算完一条鱼立刻调用 view.fish(i)，再算下一条。
 * 照片皮步态（PhotoGait）在 fish(i) 里步进、会消耗随机数，并把推力 thrust 反馈进下一帧的速度，
 * 顺序一变，同一种子下的轨迹就不同了。
 * 逐帧零分配：临时向量都在模块级，逐鱼输出（速度 / 转向率 / 是否趴底）写进预分配的数组。
 * ================================================================ */

/** @typedef {import('./species.js').FishSpec} FishSpec */
/** @typedef {{ c:THREE.Vector3, r:number }} Obstacle */
/** 视图接口：fish 在每条鱼模拟完后立刻调用（姿态 / 步态），finish 在全部鱼之后（动画混合、上传），bite 在咬食开始时
 * @typedef {{ fish(sim:FishSim, i:number, dt:number, ctx:any):void, finish(sim:FishSim, dt:number, ctx:any):void, bite?(i:number):void }} FishView */
/** @typedef {{ growth?:number[], capacity?:number, swim?:{x:number,z:number}, yCeil?:number, waterY?:number, glass?:{x:number,z:number}|null }} SimOpts */

export const BITE_DUR=0.35;                // 咬食动作时长（秒）
const NIBBLE_R=0.14;                       // 距光点这么近算"咬到"（逗鱼模式）
const FLOW_PUSH=0.55;                      // 水流把鱼往下游推的比例（相对 env.current）
const REGROUP_SECS=6;                      // 惊散后向鱼群中心回聚的时长

const _v1=new THREE.Vector3(), _acc=new THREE.Vector3(), _sep=new THREE.Vector3(), _ali=new THREE.Vector3(),
      _coh=new THREE.Vector3(), _center=new THREE.Vector3();
/** @type {[number,number]} */ const _band=[0,0];

/** 咬食包络 0..1..0（动作混合权重 / 步态咬合） @param {number} biteT */
export const biteEnvelope = biteT => biteT>0 ? Math.sin(Math.PI*(1-biteT/BITE_DUR)) : 0;

/** 可容纳的最大条数（预分配实例 / 状态数组，addFish 原地入缸不用重建） @param {{count:number}} spec @param {number} [capacity] */
export const capacityOf = (spec, capacity) => Math.max(spec.count, Math.floor(capacity??spec.count), 1);

export class FishSim {
  /** 照片皮步态的推力（视图挂上来；没有则不加） @type {Float32Array|null} */ thrust=null;

  /** @param {FishSpec} spec @param {Obstacle[]} obstacles @param {SimOpts} [opts] */
  constructor(spec, obstacles, { growth, capacity, swim, yCeil, waterY, glass }={}){
    this.spec=spec;
    const N=spec.count;
    this.capacity=capacityOf(spec, capacity);
    this.spawnObstacles=obstacles;               // addFish 出生避让岩石时复用
    this.yCeil=yCeil ?? 1.66;                    // 硬高度上限（默认缸 = 水面下 0.18）
    this.waterY=waterY ?? TANK.waterY;
    /** 玻璃内壁半宽（自然水域为 null：没有玻璃可吸附） @type {{x:number,z:number}|null} */
    this.glass=glass ?? null;
    this.lim=swimLimits(spec.L, swim ?? SWIM);   // 水平活动半宽（按体长离玻璃留距）
    /** @type {{ x:number, z:number, rx:number, rz:number }} */ this.spawnHalf={ x:1.7, z:0.5, rx:1.3, rz:0.4 };
    this._refreshSpawn();
    this.phaseStep=0;                            // 本帧摆尾相位增量（视图各自累加到自己的相位 uniform 上）

    this.avgSpeed=spec.minSpeed*2;
    /** @type {THREE.Vector3[]} */ this.pos=[];
    /** @type {THREE.Vector3[]} */ this.vel=[];
    /** @type {number[]} */ this.yaw=[];
    /** @type {number[]} */ this.bank=[];
    /** 平滑朝向（单位向量） @type {THREE.Vector3[]} */ this.smv=[];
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
      this.smv.push(new THREE.Vector3(Math.sin(a),0,Math.cos(a)));
      this.yaw.push(a); this.bank.push(0);
    }
    // 底栖贴底停顿状态（bottomRest 物种启用）
    /** @type {{ t:number, on:number, dur:number, p:THREE.Vector3 }[]|null} */
    this.rest = spec.bottomRest
      ? Array.from({length:N},()=>({t:rand(4,10),on:0,dur:0,p:new THREE.Vector3()}))
      : null;
    /** @type {import('./habits.js').ClingState[]|null} */
    this.cling = spec.cling ? Array.from({length:N},()=>clingState()) : null;     // 吸玻璃啃藻（小精灵）
    /** @type {import('./habits.js').BreathState[]|null} */
    /** 钻洞状态（有洞时才逐条建） @type {import('./habits.js').ThreadState[]} */
    this.thread = [];
    /** @type {(()=>number)|null} */ this.threadRng = null;
    this.breath = spec.breathe ? Array.from({length:N},()=>breathState()) : null; // 迷鳃鱼上水面换气
    // 吸附选点帧会复用上次的习性力，随鱼群一起保存和回退，避免跨缸或跨轮回放串值。
    this.habitAcc=new THREE.Vector3();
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
    // 逐鱼的本帧输出（视图读）：对水速度、转向角速度、是否趴底。双精度：步态要逐位复现
    this.spd=new Float64Array(cap); this.yawRate=new Float64Array(cap); this.still=new Uint8Array(cap);
    this.obsT=0;
    this.regroupT=0;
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

  /** 亲密度入缸：原地追加一条（容量内）的模拟状态；返回新鱼下标，满了返回 -1（视图随后自己补实例） */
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
    return i;
  }

  /** 个体行为统计（归一化） @param {number} i */
  persona(i){ return { spd:this.pSpd[i], turn:this.pTurn[i], layer:this.pY[i], obs:this.obsT }; }
  /** 全群平均（个性标签的相对基准） */
  personaAvg(){
    const n=this.spec.count;
    if(!n) return { spd:0, turn:0 };
    let s=0,t=0;
    for(let i=0;i<n;i++){ s+=this.pSpd[i]; t+=this.pTurn[i]; }
    return { spd:s/n, turn:t/n };
  }
  /** @param {number} i @param {number} g */
  setGrowth(i, g){ this.growthTarget[i]=g; }

  // 敲玻璃惊吓：背离敲击点的冲量（越近越猛），趴底的鱼一并惊醒
  /** @param {THREE.Vector3} point */
  startle(point){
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

  // 咬食：向前小冲刺；视图同时从头播咬食动作
  /** @param {number} i @param {FishView|null} view */
  _bite(i, view){
    this.biteT[i]=BITE_DUR;
    this.gulpCool[i]=rand(1.4,2.4);
    this.vel[i].addScaledVector(this.smv[i], this.spec.maxSpeed*0.5);
    view?.bite?.(i);
  }

  /**
   * 推进一帧。key 是放进共享网格的那个对象（School 门面放的是自己；纯模拟时就是 sim 本身），同种 / 异种邻居按它识别
   * @param {number} dt @param {any} ctx @param {FishView|null} [view] @param {any} [key]
   */
  step(dt, ctx, view=null, key=this){
    const _hab=this.habitAcc;
    const spec=this.spec, N=spec.count;
    this.obsT+=dt;
    const fear=ctx.fear??0, sleep=ctx.sleep??0, appetite=ctx.appetite??1, flow=ctx.current??0;
    // 摆频耦合游速（Strouhal 关系）：速度快 → 摆尾快；睡眠减缓、惊吓加快
    this.phaseStep = dt*spec.beat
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
    const thrust=this.thrust;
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
        clinging=stepCling(C, p, v, _hab, dt, ctx.time*0.9+i*1.7, this.glass && fear<0.3 ? sp : null, random);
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

      boidsAccumulate(i, this.pos, this.vel, spec, social, _acc, _sep, _ali, _coh, ctx.grid, key, wallFlat(p, this.lim));   // 墙边压扁，免得立成竖柱
      crossSeparate(key, i, ctx.schools, _acc, ctx.grid);   // 异种：仅分离（体型悬殊时小鱼推不动大鱼）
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
      const breathing=B ? stepBreath(B, p, v, _acc, dt, surfY, fear<0.1 && !resting, random, ctx.onGulp) : false;
      let band=col.band;
      if(breathing){ _band[0]=col.band[0]; _band[1]=surfY+0.1; band=_band; }
      boundaryAcc(p, band, _acc, this.lim, floorY, v);   // 边界软约束 + 贴墙侧向转弯
      obstacleAcc(p, ctx.obstacles, _acc);        // 障碍
      if(resting){                                // 趴底：忽略社交力，弹簧锚定沙面
        _acc.set(0,0,0);
        _acc.add(_v1.subVectors(/** @type {any} */ (R).p,p).multiplyScalar(3));
      }
      // 钻洞：缸里有礁拱 / 石桥时才有。自带随机源：没有洞的缸，随机序列与轨迹逐位不变
      if(ctx.passages?.length){
        this.threadRng??=makeRng(7919+spec.count*31);
        const T=this.thread[i]??=threadState(this.threadRng);
        const playful=!resting && !clinging && !breathing && fear<0.1 && sleep<0.3 && !lure && !hunting;
        const m=stepThread(T, p, v, _hab, dt, ctx.passages, { H:spec.H, speed:spec.maxSpeed*0.55*calm, floor:col.floor, lim:this.lim }, playful, this.threadRng);
        if(m){ _acc.copy(_hab); if(m===1) obstacleAcc(p, ctx.obstacles, _acc); }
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
          if(bd<0.13 && ctx.feeder.consume(best)){ this._bite(i, view); ctx.onEat?.(key,i); }
        }
      }
      if(lure && !resting && !clinging && !breathing && !targeting && fear<0.3){   // 逗鱼：追光点盘旋，凑近轻咬一口
        const d=lureAcc(p, lure, _acc);
        if(d>=0 && d<NIBBLE_R && random()<dt*1.6){
          this.biteT[i]=BITE_DUR;
          this.vel[i].addScaledVector(this.smv[i], spec.maxSpeed*0.35);
          lure.nibble();
        }
      }

      v.addScaledVector(_acc, dt);
      if(thrust && !resting && !clinging) v.addScaledVector(this.smv[i], thrust[i]*spec.maxSpeed*0.6*dt);   // 冲刺-滑行的速度节奏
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
      // 吸玻璃的鱼可以贴到玻璃内壁（鱼心离玻璃 = 半个体高），换气的鱼可以碰到水面
      const gx=clinging && this.glass ? this.glass.x-this._clingSp.gap : this.lim.x+0.06;
      const gz=clinging && this.glass ? this.glass.z-this._clingSp.gap : this.lim.z+0.06;
      p.x=clamp(p.x,-gx,gx);
      p.z=clamp(p.z,-gz,gz);
      const sandY=groundY(p.x,p.z);              // 流水与游动后，陡坡上的新高度可能已高于上一帧的鱼腹
      const bottom=resting ? sandY+0.03 : Math.max(col.floor,sandY+spec.H*0.5+0.02);
      p.y=clamp(p.y, bottom, breathing ? surfY : this.yCeil);
      speedSum+=v.length();

      // 平滑朝向：速度方向低通滤波（帧率无关），转弯呈弧线而非瞬时甩头
      const sLen=v.length();
      const yaw=smoothHeading(this.smv[i],this.yaw[i],v,spec.turn||3.2,dt);
      const yawRate=wrapPI(yaw-this.yaw[i])/Math.max(dt,1e-4);
      this.yaw[i]=yaw;
      const bankT=clamp(-yawRate*0.45,-0.6,0.6);
      this.bank[i]+=(bankT-this.bank[i])*(1-Math.exp(-dt*5));
      // 个性统计：均速/转向频率/水层 的滑动平均（≈12 秒时间常数，帧率无关）
      // 水层按整个水柱归一（0.35≈沙面 .. 水面），底栖种的"底栖宅"才名副其实
      const pk=1-Math.exp(-dt*0.085);
      this.pSpd[i]+=(Math.min(s/spec.maxSpeed,1.5)-this.pSpd[i])*pk;
      this.pTurn[i]+=(Math.min(Math.abs(yawRate),8)/8-this.pTurn[i])*pk;
      this.pY[i]+=((p.y-0.35)/(this.waterY-0.35)-this.pY[i])*pk;
      this.growth[i]+=(this.growthTarget[i]-this.growth[i])*Math.min(1,dt*1.5);
      if(this.biteT[i]>0) this.biteT[i]=Math.max(0,this.biteT[i]-dt);
      this.spd[i]=sLen; this.yawRate[i]=yawRate; this.still[i]=resting ? 1 : 0;
      view?.fish(this, i, dt, ctx);
    }
    this.avgSpeed+=((speedSum/N)-this.avgSpeed)*Math.min(1,dt*2);
    view?.finish(this, dt, ctx);
  }
}
