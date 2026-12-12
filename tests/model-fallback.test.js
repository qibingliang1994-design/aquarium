import { describe, it, expect, vi } from 'vitest';

// 阶段 3：模型文件缺失或加载失败时 loadSpeciesModels 以 null 收尾（School 回退程序化鱼），不让启动挂掉
// 皮肤 / 照片鱼模块在加载时要 canvas（焦散噪声贴图），这里替身掉——只测加载器的失败分支

vi.mock('../src/fish/glb-style.js', () => ({ prepareFishModel: r => r }));
vi.mock('../src/fish/photo-fish.js', () => ({ photoSource: () => null }));

describe('模型缺失回退（阶段 3）', () => {
  it('加载失败的物种得到 null；目录里没有模型的物种不出现在结果里', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { loadSpeciesModels } = await import('../src/entities/fish/species-models.js');
    const map = await loadSpeciesModels([{ id: 'tetra', L: 0.04 }, { id: 'nope', L: 0.1 }]);
    expect(map).toEqual({ tetra: null });
    expect(warn).toHaveBeenCalled();
    vi.unstubAllGlobals();
    warn.mockRestore();
  });
});
