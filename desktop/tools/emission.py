"""T1.3②：材质、发光编码（gNor.w）和灭灯后的 HDR 残光均须为零。"""
import numpy as np


def judge(materials, extra, black):
    return materials==extra==black==0


def stray(emit, ids, sources):
    """发光编码落在光源以外物件上的像素数"""
    return int(np.count_nonzero(emit & ~np.isin(ids,sources)))


def check():
    emit, ids = np.array([True,True,False]), np.array(['led','film','wood'])
    return {'全黑':judge(0,0,0),'假发光':judge(0,1,0),'微弱残光':judge(0,0,1e-6),'材质':judge(1,0,0),
            '背膜发光却不是灯板':judge(0,stray(emit,ids,['led']),0),'光源都不认':judge(0,stray(emit,ids,[]),0),
            '灯板被误判':judge(0,stray(emit,ids,['led','film']),0) is False}


def run(r):
    materials = r.ev('__dt.audit().emission')
    extra = 0
    sources = ['led']+(['film'] if r.ev('__dt.def.backdrop.kind')=='screen' else [])   # 背光屏是灯板
    black, direct = {}, {}
    r.ev('__dt.set({lamp:0,room:0,blue:0});__dt.clearGI()')
    r.still(120)
    for cam in r.cams:
        if not cam.startswith('cam_'):
            continue
        r.pose(cam)
        r.ev('__dt.set({lamp:0,room:0,blue:0})')
        r.still(2)
        black[cam] = float(abs(r.hdr('face')[...,:3]).max())
        direct[cam] = float(abs(r.hdr('lit')[...,:3]).max())
        emit = r.hdr('g',1)[...,3] > 1.5
        if emit.any():
            _, ids = r.labels()
            extra += stray(emit,ids,sources)
    return dict(materials=materials,extra=extra,interfacePeak=black,directPeak=direct,passed=judge(materials,extra,max(*black.values(),*direct.values())))
