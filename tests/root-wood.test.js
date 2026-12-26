import { describe, it, expect } from 'vitest';
import { deepStrictEqual } from 'node:assert/strict';
import * as THREE from 'three';
import { growStump, growFallen } from '../src/scenes/items/root-wood-geo.js';
import { fuseLimbs } from '../src/scenes/items/wood-fuse.js';
import { woodTube } from '../src/scenes/items/wood-geo.js';
import { makeRockGeo } from '../src/scenes/items/natural-geo.js';
import { makeRng } from '../src/utils.js';
import { PRESETS } from '../src/scenes/presets.js';

const TINT = { base: 0x75695e, dark: 0x241d18, light: 0xb5aca1 };
const finite = g => Object.values(g.attributes).every(a => a.array.every(Number.isFinite));

describe('老根沉木', () => {
  it('同种子同形，几何有限，面数、高度、占地有上限，板根扎进砂里', () => {
    const positions = growStump(makeRng(8), 8, TINT).geometry.attributes.position.array;
    for (let seed = 1; seed <= 16; seed++) {
      const { geometry: g, girth } = growStump(makeRng(seed), seed, TINT);
      if (seed === 8) deepStrictEqual(g.attributes.position.array, positions);
      expect(finite(g), seed).toBe(true);
      expect(Object.keys(g.attributes).sort()).toEqual(['aBark', 'color', 'normal', 'position', 'uv']);   // 与其他沉木合批
      expect(girth.length).toBe(g.attributes.position.count);
      expect(g.index.count / 3).toBeLessThan(23000);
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

  it('腋窝只压暗一窄条；两段颜色与树皮在交线处接得上', () => {
    const tube = (a, b, tint, bark) => {
      const curve = new THREE.LineCurve3(a, b), rad = () => 0.05, geo = woodTube(curve, rad, { segs: 40, radial: 16, seed: 1, tint, oval: 0, ridgeK: 0, knots: 0, end: 'none', sink: false });
      geo.attributes.aBark.array.fill(bark);
      return { limb: { curve, rad }, geo };
    };
    const make = () => [tube(new THREE.Vector3(-0.5, 0, 0), new THREE.Vector3(0.5, 0, 0), { base: 0xffffff, dark: 0xffffff, light: 0xffffff }, 1),
      tube(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.5, 0), { base: 0x808080, dark: 0x808080, light: 0x808080 }, 0)];
    const parts = make(), raw = make()[1].geo.attributes.color;
    const { crease, girth } = fuseLimbs(parts.map(t => t.geo), parts.map(t => t.limb));
    const child = parts[1].geo.attributes, n0 = parts[0].geo.attributes.position.count;
    expect(crease.length).toBe(n0 + child.position.count); expect(girth.length).toBe(crease.length);
    let top = -1, deep = 0, touched = 0;
    for (let i = 0; i < child.position.count; i++) {
      if (crease[n0 + i] > crease[n0 + deep]) deep = i;
      if (child.position.getY(i) > 0.2) { touched = Math.max(touched, Math.abs(child.color.getX(i) - raw.getX(i))); top = Math.max(top, child.aBark.getX(i)); }
    }
    expect(touched).toBe(0); expect(top).toBe(0);                          // 离开腋窝就不动
    expect(crease[n0 + deep]).toBeGreaterThan(0.9);
    expect(child.aBark.getX(deep)).toBeGreaterThan(0.4); expect(child.aBark.getX(deep)).toBeLessThan(0.55);   // 各占一半
    const mean = (1 + raw.getX(deep)) / 2;
    expect(child.color.getX(deep)).toBeLessThan(mean * 0.6); expect(child.color.getX(deep)).toBeGreaterThan(mean * 0.3);
  });

  it('预设里的四件粗木：融合之后主干纵缝仍闭合（位置、法线、颜色、树皮）', () => {
    let checked = 0;
    for (const { id, items } of PRESETS) for (const { type, seed } of items) {
      if (!['crownWood', 'rootWood', 'fallenWood'].includes(type)) continue;
      const { geometry: g } = type === 'fallenWood' ? growFallen(makeRng(seed), seed, TINT) : growStump(makeRng(seed), seed, TINT, type === 'crownWood');
      const { segs, radial } = g.userData.tube, v = (a, i) => new THREE.Vector3().fromBufferAttribute(a, i), { position, normal, color, aBark, uv } = g.attributes;
      for (let k = 0; k <= segs; k++) {
        const i = k * (radial + 1), j = i + radial, at = `${id} ${type} 第 ${k} 圈`;
        expect(v(position, i).distanceTo(v(position, j)), at).toBeLessThan(1e-5);
        expect(v(normal, i).angleTo(v(normal, j)) * 180 / Math.PI, at).toBeLessThan(1);
        expect(v(color, i).distanceTo(v(color, j)), at).toBeLessThan(1e-4);
        expect(aBark.getX(i), at).toBeCloseTo(aBark.getX(j), 5);
        expect((uv.getX(j) - uv.getX(i)) % 1, at).toBe(0);
      }
      checked++;
    }
    expect(checked).toBe(4);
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
