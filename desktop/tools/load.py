"""切缸与加载耗时（规格 3.4「场景切换与加载无持久卡顿」）。走用户的真实路径：正式构建、完整界面、点击换缸面板。独占显卡。
  python -X utf8 tools/load.py [输出目录] [--scenes classic,reef] [--size 3840x2160]
冷 = 全新的浏览器配置，第一次进这口缸，着色器现编；热 = 同一个程序里第二次进。显卡驱动自己的着色器缓存清不掉，冷的数字会比全新机器略快。
分段：读资产（下载、解码、压缩）→ 搭缸 → 编译着色器 → 画面就绪 → 第一帧真正画完（这时才撤掉加载提示）；之后 4 秒里相邻两帧画完的最长间隔就是卡顿，
再各做一次转视角和喂食，看第一次操作卡不卡"""
import argparse, hashlib, statistics, sys, time
from pathlib import Path
sys.dont_write_bytecode = True
from playwright.sync_api import sync_playwright
import quiet
from check import SCENES, serve, snapshot
from driver import Browser, ROOT, fingerprint, write
from slot import hold

WINDOW = 4000                                             # 就绪后观察多久（毫秒）
PROBE = """(()=>{
  const L = window.__load = { ready:0, frames:[] }; let ok;
  Object.defineProperty(window,'__dtReady',{ configurable:true, get:()=>ok, set(v){
    ok = v; L.ready = performance.now();
    const pipe = __dt.pipe, render = pipe.render, queue = __dt.renderer.backend.device.queue;
    pipe.render = function(...a){ const t = performance.now(); render.apply(this,a); const f = [t,performance.now(),0]; L.frames.push(f); queue.onSubmittedWorkDone().then(()=>{ f[2] = performance.now(); }); };
  } });
})()"""


def digest(raw, click):
    """换算成以点下换缸为零点的毫秒数"""
    shift = raw['origin']-click
    done = [f[2] for f in raw['frames'] if f[2]]
    gap = [b-a for a,b in zip(done,done[1:])]
    return dict(total=shift+done[0], page=shift, assets=raw['load']['assets'], build=raw['load']['build'], setup=raw['load']['setup'], compile=raw['load']['compile'], ready=shift+raw['ready'], firstFrame=done[0]-raw['ready'],
                submitMax=max(f[1]-f[0] for f in raw['frames']), gapMax=max(gap), gapAt=done[gap.index(max(gap))]-done[0], gapMedian=statistics.median(gap), over50=sum(g>50 for g in gap), over100=sum(g>100 for g in gap), frames=len(done))


def measure(pg, click):
    pg.wait_for_function('window.__load?.frames[0]?.[2]>0||window.__dtError', timeout=120000)
    if error := pg.evaluate('window.__dtError'):
        raise RuntimeError(error)
    pg.wait_for_timeout(WINDOW)
    still = pg.evaluate('({ ...__load, load:__dt.load, origin:performance.timeOrigin })')
    return dict(**digest(still,click), **first_use(pg))


def first_use(pg):
    """第一次转视角、第一次喂食：没编到的着色器会在这时卡一下"""
    out = {}
    size = pg.viewport_size
    x,y = size['width']*.5,size['height']*.55
    def drag():
        pg.mouse.move(x,y); pg.mouse.down()
        for i in range(1,25):
            pg.mouse.move(x-size['width']*.3*i/24,y-size['height']*.1*i/24); pg.wait_for_timeout(30)
        pg.mouse.up()
    for key,act in (('turnMax',drag),('feedMax',lambda: pg.get_by_role('button',name='喂食').click())):
        n = pg.evaluate('__load.frames.length')-1
        act()
        pg.wait_for_timeout(800)
        done = [f[2] for f in pg.evaluate('n=>__load.frames.slice(n)',n) if f[2]]
        out[key] = max(b-a for a,b in zip(done,done[1:]))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('out', nargs='?', default=str(ROOT/'.tmp/check/load'))
    ap.add_argument('--build', type=Path, help='指定已冻结的生产构建目录，默认重新打快照')
    ap.add_argument('--scenes', default=','.join(SCENES))
    ap.add_argument('--size', default='3840x2160')
    ap.add_argument('--rounds', type=int, default=2)
    ap.add_argument('--flags', default='', help='附加的浏览器开关，逗号分隔')
    a = ap.parse_args()
    scenes = a.scenes.split(',')
    if bad := set(scenes)-set(SCENES):
        ap.error(f'没有这口缸 {bad}')
    w,h = map(int,a.size.split('x'))
    site = a.build.resolve() if a.build else snapshot()
    if not (site/'index.html').is_file():
        ap.error(f'没有找到构建入口 {site}/index.html')
    port,_ = serve(site)
    hold(every=True)
    env = quiet.guard()
    if not env['quiet']:
        print('环境不安静，停止采样：'+'；'.join(env['reasons']), file=sys.stderr, flush=True)
        return quiet.DIRTY
    rows, errors = [], []
    with sync_playwright() as p:
        b = Browser(p,w,h,None,[f for f in a.flags.split(',') if f])
        pg = b.new_page(dict(width=w,height=h))
        pg.add_init_script(PROBE)
        pg.on('pageerror', lambda e: errors.append(str(e)[:400]))
        for k in range(a.rounds):
            for s in scenes:
                if not rows:
                    click = time.time()*1000              # 打开程序进第一口缸
                    pg.goto(f'http://127.0.0.1:{port}/?scene={s}&w={w}&h={h}', wait_until='commit')
                else:
                    now = pg.evaluate('new URLSearchParams(location.search).get("scene")')
                    if now==s:
                        continue
                    pg.mouse.move(32,100)
                    pg.get_by_role('button', name='换缸', exact=True).click()
                    target = pg.locator(f'.tanks button[data-scene="{s}"]')
                    # 旧版按场景登记顺序列出按钮，尚无 data-scene。两版均核对实际加载的缸。
                    if not pg.locator('.tanks button[data-scene]').count():
                        target = pg.locator('.tanks button').nth(SCENES.index(s))
                    target.scroll_into_view_if_needed()
                    with pg.expect_navigation(wait_until='commit'):
                        click = target.evaluate("e=>{const t=performance.timeOrigin+performance.now();e.click();return t}")
                row = dict(scene=s, round='冷' if k==0 else '热', first=not rows, **measure(pg,click))
                if pg.evaluate('__dt.def.id')!=s:
                    raise RuntimeError(f'实际加载的场景与 {s} 不符')
                rows.append(row)
                print(f"{row['round']} {s:8} 共 {row['total']/1000:5.1f} 秒　读资产 {row['assets']/1000:4.1f}　搭缸 {row['build']/1000:4.1f}　编译 {row['compile']/1000:4.1f}　就绪 {row['ready']/1000:5.1f}　就绪到首帧 {row['firstFrame']:5.0f} 毫秒　最长停顿 {row['gapMax']:5.0f} 毫秒（首帧后 {row['gapAt']:.0f}）　首次转视角 {row['turnMax']:.0f}　首次喂食 {row['feedMax']:.0f}", flush=True)
        b.close()
    out = Path(a.out)/time.strftime('%Y%m%d-%H%M%S')
    out.mkdir(parents=True)
    after = quiet.guard()
    index = hashlib.sha256((site/'index.html').read_bytes()).hexdigest()
    write(out/'load.json', dict(**fingerprint(), indexSha256=index, size=a.size, windowMs=WINDOW, env=env, after=after, errors=errors, rows=rows))
    print(out/'load.json')
    return int(bool(errors)) if after['quiet'] else quiet.DIRTY


if __name__=='__main__':
    sys.exit(main())
