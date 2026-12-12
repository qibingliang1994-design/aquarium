// @ts-check
/* ================================================================
 * 帧间隔来源（迁移阶段 8，替代 THREE.Clock）：主循环每帧取一次 delta()，交给 frame-clock 拆成画面 / 模拟 / 真实时间
 * - 正常：墙钟间隔（首次为 0）
 * - fix(dt)：钉成固定步长——宣传片逐帧导出、回放、调试用；模拟与墙钟解耦，每帧可复现
 * - release()：回到墙钟，并把起点挪到"现在"，下一帧不会把固定步长期间流逝的墙钟一次补上
 * 只管模拟推进；离线成长（care）、本地时间光照仍按 Date.now() 计，与这里无关
 * ================================================================ */

/** @param {{ now?:()=>number }} [opts] now 返回秒 */
export function createTimeSource({ now=()=>performance.now()/1000 }={}){
  /** @type {number|null} */ let last=null;
  let step=0;
  return {
    /** 本帧间隔（秒） */
    delta(){
      const t=now();
      if(step>0){ last=t; return step; }
      const d=last===null ? 0 : t-last;
      last=t;
      return d;
    },
    /** 钉成固定步长 @param {number} dt 秒，必须 > 0 */
    fix(dt){
      if(!(dt>0)) throw new RangeError(`固定步长必须大于 0：${dt}`);
      step=dt;
    },
    release(){ step=0; last=now(); },
    /** 当前固定步长（没钉则 null） */
    get fixed(){ return step>0 ? step : null; },
  };
}
