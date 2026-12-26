/* 鱼模型加载。重做过的鱼（real）由 assets.js 按场景名单载入，这里只核对通道、量体形；还没重做的沿用主应用 public/ 的 GLB：照片鱼拆图集，锦鲤烘骨骼位姿 */
import { Box3, BufferAttribute, CanvasTexture, ClampToEdgeWrapping, DataTexture, Group, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, Vector3 } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MODEL_FILES } from '../../../src/entities/fish/catalog.js';
import { enhancePhotoGeometry } from '../../../src/fish/fish-parts.js';
import { bakeFishPose } from '../../../src/fish/fish-pose.js';
import { fitShape, photoShape } from './body.js';
import { checkReal } from './check.js';
import { loadGoldfishMotion } from './goldfish-motion.js';

const GLB = /** @type {Record<string,string>} */ (import.meta.glob('../../../public/fish-models/species/*.glb', { query:'?url', import:'default', eager:true })), gl = new GLTFLoader();

// 实测波形写回 meta：着色、碰撞、鱼间接触和验收工具读的是同一份
const realFish = (spec, a) => { checkReal(spec, a); if(spec.wave && a.meta.studio) a.meta.swim = { ...a.meta.swim, ...spec.wave }; const swim = a.meta.swim; return { kind:'real', ...a, swim, shape:photoShape(a.geometry, swim), k:spec.L/swim.length }; };
/** @param {any} spec 物种 @param {Record<string,any>} [assets] @returns {Promise<any>} photo：{ geometry, part, bodyMap, finMap, splitV, swim, shape, k }；koi：{ geometry, map, nor, orm, pose, slots, nb, shape, k, clips } */
export async function loadFish(spec, assets={}){
  if(!spec.legacy){
    const fish = realFish(spec, assets[`fish_${spec.model}`]);
    if(fish.meta.studio && fish.meta.slice) fish.motion = await loadGoldfishMotion(spec.id,fish.geometry.attributes.position);
    return fish;
  }
  const url = GLB[`../../../public/${MODEL_FILES[spec.id]}`]; if(!url) throw new Error(`没有鱼模型：${spec.id}`);
  const g = await gl.loadAsync(url); let mesh = null; g.scene.traverse(o=>{ if(!mesh && o.isMesh && o.userData?.swim && o.geometry.attributes._fin) mesh = o; });
  return mesh ? photo(spec, mesh) : skinned(spec, g);
}
function photo(spec, mesh){
  const map = spec.id==='clown' ? dematte(mesh.material.map) : mesh.material.map, swim = mesh.userData.swim, { geometry, spec:part, splitV } = enhancePhotoGeometry({ geometry:mesh.geometry, swim }, spec.id); map.colorSpace = SRGBColorSpace; clampTex(map);
  const cut = splitAtlas(map, splitV);
  return { kind:'photo', geometry, part, swim, bodyMap:cut?.bodyMap ?? map, finMap:cut?.finMap ?? null, splitV:cut?.splitV ?? 0, shape:photoShape(geometry, swim), k:spec.L/swim.length };
}
/** 小丑鱼的原图抠得松，鳍外带着一圈深蓝灰的水。鱼身上没有蓝色：比红还蓝的暗像素一律挖掉 */
function dematte(map){
  const { width:W, height:H } = map.image, c = document.createElement('canvas'); c.width = W; c.height = H; const x = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently:true })); x.drawImage(map.image, 0, 0);
  const im = x.getImageData(0, 0, W, H), d = im.data; for(let i=0;i<d.length;i+=4) if(d[i+2]>d[i]+6 && d[i]<95 && d[i+2]<130) d[i+3] = 0;
  const t = new DataTexture(new Uint8Array(d.buffer), W, H, RGBAFormat); t.flipY = false; return t;
}
const clampTex = t => { t.wrapS = t.wrapT = ClampToEdgeWrapping; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t; };

/** 上下分区的图集拆成躯干 / 鱼鳍两张：各自做 mipmap，颜色不会跨区渗；鳍图透明处先外扩 4 圈颜色，缘上不起黑边（同 photo-fish.js splitPhotoAtlas） */
function splitAtlas(map, splitV){
  const img = map.image, W = img?.width ?? 0, H = img?.height ?? 0, y = Math.round(splitV*H), fh = H-y; if(!(splitV>0 && W && y>0 && fh>0)) return null;
  const cut = (sy, h) => { const c = document.createElement('canvas'); c.width = W; c.height = h; const x = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently:true })); x.drawImage(img, 0, sy, W, h, 0, 0, W, h); return { c, x }; };
  const bodyMap = new CanvasTexture(cut(0, y).c), d = new Uint8Array(cut(y, fh).x.getImageData(0, 0, W, fh).data.buffer), ok = new Uint8Array(W*fh);
  for(let i=0;i<ok.length;i++) ok[i] = d[i*4+3]>=16 ? 1 : 0;
  for(let pass=0;pass<4;pass++){
    const add = [];
    for(let i=0;i<ok.length;i++){ if(ok[i]) continue; const cx = i%W; let r = 0, g = 0, b = 0, n = 0; for(const j of [cx>0 ? i-1 : -1, cx+1<W ? i+1 : -1, i-W, i+W]) if(j>=0 && j<ok.length && ok[j]){ r += d[j*4]; g += d[j*4+1]; b += d[j*4+2]; n++; } if(n){ d[i*4] = r/n; d[i*4+1] = g/n; d[i*4+2] = b/n; add.push(i); } }
    for(const i of add) ok[i] = 1;
  }
  const finMap = new DataTexture(d, W, fh, RGBAFormat); for(const t of [bodyMap, finMap]){ t.flipY = false; t.colorSpace = map.colorSpace; clampTex(t); }
  return { bodyMap, finMap, splitV:y/H };
}

/** 骨骼鱼（锦鲤，头朝 +Z）：动作采样成骨骼矩阵表，鱼形取整个游动周期的包络 */
function skinned(spec, gltf){
  const root = gltf.scene; root.updateMatrixWorld(true); const box = new Box3().setFromObject(root), size = box.getSize(new Vector3()), c = box.getCenter(new Vector3()); root.position.sub(c);
  const wrap = new Group(); wrap.add(root); const find = re => gltf.animations.find(a=>re.test(a.name)) ?? null, swim = find(/Swimming_Normal/i) ?? gltf.animations[0];
  const bake = bakeFishPose(wrap, { swim, fast:find(/Swimming_Fast/i), bite:find(/Attack/i) }); if(!bake || bake.parts.length!==1) throw new Error(`${spec.id}：骨骼位姿烘焙失败`);
  const { geometry, material:m, pose } = bake.parts[0], data = pose.image.data, nb = pose.image.width/4, s = bake.slots; m.map.colorSpace = SRGBColorSpace; for(const t of [m.map, m.normalMap, m.roughnessMap]) if(t) clampTex(t);
  const P = geometry.attributes.position, I = geometry.attributes.skinIndex, W = geometry.attributes.skinWeight, pts = [];
  const at = (i, row, v) => { v.set(0,0,0); const x = P.getX(i), y = P.getY(i), z = P.getZ(i); for(let j=0;j<4;j++){ const w = W.getComponent(i,j); if(w<=0) continue; const o = (row*nb*4+I.getComponent(i,j)*4)*4; v.x += w*(data[o]*x+data[o+4]*y+data[o+8]*z+data[o+12]); v.y += w*(data[o+1]*x+data[o+5]*y+data[o+9]*z+data[o+13]); v.z += w*(data[o+2]*x+data[o+6]*y+data[o+10]*z+data[o+14]); } return v; };
  const thin = thickness(geometry, (i,v)=>at(i, 0, v), size.z), v = new Vector3();
  for(let i=0;i<P.count;i+=7) for(let f=0;f<s.swim.frames;f+=12){ at(i, s.swim.row+f, v); pts.push({ a:v.z, y:v.y, w:Math.abs(v.x), body:thin[i]<0.5 }); }
  geometry.setAttribute('aThin', new BufferAttribute(thin, 1));
  return { kind:'koi', geometry, map:m.map, nor:m.normalMap, orm:m.roughnessMap, pose:data, slots:s, nb, shape:fitShape(pts.filter(p=>p.body || p.w<size.x*0.3), (a,y)=>[0,y,a]), k:spec.L/size.z, clips:{ swim:s.swim.dur, fast:s.fast?.dur ?? 0, bite:s.bite?.dur ?? 0 } };
}
/** 顶点处有多薄（1 = 鳍膜）：找身后最近的反向顶点。模型没有分部位，透光只能靠它判断 */
function thickness(geo, at, L){
  const n = geo.attributes.position.count, N = geo.attributes.normal, h = L*0.016, map = new Map(), P = new Float32Array(n*3), v = new Vector3(), key = (x,y,z) => (x+512)*1048576+(y+512)*1024+z+512, out = new Float32Array(n);
  for(let i=0;i<n;i++){ at(i, v).toArray(P, i*3); const k = key(Math.floor(v.x/h), Math.floor(v.y/h), Math.floor(v.z/h)); const b = map.get(k); if(b) b.push(i); else map.set(k, [i]); }
  for(let i=0;i<n;i++){
    const x = P[i*3], y = P[i*3+1], z = P[i*3+2], nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i), a = Math.floor(x/h), b = Math.floor(y/h), c = Math.floor(z/h); let d = h;
    for(let p=-1;p<=1;p++) for(let q=-1;q<=1;q++) for(let r=-1;r<=1;r++) for(const j of map.get(key(a+p,b+q,c+r)) ?? []) if(nx*N.getX(j)+ny*N.getY(j)+nz*N.getZ(j)<-0.6) d = Math.min(d, Math.hypot(P[j*3]-x, P[j*3+1]-y, P[j*3+2]-z));
    out[i] = 1-Math.min(1, Math.max(0, (d/h-0.45)/0.4));
  }
  return out;
}
