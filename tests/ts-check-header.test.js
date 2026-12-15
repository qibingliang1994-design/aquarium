import { expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// checkJs 默认关闭，放在 import 后的 @ts-check 会被忽略。
it('src 下的 JS 文件在首行启用 // @ts-check', () => {
  const src = fileURLToPath(new URL('../src/', import.meta.url));
  const files = readdirSync(src, { recursive: true }).filter(f => f.endsWith('.js'));
  expect(files.length).toBeGreaterThan(0);
  const missing = files.filter(f => !/^\/\/ @ts-check[ \t]*(?:\r?\n|$)/.test(readFileSync(join(src, f), 'utf8')));
  expect(missing).toEqual([]);
});
