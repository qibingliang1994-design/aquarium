/* 就地减面：远看只有一二十个像素的小石子，不值得画一千多个三角形。只换索引，顶点照旧共用 */
import { MeshoptSimplifier as S } from 'three/addons/libs/meshopt_simplifier.module.js';

await S.ready;
/** @param {import('three').BufferGeometry} geo @param {number} tris 留多少个三角形 */
export function coarse(geo, tris){
  const id = geo.index; if(!id || id.count<=tris*3) return geo;
  const idx = new Uint32Array(id.array), pos = /** @type {Float32Array} */ (geo.attributes.position.array); let [out] = S.simplify(idx, pos, 3, tris*3, 0.12);
  if(out.length>tris*4.5) [out] = S.simplifySloppy(idx, pos, 3, tris*3, 0.12);                        // 贴图接缝卡住减不下去时放弃接缝
  const g = geo.clone(); g.setIndex([...out]); g.boundingBox = geo.boundingBox; return g;
}
