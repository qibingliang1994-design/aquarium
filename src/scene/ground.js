// @ts-check
// 换壳时接入当前可见网格的三角面插值。鱼、饲料、接地阴影和编辑器共用。
/** @type {(x:number,z:number)=>number} */
let sample=()=>0;

/** @param {(x:number,z:number)=>number} fn */
export function setGround(fn){ sample=fn; }

/** @param {number} x @param {number} z */
export function groundY(x,z){ return sample(x,z); }
