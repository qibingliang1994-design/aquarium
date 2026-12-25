"""电影机位拍摄：python tools/promo/cine.py 镜头… [--track] [--draft] [--at 1.2,3.5] [--span 起,止] [--n 48] [--size 1080x1920]
分镜写在 light_shots.py。先只跑模拟把鱼的路线记下来（--track），机位按这份路线事后平滑，所以跟拍没有延迟也不抖；
再真拍，每格画面多次曝光取平均（见 cine.js）。--draft 出小样，--at 只拍指定时刻的高质量静帧，--span 只拍一段（帧号），可以几个进程各拍一段。"""
import argparse
import json
import sys
import time
from pathlib import Path
from types import SimpleNamespace
import numpy as np
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from driver import ROOT, Run, Sink
from live import browser
from slot import hold
from clips import Encoder
from review_kit import make_contact

OUT, FPS = ROOT/'.tmp/promo/film', 30


def spline(keys):
    """关键帧之间走自然三次样条：速度、加速度都连续，摄影机才像有重量。keys = [(秒, 数或向量), …]，两端之外停住"""
    t = np.array([k[0] for k in keys],float)
    v = np.array([np.atleast_1d(k[1]) for k in keys],float)
    n = len(t)
    if n==1:
        return lambda x: v[0] if v.shape[1]>1 else float(v[0,0])
    h, A, b = np.diff(t), np.eye(n), np.zeros_like(v)
    A[0,0], A[0,1], A[-1,-1], A[-1,-2] = 2*h[0], h[0], 2*h[-1], h[-1]             # 两端速度为零：起幅落幅都是稳的
    b[0], b[-1] = 6*(v[1]-v[0])/h[0], -6*(v[-1]-v[-2])/h[-1]
    for i in range(1,n-1):
        A[i,i-1:i+2] = h[i-1], 2*(h[i-1]+h[i]), h[i]
        b[i] = 6*((v[i+1]-v[i])/h[i]-(v[i]-v[i-1])/h[i-1])
    m = np.linalg.solve(A,b)

    def at(x):
        x = min(max(x,t[0]),t[-1])
        i = min(int(np.searchsorted(t,x,'right'))-1,n-2)
        a, c = t[i+1]-x, x-t[i]
        y = (m[i]*a**3+m[i+1]*c**3)/(6*h[i])+(v[i]/h[i]-m[i]*h[i]/6)*a+(v[i+1]/h[i]-m[i+1]*h[i]/6)*c
        return y if len(y)>1 else float(y[0])
    return at


def line(keys):
    """关键帧之间缓入缓出，不会冲过头：光强、光圈、焦点这类量用"""
    t = [k[0] for k in keys]
    v = [np.array(k[1],float) if np.ndim(k[1]) else float(k[1]) for k in keys]

    def at(x):
        if x<=t[0]:
            return v[0]
        if x>=t[-1]:
            return v[-1]
        i = int(np.searchsorted(t,x,'right'))-1
        u = (x-t[i])/(t[i+1]-t[i])
        return v[i]+(v[i+1]-v[i])*u*u*(3-2*u)
    return at


def hand(seed, amp, slow=1.0):
    """手持的呼吸：几个互不成倍数的慢正弦，只有低频漂移，没有高频抖动"""
    r = np.random.default_rng(seed)
    f, p, a = r.uniform(.11,.62,(3,5))*slow, r.uniform(0,6.283,(3,5)), r.uniform(.5,1,(3,5))
    a = a/f**.7
    a /= a.sum(1,keepdims=True)
    return lambda t: amp*(a*np.sin(6.283*f*t+p)).sum(1)


class Track:
    """一条镜头里鱼的路线，按秒取，窗口平滑"""
    def __init__(self, rows):
        self.fish = {k:np.array([r['fish'][k] for r in rows]) for k in rows[0]['fish']}
        self.lure = np.array([r['lure'] for r in rows])
        self.n = len(rows)

    def smooth(self, a, sec):
        s = sec*FPS
        k = np.exp(-.5*(np.arange(-int(3*s),int(3*s)+1)/max(s,1e-3))**2)
        k /= k.sum()
        pad = np.concatenate([np.repeat(a[:1],len(k)//2,0),a,np.repeat(a[-1:],len(k)//2,0)])
        return np.stack([np.convolve(pad[:,j],k,'valid') for j in range(a.shape[1])],1)

    def of(self, id, i, sec=.25, head=0):
        """某条鱼的平滑位置；head 往吻端挪多少（场景单位），跟脸不跟肚子"""
        a = self.smooth(self.fish[id][:,i],sec)
        v = a[:,3:6]/np.maximum(np.linalg.norm(a[:,3:6],axis=1,keepdims=True),1e-6)
        p = a[:,:3]+v*head
        return lambda t: np.array([np.interp(t*FPS,np.arange(self.n),p[:,j]) for j in range(3)])


def js(v):
    return v.tolist() if isinstance(v,np.ndarray) else {k:js(x) for k,x in v.items()} if isinstance(v,dict) else v


def pairs(shot, tr, ids):
    """每格画面快门开、关两刻的状态"""
    out = []
    for i in ids:
        a, b = (js(shot.at(i/FPS+o,tr)) for o in (-1/120,1/120))
        if i in shot.moves:
            a['move'] = shot.moves[i]
        out.append([a,b,i])
    return out


class Film:
    def __init__(self, p, scene, size, port, fresh):
        self.r = Run(SimpleNamespace(out=str(ROOT/'.tmp/check/film'),scene=scene,port=port,size=size,query=dict(glow=1)),['film'])
        self.b = browser(p,self.r,hold.index,fresh)                # 小样用常驻页面，省掉每次开页；正片新开干净页面
        self.r.open(self.b)
        self.r.ev("async v=>{window.__film=await import('/tools/promo/cine.js?v='+v)}",(Path(__file__).parent/'cine.js').stat().st_mtime_ns//10**6)
        self.tag = self.r.ev('window.__page')

    def close(self):
        self.r.ev('__film.leave()')
        self.b.close(not self.r.errors)

    def roll(self, shot, real):
        self.r.ev('__dt.reset()')
        s = js(shot.at(-1/120,None) if not real else shot.at(-1/120,shot.track))
        s['stage'] = shot.stage
        if shot.pre:
            s['pre'] = [js(shot.pre(k/60)) for k in range(shot.warm)]
        return self.r.ev('([s,n,r])=>__film.roll(s,n,r)',[s,shot.warm,real])

    def walk(self, list, step=60):
        out = []
        for k in range(0,len(list),step):
            out += self.r.ev('l=>__film.walk(l)',list[k:k+step])
        return out

    def shoot(self, list, n, enc=None, step=6):
        rows = []
        for k in range(0,len(list),step):
            if enc:
                for x in list[k:k+step]:
                    enc.room.acquire()
            rows += self.r.ev('([l,t,n])=>__film.shoot(l,t,n)',[list[k:k+step],'f',n])
        return rows


def track(film, shot):
    """只跑模拟，路线存盘。分镜里光点的走法改了就要重跑"""
    film.roll(shot,False)
    rows = film.walk(pairs(shot,None,range(-shot.lead,shot.frames)))[shot.lead:]
    (OUT/f'{shot.name}-track.json').write_text(json.dumps(rows))
    return Track(rows)


def drift(tr, rows, lo):
    """真拍时鱼的位置与规划时差多少；应当是 0，否则机位对不上鱼"""
    return max(float(np.abs(np.array([r['fish'][k] for r in rows])[:,:,:3]-v[lo:lo+len(rows),:,:3]).max()) for k,v in tr.fish.items())


def sheet(ims, labels, path, w=270, cols=10):
    h = ims[0].height*w//ims[0].width
    s = Image.new('RGB',(w*min(cols,len(ims)),h*-(-len(ims)//cols)))
    for k,(im,t) in enumerate(zip(ims,labels)):
        im = im.resize((w,h),Image.LANCZOS)
        ImageDraw.Draw(im).text((5,3),t,fill='white',stroke_width=2,stroke_fill='black',font_size=20)
        s.paste(im,(k%cols*w,k//cols*h))
    s.save(path,quality=90)


def main():
    from light_shots import SHOTS
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('names',nargs='*')
    ap.add_argument('--track',action='store_true')
    ap.add_argument('--draft',action='store_true')
    ap.add_argument('--at')
    ap.add_argument('--span')
    ap.add_argument('--n',type=int,default=48)
    ap.add_argument('--size',default='1080x1920')
    ap.add_argument('--contact',type=int,default=0,help='拍完后按每 N 帧自动出全片接触表，如 --contact 8')
    ap.add_argument('--port',type=int,default=5195)
    a = ap.parse_args()
    if a.draft:
        a.size, a.n = '432x768', 12
    OUT.mkdir(parents=True,exist_ok=True)
    hold()
    with sync_playwright() as p:
        for shot in [SHOTS[n] for n in a.names]:
            t0 = time.time()
            film = Film(p,shot.scene,a.size,a.port,not (a.track or a.draft or a.at))
            w, h = film.r.w, film.r.h
            file = OUT/f'{shot.name}-track.json'
            shot.track = Track(json.loads(file.read_text())) if file.exists() and not (a.track or a.draft) else track(film,shot)
            print(shot.name,'路线',f'{time.time()-t0:.0f} 秒',film.r.errors[:2],flush=True)
            if a.track:
                film.close()
                continue
            film.roll(shot,True)
            film.walk(pairs(shot,shot.track,range(-shot.lead,0)))                       # 正片之前的走位，画面不拍
            every = pairs(shot,shot.track,range(shot.frames))
            if a.at:
                ims, at = [], [round(float(x)*FPS) for x in a.at.split(',')]
                k = 0
                for i in at:
                    film.walk(every[k:max(k,i-2)])
                    film.shoot([[x,y,None] for x,y,_ in every[max(k,i-2):i]]+[every[i]],a.n)
                    ims.append(Image.frombytes('RGBA',(w,h),Sink.box.pop(f'{film.tag}/f-{i}')).convert('RGB'))
                    k = i+1
                for i,im in zip(at,ims):
                    im.save(OUT/f'{shot.name}-{i:04d}.png',compress_level=1)
                sheet(ims,[f'{i/FPS:.2f}' for i in at],OUT/f'{shot.name}-at.jpg',540,5)
            else:
                lo, hi = map(int,a.span.split(',')) if a.span else (0,shot.frames)
                name = shot.name+('-wide' if w>h else '')+('-draft' if a.draft else '')+(f'-{lo:04d}' if a.span else '')
                film.walk(every[:max(0,lo-4)])
                film.shoot([[x,y,None] for x,y,_ in every[max(0,lo-4):lo]],a.n)
                part = [[x,y,i-lo] for x,y,i in every[lo:hi]]
                enc = Encoder(OUT/f'{name}.mp4',w,h,film.tag+'/f',len(part),False,FPS)
                off = drift(shot.track,film.shoot(part,a.n,enc),lo)
                enc.done()
                print('鱼位与规划时的最大偏差',off,flush=True)
                if a.contact>0:
                    cinfo = make_contact(OUT/f'{name}.mp4',OUT/f'{name}-contact.jpg',every=a.contact,fps=FPS)
                    print('接触表',cinfo['output'],f"({cinfo['count']} 格)",flush=True)
            print(shot.name,f'{time.time()-t0:.0f} 秒',film.r.errors[:3],flush=True)
            film.close()


if __name__=='__main__':
    main()
