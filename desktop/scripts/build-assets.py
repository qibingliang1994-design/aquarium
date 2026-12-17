"""把 .assets-src/ 的扫描原件加工成运行时资产 public/assets/。
通道约定（全部资产统一）：
  *_alb.webp   RGB = 去光 albedo（sRGB），A = 轮廓（仅 leaf）
  *_nor.webp   切线法线（OpenGL，+Y 向上），无损色度
  *_orm.webp   R = AO，G = 粗糙度，B = cavity（硬景：凹缝 0 → 凸棱 1）或 thickness（leaf：主脉厚 1 → 叶肉薄 0）
  *_hgt.webp   高度（仅 ground / veneer / wall），灰度
非金属一律 metalness = 0，不占通道。用法：python scripts/build-assets.py [资产名...]"""
import json, sys, shutil, pathlib
import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC, OUT = ROOT/'.assets-src', ROOT/'public'/'assets'
MAN = json.load(open(ROOT/'assets.manifest.json', encoding='utf8'))

def load(p, mode=None):
    im = Image.open(p)
    if im.mode.startswith('I'): return np.asarray(im, dtype=np.float32)/65535
    if mode: im = im.convert(mode)
    return np.asarray(im, dtype=np.float32)/255
def to8(a): return (np.clip(a,0,1)*255+0.5).astype(np.uint8)
def blur(a, r):
    """float 高斯近似：三次盒式滤波（环绕边界，适用平铺与 UV 图集）"""
    out = a
    for _ in range(3):
        n = 2*r+1
        for ax in (0,1):
            c = np.cumsum(np.concatenate([np.take(out, range(-r-1,0), ax), out, np.take(out, range(0,r), ax)], ax), ax, dtype=np.float64)
            hi = np.take(c, range(n, c.shape[ax]), ax); lo = np.take(c, range(0, c.shape[ax]-n), ax)
            out = ((hi-lo)/n).astype(np.float32)
    return out
def lin(s): return np.where(s<=0.04045, s/12.92, ((s+0.055)/1.055)**2.4)
def srgb(l): l=np.clip(l,0,1); return np.where(l<=0.0031308, l*12.92, 1.055*l**(1/2.4)-0.055)
def lum(l): return l@np.array([0.2126,0.7152,0.0722],dtype=np.float32)

def cavity(nor):
    """法线散度 → 凹凸度：细纹理尺度 + 中尺度叠加，0.5 为平面，按分位数归一"""
    x, y = nor[...,0]*2-1, nor[...,1]*2-1
    div = (np.roll(x,-1,1)-np.roll(x,1,1)) - (np.roll(y,-1,0)-np.roll(y,1,0))
    c = blur(div,1) + 1.6*blur(div,5)
    s = np.percentile(np.abs(c), 97)+1e-6
    return np.clip(0.5+0.5*c/s, 0, 1)

def stone_albedo(l, warm, lo, hi, tint):
    """去暖：保留明度结构，色相整体移到冷灰，按 warm 留一点原色差（铁锈、方解石）"""
    L = lum(l); p2, p98 = np.percentile(L,[2,98]); t = np.clip((L-p2)/(p98-p2),0,1)**0.85
    base = (lo+(hi-lo)*t)[...,None]*np.array(tint,dtype=np.float32)
    chroma = l/np.maximum(L[...,None],1e-3)
    return base*(1+(np.clip(chroma,0.4,1.8)-1)*warm)

def thickness(alb, disp, alpha):
    """厚度图：叶脉在高度图里是沟（或棱），在反照率里偏亮偏黄。两路高通取大，再加叶柄（窄条）"""
    L = lum(lin(alb[...,:3])); n = max(4, alb.shape[0]//180)
    hp = blur(L,2)-blur(L,n); v1 = np.clip(hp/(np.percentile(np.abs(hp[alpha>0.5]),96)+1e-6),0,1)
    v2 = 0
    if disp is not None:
        d = np.abs(blur(disp,2)-blur(disp,n*2)) * (blur(disp,2)<blur(disp,n*2))
        v2 = np.clip(d/(np.percentile(d[alpha>0.5],97)+1e-6),0,1)
    inner = blur((alpha>0.5).astype(np.float32), max(3,n//2))         # 叶柄比叶片窄得多：局部覆盖率低的地方就是柄或叶尖
    stalk = np.clip((0.72-inner)/0.3,0,1)*0.5
    return np.clip(np.maximum(v1*0.8, v2)*0.85+stalk+0.12,0,1)

def bleed(rgb, alpha, it=7):
    """把叶片颜色往轮廓外推，避免 mip 里混进黑边"""
    c, w = rgb*(alpha>0.5)[...,None], (alpha>0.5).astype(np.float32)
    for k in range(it):
        r = 2**k
        bc, bw = blur(c,r), blur(w,r); m = (w<0.5)&(bw>1e-3)
        c[m] = bc[m]/bw[m][...,None]; w[m] = 1
    return c

def save(a, p, q=92, mode=None):
    p.parent.mkdir(parents=True, exist_ok=True)
    im = Image.fromarray(to8(a) if a.dtype!=np.uint8 else a, mode)
    # WebP 有损固定 4:2:0；法线和 ORM 的通道互不相关，色度抽样会串色 → 用 JPEG 4:4:4
    if p.suffix=='.jpg': im.save(p, quality=q, subsampling=0, optimize=True)
    else: im.save(p, quality=q, method=4)

STONE = {'boulder_01':dict(warm=0.22,lo=0.035,hi=0.34,tint=(0.93,1.0,1.06)),
         'namaqualand_boulder_05':dict(warm=0.18,lo=0.035,hi=0.27,tint=(0.92,1.0,1.07)),
         'namaqualand_stones_01':dict(warm=0.55,lo=0.05,hi=0.42,tint=(0.98,1.0,1.0))}

def model(name):
    info = MAN['models'][name]; res, role = info['res'], info['role']
    d = SRC/'models'/name; t = d/'textures'; o = OUT/'models'/name; o.mkdir(parents=True, exist_ok=True)
    l = lin(load(t/f'{name}_diff_{res}.jpg','RGB')); nor = load(t/f'{name}_nor_gl_{res}.jpg','RGB'); arm = load(t/f'{name}_arm_{res}.jpg','RGB')
    if role=='leaf':
        af = [p for p in t.glob(f'{name}_alpha_{res}.*')]; a = load(af[0],'L') if af else np.ones(l.shape[:2],np.float32)
        df = [p for p in t.glob(f'{name}_disp_{res}.*')]; disp = load(df[0],'L') if df else None
        if a.ndim==3: a=a[...,0]
        third = thickness(srgb(l), disp, a); rgb = bleed(srgb(l).astype(np.float32), a)
        save(np.dstack([rgb,a]), o/'alb.webp', 92)
    else:
        if name in STONE: l = stone_albedo(l, **STONE[name])
        if role=='wood': l = l*np.array([1.02,0.93,0.82],dtype=np.float32)*1.05      # 浸水的沉木偏暖一点、整体不提亮
        l = np.clip(l, 0.02, 0.80)                                                    # T2.1 物理区间
        third = cavity(nor); save(srgb(l), o/'alb.jpg', 92)
    save(nor, o/'nor.jpg', 93); save(np.dstack([arm[...,0],arm[...,1],third]), o/'orm.jpg', 90)
    g = json.load(open(d/f'{name}.gltf')); shutil.copy(d/f'{name}.bin', o/f'{name}.bin')
    for k in ('images','textures','samplers'): g.pop(k,None)
    for m in g['materials']: m.pop('normalTexture',None); m.pop('occlusionTexture',None); m['pbrMetallicRoughness']={}
    json.dump(g, open(o/f'{name}.gltf','w'))
    print(name, role, l.shape[:2], 'albedo 线性 p1..p99 %.3f..%.3f'%tuple(np.percentile(lum(l),[1,99])))

def tiling(name):
    info = MAN['textures'][name]; res = info['res']; t = SRC/'textures'/name; o = OUT/'textures'/name
    l = lin(load(t/f'{name}_diff_{res}.jpg','RGB')); arm = load(t/f'{name}_arm_{res}.jpg','RGB'); nor = load(t/f'{name}_nor_gl_{res}.jpg','RGB')
    h = load(next(t.glob(f'{name}_disp_{res}.*')),'L')
    save(srgb(np.clip(l,0.02,0.8)), o/'alb.jpg', 92); save(nor, o/'nor.jpg', 93); save(np.dstack([arm[...,0],arm[...,1],cavity(nor)]), o/'orm.jpg', 90)
    lo, hi = np.percentile(h,[0.2,99.8]); save(np.clip((h-lo)/(hi-lo),0,1), o/'hgt.jpg', 92)
    print(name, 'ground', l.shape[:2], 'rough std %.3f'%arm[...,1].std())

want = sys.argv[1:]
for n in MAN['models']:
    if not want or n in want: model(n)
for n in MAN['textures']:
    if not want or n in want: tiling(n)
for n,i in MAN['hdris'].items():
    if not want or n in want:
        (OUT/'hdris').mkdir(parents=True, exist_ok=True); shutil.copy(SRC/'hdris'/f"{n}_{i['res']}.hdr", OUT/'hdris'/f'{n}.hdr')
