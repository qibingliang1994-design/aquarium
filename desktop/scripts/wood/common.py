"""公共小工具：路径、贴图读写、线性 / sRGB、环绕高斯。只依赖 numpy 与 Pillow。"""
import json, pathlib, sys
import numpy as np
for _f in (sys.stdout, sys.stderr):                      # 重定向到文件时也用 UTF-8，日志不乱码
    if hasattr(_f, 'reconfigure'): _f.reconfigure(encoding='utf-8', errors='replace')
HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SRC, OUT = ROOT/'.assets-src'/'models', ROOT/'public'/'assets'/'models'
TMP = ROOT.parent/'.tmp'/'wood'/'cache'          # 中间产物，可随时删掉重跑
SHOTS = ROOT.parent/'docs'/'desktop-phase1'/'wood'
BLENDER = r'D:\Blender\blender-5.3.0-windows-x64\blender.exe'
TEX = 4096

def lin(s): s = np.asarray(s, np.float32); return np.where(s<=.04045, s/12.92, ((s+.055)/1.055)**2.4).astype(np.float32)
def srgb(l): l = np.clip(l, 0, 1); return np.where(l<=.0031308, l*12.92, 1.055*l**(1/2.4)-.055).astype(np.float32)
def lum(l): return l@np.array([.2126,.7152,.0722], np.float32)
def sstep(a, b, x): t = np.clip((x-a)/(b-a), 0, 1); return t*t*(3-2*t)
def unit(v): return v/np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)

def load(p, mode='RGB'):
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None; im = Image.open(p)
    if im.mode.startswith('I'): return np.asarray(im, np.float32)/65535
    return np.asarray(im.convert(mode), np.float32)/255
def save(a, p, q=92):
    """JPEG 一律 4:4:4：法线与 ORM 的通道互不相关，色度抽样会串色"""
    from PIL import Image
    p = pathlib.Path(p); p.parent.mkdir(parents=True, exist_ok=True)
    im = Image.fromarray(a if a.dtype==np.uint8 else (np.clip(a,0,1)*255+.5).astype(np.uint8))
    if p.suffix=='.jpg': im.save(p, quality=q, subsampling=0, optimize=True)
    else: im.save(p, quality=q, method=4)

def gauss(a, s, wrap=(True, True)):
    """可分离高斯（FFT，环绕）；wrap=False 的轴先镜像补边 @param a H×W[×C]"""
    if s<=0: return a
    out = a.astype(np.float32)
    for ax in (0, 1):
        n = out.shape[ax]
        if n==1: continue
        pad = 0 if wrap[ax] else min(n-1, int(s*4)+1)
        x = out if not pad else np.pad(out, [(pad,pad) if i==ax else (0,0) for i in range(out.ndim)], 'reflect')
        m = x.shape[ax]; f = np.fft.rfftfreq(m); g = np.exp(-2*(np.pi*f*s)**2).astype(np.float32)
        y = np.fft.irfft(np.fft.rfft(x, axis=ax)*g.reshape([-1 if i==ax else 1 for i in range(x.ndim)]), m, axis=ax).astype(np.float32)
        out = y if not pad else np.take(y, range(pad, pad+n), ax)
    return out

def bilinear(t, x, y, wrap=True):
    """按纹素坐标（像素中心在整数 + 0.5）双线性取样 @param t H×W[×C]"""
    h, w = t.shape[:2]; x = x-.5; y = y-.5; x0 = np.floor(x).astype(np.int64); y0 = np.floor(y).astype(np.int64)
    fx, fy = (x-x0).astype(np.float32), (y-y0).astype(np.float32)
    ix = (lambda i: i%w) if wrap else (lambda i: np.clip(i, 0, w-1)); iy = (lambda i: i%h) if wrap else (lambda i: np.clip(i, 0, h-1))
    f = t.reshape(h*w, -1); a, b, c, d = ix(x0), ix(x0+1), iy(y0)*w, iy(y0+1)*w; fx, fy = fx[:,None], fy[:,None]
    r = (f[c+a]*(1-fx)+f[c+b]*fx)*(1-fy)+(f[d+a]*(1-fx)+f[d+b]*fx)*fy
    return r if t.ndim==3 else r[:,0]
def jload(p): return json.loads(pathlib.Path(p).read_text(encoding='utf8'))

def pool(n=None):
    """进程池。有的发行版（如 LibreOffice 自带 Python）sys.executable 指到目录，子进程会起不来，这里补上真正的解释器"""
    import concurrent.futures as cf, multiprocessing as mp, os
    e = pathlib.Path(sys.executable)
    if not e.is_file():
        e = next((p for p in (e/'bin'/'python.exe', e/'python.exe', e/'bin'/'python3') if p.is_file()), None)
        if e is None: raise SystemExit(f'找不到解释器：{sys.executable}')
        mp.set_executable(str(e)); sys.executable = sys._base_executable = str(e)
    return cf.ProcessPoolExecutor(n or max(1, (os.cpu_count() or 4)-2), mp_context=mp.get_context('spawn'))
