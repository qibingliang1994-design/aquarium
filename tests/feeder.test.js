import { describe, it, expect, vi, afterEach } from 'vitest';
import * as THREE from 'three';
import { Feeder } from '../src/systems/feeder.js';

const WATER_Y = 1.84;
const makeFeeder = () => {
  vi.useFakeTimers();                             // spawn 内有 setTimeout 第二圈涟漪
  return new Feeder({ tankGroup: new THREE.Group(), sandHeight: () => 0.2, waterY: WATER_Y, ripples: { spawn() {} } });
};

describe('Feeder', () => {
  afterEach(() => vi.useRealTimers());

  it('同一颗饲料只消耗一次，3 粒碎屑随后回收', () => {
    const feeder = makeFeeder();
    feeder.spawn(new THREE.Vector3(0, WATER_Y, 0));
    const pellet = feeder.pellets[0];
    expect(feeder.consume(pellet)).toBe(true);
    expect(feeder.consume(pellet)).toBe(false);
    expect(feeder.pellets).toHaveLength(9);
    expect(feeder.crumbs.filter(Boolean)).toHaveLength(3);
    for (let k = 0; k < 120; k++) feeder.update(1 / 60, k / 60);   // 2 秒
    expect(feeder.items.filter(Boolean)).toHaveLength(9);
    expect(feeder.crumbs.filter(Boolean)).toHaveLength(0);
  });

  it('饲料下沉后停在沙面上', () => {
    const feeder = makeFeeder();
    feeder.spawn(new THREE.Vector3(0, WATER_Y, 0));
    for (let k = 0; k < 60 * 25; k++) feeder.update(1 / 60, k / 60);  // 25 秒（28 秒后才会消失）
    for (const p of feeder.pellets) expect(p.p.y).toBeCloseTo(0.2 + 0.018, 5);
  });

  it('强水流下饲料贴玻璃停住，不会漂出缸外', () => {
    const feeder = makeFeeder();
    feeder.flow = 0.5;
    feeder.spawn(new THREE.Vector3(2.0, WATER_Y, 0));   // 贴近右玻璃投放
    for (let i = 0; i < 60 * 10; i++) feeder.update(1 / 60, i / 60);
    for (const p of feeder.pellets) {
      expect(Math.abs(p.p.x)).toBeLessThanOrEqual(2.2 + 1e-6);
      expect(Math.abs(p.p.z)).toBeLessThanOrEqual(0.8 + 1e-6);
    }
  });
});
