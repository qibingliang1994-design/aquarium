"""审片图：每种渲染逆光 / 顺光 / 成片 / 近景 / 透光近景，拼成单种图与九种总览，另出高模与 LOD 的成片对照。产物 docs/desktop-phase1/plants/
用法：python review.py [名...] [--sheet]   （--sheet：只重拼，不渲染）。Blender 路径可用环境变量 BLENDER 覆盖"""
import json, os, pathlib, subprocess, sys
from PIL import Image, ImageDraw, ImageFont
HERE = pathlib.Path(__file__).resolve().parent; sys.path.insert(0, str(HERE))
from rectify import TMP
from species import SPECIES
ROOT, OUT, RAW = HERE.parents[2], HERE.parents[2]/'docs'/'desktop-phase1'/'plants', TMP/'review'
BLENDER = os.environ.get('BLENDER', r'D:\Blender\blender-5.3.0-windows-x64\blender.exe'); ASSETS = ROOT/'desktop'/'public'/'assets'/'models'
TAGS = (('back','逆光（变体 4–7）'), ('front','顺光（变体 0–3）'), ('mass','成片'), ('macro','近景'), ('glow','透光近景'))

def render(name, tags, mode, out, spp):
    out.mkdir(parents=True, exist_ok=True); r = subprocess.run([BLENDER,'-b','--factory-startup','-P',str(HERE/'render_bl.py'),'--',str(ASSETS),name,str(out),tags,mode,str(spp)], capture_output=True, text=True, encoding='utf8', errors='replace')
    miss = [t for t in tags.split(',') if not (out/f'{name}_{t}.jpg').is_file()]
    if r.returncode or miss or 'Traceback' in r.stdout+r.stderr: raise SystemExit(f'{name} 渲染失败 {miss}\n'+(r.stdout+r.stderr)[-1500:])
    print('渲染', name, mode, flush=True)
def font(s):
    for f in ('msyh.ttc','simhei.ttf'):
        p = pathlib.Path(os.environ.get('WINDIR','C:/Windows'))/'Fonts'/f
        if p.is_file(): return ImageFont.truetype(str(p), s)
    return ImageFont.load_default()
def grid(rows, size, path, q):
    """rows: [[(图, 字)]]"""
    w, h = size; S = Image.new('RGB', (w*len(rows[0]), h*len(rows))); d = ImageDraw.Draw(S); f = font(max(13,h//24))
    for j, r in enumerate(rows):
        for i, (p, t) in enumerate(r): S.paste(Image.open(p).resize((w,h), Image.LANCZOS), (i*w,j*h)); d.text((i*w+10,j*h+8), t, fill='white', font=f, stroke_width=2, stroke_fill='black')
    S.save(path, quality=q, optimize=True, progressive=True); print(path.name, S.size, f'{path.stat().st_size/1e6:.2f} MB')

def main():
    names = [a if a.startswith('plant_') else 'plant_'+a for a in sys.argv[1:] if not a.startswith('--')] or list(SPECIES); OUT.mkdir(parents=True, exist_ok=True)
    if '--sheet' not in sys.argv:
        for n in names: render(n, 'back,front,mass,macro,glow', 'hi', RAW/'hi', 128); render(n, 'mass', 'lod', RAW/'lod', 64)
    info = lambda n: json.loads((ASSETS/n/f'{n}.json').read_text(encoding='utf8')); zh = lambda n: f"{n[6:]} {SPECIES[n]['zh']}"
    for n in names: p = lambda t: RAW/'hi'/f'{n}_{t}.jpg'; grid([[(p(a), (f'{zh(n)} · ' if a=='back' else '')+b) for a, b in TAGS[:3]], [(p('glow'), '透光近景'), (p('macro'), '近景'), (RAW/'lod'/f'{n}_mass.jpg', 'LOD 成片')]], (640,480), OUT/f'{n}.jpg', 84)
    done = [n for n in SPECIES if (RAW/'hi'/f'{n}_mass.jpg').is_file()]
    grid([[(RAW/'hi'/f'{n}_{t}.jpg', (zh(n)+' · ' if i==0 else '')+b) for i, (t, b) in enumerate(TAGS[:3])] for n in done], (560,420), OUT/'overview.jpg', 82)
    tri = lambda n, k: '{}–{} 面'.format(*(f(m[k] for m in info(n)['meshes']) for f in (min,max)))
    grid([[(RAW/m/f'{n}_mass.jpg', f'{n[6:]} {l} {tri(n,k)}') for n in done[j:j+2] for m, l, k in (('hi','高模','tris'),('lod','LOD','lod_tris'))] for j in range(0,len(done),2)], (440,330), OUT/'lod.jpg', 78)
if __name__=='__main__': main()
