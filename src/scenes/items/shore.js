// @ts-check
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { shared, injectSway, paintGradient, castAll } from './common.js';
import { injectSurfaceTex, surfacePair, onTexPair } from './surface-tex.js';
import { injectWet } from '../../scene/wet.js';

/* ================================================================
 * 岸边景物：松、秋枫、岸草、石灯。材质按类型共享，几何每个物件一份。
 * 草丛和枫叶是 InstancedMesh（画质档改 count）；树干 / 松冠 / 灯石是普通网格，走物件批处理。
 * 石灯的火室和萤火虫由 scene-runtime.glowShore 按昼夜点亮，反射 pass 照样能看见。
 * ================================================================ */

const BARK = () => shared('mat:bark', () => {
  const m = new THREE.MeshStandardMaterial({ color:0xd2bfae, roughness:0.92, metalness:0 });
  injectSurfaceTex(m, { name:'b_pine', scale:1.5, k:0.85, gain:1.2, key:'bark' });
  injectWet(m, 'bark');
  return m;
});
const NEEDLE = () => shared('mat:needle', () => {
  const m = new THREE.MeshStandardMaterial({ vertexColors:true, roughness:0.88, metalness:0 });
  injectWet(m, 'needle');
  return m;
});
const LEAF = () => shared('mat:maple', () => {
  const m = new THREE.MeshStandardMaterial({ vertexColors:true, roughness:0.62, metalness:0, side:THREE.DoubleSide });   // 顶点色 = 叶心深叶尖浅（mapleLeafGeo），再乘 instanceColor 的秋色
  injectSway(m, 0.04, 1.6, 'maple', false, 0.22);
  injectWet(m, 'maple');
  return m;
});
const GRASS = () => shared('mat:bankgrass', () => {
  const pair = surfacePair('g_leaf');
  const m = new THREE.MeshStandardMaterial({ map:pair.map, vertexColors:true, roughness:0.8, metalness:0, side:THREE.DoubleSide });
  onTexPair(pair, (/** @type {any} */ t) => { m.map = t.map; m.needsUpdate = true; });
  injectSway(m, 0.07, 2.2, 'bgrass', false, 0.42);
  injectWet(m, 'bgrass');
  return m;
});
const STONE = () => shared('mat:lichen', () => {
  const m = new THREE.MeshStandardMaterial({ color:0xd5d0c8, roughness:0.9, metalness:0 });
  injectSurfaceTex(m, { name:'r_lichen', scale:2.4, k:1, gain:1.15, key:'lichen' });
  injectWet(m, 'lichen');
  return m;
});
/** 火室共用这一份，昼夜只改 emissiveIntensity */
export const lanternGlow = () => shared('mat:lanternGlow', () => new THREE.MeshStandardMaterial({
  color:0x2a1408, emissive:new THREE.Color(0xffb060), emissiveIntensity:0.04, roughness:0.45, metalness:0,
}));
export const fireflyMat = () => shared('mat:firefly', () => {
  const m = new THREE.PointsMaterial({ color:0xc6ff8a, size:0.09, transparent:true, opacity:0, depthWrite:false, toneMapped:false });
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_particle_fragment>', `#include <map_particle_fragment>
      float radius = length(gl_PointCoord - 0.5);
      diffuseColor.a *= 1.0 - smoothstep(0.1, 0.5, radius);`);
  };
  return m;
});

/**
 * @param {any} rng @param {number} seed
 */
export function buildPine(rng, seed){
  const g = new THREE.Group();
  const lean = (rng()-0.5)*0.26, warm = rng();
  const c0 = new THREE.Color(0x44532a).lerp(new THREE.Color(0x535a2c), warm);
  const c1 = new THREE.Color(0x718a42).lerp(new THREE.Color(0x89994c), warm);
  /** @type {THREE.BufferGeometry[]} */
  const wood = [];
  /** @type {THREE.BufferGeometry[]} */
  const tufts = [];
  const base = mergeVertices(new THREE.IcosahedronGeometry(1).deleteAttribute('uv').deleteAttribute('normal'));
  /** @param {THREE.Vector3} from @param {THREE.Vector3} to @param {number} r0 @param {number} r1 @param {boolean} [open] */
  function limb(from, to, r0, r1, open=false){
    const d = to.clone().sub(from), mid = from.clone().lerp(to, 0.5);
    const part = new THREE.CylinderGeometry(r1, r0, d.length(), 6, 1, open);
    part.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0), d.normalize()));
    wood.push(part.translate(mid.x, mid.y, mid.z));
  }
  // 两侧针簇沿枝向内错开，向外斜展，层间留出透缝。
  /** @param {THREE.Vector3} tip @param {number} a @param {number} r */
  function crown(tip, a, r){
    for(const side of [0,-1,1]){
      const geo = base.clone(), p = geo.attributes.position;
      for(let i=0;i<p.count;i++){
        const k = 0.75+rng()*0.55;
        const y = p.getY(i), spread = side ? k*(0.86+y*0.43) : k;
        p.setXYZ(i, p.getX(i)*spread, y*k, p.getZ(i)*spread);
      }
      geo.computeVertexNormals();
      paintGradient(geo, c0, c1.clone().multiplyScalar(0.7+tip.y*0.12+rng()*0.24), -0.65, 1);
      const w = side ? r*(0.8+side*0.07) : r;
      geo.scale(w, w*0.52, w*0.76).rotateZ((side ? 0.3 : 0.08)+rng()*0.24).rotateY(-side*0.65);
      geo.translate(side ? -r*(0.36+side*0.14) : 0, side ? -r*(0.09+rng()*0.17) : r*0.22, side*r*0.57);
      tufts.push(geo.rotateY(a).translate(tip.x, tip.y, tip.z));
    }
  }
  const fork = new THREE.Vector3(lean, 1.24, 0), top = new THREE.Vector3(-lean*0.4, 2.69, 0);
  const foot = new THREE.Vector3(0,-0.005,0);
  limb(foot, fork, 0.15, 0.076);
  limb(fork, top, 0.078, 0.018);
  for(let i=0;i<9;i++){
    const t = i/8, a = i*2.4+rng()*0.95, length = (0.49-0.15*t)*(0.86+rng()*0.21);
    const y = 0.79+1.48*t+0.06*Math.sin(i*2.4);
    const root = y<fork.y ? foot.clone().lerp(fork, (y-foot.y)/(fork.y-foot.y)) : fork.clone().lerp(top, (y-fork.y)/(top.y-fork.y));
    const tip = new THREE.Vector3(length, 0.14+rng()*0.19, 0).applyAxisAngle(new THREE.Vector3(0,1,0), a).add(root);
    limb(root, tip, 0.046-0.018*t, 0.012, true);
    crown(tip, a, 0.4-0.1*t);
  }
  crown(top, rng()*Math.PI, 0.34);
  g.add(new THREE.Mesh(mergeGeometries(wood), BARK()), new THREE.Mesh(mergeGeometries(tufts), NEEDLE()));
  g.rotation.y = (seed%7)*0.4;
  return { object:castAll(g), obstacles:[{ c:new THREE.Vector3(0, 0.5, 0), r:0.2 }] };
}

const MAPLE_COLS = [0xc4492a, 0xe07a2f, 0xd4a017, 0x8d2f2a, 0xf0c14a];

/** 五裂掌状枫叶（取代整块矩形片）：极坐标五个尖瓣 + 叶柄缺口，叶面沿中脉微拱，顶点色叶心深、叶尖浅，
 * 带出叶脉的明暗层次。整套模板全树共享，实例颜色再叠一层秋色 */
function mapleLeafGeo(){
  return shared('geo:mapleleaf', () => {
    const N = 30, R = 0.15, pts = [];
    for(let i=0;i<N;i++){
      const th = Math.PI/2+i/N*Math.PI*2, lobe = Math.abs(Math.cos(2.5*(th-Math.PI/2)));
      const r = R*(0.35 + 0.65*lobe**4)*(0.85+0.25*Math.sin(th));
      pts.push(new THREE.Vector2(Math.cos(th)*r, Math.sin(th)*r));
    }
    const geo = new THREE.ShapeGeometry(new THREE.Shape(pts));
    const p = geo.attributes.position;
    const col = new Float32Array(p.count*3);
    for(let i=0;i<p.count;i++){
      const x = /** @type {number} */ (p.getX(i)), y = /** @type {number} */ (p.getY(i));
      const d = Math.min(1, Math.hypot(x, y)/R);
      p.setZ(i, x*x*2.2 - Math.abs(y)*0.04);       // 沿中脉两翼上翘，叶面接光不再整片同亮
      const k = 0.62 + 0.38*d;
      col[i*3] = k; col[i*3+1] = k*0.97; col[i*3+2] = k*0.93;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    return geo;
  }).clone();
}

/** @param {any} rng @param {number} seed */
export function buildMaple(rng, seed){
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.13, 1.45, 6), BARK());
  trunk.position.y = 0.7;
  g.add(trunk);
  // 主枝从树干向上分叉，叶簇围绕枝尖与树冠中心交替排布，低画质减叶后仍覆盖每枝。
  const crowns = [new THREE.Vector3(0, 2.06, 0)];
  for(let i=0;i<3;i++){
    const root = new THREE.Vector3(0, 0.96+i*0.11, 0);
    const tip = new THREE.Vector3(Math.cos(i*2.1)*0.48, 1.68+i*0.08, Math.sin(i*2.1)*0.48);
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.052, root.distanceTo(tip), 5), BARK());
    b.position.lerpVectors(root, tip, 0.5);
    b.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0), tip.clone().sub(root).normalize());
    crowns.push(tip);
    g.add(b);
  }
  const n = 128;
  const leaf = mapleLeafGeo();
  const mesh = new THREE.InstancedMesh(leaf, LEAF(), n);
  mesh.userData.shore = { kind:'leaf', full:n, extra:false };
  mesh.frustumCulled = false;
  mesh.castShadow = true; mesh.receiveShadow = true;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const col = new THREE.Color(), e = new THREE.Euler();
  const phases = new Float32Array(n);
  for(let i=0;i<n;i++){
    const a = rng()*6.283, rad = Math.sqrt(rng())*0.37;
    p.set(Math.cos(a)*rad, (rng()-0.3)*(0.62-rad), Math.sin(a)*rad).add(crowns[i%4]);
    e.set(rng()*1.45, rng()*6.283, (rng()-0.5)*1.8);
    q.setFromEuler(e);
    const k = 0.95+rng()*0.65;
    s.set(k, k, k);
    mesh.setMatrixAt(i, m.compose(p, q, s));
    col.setHex(MAPLE_COLS[Math.floor(rng()*MAPLE_COLS.length)] ?? 0xc4492a);
    col.multiplyScalar(0.85+rng()*0.3);
    mesh.setColorAt(i, col);
    phases[i] = rng()*6.283;
  }
  leaf.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  if(mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  g.add(mesh);
  g.rotation.y = (seed%5)*0.5;
  return { object:g, obstacles:[{ c:new THREE.Vector3(0, 0.5, 0), r:0.16 }] };
}

/** @param {any} rng @param {number} seed */
export function buildBankGrass(rng, seed){
  const n = 48;
  const blade = shared('geo:bankblade', () => {
    const geo = new THREE.PlaneGeometry(0.045, 0.42, 1, 4);
    geo.translate(0, 0.21, 0);
    const p = geo.attributes.position;
    for(let i=0;i<p.count;i++){
      const y = /** @type {number} */ (p.getY(i));
      const k = y/0.42;
      p.setX(i, p.getX(i)*(1-k*k*0.98));
      p.setZ(i, k*k*0.16);
    }
    geo.computeVertexNormals();
    paintGradient(geo, 0x85925c, 0xfffaba, 0, 0.42);
    return geo;
  }).clone();
  const mesh = new THREE.InstancedMesh(blade, GRASS(), n);
  mesh.userData.shore = { kind:'grass', full:n, extra:seed%3===0 };
  mesh.frustumCulled = false;
  mesh.castShadow = false; mesh.receiveShadow = true;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const col = new THREE.Color(), phases = new Float32Array(n);
  for(let i=0;i<n;i++){
    const a = rng()*6.283, rad = Math.sqrt(rng())*0.42;
    p.set(Math.cos(a)*rad, 0, Math.sin(a)*rad);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng()*6.283);
    const k = 0.7+rng()*0.6;
    s.set(k, k*(0.75+rng()*0.5), k);
    mesh.setMatrixAt(i, m.compose(p, q, s));
    col.setHex(rng()<0.25 ? 0xdace82 : 0x94c05a);
    col.multiplyScalar(0.85+rng()*0.3);
    mesh.setColorAt(i, col);
    phases[i] = rng()*6.283;
  }
  blade.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  if(mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return { object:mesh, obstacles:[] };
}

/** @param {any} _rng @param {number} seed */
export function buildLantern(_rng, seed){
  const g = new THREE.Group();
  const stone = STONE();
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.42), stone);
  base.position.y = 0.04;
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.46, 6), stone);
  post.position.y = 0.3;
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.3), stone);
  box.position.y = 0.64;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.22, 4), stone);
  roof.position.y = 0.86;
  roof.rotation.y = Math.PI/4;
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.08), stone);
  cap.position.y = 1.0;
  g.add(base, post, box, roof, cap);
  const glow = lanternGlow();
  for(let i=0;i<4;i++){
    const w = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.14), glow);
    const a = i*Math.PI/2;
    w.position.set(Math.sin(a)*0.152, 0.64, Math.cos(a)*0.152);
    w.rotation.y = a;
    w.castShadow = false;
    g.add(w);
  }
  const light = new THREE.PointLight(0xffb56a, 0, 8, 2);
  light.position.y = 0.66;
  light.castShadow = false;
  light.userData.shoreLight = true;
  g.add(light);
  const pts = new Float32Array(10*3);
  for(let i=0;i<10;i++){
    const a = i/10*6.283+seed;
    pts[i*3] = Math.cos(a)*0.35;
    pts[i*3+1] = 0.7+(i%5)*0.12;
    pts[i*3+2] = Math.sin(a)*0.35;
  }
  const flies = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pts, 3)), fireflyMat());
  flies.frustumCulled = false;
  flies.visible = false;
  g.add(flies);
  castAll(g);
  for(const c of /** @type {any[]} */ (g.children)){ if(c.material===glow || c.isLight || c.isPoints) c.castShadow = false; }
  return { object:g, obstacles:[{ c:new THREE.Vector3(0, 0.3, 0), r:0.2 }] };
}
