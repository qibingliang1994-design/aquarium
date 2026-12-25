// @ts-check
import { SPECIES } from '../entities/fish/species.js';
import { createCare } from '../systems/care.js';
import { careKey } from './scene-store.js';
import { FISH_MAX, FISH_TOTAL_MAX } from './scene-doc.js';

/* ================================================================
 * 场景会话里的鱼群与饲养：从 scene-runtime.js 拆出，负责二者的生命周期
 * - schools 数组原地维护（主循环、识鱼卡片、日夜光照持有同一个引用）
 * - 鱼数不变的物种沿用原 School（换缸只改边界），变了才重建；被丢弃的 School 一律 dispose
 * - care 按场景隔离：切景（reset）先 dispose 旧的（落盘 + 摘掉 pagehide 监听），反复切景不累积监听器；
 *   同场景改鱼数只 resize，不重建（编辑器减鱼再取消、只读窗口里都不丢成长）
 * - School 类由调用方传入：真实场景用 entities/fish/school.js，单测用不碰 WebGL 的替身
 * - canSave 原样交给每个 care：场景存档版本只读时饲养存档也不落盘（写锁由 care 自己检查）
 * ================================================================ */

/** @typedef {{ swim:{x:number,z:number}, yCeil:number, waterY:number }} SwimBox */

/**
 * @param {{ School:any, tankGroup:{ add:(o:any)=>void }, glbMap:Record<string, any>, schools:any[], obstacles:any[],
 *   box:()=>SwimBox, glass:()=>({x:number,z:number}|null), onSchools?:()=>void, canSave?:()=>boolean }} deps
 */
export function createFishRuntime({ School, tankGroup, glbMap, schools, obstacles, box, glass, onSchools, canSave }){
  /** @type {any} */ let care=null;
  const countsOf=(/** @type {Record<string, number>} */ fish)=>SPECIES.map(s=>fish[s.id] ?? 0);

  /** @param {any} spec @param {any} model @param {{ sim?:any, view?:any }} [extra] 换模型时接手的旧模拟 */
  function make(spec, model, extra={}){
    const b=box();
    const s=new School(spec, obstacles, model,
      { growth:care.growthArray(spec.id), capacity:FISH_MAX[spec.id] ?? spec.count, gloss:care.glossK(),
        swim:b.swim, yCeil:b.yCeil, waterY:b.waterY, glass:glass(), ...extra });
    tankGroup.add(s.group);
    return s;
  }

  /** 按文档重建鱼群与饲养。reset=true（切场景）全部重生；否则鱼数没变的物种原样保留
   * @param {{ id:string, fish:Record<string, number>, milestones?:number }} doc @param {{ reset?:boolean }} [opts] */
  function set(doc, { reset=false }={}){
    const counts=countsOf(doc.fish);
    const specs=SPECIES.map((s,i)=>({ ...s, count:counts[i] }));
    const key=careKey(doc.id);
    if(!reset && care?.key===key) care.resize(specs);   // 同场景改鱼数：沿用内存里的饲养状态（成长不丢、不重读存档）
    else{ care?.dispose(); care=createCare(specs, { key, milestonesFloor:doc.milestones, canSave }); }
    const b=box();
    const old=new Map(schools.map((/** @type {any} */ s)=>[s.spec.id, s]));
    const next=[];
    for(const spec of specs){
      const prev=old.get(spec.id);
      if(prev && !reset && prev.spec.count===spec.count){ prev.setLimits(b.swim, b.yCeil, b.waterY, glass()); next.push(prev); old.delete(spec.id); continue; }
      if(spec.count<=0) continue;
      next.push(make(spec, glbMap[spec.id]));
    }
    for(const s of old.values()) s.dispose();
    schools.length=0;
    schools.push(...next);
    onSchools?.();
  }

  /** 两份文档的鱼数是否不同（决定差量应用要不要动鱼群）
   * @param {{ fish:Record<string, number> }|null} a @param {{ fish:Record<string, number> }} b */
  const countsDiffer=(a, b)=>!a || countsOf(a.fish).join()!==countsOf(b.fish).join();

  /** 换缸但鱼数没变：只更新游动边界 */
  function relimit(){ const b=box(); for(const s of schools) s.setLimits(b.swim, b.yCeil, b.waterY, glass()); }

  /** 亲密度发鱼：原地给该物种加一条（不重建鱼群），并同步文档计数；调用方负责落盘
   * @param {{ fish:Record<string, number> }} doc @param {string} speciesId */
  function addFish(doc, speciesId){
    const s=schools.find((/** @type {any} */ x)=>x.spec.id===speciesId);
    if(!s || doc.fish[speciesId]==null) return null;
    const total=Object.values(doc.fish).reduce((a,n)=>a+n, 0);
    if(s.spec.count>=s.capacity || total>=FISH_TOTAL_MAX) return null;
    const i=s.addFish();
    if(i<0) return null;
    care?.arrive(speciesId, i);               // 在缸时长从这一刻算起
    doc.fish[speciesId]=s.spec.count;
    return s;
  }

  /** 后台模型到位后，把还在用程序化身体或首访小样的该物种换成原件：新 School 直接接手旧模拟（FishSim），
   * 位置、速度、停栖、吸附、换气、咬食、成长都原样延续，只换渲染视图 @param {string} speciesId */
  function useModel(speciesId){
    const idx=schools.findIndex((/** @type {any} */ s)=>s.spec.id===speciesId);
    const model=glbMap[speciesId], prev=schools[idx];
    if(!prev || !model || !care) return false;
    if(prev.glbMode && !(prev.sample && !model.sample)) return false;   // 已是原件，或小样换小样
    const base=SPECIES.find(s=>s.id===speciesId);
    if(!base) return false;
    const s=make({ ...base, count:prev.spec.count }, model, { sim:prev.sim, view:prev.view });
    prev.dispose();
    schools[idx]=s;
    onSchools?.();
    return true;
  }

  return {
    set, countsDiffer, relimit, addFish, useModel,
    get care(){ return care; },
    fishTotal: () => schools.reduce((/** @type {number} */ a,/** @type {any} */ s)=>a+s.spec.count, 0),
    /** 光泽度变化时刷新全部鱼群（School 内部去重，同值不重设材质） @param {number} k */
    setGloss(k){ for(const s of schools) s.setGloss(k); },
  };
}
