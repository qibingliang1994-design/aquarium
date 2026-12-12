import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { FISH_IDS, FISH_MAX, MODEL_FILES, DEFER_MODELS, modelLoadPlan, fishOptions, catalogGaps, speciesModelPath } from '../src/entities/fish/catalog.js';
import { SPECIES } from '../src/entities/fish/species.js';
import * as sceneDoc from '../src/scenes/scene-doc.js';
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
  it('19 种鱼 ID 与顺序不变，且与 SPECIES 一致', () => {
    expect([...FISH_IDS]).toEqual(FROZEN_IDS);
    expect(SPECIES.map(s => s.id)).toEqual(FROZEN_IDS);
  });

  it('上限 / 模型 / 展示资料 / 生态 每张表都与 ID 一一对应', () => {
    expect(catalogGaps()).toEqual([]);
  });

  it('scene-doc 的旧导出就是目录本身（不再有第二份表）', () => {
    expect(sceneDoc.FISH_IDS).toBe(FISH_IDS);
    expect(sceneDoc.FISH_MAX).toBe(FISH_MAX);
    expect(Object.values(FISH_MAX).every(n => Number.isInteger(n) && n > 0)).toBe(true);
  });

  it('编辑选项按目录顺序给出名称、栖层与上限', () => {
    const opts = fishOptions();
    expect(opts.map(o => o.id)).toEqual(FROZEN_IDS);
    expect(opts.find(o => o.id === 'tetra')).toEqual({ id: 'tetra', name: '霓虹脂鲤', zone: '中层', max: 40 });
  });

  it('加载计划：在场且不延后的先等，其余后台；两组不重叠、合起来覆盖全部模型', () => {
    const { blocking, background } = modelLoadPlan({ tetra: 5, koi: 2, cory: 0, nope: 3 });
    expect(blocking).toEqual(['tetra']);
    expect(background).toContain('koi');
    expect(background).toContain('cory');
    expect(background).not.toContain('tetra');
    expect([...blocking, ...background].sort()).toEqual(Object.keys(MODEL_FILES).sort());
    expect(DEFER_MODELS).toEqual(['koi']);
    expect(speciesModelPath('nope')).toBeNull();
    expect(speciesModelPath('toString')).toBeNull();                 // 原型链上的键不算
  });
});

describe('模型资产核对（阶段 3）', () => {
  const files = readdirSync(DIR).filter(f => f.endsWith('.glb')).sort();
  const used = new Set(Object.values(MODEL_FILES).map(p => p.split('/').pop()));

  it('目录内 22 个 GLB：19 个在用 + 3 个已退役的 Quaternius 旧模型', () => {
    expect(files).toHaveLength(22);
    for (const f of used) expect(existsSync(new URL(f, DIR)), f).toBe(true);
    expect(files.filter(f => !used.has(f))).toEqual(['species-butterfly.glb', 'species-clown.glb', 'species-mandarin.glb']);
  });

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
    const j = glbJson('species-koi.glb');
    expect(j.skins).toHaveLength(1);
    expect(j.animations.map(a => a.name).sort()).toEqual(['Attack', 'Swimming_Fast', 'Swimming_Normal']);
  });
});

describe('后台模型迟到（阶段 3）', () => {
  /** 只模拟 runtime.useModel 的判断：物种在当前场景且仍是程序化身体才换 */
  function fakeRuntime(present) {
    const state = { present: new Map(present.map(id => [id, false])) };     // id → 是否已是模型模式
    return {
      state,
      switchTo: ids => { state.present = new Map(ids.map(id => [id, false])); },
      useModel: vi.fn(id => {
        if (!state.present.has(id) || state.present.get(id)) return false;
        state.present.set(id, true);
        return true;
      }),
    };
  }

  it('补载期间切到 reef：迟到的非锦鲤模型作用于新场景里匹配的物种', () => {
    const glbMap = { tetra: { t: 1 } };
    const rt = fakeRuntime(['tetra']);
    rt.switchTo(['clown', 'angel', 'ytang']);                          // 模型还在路上时切景
    const up = adoptLateModels(glbMap, { clown: { c: 1 }, angel: { a: 1 }, koi: { k: 1 }, gold: { g: 1 } }, rt.useModel);
    expect(up).toEqual(['clown', 'angel']);
    expect(Object.keys(glbMap).sort()).toEqual(['angel', 'clown', 'gold', 'koi', 'tetra']);   // 不在场的也进模板表，以后建鱼群用
    expect(rt.state.present.get('ytang')).toBe(false);                 // 没到的模型不动
  });

  it('只作用于仍匹配的场景：切走后到达的模型不碰已离场的物种', () => {
    const rt = fakeRuntime(['koi']);
    rt.switchTo(['tetra']);
    const up = adoptLateModels({}, { koi: { k: 1 } }, rt.useModel);
    expect(up).toEqual([]);
  });

  it('加载失败（null）不覆盖已有模板、不触发升级——保持程序化回退', () => {
    const glbMap = { clown: { old: true } };
    const rt = fakeRuntime(['clown', 'gold']);
    const up = adoptLateModels(glbMap, { clown: null, gold: null }, rt.useModel);
    expect(up).toEqual([]);
    expect(glbMap).toEqual({ clown: { old: true } });
    expect(rt.useModel).not.toHaveBeenCalled();
  });

  it('已是模型模式的物种不重复换装', () => {
    const rt = fakeRuntime(['tetra']);
    rt.state.present.set('tetra', true);
    expect(adoptLateModels({}, { tetra: {} }, rt.useModel)).toEqual([]);
  });
});
