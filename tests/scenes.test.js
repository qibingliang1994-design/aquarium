import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ITEM_META, ITEM_TYPES, PLACE_BOUNDS, MAX_ITEMS, placeLimits, GLASS_INNER } from '../src/scenes/item-meta.js';
import { THEMES } from '../src/scenes/themes.js';
import { sanitizeDoc, sanitizeItem, sanitizeFish, FISH_IDS, FISH_MAX, FISH_TOTAL_MAX, fishTotal, emptyDoc, newId } from '../src/scenes/scene-doc.js';
import { PRESETS } from '../src/scenes/presets.js';
import { presetCover } from '../src/ui/scene-placeholder.js';
import { createSceneStore, careKey, MAX_SCENES, VERSION, BACKUP_KEY } from '../src/scenes/scene-store.js';
import { createHistory } from '../src/editor/history.js';
import { TANK_STYLES, resolveTank, isNatural } from '../src/scenes/tank-styles.js';
import { SPECIES } from '../src/entities/fish/species.js';
import { boundsFor } from '../src/scenes/tank-bounds.js';
import { pondD } from '../src/scene/pond-shape.js';

function stubStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  vi.stubGlobal('localStorage', {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  });
  return store;
}

describe('场景文档校验', () => {
  it('原型链上的键名（constructor/__proto__/toString）当作未知类型丢弃，不会抛错', () => {
    for (const type of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(sanitizeItem({ id: 'a', type, x: 0, z: 0, rot: 0, s: 1, seed: 1 })).toBeNull();
    }
    const doc = sanitizeDoc({ id: 'x', name: 'x', theme: 'constructor', tank: '__proto__', presetId: 'toString', items: [{ type: 'constructor' }] });
    expect(doc?.theme).toBe('fresh');
    expect(TANK_STYLES[doc?.tank ?? '']).toBeTruthy();
    expect(Object.hasOwn(TANK_STYLES, doc?.tank ?? '')).toBe(true);
    expect(doc?.items).toEqual([]);
    expect(isNatural('constructor')).toBe(false);
  });

  it('非法物件被丢弃，越界坐标/缩放被夹紧', () => {
    expect(sanitizeItem({ type: 'ufo', x: 0, z: 0 })).toBeNull();
    const it = sanitizeItem({ type: 'rock', x: 99, z: -99, s: 50, rot: -1, seed: -3.7 });
    expect(it.s).toBe(ITEM_META.rock.scale[1]);
    // 大缩放的物件按占地半径收进玻璃内壁（比 PLACE_BOUNDS 更靠里）
    const lim = placeLimits('rock', ITEM_META.rock.scale[1]);
    expect(lim.x).toBeLessThan(PLACE_BOUNDS.x);
    expect(it.x).toBe(lim.x);
    expect(it.z).toBe(-lim.z);
    expect(it.rot).toBeGreaterThanOrEqual(0);
    expect(it.rot).toBeLessThan(Math.PI * 2);
    expect(Number.isInteger(it.seed) && it.seed >= 0).toBe(true);
    // 小物件（气石）不受影响，仍可用满 PLACE_BOUNDS
    const air = sanitizeItem({ type: 'airstone', x: 99, z: -99, s: 1, rot: 0, seed: 1 });
    expect(air.x).toBe(PLACE_BOUNDS.x);
    expect(air.z).toBe(-PLACE_BOUNDS.z);
  });

  it('placeLimits：占地半径×缩放 + 余量不出玻璃内壁，最小也有缸心可摆', () => {
    for (const type of ITEM_TYPES) {
      const meta = ITEM_META[type];
      for (const s of [meta.scale[0], 1, meta.scale[1]]) {
        const lim = placeLimits(type, s);
        expect(lim.x).toBeGreaterThanOrEqual(0.15);
        expect(lim.z).toBeGreaterThanOrEqual(0.15);
        // 转角 0：x 向占地 = radius，z 向 = depth（缺省同 radius，圆形占地）
        const r = meta.radius * s, d = (meta.depth ?? meta.radius) * s;
        expect(lim.x).toBeCloseTo(Math.max(0.15, Math.min(PLACE_BOUNDS.x, GLASS_INNER.x - 0.02 - r)), 9);
        expect(lim.z).toBeCloseTo(Math.max(0.15, Math.min(PLACE_BOUNDS.z, GLASS_INNER.z - 0.02 - d)), 9);
        // 未触底的轴：占地半径×缩放 + 余量在玻璃内壁之内（触底的超大物件由运行时按真实包络钳制兜底）
        if (lim.x > 0.15) expect(lim.x + r).toBeLessThanOrEqual(GLASS_INNER.x + 1e-9);
        if (lim.z > 0.15) expect(lim.z + d).toBeLessThanOrEqual(GLASS_INNER.z + 1e-9);
      }
    }
  });

  it('placeLimits：长条物件的椭圆占地随转角投到 x / z，圆形物件与转角无关', () => {
    const s = 1.5, m = ITEM_META.logWood;
    const a = placeLimits('logWood', s, undefined, 0), b = placeLimits('logWood', s, undefined, Math.PI / 2);
    expect(a.z).toBeGreaterThan(b.z);          // 横放（沿 x）时进深方向只让开半宽
    expect(b.x).toBeGreaterThan(a.x);
    expect(a.z).toBeCloseTo(Math.min(PLACE_BOUNDS.z, GLASS_INNER.z - 0.02 - m.depth * s), 9);
    const r0 = placeLimits('rock', 1.2, undefined, 0), r1 = placeLimits('rock', 1.2, undefined, 1.1);
    expect(r1.x).toBeCloseTo(r0.x, 9);
    expect(r1.z).toBeCloseTo(r0.z, 9);
  });

  it('鱼群：单种上限 + 总数上限 + 未知物种忽略', () => {
    const f = sanitizeFish({ tetra: 999, gold: -2, shark: 5, koi: 2.9 });
    expect(f.tetra).toBe(FISH_MAX.tetra);
    expect(f.gold).toBe(0);
    expect(f.koi).toBe(2);
    expect(f).not.toHaveProperty('shark');
    const all = sanitizeFish(Object.fromEntries(FISH_IDS.map(id => [id, 999])));
    expect(Object.values(all).reduce((a, n) => a + n, 0)).toBe(FISH_TOTAL_MAX);
  });

  it('鱼群：下架的狮子鱼 / 鹦鹉鱼在旧存档里换成镰鱼 / 蓝倒吊，接替者已有数量时不动', () => {
    const f = sanitizeFish({ clown: 4, lion: 2, parrot: 3 });
    expect(f).toEqual(expect.objectContaining({ clown: 4, idol: 2, btang: 3 }));
    expect(Object.values(f).reduce((sum, n) => sum + n, 0)).toBe(9); // 旧鱼只迁移一次
    expect(sanitizeFish({ lion: 2, idol: 1 }).idol).toBe(1);
  });

  it('文档：缺 id 拒绝；名称/主题兜底；物件数量封顶；重复 id 重新生成', () => {
    expect(sanitizeDoc({ name: 'x' })).toBeNull();
    // 同一毫秒的随机后缀可能碰撞，且后面还有物件用着这个 id。
    vi.spyOn(Date, 'now').mockReturnValue(1735000000000);
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const items = Array.from({ length: MAX_ITEMS + 5 }, () => ({ id: 'dup', type: 'rock', x: 0, z: 0 }));
    items[3].id = newId('it');
    items[4].id = `${items[3].id}-1`;
    const d = sanitizeDoc({ id: 'a', name: '   ', theme: 'lava', items });
    expect(d.name).toBe('未命名水景');
    expect(d.theme).toBe('fresh');
    expect(d.items).toHaveLength(MAX_ITEMS);
    for (const i of [0, 3, 4]) expect(d.items[i].id).toBe(items[i].id);
    expect(new Set(d.items.map(i => i.id)).size).toBe(MAX_ITEMS);
  });

  it('空缸模板只有一个气石', () => {
    const d = emptyDoc('新缸', 'reef');
    expect(d.items.map(i => i.type)).toEqual(['airstone']);
    expect(fishTotal(d)).toBe(0);
  });
});

describe('预设', () => {
  it.each(PRESETS.map(p => [p.id, p]))('%s 经清洗后不丢任何内容', (_, p) => {
    const d = sanitizeDoc(structuredClone(p));
    expect(d.items).toHaveLength(p.items.length);
    expect(THEMES[p.theme]).toBeTruthy();
    d.items.forEach((it, i) => {
      const raw = p.items[i], tag = `${raw.id} ${raw.type}`;
      expect(ITEM_TYPES).toContain(raw.type);
      expect(it.type, tag).toBe(raw.type);
      expect(it.s, tag).toBeCloseTo(raw.s, 6);
      expect(Math.hypot(it.x - raw.x, it.z - raw.z), tag).toBeLessThan(0.01);
    });
    expect(d.fish).toEqual(sanitizeFish(p.fish));
    expect(fishTotal(d)).toBe(Object.values(p.fish).reduce((a, n) => a + n, 0));   // 没被上限截断
  });

  it('大户外池塘的岸边景物停在水线外，玻璃缸里的松树收回缸内', () => {
    const outdoor = PRESETS.find(p => p.id === 'outdoor');
    const d = sanitizeDoc(outdoor);
    const shore = d.items.filter(it => ['pine', 'maple', 'bankGrass', 'lantern'].includes(it.type));
    expect(shore).toHaveLength(26);
    for (const it of shore) {
      const src = outdoor.items.find(o => o.id === it.id);
      expect(it.x).toBeCloseTo(src.x, 5);
      expect(it.z).toBeCloseTo(src.z, 5);
      expect(pondD(it.x, it.z)).toBeGreaterThan(1);
    }
    const grasses = shore.filter(it => it.type === 'bankGrass');
    expect(grasses.filter(it => it.seed % 3 === 0).length).toBeGreaterThan(3);
    expect(grasses.some(it => it.seed % 3 !== 0)).toBe(true);
    const far = placeLimits('pine', 1.25, boundsFor('outdoor'));
    expect(far.x).toBeGreaterThan(boundsFor('outdoor').place.x);
    const tank = sanitizeItem({ type: 'pine', x: 9, z: 0, s: 1, rot: 0, seed: 1 }, boundsFor('classic'));
    expect(Math.abs(tank.x)).toBeLessThan(PLACE_BOUNDS.x);
    expect(placeLimits('lily', 1, boundsFor('outdoor')).x).toBeLessThanOrEqual(boundsFor('outdoor').place.x);
  });

  it('经典混养只养淡水鱼：海水卡通鱼只留在珊瑚礁缸，两种画风不同缸', () => {
    const classic = PRESETS.find(p => p.id === 'classic');
    for (const id of ['angel','clown','mandarin','ytang','btang','idol']) expect(classic.fish[id] ?? 0).toBe(0);
    // 旧版的淡水老面孔还在，条数与物种表默认一致
    for (const id of ['tetra','gold','cory','koi']) expect(classic.fish[id]).toBe(SPECIES.find(s => s.id === id).count);
    expect(Object.values(classic.fish).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(FISH_TOTAL_MAX);
  });
});

describe('缸体款式', () => {
  it('旧存档缺 tank：预设按预设、其余按主题兜底；非法值同样兜底', () => {
    expect(sanitizeDoc({ id: 'classic', presetId: 'classic', theme: 'fresh' }).tank).toBe('classic');
    expect(sanitizeDoc({ id: 'x', theme: 'reef' }).tank).toBe('reef');
    expect(sanitizeDoc({ id: 'x', theme: 'pond', tank: 'glassbowl' }).tank).toBe('zen');
    expect(resolveTank('rimless', 'reef')).toBe('rimless');
  });

  it('每个原创预设各配一种不同的缸 / 水域，且都是已知款式；致敬 IAPLC 的预设一律用 ADA 缸', () => {
    const tanks = PRESETS.map(p => sanitizeDoc(p).tank);
    for (const t of tanks) expect(TANK_STYLES[t]).toBeTruthy();
    const own = tanks.filter((_, i) => !PRESETS[i].homage);
    expect(new Set(own).size).toBe(own.length);
    const homage = tanks.filter((_, i) => PRESETS[i].homage);
    expect(homage.length).toBeGreaterThan(0);
    for (const tank of homage) expect(tank).toBe('ada');
  });

  it('池塘 / 溪流 / 小河是自然水域，溪流有水流而池塘是静水', () => {
    expect(['pond', 'stream', 'river'].every(isNatural)).toBe(true);
    expect(['classic', 'rimless', 'reef', 'zen', 'nope'].some(isNatural)).toBe(false);
    expect(TANK_STYLES.stream.env.current).toBeGreaterThan(0);
    expect(TANK_STYLES.pond.env.current).toBe(0);
    const natural = PRESETS.filter(p => isNatural(p.tank)).map(p => p.id);
    expect(natural).toEqual(['lotus', 'stream', 'river', 'outdoor']);
  });
});

describe('createSceneStore', () => {
  let mem;
  beforeEach(() => { mem = stubStorage(); });

  it('原始水景有对应封面，编辑或复制后不借用预设图', () => {
    const store = createSceneStore();
    for(const doc of store.list()) expect(presetCover(doc)).toBe(`./scenes/${doc.id}.jpg`);
    const doc = store.active();
    expect(presetCover({ ...doc, name:'客厅' })).toBe('./scenes/classic.jpg');
    expect(presetCover({ ...doc, id:'copy' })).toBeNull();
    expect(presetCover({ ...doc, items:[] })).toBeNull();
    expect(presetCover({ ...doc, fish:{} })).toBeNull();
  });

  // 改版前的 river，保留原始种子以覆盖播种时的清洗。
  const river = PRESETS.find(p => p.id === 'river');
  const oldRiver = sanitizeDoc({ ...river, name: '我的河', theme: 'fresh', fish: { tetra: 3 }, milestones: 2, items: [
    ['wood', -0.55, -0.5, 1.2, 0.2, -1125],
    ['wood', 0.9, -0.6, 0.8, 2.9, 6670],
    ['kelp', -1.6, -0.62, 1, 0, -11102],
    ['kelp', 0.2, -0.68, 1.1, 0, 1622],
    ['kelp', 1.55, -0.6, 0.95, 0, 11970],
    ['crown', -1.15, -0.25, 1.1, 0, -2600],
    ['crown', 1.2, -0.2, 1, 0, 14840],
    ['bush', -1.85, 0.1, 1, 0, -3495],
    ['rock', -0.15, 0.2, 1.1, 1.3, 10595],
    ['rock', 0.55, 0.35, 0.7, 3, 16190],
    ['rock', 1.75, 0.15, 1.2, 4.8, 24180],
    ['pebbles', -0.8, 0.4, 1.4, 0, 9580],
    ['pebbles', 1.1, 0.45, 1.3, 2, 23735],
    ['reeds', -1.95, -0.7, 1.2, 0, -13965],
    ['reeds', -1.7, -0.5, 1, 2, -10260],
    ['lily', 1.7, -0.35, 1.1, 0.8, 16895],
    ['carpet', -1.35, 0.42, 1.1, 0, 4717],
    ['carpet', 0.25, 0, 1, 0, 10525],
  ].map(([type, x, z, s, rot, seed], i) => ({ id: `river-${i}`, type, x, z, s, rot, seed })) });

  function loadRiver(doc, version = VERSION) {
    mem.set('aquarium.scenes', JSON.stringify({ version, seeded: PRESETS.map(p => p.id), scenes: [doc] }));
    mem.set('aquarium.thumbs', JSON.stringify({ river: 'old', copy: 'keep' }));
    mem.set(careKey('river'), 'care');
    return createSceneStore();
  }

  it('仅替换旧版原装布局，保留玩家数据和其他缩略图，不补回已删除的景', () => {
    const store = loadRiver(oldRiver);
    expect(store.list()).toEqual([{ ...oldRiver, items: sanitizeDoc(river).items }]);
    expect(store.thumb('river')).toBeNull();
    expect(JSON.parse(mem.get('aquarium.thumbs'))).toEqual({ copy: 'keep' });
    expect(mem.get(careKey('river'))).toBe('care');
    expect(JSON.parse(mem.get('aquarium.scenes')).scenes).toEqual(store.list());
    store.setThumb('river', 'new');
    expect(createSceneStore().thumb('river')).toBe('new');
  });

  it('保留复制、手工修改和只读的布局', () => {
    for (const patch of [{ id: 'copy' }, { presetId: 'reef' }, { tank: 'classic' },
      { items: oldRiver.items.map((it, i) => i ? it : { ...it, seed: it.seed + 1 }) }]) {
      const doc = { ...oldRiver, ...patch };
      expect(loadRiver(doc).active()).toEqual(doc);
    }
    expect(loadRiver(oldRiver, VERSION + 1).active()).toEqual(oldRiver);
  });

  it('布局更新写入失败时保留原布景和缩略图', () => {
    vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => { throw new Error('quota'); });
    const store = loadRiver(oldRiver);
    expect(store.active()).toEqual(oldRiver);
    expect(JSON.parse(mem.get('aquarium.scenes')).scenes).toEqual([oldRiver]);
    expect(store.thumb('river')).toBe('old');
  });

  it('首次运行用预设播种，并迁移旧饲养存档给经典场景', () => {
    mem.set('aquarium.care', '{"satiety":0.8}');
    const store = createSceneStore();
    expect(store.list().map(s => s.id)).toEqual(PRESETS.map(p => p.id));
    expect(store.activeId).toBe('classic');
    expect(mem.get(careKey('classic'))).toBe('{"satiety":0.8}');
    expect(mem.has('aquarium.care')).toBe(false);
  });

  it('保存 / 复制 / 改名 / 删除后重新读取仍一致', () => {
    const s1 = createSceneStore();
    const copy = s1.duplicate('reef');
    expect(copy.presetId).toBeUndefined();
    expect(copy.items.every((it, i) => it.id !== s1.get('reef').items[i].id)).toBe(true);
    s1.rename(copy.id, '  我的礁石  ');
    s1.activate(copy.id);
    const s2 = createSceneStore();
    expect(s2.activeId).toBe(copy.id);
    expect(s2.get(copy.id).name).toBe('我的礁石');
    expect(s2.list().map(s => s.id).indexOf(copy.id)).toBe(2);   // 紧挨原场景
    expect(s2.remove(copy.id)).toBe(true);
    expect(s2.activeId).toBe('reef');                            // 删当前 → 切到相邻
  });

  it('恢复预设：布局回到预设，名称保留', () => {
    const store = createSceneStore();
    const d = store.get('pond');
    d.items = []; d.name = '小池塘';
    store.save(d);
    store.setThumb('pond', 'empty');
    store.setThumb('classic', 'current');
    const r = store.reset('pond');
    expect(r.name).toBe('小池塘');
    expect(r.items).toHaveLength(PRESETS.find(p => p.id === 'pond').items.length);
    expect(store.thumb('pond')).toBeNull();
    expect(createSceneStore().thumb('pond')).toBeNull();
    expect(store.thumb('classic')).toBe('current');
  });

  it('恢复预设写盘失败时保留原来的缩略图', () => {
    const store = createSceneStore();
    store.setThumb('pond', 'custom');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
    expect(() => store.reset('pond')).toThrow(/保存失败/);
    expect(store.thumb('pond')).toBe('custom');
  });

  it('写盘失败时新建、改名、删除都回滚', () => {
    const store = createSceneStore();
    const ids = store.list().map(s => s.id);
    const name = store.active().name;
    vi.stubGlobal('localStorage', {
      getItem: k => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => { if (k === 'aquarium.scenes') throw new Error('quota'); mem.set(k, String(v)); },
      removeItem: k => mem.delete(k),
    });
    expect(store.create('不会留下', 'fresh')).toBeNull();
    expect(store.rename(store.activeId, '改不成')).toBe(false);
    const victim = store.list()[1].id;
    expect(store.remove(victim)).toBe(false);
    expect(store.get(victim)).not.toBeNull();
    expect(store.active().name).toBe(name);
    expect(store.list().map(s => s.id)).toEqual(ids);
  });

  it('至少保留一个场景，数量有上限', () => {
    const store = createSceneStore();
    for (const s of store.list().slice(1)) store.remove(s.id);
    expect(store.remove(store.activeId)).toBe(false);
    while (store.canAdd()) store.create('x', 'fresh');
    expect(store.list()).toHaveLength(MAX_SCENES);
    expect(store.duplicate(store.activeId)).toBeNull();
  });

  it('老存档：补发新版本加入的预设，且只补一次', () => {
    const old = PRESETS.filter(p => ['classic', 'reef', 'pond'].includes(p.id));
    mem.set('aquarium.scenes', JSON.stringify({ version: 1, activeId: 'reef', scenes: old }));
    const s1 = createSceneStore();
    expect(s1.list().map(s => s.id)).toEqual(PRESETS.map(p => p.id));
    expect(s1.activeId).toBe('reef');
    s1.remove('stream');                                         // 玩家删掉的预设不会再冒出来
    expect(createSceneStore().list().map(s => s.id)).not.toContain('stream');
  });

  it('补发预设不超过场景上限', () => {
    const many = Array.from({ length: MAX_SCENES }, (_, i) => ({ ...PRESETS[0], id: `s${i}`, presetId: undefined }));
    mem.set('aquarium.scenes', JSON.stringify({ version: 1, activeId: 's0', scenes: many }));
    expect(createSceneStore().list()).toHaveLength(MAX_SCENES);
  });

  it('损坏的存档不会让程序崩溃，且重新播种前原样备份', () => {
    mem.set('aquarium.scenes', '{oops');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = createSceneStore();
    expect(store.list()).toHaveLength(PRESETS.length);
    expect(store.recovered).toBe(true);
    expect(mem.get(BACKUP_KEY)).toBe('{oops');
  });

  it('v3 存档升级：补发大户外池塘一次，经典缸型不动', () => {
    const old = PRESETS.filter(p => p.id !== 'outdoor');
    mem.set('aquarium.scenes', JSON.stringify({ version: 3, activeId: 'classic', scenes: old, seeded: old.map(p => p.id) }));
    const store = createSceneStore();
    expect(store.list().map(s => s.id)).toEqual(PRESETS.map(p => p.id));
    expect(store.get('classic').tank).toBe('classic');
    expect(store.get('outdoor').tank).toBe('outdoor');
    expect(store.get('outdoor').items.some(it => it.type === 'lily' && it.x < -3)).toBe(true);
    expect(JSON.parse(mem.get('aquarium.scenes')).version).toBe(VERSION);
    store.remove('outdoor');
    expect(createSceneStore().list().map(s => s.id)).not.toContain('outdoor');
  });

  it('来自更新版本的存档只读：启动与保存都不回写', () => {
    const raw = JSON.stringify({ version: VERSION + 1, activeId: 'reef', scenes: [PRESETS[1], { ...PRESETS[0], items: [{ id: 'x', type: 'future-thing', x: 0, z: 0, rot: 0, s: 1, seed: 1 }] }], seeded: PRESETS.map(p => p.id) });
    mem.set('aquarium.scenes', raw);
    const store = createSceneStore();
    expect(store.readOnly).toBe(true);
    store.activate(PRESETS[0].id);
    store.save({ ...store.active(), name: '改名' });
    expect(mem.get('aquarium.scenes')).toBe(raw);
  });

  it('内容没变时启动不回写', () => {
    createSceneStore();
    const first = mem.get('aquarium.scenes');
    const setItem = vi.spyOn(localStorage, 'setItem');
    createSceneStore();
    expect(setItem.mock.calls.filter(([k]) => k === 'aquarium.scenes')).toHaveLength(0);
    expect(mem.get('aquarium.scenes')).toBe(first);
  });

  it('写盘失败时保存抛错并回滚内存', () => {
    const store = createSceneStore();
    const before = store.active();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
    expect(() => store.save({ ...before, name: '新名字' })).toThrow(/保存失败/);
    expect(store.active().name).toBe(before.name);
  });

  it('禁用存储（getItem 抛错）时也能启动', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('SecurityError'); }, setItem: () => { throw new Error('SecurityError'); }, removeItem: () => {} });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(createSceneStore().list()).toHaveLength(PRESETS.length);
  });
});

describe('createHistory', () => {
  it('撤销/重做往返，新改动清空重做栈', () => {
    const h = createHistory(3);
    h.push('a'); h.push('b');
    expect(h.undo('c')).toBe('b');
    expect(h.redo('b')).toBe('c');
    expect(h.canRedo).toBe(false);
    h.undo('c');
    h.push('x');
    expect(h.canRedo).toBe(false);
  });

  it('超过上限时丢弃最早的快照', () => {
    const h = createHistory(2);
    h.push('1'); h.push('2'); h.push('3');
    expect(h.undo('4')).toBe('3');
    expect(h.undo('3')).toBe('2');
    expect(h.undo('2')).toBeNull();
  });
});
