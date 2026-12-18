"""扫描鱼加工的公共部分（Blender 与普通 Python 都能导入，只依赖 numpy）。
坐标：x 向前（吻端为正）、y 向左右、z 向上，全长归一（吻端 x = +0.5，尾尖 x = −0.5）；写 glTF 时换成 (x, z, −y)"""
import json, sys
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import numpy as np

HERE = Path(__file__).resolve().parent; DESK = HERE.parents[1]; RAW = DESK/'.assets-src'/'fish'; TMP = DESK.parent/'.tmp'/'fish'; OUT = DESK/'public'/'assets'/'models'
sys.path.append(str(DESK.parent/'.tmp'/'stones'/'lib'))                                              # 本机的 cv2 装在这里（同 tools/flicker.py）
try: import cv2                                                                                     # 只为提速：没有就走 numpy 写法，结果只差双精度舍入
except ImportError: cv2 = None
PART = dict(body=0, dorsal=1, anal=2, caudal=3, pectoral=4, pelvic=5, eye=6)


def argv():
    a = sys.argv; return a[a.index('--')+1:] if '--' in a else a[1:]


def cfg(name): return json.loads((HERE/'species'/f'{name}.json').read_text('utf8'))


def blur(a, sig, axis, wrap=False):
    """一维高斯，wrap 用于绕身一圈的方向"""
    r = max(1, int(np.ceil(sig*3))); k = np.exp(-0.5*(np.arange(-r, r+1)/max(sig, 1e-6))**2); k /= k.sum()
    p = [(0, 0)]*a.ndim; p[axis] = (r, r); b = np.pad(a, p, mode='wrap' if wrap else 'edge'); out = np.zeros_like(a, dtype=float)
    for i, w in enumerate(k): out += w*np.take(b, range(i, i+a.shape[axis]), axis=axis)
    return out


def box(a, r):
    """方窗均值（半径 r），边缘按边值延伸"""
    if cv2 is not None and a.ndim==2 and min(a.shape)>1: return cv2.blur(np.ascontiguousarray(a, np.float32 if a.dtype==np.float32 else np.float64), (2*r+1, 2*r+1), borderType=cv2.BORDER_REPLICATE)
    for ax in (0, 1):
        p = [(0, 0)]*a.ndim; p[ax] = (r+1, r); c = np.cumsum(np.pad(a, p, mode='edge').astype(np.float64), axis=ax); n = a.shape[ax]; a = (np.take(c, range(2*r+1, 2*r+1+n), axis=ax)-np.take(c, range(0, n), axis=ax))/(2*r+1)
    return a


def gauss(a, sig):
    """大半径近似高斯：三次方窗"""
    r = max(1, int(round(np.sqrt(sig*sig*12/3+1)/2-0.5))); return box(box(box(a, r), r), r)


def fill(a, ok, wrap=False):
    """把 ok 为假的格子用金字塔推拉插值补上。a: (h, w[, c])"""
    a = np.asarray(a); a = a if a.dtype==np.float32 else a.astype(float); one = a.ndim==2; a = a[..., None] if one else a; w = ok.astype(a.dtype)[..., None]
    def go(c, w):
        h, n = c.shape[:2]
        if h<=2 and n<=2: return c
        H, W = (h+1)//2, (n+1)//2; pc = np.zeros((H*2, W*2, c.shape[2]), c.dtype); pw = np.zeros((H*2, W*2, 1), c.dtype); pc[:h, :n] = c*w; pw[:h, :n] = w
        if n%2: pc[:h, n] = pc[:h, n-1]; pw[:h, n] = pw[:h, n-1]
        if h%2: pc[h] = pc[h-1]; pw[h] = pw[h-1]
        s = pw.reshape(H, 2, W, 2, 1).sum((1, 3)); m = pc.reshape(H, 2, W, 2, -1).sum((1, 3))/np.maximum(s, 1e-9); lo = go(m, np.minimum(s, 1.0)*(s>0))
        y = np.clip((np.arange(h)+0.5)/2-0.5, 0, H-1); x = (np.arange(n)+0.5)/2-0.5; y0 = np.floor(y).astype(int); y1 = np.minimum(y0+1, H-1); fy = (y-y0)[:, None, None]
        x0 = np.floor(x).astype(int); fx = (x-x0)[None, :, None]; x1 = x0+1; x0, x1 = (x0%W, x1%W) if wrap else (np.clip(x0, 0, W-1), np.clip(x1, 0, W-1))
        j, i = np.nonzero(w[..., 0]<1); fx = fx[0, i].astype(c.dtype); fy = fy[j, 0].astype(c.dtype); j0, j1, i0, i1, k = y0[j], y1[j], x0[i], x1[i], w[j, i]          # 只插值要补的格子
        up = (lo[j0, i0]*(1-fx)+lo[j0, i1]*fx)*(1-fy)+(lo[j1, i0]*(1-fx)+lo[j1, i1]*fx)*fy; out = c*w; out[j, i] += up*(1-k); return out
    r = go(np.where(ok[..., None], a, 0), w); return r[..., 0] if one else r


def morph(m, r, grow=True):
    """圆形膨胀 / 腐蚀（半径 r 像素），用距离的方窗近似：反复 3×3 十字与方形交替"""
    if cv2 is not None and r>0:
        q = np.ascontiguousarray(m, np.uint8); f = cv2.dilate if grow else cv2.erode; K = [cv2.getStructuringElement(k, (3, 3)) for k in (cv2.MORPH_CROSS, cv2.MORPH_RECT)]
        for i in range(r): q = f(q, K[i%2], borderType=cv2.BORDER_REPLICATE)
        return q.astype(bool)
    m = m.copy()
    for i in range(r):
        p = np.pad(m, 1, mode='edge'); n = [p[1:-1, 1:-1], p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]]+([p[:-2, :-2], p[2:, 2:], p[:-2, 2:], p[2:, :-2]] if i%2 else [])
        m = np.logical_or.reduce(n) if grow else np.logical_and.reduce(n)
    return m


pool = ThreadPoolExecutor(8)
def sample(img, u, v):
    """双线性取样，u v 为像素坐标（像素中心在 .5）。按行切块并行：取数时 numpy 会放开全局锁"""
    u, v = np.broadcast_arrays(u, v); h, w = img.shape[:2]; flat = img.reshape(h*w, -1); c = flat.shape[1]; out = np.empty((u.size, c), np.float32 if img.dtype==np.float32 else np.float64); U, V = u.reshape(-1), v.reshape(-1)
    def part(k):
        x = np.clip(U[k].astype(float)-0.5, 0, w-1.001); y = np.clip(V[k].astype(float)-0.5, 0, h-1.001); i = x.astype(np.intp); j = y.astype(np.intp); a = (x-i)[:, None].astype(out.dtype); b = (y-j)[:, None].astype(out.dtype); o = j*w+i; t = lambda d: flat.take(o+d, 0)
        out[k] = (t(0)*(1-a)+t(1)*a)*(1-b)+(t(w)*(1-a)+t(w+1)*a)*b
    cut = [slice(k, k+65536) for k in range(0, U.size, 65536)]; list(pool.map(part, cut)) if len(cut)>1 else [part(k) for k in cut]
    return out.reshape(u.shape+img.shape[2:])


def grain(a, ang, L, step=1.5):
    """沿每个像素自己的方向 ang 抹 ±L 像素：鳍条连成线，别的方向上的噪点抹掉"""
    h, w = a.shape[:2]; J, I = np.meshgrid(np.arange(w)+0.5, np.arange(h)+0.5); c, s = np.cos(ang), np.sin(ang); out, W = 0*a, 0
    for d in np.arange(-L, L+1e-6, step): k = np.exp(-2*(d/L)**2); out = out+k*sample(a, J+d*c, I+d*s); W += k
    return out/W
def fin_rays(l, mask):
    """由亮度图找鳍条：结构张量求出每处的走向，顺着走向抹匀，再按局部反差归一。返回（鳍条强度 0..1，走向）"""
    hp = np.clip(l/np.maximum(gauss(l, 8), 4e-3)-1, -0.8, 0.8)*mask; gy, gx = np.gradient(gauss(hp, 1.2)); xx, yy, xy = (gauss(q, 8) for q in (gx*gx, gy*gy, gx*gy)); t = xx+yy+1e-6; co = ((xx-yy)**2+4*xy*xy)/t**2; ang = 0.5*np.arctan2(gauss(2*xy/t*co, 26), gauss((xx-yy)/t*co, 26))+np.pi/2          # 走向乱的地方（鳍根的鳞、反光）说了不算，跟着周围走
    line = grain(hp-gauss(hp, 5), ang, 12); std = np.sqrt(np.maximum(gauss(line*line*mask, 14), 0)/np.maximum(gauss(mask.astype(float), 14), 1e-3)); line = line/np.maximum(std, 0.35*np.sqrt((line*line*mask).sum()/max(mask.sum(), 1))+1e-9); return np.clip(0.30+0.30*line, 0, 1), ang


lin = lambda c: np.where(c<=0.04045, c/12.92, ((np.maximum(c, 0)+0.055)/1.055)**2.4)
enc = lambda c: np.where(c<=0.0031308, c*12.92, 1.055*np.maximum(c, 1e-9)**(1/2.4)-0.055)
lum = lambda c: c[..., :3]@np.array([0.2126, 0.7152, 0.0722])
