"""T3.1②：仅在独立的 BaseColor 图上标注主脉，禁止按透射率或测得亮度重选。"""
import numpy as np
from driver import lum, unpack

CAM = dict(pos=[.45,.42,.2],tgt=[-.02,.62,-.6],fov=17)                          # 经典混养中后景的皇冠草大叶，背光
# 768×432 定格图上人工描点（水草落位一变就要重描）。每个截面沿法线两侧同距离取叶肉。
TRACE = [(137.2,50.8),(153.6,65.6),(169.6,81.6),(185.2,97.2),(256,170)]


def measure(samples):
    if not samples:
        return dict(passed=False)
    a,b,c = np.mean(samples,axis=0)
    ratio = 2*b/(a+c) if a+c>0 else None
    return dict(left=a,mid=b,right=c,ratio=ratio,passed=bool(b<min(a,c) and ratio<=.82))


def check():
    return {k:measure([v])['passed'] for k,v in [('遮光',[1,.82,1]),('无主脉',[1,1,1]),('偏亮',[1,.821,1])]}


def zoom(base, coords, n=5):
    """描点处放大 n 倍给人核对：粉框 = 主脉，青框 = 两侧叶肉。框只描边，框住的那一像素看得见"""
    p = np.concatenate(coords)
    x0,y0 = np.maximum(p.min(0)-30,0)
    x1,y1 = np.minimum(p.max(0)+31,[base.shape[1],base.shape[0]])
    big = base[y0:y1,x0:x1].repeat(n,0).repeat(n,1).copy()
    for pts in coords:
        for k,(x,y) in enumerate((pts-[x0,y0])*n+n//2):
            for d in (-7,-6,6,7):
                big[y-7:y+8,x+d] = big[y+d,x-7:x+8] = [255,0,255] if k==1 else [0,255,255]
    return big


def run(r):
    r.pose(CAM)
    r.still(60)
    base = unpack(r.ev("__dt.pixels('g',0)"),'u1')[...,:3]
    r.image('leaf-base',base)
    normal = r.hdr('g',1)
    _, ids = r.labels()
    coords = []
    if r.args.scene=='classic' and r.w*9==r.h*16:
        for x,y in TRACE:
            pts = np.rint(np.array([[x-6,y+6],[x,y],[x+6,y-6]])*r.w/768).astype(int)
            coords.append(pts)
    if coords:
        r.image('leaf-zoom',zoom(base,coords))
    r.still()
    a = lum(r.hdr('comp'))
    samples = []
    for pts in coords:
        x,y = pts.T
        base[y,x] = [255,0,255]
        if (ids[y,x]=='plant').all() and normal[y,x,1].mean()<0:
            samples.append(a[y,x].tolist())
    r.image('leaf-markers',base)
    data = measure(samples)
    data['passed'] &= len(samples)==len(TRACE)
    return dict(samples=samples,**data)
