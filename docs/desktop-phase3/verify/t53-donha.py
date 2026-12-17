"""苔石山 T5.3 归因：同一背阴区，水中光柱（volume）开 / 冻结时焦散开关的平均亮度差"""
import sys; from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[3]/'desktop/tools'))
from driver import Run,parser,FLAGS,lum
from playwright.sync_api import sync_playwright
ap=parser(); a=ap.parse_args(); 
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome',args=FLAGS); r=Run(a,['x']); r.open(b)
    r.pose('cam_wood_root'); r.ev('__dt.set({caustic:0})'); r.still(100); r.ev("__dt.pipe.skip.add('gi')")
    d=np.zeros((r.h,r.w),'f')
    for i in range(12): r.still(1,200+i); np.maximum(d,lum(r.hdr('lit')),out=d)
    ids,ent=r.labels(entities=True); m=(ent=='p1')&(d==0)
    for frozen in (False,True):
        if frozen: r.ev("__dt.pipe.skip.add('volume')")
        s=[]
        for i in range(20):
            r.ev('__dt.clock.t+=0.4'); v=[]
            for k in (0,1): r.ev('x=>__dt.set({caustic:x})',k); r.still(12); v.append(float(lum(r.screen()).astype(float)[m].mean()))
            s.append(v[1]-v[0])
        print('光柱冻结' if frozen else '光柱正常','前10均值 %.3f 后10 %.3f 全部 %.3f 标准差 %.3f'%(np.mean(s[:10]),np.mean(s[10:]),np.mean(s),np.std(s)),flush=True)
    b.close()
