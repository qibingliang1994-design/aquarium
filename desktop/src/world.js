/* 编辑后的统一更新链：画面代理、静态阴影、体素 GI、鱼群避障、时域历史。任何改动硬景的入口都走这里 */
import { voxelize, fillBelow } from './voxelize.js';

export function createWorld({ tank, images, lamps, gi, fish, pipe }){
  let timer = /** @type {any} */ (0), pending = /** @type {string|null} */ (null); const undo = /** @type {{ id:string, before:any }[]} */ ([]);
  const snap = d => JSON.parse(JSON.stringify(d)), defOf = id => tank.hard.get(id).def;
  /** only = 只有这些物件动了（拖动中只有手里这件和苔藓）；不给就是全部 */
  const show = only => { images.refresh(only); lamps.invalidate(); pipe.cut(); };
  const heavy = () => { const v = voxelize(tank.voxParts()); fillBelow(v, tank.bedY, tank.bedAlbedo); gi.revoxel(v); fish?.rebuildSolids?.(tank.solids(), tank.passages(), tank.hosts(), v); };
  /** 全套重算（堆沙、颗粒、水草落点、体素、鱼群），约零点几秒：一次操作只走一遍 */
  const settle = id => { clearTimeout(timer); pending = null; tank.edit(id, {}); show(); heavy(); };
  return {
    /** 只重算体素与探针（改了反照率类 uniform 之后用） */
    relight(){ heavy(); gi.restart(); },
    ids:() => tank.hard.list.filter(e=>e.def).map(e=>({ id:e.id, kind:e.kind, asset:e.def.a })),
    get:id => snap(defOf(id)),
    /** @param {{ live?:boolean, record?:boolean, drop?:string[], then?:()=>any }} [o] live 操作还没停（停手 0.25 s 后自动补全重算，或由 commit 提前做）；record=false 不进撤销栈；drop = 顺便删掉的键；then = 摆好之后再补的一笔（贴壁往里让），画面只刷新一次 */
    edit(id, patch, { live=false, record=true, drop=[], then }={}){
      const d = defOf(id); if(record) undo.push({ id, before:snap(d) }); for(const k of drop) delete d[k];
      const e = tank.edit(id, patch, { live:true }), more = then?.(); if(more) tank.edit(id, more, { live:true }); if(!live){ settle(id); return; }
      show(o=>o===e.hi || o===e.lo || o.name==='moss'); clearTimeout(timer); pending = id; timer = setTimeout(()=>settle(id), 250);
    },
    /** 停手：欠着的重算立刻做掉；已经做过就什么都不做 */
    commit(){ if(pending===null) return false; settle(pending); return true; },
    /** 退回最近 n 步，重算只做一遍 */
    undo(n=1){
      let id = null; while(n-->0 && undo.length){ const u = /** @type {any} */ (undo.pop()), d = defOf(u.id); for(const k of Object.keys(d)) if(!(k in u.before)) delete d[k]; Object.assign(d, u.before); id = u.id; }
      if(id===null) return false; settle(id); return true;
    },
    /** 编辑已保存或放弃：快照不再需要 */
    forget(){ undo.length = 0; },
  };
}
