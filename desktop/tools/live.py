"""常驻页面：调试取图（shoot、fishshot、fishmove）共用一个一直开着的 Chrome，省掉每次约 7 秒的开页。
  没改东西        退回开场状态接着用，不到 1 秒
  只改了鱼的素材  只换那条鱼的贴图与网格（src/fish/swap.js）；体形、图集尺寸、步态变了会牵动碰撞与着色常量，仍整页刷新
  改了代码或别的资产、上次出过错或用过 --js   整页刷新
验收（check.py）和性能测试不走这里，照旧每次新开干净页面，而且开跑前先关掉它让出显存。工具加 --fresh 也可以强制新开一页。
页面 30 分钟没人用会自己清空。命令行：python -X utf8 tools/live.py [status|stop]"""
import hashlib, json, os, shutil, subprocess, sys, time, urllib.request
from pathlib import Path
from slot import _lock, lock_dir

ROOT = Path(__file__).resolve().parents[2]; DESK = ROOT/'desktop'
PORT, KEEP = int(os.environ.get('AQ_LIVE_PORT', 9333)), 2                          # 显存 16 GB，一页约 5 GB，最多留两页
FLAGS = ['--headless=new', f'--remote-debugging-port={PORT}', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--mute-audio', '--hide-scrollbars',
         '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion']
IDLE = """()=>{ clearInterval(window.__idle); window.__idle = setInterval(()=>{ if(Date.now()-__live.at>18e5) location.replace('about:blank'); }, 6e4); }"""


def version():
    """常驻 Chrome 的版本信息；没开着就是 None"""
    try: return json.load(urllib.request.urlopen(f'http://127.0.0.1:{PORT}/json/version', timeout=1))
    except OSError: return None


def stamp(files):
    """一组文件的指纹：路径、修改时间、大小"""
    h = hashlib.sha1()
    for f in sorted(files): s = f.stat(); h.update(f'{f}|{s.st_mtime_ns}|{s.st_size}\n'.encode())
    return h.hexdigest()


def state(desk=DESK):
    """页面会加载的全部东西：code = 代码与公共资产，fish = 每种重做过的鱼各自的素材"""
    walk = lambda d: [f for f in d.rglob('*') if f.is_file()]; models = desk/'public/assets/models'
    fish = {d.name:stamp(walk(d)) for d in models.glob('fish_*') if d.is_dir()}; rest = [f for f in walk(desk/'public') if not (f.is_relative_to(models) and f.relative_to(models).parts[0] in fish)]
    return dict(code=stamp([*walk(desk/'src'), *walk(desk.parent/'src'), *walk(desk.parent/'public/fish-models'), *rest, *(desk/'.assets-src').glob('*-motion.bin'), *(f for f in (desk/'index.html', desk/'vite.config.mjs', desk.parent/'package-lock.json') if f.exists())]), fish=fish)


def plan(old, key, now):
    """旧页面怎么用：'reload' 整页刷新；否则返回要换素材的鱼（空 = 直接复用）"""
    if not old or old.get('busy') or old.get('key')!=key or old['code']!=now['code'] or set(old['fish'])!=set(now['fish']): return 'reload'
    return [k for k,v in now['fish'].items() if old['fish'][k]!=v]


def lock(wait=True):
    f = open(lock_dir()/'aq-live.lock', 'a+')
    while not _lock(f):
        if not wait: return None
        time.sleep(0.2)
    return f


def stop():
    """关掉常驻 Chrome，让出显存。有人在用就等他用完"""
    if not version(): return False
    f = lock()
    try:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            b = p.chromium.connect_over_cdp(f'http://127.0.0.1:{PORT}'); b.new_browser_cdp_session().send('Browser.close')
        for _ in range(50):
            if not version(): break
            time.sleep(0.1)
    finally: f.close()
    return True


def start():
    exe = os.environ.get('CHROME') or next((str(c) for c in (Path(os.environ.get(v, ''))/'Google/Chrome/Application/chrome.exe' for v in ('ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA')) if c.exists()), None) or shutil.which('chrome')
    if not exe: raise RuntimeError('找不到 Chrome，可用环境变量 CHROME 指定，或加 --fresh')
    from driver import FLAGS as GPU
    cmd = [exe, *FLAGS, *GPU, f"--user-data-dir={ROOT/'.tmp/check/profile-live'}", 'about:blank']; o = dict(stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True); flags = subprocess.DETACHED_PROCESS|subprocess.CREATE_NEW_PROCESS_GROUP
    try: subprocess.Popen(cmd, creationflags=flags|subprocess.CREATE_BREAKAWAY_FROM_JOB, **o)
    except OSError: subprocess.Popen(cmd, creationflags=flags, **o)                # 所在作业不许脱离
    for _ in range(100):
        if version(): return
        time.sleep(0.1)
    raise RuntimeError('常驻 Chrome 没起来')


class LiveBrowser:
    """与 driver.Browser 同样的用法；Run.open 见到 take 就走复用"""
    def __init__(self, p):
        self.lock = lock()
        if not version(): start()
        self.b = p.chromium.connect_over_cdp(f'http://127.0.0.1:{PORT}'); self.ctx = self.b.contexts[0]; self.version = self.b.version; self.used, self.dirty = [], False

    def take(self, key, w, h, hook):
        """给出一张页面。hook(页面) 在动它之前挂事件。返回 (页面, 要不要 goto, 怎么来的)；要 goto 的，就绪后再调 keep()"""
        pages = []
        for pg in self.ctx.pages:
            try: pages.append((pg.evaluate('window.__live ?? null'), pg))
            except Exception: pg.close()
        now = state(); old, pg = next(((o,q) for o,q in pages if o and o.get('key')==key), (None,None))
        if pg is None:                                                             # 没有同样的页面：先用空白页，满了就顶掉最久没用的
            pages.sort(key=lambda t: t[0]['at'] if t[0] else 0); pg = pages[0][1] if pages and (not pages[0][0] or len(pages)>=KEEP) else self.ctx.new_page()
        hook(pg); pg.set_viewport_size(dict(width=w, height=h)); pg.bring_to_front(); self.now, self.key = now, key; todo = plan(old, key, now)
        if todo!='reload':
            pg.evaluate('()=>{__live.busy=true;__live.at=Date.now();}')
            why = pg.evaluate('n=>__dt.swapFish(n)', todo) if todo else ''
            if not why: self.keep(pg); pg.evaluate('__dt.reset()'); return pg, False, f"换了 {'、'.join(todo)} 的素材" if todo else '沿用页面'
            print('整页刷新：', why, flush=True)
        return pg, True, '整页刷新'

    def keep(self, pg):
        """页面就绪：记下它加载的是哪一版"""
        pg.evaluate('o=>{window.__live={...o,busy:true,at:Date.now()};}', dict(key=self.key, **self.now)); pg.evaluate(IDLE); self.used.append(pg)

    def close(self, ok=True):
        """正常收尾的页面才能再用；中途出错、跑过自带脚本的，下次整页刷新"""
        for pg in self.used:
            if ok and not self.dirty: pg.evaluate('()=>{__live.busy=false;__live.at=Date.now();}')
        self.lock.close()


def browser(p, r, index, fresh=False):
    """调试工具统一从这里拿浏览器"""
    from driver import Browser
    return Browser(p, r.w, r.h, index) if fresh else LiveBrowser(p)


if __name__=='__main__':
    if sys.argv[1:]==['stop']: print('已关闭' if stop() else '没开着')
    else: v = version(); print(f"开着，{v['Browser']}，端口 {PORT}" if v else '没开着')
