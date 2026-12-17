"""T1.3①：只留体素 GI，以同一组表面像素的探针入射辐照度作白砂 / 黑砂 / 白砂对照。没有化妆砂的缸（悠然）改为调暗整个底床。"""
import numpy as np
from driver import lum, unpack


def judge(samples, need=3):
    return len(samples)==need>0 and all(a>b>=0 and c>b and min(a,c)-b>abs(a-c) for a,b,c in samples.values())


def check():
    return {'反弹':judge(dict.fromkeys('abc',[.2,.1,.2])),
            '仅环境光':judge(dict.fromkeys('abc',[.2]*3)),
            '缺木腹':judge(dict.fromkeys('ac',[.2,.1,.2])),
            '该有两种只拍到一种':judge(dict(a=[.2,.1,.2],b=[0,0,0]),2),
            '一种都没有':judge({},0),
            '漂移比降幅大':judge(dict.fromkeys('abc',[.2,.19,.25]))}


def run(r):
    r.pose(dict(pos=[-.55,.44,.81],tgt=[-.96,.67,0],fov=75))
    r.ev('__dt.set({direct:0,ssgi:0})')
    r.still(2)
    # 场景里压根没有的材质不判（例如荷兰草缸没有沉木、珊瑚礁没有水草）；有却没拍到，仍算不过
    has = r.ev("()=>{const k=__dt.tank.hard.list.map(e=>e.kind);return {stone:k.includes('rock'),wood:k.includes('wood'),plants:!!(__dt.def.plants?.length)}}")
    normals = r.hdr('g',1)
    xyz, ids = r.labels()
    y = xyz[...,1]
    masks = dict(stone=(ids=='rockHi') & (y<.6) & (normals[...,1]<0),
                 wood=(ids=='wood') & (normals[...,1]<-.2),
                 plants=(ids=='plant') & (y<.75))
    masks = {k:m for k,m in masks.items() if has[k]}
    samples = {k:[] for k in masks}
    for k,m in masks.items():
        r.image('bounce-'+k,255*m)
    tints, sand = [], []
    for i, black in enumerate([False,True,False]):
        tints.append(r.ev('b=>__dt.sand(b)',black))
        r.still(120)
        alb = unpack(r.ev("__dt.pixels('g',0)"),'u1')[...,:3]
        r.image('sand-'+str(i),alb)
        sand.append(float(lum((alb/255)**2)[np.isin(ids,['bed','grain'])].mean()))
        a = lum(unpack(r.ev('__dt.labels(false,true)')))
        if not np.isfinite(a).all():
            raise ValueError('探针回读存在非有限值')
        r.image('bounce-'+str(i),np.sqrt(np.maximum(a,0))*500)
        for k,m in masks.items():
            samples[k].append(float(a[m].mean()) if m.any() else 0)
    return dict(dimmed='化妆砂' if r.ev('__dt.hasSand') else '整个底床（这口缸没有化妆砂）',pixels={k:int(m.sum()) for k,m in masks.items()}, tint=tints, bedAlbedo=sand, irradiance=samples, absent=[k for k in has if not has[k]],
                passed=min(sand[0],sand[2])>sand[1] and judge(samples,sum(has.values())))
