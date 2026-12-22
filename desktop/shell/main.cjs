/* 桌面壳：本地文件经自定义协议提供（资产要用 fetch，file:// 不行），只开一个窗口，不给页面任何 Node 能力 */
const { app, BrowserWindow, protocol, net, screen } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const state = require('./state.cjs');

const DIST = path.join(__dirname, '..', 'dist'), TEST = process.argv.includes('--selftest'), QUERY = process.argv.find(a=>a.startsWith('--query='))?.slice(8);
app.commandLine.appendSwitch('enable-unsafe-webgpu');
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');   // 上次开着环境声的，打开就有声
protocol.registerSchemesAsPrivileged([{ scheme:'app', privileges:{ standard:true, secure:true, supportFetchAPI:true, stream:true } }]);

function local(url){
  const u = new URL(url);
  return u.protocol==='app:' && u.host==='tank' && !u.username && !u.password;
}

// 再点一次图标只把开着的那个窗口叫到前面，两口缸同时渲染会抢显卡
let win = /** @type {any} */ (null);
const alone = TEST || app.requestSingleInstanceLock();
if(!alone) app.quit();
app.on('second-instance', () => { if(!win) return; if(win.isMinimized()) win.restore(); win.focus(); });

if(alone) app.whenReady().then(() => {
  protocol.handle('app', async req => {
    if(!local(req.url)) return new Response('forbidden', { status:403 });
    // 两种金鱼的本机动作，固定文件名，不开放素材目录。原许可限非商业研究，装好的程序不外传。
    const motion = new URL(req.url).pathname;
    if(motion==='/.assets-src/ryukin-motion.bin' || motion==='/.assets-src/ranchu-motion.bin'){
      const file = path.join(__dirname, '..', '.assets-src', path.basename(motion));
      try { return new Response(await require('node:fs/promises').readFile(file), { headers:{ 'Content-Type':'application/octet-stream' } }); }
      catch(e){ if(e.code==='ENOENT') return new Response(null, { status:204 }); throw e; }
    }
    const rel = decodeURIComponent(new URL(req.url).pathname), file = path.normalize(path.join(DIST, rel==='/' ? 'index.html' : rel));
    if(file!==DIST && !file.startsWith(DIST+path.sep)) return new Response('forbidden', { status:403 });   // 不许越出产物目录
    const response = await net.fetch(pathToFileURL(file).toString());
    const headers = new Headers(response.headers);
    headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; worker-src 'self' blob:; connect-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    return new Response(response.body, { status:response.status, headers });
  });
  // 自检和带参数启动是调试用的，不读也不改上次的状态
  const file = path.join(app.getPath('userData'), 'window.json'), keep = !TEST && QUERY===undefined;
  const last = state.clean(keep ? state.read(file) : null, screen.getAllDisplays().map(d=>d.workArea));
  win = new BrowserWindow({ width:1600, height:900, ...last.bounds, fullscreen:last.full, icon:path.join(__dirname, app.isPackaged ? 'icon.png' : '../../public/icons/icon-192.png'), backgroundColor:'#0b0d0f', autoHideMenuBar:true, show:false,
    webPreferences:{ contextIsolation:true, nodeIntegration:false, sandbox:true, backgroundThrottling:false } });
  win.once('ready-to-show', () => { if(last.max && !last.full) win.maximize(); win.show(); });
  // 最小化后停下渲染，还原时接着游（主循环把间隔截在 0.05 秒以内，不会跳）
  win.on('minimize', () => win.webContents.setBackgroundThrottling(true)); win.on('restore', () => win.webContents.setBackgroundThrottling(false));
  if(keep){
    let scene = last.scene;
    const save = () => state.write(file, { scene, full:win.isFullScreen(), max:win.isMaximized(), bounds:win.getNormalBounds() });
    win.webContents.on('did-navigate', (e, url) => { scene = state.sceneOf(url) ?? scene; save(); });
    // 一变就记，不等关窗口：关机、断电时等不到关闭事件
    for(const event of ['enter-full-screen','leave-full-screen','maximize','unmaximize','resized','moved','close']) win.on(event, save);
  }
  // 拍照：页面只管给出图片，存到“图片\水族箱”。同名的在后面加序号，不覆盖
  win.webContents.session.on('will-download', (e, item) => {
    if(!item.getURL().startsWith('blob:app://tank/') || item.getMimeType()!=='image/png'){ e.preventDefault(); return; }
    const dir = path.join(app.getPath('pictures'), '水族箱'), name = path.basename(item.getFilename(), '.png').replace(/[<>:"/\\|?*]/g, '_'), fs = require('node:fs'); fs.mkdirSync(dir, { recursive:true });
    let file = path.join(dir, `${name}.png`); for(let i=2;fs.existsSync(file);i++) file = path.join(dir, `${name} (${i}).png`); item.setSavePath(file);
  });
  win.webContents.setWindowOpenHandler(() => ({ action:'deny' }));
  for(const event of ['will-navigate','will-redirect']) win.webContents.on(event, (e, url) => { if(!local(e.url ?? url)) e.preventDefault(); });
  // 默认菜单（autoHideMenuBar 只是藏起来）的“切换全屏”也绑在 F11 上：不拦下菜单快捷键就会切两次，闪一下又回原样
  win.webContents.on('before-input-event', (e, i) => { if(i.key!=='F11') return; e.preventDefault(); if(i.type==='keyDown' && !i.isAutoRepeat) win.setFullScreen(!win.isFullScreen()); });
  // --selftest：加载完跑 180 帧，打印结果后退出（验收脚本用）
  if(TEST) win.webContents.on('did-finish-load', async () => {
    const r = await win.webContents.executeJavaScript(`(async()=>{const t0=performance.now();while(!window.__dtReady&&!window.__dtError&&performance.now()-t0<60000)await new Promise(r=>setTimeout(r,200));if(window.__dtError||window.__dtReady!==true||performance.now()-t0>=60000)return {ready:false,error:window.__dtError||'启动超时'};const t=[];let l=performance.now();for(let i=0;i<180;i++){await new Promise(requestAnimationFrame);const n=performance.now();t.push(n-l);l=n}t.sort((a,b)=>a-b);return {ready:true,frameMs:t[90],p95:t[171],size:[innerWidth*devicePixelRatio,innerHeight*devicePixelRatio],ua:navigator.userAgent.match(/Electron\\/[\\d.]+/)[0]}})()`);
    console.log('SELFTEST', JSON.stringify(r)); if(r.ready) require('node:fs').writeFileSync(path.join(DIST, 'selftest.png'), (await win.webContents.capturePage()).toPNG()); app.exit(r.ready ? 0 : 1);
  });
  win.loadURL(`app://tank/${QUERY ?? (last.scene ? `?scene=${last.scene}` : '')}`);
});
app.on('window-all-closed', () => app.quit());
