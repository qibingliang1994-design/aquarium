import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// 阶段 2：CI 用 .nvmrc 装 Node；它必须落在 package.json 与 vitest 要求的范围内（此前 .nvmrc=20，vitest 5 跑不起来）

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const nvmrc = read('../.nvmrc').trim();
const pkg = JSON.parse(read('../package.json'));
const vitestEngines = JSON.parse(read('../node_modules/vitest/package.json')).engines.node;

/** 只支持本项目用到的 `^a.b.c` / `>=a.b.c` 以 `||` 连接的写法 */
function satisfies(ver, range) {
  const v = ver.replace(/^v/, '').split('.').map(Number);
  const cmp = (a, b) => { for (let i = 0; i < 3; i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d) return d; } return 0; };
  return range.split('||').map(s => s.trim()).some(r => {
    const m = /^(\^|>=)(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(r);
    if (!m) throw new Error(`不支持的范围写法：${r}`);
    const b = [m[2], m[3] ?? 0, m[4] ?? 0].map(Number);
    return m[1] === '>=' ? cmp(v, b) >= 0 : v[0] === b[0] && cmp(v, b) >= 0;
  });
}

describe('Node 版本对齐（阶段 2）', () => {
  it('.nvmrc 是完整版本号', () => expect(nvmrc).toMatch(/^\d+\.\d+\.\d+$/));
  it('.nvmrc 满足 package.json engines', () => expect(satisfies(nvmrc, pkg.engines.node)).toBe(true));
  it('.nvmrc 满足 vitest engines', () => expect(satisfies(nvmrc, vitestEngines)).toBe(true));
});
