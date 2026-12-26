import { describe, it, expect } from 'vitest';
import { sanitizeItem } from '../src/scenes/scene-doc.js';

describe('附着字段 perch', () => {
  const coral = { id: 'a', type: 'coralDome', x: 0, z: 0, rot: 0, s: 1, seed: 3 };
  it('只对可附着的类型保留，缺省时不写字段（旧布局指纹不变）', () => {
    expect(sanitizeItem({ ...coral, perch: true }).perch).toBe(true);
    expect('perch' in sanitizeItem(coral)).toBe(false);
    expect('perch' in sanitizeItem({ ...coral, perch: 'yes' })).toBe(false);
    expect('perch' in sanitizeItem({ ...coral, type: 'rock', perch: true })).toBe(false);
  });
});
