// @ts-check
import { SPECIES } from '../entities/fish/species.js';
import { SPECIES_META } from '../entities/fish/species-meta.js';
import { cloneDoc } from '../scenes/scene-doc.js';

/* ================================================================
 * 亲密度里程碑发鱼（care.milestoneDue → runtime.addFish → store.save）
 * 攒够全缸累计饲料数就原地给缸里添一条新鱼，不重建鱼群；
 * 领取顺序按当前在场的物种轮转（从 bondLevel 取模起头），缸满则里程碑转为光泽度
 *
 * 落盘顺序（localStorage 没有跨键事务）：
 * 1. 场景文档（新鱼数 + milestones）一次 setItem 写入——这是提交点；
 *    失败则撤回加鱼、不消耗里程碑、退避 RETRY_MS 后再试，不提示成功
 * 2. 再消耗 care 里程碑并落盘；这一步失败或两次写之间重载，
 *    下次 createCare 以文档里的 milestones 为下限，同一里程碑不会领两次
 * 存档只读（另一个窗口持锁 / 场景存档来自更新版本）时不领取：提交点写不进去，
 * 新鱼只活在内存里，每次打开都会再"入缸"一次并提示；里程碑留给能写盘的窗口
 * ================================================================ */

const RETRY_MS=30000;

/**
 * @param {{ runtime:any, store:any, toast:(msg:string)=>void, sound:{ arrival:()=>void }, updateHud:()=>void,
 *   now?:()=>number, retryMs?:number }} deps
 *   副作用全部显式传入：runtime 加鱼 / 差量应用、store 落盘、toast 提示、sound 音效、updateHud 刷新圆环
 */
export function createArrival({ runtime, store, toast, sound, updateHud, now=()=>Date.now(), retryMs=RETRY_MS }){
  let retryAt=-Infinity;

  /** 领取当前里程碑：先试按轮转顺序加一条鱼；没有物种能再加就把里程碑转为光泽度
   * @returns {boolean} 本次是否领取了里程碑 */
  function grant(){
    const care=runtime.care;
    if(store.readOnly || now()<retryAt || !care.milestoneDue()) return false;
    const present=SPECIES.filter(s=>runtime.doc.fish[s.id]>0);
    const start=care.bondLevel%Math.max(1,present.length);
    const before=cloneDoc(runtime.doc);
    for(let k=0;k<present.length;k++){
      const spec=present[(start+k)%present.length];
      if(!runtime.addFish(spec.id)) continue;
      runtime.doc.milestones=care.bondLevel+1;
      let saved;
      try{ saved=store.save(runtime.doc); }
      catch(err){
        console.warn('[bond] 入缸存档失败，撤回本次加鱼', err);
        runtime.apply(before);                  // 文档与鱼群回到落盘前；里程碑保留，稍后再发
        retryAt=now()+retryMs;
        toast('新鱼暂时没能入缸：存储空间可能已满，稍后再试');
        return false;
      }
      care.takeMilestone();
      care.save();
      runtime.apply(saved);                     // 计数已同步到文档：差量应用不会重建鱼群
      toast(`亲密度 Lv.${care.bondLevel}：一条${SPECIES_META[spec.id].name}入缸了`);
      sound.arrival();
      updateHud();
      return true;
    }
    care.takeMilestone();                       // 缸满了：里程碑转为光泽度
    return true;
  }
  return { grant };
}
