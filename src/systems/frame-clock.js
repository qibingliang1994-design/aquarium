// @ts-check
/* ================================================================
 * 帧时钟：把一帧的墙钟间隔拆成三种时间（纯逻辑，Node 单测）
 * - dt：钳到 maxDt 的帧间隔——相机运镜、阻尼、对焦这类“画面时间”用，暂停时照走
 * - simDt：模拟时间增量，暂停时为 0（主循环据此推进 U.time 与鱼群/饲料/特效）
 * - realT：累计真实秒（不钳），自动画质的门槛与迟滞按它计——低帧率下模拟时间会被钳位拖慢
 * FPS 每 fpsWindow 秒出一个样；超过 gap 的大间隔（页面隐藏回来）整窗作废重计
 * 没有真画的帧（暂停停渲）调 skip()：空转的帧率不是渲染帧率，不能拿去报 FPS 或升降画质
 * 原始间隔由调用方给（main 里是 systems/time-source.js 的 delta()，宣传片 / 回放可钉成固定步长）
 * ================================================================ */

/** @typedef {{ rawDt:number, dt:number, simDt:number, realT:number, fps:number|null }} FrameTime */

/** @param {{ maxDt?:number, fpsWindow?:number, gap?:number }} [opts] */
export function createFrameClock({ maxDt=0.05, fpsWindow=0.5, gap=0.5 }={}){
  let realT=0, frames=0, acc=0;
  return {
    /** @param {number} rawDt 墙钟帧间隔（秒） @param {boolean} paused @returns {FrameTime} */
    tick(rawDt, paused){
      const dt=Math.min(rawDt, maxDt);
      realT+=rawDt;
      frames++;
      if(rawDt<=gap) acc+=rawDt; else frames=0;
      /** @type {number|null} */ let fps=null;
      if(acc>=fpsWindow){ fps=Math.round(frames/acc); frames=0; acc=0; }
      return { rawDt, dt, simDt:paused ? 0 : dt, realT, fps };
    },
    /** 本帧没有画：FPS 窗口从下一帧重新开始 */
    skip(){ frames=0; acc=0; },
    get realT(){ return realT; },
  };
}
