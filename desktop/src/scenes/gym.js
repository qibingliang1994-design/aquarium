/* 开发专用。固定缸型和日光，只换待看的物件，不登记进菜单和正式验收名单。 */
/** @param {string} id @param {string} [species] @param {number} [coat] 看第几条的花色，从 0 数 @returns {import('./schema.js').SceneDef} */
export function gymScene(id, species='cardinal', coat=0){
  const optics = id==='gym_optics';
  return {
    id, name:optics ? '光学校准' : '单鱼观察', shell:'rimless', seed:5,
    lamp:{ col:[1,0.955,0.875], k:1.22 }, room:{ k:0.55, yaw:0.47 }, exposure:2.5,
    water:{ sigma:[0.115,0.042,0.05], haze:0.015 },
    backdrop:optics ? { kind:'screen', bottom:[0.06,0.07,0.08], top:[0.12,0.14,0.16], glow:0.2 }
      : { kind:'film', bottom:[0.018,0.028,0.035], top:[0.018,0.028,0.035] },
    bed:{
      soil:{ a:'gray', size:1, tint:[1,1,1] }, sand:{ a:'gray', size:1, tint:[1,1,1] },
      grain:{ n:0, soil:[[0.18,0.18,0.18],[0.18,0.18,0.18]], sand:[[0.18,0.18,0.18],[0.18,0.18,0.18]] },
      path:()=>0, height:()=>0.12,
    },
    rocks:[], air:null, fish:optics ? {} : { [species]:coat+1 },
    cam:{ pos:[0,1.40,5.5], tgt:[0,1,0], fov:32 },
  };
}
