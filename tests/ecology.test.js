import { describe, it, expect } from 'vitest';
import { mixNote } from '../src/entities/fish/ecology.js';
import { PRESETS } from '../src/scenes/presets.js';
import { SPECIES } from '../src/entities/fish/species.js';

const lengths = Object.fromEntries(SPECIES.map(s => [s.id, s.L]));
const names = { gourami: '丽丽', scalare: '神仙鱼' };
const note = fish => mixNote(fish, { lengths, names });

describe('mixNote', () => {
  it('预设 classic', () => {
    expect(note(PRESETS.find(p => p.id === 'classic').fish)).toContain('26 °C');
  });
  it('淡海水优先于冷热水与肉食', () => {
    expect(note({ gold: 1, scalare: 1, mandarin: 1 })).toContain('淡水鱼和海水鱼');
  });
  it('点心线是肉食鱼体长的 0.7 倍：丽丽 0.22 < 0.266 算点心，长到 0.3 就不算', () => {
    expect(note({ scalare: 1, gourami: 2 })).toContain('神仙鱼会把丽丽当点心');
    expect(mixNote({ scalare: 1, gourami: 2 }, { lengths: { ...lengths, gourami: 0.3 }, names })).toBeNull();
  });
});
