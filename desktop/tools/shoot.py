"""桌面标杆取图：python tools/shoot.py <输出目录> <机位,机位|all> [--size 1920x1080] [--frames 90] [--js "..."] [--view albedo] [--suffix x] [--page]
机位见 tools/cams.json。页面以 ?manual 运行，逐帧推进，结果与机器快慢无关。成片从显存直读，与网页截图逐像素相同；--page 强制走网页截图。"""
import argparse, json, pathlib, sys
from types import SimpleNamespace
from PIL import Image
from playwright.sync_api import sync_playwright
from driver import ROOT, Run, cameras
from live import browser
from slot import hold
# 画布按 1:1 铺满视口、页面上没有别的东西时，显存里的成片就是截图；有一条不符就退回网页截图
SAME = """([w,h])=>{const c=__dt.renderer.domElement,b=c.getBoundingClientRect();return !!__dt.shot && devicePixelRatio===1 && innerWidth===w && innerHeight===h &&
  c.width===w && c.height===h && b.x===0 && b.y===0 && b.width===w && b.height===h && !__dt.ui}"""


def capture(r, out, names, view='final', frames=90, fmt='jpg', suffix='', page=False):
    """在刚打开的页面上依次取图。会推进鱼群，同页再跑别的检查要先 __dt.reset()"""
    out = pathlib.Path(out); out.mkdir(parents=True, exist_ok=True); fast = not page and r.ev(SAME, [r.w,r.h]); files = []
    r.ev('__dt.step(80)')                             # 探针收敛
    for n in names:
        r.ev('([c,v])=>{__dt.calib(!!c.calib);__dt.view(v);__dt.pose(c)}', [r.cams[n], view]); r.ev(f'__dt.step({frames})')
        r.ev('()=>new Promise(r=>requestAnimationFrame(()=>r()))'); r.ev('__dt.step(1)')
        f = out/f"{n}{('-'+view) if view!='final' else ''}{('-'+suffix) if suffix else ''}.{fmt}"
        if fast: Image.fromarray(r.screen()).save(f, **(dict(quality=92, subsampling=0) if fmt=='jpg' else dict(compress_level=1)))
        else: r.pg.screenshot(path=str(f), **({'type':'jpeg','quality':92} if fmt=='jpg' else {}))
        files.append(f); print(f, flush=True)
    return files


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument('out'); ap.add_argument('cams'); ap.add_argument('--size', default='1920x1080'); ap.add_argument('--frames', type=int, default=90)
    ap.add_argument('--js', default=''); ap.add_argument('--view', default='final'); ap.add_argument('--suffix', default=''); ap.add_argument('--fmt', default='jpg'); ap.add_argument('--port', type=int, default=5195)
    ap.add_argument('--scene', default='classic'); ap.add_argument('--page', action='store_true'); ap.add_argument('--fish', default='', help='换掉鱼单，如 bitterling:14'); ap.add_argument('--fresh', action='store_true', help='不用常驻页面，新开一张干净的'); a = ap.parse_args()
    names = list(cameras(a.scene)) if a.cams=='all' else a.cams.split(',')
    if bad := set(names)-set(cameras(a.scene)): ap.error(f'没有这个机位 {bad}')
    hold(); r = Run(SimpleNamespace(out=str(ROOT/'.tmp/check/shoot'), scene=a.scene, port=a.port, size=a.size, query={'fish':a.fish} if a.fish else {}), ['shoot'])
    with sync_playwright() as p:
        b = browser(p, r, hold.index, a.fresh); r.open(b)
        if a.js: b.dirty = True; print('js →', json.dumps(r.ev(a.js), ensure_ascii=False)[:2000])
        capture(r, a.out, names, a.view, a.frames, a.fmt, a.suffix, a.page); b.close(not r.errors)
    if log := [f'error: {m}' for m in r.errors]+[f'warning: {m}' for m in r.warnings]: print('\n'.join(dict.fromkeys(log))[:6000])


if __name__=='__main__': sys.exit(main())
