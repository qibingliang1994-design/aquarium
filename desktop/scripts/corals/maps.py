"""贴图计算公用：岛内泊松求高度、金字塔补洞、sRGB 换算、存图。只依赖 numpy + Pillow"""
import numpy as np, pathlib
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
LUM = np.array([0.2126,0.7152,0.0722], np.float32)
def lin(s): s = np.asarray(s, np.float32); return np.where(s<=0.04045, s/12.92, ((s+0.055)/1.055)**2.4).astype(np.float32)
def srgb(l): l = np.clip(l,0,1); return np.where(l<=0.0031308, l*12.92, 1.055*l**(1/2.4)-0.055).astype(np.float32)
def hexlin(h): return lin(np.array([int(h[i:i+2],16)/255 for i in (1,3,5)], np.float32))
def ss(a, b, x): t = np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def mix(a, b, t): return a+(b-a)*(t[...,None] if np.ndim(t)==2 and np.ndim(a+b)!=2 else t)

def fill(x, m):
    """金字塔 push-pull：把有效像素往外推，填满整张图集（避免 mip 混进空白）"""
    x = x.astype(np.float32); one = x.ndim==2
    if one: x = x[...,None]
    P = [(x*m[...,None], m.astype(np.float32))]
    while P[-1][0].shape[0]>4:
        c, w = P[-1]; f = lambda a: a[0::2,0::2]+a[1::2,0::2]+a[0::2,1::2]+a[1::2,1::2]
        c2, w2 = f(c), f(w); s = np.maximum(w2,1e-6); k = np.minimum(w2,1)/s; P.append((c2*k[...,None], w2*k))
    c, w = P[-1]; cur = c/np.maximum(w,1e-6)[...,None]
    for c, w in P[-2::-1]:
        up = np.repeat(np.repeat(cur,2,0),2,1); cur = c+up*(1-np.minimum(w,1))[...,None]
    return cur[...,0] if one else cur

def up2(a):
    """双线性放大一倍（纹素中心对齐）"""
    for ax in (0,1):
        p = np.concatenate([np.take(a,[0],ax),a,np.take(a,[-1],ax)],ax); n = a.shape[ax]; i = np.arange(n); c = np.take(p,i+1,ax); lo = 0.75*c+0.25*np.take(p,i,ax); hi = 0.75*c+0.25*np.take(p,i+2,ax); a = np.stack([lo,hi],ax+1).reshape([n*2 if k==ax else v for k,v in enumerate(a.shape)])
    return a
def poisson(nor, isl, ell, coarse=2):
    """切线法线 → 高度（单位：纹素）。差分只在同一 UV 岛内取，跨岛断开；ell = 屏蔽长度（纹素），更长的起伏由几何量提供"""
    def level(n, I, ell, init, it):
        nz = np.maximum(n[...,2],0.25); gx = np.clip(-n[...,0]/nz,-3,3); gy = np.clip(n[...,1]/nz,-3,3)
        lx = ((I[:,1:]==I[:,:-1])&(I[:,1:]>0)).astype(np.float32); ly = ((I[1:]==I[:-1])&(I[1:]>0)).astype(np.float32)
        dx = 0.5*(gx[:,1:]+gx[:,:-1])*lx; dy = 0.5*(gy[1:]+gy[:-1])*ly; lam = 1/ell**2
        b = np.zeros_like(gx); b[:,1:] += dx; b[:,:-1] -= dx; b[1:] += dy; b[:-1] -= dy
        def A(h):
            o = lam*h; t = (h[:,1:]-h[:,:-1])*lx; o[:,1:] += t; o[:,:-1] -= t; t = (h[1:]-h[:-1])*ly; o[1:] += t; o[:-1] -= t; return o
        h = np.zeros_like(b) if init is None else init; r = b-A(h); p = r.copy(); rr = float(np.vdot(r,r))
        for _ in range(it):
            q = A(p); al = rr/(float(np.vdot(p,q))+1e-12); h += al*p; r -= al*q; r2 = float(np.vdot(r,r)); p = r+(r2/(rr+1e-12))*p; rr = r2
        return h
    init = None
    if coarse>1:
        f = lambda a: (a[0::2,0::2]+a[1::2,0::2]+a[0::2,1::2]+a[1::2,1::2])/4
        h = level(f(nor), isl[0::2,0::2], ell/2, None, 60)*2; init = np.repeat(np.repeat(h,2,0),2,1)*(isl>0)
    return level(nor, isl, ell, init, 18)

def blur(a, r):
    """小半径盒式模糊两遍"""
    for _ in range(2):
        for ax in (0,1):
            c = np.cumsum(np.concatenate([np.take(a, range(-r-1,0), ax), a, np.take(a, range(0,r), ax)], ax), ax, dtype=np.float64); n = 2*r+1
            a = ((np.take(c, range(n, c.shape[ax]), ax)-np.take(c, range(0, c.shape[ax]-n), ax))/n).astype(np.float32)
    return a
def save(a, p, q=92):
    p = pathlib.Path(p); p.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray((np.clip(a,0,1)*255+0.5).astype(np.uint8)).save(p, quality=q, subsampling=0, optimize=True)
