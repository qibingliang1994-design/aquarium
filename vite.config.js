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
    // 排在最后：要等 Vite 写出最终首页
    generateBundle:{ order:'post', handler(_, bundle){
      const sha = (/** @type {any} */ data) => createHash('sha256').update(data).digest('hex');
      // 首次访问时页面已经请求过了主包，刚装好的 SW 收不到那些 fetch。
      const entries = Object.keys(bundle).filter(f => /\.(js|css)$/.test(f)).sort();
      const media = ['tex', 'icons', 'scenes'].flatMap(dir => fs.readdirSync(path.join(projectDir, 'public', dir))
        .filter(f => /\.(webp|png|jpg)$/.test(f)).map(f => dir + '/' + f));
      media.push(...Object.values(MODEL_FILES));
      // 首访小样也进离线包：某个原件没装上时，下次仍有小样可画
      for (const dir of ['samples/fish', 'samples/tex']) media.push(...fs.readdirSync(path.join(projectDir, 'public', dir)).map(f => dir + '/' + f));
      // 媒体文件名没有哈希，把内容摘要写进 SW：内容变了才会装新版本，没变的从上一版缓存搬过去
      const sums = Object.fromEntries(media.map(f => [f, sha(fs.readFileSync(path.join(projectDir, 'public', f)))]));
      const page = bundle['index.html'];
      if (page?.type !== 'asset') throw Error('离线构建找不到 index.html');
      const html = String(page.source);
      // 两个号同时写进首页和 SW。构建号：只改首页或只换媒体也算新版本，安装时核对首页是不是这一版；
      // 媒体号：SW 靠它认出页面要的媒体是不是自己装的那一组，只改代码的部署不用重下模型和贴图
      const mediaId = sha(JSON.stringify(sums)), id = sha(JSON.stringify([html, entries, mediaId]));
      page.source = html.replace('<meta charset="utf-8"/>', `$&\n<meta name="aquarium-build" content="${id}"/>\n<meta name="aquarium-media" content="${mediaId}"/>`);
      if (page.source === html) throw Error('首页缺少 <meta charset="utf-8"/>，写不进构建号');
      const sw = fs.readFileSync(path.join(projectDir, 'public/sw.js'), 'utf8');
      this.emitFile({ type:'asset', fileName:'sw.js',
        source:sw.replace('/* build */ { entries:[], media:[] }', JSON.stringify({ entries, media, sums, mediaId, id })) });
    } },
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
    expect: { requireAssertions: true }, // 防止条件或空循环让整条用例无断言通过
    restoreMocks: true,
    unstubGlobals: true,
  },
});
