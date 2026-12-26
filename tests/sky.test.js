import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { createSky } from '../src/scene/sky-dome.js';
import { discDirs, skySignature } from '../src/systems/sky.js';
import { weatherFrame } from '../src/systems/weather.js';

describe('skyKeys', () => {
  it('相同的量化键不换签名，跨过 0.05 才换', () => {
    const a = skySignature(0.41, weatherFrame('sunny', 1));
    const b = skySignature(0.414, weatherFrame('sunny', 1));
    const c = skySignature(0.46, weatherFrame('sunny', 1));
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe('discDirs', () => {
  it('太阳方向保持方位，月亮在对面并且夜里抬高', () => {
    const sun = [-18, 26, -14];
    const day = discDirs(0, sun);
    const night = discDirs(1, sun);
    expect(day.sun[0]).toBeLessThan(0);
    expect(day.sun[1]).toBeGreaterThan(0);
    expect(day.moon[0]).toBeGreaterThan(0);
    expect(night.moon[1]).toBeGreaterThan(day.moon[1]);
    expect(Math.hypot(...day.sun)).toBeCloseTo(1, 5);
    expect(Math.hypot(...night.moon)).toBeCloseTo(1, 5);
  });
});

describe('createSky 环境光切换', () => {
  it('自然水域 → 玻璃缸 → 自然水域：天色没变也要换回天空环境', () => {
    const skyTex = new THREE.Texture(), room = new THREE.Texture();
    vi.spyOn(THREE.PMREMGenerator.prototype, 'fromScene').mockReturnValue(/** @type {any} */ ({ texture: skyTex }));
    const scene = new THREE.Scene();
    scene.environment = room;
    const sky = createSky(/** @type {any} */ ({ renderer: { shadowMap: {}, compile() {} }, scene, hemi: new THREE.HemisphereLight() }));
    const step = natural => sky.update(0.05, 0, weatherFrame('sunny', 0.7), new THREE.Vector3(0, 5, 0), natural);
    step(true);
    expect(scene.environment).toBe(skyTex);
    step(false);
    expect(scene.environment).toBe(room);
    step(true);
    expect(scene.environment).toBe(skyTex);
    vi.restoreAllMocks();
  });
  it('上下文恢复时重烘当前天空，已切回室内时丢弃旧天光', () => {
    const scene = new THREE.Scene(), renderer = { shadowMap: { needsUpdate:true } };
    scene.environment = new THREE.Texture();
    const bake = vi.spyOn(THREE.PMREMGenerator.prototype, 'fromScene').mockImplementation(
      () => /** @type {any} */ ({ texture:new THREE.Texture(), dispose:vi.fn() }));
    const sky = createSky(/** @type {any} */ ({ renderer, scene, hemi:new THREE.HemisphereLight() }));
    const step = natural => sky.update(0.05, 0, weatherFrame('sunny', 0.7), new THREE.Vector3(0, 5, 0), natural);
    try{
      step(true);
      const first = scene.environment;
      sky.releaseEnvironment();
      expect(bake.mock.results[0].value.dispose).toHaveBeenCalledTimes(1);
      const room = new THREE.Texture();
      sky.restoreEnvironment(room);
      expect(scene.environment).not.toBe(first);
      expect(scene.environment).not.toBe(room);
      step(false);
      expect(scene.environment).toBe(room);
      sky.releaseEnvironment();
      const next = new THREE.Texture();
      sky.restoreEnvironment(next);
      expect(scene.environment).toBe(next);
      expect(bake).toHaveBeenCalledTimes(2);
      step(true);
      expect(bake).toHaveBeenCalledTimes(3);
      expect(renderer.shadowMap.needsUpdate).toBe(true);
    }finally{ vi.restoreAllMocks(); }
  });
});
