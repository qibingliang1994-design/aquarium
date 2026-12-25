/* ================================================================
 * 鱼群入口：加载模型 → 建世界（fish/world.js，含零穿模碰撞）→ 每种一个实例化网格
 *   createFish(counts, { ground, solids, passages?, bounds? }, { rngSeed? })
 *     solids   = [{ geometry, matrix }]，缸内硬景全部网格（石、木、礁拱；碎石可给可不给，底床不用给）
 *     passages = 可穿行的洞 [{ c, n, w, h, len }]，世界坐标，格式同主应用；bounds = boundsFor(缸型)
 *     size     = { 鱼种: 倍率 }，这一处养得比常规大
 *     hosts    = 海葵 [{ c, r }]，小丑鱼守在旁边；没有就照常游
 *   返回 { schools, meshes, OBST, update(dt, time, env?), rebuildSolids(solids, passages?), space }
 *   旧签名 createFish(counts, bedY) 仍可用：没有网格，用布局里的粗略球代替，等 rebuildSolids 再换成真形体
 * 调试：地址加 ?fish=koi:2,clown:4 可换掉鱼种与数量
 * ================================================================ */
import { IcosahedronGeometry, Matrix4, Vector3 } from 'three/webgpu';
import { DEFAULT_BOUNDS } from '../../src/scenes/tank-bounds.js';
import { createWorld, HALF, STRIDE } from './fish/world.js';
import { prepare, withClearance } from './fish/field.js';
import { loadFish } from './fish/load.js';
import { koiMesh, photoMesh } from './fish/skin.js';
import { realMesh } from './fish/skin-real.js';
import { sized, SPECIES, speciesOf } from './fish/species.js';
import { ROCKS, WOOD, rockY } from './layout.js';

/** 旧签名的替身：石头一颗球，沉木沿枝四颗 */
function roughSolids(){
  const geometry = new IcosahedronGeometry(1, 3), at = (c, r) => ({ geometry, matrix:new Matrix4().makeScale(r,r,r).setPosition(c) });
  return [ ...ROCKS.map(r=>at(new Vector3(r.x, rockY(r)+r.r*0.55, r.z), r.r*0.95)),
    ...WOOD.flatMap(w=>{ const L = [0.78,1.04,1.30][w.piece]*w.s, d = new Vector3(...w.dir).normalize(); return [0.15,0.4,0.65,0.9].map(t=>at(new Vector3(...w.base).addScaledVector(d, L*t), 0.07)); }) ];
}
/** 地址里的 ?fish= 换鱼单（调试与验收用） */
export const fishOverride = () => { const v = new URLSearchParams(globalThis.location?.search ?? '').get('fish'); return v ? Object.fromEntries(v.split(',').map(s=>{ const [k,n] = s.split(':'); return [k, Math.max(0, Math.floor(Number(n ?? 1)) || 0)]; })) : null; };

/** @param {Record<string,number>} counts @param {any} scene { ground, solids, passages, bounds } 或旧签名的 ground 函数 @param {{ rngSeed?:number, assets?:Record<string,any> }} [o] assets 重做过的鱼的模型与贴图（assets.js 的 loadFishAsset） */
export async function createFish(counts, scene, { rngSeed=40, assets={} }={}){
  const { ground, solids:hard=[], vox, passages=[], hosts=[], flow=null, bounds=DEFAULT_BOUNDS, size={} } = typeof scene==='function' && !scene.solids ? { ground:scene, solids:roughSolids() } : scene, want = fishOverride() ?? counts;
  for(const id of Object.keys(want)) speciesOf(id);                       // 名字写错要当场报错
  const list = SPECIES.filter(s=>want[s.id]>0).map(s=>({ ...(size[s.id] ? sized(s, size[s.id]) : s), count:want[s.id], ...(bounds.swim.tour && { senseR:7 }) }));             // 大水面的鱼认得撒食的动静，隔着大半口池也赶过来
  const solids = vox ? withClearance(hard,vox) : hard;
  const [models] = await Promise.all([ Promise.all(list.map(spec=>loadFish(spec, assets))), scene.fields ?? prepare(solids) ]);
  list.forEach((spec,i)=>{
    if(models[i].meta?.slice){
      spec.slice = true;
      if(spec.id==='angelfish'){ spec.wSep = 3.2; spec.wCoh = 0.25; }
      if(spec.id==='gold' && models[i].meta.studio){ spec.wCoh = 0.18; spec.wAli = 0.3; }
    }
  });
  const world = createWorld(list.map((spec,i)=>({ spec, ...models[i] })), { ground, solids, bounds, passages, hosts, flow, rngSeed });
  const views = world.schools.map((s,i)=>({ koi:koiMesh, photo:photoMesh, real:realMesh })[models[i].kind](s.spec, models[i], s.view));
  const upload = ()=>{ for(const v of views){ v.inst.value.needsUpdate = true; if(v.jaw) v.jaw.value.needsUpdate = true; } };
  return {
    schools:world.schools, OBST:world.obstacles, space:world.space, meshes:views.map(v=>v.mesh),
    /** env 可选：{ fear, sleep, excite, appetite, current, pellets, feeder, lure } */
    update(dt, time, env){ world.step(dt, time, env); upload(); },
    /** 独立样板鱼间接触：最近一步的推开统计，overlap() 量当前姿态的最深交叠（调试与验收探针用，不改状态） */
    get contact(){ return world.contact; }, overlap:()=>world.overlap(),
    /** 实例数组被外面改写过（验收退回开场位置），通知上传 */
    touch:upload,
    /** 敲玻璃，p 是敲在缸里的哪一点 @param {any} p */
    startle:p=>world.startle(p),
    /** 上一帧的姿态改成与这一帧相同：拍照时时间停住，不能还带着运动向量 */
    hold(){ for(const { view } of world.schools){ const a = view.inst; for(let o=0;o<a.length;o+=STRIDE) a.copyWithin(o+HALF, o, o+HALF); } upload(); },
    /** 编辑后重算碰撞。只动矩阵时约 10 ms 内同步完成；新几何体在 Worker 里算，期间沿用旧场。返回是否生效（被更新的一次取代则为 false） */
    rebuildSolids(next, holes, homes, v){ return world.rebuild(v ? withClearance(next,v) : next, holes, homes); },
  };
}
