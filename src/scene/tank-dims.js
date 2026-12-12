// @ts-check
/* ================================================================
 * 水族箱尺寸：纯常量，无任何依赖
 * 从 scene/tank.js 提取，打断 tank → tank-shells → natural-shells → items/common → tank 的静态循环；
 * 物件材质、鱼群、输入与 tank-bounds 都从这里读，不必拉起整个缸体构建
 * ================================================================ */
/** @type {Readonly<{ W:number, H:number, D:number, glass:number, waterY:number }>} */
export const TANK = Object.freeze({
  W: 4.6, H: 2.2, D: 1.8,          // 玻璃外尺寸
  glass: 0.035,                    // 玻璃厚
  waterY: 1.84,                    // 水面高度
});
