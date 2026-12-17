"""T1.2：水平台面、背墙受光面和背墙主体投影内分别测调光和复测。"""
import numpy as np
from driver import lum


def judge(values, audit, caustic):
    ratios = {}
    ok = audit['additive']==0 and audit['gap'] is not None and abs(audit['gap'])<1e-5
    for name, v in values.items():
        ratios[name] = [x/v[0] for x in v] if v[0]>0 else []
        # 前两项沿用旧工具误差，复测采用较严的 5 个百分点。规格只写“成比例”。
        ok &= bool(ratios[name]) and all(abs(x-y)<e for x,y,e in zip(ratios[name],[1,.5,.25,1],[.05,.06,.05,.05]))
    ok &= all(caustic[k]>0 for k in ('table','wall'))
    return dict(causticDelta=caustic,linear=values, ratios=ratios, audit=audit, passed=bool(ok and len(values)==3))


def check():
    def trial(v, gap=0, delta=.01):
        return judge(dict(table=v,wall=v,shadow=v),dict(additive=0,gap=gap),dict(table=delta,wall=delta))['passed']
    v = [1,.5,.25,1]
    return {'比例':trial(v),'常亮':trial([1]*4),'复测漂移':trial([1,.5,.25,1.1]),'悬空':trial(v,.06),'无透射焦散':trial(v,delta=0)}


def run(r):
    r.pose(dict(pos=[4,3,8],tgt=[0,.45,0],fov=42))
    r.ev('__dt.set({room:0,caustic:0})')
    r.still(3)
    direct = lum(r.hdr('lit'))
    xyz, ids = r.labels()
    x,y,z = xyz.transpose(2,0,1)
    wall = (ids=='wall') & (abs(x)<4) & (y<1.85) & (y>-.8)
    masks = dict(table=(ids=='table') & (abs(y+.02)<.0001),
                 wall=wall & (direct>0), shadow=wall & (direct==0) & (abs(x)<2.6))
    values = {k:[] for k in masks}
    for k,m in masks.items():
        r.image('spill-'+k,255*m)
    # 只取直射，锁 PCSS 样本和波场，排除仅靠间接光也能通过调光比例的情况。
    r.ev('__dt.set({caustic:1})')
    r.still(1,202)
    delta = abs(lum(r.hdr('lit'))-direct)
    cau = {k:float(delta[m].mean()) if m.any() else 0 for k,m in masks.items()}
    for power in (1,.5,.25,1):
        r.ev('x=>{__dt.set({lamp:x,caustic:1});__dt.clearGI()}',power)
        r.still(120)
        a = lum(r.hdr('comp'))
        for k,m in masks.items():
            values[k].append(float(a[m].mean()) if m.any() else 0)
    return dict(pixels={k:int(m.sum()) for k,m in masks.items()}, **judge(values,r.ev('__dt.audit()'),cau))
