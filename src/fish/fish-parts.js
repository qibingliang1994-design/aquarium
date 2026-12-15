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

/** 熊猫鼠（cory）正面解剖轮廓精修：
 *  1. 将尖顶杏仁横截面重塑为底栖鼠鱼的圆拱背 + 宽颊 + 平底腹（D 字形/馒头形），并重算平滑躯干法线；
 *  2. 将自带的扁平眼球（part 6）外凸隆起并贴合新两颊；
 *  3. 将中面单根触须（part 1 前下须）左右克隆外展为八字形胡须。
 * @param {Float32Array} bPos @param {Float32Array} bNorm @param {Float32Array} bUv
 * @param {Float32Array} bFin @param {Float32Array} bPiv
 * @param {THREE.BufferAttribute|null} srcIdx
 * @param {number} snout @param {number} len @param {number} yMid @param {number} yHalf
 * @returns {{ pos:number[], norm:number[], uv:number[], fin:number[], piv:number[], detail:number[], idx:number[] } | null}
 */
function sculptCoryProfile(bPos, bNorm, bUv, bFin, bPiv, srcIdx, snout, len, yMid, yHalf){
  const n = bPos.length / 3;
  // 统一的纵向截面位移（保证躯干与附着在背顶/腹底的鳍与触须严格同步，绝不垂直脱臼）
  const yDelta = (/** @type {number} */ x, /** @type {number} */ y)=>{
    const s = (snout - x) / len;
    const wBody = 1 - sstep(0.55, 0.85, s);
    if(wBody <= 1e-4) return 0;
    const vy = clamp((y - yMid) / yHalf, -1, 1);
    const topDrop = 0.04 * yHalf * sstep(0.75, 1.0, vy) * wBody;
    const botLift = 0.14 * yHalf * sstep(-0.35, -1.0, vy) * wBody;
    return -topDrop + botLift;
  };

  // 1. 重塑躯干截面：圆拱背 + 宽颊 + 平底腹，并同步偏移背鳍/臀鳍/腹鳍/触须的 Y 坐标与 _piv.z
  for(let i = 0; i < n; i++){
    const part = Math.round(bFin[i * 3]);
    const x = bPos[i * 3], y = bPos[i * 3 + 1], z = bPos[i * 3 + 2];
    if(part === 0){
      const s = (snout - x) / len;
      const wBody = 1 - sstep(0.55, 0.85, s);
      if(wBody <= 1e-4) continue;
      const vy = (y - yMid) / yHalf;
      const archW = sstep(-0.6, 0.25, vy) * (1 - 0.35 * sstep(0.65, 1.0, vy));
      const flatW = sstep(-0.35, -1.0, vy);
      const zScale = 1 + wBody * (0.24 * archW + 0.20 * flatW);
      bPos[i * 3 + 2] = z * zScale;
      bPos[i * 3 + 1] = y + yDelta(x, y);
    } else if(part === 1 || part === 5){
      const dy = yDelta(x, y);
      // 腹侧鳍根（part 5 或腹侧 part 1）略多向上嵌 0.00025，确保紧贴新腹底无缝隙
      const embed = (part === 5 || y < yMid) ? len * 0.006 : 0;
      bPos[i * 3 + 1] = y + dy + embed;
      // 同步调整 _piv.z（Blender Z-up 中 _piv.z 对应 Three.js 的 Y）
      if(bPiv[i * 3] ** 2 + bPiv[i * 3 + 1] ** 2 + bPiv[i * 3 + 2] ** 2 > 1e-10){
        bPiv[i * 3 + 2] += dy + embed;
      }
    }
  }

  // 重算躯干（part 0）平滑顶点法线（忽略其余部位的三角形）
  if(srcIdx){
    const acc = new Float32Array(n * 3);
    for(let t = 0; t < srcIdx.count; t += 3){
      const a = srcIdx.getX(t), b = srcIdx.getX(t + 1), c = srcIdx.getX(t + 2);
      if(Math.round(bFin[a * 3]) !== 0 || Math.round(bFin[b * 3]) !== 0 || Math.round(bFin[c * 3]) !== 0) continue;
      const ax = bPos[a * 3], ay = bPos[a * 3 + 1], az = bPos[a * 3 + 2];
      const bx = bPos[b * 3] - ax, by = bPos[b * 3 + 1] - ay, bz = bPos[b * 3 + 2] - az;
      const cx = bPos[c * 3] - ax, cy = bPos[c * 3 + 1] - ay, cz = bPos[c * 3 + 2] - az;
      const nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx;
      for(const v of [a, b, c]){ acc[v * 3] += nx; acc[v * 3 + 1] += ny; acc[v * 3 + 2] += nz; }
    }
    for(let i = 0; i < n; i++){
      if(Math.round(bFin[i * 3]) !== 0) continue;
      const l = Math.hypot(acc[i * 3], acc[i * 3 + 1], acc[i * 3 + 2]);
      if(l > 1e-10){ bNorm[i * 3] = acc[i * 3] / l; bNorm[i * 3 + 1] = acc[i * 3 + 1] / l; bNorm[i * 3 + 2] = acc[i * 3 + 2] / l; }
    }
  }

  // 2. 眼球微凸并贴合新两颊（part 6）
  for(const side of [1, -1]){
    let cz = 0, cnt = 0;
    for(let i = 0; i < n; i++){
      if(Math.round(bFin[i * 3]) !== 6) continue;
      const z = bPos[i * 3 + 2];
      if((side > 0 && z > 0) || (side < 0 && z < 0)){ cz += z; cnt++; }
    }
    if(cnt > 0){
      cz /= cnt;
      const shiftOut = side * (len * 0.012);
      for(let i = 0; i < n; i++){
        if(Math.round(bFin[i * 3]) !== 6) continue;
        const z = bPos[i * 3 + 2];
        if((side > 0 && z > 0) || (side < 0 && z < 0)){
          bPos[i * 3 + 2] = cz + (z - cz) * 1.4 + shiftOut;
          bPiv[i * 3 + 1] -= shiftOut; // Blender Z-up: shader piv.z = -_piv.y
        }
      }
    }
  }

  // 3. 触须左右八字外展：找出吻前下方 part 1 的触须顶点与三角形，原件改左须(+1)，再克隆对称右须(-1)
  if(!srcIdx) return null;
  const isBarb = new Uint8Array(n);
  let yTop = -Infinity, yBot = Infinity, barbCount = 0;
  for(let i = 0; i < n; i++){
    if(Math.round(bFin[i * 3]) === 1 && bPos[i * 3] > snout * 0.72 && bPos[i * 3 + 1] < yMid){
      isBarb[i] = 1; barbCount++;
      if(bPos[i * 3 + 1] > yTop) yTop = bPos[i * 3 + 1];
      if(bPos[i * 3 + 1] < yBot) yBot = bPos[i * 3 + 1];
    }
  }
  if(barbCount < 3 || yTop <= yBot) return null;

  /** @type {number[]} */ const barbTris = [];
  for(let t = 0; t < srcIdx.count; t += 3){
    const a = srcIdx.getX(t), b = srcIdx.getX(t + 1), c = srcIdx.getX(t + 2);
    if(isBarb[a] && isBarb[b] && isBarb[c]) barbTris.push(a, b, c);
  }
  if(barbTris.length === 0) return null;

  // 先克隆右须（-1）再修改左须（+1）
  /** @type {number[]} */ const pos = [];
  /** @type {number[]} */ const norm = [];
  /** @type {number[]} */ const uv = [];
  /** @type {number[]} */ const fin = [];
  /** @type {number[]} */ const piv = [];
  /** @type {number[]} */ const detail = [];
  /** @type {number[]} */ const idx = [];
  const mapR = new Map();
  const ySpan = Math.max(yTop - yBot, 1e-5);
  const rootOff = len * 0.014, tipOff = len * 0.052;

  for(const vi of barbTris){
    if(!mapR.has(vi)){
      mapR.set(vi, pos.length / 3);
      const t = clamp((yTop - bPos[vi * 3 + 1]) / ySpan, 0, 1);
      const zOff = -(rootOff + tipOff * Math.pow(t, 1.25));
      pos.push(bPos[vi * 3], bPos[vi * 3 + 1], bPos[vi * 3 + 2] + zOff);
      norm.push(bNorm[vi * 3], bNorm[vi * 3 + 1], -0.45);
      uv.push(bUv[vi * 2], Math.max(bUv[vi * 2 + 1], 0.7515));
      fin.push(bFin[vi * 3], bFin[vi * 3 + 1], bFin[vi * 3 + 2]);
      piv.push(bPiv[vi * 3], bPiv[vi * 3 + 1], bPiv[vi * 3 + 2]);
      detail.push(0, 0, 0, 0);
    }
    idx.push(mapR.get(vi));
  }
  for(let i = 0; i < n; i++){
    if(!isBarb[i]) continue;
    const t = clamp((yTop - bPos[i * 3 + 1]) / ySpan, 0, 1);
    bPos[i * 3 + 2] += rootOff + tipOff * Math.pow(t, 1.25);
    bNorm[i * 3 + 2] = 0.45;
  }
  return { pos, norm, uv, fin, piv, detail, idx };
}

/** 增强照片皮鱼几何体：计算鳃盖/鳃裂/鳞片顶点遮罩 _partDetail，并按需附加 3D 凸起眼球
 * @param {{ geometry:THREE.BufferGeometry, swim:{ snout:number, length:number } }} src
 * @param {string} [speciesId]
 * @returns {{ geometry:THREE.BufferGeometry, spec:FishPartSpec, hasSyntheticEye:boolean, splitV:number }} */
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

  // 拷贝可变几何属性，以便执行：1) 侧鳍自动贴合（修复部分淡水鱼胸/腹鳍悬空离体）；2) 正视中线法线平滑
  const baseCount = posAttr.count;
  const baseDetail = new Float32Array(baseCount * 4);
  const snout = src.swim.snout;
  const len = Math.max(src.swim.length, 1e-5);
  const bPos = new Float32Array(baseCount * 3);
  const bNorm = new Float32Array(baseCount * 3);
  const bUv = new Float32Array(baseCount * 2);
  const bFin = new Float32Array(baseCount * 3);
  const bPiv = new Float32Array(baseCount * 3);

  for(let i = 0; i < baseCount; i++){
    const i3 = i * 3, i2 = i * 2;
    bPos[i3] = posAttr.getX(i);   bPos[i3 + 1] = posAttr.getY(i);   bPos[i3 + 2] = posAttr.getZ(i);
    bNorm[i3] = normAttr.getX(i); bNorm[i3 + 1] = normAttr.getY(i); bNorm[i3 + 2] = normAttr.getZ(i);
    bUv[i2] = uvAttr.getX(i);     bUv[i2 + 1] = uvAttr.getY(i);
    bFin[i3] = finAttr.getX(i);   bFin[i3 + 1] = finAttr.getY(i);   bFin[i3 + 2] = finAttr.getZ(i);
    bPiv[i3] = pivAttr.getX(i);   bPiv[i3 + 1] = pivAttr.getY(i);   bPiv[i3 + 2] = pivAttr.getZ(i);
  }

  // A0. 熊猫鼠（cory）正面解剖轮廓精修：圆拱背/宽颊/平腹 + 微凸眼球 + 八字触须
  let extra = null;
  if(speciesId === 'cory'){
    extra = sculptCoryProfile(bPos, bNorm, bUv, bFin, bPiv, srcGeo.index ?? null, snout, len, yMid, yHalf);
  }

  // A. 正视中线（z=0）法线跨缝平滑 + 收集躯干顶点位置
  /** @type {number[]} */ const bodyIdx = [];
  for(let i = 0; i < baseCount; i++){
    const part = Math.round(bFin[i * 3]);
    if(part !== 0) continue;
    bodyIdx.push(i);
    const zAbs = Math.abs(bPos[i * 3 + 2]);
    if(zAbs < 1e-4){
      const nx = bNorm[i * 3], ny = bNorm[i * 3 + 1];
      const nl = Math.hypot(nx, ny);
      if(nl > 1e-5){ bNorm[i * 3] = nx / nl; bNorm[i * 3 + 1] = ny / nl; bNorm[i * 3 + 2] = 0; }
      continue;
    }

    const x = bPos[i * 3], y = bPos[i * 3 + 1];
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

  // B. 侧鳍（part 4 胸鳍 / part 5 腹鳍）自动贴合体表：按 (part, side) 消除悬空离体
  if(bodyIdx.length > 0){
    for(const targetPart of [4, 5]){
      for(const side of [1, -1]){
        /** @type {number[]} */ const group = [];
        let minAbsZ = Infinity;
        for(let i = 0; i < baseCount; i++){
          if(Math.round(bFin[i * 3]) !== targetPart) continue;
          const z = bPos[i * 3 + 2];
          if((side > 0 && z <= 0) || (side < 0 && z >= 0)) continue;
          group.push(i);
          const az = Math.abs(z);
          if(az < minAbsZ) minAbsZ = az;
        }
        if(group.length === 0) continue;

        // 统计鳍根顶点平均 (rx, ry)
        let rx = 0, ry = 0, rc = 0;
        const rootTol = len * 0.015;
        for(const i of group){
          if(Math.abs(bPos[i * 3 + 2]) <= minAbsZ + rootTol){
            rx += bPos[i * 3]; ry += bPos[i * 3 + 1]; rc++;
          }
        }
        rx /= Math.max(rc, 1); ry /= Math.max(rc, 1);

        // 查找躯干上距离 (rx, ry) 最近邻域的体表半宽（若恰好落在极薄腹缘，则混合该 x 处最大半宽的 80%）
        let nearZ = 0, bestD = Infinity, colMaxZ = 0;
        const xTol = len * 0.08;
        for(const bi of bodyIdx){
          const bx = bPos[bi * 3], by = bPos[bi * 3 + 1], baz = Math.abs(bPos[bi * 3 + 2]);
          if(Math.abs(bx - rx) < xTol && baz > colMaxZ) colMaxZ = baz;
          const d = (bx - rx) ** 2 + (by - ry) ** 2;
          if(d < bestD){ bestD = d; nearZ = baz; }
        }
        const bodyZ = Math.max(nearZ, colMaxZ * 0.72);
        if(bodyZ > 1e-6 && minAbsZ > bodyZ * 0.90){
          const shift = minAbsZ - bodyZ * 0.80;
          for(const i of group){
            bPos[i * 3 + 2] -= side * shift;
            // 同步调整 _piv（Blender Z-up: shader piv.z = -_piv.y），保证内收后 sign(piv.z) === side
            const px = bPiv[i * 3], py = bPiv[i * 3 + 1], pz = bPiv[i * 3 + 2];
            if(px * px + py * py + pz * pz > 1e-10){
              const nextPivZ = (-py) - side * shift;
              const clampedZ = side * Math.max(Math.abs(nextPivZ), bodyZ * 0.35, 1e-4);
              bPiv[i * 3 + 1] = -clampedZ;
            }
          }
        }
      }
    }
  }

  // B2. 通用 UV 边界隔离：自动识别上下分区图集（如 v=0.75 或 v=0.625 分界：躯干 maxV 与鳍 minV 紧邻接壤），
  //     将鳍片 UV.y 下限钳制到 splitV + 0.0015（2048 贴图下离开躯干约 2~3px），阻断双线性渗边并供 PhotoFish 物理拆分为双 Mipmap 贴图
  let bodyMaxV = -Infinity, finMinV = Infinity;
  for(let i = 0; i < baseCount; i++){
    const p = Math.round(bFin[i * 3]), v = bUv[i * 2 + 1];
    if(p === 0 && v > bodyMaxV) bodyMaxV = v;
    if(p >= 1 && p <= 5 && v < finMinV) finMinV = v;
  }
  const isSplitAtlas = bodyMaxV > 0.1 && bodyMaxV < 0.95 && finMinV >= bodyMaxV - 0.002 && finMinV <= bodyMaxV + 0.002;
  const splitV = isSplitAtlas ? bodyMaxV : 0;
  if(isSplitAtlas){
    const safeMinV = splitV + 0.0015;
    for(let i = 0; i < baseCount; i++){
      const p = Math.round(bFin[i * 3]);
      if(p >= 1 && p <= 5 && bUv[i * 2 + 1] < safeMinV) bUv[i * 2 + 1] = safeMinV;
    }
  }

  // 若未自带眼球且有眼眶标定，则合成左右 3D 眼球并与原几何合并
  let hasSyntheticEye = false;
  if(!hasEye && spec.eye){
    const anchor = locateEyeAnchor(posAttr, uvAttr, finAttr, spec.eye.u, spec.eye.v);
    if(anchor.ez > 1e-6 && Math.abs(anchor.dxdu) > 1e-5){
      extra = buildEyePair(anchor.ex, anchor.ey, anchor.ez, anchor.dxdu, anchor.dydv, spec.eye);
      hasSyntheticEye = true;
    }
  }

  const geo = new THREE.BufferGeometry();
  if(!extra){
    geo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(bNorm, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(bUv, 2));
    geo.setAttribute('_fin', new THREE.BufferAttribute(bFin, 3));
    geo.setAttribute('_piv', new THREE.BufferAttribute(bPiv, 3));
    if(srcGeo.index) geo.setIndex(srcGeo.index);
    geo.setAttribute('_partDetail', new THREE.BufferAttribute(baseDetail, 4));
    return { geometry: geo, spec, hasSyntheticEye: false, splitV };
  }

  const addCount = extra.pos.length / 3;
  const totalCount = baseCount + addCount;
  const mPos = new Float32Array(totalCount * 3);
  const mNorm = new Float32Array(totalCount * 3);
  const mUv = new Float32Array(totalCount * 2);
  const mFin = new Float32Array(totalCount * 3);
  const mPiv = new Float32Array(totalCount * 3);
  const mDet = new Float32Array(totalCount * 4);

  mPos.set(bPos, 0);
  mNorm.set(bNorm, 0);
  mUv.set(bUv, 0);
  mFin.set(bFin, 0);
  mPiv.set(bPiv, 0);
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
  return { geometry: geo, spec, hasSyntheticEye, splitV };
}
