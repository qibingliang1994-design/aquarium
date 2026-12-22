"""抗闪烁快查：同一口缸，桌面版改前对改后。由 check.py flicker --fast 调用，只作提示，不记验收缓存，不顶替 T6.2。
两边的鱼、镜头和步长逐帧相同，运动带来的变化在两边一样大，相减就抵消，所以不需要网页旧版，也不算光流。
按 16 像素小块比三帧二阶差分的均值：块再大，一条小鱼身上的闪烁就摊薄到看不见。
界线由 2026-12-22 的正反例定：三缸里正常的着色器改动一块都不超，鱼皮亮度逐帧跳 15% 全部抓到。
跳 8% 多半抓不到，那时画面只差约 1 级，肉眼也看不出。
鱼的动作改了，两边内容就对不上，小块不可比，只报全屏统计并注明。"""
import hashlib
import json
from pathlib import Path
import sys
import time
sys.dont_write_bytecode = True
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
from driver import Browser, Run, Sink, parser, write
from flicker import BATCH, NEW, cv2, difference, histogram, pose, stats, take
from slot import hold

SEGMENTS = (('cam_hero','fixed'),('cam_hero','orbit'),('cam_oblique_45','fixed'))
WARM, FRAMES = 40, 40
TILE = 16
RATIO, RISE, LEAST = 1.3, 1.0, 2     # 小块均值升到 1.3 倍以上，并且多出 1 级（满程 510）；一段里至少两块才算可疑
STRIP, CROP = 6, 128


def means(d):
    """每个小块二阶差分的均值，边缘按实际面积"""
    h,w = d.shape
    y,x = np.arange(0,h,TILE),np.arange(0,w,TILE)
    total = np.add.reduceat(np.add.reduceat(d,y,axis=0,dtype='i8'),x,axis=1)
    return total/np.outer(np.minimum(h-y,TILE),np.minimum(w-x,TILE))


def suspects(new, old):
    """→ [(小块行, 列, 改前, 改后)]，涨得最多的在前。new、old 是全段平均后的小块均值"""
    hit = (new>old*RATIO)&(new-old>RISE)
    return sorted(((int(y),int(x),float(old[y,x]),float(new[y,x])) for y,x in np.argwhere(hit)),key=lambda t:t[2]-t[3])


def record(r, browser):
    """开一次页，走完全部机位。→ {段名: dict(tiles, hist, track, frames)}"""
    r.open(browser)
    page,out = r.ev('window.__page'),{}
    for cam,kind in SEGMENTS:
        if cam in r.cams:
            tag = f'{cam}-{kind}'
            angles = np.linspace(-5,5,FRAMES) if kind=='orbit' else np.zeros(FRAMES)
            plan = [dict(c=pose(r.cams[cam],angles[max(i,0)]),cut=i==-WARM,i=i) for i in range(-WARM,FRAMES)]
            frames,digest = [],hashlib.sha256()
            for k in range(0,len(plan),BATCH):
                data = r.ev(NEW,[plan[k:k+BATCH],tag])
                digest.update(json.dumps(data).encode())
                frames += [take(f'{page}/{tag}-{i}').reshape(r.h,r.w) for *_,i in data if i>=0]
            tiles,hist = [],0
            for t in zip(frames,frames[1:],frames[2:]):
                d = difference(*t)
                tiles.append(means(d))
                hist = hist+histogram(d)
            out[tag] = dict(tiles=np.stack(tiles),hist=hist,track=digest.hexdigest(),frames=frames)
    if r.errors: raise RuntimeError('页面报错：'+'；'.join(r.errors[:3]))
    return out


def strip(path, seq, old, y, x, at):
    """最可疑的小块连续六帧，上改前下改后，放大两倍"""
    at = min(max(at,0),FRAMES-STRIP)
    h,w = seq[0].shape
    top,left = min(max(y*TILE-CROP//2,0),h-CROP),min(max(x*TILE-CROP//2,0),w-CROP)
    rows = [np.concatenate([f[top:top+CROP,left:left+CROP] for f in s[at:at+STRIP]],1) for s in (old,seq)]
    Image.fromarray(cv2.resize(np.concatenate(rows),None,fx=2,fy=2,interpolation=cv2.INTER_NEAREST)).save(path)


def judge(new, old, out=None):
    """→ {段名: dict(passed, comparable, ...)}"""
    result = {}
    for tag,a in new.items():
        b = old[tag]
        same = a['track']==b['track']
        n,o = stats(a['hist']),stats(b['hist'])
        hit = suspects(a['tiles'].mean(0),b['tiles'].mean(0)) if same else []
        row = dict(comparable=same,current=n,baseline=o,passed=len(hit)<LEAST and n['p99']<=o['p99']*RATIO+RISE and n['jump']<=o['jump']*RATIO+.001,tiles=len(hit))
        if hit:
            y,x,was,now = hit[0]
            row['worst'] = dict(x=x*TILE,y=y*TILE,before=round(was,2),after=round(now,2))
            if out is not None:
                rise = a['tiles'][:,y,x]-b['tiles'][:,y,x]
                strip(out/f'{tag}.png',a['frames'],b['frames'],y,x,int(rise.argmax())-1)
                row['worst']['strip'] = str(out/f'{tag}.png')
        result[tag] = row
    return result


def main():
    ap = parser()
    ap.add_argument('--base-port',type=int,required=True,help='改前快照的端口')
    a = ap.parse_args()
    hold()
    t0 = time.time()
    r = Run(a,['flicker-fast'])
    with sync_playwright() as p:
        b = Browser(p,r.w,r.h,hold.index)
        new = record(r,b)
        a.port = a.base_port
        old = record(r,b)
        b.close()
    segments = judge(new,old,r.out)
    write(r.out/'fast.json',dict(scene=a.scene,segments=segments,passed=all(s['passed'] for s in segments.values()),seconds=round(time.time()-t0,1)))
    return 0


if __name__=='__main__':
    sys.exit(main())
