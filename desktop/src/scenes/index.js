/* 场景登记与当前场景。换场景 = 换 ?scene=<id> 重新载入：缸型、探针范围、水色都编进着色器常量，重载最干净
 * 按需加载：只有当前场景的文件会被执行，别的场景写坏了不影响这一个 */
/** @type {Record<string, () => Promise<{ default:import('./schema.js').SceneDef }>>} */
export const SCENES = {
  classic:() => import('./classic.js'),
  planted:() => import('./planted.js'),
  reef:() => import('./reef.js'),
  iwagumi:() => import('./iwagumi.js'),
  donha:() => import('./donha.js'),
  yururi:() => import('./yururi.js'),
  ashy:() => import('./ashy.js'),
  pond:() => import('./pond.js'),
  garden:() => import('./garden.js'),
  lotus:() => import('./lotus.js'),
  river:() => import('./river.js'),
  stream:() => import('./stream.js'),
  outdoor:() => import('./outdoor.js'),
};
/** 界面上的缸名 */
export const SCENE_NAMES = { classic:'经典混养', planted:'荷兰草缸', reef:'珊瑚礁', iwagumi:'ADA 岩组', donha:'苔石山', yururi:'悠然', ashy:'灰色山脉', pond:'锦鲤石庭', garden:'江南园林', lotus:'睡莲池塘', river:'林间小河', stream:'山间溪流', outdoor:'大户外池塘' };
/** @param {string} id */
export const loadScene = async id => (await SCENES[Object.hasOwn(SCENES, id) ? id : 'classic']()).default;
/** 当前场景。着色器源码在模块载入时就要用到它的水色，所以这里顶层等待 */
const query = new URLSearchParams(globalThis.location?.search), id = query.get('scene') ?? 'classic';
export const GYM = import.meta.env?.DEV && (id==='gym_optics' || id==='gym_fish');
export const SCENE = GYM ? (await import('./gym.js')).gymScene(id, query.get('species') ?? undefined, Number(query.get('coat') ?? 0)) : await loadScene(id);
