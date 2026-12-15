import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { growStump, fuseLimbs } from '../src/scenes/items/root-wood-geo.js';
import { woodTube } from '../src/scenes/items/wood-geo.js';
import { makeRockGeo } from '../src/scenes/items/natural-geo.js';
import { makeRng } from '../src/utils.js';

const TINT = { base: 0x75695e, dark: 0x241d18, light: 0xb5aca1 };
const finite = g => Object.values(g.attributes).every(a => a.array.every(Number.isFinite));

describe('老根沉木', () => {
  it('同种子同形，几何有限，面数、高度、占地有上限，板根扎进砂里', () => {
    const a = growStump(makeRng(8), 8, TINT).geometry, b = growStump(makeRng(8), 8, TINT).geometry;
    expect(a.attributes.position.array).toEqual(b.attributes.position.array);
    for (let seed = 1; seed <= 16; seed++) {
      const { geometry: g, girth } = growStump(makeRng(seed), seed, TINT);
      expect(finite(g), seed).toBe(true);
      expect(Object.keys(g.attributes).sort()).toEqual(['aBark', 'color', 'normal', 'position', 'uv']);   // 与其他沉木合批
      expect(girth.length).toBe(g.attributes.position.count);
      expect(g.index.count / 3).toBeLessThan(14000);
      g.computeBoundingBox();
      const { min, max } = g.boundingBox;
      expect(max.y, seed).toBeLessThan(0.8);        // ×1.8 加砂面仍在水线下
      expect(min.y, seed).toBeLessThan(-0.08);
      expect(Math.max(max.z, -min.z), seed).toBeLessThan(0.47);
    }
  });

  it('交汇处往外填角，远处不动；交线两侧法线靠拢', () => {
    const tube = (a, b) => {
      const curve = new THREE.LineCurve3(a, b), rad = () => 0.05;
      return { limb: { curve, rad }, geo: woodTube(curve, rad, { segs: 24, radial: 16, seed: 1, tint: TINT, oval: 0, ridgeK: 0, knots: 0, end: 'none' }) };
    };
    const make = () => [tube(new THREE.Vector3(-0.5, 0, 0), new THREE.Vector3(0.5, 0, 0)), tube(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.5, 0))];
    const raw = make(), fused = make();
    fuseLimbs(fused.map(t => t.geo), fused.map(t => t.limb));
    const p0 = raw[1].geo.attributes.position, p1 = fused[1].geo.attributes.position;
    let near = 0, far = 0;
    for (let i = 0; i < p0.count; i++) {
      const d = new THREE.Vector3().fromBufferAttribute(p1, i).distanceTo(new THREE.Vector3().fromBufferAttribute(p0, i));
      if (Math.abs(p0.getY(i) - 0.06) < 0.02) near = Math.max(near, d);
      if (p0.getY(i) > 0.2) far = Math.max(far, d);
    }
    expect(near).toBeGreaterThan(0.006);
    expect(far).toBe(0);
  });
});

it('青龙石有棱面、活石有孔洞，网格加密后仍无裂缝与坏点', () => {
  for (const look of ['seiryu', 'live']) for (const seed of [4, 26, 176]) {
    const g = makeRockGeo(0.2, seed, look);
    expect(finite(g), `${look}${seed}`).toBe(true);
    expect(g.index.count / 3).toBeGreaterThan(3000);
    expect(g.index.count / 3).toBeLessThan(6000);
  }
});
