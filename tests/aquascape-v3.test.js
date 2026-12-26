import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as THREE from 'three';
import { firstSolidHit } from '../src/scenes/perch-ray.js';
import { findPreset } from '../src/scenes/presets.js';
import { waterlineOf, mergeRocks, setRockRipples, RIPPLE_MAX } from '../src/scene/rock-ripples.js';
import { growStump } from '../src/scenes/items/root-wood-geo.js';
import { makeRng } from '../src/utils.js';
import { stubCanvasDocument } from './fixtures/shader-env.js';

/* 造景第二轮（docs/aquascape-review-v3）：露石绕流、伸枝主木、太湖石洞眼 */

const uniforms = () => ({ uRipN: { value: 0 }, uRip: { value: Array.from({ length: RIPPLE_MAX }, () => new THREE.Vector4()) } });

describe('露石绕流', () => {
  const ball = (x, y, z, r, sx = 1) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 32)); m.position.set(x, y, z); m.scale.x = sx; m.updateMatrixWorld(true); return m; };
  it('位置与大小来自真实交线；全没入或全露出的石头不产生水纹', () => {
    const w = waterlineOf(ball(1, 1.84, -0.5, 0.3, 1.5), 1.84);
    expect(w.x).toBeCloseTo(1, 2); expect(w.z).toBeCloseTo(-0.5, 2);
    expect(w.rx).toBeCloseTo(0.45, 1); expect(w.rz).toBeCloseTo(0.3, 1);
    expect(waterlineOf(ball(0, 1.84 - 0.18, 0, 0.3), 1.84).rx).toBeCloseTo(0.24, 1);      // 只露个头：水线处比石身小
    expect(waterlineOf(ball(0, 1, 0, 0.3), 1.84)).toBeNull();
    expect(waterlineOf(ball(0, 3, 0, 0.3), 1.84)).toBeNull();
  });
  it('挤在一起的石头并成一堆，分开的不并；超出上限丢弃，空列表关掉', () => {
    const a = { x: 0, z: 0, rx: 0.4, rz: 0.4 }, b = { x: 0.4, z: 0.1, rx: 0.3, rz: 0.3 }, c = { x: 3, z: 0, rx: 0.3, rz: 0.3 };
    const m = mergeRocks([a, b, c]);
    expect(m).toHaveLength(2);
    expect(m[0].x - m[0].rx).toBeCloseTo(-0.4); expect(m[0].x + m[0].rx).toBeCloseTo(0.7);
    expect(a.rx).toBe(0.4);                                  // 不改调用方的数据
    const u = uniforms();
    setRockRipples(u, Array.from({ length: 30 }, (_, i) => ({ x: i * 5, z: 0, rx: 0.3, rz: 0.3 })));
    expect(u.uRipN.value).toBe(RIPPLE_MAX);
    setRockRipples(u, []);
    expect(u.uRipN.value).toBe(0);
  });
});

describe('伸枝主木', () => {
  const item = findPreset('classic').items.find(i => i.type === 'crownWood');
  it('右侧大枝伸得远，枝梢留在水线下，占地不穿玻璃', () => {
    const { geometry: g, obstacles } = growStump(makeRng(item.seed), item.seed, { base: 0x7d543d, dark: 0x2a1810, light: 0xb08c70 }, true);
    g.computeBoundingBox();
    const { min, max } = g.boundingBox;
    expect(item.x + max.x * item.s).toBeGreaterThan(0.6);     // 上一版约到 0.45
    expect(max.y * item.s + 0.36).toBeLessThan(1.80);         // 左岸砂面最高约 0.36
    expect(item.x + min.x * item.s).toBeGreaterThan(-2.265);
    expect(Math.max(max.z, -min.z) * item.s + Math.abs(item.z)).toBeLessThan(0.865 + 0.12);   // 转角 0.06，运行时再按真实轮廓钳
    expect(obstacles.length).toBeGreaterThan(8);
  });
  it('只用在经典混养；默认款同种子外形不变', () => {
    const t = { base: 0x75695e, dark: 0x241d18, light: 0xb5aca1 };
    expect(growStump(makeRng(8), 8, t).geometry.attributes.position.array).toEqual(growStump(makeRng(8), 8, t, false).geometry.attributes.position.array);
    expect(findPreset('ashy').items.some(i => i.type === 'rootWood')).toBe(true);
    expect(findPreset('ashy').items.some(i => i.type === 'crownWood')).toBe(false);
  });
});

describe('江南园林太湖石', () => {
  beforeEach(() => stubCanvasDocument(vi));
  it('三块都有正面看得透的洞：沿视线打光线，被石头围住的通透处够大', async () => {
    const { buildItem } = await import('../src/scenes/catalog.js');
    const stones = findPreset('garden').items.filter(i => i.type === 'taihu');
    expect(stones).toHaveLength(3);
    for (const it of stones) {
      const o = buildItem('taihu', it.seed).object, root = new THREE.Group(); root.add(o); root.rotation.y = it.rot; root.updateMatrixWorld(true);
      o.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
      // 洞眼只看有没有命中。沿用逐三角形对照过的网格索引，不收集背后每个交点。
      const ray = new THREE.Raycaster(), roots = [root], N = 44, solid = [];
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        ray.set(new THREE.Vector3(-0.5 + i / (N - 1), 0.03 + j / (N - 1) * 0.8, 2), new THREE.Vector3(0, 0, -1));
        solid.push(firstSolidHit(ray, roots) !== null);
      }
      const seen = new Set(), stack = [];                       // 从画幅边缘漫水；漫不到的空格 = 洞
      for (let k = 0; k < N; k++) for (const q of [k, (N - 1) * N + k, k * N, k * N + N - 1]) if (q >= N && !solid[q]) stack.push(q);
      while (stack.length) { const q = stack.pop(); if (seen.has(q) || solid[q]) continue; seen.add(q); const x = q % N, y = (q - x) / N; if (x) stack.push(q - 1); if (x < N - 1) stack.push(q + 1); if (y) stack.push(q - N); if (y < N - 1) stack.push(q + N); }
      const open = solid.filter((s, q) => !s && !seen.has(q)).length, area = open * (1 / (N - 1)) * (0.8 / (N - 1));
      expect(area, `种子 ${it.seed}`).toBeGreaterThan(0.01);
    }
  });
});
