// 首访小样：与原件对得上、首页预取名单对得上默认水景
import { it, expect, describe, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { MODEL_FILES, speciesSamplePath, modelLoadPlan } from '../src/entities/fish/catalog.js';
import { decodeFishSample, readSampleHead, sampleToGlb } from '../src/fish/fish-sample.js';
import { unpackTexSample } from '../src/scenes/items/tex-sample.js';
import { enhancePhotoGeometry } from '../src/fish/fish-parts.js';
import { createSceneStore } from '../src/scenes/scene-store.js';
import * as THREE from 'three';

const sha = f => createHash('sha256').update(readFileSync(f)).digest('hex');
const REBUILD = '原件变了，小样没跟上：重跑 node scripts/samples/build.mjs';
const IDS = Object.keys(MODEL_FILES).filter(speciesSamplePath);
const sampleOf = id => new Uint8Array(gunzipSync(readFileSync('public/' + speciesSamplePath(id))));

/** 原件网格 */
function original(id) {
  const b = readFileSync('public/' + MODEL_FILES[id]), n = b.readUInt32LE(12), g = JSON.parse(b.subarray(20, 20 + n));
  const p = g.meshes[0].primitives[0], acc = i => {
    const a = g.accessors[i], v = g.bufferViews[a.bufferView], at = b.byteOffset + 28 + n + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return new Float32Array(b.buffer.slice(at, at + a.count * 4 * { VEC2: 2, VEC3: 3 }[a.type]));
  };
  return { pos: acc(p.attributes.POSITION), fin: acc(p.attributes._FIN), uv: acc(p.attributes.TEXCOORD_0), piv: acc(p.attributes._PIV), nor: acc(p.attributes.NORMAL),
    swim: g.nodes.find(x => x.extras?.swim).extras.swim };
}
const box = a => { const lo = [9, 9, 9], hi = [-9, -9, -9]; a.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); }); return [...lo, ...hi]; };

describe('首访小样', () => {
  it('每个照片皮鱼模都有小样，且由现在的原件生成；没有多余文件', () => {
    expect(readdirSync('public/samples/fish').sort()).toEqual(IDS.map(id => id + '.bin').sort());
    for (const id of IDS) expect(readSampleHead(sampleOf(id)).head.src, `${id}：${REBUILD}`).toBe(sha('public/' + MODEL_FILES[id]));
  });

  it('每对贴图都有小样，且由现在的原图生成；没有多余文件', () => {
    const names = readdirSync('public/tex').filter(f => f.endsWith('_n.webp')).map(f => f.slice(0, -7));
    expect(readdirSync('public/samples/tex').sort()).toEqual(names.map(n => n + '.bin').sort());
    for (const n of names) {
      const { head, images } = unpackTexSample(new Uint8Array(readFileSync(`public/samples/tex/${n}.bin`)));
      expect(head.src, `${n}：${REBUILD}`).toEqual([`${n}.webp`, `${n}_n.webp`].map(f => sha('public/tex/' + f)));
      for (const i of images) expect(new TextDecoder().decode(i.subarray(8, 12))).toBe('WEBP');
    }
  });

  // 分别覆盖 0.75 分图集、无分界（补眼）和 0.625 分图集。
  it.each(['tetra', 'clown', 'scalare'])('%s 的小样与原件同一条鱼：外形、部位、游动参数、图集分界', id => {
    const { mesh, head } = decodeFishSample(sampleOf(id)), o = original(id);
    expect(head.swim).toEqual(o.swim);
    const L = o.swim.length, a = box(mesh.pos), b = box(o.pos);
    a.forEach((v, i) => expect(Math.abs(v - b[i])).toBeLessThan(L * 0.02));
    const parts = f => [...new Set([...f].filter((_, i) => i % 3 === 0).map(Math.round))].sort();
    expect(parts(mesh.fin)).toEqual(parts(o.fin));
    expect(Math.max(...mesh.idx)).toBe(mesh.pos.length / 3 - 1);
    const splitV = m => {
      const geometry = new THREE.BufferGeometry();
      for (const [k, n, w] of [['position', 'pos', 3], ['normal', 'nor', 3], ['uv', 'uv', 2], ['_fin', 'fin', 3], ['_piv', 'piv', 3]]) geometry.setAttribute(k, new THREE.BufferAttribute(m[n], w));
      return enhancePhotoGeometry({ geometry, swim: o.swim }, id).splitV;
    };
    expect(splitV(mesh)).toBeCloseTo(splitV(o), 2);   // 决定着色器走不走分图集，两边不同就要重编译
  });

  it('解出的 GLB 头与长度合法；格式不符时抛错，由加载方改等原件', () => {
    const raw = sampleOf('tetra'), glb = new DataView(sampleToGlb(raw));
    expect(glb.getUint32(0, true)).toBe(0x46546c67);
    expect(glb.getUint32(8, true)).toBe(glb.byteLength);
    const bad = new Uint8Array(raw); bad.set(new TextEncoder().encode('{"format":0'), 4);
    expect(() => sampleToGlb(bad)).toThrow();
  });

  it('首页预取的名单就是默认水景要等的鱼，文件都在，首帧要等的不超过 150 KB', () => {
    const list = [...readFileSync('index.html', 'utf8').matchAll(/(?:fish|tex)\/\w+(?=[ '])/g)].map(m => m[0]);
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
    const { blocking } = modelLoadPlan(createSceneStore().active().fish);
    expect(list.filter(f => f.startsWith('fish/')).sort()).toEqual(blocking.map(id => 'fish/' + id).sort());
    for (const f of list) expect(existsSync(`public/samples/${f}.bin`), f).toBe(true);
    expect(blocking.reduce((n, id) => n + statSync('public/' + speciesSamplePath(id)).size, 0)).toBeLessThan(150 * 1024);
  });
});
