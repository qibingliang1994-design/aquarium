// @ts-check

/* ================================================================
 * 镜头呼吸：闲置一会儿后，机位像架在斯坦尼康上一样缓慢漂浮
 * 用户一动（拖拽 / 滚轮 / 点击 / 按键）就用 BACK_S 秒滑回原位（瞬时归零会看到画面一跳），静置 IDLE_S 秒后再用 FADE_S 秒淡入。
 * 偏移只在渲染这一帧加到相机上、渲染完还原（与敲玻璃的镜头轻震同一手法），
 * 所以 OrbitControls、拾取、对焦都只看见原始机位。
 * 三个轴用互不成倍数的慢频率叠加（周期 9~23 s），不会出现肉眼可辨的循环；
 * 幅度按相机到目标的距离缩放——全景时几厘米的浮动，贴近看鱼时相应收小。
 * 纯函数 + 小状态机，不碰 three，Node 单测可直接跑。
 * ================================================================ */

/** 静置多少秒后开始漂浮 */
export const IDLE_S = 7;
/** 淡入时长（秒） */
export const FADE_S = 4;
/** 收回时长（秒） */
export const BACK_S = 0.35;
/** 位置漂浮幅度（× 相机到目标距离）与目标点漂浮幅度（同上；比位置小，主要表现为极轻的视差） */
const AMP_POS = 0.0062, AMP_TGT = 0.0026;

/** 平滑淡入曲线 @param {number} x */
const ease = x => { const k = Math.min(1, Math.max(0, x)); return k*k*(3-2*k); };

/**
 * 给定时间的漂浮偏移（单位：相机到目标的距离）。写进 out，返回 out。
 * @param {number} t 秒
 * @param {{ px:number, py:number, pz:number, tx:number, ty:number }} out
 */
export function driftAt(t, out){
  // 每轴两个正弦叠加：主频 + 一个更慢的包络，避免规则的单摆感
  out.px = AMP_POS*(Math.sin(t*0.43+0.7)*0.7 + Math.sin(t*0.177+2.1)*0.5);
  out.py = AMP_POS*(Math.sin(t*0.31+1.9)*0.45 + Math.sin(t*0.131+0.4)*0.3);
  out.pz = AMP_POS*(Math.sin(t*0.27+4.2)*0.6 + Math.sin(t*0.091+1.3)*0.4);
  out.tx = AMP_TGT*(Math.sin(t*0.23+3.3)*0.8 + Math.sin(t*0.37+0.2)*0.3);
  out.ty = AMP_TGT*(Math.sin(t*0.19+5.1)*0.5);
  return out;
}

/**
 * @param {{ idle?:number, fade?:number }} [opts]
 */
export function createCameraDrift(opts = {}){
  const idleS = opts.idle ?? IDLE_S, fadeS = opts.fade ?? FADE_S;
  let still = 0;           // 静置计时（秒）
  let level = 0;           // 淡入进度 0..1
  let enabled = true;
  const off = { px:0, py:0, pz:0, tx:0, ty:0 };
  return {
    off,
    /** 用户有输入：开始收回并重新计时 */
    poke(){ still = 0; },
    /** @param {boolean} on */
    setEnabled(on){ enabled = on; if(!on) still = 0; },
    get enabled(){ return enabled; },
    /**
     * 每帧推进。hold=true 时（运镜中 / 编辑器 / 拍照）收回并重新计时。
     * 返回当前权重 0..1；off 里是已乘上权重的偏移（单位：相机到目标的距离）。
     * @param {number} dt @param {number} t @param {boolean} hold
     */
    update(dt, t, hold){
      if(hold || !enabled) still = 0; else still += dt;
      level = still>idleS ? Math.min(1, level+dt/fadeS) : Math.max(0, level-dt/BACK_S);
      const w = ease(level);
      driftAt(t, off);
      off.px *= w; off.py *= w; off.pz *= w; off.tx *= w; off.ty *= w;
      return w;
    },
  };
}
