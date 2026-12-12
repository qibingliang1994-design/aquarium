// @ts-check
import { cloneDoc } from '../scenes/scene-doc.js';
import { clampTo } from '../scenes/item-reach.js';
import { createHistory } from './history.js';

/* ================================================================
 * 编辑会话（迁移阶段 7）：造景编辑器的"草稿 + 历史 + 保存 / 取消"，不碰 DOM / 指针 / 相机，Node 可测。
 * - 草稿：begin() 时从运行中的场景克隆；所有改动只动草稿，再交给 runtime 差量应用（所见即所得）
 * - 离散提交 commit(mutate)：记快照 → 改草稿 → 应用；没变化不记历史
 * - 连续预览 preview(id, patch)：拖动 / 滑块过程中只轻量移动物件（runtime.moveItem），
 *   endPreview() 松手时记一次历史并完整应用（重算底床和接地点）
 * - 撤销 / 重做、保存、取消前都会先收尾进行中的预览，历史里不会混进半截拖动
 * - save()：写存档失败时会话保持打开、草稿原样（返回 { ok:false, error }），调用方提示后可重试或取消
 * - cancel()：恢复进入编辑时的场景（鱼数被改过也会改回来；成长由 fish-runtime 在同场景内保留）
 * ================================================================ */

/** @typedef {{ ok:true, doc:any } | { ok:false, error:unknown }} SaveResult */

/**
 * @param {{ runtime:{ doc:any, apply:(doc:any)=>void, moveItem:(it:any, preview:boolean)=>void, limitsOf:(id:string)=>any },
 *   store:{ save:(doc:any)=>any }, limit?:number }} deps
 */
export function createEditSession({ runtime, store, limit=60 }){
  /** @type {any} */ let doc=null;
  let open=false, original='', savedJson='';
  /** @type {string|null} */ let liveBefore=null;
  const hist=createHistory(limit);
  const snap=()=>JSON.stringify(doc);
  const itemOf=(/** @type {string|null} */ id)=>doc?.items.find((/** @type {any} */ it)=>it.id===id) ?? null;

  /** 收尾进行中的预览：有变化记一次历史并完整应用 @returns {boolean} 是否有变化 */
  function endPreview(){
    if(liveBefore===null) return false;
    const before=liveBefore;
    liveBefore=null;
    if(before===snap()) return false;
    hist.push(before);
    runtime.apply(doc);
    return true;
  }
  /** @param {boolean} redo */
  function step(redo){
    endPreview();
    const s=redo ? hist.redo(snap()) : hist.undo(snap());
    if(s===null) return false;
    doc=JSON.parse(s);
    runtime.apply(doc);
    return true;
  }

  return {
    get open(){ return open; },
    /** 草稿（撤销 / 重做后是新对象，调用方每次现取） */
    get doc(){ return doc; },
    get previewing(){ return liveBefore!==null; },
    /** 有未保存的改动（含进行中的预览） */
    get dirty(){ return open && (liveBefore!==null || snap()!==savedJson); },
    get canUndo(){ return hist.canUndo; },
    get canRedo(){ return hist.canRedo; },
    itemOf,
    /** 开始编辑当前场景 */
    begin(){
      doc=cloneDoc(runtime.doc);
      original=savedJson=snap();
      liveBefore=null; hist.clear(); open=true;
      return doc;
    },
    /** 一次离散改动 @param {(d:any)=>void} mutate @returns {boolean} 是否有变化 */
    commit(mutate){
      endPreview();
      const before=snap();
      mutate(doc);
      if(snap()===before) return false;
      hist.push(before);
      runtime.apply(doc);
      return true;
    },
    /** 连续改动的一帧：先让运行时按新 rot/s 算出真实包络，再用同一套范围回钳草稿（选中圈与视觉一致）
     * @param {string} id @param {Record<string, number>} patch @returns {any} 被改的物件（不存在则 null） */
    preview(id, patch){
      const it=itemOf(id);
      if(!it) return null;
      liveBefore??=snap();
      Object.assign(it, patch);
      runtime.moveItem(it, true);
      Object.assign(it, clampTo(runtime.limitsOf(it.id), it.x, it.z));
      return it;
    },
    endPreview,
    undo:()=>step(false),
    redo:()=>step(true),
    /** 写存档并应用存档里的规范化版本；失败时会话保持打开 @returns {SaveResult} */
    save(){
      endPreview();
      try{
        const saved=store.save(doc);
        savedJson=snap();
        runtime.apply(saved);
        open=false;
        return { ok:true, doc:saved };
      }catch(error){
        return { ok:false, error };
      }
    },
    /** 放弃草稿，恢复进入编辑时的场景 @returns {any} 恢复成的文档 */
    cancel(){
      liveBefore=null;
      const back=JSON.parse(original);
      runtime.apply(back);
      open=false;
      return back;
    },
  };
}
