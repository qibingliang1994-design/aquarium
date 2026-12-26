import { describe, it, expect } from 'vitest';
import { weatherFrame, stepWet, sanitizeWeather, createWeather, WEATHER_IDS, CYCLE_SECS } from '../src/systems/weather.js';

const ID = { sunMul:1, hemiMul:1, fogMul:1, chop:1, grey:0, rain:0, snow:0, wind:0, wetTarget:0, fogAmt:0 };

describe('weatherFrame', () => {
  it('强度 0 的任何天气也是恒等', () => {
    for(const id of WEATHER_IDS){
      const f = weatherFrame(id, 0);
      for(const k of Object.keys(ID)) expect(f[k]).toBe(ID[k]);
    }
  });
});

describe('潮湿度与轮换', () => {
  it('雨中变湿、放晴后变干', () => {
    const wet = stepWet(0, weatherFrame('rain', 1), 2);
    expect(wet).toBeGreaterThan(0.8);
    const dry = stepWet(1, weatherFrame('sunny', 1), 30);
    expect(dry).toBeLessThan(0.2);
  });

  it('自动轮换到下一天气，关闭后保持当前天气', () => {
    const w = createWeather({ weatherMode:'sunny', weatherI:0.7, weatherAuto:true });
    const a = w.step(CYCLE_SECS-0.01, () => 0);
    expect(a.changed).toBe(false);
    expect(a.mode).toBe('sunny');
    const b = w.step(0.02, () => 0);          // rng 0 → 强度 0.55
    expect(b.changed).toBe(true);
    expect(b.mode).toBe('cloudy');
    expect(b.intensity).toBeCloseTo(0.55, 5);
    expect(w.snapshot().weatherAuto).toBe(true);
    w.setAuto(false);
    expect(w.step(CYCLE_SECS+1).changed).toBe(false);
    expect(w.mode).toBe(b.mode);
  });
});

describe('存档清洗 / 水色 / 粒子预算', () => {
  it('坏值回落到晴天 0.7', () => {
    expect(sanitizeWeather(null)).toEqual({ weatherMode:'sunny', weatherI:0.7, weatherAuto:false, weatherWet:0 });
    expect(sanitizeWeather({ weatherMode:'typhoon', weatherI:4, weatherAuto:1, weatherWet:-2 }).weatherMode).toBe('sunny');
    expect(sanitizeWeather({ weatherMode:'fog', weatherI:0.4, weatherAuto:true, weatherWet:0.2 })).toEqual({
      weatherMode:'fog', weatherI:0.4, weatherAuto:true, weatherWet:0.2,
    });
  });
});
