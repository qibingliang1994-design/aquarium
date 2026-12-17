"""苔藓平铺底层 moss_base：合成四张通道图，核对首尾可接。一块 = 40 mm（约 0.154 单位）。用法：python moss_base.py"""
import numpy as np
from common import OUT, TMP, gauss, lum, save, srgb, unit
def main():
    z = np.load(TMP/'moss_base.npz'); D = OUT/'moss_base'; a = z['alb']; h = z['hgt'][...,0]; h = np.clip(h/np.percentile(h,99.7), 0, 1); ao = np.clip(z['ao'][...,0], 0, 1); n = z['nor'].copy(); n[...,2] = np.maximum(abs(n[...,2]), .25); n = unit(n)
    c = a*(.45+.55*ao)[...,None]*(.72+.5*h)[...,None]; L = np.maximum(lum(c), 1e-5); c = np.clip(c*np.maximum(.036/L,1)[...,None], .006, .6); th = np.clip(.75-.6*h, 0, 1)
    save(srgb(c), D/'alb.jpg', 92); save(n*.5+.5, D/'nor.jpg', 93); save(np.dstack([.2+.8*ao, np.clip(z['orm'][...,1], .4, .95), th]), D/'orm.jpg', 91); save(h, D/'hgt.jpg', 92)
    e = lambda x: abs(x[:,0]-x[:,-1]).mean()/max(abs(np.diff(x,axis=1)).mean(),1e-9); f = lambda x: abs(x[0]-x[-1]).mean()/max(abs(np.diff(x,axis=0)).mean(),1e-9)
    print(f'moss_base 反照率均值 {c.mean((0,1)).round(3)}；接边跳变 / 内部相邻差 左右 {e(lum(c)):.2f} 上下 {f(lum(c)):.2f}（≈1 为无缝）')
if __name__=='__main__': main()
