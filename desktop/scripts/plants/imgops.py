"""数组与图像小工具（只依赖 numpy / Pillow）"""
import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None

def load(p, mode=None):
    im = Image.open(p)
    if im.mode.startswith('I'): return np.asarray(im, np.float32)/65535
    return np.asarray(im.convert(mode) if mode else im, np.float32)/255
def lin(s): return np.where(s<=0.04045, s/12.92, ((s+0.055)/1.055)**2.4).astype(np.float32)
def srgb(l): l = np.clip(l,0,1); return np.where(l<=0.0031308, l*12.92, 1.055*l**(1/2.4)-0.055).astype(np.float32)
def lum(l): return l@np.array([0.2126,0.7152,0.0722], np.float32)
def smooth(a, b, x): t = np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)

def box(a, r, ax):
    if r<1: return a
    a = np.moveaxis(a, ax, 0); n = a.shape[0]; i = np.arange(-r-1, n+r)
    c = np.cumsum(a[np.clip(i,0,n-1)], 0, dtype=np.float64)
    return np.moveaxis(((c[2*r+1:]-c[:-2*r-1])/(2*r+1)).astype(np.float32), 0, ax)
def blur(a, ry, rx=None):
    """三次盒式 ≈ 高斯，边界取端值"""
    rx = ry if rx is None else rx
    for _ in range(3): a = box(box(a, int(ry), 0), int(rx), 1)
    return a
def smooth1(a, r):
    for _ in range(3): a = box(a, r, 0)
    return a
def runmin(a, r): return np.min([np.roll(np.pad(a, r, mode='edge'), k)[r:-r] for k in range(-r, r+1)], 0)

def bilinear(a, x, y):
    """像素坐标采样（像素中心 = 整数 + 0.5）"""
    h, w = a.shape[:2]; x = np.clip(x-0.5, 0, w-1.001); y = np.clip(y-0.5, 0, h-1.001)
    i, j = x.astype(np.int32), y.astype(np.int32); fx, fy = (x-i).astype(np.float32), (y-j).astype(np.float32)
    if a.ndim==3: fx, fy = fx[...,None], fy[...,None]
    return (a[j,i]*(1-fx)+a[j,i+1]*fx)*(1-fy)+(a[j+1,i]*(1-fx)+a[j+1,i+1]*fx)*fy

def to8(a): return (np.clip(a,0,1)*255+0.5).astype(np.uint8)
def save(a, p, q=92):
    """WebP 有损固定 4:2:0；法线与 ORM 通道互不相关，存 JPEG 4:4:4"""
    im = Image.fromarray(to8(a))
    if p.suffix=='.jpg': im.save(p, quality=q, subsampling=0, optimize=True)
    else: im.save(p, quality=q, method=4, exact=True)
def noise1(n, k, rng):
    """[-1,1] 平滑一维噪声，k 个控制点"""
    p = rng.uniform(-1,1,k+3); t = np.linspace(0,k,n); i = t.astype(int); f = t-i; f = f*f*(3-2*f)
    return p[i]*(1-f)+p[i+1]*f
