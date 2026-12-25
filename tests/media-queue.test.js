import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createMediaQueue, RANK } from '../src/systems/media-queue.js';
import { startFishModels } from '../src/entities/fish/first-models.js';
import { createLateQueue } from '../src/entities/fish/late-models.js';

const tick = async (n = 20) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

function setup() {
  let t = 0; const timers = [];
  const q = createMediaQueue({ now: () => t, later: (f, ms) => timers.push([t + ms, f]) });
  const log = [], open = new Map();
  const add = (rank, name) => q.add(rank, () => { log.push(name); return new Promise(ok => open.set(name, ok)); }, name);
  const done = async name => { open.get(name)(name); await tick(); };
  const pass = async ms => { t += ms; for (const x of timers.splice(0)) if (x[0] <= t) x[1](); else timers.push(x); await tick(); };
  return { q, log, add, done, pass };
}

describe('下载顺序', () => {
  it('鱼小样 → 贴图小样 → 锦鲤 → 本缸 → 其他：上一级没下完不开始，与登记先后无关', async () => {
    const { q, log, add, done } = setup();
    add(RANK.OTHER, 'ember'); add(RANK.TANK, 'rock'); add(RANK.TEX_SAMPLE, 'rock-s'); add(RANK.KOI, 'koi'); add(RANK.FIRST, 'tetra-s'); add(RANK.FIRST, 'gold-s');
    let idle = false; q.idle().then(() => { idle = true; });
    await tick(); expect(log).toEqual(['tetra-s', 'gold-s']);
    await done('tetra-s'); expect(log).toHaveLength(2);
    await done('gold-s'); expect(log.slice(2)).toEqual(['rock-s']);
    await done('rock-s'); expect(log.slice(3)).toEqual(['koi']);
    await done('koi'); expect(log.slice(4)).toEqual(['rock', 'ember']);
    await done('rock'); expect(idle).toBe(false);                  // SW 要等其他鱼种也下完才装
    await done('ember'); expect(idle).toBe(true);
  });

  it('原件同时最多 3 个，先登记先走；换缸时把新缸的鱼提到前面', async () => {
    const { q, log, add, done } = setup();
    for (const n of ['a', 'b', 'c', 'd', 'e']) add(RANK.OTHER, n);
    await tick(); expect(log).toEqual(['a', 'b', 'c']);
    q.promote('e', RANK.TANK);
    await done('a'); expect(log.at(-1)).toBe('e');
  });

  it('一个请求一直不回话：20 秒后放行后面的，不挡住全部；离线包 2 分钟后照装', async () => {
    const { q, log, add, done, pass } = setup();
    add(RANK.FIRST, 'stuck'); add(RANK.TANK, 'rock');
    let idle = false; q.idle().then(() => { idle = true; });
    await tick(); expect(log).toEqual(['stuck']);
    await pass(20002); expect(log).toEqual(['stuck', 'rock']);
    await done('rock'); expect(idle).toBe(false);
    await pass(120001); await pass(20003); expect(idle).toBe(true);
  });

  it('失败的下载把错误交给调用方，不堵队列', async () => {
    const { q, log, add } = setup();
    const p = q.add(RANK.FIRST, () => Promise.reject(Error('404')));
    add(RANK.TANK, 'rock');
    await expect(p).rejects.toThrow('404');
    await tick(); expect(log).toEqual(['rock']);
  });
});

describe('首帧用小样还是原件', () => {
  const fish = { tetra: 5, gold: 2, koi: 1 };
  beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  /** 真队列 + 手控的下载 */
  function boot({ cached = () => false, sample = async id => 'raw:' + id, parse = async (raw, id) => ({ sample: true, id }) } = {}) {
    const queue = createMediaQueue(), late = [], asked = [], open = {};
    const spySample = vi.fn(sample);
    const first = startFishModels(fish, { cached: async url => cached(url), sample: spySample, parse, queue, onLate: (id, m) => late.push([id, m]),
      original: async (ids, rank, onResult) => { for (const id of ids) queue.add(rank(id), () => { asked.push(id); return new Promise(ok => { open[id] = ok; }); }, id).then(m => onResult(id, m)); } });
    return { first, late, asked, open, sample: spySample };
  }

  it('首访：首帧两种鱼都用小样，锦鲤第一个下、不挡首帧；原件逐个交给换装', async () => {
    const b = boot();
    expect(await b.first).toEqual({ tetra: { sample: true, id: 'tetra' }, gold: { sample: true, id: 'gold' } });
    await tick(); expect(b.asked).toEqual(['koi']);
    b.open.koi('KOI'); await tick();
    expect(b.asked.slice(1, 3)).toEqual(['tetra', 'gold']);
    b.open.gold('GOLD'); await tick();
    expect(b.late).toEqual([['koi', 'KOI'], ['gold', 'GOLD']]);
  });

  it('原件已在离线缓存里：一次小样都不取，首帧等原件', async () => {
    const b = boot({ cached: () => true });
    let done = false; b.first.then(() => { done = true; });
    await tick(60); expect(done).toBe(false);
    expect(b.asked.slice(0, 2).sort()).toEqual(['gold', 'tetra']);
    b.open.tetra('T'); b.open.gold('G');
    expect(await b.first).toEqual({ tetra: 'T', gold: 'G' });
    expect(b.sample).not.toHaveBeenCalled();
  });

  it('单个小样取不到或解不开：只有它改等原件，且原件立刻开始下', async () => {
    // 取不到：排在锦鲤前面；解不开要等下完才知道，这时锦鲤可能已经在下，不等它，马上一起下
    for (const [broken, first] of [[{ sample: async id => { if (id === 'gold') throw Error('404'); return 1; } }, ['gold']],
      [{ parse: async (_, id) => { if (id === 'gold') throw Error('bad'); return { sample: true, id }; } }, ['koi', 'gold']]]) {
      const b = boot(broken);
      await tick(60); expect(b.asked.slice(0, first.length)).toEqual(first);
      b.open.gold('G');
      expect(await b.first).toEqual({ tetra: { sample: true, id: 'tetra' }, gold: 'G' });
    }
  });

  it('小样和原件都失败：该物种为 null（程序化鱼），其他不受影响', async () => {
    const b = boot({ sample: async id => { if (id === 'gold') throw Error('404'); return 1; } });
    await tick(60); b.open.gold(null);
    expect(await b.first).toEqual({ tetra: { sample: true, id: 'tetra' }, gold: null });
  });

  it('换原件逐种来：换过一群在场的鱼要歇一下；开始之前到的先存着', async () => {
    const seen = []; let rest;
    const q = createLateQueue(id => { seen.push(id); return id !== 'ember'; }, () => new Promise(ok => { rest = ok; }));
    for (const id of ['ember', 'tetra', 'gold']) q.push(id, {});
    await tick(); expect(seen).toEqual([]);
    q.start(); await tick(); expect(seen).toEqual(['ember', 'tetra']);
    rest(); await tick(); expect(seen).toEqual(['ember', 'tetra', 'gold']);
  });
});
