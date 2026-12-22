// 默认用独立重建版。保留旧对照链接：fishV2=0 是 Phase 4，单独 fishV2=1 是早期样板。
const query = new URLSearchParams(globalThis.location?.search);
export const FISH_V2 = query.get('fishV2') !== '0';
const studio = query.has('sculpt') ? query.get('sculpt') === '1' : !query.has('fishV2');

/** 十种原生鱼默认也用独立版，加 fishV2 参数回到 Phase 4 */
const WILD = ['bitterling','panda','pearl','tanichthys','harlequin','rummy','chromis','ytang','btang','mandarin'].map(id=>`fish_${id}`);

/** 页面加载和验收缓存共用同一条模型路径。 */
export function fishModelDir(name){
  // 新增鱼没有旧版。锦鲤和琉金保留 fishV2=0 的原模型对照。
  if(['fish_ranchu','fish_guppy'].includes(name) || (FISH_V2 && ['fish_koi','fish_gold'].includes(name))) return 'studio/'+name;
  if(WILD.includes(name)) return studio ? `studio/${name}` : name;
  if(!FISH_V2 || !['fish_cardinal','fish_clown','fish_angelfish'].includes(name)) return name;
  return (studio ? 'studio/' : 'slice/')+name;
}
