import { describe, it, expect } from 'vitest';
import { schoolNames } from '../src/entities/fish/identity.js';

describe('fishName / schoolNames', () => {
  it('一群鱼内不重名（最大容量 40 条），且都是两字中文名', () => {
    for(const [species, n] of [['tetra', 40], ['gold', 10], ['koi', 6], ['mandarin', 6]]){
      const names=schoolNames('sc-x', species, n);
      expect(new Set(names).size).toBe(n);
      for(const name of names) expect(name).toMatch(/^[\u4e00-\u9fff]{2}$/);
    }
  });
});
