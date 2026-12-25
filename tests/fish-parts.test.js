import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import fs from 'fs';
vi.mock('../src/scene/caustics.js', () => ({
  causticsOn: () => {},
  CAUSTIC_FACING: {},
  CAU_U: '',
  CAUSTICS_GLSL: '',
  CAUSTIC_LIFT_GLSL: '',
}));
import { enhancePhotoGeometry, FISH_PART_SPECS, getPartSpec } from '../src/fish/fish-parts.js';
import { photoSource, PhotoFish } from '../src/fish/photo-fish.js';

function loadGlbPhoto(file) {
  const buf = fs.readFileSync('public/fish-models/species/' + file);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
  const bin = buf.slice(20 + jsonLen + 8);
  const readAcc = (accIdx) => {
    const acc = gltf.accessors[accIdx];
    const bv = gltf.bufferViews[acc.bufferView];
    const off = (bv.byteOffset || 0) + (acc.byteOffset || 0);
    const compCount = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[acc.type];
    if (acc.componentType === 5123) {
      const arr = new Uint16Array(acc.count * compCount);
      for (let i = 0; i < arr.length; i++) arr[i] = bin.readUInt16LE(off + i * 2);
      return arr;
    }
    if (acc.componentType === 5125) {
      const arr = new Uint32Array(acc.count * compCount);
      for (let i = 0; i < arr.length; i++) arr[i] = bin.readUInt32LE(off + i * 4);
      return arr;
    }
    const arr = new Float32Array(acc.count * compCount);
    for (let i = 0; i < arr.length; i++) arr[i] = bin.readFloatLE(off + i * 4);
    return arr;
  };
  const prim = gltf.meshes[0].primitives[0];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(readAcc(prim.attributes.POSITION), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(readAcc(prim.attributes.NORMAL), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(readAcc(prim.attributes.TEXCOORD_0), 2));
  geo.setAttribute('_fin', new THREE.BufferAttribute(readAcc(prim.attributes._FIN ?? prim.attributes._fin), 3));
  geo.setAttribute('_piv', new THREE.BufferAttribute(readAcc(prim.attributes._PIV ?? prim.attributes._piv), 3));
  if (prim.indices !== undefined) geo.setIndex(new THREE.BufferAttribute(readAcc(prim.indices), 1));
  const node = gltf.nodes.find((n) => n.extras?.swim);
  return { geometry: geo, swim: node.extras.swim };
}

describe('鱼类逼真部位几何增强 (fish-parts)', () => {
  it('图鉴、身体、鱼鳍只保留一份像素，两个纹理不跨区采样，重建不再读图', () => {
    const src = loadGlbPhoto('species-ryukin.glb');
    const image = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4).fill(255) };
    const getImageData = vi.fn(() => image);
    const ctx = { drawImage() {}, getImageData };
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
    try {
      src.map = new THREE.Texture({ width: 8, height: 8 });
      const make = () => new PhotoFish(src, { capacity: 2, speciesId: 'gold', castShadow: false });
      const fish = make(), body = fish.material.map.image, fin = fish.uniforms.uFinMap.value.image;
      expect(src.map.image).toBe(image);
      expect(body.data.buffer).toBe(image.data.buffer);
      expect(fin.data.buffer).toBe(image.data.buffer);
      expect(body.height).toBe(5);
      expect(fin.height).toBe(3);
      expect(body.data.byteLength).toBe(fin.data.byteOffset);
      expect(fish.material.defines.SPLIT_FIN_ATLAS).toBe(1);
      fish.dispose();
      const next = make();
      expect(next.material.map.image).toBe(body);
      expect(getImageData).toHaveBeenCalledOnce();
      next.dispose();
    } finally { vi.unstubAllGlobals(); }
  });

  it('6 种自建海鱼均有眼眶标定，且无 part 6 时合成左右对称 3D 眼球', () => {
    const marine = [
      ['clown', 'species-clown-photo.glb'],
      ['ytang', 'species-ytang-photo.glb'],
      ['btang', 'species-btang-photo.glb'],
      ['angel', 'species-butterfly-photo.glb'],
      ['idol', 'species-idol-photo.glb'],
      ['mandarin', 'species-mandarin-photo.glb'],
    ];
    for (const [id, file] of marine) {
      const src = loadGlbPhoto(file);
      const baseVerts = src.geometry.attributes.position.count;
      const res = enhancePhotoGeometry(src, id);
      expect(res.hasSyntheticEye, id).toBe(true);
      const pos = res.geometry.attributes.position;
      const norm = res.geometry.attributes.normal;
      const fin = res.geometry.attributes._fin;
      const piv = res.geometry.attributes._piv;
      const det = res.geometry.attributes._partDetail;
      const idx = res.geometry.index;
      expect(pos.count).toBeGreaterThan(baseVerts);
      expect(idx).toBeTruthy();

      let posZ = 0, negZ = 0, gillMax = 0, slitMax = 0, scaleMax = 0;
      for (let i = 0; i < pos.count; i++) {
        for (let k = 0; k < 3; k++) {
          if (!Number.isFinite(pos.array[i * 3 + k]) || !Number.isFinite(norm.array[i * 3 + k]) || !Number.isFinite(piv.array[i * 3 + k])) {
            throw new Error(`NaN at ${id} vertex ${i}`);
          }
        }
        if (!Number.isFinite(det.array[i * 4])) throw new Error(`NaN det at ${id} vertex ${i}`);
        if (i < baseVerts) {
          gillMax = Math.max(gillMax, det.getX(i));
          slitMax = Math.max(slitMax, det.getY(i));
          scaleMax = Math.max(scaleMax, det.getZ(i));
          if (det.getW(i) !== 0) throw new Error(`det.w !== 0 at ${id}`);
        } else {
          if (Math.round(fin.getX(i)) !== 6) throw new Error(`fin.x !== 6 at ${id}`);
          if (det.getW(i) !== 1) throw new Error(`det.w !== 1 at ${id}`);
          // shader 转换: pivShader.z = -_piv.y，必须与 pos.z 同号
          const pivZShader = -piv.getY(i);
          if (Math.sign(pivZShader) !== Math.sign(pos.getZ(i))) throw new Error(`piv sign mismatch at ${id}`);
          if (pos.getZ(i) > 0) posZ++; else negZ++;
        }
      }
      expect(posZ).toBe(negZ);
      expect(posZ).toBeGreaterThan(30);
      expect(gillMax).toBeGreaterThan(0.5);
      expect(slitMax).toBeGreaterThan(0.5);
      expect(scaleMax).toBeGreaterThan(0.8);
      for (let i = 0; i < idx.count; i++) {
        if (idx.getX(i) >= pos.count) throw new Error(`idx OOB at ${id}`);
      }
    }
  });

  it('已有 part 6 眼球的淡水鱼不重复生成眼球，但具备鳃盖/鳃裂/鳞片遮罩', () => {
    const src = loadGlbPhoto('species-neon.glb');
    const baseVerts = src.geometry.attributes.position.count;
    const res = enhancePhotoGeometry(src, 'tetra');
    expect(res.hasSyntheticEye).toBe(false);
    expect(res.geometry.attributes.position.count).toBe(baseVerts);
    const det = res.geometry.attributes._partDetail;
    let gillMax = 0, slitMax = 0, scaleMax = 0;
    for (let i = 0; i < baseVerts; i++) {
      gillMax = Math.max(gillMax, det.getX(i));
      slitMax = Math.max(slitMax, det.getY(i));
      scaleMax = Math.max(scaleMax, det.getZ(i));
      expect(det.getW(i)).toBe(0);
    }
    expect(gillMax).toBeGreaterThan(0.4);
    expect(slitMax).toBeGreaterThan(0.4);
    expect(scaleMax).toBeGreaterThan(0.8);
  });

  it('无鳞物种 (mandarin/cory/oto) 的 scaleF 为 0', () => {
    expect(getPartSpec('mandarin').scaleF).toBe(0);
    expect(getPartSpec('cory').scaleF).toBe(0);
    expect(getPartSpec('oto').scaleF).toBe(0);
    expect(Object.keys(FISH_PART_SPECS).length).toBeGreaterThanOrEqual(18);
  });

  it('侧鳍自动贴合：全部 5 种淡水侧鳍鱼胸/腹鳍紧贴躯干且中线法线平滑', () => {
    for (const [id, file] of [
      ['cory', 'species-panda.glb'],
      ['tetra', 'species-neon.glb'],
      ['rummy', 'species-rummy.glb'],
      ['ember', 'species-ember.glb'],
      ['harlequin', 'species-harlequin.glb'],
    ]) {
      const src = loadGlbPhoto(file);
      const res = enhancePhotoGeometry(src, id);
      const pos = res.geometry.attributes.position;
      const norm = res.geometry.attributes.normal;
      const fin = res.geometry.attributes._fin;
      const piv = res.geometry.attributes._piv;
      let bodyMaxZ = 0, p4MinZ = Infinity, p5MinZ = Infinity;
      for (let i = 0; i < pos.count; i++) {
        const p = Math.round(fin.getX(i)), z = pos.getZ(i), az = Math.abs(z);
        if (p === 0) {
          if (az > bodyMaxZ) bodyMaxZ = az;
          if (az < 1e-4) expect(Math.abs(norm.getZ(i)), `${id} midline nz`).toBeLessThan(1e-5);
        }
        if (p === 4) {
          if (az < p4MinZ) p4MinZ = az;
          const pivZShader = -piv.getY(i);
          expect(Math.sign(pivZShader), `${id} p4 piv sign`).toBe(Math.sign(z));
        }
        if (p === 5) {
          if (az < p5MinZ) p5MinZ = az;
          const pivZShader = -piv.getY(i);
          expect(Math.sign(pivZShader), `${id} p5 piv sign`).toBe(Math.sign(z));
        }
      }
      expect(p4MinZ, `${id} p4`).toBeLessThan(bodyMaxZ);
      if (p5MinZ < Infinity) expect(p5MinZ, `${id} p5`).toBeLessThan(bodyMaxZ);
      const uv = res.geometry.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const p = Math.round(fin.getX(i));
        if (p >= 1 && p <= 5) {
          if (uv.getY(i) < 0.7515 - 1e-6) throw new Error(`${id} fin uv.y too small: ${uv.getY(i)}`);
        }
      }
    }
  });

  it('cory 正面解剖轮廓精修：左右对称八字触须、平腹与有效索引', () => {
    const src = loadGlbPhoto('species-panda.glb');
    const baseCount = src.geometry.attributes.position.count;
    const res = enhancePhotoGeometry(src, 'cory');
    const pos = res.geometry.attributes.position;
    const fin = res.geometry.attributes._fin;
    const idx = res.geometry.index;
    expect(pos.count).toBeGreaterThan(baseCount); // 克隆了对称右须
    let leftBarb = 0, rightBarb = 0, barbTopY = -Infinity, headBotY = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const p = Math.round(fin.getX(i)), x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (p === 0 && x > src.swim.snout * 0.72) {
        if (y < headBotY) headBotY = y;
      }
      if (p === 1 && x > src.swim.snout * 0.72 && y < 0.001) {
        if (y > barbTopY) barbTopY = y;
        if (z > 0.0001) leftBarb++;
        else if (z < -0.0001) rightBarb++;
      }
    }
    expect(leftBarb).toBeGreaterThan(3);
    expect(rightBarb).toBe(leftBarb);
    // 触须根部必须紧贴/嵌入吻下腹底（不能往下脱离出缝隙）
    expect(barbTopY).toBeGreaterThanOrEqual(headBotY - 0.0002);
    for (let i = 0; i < idx.count; i++) expect(idx.getX(i)).toBeLessThan(pos.count);
  });

  it('通用 UV 分区隔离：0.75 与 0.625 图集均返回 splitV 并钳制鳍 UV 下限，海鱼返回 0', () => {
    for (const [id, file, expectedSplit] of [
      ['ember', 'species-ember.glb', 0.75],
      ['guppy', 'species-guppy.glb', 0.625],
      ['betta', 'species-betta.glb', 0.625],
      ['gold', 'species-ryukin.glb', 0.625],
      ['oto', 'species-oto.glb', 0.625],
      ['ram', 'species-ram.glb', 0.625],
      ['scalare', 'species-scalare.glb', 0.625],
      ['gourami', 'species-gourami.glb', 0.625],
      ['clown', 'species-clown-photo.glb', 0],
    ]) {
      const src = loadGlbPhoto(file);
      const res = enhancePhotoGeometry(src, id);
      if (expectedSplit === 0) {
        expect(res.splitV, id).toBe(0);
        continue;
      }
      expect(res.splitV, id).toBeCloseTo(expectedSplit, 3);
      const uv = res.geometry.attributes.uv;
      const fin = res.geometry.attributes._fin;
      for (let i = 0; i < uv.count; i++) {
        const p = Math.round(fin.getX(i));
        if (p >= 1 && p <= 5) {
          expect(uv.getY(i), `${id} fin uv.y`).toBeGreaterThanOrEqual(res.splitV + 0.0015 - 1e-6);
        }
      }
    }
  });

  it('photoSource 强制照片贴图采用 ClampToEdgeWrapping，杜绝底/顶边环绕采样出横线', () => {
    const tex = new THREE.Texture();
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('_fin', new THREE.BufferAttribute(new Float32Array([0, 0, 0]), 3));
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex }));
    mesh.userData.swim = { snout: 0.02, length: 0.04, lambda: 0.9, freq: 6, amp: 0.1 };
    const src = photoSource(mesh);
    expect(src).not.toBeNull();
    expect(src?.map.wrapS).toBe(THREE.ClampToEdgeWrapping);
    expect(src?.map.wrapT).toBe(THREE.ClampToEdgeWrapping);
  });
});
