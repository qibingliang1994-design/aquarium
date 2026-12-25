"""鱼机位取图（鱼类规格 4.1）：python -X utf8 tools/fishshot.py <输出目录> --scene classic [--ids tetra,cory] [--kinds side,front,backlit,glass] [--views final,albedo] [--opt '{"i":1}']
把一条鱼定住，其余藏起来；相机由鱼的体长自动算。另有 mouth、belly、top、tail 四个细部机位。文件名 <鱼种>-<机位>[-<通道>].jpg
改鱼的一轮：--make 先按最新参数重新合成 --ids 里的鱼（只跑 compose.py，模型与烘焙没变时用），--sheet 把这次的图拼成一张 sheet.jpg
改前改后：--coats 0,3 依次拍这几个个体（序号即花色），--base <改前目录> 按同名图拼成 compare.jpg，左改前右改后
对实拍：--ref 头部特写.jpg … 把实拍拼在 compare.jpg（没给 --base 就是 sheet.jpg）最下面一行
看闪不闪：--sway 另把鱼定在正常大小、每帧慢转 0.2°，收 24 帧。给了 --base 就比改动处的帧间跳动，并把连续六帧拼成 sway-*.jpg。只供迭代时看，不顶替 check.py flicker"""
import argparse, json, pathlib, shutil, subprocess, sys
import numpy as np
from types import SimpleNamespace
from PIL import Image
from playwright.sync_api import sync_playwright
from colorstats import compare_images
from driver import ROOT, Run
from live import browser
from slot import hold
from smoke import with_refs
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


def sway(r, out, id, opt, name, n=24):
    """定住一条鱼慢慢转，收 n 帧灰度存成 npz。直接改 pin 里的 yaw，上一帧姿态照实写，运动向量才对"""
    fill = opt.get('fill', .3); r.ev("([id,o])=>{ window.__sway = __dt.fishShot('side',id,o).pin }", [id, {'fill':fill, 'yaw':-.08, **opt, 'go':[0,0,0], 'beat':0}]); frames = []
    for k in range(20+n):
        r.ev('()=>{ __sway.yaw += .0035; __dt.step(1) }')
        if k>=20: frames.append(np.asarray(Image.fromarray(r.screen()).convert('L')))
    h, w = frames[0].shape; x = min(w, int(w*fill*1.2))//2; y = min(h//2, x); f = out/f'sway-{name}.npz'
    np.savez_compressed(f, f=np.stack(frames)[:, h//2-y:h//2+y, w//2-x:w//2+x]); r.ev('__dt.pin(null)'); return f


def jitter(a, b):
    """两组同机位连续帧 → (改动处掩码, 改前跳动 P95, 改后跳动 P95)。跳动 = 二阶差分，匀速转动带来的平滑变化会抵消"""
    a, b = a.astype('i2'), b.astype('i2'); m = (np.abs(a-b)>3).mean(0)>.3
    return (m, *(float(np.percentile(np.abs(v[:-2]-2*v[1:-1]+v[2:])[:,m], 95)) if m.any() else 0. for v in (a,b)))


def swaydiff(old, new):
    a, b = (np.load(f)['f'] for f in (old, new))
    if a.shape!=b.shape: return f'{new.stem} 与改前尺寸不同，无法对比'
    m, x, y = jitter(a, b)
    if m.sum()<50: return f'{new.stem} 与改前几乎相同（改动 {m.sum()} 像素）'
    ys, xs = np.nonzero(m); cy, cx = int(np.median(ys)), int(np.median(xs)); s = max(24, int(min(np.percentile(np.abs(ys-cy),95), 160))); cy, cx = (int(np.clip(c, s, max(s, k-s))) for c,k in zip((cy,cx), m.shape))
    pic = np.vstack([np.hstack([np.asarray(Image.fromarray(v[k, cy-s:cy+s, cx-s:cx+s]).resize((320,320), Image.LANCZOS)) for k in range(9,15)]) for v in (a,b)]); f = new.with_suffix('.jpg'); Image.fromarray(pic).save(f, quality=93)
    return f'{new.stem} 改动处帧间跳动 P95：改前 {x:.0f} → 改后 {y:.0f}（{m.sum()} 像素，上改前下改后见 {f}）'


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument('out'); ap.add_argument('--scene', default='classic'); ap.add_argument('--ids', default=''); ap.add_argument('--kinds', default=','.join(KINDS)); ap.add_argument('--views', default='final')
    ap.add_argument('--size', default='1920x1080'); ap.add_argument('--frames', type=int, default=24); ap.add_argument('--opt', default='{}'); ap.add_argument('--port', type=int, default=5195); ap.add_argument('--fmt', default='jpg'); ap.add_argument('--suffix', default=''); ap.add_argument('--js', default=''); ap.add_argument('--fish', default='', help='换掉鱼单，如 bitterling:4'); ap.add_argument('--fresh', action='store_true', help='不用常驻页面，新开一张干净的'); ap.add_argument('--make', action='store_true', help='先重新合成 --ids 里的鱼'); ap.add_argument('--sheet', action='store_true')
    ap.add_argument('--coats', default='', help='依次拍这几个个体，如 0,3'); ap.add_argument('--base', default='', help='改前目录，拼改前改后对照')
    ap.add_argument('--ref', nargs='+', default=[], help='实拍特写，拼在对照图最下面一行'); ap.add_argument('--color-diff', action='store_true', help='与首张 --ref 输出数值色差对照并写入 color-diff.json'); ap.add_argument('--sway', action='store_true', help='另收一段慢转，和 --base 比帧间跳动'); a = ap.parse_args()
    if missing := [f for f in a.ref if not pathlib.Path(f).is_file()]: ap.error('找不到参照图：'+'、'.join(missing))
    if a.make: make(a.ids.split(',') if a.ids else ap.error('--make 要配 --ids'))
    hold(); r = Run(SimpleNamespace(out=str(ROOT/'.tmp/check/fishshot'), scene=a.scene, port=a.port, size=a.size, query={'fish':a.fish} if a.fish else {}), ['fishshot'])
    with sync_playwright() as p:
        b = browser(p, r, hold.index, a.fresh); r.open(b)
        if a.js: b.dirty = True; print(r.ev(a.js))
        done = {}; swings = []
        for c in a.coats.split(',') if a.coats else [None]:
            opt = json.loads(a.opt) | ({} if c is None else {'i':int(c)}); suffix = '-'.join(filter(None, (a.suffix, '' if c is None else f'c{c}')))
            done |= shoot(r, a.out, a.ids.split(',') if a.ids else None, a.kinds.split(','), a.views.split(','), a.frames, opt, a.fmt, suffix)
            if a.sway: swings += [sway(r, pathlib.Path(a.out), id, opt, '-'.join(filter(None, (id, suffix)))) for id in (a.ids.split(',') if a.ids else [f['id'] for f in r.ev('__dt.fishIds()')])]
        b.close(not r.errors)
    out, base = pathlib.Path(a.out), pathlib.Path(a.base); pic = None
    if a.sheet or a.ref and not a.base: pic = sheet([out/f for f in done], out/'sheet.jpg'); print(pic)
    if a.base:
        pairs = [d/f for f in done if (base/f).exists() for d in (base, out)]; pic = sheet(pairs, out/'compare.jpg') if pairs else pic
        print(out/'compare.jpg' if pairs else f'{a.base} 里没有同名的改前图')
        for f in swings: print(swaydiff(base/f.name, f) if (base/f.name).exists() else f'{a.base} 里没有 {f.name}，改前也要加 --sway 拍一次')
    if a.ref and pic: Image.fromarray(with_refs(np.asarray(Image.open(pic).convert('RGB')), a.ref)).save(pic, quality=93, subsampling=0)
    if a.color_diff and a.ref:
        diffs = {}
        for name in done:
            diffs[name] = compare_images(out/name, a.ref[0])
            print(f'[色差 {name}] {diffs[name]["summary"]}')
        (out/'color-diff.json').write_text(json.dumps(diffs, ensure_ascii=False, indent=2), encoding='utf8')
    if log := dict.fromkeys(r.errors+r.warnings): print('\n'.join(log)[:4000])


if __name__=='__main__': sys.exit(main())
