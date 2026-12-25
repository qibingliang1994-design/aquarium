// @ts-check
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { rrange } from '../../utils.js';
import { shared, injectSway, injectTranslucency, paintGradient, castAll, UP } from './common.js';
import { injectSurfaceTex, surfacePair, onTexPair } from './surface-tex.js';
import { injectWet } from '../../scene/wet.js';
import { CAU_U } from '../../scene/caustics.js';

/* ================================================================
 * 岸边景物：松、秋枫、岸草、石灯。材质按类型共享，几何每个物件一份。
 * 草丛和枫叶是 InstancedMesh（画质档改 count）；树干 / 松冠 / 灯石是普通网格，走物件批处理。
 * 石灯的火室和萤火虫由 scene-runtime.glowShore 按昼夜点亮，反射 pass 照样能看见。
 * ================================================================ */

const BARK = () => shared('mat:bark', () => {
  const m = new THREE.MeshStandardMaterial({ color:0xd2c7bc, roughness:0.92, metalness:0 });
  m.customProgramCacheKey = () => 'pinePlatesV2';
  m.onBeforeCompile = sh => {
    sh.uniforms.uBarkWater = CAU_U.uCauA;
    // 沿用树皮贴图的暗缝，让水沿缝隙爬得更高。世界高度兼容批绘制。
    sh.fragmentShader = 'uniform vec4 uBarkWater;\n'+sh.fragmentShader.replace('#include <lights_physical_fragment>', `{
      float h = cameraPosition.y + (vec4(-vViewPosition,0.0)*viewMatrix).y - uBarkWater.z;
      float detail = uTexOn*(1.0-smoothstep(0.03,0.22,length(fwidth(vOPos))*uTexS));
      float crack = (1.0-smoothstep(0.026,0.088,diffuseColor.g))*detail;
      float plate = smoothstep(0.052,0.128,diffuseColor.g)*detail;
      float soak = 1.0-smoothstep(0.005,0.14+0.105*crack,h);
      // 干皮凸片褪成暖灰，裂缝和近水的湿皮保留深褐，远景树干保留清晰裂纹不死黑。
      vec3 dry = vec3(1.34,1.12,0.89)*dot(diffuseColor.rgb,vec3(0.3,0.6,0.1));
      diffuseColor.rgb = mix(diffuseColor.rgb,dry,0.56*plate*(1.0-soak));
      diffuseColor.rgb *= (1.0-0.28*crack)*(1.0-0.24*soak);
      roughnessFactor = mix(min(1.0,roughnessFactor+0.07*crack),0.43+0.13*crack,soak);
    }
    #include <lights_physical_fragment>`);
  };
  injectSurfaceTex(m, { name:'b_pine', scale:1.5, k:1.25, gain:1.78, key:'bark' });
  injectWet(m, 'bark');
  return m;
});
const NEEDLE = () => shared('mat:needle', () => {
  const m = new THREE.MeshStandardMaterial({ vertexColors:true, roughness:0.88, metalness:0, side:THREE.DoubleSide });
  // 针叶法线按树冠外形给出，背面不翻转，整簇受光连续
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
  };
  m.customProgramCacheKey = () => 'needle';
  injectTranslucency(m, { k:0.13, tint:[0.94,1,0.62] });
  injectWet(m, 'needle');
  return m;
});
const LEAF = () => shared('mat:maple', () => {
  const m = new THREE.MeshStandardMaterial({ vertexColors:true, roughness:0.62, metalness:0, side:THREE.DoubleSide });   // 顶点色 = 叶心深叶尖浅（mapleLeafGeo），再乘 instanceColor 的秋色
  injectSway(m, 0.04, 1.6, 'maple', false, 0.22);
  m.defines = { ...m.defines, USE_UV:'' };
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.customProgramCacheKey = () => `${key}_cuticle`;
  m.onBeforeCompile = (sh, renderer) => {
    prev.call(m, sh, renderer);
    // ShapeGeometry 的 UV 是叶面局部坐标，叶尖比叶心光滑，叶背偏哑。
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      roughnessFactor *= 1.07-0.29*smoothstep(0.02,0.15,length(vUv))+(gl_FrontFacing ? 0.0 : 0.12);
      #include <lights_physical_fragment>`);
  };
  injectTranslucency(m, { k:0.26, tint:[1.12,0.84,0.48] });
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
  m.customProgramCacheKey = () => 'stoneMoss';
  m.onBeforeCompile = sh => {
    // 贴图浅色斑块与朝上积水面重叠处长苔，保留原石纹和雨天反光。
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', `{
      float up = smoothstep(-0.2,0.8,transformNormalByInverseViewMatrix(nonPerturbedNormal,viewMatrix).y);
      float moss = smoothstep(0.035,0.115,diffuseColor.g)*(0.28+0.72*up)*uTexOn;
      diffuseColor.rgb *= mix(vec3(1.0),vec3(0.54,1.12,0.58),moss);
      roughnessFactor = min(1.0,roughnessFactor+0.09*moss);
    }
    #include <lights_physical_fragment>`);
  };
  injectSurfaceTex(m, { name:'r_lichen', scale:2.4, k:1.08, gain:1.72, key:'lichen' });
  injectWet(m, 'lichen');
  return m;
});
/** 火室共用这一份，昼夜只改 emissiveIntensity */
export const lanternGlow = () => shared('mat:lanternGlow', () => {
  const m = new THREE.MeshStandardMaterial({
    color:0x583a21, emissive:new THREE.Color(0xf4b574), emissiveIntensity:0.04, roughness:0.82, metalness:0,
  });
  m.defines = { ...m.defines, USE_UV:'' };
  m.customProgramCacheKey = () => 'lanternPaper';
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance *= 0.88-0.36*smoothstep(0.14,0.65,length(vUv-0.5));`);
  };
  return m;
});
export const fireflyMat = () => shared('mat:firefly', () => {
  const m = new THREE.PointsMaterial({ color:0xc6ff8a, size:0.09, transparent:true, opacity:0, depthWrite:false, toneMapped:false });
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_particle_fragment>', `#include <map_particle_fragment>
      float radius = length(gl_PointCoord - 0.5);
      diffuseColor.a *= 1.0 - smoothstep(0.1, 0.5, radius);`);
  };
  return m;
});

/** 重算法线后合拢侧面 UV 纵缝，端盖仍保留独立法线。
 * @param {THREE.CylinderGeometry} geo */
function smoothTube(geo){
  geo.computeVertexNormals();
  const { radialSegments:radial, heightSegments:segs } = geo.parameters;
  const n = geo.attributes.normal, v = new THREE.Vector3(), w = new THREE.Vector3();
  for(let i=0;i<=segs;i++){
    const a = i*(radial+1), b = a+radial;
    v.fromBufferAttribute(n, a).add(w.fromBufferAttribute(n, b)).normalize();
    n.setXYZ(a, v.x, v.y, v.z);
    n.setXYZ(b, v.x, v.y, v.z);
  }
}

/** 沿弧长搬移渐细圆柱的各圈和端盖，保留原索引与 UV。
 * @param {THREE.Curve<THREE.Vector3>} curve @param {number} r0 @param {number} r1
 * @param {number} segs @param {number} radial @param {number} [flare] @param {boolean} [open] */
function taperTube(curve, r0, r1, segs, radial, flare=0, open=true){
  const len = curve.getLength(), centers = curve.getSpacedPoints(segs);
  const { normals, binormals } = curve.computeFrenetFrames(segs, false);
  const geo = new THREE.CylinderGeometry(r1, r0, len, radial, segs, open);
  const p = geo.attributes.position, v = new THREE.Vector3();
  for(let i=0;i<p.count;i++){
    const j = Math.round((p.getY(i)/len+0.5)*segs);
    const x = p.getX(i), z = p.getZ(i);
    let scale = 1;
    if(flare){
      const a = Math.atan2(x,z), t = j/segs;
      const lobe = 0.6+0.35*Math.cos(3*a+0.4)+0.15*Math.sin(4*a);
      scale += flare*lobe*Math.exp(-12*t)+0.035*Math.sin(2*a+4*t);
    }
    v.copy(centers[j]).addScaledVector(normals[j], x*scale).addScaledVector(binormals[j], -z*scale);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  smoothTube(geo);
  return geo;
}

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
  const base = mergeVertices(new THREE.IcosahedronGeometry(1,1).deleteAttribute('uv').deleteAttribute('normal'));
  base.computeVertexNormals();
  // 每团树冠 = 一小块暗色内芯 + 一圈向外上方张开的针束；层间留出透缝，轮廓是针尖而不是球面
  /** @param {THREE.Vector3} tip @param {number} a @param {number} r */
  function crown(tip, a, r){
    for(const side of [0,-1,1]){
      const w = side ? r*0.78 : r, at = new THREE.Vector3(side ? -r*0.42 : 0, side ? -r*0.12 : r*0.16, side*r*0.62)
        .applyAxisAngle(UP, a).add(tip);
      const core = base.clone();
      paintGradient(core, c0.clone().multiplyScalar(0.6), c0, -1, 1);
      tufts.push(core.scale(w*0.66, w*0.27, w*0.6).translate(at.x, at.y, at.z));
      tufts.push(needles(at, w));
    }
  }
  /** @param {THREE.Vector3} at @param {number} w */
  function needles(at, w){
    const bundles = 46, per = 6, n = bundles*per*3;
    const pos = new Float32Array(n*3), nor = new Float32Array(n*3), col = new Float32Array(n*3);
    const root = new THREE.Vector3(), out = new THREE.Vector3(), dir = new THREE.Vector3(), wide = new THREE.Vector3(), c = new THREE.Color();
    let k = 0;
    for(let i=0;i<bundles;i++){
      const th = i*2.39996, h = 1-1.35*(i+0.5)/bundles, rr = Math.sqrt(Math.max(0, 1-h*h));
      out.set(Math.cos(th)*rr, h, Math.sin(th)*rr);
      root.set(out.x*w*0.62, out.y*w*0.25, out.z*w*0.56).add(at);
      const tone = 0.78+0.22*rng()+0.21*h;
      for(let j=0;j<per;j++){
        dir.set(out.x+rrange(rng,-0.65,0.65), out.y*0.5+rrange(rng,0.05,0.75), out.z+rrange(rng,-0.65,0.65)).normalize();
        wide.crossVectors(dir, UP).normalize().multiplyScalar(0.013+0.006*rng());
        const L = w*rrange(rng, 0.34, 0.52);
        const tri = [root.x-wide.x, root.y, root.z-wide.z, root.x+wide.x, root.y, root.z+wide.z, root.x+dir.x*L, root.y+dir.y*L, root.z+dir.z*L];
        for(let v=0;v<3;v++){
          pos.set(tri.slice(v*3, v*3+3), k*3);
          nor.set([out.x*0.6, 0.55+out.y*0.5, out.z*0.6], k*3);
          c.copy(v===2 ? c1 : c0).multiplyScalar(tone*(v===2 ? 1.04 : 0.91));
          col.set([c.r, c.g, c.b], k*3);
          k++;
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex([...Array(n).keys()]);
    return geo;
  }
  const top = new THREE.Vector3(-lean*0.4, 2.69, 0);
  const trunk = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0,-0.04,0), new THREE.Vector3(-0.09+lean*0.4,0.48,0.04),
    new THREE.Vector3(0.12+lean,1.18,0.07), new THREE.Vector3(0.08+lean,1.63,-0.02),
    new THREE.Vector3(-0.085,2.21,-0.05), top,
  ]);
  wood.push(taperTube(trunk, 0.137, 0.018, 12, 10, 0.43, false));
  for(let i=0;i<9;i++){
    const t = i/8, a = i*2.4+rng()*0.95, length = (0.49-0.15*t)*(0.86+rng()*0.21);
    const root = trunk.getPointAt(0.305+0.54*t+0.022*Math.sin(i*2.4));
    const rise = 0.11+rng()*0.16, sweep = Math.sin(a*1.6);
    const tip = new THREE.Vector3(length, rise, 0).applyAxisAngle(UP, a).add(root);
    const branch = new THREE.CubicBezierCurve3(root,
      new THREE.Vector3(length*0.43, -0.09+0.06*t, 0.065*sweep).applyAxisAngle(UP, a).add(root),
      new THREE.Vector3(length*0.8, rise*0.18, 0.05*sweep).applyAxisAngle(UP, a).add(root), tip);
    wood.push(taperTube(branch, 0.049-0.021*t+0.003*sweep, 0.011, 6, 6));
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
  const trunk = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0,-0.04,0), new THREE.Vector3(-0.055,0.26,0.025),
    new THREE.Vector3(-0.11,0.53,0.055), new THREE.Vector3(-0.034,0.9,0.02),
    new THREE.Vector3(0.035,1.17,-0.018), new THREE.Vector3(0.012,1.42,-0.055),
  ]);
  g.add(new THREE.Mesh(taperTube(trunk, 0.123, 0.046, 10, 10, 0.42, false), BARK()));
  // 主枝从树干向上分叉，叶簇围绕枝尖与树冠中心交替排布，低画质减叶后仍覆盖每枝。
  const crowns = [new THREE.Vector3(0, 2.06, 0)];
  const leader = new THREE.CatmullRomCurve3([
    trunk.getPointAt(0.96), new THREE.Vector3(-0.046,1.61,-0.08),
    new THREE.Vector3(-0.07,1.84,0.015), crowns[0],
  ]);
  const twigs = [taperTube(leader, 0.046, 0.009, 6, 7)];
  for(let i=0;i<3;i++){
    const root = trunk.getPointAt([0.66,0.76,0.86][i]);
    const a = [0.14,1.95,4.31][i], reach = [0.54,0.43,0.49][i];
    const tip = new THREE.Vector3(Math.cos(a)*reach, [1.67,1.82,1.76][i], Math.sin(a)*reach);
    const geo = new THREE.CylinderGeometry(0.015, 0.05-0.004*i, root.distanceTo(tip), 8, 5);
    const b = new THREE.Mesh(geo, BARK());
    b.position.lerpVectors(root, tip, 0.5);
    b.quaternion.setFromUnitVectors(UP, tip.clone().sub(root).normalize());
    // 仅弯曲中间四圈，二级枝从相应弯曲截面的中心出发。
    const p = geo.attributes.position;
    for(let j=1;j<5;j++){
      const t = j/5, bow = Math.sin(t*Math.PI);
      const offset = new THREE.Vector3(0.085*bow, 0, (0.11*t-0.025)*bow).applyAxisAngle(UP, -a);
      for(let k=0;k<=8;k++){
        const v = (5-j)*9+k;
        p.setXYZ(v, p.getX(v)+offset.x, p.getY(v), p.getZ(v)+offset.z);
      }
      if(j===2 || (j===3 && i!==1)){
        const start = offset.applyQuaternion(b.quaternion).add(root.clone().lerp(tip, t));
        const side = j===2 ? -1 : 1;
        const end = new THREE.Vector3(-0.085, 0.1, side*0.21).applyAxisAngle(UP, -a).add(tip);
        const mid = start.clone().lerp(end, 0.5).add(new THREE.Vector3(-0.06, 0, side*0.08).applyAxisAngle(UP, -a));
        twigs.push(taperTube(new THREE.QuadraticBezierCurve3(start, mid, end), 0.021, 0.005, 4, 5));
      }
    }
    smoothTube(geo);
    crowns.push(tip);
    g.add(b);
  }
  g.add(new THREE.Mesh(mergeGeometries(twigs), BARK()));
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
  // 六角石灯笼：基座、竿、中台、火室、起翘的笠、宝珠。每段由六边形截面叠成，棱面保持平直
  /** @param {[number,number][]} pts 半径与高度 @param {number} [seg] */
  const turned = (pts, seg=6) => {
    const geo = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg).toNonIndexed();
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, stone));
  };
  turned([[0,0],[0.25,0],[0.25,0.06],[0.2,0.11],[0.12,0.13],[0,0.13]]);
  turned([[0.085,0.12],[0.075,0.28],[0.09,0.3],[0.09,0.33],[0.075,0.35],[0.085,0.5]], 10);
  turned([[0.09,0.49],[0.2,0.55],[0.21,0.6],[0.16,0.61],[0,0.61]]);
  turned([[0.15,0.6],[0.145,0.82],[0,0.82]]);
  turned([[0,0.8],[0.15,0.8],[0.335,0.845],[0.345,0.875],[0.24,0.905],[0.13,0.965],[0.06,1.0],[0,1.0]]);
  turned([[0,0.99],[0.045,1.0],[0.06,1.04],[0.04,1.085],[0,1.12]], 10);
  const glow = lanternGlow();
  for(let i=0;i<6;i++){
    const w = new THREE.Mesh(new THREE.PlaneGeometry(0.085, 0.13), glow);
    const a = (i+0.5)*Math.PI/3;
    w.position.set(Math.sin(a)*0.1295, 0.71, Math.cos(a)*0.1295);
    w.rotation.y = a;
    w.castShadow = false;
    g.add(w);
  }
  const light = new THREE.PointLight(0xffb56a, 0, 8, 2);
  light.position.y = 0.71;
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
