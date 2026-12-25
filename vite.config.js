/// <reference types="vitest" />
import { defineConfig } from 'vite';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL_FILES } from './src/entities/fish/catalog.js';

// 本机（企业管控设备）有安全软件盯防 %TEMP%：esbuild 输入超过 1MB 时会把输入写进
// 系统临时目录、由它的服务进程读取后删除，这个"第三方进程删除刚写入的 %TEMP% 大文件"
// 会被拒（Access is denied，vite build 因此必挂；权限本身经诊断是健康的）。
// 项目目录内不受影响，所以 Windows 下把 TMP/TEMP 重定向到项目内的 .tmp/：
// vite/vitest 生成 esbuild 子进程前加载本文件，环境变量随之传递，dev/build/test 全覆盖。
const projectDir = path.dirname(fileURLToPath(import.meta.url));
if (process.platform === 'win32') {
  const tmp = path.join(projectDir, '.tmp');
  fs.mkdirSync(tmp, { recursive: true });
  process.env.TMP = tmp;
  process.env.TEMP = tmp;
}

export default defineConfig({
  base: './',          // 产物可部署在任意子路径
  plugins: [{
    name: 'aquarium-offline',
    apply: 'build',
    generateBundle(_, bundle){
      // 首次访问时页面已经请求过了主包，刚装好的 SW 收不到那些 fetch。
      const entries = Object.keys(bundle).filter(f => /\.(js|css)$/.test(f)).sort();
      // 只改首页时也让浏览器安装新版本，失败时保留上一组入口文件。
      const html = createHash('sha256').update(fs.readFileSync(path.join(projectDir, 'index.html'))).digest('hex');
      const media = ['tex', 'icons', 'scenes'].flatMap(dir => fs.readdirSync(path.join(projectDir, 'public', dir))
        .filter(f => /\.(webp|png|jpg)$/.test(f)).map(f => dir + '/' + f));
      media.push(...Object.values(MODEL_FILES));
      const sw = fs.readFileSync(path.join(projectDir, 'public/sw.js'), 'utf8');
      this.emitFile({ type:'asset', fileName:'sw.js',
        source:sw.replace('/* build */ { entries:[], media:[] }', JSON.stringify({ entries, media, html })) });
    },
  }, {
    name: 'strip-dev-importmap',
    apply: 'build',
    transformIndexHtml(html){
      // import map 只给 npm run serve 的裸模块用；打进 dist 会指向 jsDelivr，和离线产物不一致
      return html.replace(/<script type="importmap">[\s\S]*?<\/script>\s*/, '');
    },
  }],
  build: {
    target: 'es2022',
    // 离线单页：three 与全部模块启动即加载，拆块不省首屏，也不改善缓存（SW 按版本整体换缓存）。
    // 默认 500 kB 告警每次构建都响、等于没有；改成体积预算：当前主包约 1130 kB，涨过 1300 kB 才告警
    chunkSizeWarningLimit: 1300,
  },
  test: {
    environment: 'node',           // 只测纯逻辑模块；浏览器全局按需在用例里 stub
    include: ['tests/**/*.test.js'],
    testTimeout: 30000, // 几何类用例不考察速度；CI 机器约慢一倍，默认 5 秒会误判超时
    restoreMocks: true,
    unstubGlobals: true,
  },
});
