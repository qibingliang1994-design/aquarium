import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { woodTube, growDriftwood } from '../src/scenes/items/wood-geo.js';
import { makeRng } from '../src/utils.js';

const TINT = { base: 0x7c3f26, dark: 0x2a120a, light: 0xa66c4c };
const ATTRS = ['aBark', 'color', 'normal', 'position', 'uv'];
const straight = () => new THREE.LineCurve3(new THREE.Vector3(0, 0.2, 0), new THREE.Vector3(1, 0.2, 0));
/** 红沉木枝的参数（与 hardscape.js 一致） */
const BRANCH = { tint: TINT, r0: 0.042, len: [0.85, 1.05], elev: [0.3, 0.55], depth: 2, spread: [0.45, 0.62], kids: [0, 3, 4],
  curl: 0.24, tipK: 0.1, brk: 0.18, stub: [0.22, 0.42], twigs: 0.55, zMax: 0.34, mainEnd: 'tip', mainStart: 'break', rootFlare: 0.45,
  density: 2.6, oval: 0.2, ridgeK: 0.09, cracks: 0, knots: 1, bark: 0, top: 0.72 };

const finite = (g) => ATTRS.every(k => g.attributes[k].array.every(Number.isFinite));

describe('沉木枝段', () => {

  it('UV：v 沿弧长递增，u 绕一周是整数圈（贴图无接缝）', () => {
    const g = woodTube(straight(), () => 0.05, { segs: 8, radial: 10, seed: 1, tint: TINT, end: 'none', density: 3 });
    const uv = g.attributes.uv, W = 11;
    expect(uv.getY(8 * W)).toBeCloseTo(3, 5);
    expect(uv.getY(0)).toBeCloseTo(0, 5);
    const u1 = uv.getX(10);
    expect(u1).toBeGreaterThanOrEqual(1);
    expect(u1 % 1).toBe(0);
  });
});

describe('沉木生长', () => {

  it('分叉沉木枝面数和高度有上限', () => {
    for (const seed of [1, 5]) {
      const g = growDriftwood(makeRng(seed), seed, BRANCH).geometry;
      expect(g.index.count / 3).toBeLessThan(9000);
      expect(finite(g)).toBe(true);
      g.computeBoundingBox();
      expect(g.boundingBox.max.y).toBeLessThan(0.72 + 0.08);
    }
  });
});
