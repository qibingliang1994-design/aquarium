/* 缸型登记，按需加载。每个缸型模块导出 surfaces（要加载的平铺材质名）与 build(kit) */
/** @typedef {{ surfaces:string[], build:(k:ReturnType<typeof import('./kit.js').shellKit>)=>void,
 *   inside?:(o:{ def:import('../scenes/schema.js').SceneDef, lib:any, add:(geo:any, mat:any, solid?:boolean)=>any })=>void }} Shell  inside 可选：水里的固定件，材质用 gMaterial 的缸内默认 */
/** @type {Record<string, () => Promise<Shell>>} */
export const SHELLS = {
  classic:() => import('./classic.js'), rimless:() => import('./rimless.js'), reef:() => import('./reef.js'),
  zen:() => import('./zen.js'), bank:() => import('./bank.js'), ming:() => import('./ming.js'), ada:() => import('./ada.js'),
};
/** @param {string} kind */
export const loadShell = kind => SHELLS[Object.hasOwn(SHELLS, kind) ? kind : 'classic']();
