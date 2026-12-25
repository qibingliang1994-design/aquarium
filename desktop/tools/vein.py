"""T3.1②：仅在独立的 BaseColor 图上标注主脉，禁止按透射率或测得亮度重选。"""
import numpy as np
from driver import lum, unpack

# 每口缸一片叶子。描点在 768×432 定格图上人工标（水草落位一变就要重描），落在主脉亮带（皇冠草是暗红中线）的中心，
# 每个截面沿主脉法线两侧同距离 off 取叶肉，避开侧脉。
# 没种阔叶草的缸（石组、苔石山、海水）不测
LEAF = dict(
    classic=dict(name='皇冠草',cam=dict(pos=[.45,.42,.2],tgt=[-.02,.62,-.6],fov=17),off=(-6,6),
                 trace=[(137.2,50.8),(153.6,65.6),(169.6,81.6),(185.2,97.2),(256,170)]),
    # 株位变动后原来的左样本落在邻株。沿底色图中间露出的那片叶子描主脉，法向两侧各 35 像素（1920 宽）。
    planted=dict(name='皇冠草',cam=dict(pos=[1.0,.429,.716],tgt=[1.259,.609,-.187],fov=15),off=(-12.8,5.6),
                 trace=[(392.8,109.2),(400.8,126.4),(414,156.4),(426,184),(433.2,199.6)]),
    garden=dict(name='铁皇冠',cam=dict(pos=[-1.42,.338,.78],tgt=[-1.206,.397,.198],fov=15),off=(-8.4,1.6),
                trace=[(350.4,50.1),(363.7,110.1),(373.9,154.9),(380.6,200.2),(386.4,245)]),
    pond=dict(name='铁皇冠',cam=dict(pos=[-1.26,.241,.78],tgt=[-.926,.309,.438],fov=19),off=(-8.4,1.2),
              trace=[(588.6,67.5),(597.7,120),(603.9,159.8),(607.7,192.5),(612,222.4)]),
    ashy=dict(name='铁皇冠',cam=dict(pos=[-1.68,.561,.376],tgt=[-1.332,.68,-.373],fov=13),off=(-7.2,-4.5),
              trace=[(149.1,221.7),(139.9,235.3),(129.4,250.1),(117.3,268.6),(103.3,290.6)]),
    yururi=dict(name='铁皇冠',cam=dict(pos=[.82,.434,.78],tgt=[1.066,.52,.28],fov=15),off=(-7.6,3.7),
                trace=[(329.3,107.3),(356.5,157),(371.5,188),(387.9,224.8),(398.6,254.2)]),
)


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
    leaf = LEAF.get(r.args.scene)
    if not leaf:
        return dict(skipped='这口缸没有阔叶草',passed=True)
    r.pose(leaf['cam'])
    r.still(60)
    base = unpack(r.ev("__dt.pixels('g',0)"),'u1')[...,:3]
    r.image('leaf-base',base)
    normal = r.hdr('g',1)
    _, ids = r.labels()
    coords = []
    if r.w*9==r.h*16:
        dx,dy = leaf['off']
        for x,y in leaf['trace']:
            pts = np.rint(np.array([[x+dx,y+dy],[x,y],[x-dx,y-dy]])*r.w/768).astype(int)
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
    data['passed'] &= len(samples)==len(leaf['trace'])
    return dict(leaf=leaf['name'],samples=samples,**data)
