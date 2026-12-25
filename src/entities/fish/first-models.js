// @ts-check
import { modelLoadPlan, speciesModelPath } from './catalog.js';
import { RANK } from '../../systems/media-queue.js';

/* ================================================================
 * 启动时的鱼模：首帧只等在缸鱼，每种取“小样或原件里先到的那个”
 * - 原件已在离线缓存里（回访、断网）：直接等原件，不取小样
 * - 小样取不到或解不开：等原件；原件也失败：null，School 回退程序化鱼
 * - 锦鲤没有小样，不挡首帧：先用程序化身体，原件排在小样之后第一个下载
 * 首帧之后到的原件逐个交给 onLate。纯调度，加载函数由外面传入，Node 可测
 * ================================================================ */

/**
 * @param {Record<string, number>} fish 当前水景的鱼数
 * @param {{ cached:(url:string)=>Promise<boolean>, sample:(id:string)=>Promise<any>,
 *   parse:(raw:any, id:string)=>Promise<any>, original:(ids:string[], rank:(id:string)=>number, onResult:(id:string,model:any)=>void)=>Promise<any>,
 *   queue:{ add:(rank:number, run:()=>Promise<any>, key?:string)=>Promise<any>, promote:(key:string, rank:number)=>void },
 *   onLate:(id:string, model:any)=>void }} deps
 * sample 只管下载（占下载队列），parse 解析。
 * @returns {Promise<Record<string, any>>} 首帧用的模板表，之后仍由 onLate 往里换原件 */
export async function startFishModels(fish, { cached, sample, parse, original, queue, onLate }){
  const { blocking, background }=modelLoadPlan(fish);
  /** @type {Record<string, any>} */ const originals={};
  /** @type {Record<string, any>} */ const map={};
  /** @type {Record<string, (m:any)=>void>} */ const arrived={};
  let building=true;
  const waits=blocking.map(id=>new Promise(ok=>{ arrived[id]=ok; }));
  // 同步登记：贴图小样比这里晚一步登记，不会抢在鱼前面。原件先按普通级别排着，要等它时再提前
  const first=blocking.map((id,i)=>{
    const s=queue.add(RANK.FIRST, async()=>{
      if(!await cached(/** @type {string} */ (speciesModelPath(id)))) return sample(id);
      queue.promote(id, RANK.FIRST);
      return null;
    }).then(raw=>raw ? parse(raw, id) : waits[i]).catch(err=>{
      console.warn('[fish] sample fail:', id, err?.message ?? err);
      queue.promote(id, RANK.FIRST);               // 首帧改等它的原件，不再排队
      return waits[i];
    });
    return Promise.race([s, waits[i].then(m=>m ?? s)]);   // 原件先失败时仍等小样
  });
  const rank=(/** @type {string} */ id)=>blocking.includes(id) ? RANK.TANK : (fish[id] ?? 0)>0 ? RANK.KOI : RANK.OTHER;
  original([...blocking, ...background], rank, (id, model)=>{
    if(building && arrived[id]){ originals[id]=model; arrived[id](model); }
    else onLate(id, model);
  }).catch(err=>console.warn('[fish] 后台模型换装失败，保留现有的鱼', err));

  const got=await Promise.all(first);
  building=false;
  blocking.forEach((id,i)=>{ map[id]=originals[id] ?? got[i] ?? null; });
  return map;
}
