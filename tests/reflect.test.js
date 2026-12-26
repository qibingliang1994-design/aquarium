import { describe, it, expect } from 'vitest';
import { reflectDim } from '../src/systems/reflect.js';
import { weatherFrame } from '../src/systems/weather.js';

describe('reflectDim', () => {
  it('晴天正午最亮，夜、雨、雾依次压暗', () => {
    const sun = reflectDim(0, weatherFrame('sunny', 1));
    const night = reflectDim(1, weatherFrame('sunny', 1));
    const rain = reflectDim(0, weatherFrame('rain', 1));
    const fog = reflectDim(0, weatherFrame('fog', 1));
    expect(sun).toBeCloseTo(1, 5);
    expect(night).toBeLessThan(0.45);
    expect(rain).toBeLessThan(sun);
    expect(fog).toBeLessThan(sun);
    expect(rain).toBeGreaterThan(0.05);
    expect(reflectDim(1, weatherFrame('rain', 1))).toBeLessThan(rain);
  });
});
