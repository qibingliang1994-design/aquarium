import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { cragGeo, slateGeo } from '../src/scenes/items/stone-geo.js';

const TINT = { base: 0x9f9585, dark: 0x2c2620, light: 0xc4bcae };
const finite = g => Object.values(g.attributes).every(a => a.array.every(Number.isFinite));
const box = g => { g.computeBoundingBox(); return g.boundingBox; };
/** 朝外的三角形占比（以水平中心为参照，只数竖向为主的面） */
const outward = g => {
  const p = g.attributes.position, idx = g.index.array, [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let ok = 0, n = 0;
  for (let i = 0; i < idx.length; i += 3) {
    a.fromBufferAttribute(p, idx[i]); b.fromBufferAttribute(p, idx[i + 1]); c.fromBufferAttribute(p, idx[i + 2]);
    const f = b.clone().sub(a).cross(c.clone().sub(a));
    if (f.lengthSq() < 1e-16 || Math.abs(f.y) > 0.5 * f.length()) continue;
    n++; if (f.x * a.x + f.z * a.z > 0) ok++;
  }
  return ok / n;
};

describe('棱角石材', () => {
  it('岩峰：同种子同形、尺寸受控、面朝外、法线为单位长', () => {
    expect(cragGeo(7, { w: 0.2, h: 0.6, tint: TINT }).attributes.position.array).toEqual(cragGeo(7, { w: 0.2, h: 0.6, tint: TINT }).attributes.position.array);
    for (let seed = 1; seed <= 24; seed++) {
      const g = cragGeo(seed, { w: 0.2, h: 0.6, tint: TINT }), b = box(g);
      expect(finite(g), seed).toBe(true);
      expect(b.max.y, seed).toBeCloseTo(0.6, 3);
      expect(b.min.y, seed).toBeLessThan(0.01);            // 底埋进砂里
      expect(b.min.y, seed).toBeGreaterThan(-0.12);
      expect(Math.max(b.max.x, -b.min.x, b.max.z, -b.min.z), seed).toBeLessThan(0.28);
      expect(outward(g), seed).toBeGreaterThan(0.9);
      const n = g.attributes.normal;
      for (let i = 0; i < n.count; i += 97) expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 3);
    }
  });

  it('岩峰有大片真平面：多数顶点的法线与邻面一致，不是磨圆的球', () => {
    const g = cragGeo(16, { w: 0.2, h: 0.6, tint: TINT }), n = g.attributes.normal, keys = new Map();
    for (let i = 0; i < n.count; i++) {
      const k = [n.getX(i), n.getY(i), n.getZ(i)].map(v => Math.round(v * 5)).join();
      keys.set(k, (keys.get(k) ?? 0) + 1);
    }
    const top = [...keys.values()].sort((a, b) => b - a).slice(0, 16).reduce((a, b) => a + b, 0);
    expect(top / n.count).toBeGreaterThan(0.45);
  });

  it('板岩：扁、有分层台阶、面朝外', () => {
    for (let seed = 1; seed <= 16; seed++) {
      const g = slateGeo(seed, { r: 0.22, h: 0.06, tint: TINT }), b = box(g);
      expect(finite(g), seed).toBe(true);
      expect(b.max.y - b.min.y, seed).toBeLessThan(0.08);
      expect(Math.max(b.max.x, -b.min.x), seed).toBeLessThan(0.42);
      expect(outward(g), seed).toBeGreaterThan(0.8);
    }
  });
});
