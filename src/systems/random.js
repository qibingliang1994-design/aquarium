// @ts-check
/* ================================================================
 * 可控随机源（迁移阶段 8）：模拟侧（鱼群、步态、习性、天气、特效粒子、逗鱼光、饲料）统一从这里取随机数
 * - 默认每次调用时现取 Math.random()（晚绑定）：测试里 mock Math.random 照样生效，同种子轨迹快照不变
 * - seedRandom(n)：换成 mulberry32 序列，相同种子 + 相同输入 → 相同模拟（回放 / 宣传片 / 调试）；
 *   three 的 uuid、编辑器新物件种子、场景 id、音效仍走 Math.random，多建几个对象不会错开回放
 * - makeRng 也住在这里（utils 转出），场景物件"同种子同模样"用的是独立序列，不受全局源影响
 * ================================================================ */

/** 可复现随机数（mulberry32）：同一 seed 生成同一序列，场景物件据此"同种子同模样"
 * @param {number} seed @returns {()=>number} [0,1) */
export function makeRng(seed){
  let a=(seed>>>0)||0x9e3779b9;
  return ()=>{
    a=(a+0x6d2b79f5)>>>0;
    let t=a;
    t=Math.imul(t^(t>>>15), t|1);
    t^=t+Math.imul(t^(t>>>7), t|61);
    return ((t^(t>>>14))>>>0)/4294967296;
  };
}

/** @type {(()=>number)|null} */
let source=null;

/** 模拟用的 [0,1) 随机数 @returns {number} */
export function random(){ return source ? source() : Math.random(); }

/** 换随机源（null = 回到 Math.random） @param {(()=>number)|null} fn @returns {(()=>number)|null} 之前的源 */
export function setRandomSource(fn){
  const prev=source;
  source=fn;
  return prev;
}

/** 用种子定下随机源（null = 回到 Math.random） @param {number|null} seed @returns {(()=>number)|null} 之前的源 */
export function seedRandom(seed){ return setRandomSource(seed===null ? null : makeRng(seed)); }

/** 当前是否用着种子源 */
export const isSeeded=()=>source!==null;
