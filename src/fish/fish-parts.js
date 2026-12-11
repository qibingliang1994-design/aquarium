// @ts-check
import * as THREE from 'three';

/* ================================================================
 * 照片皮鱼逼真部位生成与区域标定（纯逻辑，Node 可测）：
 *  1. 3D 凸起玻璃体眼球：为缺失独立眼球（part 6）的照片皮海鱼生成左右半椭球眼球
 *     几何体与旋转枢轴 _piv（遵循 photo-fish.js 的 Blender Z-up 约定：[x, -z, y]），
 *     使之自动接入眼动扫视与看镜头着色器；
 *  2. 鳃盖呼吸区 & 鳃裂暗缝：在躯干头部后缘自动标定连续权重 _partDetail.xy；
 *  3. 鳞片区遮罩 & 生物虹彩参数：标定躯干鳞片分布 _partDetail.z（无鳞鱼 scaleF=0），
 *     以及各物种的鳞片密度、虹彩强度与色调。
 * ================================================================ */

/**
 * @typedef {{ u:number, v:number, rU:number, bulge?:number }} EyeCalibration
 * @typedef {{ s0:number, s1:number, y0:number, y1:number }} GillRange
 * @typedef {{ scaleF:number, irid:number, iridTint:[number,number,number], finRibs?:number, eye?:EyeCalibration, gill?:GillRange }} FishPartSpec
 */

const clamp = (/** @type {number} */ v, /** @type {number} */ a, /** @type {number} */ b) => v < a ? a : v > b ? b : v;
const sstep = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** @type {GillRange} */
const DEFAULT_GILL = { s0: 0.13, s1: 0.28, y0: -0.58, y1: 0.34 };

/** @type {FishPartSpec} */
export const DEFAULT_PART_SPEC = {
  scaleF: 18,
  irid: 0.18,
  iridTint: [0.68, 0.90, 1.0],
  finRibs: 42,
  gill: DEFAULT_GILL,
};

/** 物种级逼真部位标定表（eye.u/v 与 glTF TEXCOORD_0 对齐，v=0 在顶部）
 * @type {Record<string, Partial<FishPartSpec>>} */
export const FISH_PART_SPECS = {
  // —— 6 种自建照片皮海鱼（补充 3D 立体凸起眼球 + 精细鳃区与虹彩） ——
  clown:    { scaleF: 20, irid: 0.14, iridTint: [1.0, 0.72, 0.42], finRibs: 36, eye: { u: 0.142, v: 0.280, rU: 0.024, bulge: 0.52 }, gill: { s0: 0.15, s1: 0.29, y0: -0.55, y1: 0.30 } },
  ytang:    { scaleF: 24, irid: 0.16, iridTint: [1.0, 0.95, 0.48], finRibs: 48, eye: { u: 0.180, v: 0.328, rU: 0.030, bulge: 0.55 }, gill: { s0: 0.18, s1: 0.32, y0: -0.45, y1: 0.28 } },
  btang:    { scaleF: 22, irid: 0.22, iridTint: [0.42, 0.78, 1.0], finRibs: 44, eye: { u: 0.145, v: 0.240, rU: 0.026, bulge: 0.50 }, gill: { s0: 0.15, s1: 0.28, y0: -0.52, y1: 0.28 } },
  angel:    { scaleF: 18, irid: 0.20, iridTint: [0.95, 0.92, 0.65], finRibs: 46, eye: { u: 0.138, v: 0.455, rU: 0.033, bulge: 0.52 }, gill: { s0: 0.16, s1: 0.30, y0: -0.48, y1: 0.30 } },
  idol:     { scaleF: 22, irid: 0.15, iridTint: [0.75, 0.95, 1.0], finRibs: 44, eye: { u: 0.188, v: 0.320, rU: 0.022, bulge: 0.50 }, gill: { s0: 0.19, s1: 0.33, y0: -0.42, y1: 0.28 } },
  mandarin: { scaleF: 0,  irid: 0.28, iridTint: [0.35, 0.95, 0.98], finRibs: 36, eye: { u: 0.112, v: 0.328, rU: 0.024, bulge: 0.58 }, gill: { s0: 0.12, s1: 0.25, y0: -0.52, y1: 0.32 } },
  // —— 12 种淡水照片皮鱼（已有 part 6 眼球，调优鳞片密度与结构色虹彩） ——
  tetra:     { scaleF: 20, irid: 0.32, iridTint: [0.30, 0.88, 1.0],  finRibs: 34 },
  gold:      { scaleF: 14, irid: 0.16, iridTint: [1.0, 0.78, 0.48],  finRibs: 46 },
  cory:      { scaleF: 0,  irid: 0.08, iridTint: [0.98, 0.92, 0.85], finRibs: 36 }, // 无圆鳞（采用 2K 骨板贴图 + 极柔和暖白湿润光泽）
  guppy:     { scaleF: 20, irid: 0.30, iridTint: [0.55, 0.90, 1.0],  finRibs: 40 },
  betta:     { scaleF: 18, irid: 0.28, iridTint: [0.95, 0.42, 0.68], finRibs: 54 },
  harlequin: { scaleF: 20, irid: 0.24, iridTint: [1.0, 0.72, 0.62],  finRibs: 34 },
  rummy:     { scaleF: 22, irid: 0.24, iridTint: [0.85, 0.95, 1.0],  finRibs: 36 },
  ember:     { scaleF: 22, irid: 0.20, iridTint: [1.0, 0.62, 0.36],  finRibs: 32 },
  oto:       { scaleF: 0,  irid: 0.12, iridTint: [0.82, 0.88, 0.78], finRibs: 32 }, // 小精灵吸盘鱼无圆鳞
  ram:       { scaleF: 18, irid: 0.34, iridTint: [0.38, 0.90, 1.0],  finRibs: 42 },
  scalare:   { scaleF: 18, irid: 0.22, iridTint: [0.76, 0.92, 1.0],  finRibs: 48 },
  gourami:   { scaleF: 18, irid: 0.28, iridTint: [0.35, 0.86, 1.0],  finRibs: 44 },
};

/** 合并物种部位配置 @param {string} [speciesId] @returns {FishPartSpec} */
export function getPartSpec(speciesId){
  const ov = speciesId ? FISH_PART_SPECS[speciesId] : undefined;
  return {
    ...DEFAULT_PART_SPEC,
    ...ov,
    gill: ov?.gill ?? DEFAULT_GILL,
  };
}

/** 从躯干顶点（part === 0 且 |z| > 0）中查找与目标 UV 最接近的眼眶几何基准与体表坐标比例
 * @param {THREE.BufferAttribute} pos @param {THREE.BufferAttribute} uv @param {THREE.BufferAttribute} fin
 * @param {number} eyeU @param {number} eyeV */
function locateEyeAnchor(pos, uv, fin, eyeU, eyeV){
  let bestD = Infinity, bestX = 0, bestY = 0, bestZ = 0, bestU = 0, bestV = 0;
  let uMin = Infinity, uMax = -Infinity, xAtUMin = 0, xAtUMax = 0;
  let vMin = Infinity, vMax = -Infinity, yAtVMin = 0, yAtVMax = 0;
  for(let i = 0; i < pos.count; i++){
    if(Math.round(fin.getX(i)) !== 0) continue;
    const z = Math.abs(pos.getZ(i));
    if(z < 1e-6) continue;
    const x = pos.getX(i), y = pos.getY(i), u = uv.getX(i), v = uv.getY(i);
    if(u < uMin){ uMin = u; xAtUMin = x; }
    if(u > uMax){ uMax = u; xAtUMax = x; }
    if(v < vMin){ vMin = v; yAtVMin = y; }
    if(v > vMax){ vMax = v; yAtVMax = y; }
    const d = (u - eyeU) ** 2 + (v - eyeV) ** 2;
    if(d < bestD){ bestD = d; bestX = x; bestY = y; bestZ = z; bestU = u; bestV = v; }
  }
  const dxdu = (uMax - uMin) > 1e-4 ? (xAtUMax - xAtUMin) / (uMax - uMin) : -0.1;
  const dydv = (vMax - vMin) > 1e-4 ? (yAtVMax - yAtVMin) / (vMax - vMin) : -0.1;
  const ex = bestX + (eyeU - bestU) * dxdu;
  const ey = bestY + (eyeV - bestV) * dydv;
  return { ex, ey, ez: bestZ, dxdu, dydv };
}

/** 生成一对左右对称的 3D 半椭球眼球几何数据（part 6）
 * @param {number} ex @param {number} ey @param {number} ez @param {number} dxdu @param {number} dydv @param {EyeCalibration} eye */
function buildEyePair(ex, ey, ez, dxdu, dydv, eye){
  const rx = Math.abs(dxdu) * eye.rU;
  const ry = rx;                                   // 鱼眼在正侧视下接近正圆
  const rz = rx * (eye.bulge ?? 0.52);             // 向外凸起的角膜/晶体厚度
  const invDx = Math.abs(dxdu) > 1e-6 ? 1 / dxdu : 0;
  const invDy = Math.abs(dydv) > 1e-6 ? 1 / dydv : 0;
  const segU = 14, segV = 7;

  /** @type {number[]} */ const pos = [];
  /** @type {number[]} */ const norm = [];
  /** @type {number[]} */ const uv = [];
  /** @type {number[]} */ const fin = [];
  /** @type {number[]} */ const piv = [];
  /** @type {number[]} */ const detail = [];
  /** @type {number[]} */ const idx = [];

  for(const side of [1, -1]){
    const baseVert = pos.length / 3;
    // 枢轴略嵌入体内（ez * 0.62），遵循 Blender Z-up 写入约定 [x, -z, y] → shader 还原为 [x, y, z]
    const pivZ = side * Math.max(ez * 0.62, rx * 0.35);
    const pivBlender = [ex, -pivZ, ey];
    const zBase = side * (ez * 0.84);              // 基座略嵌入体表，转向/扫视时不露缝

    for(let iv = 0; iv <= segV; iv++){
      const phi = (iv / segV) * (Math.PI * 0.5);   // 0（边缘）→ π/2（穹顶）
      const cp = Math.cos(phi), sp = Math.sin(phi);
      for(let iu = 0; iu <= segU; iu++){
        const th = (iu / segU) * Math.PI * 2;
        const ct = Math.cos(th), st = Math.sin(th);
        const lx = rx * cp * ct;
        const ly = ry * cp * st;
        const lz = side * rz * sp;
        pos.push(ex + lx, ey + ly, zBase + lz);

        // 椭球法线
        const nx = (cp * ct) / Math.max(rx, 1e-6);
        const ny = (cp * st) / Math.max(ry, 1e-6);
        const nz = (side * sp) / Math.max(rz, 1e-6);
        const nl = Math.hypot(nx, ny, nz) || 1;
        norm.push(nx / nl, ny / nl, nz / nl);

        // UV 直接映射回照片贴图的眼眶区域，保证虹膜/瞳孔图案精准附着在凸起半球上
        const u = clamp(eye.u + lx * invDx, 0.001, 0.999);
        const v = clamp(eye.v + ly * invDy, 0.001, 0.999);
        uv.push(u, v);

        fin.push(6.0, 1.0, 0.0);
        piv.push(pivBlender[0], pivBlender[1], pivBlender[2]);
        // detail.w = 1.0 标记为程序合成眼球，uRealism=0 时在顶点着色器里退化隐藏
        detail.push(0.0, 0.0, 0.0, 1.0);
      }
    }

    const row = segU + 1;
    for(let iv = 0; iv < segV; iv++){
      for(let iu = 0; iu < segU; iu++){
        const a = baseVert + iv * row + iu;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        // 确保外法向在 side=+1 / -1 时朝外（右手定则）
        if(side > 0){
          idx.push(a, b, c, b, d, c);
        } else {
          idx.push(a, c, b, b, c, d);
        }
      }
    }
  }
  return { pos, norm, uv, fin, piv, detail, idx };
}

/** 增强照片皮鱼几何体：计算鳃盖/鳃裂/鳞片顶点遮罩 _partDetail，并按需附加 3D 凸起眼球
 * @param {{ geometry:THREE.BufferGeometry, swim:{ snout:number, length:number } }} src
 * @param {string} [speciesId]
 * @returns {{ geometry:THREE.BufferGeometry, spec:FishPartSpec, hasSyntheticEye:boolean }} */
export function enhancePhotoGeometry(src, speciesId){
  const spec = getPartSpec(speciesId);
  const srcGeo = src.geometry;
  const posAttr = /** @type {THREE.BufferAttribute} */ (srcGeo.attributes.position);
  const normAttr = /** @type {THREE.BufferAttribute} */ (srcGeo.attributes.normal);
  const uvAttr = /** @type {THREE.BufferAttribute} */ (srcGeo.attributes.uv);
  const finAttr = /** @type {THREE.BufferAttribute} */ (srcGeo.attributes._fin);
  const pivAttr = /** @type {THREE.BufferAttribute} */ (srcGeo.attributes._piv);

  // 统计原网格体高范围，以及是否已自带 part 6 眼球
  let yMin = Infinity, yMax = -Infinity, hasEye = false;
  for(let i = 0; i < posAttr.count; i++){
    const part = Math.round(finAttr.getX(i));
    if(part === 6) hasEye = true;
    if(part === 0){
      const y = posAttr.getY(i);
      if(y < yMin) yMin = y;
      if(y > yMax) yMax = y;
    }
  }
  const yMid = (yMin + yMax) * 0.5;
  const yHalf = Math.max((yMax - yMin) * 0.5, 1e-5);
  const gill = spec.gill ?? DEFAULT_GILL;

  // 为原几何体每个顶点生成 _partDetail = [gillBreath, gillSlit, scaleMask, isSyntheticEye(0)]
  const baseCount = posAttr.count;
  const baseDetail = new Float32Array(baseCount * 4);
  const snout = src.swim.snout;
  const len = Math.max(src.swim.length, 1e-5);

  for(let i = 0; i < baseCount; i++){
    const part = Math.round(finAttr.getX(i));
    if(part !== 0) continue;
    const zAbs = Math.abs(posAttr.getZ(i));
    if(zAbs < 1e-6) continue;                      // 轮廓边缘不鼓鳃、不划鳃缝

    const x = posAttr.getX(i), y = posAttr.getY(i);
    const s = (snout - x) / len;                   // 吻端 0 → 尾尖 1
    const vy = (y - yMid) / yHalf;                 // 归一化高度 -1..1

    // 鳃盖区域：沿垂直方向呈向前凸起的轻微弧线（中部略靠后，上下缘略靠前）
    const curveShift = 0.025 * (1 - clamp(vy * vy * 2.2, 0, 1));
    const sEnd = gill.s1 + curveShift;
    const yMask = sstep(gill.y0, gill.y0 + 0.16, vy) * (1 - sstep(gill.y1 - 0.16, gill.y1, vy));
    const sRise = sstep(gill.s0, gill.s0 + (sEnd - gill.s0) * 0.65, s);
    const sDrop = 1 - sstep(sEnd - 0.028, sEnd + 0.012, s);
    const gillBreath = sRise * sDrop * yMask;

    // 鳃裂暗缝：紧贴鳃盖后缘弧线 sEnd 的窄高斯条纹
    const ds = (s - sEnd) / 0.014;
    const slitY = sstep(gill.y0 + 0.05, gill.y0 + 0.18, vy) * (1 - sstep(gill.y1 - 0.18, gill.y1 - 0.05, vy));
    const gillSlit = Math.exp(-ds * ds) * slitY;

    // 鳞片遮罩：鳃后体侧（s 0.23 → 0.85），平滑过渡；无鳞鱼仍保留 0..1 虹彩区供体表湿润结构色使用
    const scaleMask = sstep(0.20, 0.28, s) * (1 - sstep(0.80, 0.90, s));

    const o = i * 4;
    baseDetail[o] = gillBreath;
    baseDetail[o + 1] = gillSlit;
    baseDetail[o + 2] = scaleMask;
    baseDetail[o + 3] = 0.0;
  }

  // 若未自带眼球且有眼眶标定，则合成左右 3D 眼球并与原几何合并
  let extra = null;
  if(!hasEye && spec.eye){
    const anchor = locateEyeAnchor(posAttr, uvAttr, finAttr, spec.eye.u, spec.eye.v);
    if(anchor.ez > 1e-6 && Math.abs(anchor.dxdu) > 1e-5){
      extra = buildEyePair(anchor.ex, anchor.ey, anchor.ez, anchor.dxdu, anchor.dydv, spec.eye);
    }
  }

  const geo = new THREE.BufferGeometry();
  if(!extra){
    for(const [k, a] of Object.entries(srcGeo.attributes)) geo.setAttribute(k, a);
    if(srcGeo.index) geo.setIndex(srcGeo.index);
    geo.setAttribute('_partDetail', new THREE.BufferAttribute(baseDetail, 4));
    return { geometry: geo, spec, hasSyntheticEye: false };
  }

  const addCount = extra.pos.length / 3;
  const totalCount = baseCount + addCount;
  const mPos = new Float32Array(totalCount * 3);
  const mNorm = new Float32Array(totalCount * 3);
  const mUv = new Float32Array(totalCount * 2);
  const mFin = new Float32Array(totalCount * 3);
  const mPiv = new Float32Array(totalCount * 3);
  const mDet = new Float32Array(totalCount * 4);

  for(let i = 0; i < baseCount; i++){
    const i3 = i * 3, i2 = i * 2;
    mPos[i3] = posAttr.getX(i);   mPos[i3 + 1] = posAttr.getY(i);   mPos[i3 + 2] = posAttr.getZ(i);
    mNorm[i3] = normAttr.getX(i); mNorm[i3 + 1] = normAttr.getY(i); mNorm[i3 + 2] = normAttr.getZ(i);
    mUv[i2] = uvAttr.getX(i);     mUv[i2 + 1] = uvAttr.getY(i);
    mFin[i3] = finAttr.getX(i);   mFin[i3 + 1] = finAttr.getY(i);   mFin[i3 + 2] = finAttr.getZ(i);
    mPiv[i3] = pivAttr.getX(i);   mPiv[i3 + 1] = pivAttr.getY(i);   mPiv[i3 + 2] = pivAttr.getZ(i);
  }
  mDet.set(baseDetail, 0);

  mPos.set(extra.pos, baseCount * 3);
  mNorm.set(extra.norm, baseCount * 3);
  mUv.set(extra.uv, baseCount * 2);
  mFin.set(extra.fin, baseCount * 3);
  mPiv.set(extra.piv, baseCount * 3);
  mDet.set(extra.detail, baseCount * 4);

  const srcIdx = srcGeo.index;
  const srcIdxCount = srcIdx ? srcIdx.count : baseCount;
  const mergedIdx = new Uint32Array(srcIdxCount + extra.idx.length);
  if(srcIdx){
    for(let i = 0; i < srcIdxCount; i++) mergedIdx[i] = srcIdx.getX(i);
  } else {
    for(let i = 0; i < baseCount; i++) mergedIdx[i] = i;
  }
  for(let i = 0; i < extra.idx.length; i++) mergedIdx[srcIdxCount + i] = baseCount + extra.idx[i];

  geo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(mNorm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(mUv, 2));
  geo.setAttribute('_fin', new THREE.BufferAttribute(mFin, 3));
  geo.setAttribute('_piv', new THREE.BufferAttribute(mPiv, 3));
  geo.setAttribute('_partDetail', new THREE.BufferAttribute(mDet, 4));
  geo.setIndex(new THREE.BufferAttribute(mergedIdx, 1));
  return { geometry: geo, spec, hasSyntheticEye: true };
}
