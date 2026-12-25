// @ts-check
/* ================================================================
 * 场景切换流程（淡出 → 落盘活动场景 → 重建 → 预编译 → 淡入），从 main.js 提取以便单测
 * 约束：活动 ID 写盘失败或重建抛错时，活动 ID、渲染内容和遮罩保持一致（回到原场景），
 * 只调用 fail，不调用目标场景的 reveal / then。
 * ================================================================ */

/** @typedef {import('./scene-doc.js').SceneDoc} SceneDoc */
/** @typedef {'switched'|'same'|'busy'|'missing'|'failed'} SwitchResult */

/**
 * @param {{
 *   store:{ get(id:string):SceneDoc|null, readonly activeId:string, activate(id:string):boolean, active():SceneDoc },
 *   fade:{ show():void, hide():void },
 *   prepare?:()=>void,                 // 淡出完成、应用新场景前（清饲料、关识鱼卡等）
 *   apply:(doc:SceneDoc)=>void,        // 把文档应用到渲染（runtime.apply + HUD 同步）
 *   precompile?:()=>Promise<unknown>,  // 黑场期间预编译着色器
 *   reveal?:(id:string, then:(()=>void)|null)=>void,   // 揭幕后：成功回调
 *   fail?:(id:string, err:unknown)=>void,              // 切换失败：提示
 *   fadeMs?:number, maxPrecompileMs?:number,
 * }} deps
 */
export function createSceneSwitcher({ store, fade, prepare=()=>{}, apply, precompile=()=>Promise.resolve(),
  reveal=()=>{}, fail=()=>{}, fadeMs=420, maxPrecompileMs=1500 }){
  let switching=false;
  const wait=(/** @type {number} */ ms)=>new Promise(r=>setTimeout(r, ms));

  /** 回到原场景：活动 ID 回滚（写失败也只影响内存）并尽力重新应用 @param {string} prevId */
  function rollback(prevId){
    if(store.activeId!==prevId) store.activate(prevId);
    try{ apply(store.active()); }
    catch(err){ console.warn('[scene] 回滚后重新应用原场景失败', err); }
  }

  /** @param {string} id @param {{ force?:boolean, then?:(()=>void)|null }} [opts] @returns {Promise<SwitchResult>} */
  async function switchTo(id, { force=false, then=null }={}){
    if(switching) return 'busy';
    if(!store.get(id)) return 'missing';
    if(id===store.activeId && !force){ then?.(); return 'same'; }
    switching=true;
    fade.show();
    await wait(fadeMs);
    const prevId=store.activeId;
    if(!store.activate(id)){
      fade.hide(); switching=false;
      fail(id, new Error('切换水景失败：存储空间可能已满'));
      return 'failed';
    }
    try{
      prepare();
      apply(store.active());
    }catch(err){
      console.warn('[scene] 应用水景失败，回到原场景', err);
      rollback(prevId);
      fade.hide(); switching=false;
      fail(id, err);
      return 'failed';
    }
    // 最多等 maxPrecompileMs，超时照常揭幕（剩下的由首帧同步编译兜底）
    let timer;
    try{
      await Promise.race([precompile(), new Promise(done=>{ timer=setTimeout(done, maxPrecompileMs); })]);
    }catch(err){ console.warn('[scene] 预编译着色器失败', err); }
    finally{ clearTimeout(timer); }
    fade.hide(); switching=false;
    reveal(id, then);
    return 'switched';
  }

  return {
    switchTo,
    get switching(){ return switching; },
  };
}
