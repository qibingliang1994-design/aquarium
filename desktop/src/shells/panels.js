/* 各缸型灯具发光面的实际分段 [中心 x, 半长]：水面倒影、隔水仰视都按它画，三盏吊灯就映出三段 */
/** @type {Record<string, [number,number][]>} */
export const PANELS = { ada:[[-1.38,0.52],[0,0.52],[1.38,0.52]], reef:[[-1.02,0.91],[1.02,0.91]] };
/** @param {string} kind @returns {[number,number][]} */
export const panelsOf = kind => Object.hasOwn(PANELS, kind) ? PANELS[kind] : [[0,1.95]];
