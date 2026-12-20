/* 玻璃的动态：弹簧与形变（纯函数，不碰 DOM 和显卡） */

/** @typedef {{ x:number, y:number, w:number, h:number, r:number }} Box 左上角、宽高、圆角 */
const TAU = Math.PI*2, STEP = 1/240;

/** 一维弹簧。hz 越大越快，damp = 1 不回弹 @param {number} [x] @param {number} [hz] @param {number} [damp] */
export function spring(x=0, hz=3, damp=0.8){
  return {
    x, v:0, get still(){ return this.v===0; },
    snap(/** @type {number} */ to){ this.x = to; this.v = 0; },
    /** 小步积分：掉帧时也稳定，结果与帧率基本无关 @param {number} to @param {number} dt @param {number} [f] 临时换快慢 @param {number} [c] 临时换阻尼 */
    step(to, dt, f=hz, c=damp){
      const w = TAU*f; for(let t=Math.min(dt, 0.1);t>1e-6;t-=STEP){ const h = Math.min(t, STEP); this.v += (w*w*(to-this.x)-2*c*w*this.v)*h; this.x += this.v*h; }
      if(Math.abs(to-this.x)<1e-3 && Math.abs(this.v)<1e-2) this.snap(to); return this.x;
    },
  };
}
const mix = (a, b, t) => a+(b-a)*t;
export const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x-a)/(b-a))); return t*t*(3-2*t); };
/** 从按钮长成面板：中心先走，尺寸随后，像一滴水被拉出来。t 可以略超 1（回弹） @param {Box} a @param {Box} b @param {number} t @returns {Box} */
export function grow(a, b, t){
  const g = t<1 ? t*t*(1.6-0.6*t) : t, w = Math.max(0, mix(a.w, b.w, g)), h = Math.max(0, mix(a.h, b.h, g)), cx = mix(a.x+a.w/2, b.x+b.w/2, t), cy = mix(a.y+a.h/2, b.y+b.h/2, t);
  return { x:cx-w/2, y:cy-h/2, w, h, r:Math.min(Math.max(mix(a.r, b.r, g), 0), w/2, h/2) };
}
/** 粘连半径：两头等于间距以下（各自独立），中途变大，拉出一段水颈 @param {number} gap @param {number} t */
export const merge = (gap, t) => gap*0.85+52*Math.max(0, 4*t*(1-t));
/** 水滴移动时顺着方向拉长、横向收窄，面积大致不变 @param {Box} b @param {number} v 竖向速度（每秒移动几个自身高度） @returns {Box} */
export function stretch(b, v){
  const k = 1+Math.min(Math.abs(v)*0.022, 0.4), w = b.w/Math.sqrt(k), h = b.h*k; return { x:b.x+(b.w-w)/2, y:b.y+(b.h-h)/2, w, h, r:Math.min(b.r, w/2, h/2) };
}
