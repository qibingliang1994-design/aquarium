"""鱼机位取图（鱼类规格 4.1）：python -X utf8 tools/fishshot.py <输出目录> --scene classic [--ids tetra,cory] [--kinds side,front,backlit,glass] [--views final,albedo] [--opt '{"i":1}']
把一条鱼定住，其余藏起来；相机由鱼的体长自动算。另有 mouth、belly、top、tail 四个细部机位。文件名 <鱼种>-<机位>[-<通道>].jpg
改鱼的一轮：--make 先按最新参数重新合成 --ids 里的鱼（只跑 compose.py，模型与烘焙没变时用），--sheet 把这次的图拼成一张 sheet.jpg
改前改后：--coats 0,3 依次拍这几个个体（序号即花色），--base <改前目录> 按同名图拼成 compare.jpg，左改前右改后"""
import argparse, json, pathlib, shutil, subprocess, sys
from types import SimpleNamespace
from PIL import Image
from playwright.sync_api import sync_playwright
from driver import ROOT, Run
from live import browser
from slot import hold
KINDS = ('side','front','backlit','glass')


def shoot(r, out, ids=None, kinds=KINDS, views=('final',), frames=24, opt=None, fmt='jpg', suffix=''):
    """r 已打开场景页。返回 {文件名: 机位}"""
    out = pathlib.Path(out); out.mkdir(parents=True, exist_ok=True); done = {}; r.ev('__dt.step(60)')
    for id in ids or [f['id'] for f in r.ev('__dt.fishIds()')]:
        for kind in kinds:
            cam = r.ev('([k,id,o])=>__dt.fishShot(k,id,o)', [kind,id,opt or {}])
            for v in views:
                r.ev('v=>__dt.view(v)', v); r.ev(f'__dt.step({frames})'); f = out/f"{id}-{kind}{'' if v=='final' else '-'+v}{'-'+suffix if suffix else ''}.{fmt}"
                Image.fromarray(r.screen()).save(f, **(dict(quality=93, subsampling=0) if fmt=='jpg' else {})); done[f.name] = cam; print(f, flush=True)
            r.ev("__dt.view('final')")
    r.ev('__dt.pin(null)'); return done


def make(ids):
    """几种鱼同时合成"""
    jobs = [subprocess.Popen([shutil.which('python'), '-X', 'utf8', str(ROOT/'desktop/scripts/fish/compose.py'), m], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf8') for m in ids]
    for m,j in zip(ids, jobs):
        log = j.communicate()[0]
        if j.returncode: raise SystemExit(f'{m} 合成失败\n{log[-2000:]}')


def sheet(files, out, wide=1920):
    """拼图：两列，按文件顺序"""
    w = wide//2; ims = [Image.open(f).convert('RGB') for f in files]; ims = [i.resize((w, round(i.height*w/i.width)), Image.LANCZOS) for i in ims]; h = ims[0].height; s = Image.new('RGB', (wide if len(ims)>1 else w, h*((len(ims)+1)//2)))
    for k,i in enumerate(ims): s.paste(i, (k%2*w, k//2*h))
    s.save(out, quality=93, subsampling=0); return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument('out'); ap.add_argument('--scene', default='classic'); ap.add_argument('--ids', default=''); ap.add_argument('--kinds', default=','.join(KINDS)); ap.add_argument('--views', default='final')
    ap.add_argument('--size', default='1920x1080'); ap.add_argument('--frames', type=int, default=24); ap.add_argument('--opt', default='{}'); ap.add_argument('--port', type=int, default=5195); ap.add_argument('--fmt', default='jpg'); ap.add_argument('--suffix', default=''); ap.add_argument('--js', default=''); ap.add_argument('--fish', default='', help='换掉鱼单，如 bitterling:4'); ap.add_argument('--fresh', action='store_true', help='不用常驻页面，新开一张干净的'); ap.add_argument('--make', action='store_true', help='先重新合成 --ids 里的鱼'); ap.add_argument('--sheet', action='store_true')
    ap.add_argument('--coats', default='', help='依次拍这几个个体，如 0,3'); ap.add_argument('--base', default='', help='改前目录，拼改前改后对照'); a = ap.parse_args()
    if a.make: make(a.ids.split(',') if a.ids else ap.error('--make 要配 --ids'))
    hold(); r = Run(SimpleNamespace(out=str(ROOT/'.tmp/check/fishshot'), scene=a.scene, port=a.port, size=a.size, query={'fish':a.fish} if a.fish else {}), ['fishshot'])
    with sync_playwright() as p:
        b = browser(p, r, hold.index, a.fresh); r.open(b)
        if a.js: b.dirty = True; print(r.ev(a.js))
        done = {}
        for c in a.coats.split(',') if a.coats else [None]:
            opt = json.loads(a.opt) | ({} if c is None else {'i':int(c)}); suffix = '-'.join(filter(None, (a.suffix, '' if c is None else f'c{c}')))
            done |= shoot(r, a.out, a.ids.split(',') if a.ids else None, a.kinds.split(','), a.views.split(','), a.frames, opt, a.fmt, suffix)
        b.close(not r.errors)
    if a.sheet: print(sheet([pathlib.Path(a.out)/f for f in done], pathlib.Path(a.out)/'sheet.jpg'))
    if a.base:
        pairs = [d/f for f in done if (pathlib.Path(a.base)/f).exists() for d in (pathlib.Path(a.base), pathlib.Path(a.out))]
        print(sheet(pairs, pathlib.Path(a.out)/'compare.jpg') if pairs else f'{a.base} 里没有同名的改前图')
    if log := dict.fromkeys(r.errors+r.warnings): print('\n'.join(log)[:4000])


if __name__=='__main__': sys.exit(main())
