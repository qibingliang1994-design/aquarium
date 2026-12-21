// 默认用独立重建版。保留旧对照链接：fishV2=0 是 Phase 4，单独 fishV2=1 是早期样板。
const query = new URLSearchParams(globalThis.location?.search);
export const FISH_V2 = query.get('fishV2') !== '0';
const studio = query.has('sculpt') ? query.get('sculpt') === '1' : !query.has('fishV2');

/** 页面加载和验收缓存共用同一条模型路径。 */
export function fishModelDir(name){
  if(!FISH_V2 || !['fish_cardinal','fish_clown','fish_angelfish'].includes(name)) return name;
  return (studio ? 'studio/' : 'slice/')+name;
}
