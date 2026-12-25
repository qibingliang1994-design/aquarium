// @ts-check
import * as THREE from 'three';
import { clamp } from '../../utils.js';
import { FishSim } from './fish-sim.js';
import { PhotoView, clipView } from './school-views.js';
import { ProceduralView } from './school-view-procedural.js';

/* ================================================================
 * 鱼群门面：一个物种 = 一份模拟（FishSim，纯状态与步进，Node 可跑）+ 一个视图（照片皮 / 实例化蒙皮 / 逐条骨骼 / 程序化）。
 * 对外字段保持拆分前的样子（pos / vel / rest / growth / photo / vat / mesh / pickRay …），
 * 主循环、识鱼卡片、日夜光照、调试钩子都不用改。
 * 换模型（后台模型到位）时传 opts.sim 接手旧模拟：位置、速度、停栖、吸附、换气、咬食、成长原样延续，只换视图。
 * ================================================================ */

/** @typedef {import('./species.js').FishSpec} FishSpec */
/** @typedef {import('./fish-sim.js').Obstacle} Obstacle */
/** @typedef {import('./school-views.js').GlbData} GlbData */
/** glass：玻璃内壁半宽（自然水域为 null：没有玻璃可吸附）；sim / view：换模型时接手的已有模拟与旧视图
 * @typedef {{ growth?:number[], capacity?:number, gloss?:number, swim?:{x:number,z:number}, yCeil?:number, waterY?:number,
 *   glass?:{x:number,z:number}|null, sim?:FishSim, view?:any }} SchoolOpts */

export class School {
  /** @param {FishSpec} spec @param {Obstacle[]} obstacles @param {GlbData|null} glbData @param {SchoolOpts} [opts] */
  constructor(spec, obstacles, glbData, opts={}){
    const prev=opts.sim ?? null;
    if(prev) spec=prev.spec;                     // 接手：沿用旧模拟的物种对象（条数在里面）
    this.glbMode=!!glbData;
    this.sample=!!glbData?.sample;                // 还在用首访小样：原件到了要再换一次
    const capacity=prev ? prev.capacity : Math.max(spec.count, Math.floor(opts.capacity??spec.count), 1);
    // 顺序同拆分前：group → 视图（rand + uuid）→ 模拟（出生点 rand）→ 光泽 → 首帧
    this.group=new THREE.Group();
    const photoSrc=glbData?.photo;
    /** @type {PhotoView|import('./school-views.js').VatView|import('./school-views.js').SkinnedView|ProceduralView} */
    this.view = photoSrc ? new PhotoView(this.group, spec, photoSrc, capacity)
      : glbData ? clipView(this.group, spec, glbData, capacity)
      : new ProceduralView(this.group, spec, capacity);
    this.sim=prev ?? new FishSim(spec, obstacles, { ...opts, capacity });
    if(prev && this.view instanceof PhotoView) this.view.takeGait(opts.view);
    this.spec=this.sim.spec;
    this.capacity=this.sim.capacity;
    this._alias();
    this.glossK=-1; this.setGloss(opts.gloss??0);
    if(prev){
      this.view.adopt(this.sim);
      this.sim.thrust=this.gait?.thrust ?? null;
      this._pose();
    } else {
      this.sim.thrust=this.gait?.thrust ?? null;
      this.update(0.016, { obstacles, pellets:[], excite:0, time:0, schools:[] });
    }
  }

  // 拆分前的字段名直接指向模拟里的同一份数组（数组原地增长，别名一直有效）
  _alias(){
    const s=this.sim, v=/** @type {any} */ (this.view);
    this.pos=s.pos; this.vel=s.vel; this.smv=s.smv; this.yaw=s.yaw; this.bank=s.bank;
    this.rest=s.rest; this.cling=s.cling; this.breath=s.breath;
    this.growth=s.growth; this.growthTarget=s.growthTarget; this.biteT=s.biteT;
    this.pSpd=s.pSpd; this.pTurn=s.pTurn; this.pY=s.pY;
    /** @type {import('../../fish/photo-fish.js').PhotoFish|null} */ this.photo=v.photo ?? null;
    /** @type {import('../../fish/photo-gait.js').PhotoGait|null} */ this.gait=v.gait ?? null;
    /** @type {import('../../fish/fish-vat.js').VatFish|null} */ this.vat=v.vat ?? null;
    /** @type {any} */ this.mesh=v.mesh ?? null;
    /** @type {THREE.Object3D[]} */ this.fishes=v.fishes ?? [];
    /** @type {any} */ this.template=v.template ?? null;
    /** @type {any} */ this.swimClip=v.swimClip ?? null;
    /** @type {any} */ this.fastClip=v.fastClip ?? null;
    /** @type {any} */ this.biteClip=v.biteClip ?? null;
    /** @type {{value:number}|null} */ this.causticK=v.causticK ?? null;
  }

  get avgSpeed(){ return this.sim.avgSpeed; }
  get lim(){ return this.sim.lim; }
  get yCeil(){ return this.sim.yCeil; }
  get waterY(){ return this.sim.waterY; }
  get glass(){ return this.sim.glass; }

  /** 只摆姿态不步进（换模型接手时：新视图先对上当前位置） */
  _pose(){
    const s=this.sim, ctx={ fear:0, sleep:0, excite:0, time:0 };
    for(let i=0;i<s.spec.count;i++) this.view.fish(s, i, 0, ctx);
    s.phaseStep=0;
    this.view.finish(s, 0, ctx);
  }

  /** 射线选鱼（实例化路径：骨骼位姿 / 照片皮）：返回最近的 { distance, fid }；逐条网格 / 程序化返回 null @param {THREE.Ray} ray */
  pickRay(ray){ return this.view.pickRay(ray, this.spec.count); }

  /** @param {{x:number,z:number}} swim @param {number} yCeil @param {number} waterY @param {{x:number,z:number}|null} [glass] */
  setLimits(swim, yCeil, waterY, glass=null){ this.sim.setLimits(swim, yCeil, waterY, glass); }

  // 亲密度入缸：原地追加一条（容量内），从小长大完成"入缸动画"；返回新鱼下标，满了返回 -1
  addFish(){
    const i=this.sim.addFish();
    if(i>=0) this.view.added(this.sim, i);
    return i;
  }

  // 亲密度的"光泽度"加成：环境反射与水膜清漆随 k 增强（0..1）
  /** @param {number} k */
  setGloss(k){
    k=clamp(k,0,1);
    if(k===this.glossK) return;
    this.glossK=k;
    this.view.setGloss(k);
  }

  /** @param {number} i */
  persona(i){ return this.sim.persona(i); }
  personaAvg(){ return this.sim.personaAvg(); }
  /** @param {number} i @param {number} g */
  setGrowth(i, g){ this.sim.setGrowth(i, g); }
  /** @param {THREE.Vector3} point */
  startle(point){ this.sim.startle(point); }

  // 场景切换/改鱼群时释放：模型视图只释放实例与骨骼（材质克隆保留以复用着色器程序），程序化全部释放
  dispose(){
    this.group.removeFromParent();
    this.view.dispose();
  }

  /** 共享网格里放的是 School 本身，同种 / 异种邻居按它识别 @param {number} dt @param {any} ctx */
  update(dt, ctx){ this.sim.step(dt, ctx, this.view, this); }
}
