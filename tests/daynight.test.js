import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createDayNight } from '../src/scene/daynight.js';

/** 最小可运行的昼夜系统：真实 three 灯光对象，Node 下可直接构造 */
const makeDayNight = () => {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  scene.fog = new THREE.FogExp2(0x000000, 0.05);
  const lights = {
    hoodSpot: new THREE.SpotLight(0xffffff, 16),
    hemi: new THREE.HemisphereLight(0xffffff, 0x222222, 0.35),
    fillLight: new THREE.DirectionalLight(0xffffff, 0.5),
    waterGlow: new THREE.PointLight(0x2e8fb0, 0.9),
    rim: new THREE.DirectionalLight(0xffffff, 0.35),
  };
  const waterUniforms = { uSky: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() }, uLampK: { value: 1 } };
  const lightMat = { emissiveIntensity: 2.8 };
  const floorGlowMat = { opacity: 1 };
  const dn = createDayNight({ scene, lights, waterUniforms, sandMat: { userData: {} }, shell: { lightMat },
    floorGlowMat, schools: [], fishRim: { k: { value: 0.42 } } });
  return { dn, ...lights, waterUniforms, lightMat, floorGlowMat };
};

it('背光屏跟着昼夜走：切换、缓动都把当前 k 传出去', () => {
  const seen = [], scene = new THREE.Scene();
  scene.background = new THREE.Color(0); scene.fog = new THREE.FogExp2(0, 0.05);
  const L = () => new THREE.PointLight();
  const dn = createDayNight({ scene, lights: { hoodSpot: new THREE.SpotLight(), hemi: new THREE.HemisphereLight(), fillLight: L(), waterGlow: L(), rim: L() },
    waterUniforms: { uSky: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() }, uLampK: { value: 1 } }, sandMat: { userData: {} },
    shell: {}, floorGlowMat: {}, schools: [], fishRim: { k: { value: 0 } }, dimBackdrop: k => seen.push(k) });
  dn.jump(1); expect(seen.at(-1)).toBe(1);
  dn.jump(0); expect(seen.at(-1)).toBe(0);
});

describe('dayNight 灯光亮度', () => {
  it('默认 lamp=1：亮度就是昼夜表原值', () => {
    const { dn, hoodSpot, waterUniforms, lightMat } = makeDayNight();
    dn.jump(0);
    expect(dn.lamp).toBe(1);
    expect(hoodSpot.intensity).toBeCloseTo(16, 5);            // DAY.spot 默认基值
    expect(waterUniforms.uLampK.value).toBeCloseTo(1, 5);
    expect(lightMat.emissiveIntensity).toBeCloseTo(2.8, 5);
  });

  it('setLamp 只缩放缸灯本体，昼夜状态之上再乘', () => {
    const { dn, hoodSpot, waterUniforms, lightMat, floorGlowMat } = makeDayNight();
    dn.setLamp(0.5);
    dn.jump(0);
    expect(hoodSpot.intensity).toBeCloseTo(8, 5);             // 16 × 0.5
    expect(lightMat.emissiveIntensity).toBeCloseTo(1.4, 5);
    expect(waterUniforms.uLampK.value).toBeCloseTo(0.5, 5);
    expect(floorGlowMat.opacity).toBeCloseTo(0.5, 5);
    // 夜间同样按倍率缩放（月光表 × 倍率）
    dn.jump(1);
    expect(hoodSpot.intensity).toBeCloseTo(1.5, 5);           // 3 × 0.5
    expect(waterUniforms.uLampK.value).toBeCloseTo(0.11, 5);  // 0.22 × 0.5
  });

  it('倍率夹在 0 ~ 1.5，坏值回落 1', () => {
    const { dn, hoodSpot } = makeDayNight();
    dn.setLamp(99);
    expect(dn.lamp).toBe(1.5);
    dn.jump(0);
    expect(hoodSpot.intensity).toBeCloseTo(24, 5);
    dn.setLamp(-3);
    expect(dn.lamp).toBe(0);
    dn.setLamp(Number.NaN);
    expect(dn.lamp).toBe(1);
  });

  it('晴天天气是恒等；中雨压暗太阳，回到晴天就还原', () => {
    const { dn, hoodSpot, hemi } = makeDayNight();
    dn.jump(0);
    dn.setWeather({ sunMul:1, hemiMul:1, fogMul:1, chop:1, grey:0, rain:0, fogAmt:0 });
    expect(hoodSpot.intensity).toBeCloseTo(16, 5);
    const hemi0 = hemi.intensity;
    dn.setWeather({ sunMul:0.22, hemiMul:0.65, fogMul:1.8, chop:2, grey:0.65, rain:1, fogAmt:0.35 });
    expect(hoodSpot.intensity).toBeCloseTo(16*0.22, 5);
    expect(hemi.intensity).toBeCloseTo(hemi0*0.65, 5);
    dn.setWeather({ sunMul:1, hemiMul:1, fogMul:1, chop:1, grey:0, rain:0, fogAmt:0 });
    expect(hoodSpot.intensity).toBeCloseTo(16, 5);
    expect(hemi.intensity).toBeCloseTo(hemi0, 5);
  });

  it('大场景太阳不按灯高做平方衰减', () => {
    const { dn, hoodSpot } = makeDayNight();
    dn.setTank({ kind:'natural', light:{ spotCol:0xfff0d4, spotK:0.32, spotY:18, strip:0,
      sun:{ pos:[-18,26,-14], angle:0.72, penumbra:0.75, decay:0, distance:0, near:8, far:90 } } });
    dn.jump(0);
    expect(hoodSpot.intensity).toBeCloseTo(16*0.32, 5);
    expect(hoodSpot.position.y).toBeCloseTo(26, 5);
    expect(hoodSpot.shadow.focus).toBe(1);                 // 没给 fit 时不收阴影锥
  });

  it('带 fit 的太阳只收紧阴影相机，照射张角不动', () => {
    const { dn, hoodSpot } = makeDayNight();
    dn.setTank({ kind:'natural', light:{ spotCol:0xfff0d4, spotK:0.32, spotY:18, strip:0,
      sun:{ pos:[-18,26,-14], angle:0.72, penumbra:0.75, decay:0, distance:0, near:8, far:90, fit:12 } } });
    expect(hoodSpot.angle).toBeCloseTo(0.72, 5);
    expect(hoodSpot.shadow.focus).toBeGreaterThan(0.2);
    expect(hoodSpot.shadow.focus).toBeLessThan(0.85);
    expect(hoodSpot.shadow.camera.far).toBeGreaterThan(hoodSpot.shadow.camera.near);
  });

  it('环境光/补光/鱼体轮廓不受灯光倍率影响（那是昼夜与主题的领域）', () => {
    const { dn, hemi, fillLight, rim } = makeDayNight();
    dn.jump(0);
    const hemi0 = hemi.intensity, fill0 = fillLight.intensity, rim0 = rim.intensity;
    dn.setLamp(0.2);
    expect(hemi.intensity).toBeCloseTo(hemi0, 5);
    expect(fillLight.intensity).toBeCloseTo(fill0, 5);
    expect(rim.intensity).toBeCloseTo(rim0, 5);
  });
});
