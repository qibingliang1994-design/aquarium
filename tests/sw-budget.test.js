import { it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const files = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]);
const num = (src, name) => new Function(`return ${src.match(new RegExp(`const ${name} = ([^;]+);`))[1]}`)();

it('离线缓存上限装得下全部静态资源（另留 4 MB 给脚本与样式），版本号三处一致', () => {
  const sw = readFileSync('public/sw.js', 'utf8'), all = files('public');
  expect(all.reduce((s, f) => s + statSync(f).size, 0) + 4 * 1024 * 1024).toBeLessThan(num(sw, 'MAX_BYTES'));
  expect(all.length + 6).toBeLessThan(num(sw, 'MAX_ENTRIES'));
  const v = JSON.parse(readFileSync('package.json', 'utf8')).version;
  expect(sw).toContain(`const VERSION = 'v${v}'`);
  expect(readFileSync('src/main.js', 'utf8')).toContain(`const VERSION='v${v}'`);
});
