import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { FISH_IDS, FISH_MAX, MODEL_FILES, catalogGaps } from '../src/entities/fish/catalog.js';
import { SPECIES } from '../src/entities/fish/species.js';
import { adoptLateModels } from '../src/entities/fish/late-models.js';

// 阶段 3：物种目录是 ID / 顺序 / 上限 / 模型清单 / 编辑选项的唯一出处

// 存档、学校索引、调试接口都依赖这个顺序：任何改动都必须是有意的（改这里 = 迁移存档）
const FROZEN_IDS = ['tetra', 'gold', 'angel', 'cory', 'koi', 'clown', 'mandarin', 'ytang', 'btang', 'idol', 'guppy', 'betta',
  'harlequin', 'rummy', 'ember', 'oto', 'ram', 'scalare', 'gourami'];
const DIR = new URL('../public/fish-models/species/', import.meta.url);
const README = readFileSync(new URL('README.md', DIR), 'utf8');

/** 读 GLB 的 JSON 块（12 字节头 + 8 字节块头） */
function glbJson(file) {
  const b = readFileSync(new URL(file, DIR));
  expect(b.readUInt32LE(0)).toBe(0x46546c67);                       // 'glTF'
  const len = b.readUInt32LE(12);
  return JSON.parse(b.subarray(20, 20 + len).toString('utf8'));
}

describe('物种目录（阶段 3）', () => {

  it('物种顺序兼容存档，各表与 ID 对应且上限为正整数', () => {
    expect([...FISH_IDS]).toEqual(FROZEN_IDS);
    expect(SPECIES.map(s => s.id)).toEqual(FROZEN_IDS);
    expect(catalogGaps()).toEqual([]);
    expect(Object.values(FISH_MAX).every(n => Number.isInteger(n) && n > 0)).toBe(true);
  });
});

describe('模型资产核对（阶段 3）', () => {
  const files = readdirSync(DIR).filter(f => f.endsWith('.glb')).sort();
  const used = new Set(Object.values(MODEL_FILES).map(p => p.split('/').pop()));

  it('每个 GLB 都在 README 里登记来源；未引用的标明未引用', () => {
    for (const f of files) {
      const row = README.split('\n').find(l => l.includes(f));
      expect(row, `README 缺 ${f}`).toBeTruthy();
      if (!used.has(f)) expect(row).toMatch(/未引用/);
    }
  });

  it('照片皮模型：单网格、一张贴图、_FIN/_PIV 顶点属性、节点 extras.swim', () => {
    for (const [id, path] of Object.entries(MODEL_FILES)) {
      if (id === 'koi') continue;
      const j = glbJson(path.split('/').pop());
      const attrs = j.meshes.flatMap(m => m.primitives.flatMap(p => Object.keys(p.attributes)));
      expect(j.meshes, id).toHaveLength(1);
      expect(j.images ?? [], id).toHaveLength(1);
      expect(attrs, id).toEqual(expect.arrayContaining(['_FIN', '_PIV']));
      expect(j.nodes.some(n => n.extras?.swim), id).toBe(true);
    }
  });

  it('锦鲤骨骼模型：一套蒙皮 + 巡游/冲刺/咬食三段动画', () => {
    const j = glbJson(MODEL_FILES.koi.split('/').pop());
    expect(j.skins).toHaveLength(1);
    expect(j.animations.map(a => a.name).sort()).toEqual(['Attack', 'Swimming_Fast', 'Swimming_Normal']);
  });
});

describe('后台模型迟到（阶段 3）', () => {
  it('迟到的模型只升级当前物种，加载失败保留旧模板', () => {
    const glbMap = { tetra: { t: 1 } };
    const arrived = { clown: { c: 1 }, angel: { a: 1 }, koi: { k: 1 }, gold: { g: 1 } };
    const useModel = vi.fn(id => id === 'clown' || id === 'angel');
    const up = adoptLateModels(glbMap, { ...arrived, tetra: null }, useModel);
    expect(useModel).not.toHaveBeenCalledWith('tetra');
    expect(up).toEqual(['clown', 'angel']);
    expect(glbMap).toEqual({ tetra: { t: 1 }, ...arrived });
  });
});
