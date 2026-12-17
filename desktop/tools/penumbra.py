"""T1.3③：只开中灯。白板除以无杆参考消除照度梯度，在两投影中心两侧量 10–90%。"""
import numpy as np
from driver import lum


def measure(profile, x, centres):
    widths = []
    for c in centres:
        s = profile[abs(x-c)<.30]
        if len(s)<10 or not np.isfinite(s).all() or s[len(s)//2]>.5:
            return []
        for row in (s[:len(s)//2][::-1],s[len(s)//2:]):
            if row.max()<.9 or row.min()>.1:
                return []
            edges = [np.flatnonzero(row>=q)[0] for q in (.1,.9)]
            widths.append(int(edges[1]-edges[0]))
    return widths


def judge(w):
    return len(w)==4 and min(w[2:])>3*max(w[:2])


def check():
    x = np.linspace(-1,1,800)
    a = np.clip((abs(x+.5)-.10)*120,0,1)
    b = np.clip((abs(x-.5)-.10)*12,0,1)
    return {k:judge(measure(s,x,[-.5,.5])) for k,s in
            [('软硬',a*b),('无杆',np.ones_like(x)),('少一杆',a),('等宽',a*a[::-1])]}


def run(r):
    r.pose(dict(pos=[.1,1.80,.75],tgt=[.1,.43,0],fov=65))
    r.ev("""()=>{const d=__dt;d.only(['rig']);d.set({caustic:0});d.gi.K.value.set(1,0,0);
        d.rig.slice(1).forEach(m=>m.visible=false)}""")
    r.still(3)
    clear = lum(r.hdr('lit'))
    xyz, ids = r.labels()
    board = (ids=='board') & (abs(xyz[...,1]-.43)<.001)
    roi = board & (abs(xyz[...,2])<.08)
    row = int(r.project([.1,.43,0],5)[1])
    centres = r.ev("""()=>{const d=__dt,L=d.lamps.lamps[0].pos.value;
        return d.rig.slice(1).map(m=>L.x+(m.position.x-L.x)*(L.y-.43)/(L.y-m.position.y))}""")
    # 杆只进阴影图，不遮观察镜头。
    r.ev("""()=>{const d=__dt;d.rig.slice(1).forEach(m=>m.visible=true);d.lamps.invalidate();
        d.still();d.pipe.skip.add('shadow');d.rig.slice(1).forEach(m=>m.visible=false)}""")
    profiles = []
    for i in range(6):
        r.still(1,240+i)
        s = lum(r.hdr('lit'))/np.maximum(clear,1e-8)
        profiles.append(s)
    ratio = np.mean(profiles,axis=0)
    r.image('penumbra',np.where(board,ratio,0)*255)
    r.image('board',roi*255)
    def widths(a):
        m = roi[row]
        return measure(a[row,m],xyz[row,m,0],centres)
    w = widths(ratio)
    neg = widths(clear/np.maximum(clear,1e-8))
    return dict(row=row,centres=centres,widthsPx=w,withoutRods=neg,passed=judge(w) and not judge(neg))
