// @ts-check
/* ================================================================
 * 后台模型迟到：启动只等当前场景用到的物种，其余模型后台补载。
 * 补载完成时用户可能已经切过景——这里把到位的模型并入共享模板表，
 * 再让“当前”场景里仍在用程序化身体的物种原位换上（useModel 自己判断该物种是否在场、是否已是模型模式）；
 * 不在场的物种只进模板表，等以后建 School 时自然用上。失败项（null）不覆盖已有模板、不触发升级
 * ================================================================ */

/**
 * @param {Record<string, any>} glbMap 共享模板表（runtime 持有同一引用，原地并入）
 * @param {Record<string, any>} arrived loadSpeciesModels 的结果，失败项为 null
 * @param {(id:string)=>boolean} useModel 换上模型；该物种不在当前场景或已是模型模式时返回 false
 * @returns {string[]} 本次原位换上模型的物种
 */
export function adoptLateModels(glbMap, arrived, useModel){
  const upgraded=[];
  for(const [id, model] of Object.entries(arrived)){
    if(!model) continue;
    glbMap[id]=model;
    if(useModel(id)) upgraded.push(id);
  }
  return upgraded;
}

/** 迟到模型排队换：每换掉一群在场的鱼（建实例、拆图集、传显卡）歇一口气再换下一种，不把几种的耗时叠进同一帧。
 * start() 之前到的先存着——首帧还在等小样时，别的模型可能已经到了
 * @param {(id:string, model:any)=>boolean} adopt 换上一种，返回是否真的动了在场的鱼
 * @param {()=>Promise<void>} [rest] */
export function createLateQueue(adopt, rest=()=>new Promise(r=>{ setTimeout(r,120); })){
  /** @type {[string, any][]} */ const list=[];
  let running=true;                              // start() 放行
  async function drain(){
    if(running) return;
    running=true;
    for(let next; (next=list.shift());) if(adopt(...next)) await rest();
    running=false;
  }
  return {
    /** @param {string} id @param {any} model 失败为 null */
    push(id, model){ list.push([id,model]); drain(); },
    start(){ running=false; drain(); },
  };
}
