"""T6.1：gNor.w 为专用发光编码。主体 = 缸内物件 + 台面与柜体，不含房间、灯面和门后的遮光暗腔；连续 2×2 全黑算作死黑块。"""
import numpy as np


def measure(rgb, emit, subject):
    white = (rgb>=253).all(-1)[~emit]
    black = (rgb<=3).all(-1) & subject & ~emit
    blocks = black[:-1,:-1] & black[1:,:-1] & black[:-1,1:] & black[1:,1:]
    frac = float(white.mean()) if white.size else 1
    return dict(white=frac,subject=int(subject.sum()),black=int(black.sum()),blocks=int(blocks.sum()),
                passed=bool(frac<.005 and subject.any() and not blocks.any()))


def check():
    a = np.full((10,20,3),100)
    m = np.ones((10,20),bool)
    a[0,0] = 255
    e = a[...,0]==255
    result = {'灯':measure(a,e,m)['passed'],'死白等于0.5%':measure(a,~m,m)['passed']}
    a[2:4,2:4] = 0
    return dict(**result,死黑=measure(a,e,m)['passed'])


def run(r):
    data = {}
    for cam in r.cams:
        if not cam.startswith('cam_'):
            continue
        r.pose(cam)
        r.still(60)
        a = r.screen()
        r.image(cam,a)
        emit = r.hdr('g',1)[...,3]>1.5
        _, ids = r.labels()
        subject = ~np.isin(ids,['空','室内','wall','led','film'])
        data[cam] = measure(a,emit,subject)
        r.image(cam+'-masks',np.stack([emit,subject,(a<=3).all(-1)&subject],-1)*255)
    return dict(cameras=data,passed=all(x['passed'] for x in data.values()))
