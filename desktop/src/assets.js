/* 资产加载：扫描模型（gltf + 三张 4K 通道图）、平铺材质、室内 HDRI */
import { Texture, SRGBColorSpace, NoColorSpace, RepeatWrapping, ClampToEdgeWrapping, FloatType } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

const ROOT = `${import.meta.env.BASE_URL}assets/`, gl = new GLTFLoader();

async function tex(url, { srgb=false, repeat=false }={}){
  const r = await fetch(ROOT+url); if(!r.ok) throw new Error(`资产缺失：${url}（先运行 npm run assets:fetch 与 assets:build）`);
  const t = new Texture(await createImageBitmap(await r.blob(), { colorSpaceConversion:'none', premultiplyAlpha:'none' })); t.needsUpdate = true;
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace; t.anisotropy = 8; t.flipY = !url.startsWith('models/');
  t.wrapS = t.wrapT = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  return t;
}
/** 去花：按贴图颜色丢掉花瓣三角形（品红 / 紫），水草只留茎叶 @param {import('three').BufferGeometry} geo @param {import('three').Texture} t */
function dropPetals(geo, t){
  const c = new OffscreenCanvas(512,512), x = c.getContext('2d', { willReadFrequently:true }); x.drawImage(t.image,0,0,512,512);
  const d = x.getImageData(0,0,512,512).data, uv = geo.attributes.uv, idx = geo.index.array, keep = [];
  for(let i=0;i<idx.length;i+=3){
    let u = 0, v = 0; for(let k=0;k<3;k++){ u += uv.getX(idx[i+k])/3; v += uv.getY(idx[i+k])/3; }
    const o = (Math.min(511,Math.max(0,Math.floor(v*512)))*512+Math.min(511,Math.max(0,Math.floor(u*512))))*4, [r,g,b] = [d[o],d[o+1],d[o+2]];
    if(d[o+3]>60 && b>g*1.12 && r>g*1.25) continue;
    keep.push(idx[i],idx[i+1],idx[i+2]);
  }
  if(keep.length<idx.length) geo.setIndex(keep);
  return geo;
}
/** 把一件资产的贴图就地换成 BC 压缩版 @param {any} a @param {ReturnType<typeof import('./bc.js').createCompressor>} bc */
export function compress(a, bc){
  if(!bc) return a;
  for(const k of ['alb','orm','hgt','flu']) if(a[k]) a[k] = bc(a[k], 'color');
  a.nor = bc(a.nor, 'normal'); return a;
}
/** 贴图平均反照率（线性），给体素 GI 用 @param {import('three').Texture} t */
export function meanAlbedo(t){
  const c = new OffscreenCanvas(64,64), x = c.getContext('2d', { willReadFrequently:true }); x.drawImage(t.image,0,0,64,64);
  const d = x.getImageData(0,0,64,64).data, s = [0,0,0]; let n = 0, all = 0;
  for(let i=0;i<d.length;i+=4){ all++; if(d[i+3]<128) continue; n++; for(let k=0;k<3;k++) s[k] += (d[i+k]/255)**2.2; }
  return { rgb:/** @type {[number,number,number]} */ (s.map(v=>v/Math.max(n,1))), coverage:n/all };
}
/** @param {string} name @param {{ leaf?:boolean, lod?:boolean }} [o] lod：同时载入 scripts/simplify.mjs 产出的减面网格 */
export async function loadModel(name, { leaf=false, lod=false, coral=false, moss='', vdown=false, passage=false }={}){
  const d = `models/${name}/`;
  const [g, alb, nor, orm, l, flu] = await Promise.all([ gl.loadAsync(`${ROOT}${d}${name}.gltf`), tex(`${d}alb.${leaf ? 'webp' : 'jpg'}`, { srgb:true }), tex(`${d}nor.jpg`), tex(`${d}orm.jpg`), lod ? gl.loadAsync(`${ROOT}${d}${name}_lod.gltf`) : null, coral ? tex(`${d}flu.jpg`, { srgb:true }) : null ]), spots = moss ? await (await fetch(`${ROOT}${d}${name}_${moss}.json`)).json() : null;
  const geosOf = s => { /** @type {import('three').BufferGeometry[]} */ const out = []; s?.scene.traverse(o=>{ if(o.isMesh){ o.geometry.name = o.name; out.push(name==='periwinkle_plant' ? dropPetals(o.geometry, alb) : o.geometry); } }); return out; };
  const mossMask = moss==='moss' ? await tex(`${d}moss.jpg`) : null;                  // 沉木自带苔藓底层的覆盖遮罩
  const hole = passage ? await (await fetch(`${ROOT}${d}${name}_passage.json`)).json() : null;   // 桥洞：模型坐标、米
  return { name, vdown, passage:hole, geos:geosOf(g), lods:geosOf(l), alb, nor, orm, flu, moss:spots, mossMask, mean:meanAlbedo(alb), fluMean:flu && meanAlbedo(flu).rgb };
}
/** 重做过的鱼：单个网格 + 三张图。v 朝下，图集不平铺 @param {string} name fish_<鱼种> */
export async function loadFishAsset(name){
  const slice = new URLSearchParams(globalThis.location?.search).get('fishV2')==='1' && ['fish_cardinal','fish_clown','fish_angelfish'].includes(name);
  const studio = slice && new URLSearchParams(globalThis.location?.search).get('sculpt')==='1';
  const d = `models/${studio ? 'studio/' : slice ? 'slice/' : ''}${name}/`, [g, alb, nor, orm] = await Promise.all([ gl.loadAsync(`${ROOT}${d}${name}.gltf`), tex(`${d}alb.webp`, { srgb:true }), tex(`${d}nor.jpg`), tex(`${d}orm.jpg`) ]);
  alb.userData.film = true;                                                     // 不透明度是鳍膜的疏密，不是镂空轮廓
  let mesh = /** @type {any} */ (null); g.scene.traverse(o=>{ if(/** @type {any} */ (o).isMesh) mesh = o; }); return { name, geometry:mesh?.geometry, meta:mesh?.userData, alb, nor, orm };
}
export async function loadSurface(name){
  const d = `textures/${name}/`;
  const [alb, nor, orm, hgt] = await Promise.all([ tex(`${d}alb.jpg`, { srgb:true, repeat:true }), tex(`${d}nor.jpg`, { repeat:true }), tex(`${d}orm.jpg`, { repeat:true }), tex(`${d}hgt.jpg`, { repeat:true }) ]);
  return { name, alb, nor, orm, hgt, mean:meanAlbedo(alb) };
}
/** 苔藓底层：40 mm 一块的平铺微枝，v 朝下（与模型贴图同约定） */
export async function loadMossBase(){
  const d = 'models/moss_base/', [alb, nor, orm] = await Promise.all([ tex(`${d}alb.jpg`, { srgb:true, repeat:true }), tex(`${d}nor.jpg`, { repeat:true }), tex(`${d}orm.jpg`, { repeat:true }) ]); return { alb, nor, orm };
}
/** @param {{ name:string, sat:number, gain:number[] }} o sat 饱和度；gain 三通道增益（白平衡 + 亮度标定） */
export async function loadHDRI({ name, sat, gain }){
  const t = await new HDRLoader().setDataType(FloatType).loadAsync(`${ROOT}hdris/${name}.hdr`), d = t.image.data;
  for(let o=0;o<d.length;o+=4){ const l = (d[o]*0.2126+d[o+1]*0.7152+d[o+2]*0.0722)*(1-sat); d[o] = (l+d[o]*sat)*gain[0]; d[o+1] = (l+d[o+1]*sat)*gain[1]; d[o+2] = (l+d[o+2]*sat)*gain[2]; }
  t.flipY = false;
  return t;
}
