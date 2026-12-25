// @ts-check
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { vnoise } from '../../utils.js';
import { injectCaustics } from '../../scene/caustics.js';
import { shared, castAll, injectSurfaceDetail } from './common.js';
import { woodMat } from './decor.js';
import { growDriftwood } from './wood-geo.js';
import { injectSurfaceTex } from './surface-tex.js';

/* ================================================================
 * 造景硬景（IAPLC 致敬作品用）：分叉沉木枝，以及苔藓垫的材质与单元（苔石、老根沉木共用）
 * 分叉沉木枝：红沉木 / 杜鹃根那种从沙里斜伸出来、逐级分叉的细枝，枝头收尖
 * 苔石、板岩、碎岩见 stones.js
 * ================================================================ */

const TOP=0.72;                       // 分叉沉木枝的局部高度上限（缩放上限 1.8 × 0.72 + 沙面 ≈ 水面以下）

/**
 * 斜伸的沉木：主枝从沙里斜向 +x 上方伸出、逐级分叉（形态见 wood-geo.js），所有枝合成一个网格、共用沉木材质
 * @param {any} rng @param {number} seed @param {Omit<import('./wood-geo.js').DriftOpts, 'top'>} o
 */
function growWood(rng, seed, o){
  const { geometry, obstacles }=growDriftwood(rng, seed, { ...o, top:TOP });
  return { object:castAll(new THREE.Mesh(geometry, woodMat())), obstacles };
}

/** 红沉木枝（杜鹃根）：主枝斜伸 14°~26°，细杈向上错开，末梢留一点厚度。 */
export function buildBranchWood(/** @type {any} */ rng, /** @type {number} */ seed){
  return growWood(rng, seed, { tint:{ base:0x854936, dark:0x361d15, light:0xbc8266 },   // 湿红栗褐，亮脊留暖棕红
    r0:0.045, len:[0.84,1.00], elev:[0.24,0.46], depth:2, spread:[0.46,0.64], kids:[0,3,4],
    flow:[1,0.26,0], flowK:0.09, arch:0.06, fan:0.18, up:0.62, flute:0.35,
    curl:0.30, tipK:0.14, brk:0.18, stub:[0.22,0.42], twigs:0.56, zMax:0.32, mainEnd:'tip', mainStart:'break', rootFlare:0.45,
    density:2.6, oval:0.24, ridgeK:0.11, cracks:0, knots:1, bark:0, kink:0.32 });
}

/** 灰沉木枝（id 沿用 logWood）：灰褐长枝沿宽沟扭转，主梢收圆，侧杈间留劈裂短桩和残皮。 */
export function buildLogWood(/** @type {any} */ rng, /** @type {number} */ seed){
  return growWood(rng, seed, { tint:{ base:0x998779, dark:0x35271f, light:0xd8c9b8 },   // 暖银灰褐，裂缝留深棕
    r0:0.048, len:[1.18,1.38], elev:[0.16,0.38], depth:2, spread:[0.32,0.5], kids:[0,2,3],
    flow:[1,0.22,0], flowK:0.10, arch:0.12, fan:0.22, up:0.42, flute:0.55,
    curl:0.24, tipK:0.14, brk:0.24, stub:[0.25,0.55], twigs:0.35, zMax:0.3, mainEnd:'tip', mainStart:'break', rootFlare:0.3,
    density:2.6, oval:0.22, ridgeK:0.12, cracks:2, knots:2, bark:0.18, kink:0.28 });
}

/** 苔藓垫材质（核与壳层同款：壳层由 moss-shell.js 各自生成一份） */
export const makeMossTuftMat = () => {
  const m=new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.95});
  injectCaustics(m, 0.38, 'mosstuft');
  injectSurfaceDetail(m, { freq:150, k:0.34, ao:0.32, key:'mosstuftdet' });  // 照片之上再加一层更细的绒毛噪声
  injectSurfaceTex(m, { name:'m_moss', scale:5.5, k:1.15, gain:1.95, key:'moss', world:true });
  return m;
};
export const mossTuftMat = () => shared('mat:mossTuft', makeMossTuftMat);
// 苔藓垫单元：表面起伏的扁球，顶部偏亮绿、底部偏暗；所有苔石共用一份
export const tuftGeo = () => shared('geo:mossTuft', ()=>{
  // 20 面体 + 平滑法线：单团 1.5~3 cm、一块石头几百团叠成苔垫，面数要省
  let g=new THREE.IcosahedronGeometry(1,0);
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g=/** @type {any} */ (mergeVertices(g));
  const p=g.attributes.position, v=new THREE.Vector3();
  const col=new Float32Array(p.count*3), c1=new THREE.Color(0x4e5844), c2=new THREE.Color(0xe2ead6), tmp=new THREE.Color();   // 只给明暗（底暗顶亮），色相交给苔藓照片
  for(let i=0;i<p.count;i++){
    v.fromBufferAttribute(p,i);
    const fuzz=vnoise(v.x*5+3, v.y*5+v.z*4)*0.6+vnoise(v.x*11, v.z*11+v.y*9)*0.4;
    v.multiplyScalar(1+(fuzz-0.5)*0.3);
    p.setXYZ(i,v.x,v.y,v.z);
    tmp.copy(c1).lerp(c2, Math.min(1, fuzz*0.5+Math.max(0,v.y)*0.62));
    col[i*3]=tmp.r; col[i*3+1]=tmp.g; col[i*3+2]=tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col,3));
  g.computeVertexNormals();
  return g;
});
