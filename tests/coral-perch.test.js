import { describe, it, expect, vi, beforeEach } from 'vitest';
import { sanitizeItem, sanitizeDoc } from '../src/scenes/scene-doc.js';
import { PRESETS } from '../src/scenes/presets.js';
import { ITEM_META } from '../src/scenes/item-meta.js';
import { stubCanvasDocument } from './fixtures/shader-env.js';

describe('附着字段 perch', () => {
  const coral = { id: 'a', type: 'coralDome', x: 0, z: 0, rot: 0, s: 1, seed: 3 };
  it('只对可附着的类型保留，缺省时不写字段（旧布局指纹不变）', () => {
    expect(sanitizeItem({ ...coral, perch: true }).perch).toBe(true);
    expect('perch' in sanitizeItem(coral)).toBe(false);
    expect('perch' in sanitizeItem({ ...coral, perch: 'yes' })).toBe(false);
    expect('perch' in sanitizeItem({ ...coral, type: 'rock', perch: true })).toBe(false);
  });
  it('预设清洗两遍结果一致，附着的物件类型都标了 perch', () => {
    const reef = PRESETS.find(p => p.id === 'reef'), once = sanitizeDoc(reef);
    expect(sanitizeDoc(once).items).toEqual(once.items);
    expect(once.items.filter(i => i.perch).length).toBeGreaterThan(15);
    for (const p of PRESETS) for (const i of p.items) if (i.perch) expect(ITEM_META[i.type].perch, i.type).toBe(true);
  });
});

describe('新珊瑚几何', () => {
  beforeEach(() => stubCanvasDocument(vi));
  it('同种子同形、坐标有限、占地不超过登记半径', async () => {
    const { buildItem } = await import('../src/scenes/catalog.js');
    const THREE = await import('three');
    for (const type of ['coralDome', 'coralPlate', 'coralLeather', 'coralBranch']) for (const seed of [1, 7, 12]) {
      const a = buildItem(type, seed).object, b = buildItem(type, seed).object;
      const mesh = o => { let m; o.traverse(x => { if (!m && x.isMesh && !x.isInstancedMesh) m = x; }); return m.geometry; };
      expect(mesh(a).attributes.position.array, type).toEqual(mesh(b).attributes.position.array);
      expect(mesh(a).attributes.position.array.every(Number.isFinite), type).toBe(true);
      const box = new THREE.Box3().setFromObject(a), r = ITEM_META[type].radius * 1.35;
      expect(Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z), `${type}${seed}`).toBeLessThan(r);
    }
  });
});
