/* ================================================================
 * 缸内造景（interior）总装：底床 → 硬景 → 占位图 → 水草 → 背膜。对外给出体素件、避障实体和统一的编辑入口
 * ================================================================ */
import { Box3, Group, Matrix4, Mesh, PlaneGeometry, Vector3 } from 'three/webgpu';
import { HX, HZ, OPEN, WY } from './dims.js';
import { F } from './frame.js';
import { gMaterial } from './gbuffer.js';
import { createTerrain } from './terrain.js';
import { backdrop } from './shells/backdrop.js';
import { mulberry } from './build/kit.js';
import { buildBed } from './build/bed.js';
import { buildHardscape } from './build/hardscape.js';
import { buildOccupancy } from './build/occupancy.js';
import { buildMoss } from './build/moss.js';
import { buildPlants } from './build/plants.js';
import { DISC, disc } from './fish/field.js';

/** @param {import('./scenes/schema.js').SceneDef} def @param {{ models:Record<string,any>, surfaces:Record<string,any> }} lib */
export function buildAquascape(def, lib, shell, preset=def, makeBed=buildBed){
  // 先按预设播种，再把存档当作一批编辑结算。否则碰撞重试会改变后面每一株的随机数。
  const saved = [];
  if(def!==preset) for(const key of ['rocks','wood','props','corals']) def[key]?.forEach((o,i)=>{
    const original = preset[key][i]; if(o===original) return;
    const item = def[key][i] = { ...original }; saved.push(()=>Object.assign(item,o));
  });
  const group = new Group(); group.name = 'interior'; const terrain = createTerrain(def), stats = { variants:{}, instances:{} };
  /** 统一登记：几何 + 材质，或现成的 InstancedMesh */
  const add = (x, mat, m, name) => { const o = x.isObject3D ? x : new Mesh(x, mat); o.matrixAutoUpdate = false; if(m){ o.matrix.copy(m); o.matrixWorld.copy(m); } o.frustumCulled = false; o.name = name; if(name==='rockLo') o.layers.disableAll(); group.add(o); return o; };
  const ctx = { def, terrain, lib, rng:mulberry(def.seed), add, stats, occ:/** @type {any} */ (null), pebbles:/** @type {number[][]} */ ([]) };
  const bed = makeBed(ctx), hard = buildHardscape(ctx), solids = () => hard.list.flatMap(e=>e.solid);
  ctx.occ = buildOccupancy(solids()); ctx.pebbles = hard.get('pebbles')?.spheres() ?? [];
  const moss = buildMoss(ctx, hard), plants = buildPlants(ctx, solids());
  const settle = () => { bed.refresh(); for(const o of hard.list) o.place(); plants.refresh(solids()); };
  if(saved.length){ for(const apply of saved) apply(); settle(); moss.refresh(); }
  if(!OPEN) add(new PlaneGeometry(HX*2, WY, 48, 24), gMaterial(backdrop(def)), new Matrix4().makeTranslation(0, WY/2, -HZ+0.001), 'film');
  // 缸型自带的水里固定件（溢流盒、出入水管）：几何是世界坐标，跨水线的由缸型自己在 WY 处断开。solid = 鱼要绕开
  const fixed = /** @type {Mesh[]} */ ([]); shell?.inside?.({ def, lib, terrain, group, add:(geo, mat, solid=true) => { const o = add(geo, mat, new Matrix4(), 'fixture'); if(solid) fixed.push(o); return o; } });

  const tone = (s) => lib.surfaces[s.a].mean.rgb.map((v,i)=>Math.min(v*s.tint[i],0.8)), soilA = tone(def.bed.soil), sandA = tone(def.bed.sand), mid = def.backdrop.bottom.map((v,i)=>(v+def.backdrop.top[i])/2);
  const part = (o, albedo) => ({ position:o.geometry.attributes.position.array, index:o.geometry.index?.array ?? null, matrix:o.matrix.toArray(), albedo });
  return {
    group, terrain, stats, hard, bedY:terrain.bedY,
    /** 底床平均反照率：与着色用的同一组贴图均值 × 色调，按砂路权重混合 */
    bedAlbedo:(x, z) => { const k = terrain.path(x,z); const t = F.sandTint.value.toArray(); return soilA.map((v,i)=>v+(sandA[i]*t[i]-v)*k); },
    voxParts:() => [...hard.list.filter(e=>e.solid.length).map(e=>({ ...part(e.solid[0], e.albedo), solid:true, nest:e.def?.a==='coral_anemone', fluor:e.kind==='coral' ? lib.models[e.def.a].fluMean : null })), ...(OPEN ? [] : [{ ...part(group.children.find(o=>o.name==='film'), mid), emit:def.backdrop.kind==='screen' ? (def.backdrop.glow ?? 0.8)*0.85 : 0 }]), ...fixed.map(o=>part(o, [0.02,0.02,0.022])), ...plants.vox(), ...(shell?.vox?.(def) ?? [])],
    /** 鱼群碰撞用直视那份原始网格；碎石按实例展开，共用几何，距离场只算一次 */
    solids:() => hard.list.flatMap(e=>e.hi ? [{ geometry:e.hi.geometry, matrix:e.hi.matrix, ...(e.def?.a==='coral_anemone' && { den:{ geometry:disc(e.hi.geometry) } }) }] : e.instances?.() ?? []).concat(fixed.map(o=>({ geometry:o.geometry, matrix:o.matrix }))),
    /** 鱼能钻的洞：器物自带的（桥洞，随物件走）+ 场景里手写的（礁拱、石缝），都是世界坐标；w / h 全宽全高，len 半长 */
    passages:() => [
      ...hard.list.flatMap(e=>{ const P = e.def && lib.models[e.def.a]?.passage; if(!P) return []; const m = (e.hi ?? e.lo).matrix, s = new Vector3().setFromMatrixScale(m); return [{ c:new Vector3(...P.c).add(new Vector3(...e.offset)).applyMatrix4(m), n:new Vector3(...P.n).transformDirection(m), w:P.w*s.x, h:P.h*s.y, len:P.len*s.z }]; }),
      ...(def.passages ?? []).map(p=>({ ...p, c:new Vector3(...p.c), n:new Vector3(...p.n).normalize() })),
    ],
    /** 海葵：小丑鱼的家。c = 触手丛顶面中心，r = 水平半径，deep = 顶面到口盘的深度 */
    hosts:() => hard.list.filter(e=>e.def?.a==='coral_anemone').map(e=>{ const b = new Box3().setFromObject(e.hi); return { c:new Vector3((b.min.x+b.max.x)/2, b.max.y, (b.min.z+b.max.z)/2), r:Math.max(b.max.x-b.min.x, b.max.z-b.min.z)/2, deep:(b.max.y-b.min.y)*(1-DISC) }; }),
    /** 编辑一件硬景：改它的数据再重算落点。live = 拖动中，只挪这一件；否则连同堆沙、颗粒、水草、珊瑚落点一起更新 */
    edit(id, patch, { live=false }={}){ const e = hard.get(id); if(!e) throw new Error(`没有这个物件：${id}`); Object.assign(e.def, patch); if(live) e.place(); else settle(); moss.refresh(); return e; },
  };
}
