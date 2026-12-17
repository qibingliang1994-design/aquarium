"""审片图：每件 整体 / 分叉近景 / 端头近景 / 带苔藓，拼成单件条图与总览。用法：python review.py [件名...]"""
import os, subprocess, sys
from PIL import Image, ImageDraw
from common import BLENDER, HERE, SHOTS, TMP
V = dict(wood_classic_main=['0,.12,.74,0,.19,0', '.2,.2,.22,-.14,.12,.03', '.6,.25,.20,.04,.04,.12', '.1,.2,.17,.21,.33,0'],
         wood_root_spider=['0,.12,.56,0,.15,0', '.2,.28,.15,0,.07,.02', '.3,.1,.17,.12,.21,0', '2.6,.35,.5,0,.14,0'],
         wood_branch_set=['0,.25,.86,.28,.10,0', '0,.3,.13,.24,.085,0', '-.4,.3,.10,.01,.17,0', '0,.2,.17,.50,.32,0'],
         wood_fallen=['0,.15,.66,0,.04,0', '-.6,.35,.19,-.22,.045,0', '.8,.2,.17,.26,.035,0', '3.1,.3,.64,0,.04,0'])
MOSS = dict(wood_classic_main=['0,.15,.74,0,.19,0', '0,.5,.16,-.10,.20,.02'], wood_root_spider=['0,.15,.56,0,.15,0', '.2,.45,.15,0,.07,.02'], wood_branch_set=['0,.25,.86,.28,.10,0', '0,.6,.13,.24,.09,0'], wood_fallen=['0,.2,.66,0,.04,0', '-.3,.6,.17,-.12,.06,0'])
def shot(name, pre, views, size='1200x800', spp=72):
    r = subprocess.run([os.environ.get('BLENDER', BLENDER), '-b', '--factory-startup', '--python-exit-code', '1', '-P', str(HERE/'render_bl.py'), '--', name, str(TMP/pre), size, str(spp), *views], capture_output=True, text=True, encoding='utf8', errors='replace')
    if r.returncode: sys.exit(r.stdout[-1500:]+r.stderr[-1500:])
    return [Image.open(TMP/f'{pre}_{i}.jpg') for i in range(len(views))]
def sheet(ims, cols, label):
    w, h = ims[0].size; s = Image.new('RGB', (w*cols, h*((len(ims)+cols-1)//cols)))
    for i, im in enumerate(ims): s.paste(im, (i%cols*w, i//cols*h))
    ImageDraw.Draw(s).text((14,10), label, fill='white'); return s
def main():
    SHOTS.mkdir(parents=True, exist_ok=True); want = sys.argv[1:]; tops = []
    for n in V:
        if want and n not in want: continue
        s = sheet(shot(n, f'rv_{n}', V[n])+shot('@'+n, f'rm_{n}', MOSS[n]), 2, n); s.resize((1800, s.height*1800//s.width), Image.LANCZOS).save(SHOTS/f'{n}.jpg', quality=84); tops.append(s.crop((0,0,2400,800))); tops.append(s.crop((0,1600,2400,2400)))
    if want: return
    m = shot('moss_tuft', 'rv_moss', [f'0,.75,.034,{i*.04},.004,0' for i in range(8)], '600x450'); s = sheet(m, 4, 'moss_tuft a..h'); s.save(SHOTS/'moss_tuft.jpg', quality=85)
    W = Image.new('RGB', (2400, 400*len(tops)//2)); 
    for i, t in enumerate(tops): W.paste(t.resize((1200,400), Image.LANCZOS), (i%2*1200, i//2*400))
    W.save(SHOTS/'overview.jpg', quality=84); t = sum(f.stat().st_size for f in SHOTS.iterdir())/1e6; print(f'审片图 {t:.1f} MB → {SHOTS}')
    if t>6: sys.exit('审片图超过 6 MB')
if __name__=='__main__': main()
