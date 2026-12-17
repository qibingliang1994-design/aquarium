"""宣传片剪辑：python tools/promo/cut.py <输出目录> [--at 秒,秒…]
--at 只出这几个时刻的静帧拼图，用来检查字幕与构图；不带就出 4K 与 1080p 两份成片。先跑 clips.py 与 score.py。"""
import argparse
import subprocess
import sys
from functools import lru_cache
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
sys.path.insert(0,str(Path(__file__).resolve().parent))
from plan import ROOT, FPS, BAR, BEAT, BARF, OPEN_WIPE, HALF, FULL, COMPARE, DETAIL, NINE, GRID, END, TOTAL, TAIL, PAIRS
try:
    import cv2
except ImportError:
    sys.path.append(str(ROOT/'.tmp/stones/lib'))
    import cv2

CLIPS, FILM = ROOT/'.tmp/promo/clips', ROOT/'docs/desktop-phase3/video'
W, H = 3840, 2160
DETAILS = [('d-donha','石头，来自实物扫描'),('d-yururi','枝叶，透得过光'),('d-water','水面，映得出枝梢'),
           ('d-blue','珊瑚，在蓝光下发亮'),('d-pond','金鱼，条条花纹不同'),('d-up','从水下抬头看')]
NINES = [('n1-classic','经典混养'),('n2-planted','荷兰草缸'),('n3-reef','珊瑚礁'),('n4-iwagumi','ADA 岩组'),('n5-donha','苔石山'),
         ('n6-yururi','悠然'),('n7-ashy','灰色山脉'),('n8-pond','锦鲤石庭'),('n9-garden','江南园林')]
WALL = ['classic','planted','reef','iwagumi','garden','donha','yururi','ashy','pond']          # 九宫格，正中是园林，接得上最后一个快剪
ease = lambda u: (lambda v: v*v*v*(v*(6*v-15)+10))(min(max(u,0),1))
fade = lambda t,a,b,d=.5: min(max(min((t-a)/d,(b-t)/d),0),1)


class Clip:
    """顺着读一段素材；跳着取就重开一次解码"""
    def __init__(self, path, w, h):
        self.path, self.w, self.h, self.i, self.p, self.last = path, w, h, -1, None, None

    def get(self, i):
        if i==self.i:
            return self.last
        if self.p is None or i<self.i or i>self.i+30:
            if self.p:
                self.p.kill()
            self.p = subprocess.Popen(['ffmpeg','-loglevel','fatal','-ss',f'{i/FPS:.6f}','-i',str(self.path),'-f','rawvideo','-pix_fmt','bgr24',
                                       '-vf','scale=in_color_matrix=bt709:out_range=pc','-'],stdout=subprocess.PIPE,bufsize=self.w*self.h*3)
            self.i = i-1
        while self.i<i:
            data = self.p.stdout.read(self.w*self.h*3)
            if len(data)<self.w*self.h*3:                       # 素材比镜头短就停在最后一帧
                break
            self.last = np.frombuffer(data,'u1').reshape(self.h,self.w,3)
            self.i += 1
        self.i = i
        return self.last


@lru_cache(None)
def clip(name):
    return Clip(CLIPS/f'{name}.mp4',W,H)


@lru_cache(None)
def film(name):
    return Clip(FILM/f'{name}.mp4',1920,1080)


@lru_cache(None)
def text(s, size, weight=500, gap=0):
    """一行字 → 预乘的 BGR 与透明度，自带一圈柔影，亮背景上也读得清"""
    f = ImageFont.truetype('C:/Windows/Fonts/NotoSerifSC-VF.ttf',size)
    f.set_variation_by_axes([weight])
    xs, x = [], 0
    for c in s:
        xs.append(x)
        x += f.getlength(c)+gap
    m = size
    im = Image.new('L',(int(x-gap)+2*m,int(size*1.5)+2*m))
    d = ImageDraw.Draw(im)
    for c,q in zip(s,xs):
        d.text((m+q,m),c,fill=255,font=f)
    a = np.asarray(im,'f')/255
    blur = lambda r: np.asarray(im.filter(ImageFilter.GaussianBlur(r)),'f')/255
    shade = np.clip(blur(size*.07)*.7+blur(size*.30)*.9,0,.72)
    cover = a+shade*(1-a)
    return (a*250)[...,None].repeat(3,2), cover[...,None], m


def write(img, s, x, y, size, alpha, weight=500, gap=0, anchor='l'):
    """x、y 是字的左上角（anchor='c' 时是横向中点），alpha 0–1"""
    if alpha<=0:
        return
    col, cov, m = text(s,size,weight,gap)
    h,w = cov.shape[:2]
    x = int(x-w/2) if anchor=='c' else int(x-w+m) if anchor=='r' else int(x-m)
    y = int(y-m)
    x0,y0,x1,y1 = max(x,0),max(y,0),min(x+w,W),min(y+h,H)
    part = img[y0:y1,x0:x1].astype('f')
    sl = np.s_[y0-y:y1-y,x0-x:x1-x]
    img[y0:y1,x0:x1] = part*(1-cov[sl]*alpha)+col[sl]*alpha


@lru_cache(None)
def ramp(lo, top):
    """画面下沿的压暗，给字幕垫底"""
    y = np.clip((np.arange(H)/H-top)/(1-top),0,1)**1.5
    return (1-lo*y).astype('f')[:,None,None]


def dim(img, k):
    return cv2.convertScaleAbs(img,alpha=k)


def wipe(old, new, u, t):
    """光线扫到画面宽度的 u 处：左边是新版，右边是旧版"""
    x = int(round(u*W))
    img = old.copy()
    img[:,:x] = new[:,:x]
    if 0<x<W:
        r = 130
        x0,x1 = max(x-r,0),min(x+r,W)
        d = abs(np.arange(x0,x1)-x)
        glow = (235*np.exp(-(d/5.)**2)+70*np.exp(-d/34))[None,:,None]
        img[:,x0:x1] = np.minimum(img[:,x0:x1]+glow*(.94+.06*np.sin(np.arange(H)/H*9+t*2))[:,None,None],255)
    return img


def labels(img, u, a, name):
    """升级前后的标签贴在光线两侧，光线走到哪就让到哪"""
    y, x = H-330, u*W
    room = lambda d: min(max(d/500-.9,0),1)
    write(img,'升级后',200,y,92,a*room(x),600,10)
    write(img,name+'　桌面版',200,y+132,62,a*.85*room(x),400,6)
    write(img,'升级前',W-200,y,92,a*room(W-x),600,10,'r')
    write(img,name+'　网页版',W-200,y+132,62,a*.85*room(W-x),400,6,'r')


def opening(t):
    f = int(round(t*FPS))
    u = ease((t-OPEN_WIPE[0])/OPEN_WIPE[1])
    new = clip('open-new').get(f)
    img = wipe(clip('open-old').get(f),new,u,t) if u<1 else new.copy()
    k = fade(t,2*BAR-.15,3*BAR+1,.7)
    if k:
        img = dim(img,1-.42*k)
    write(img,'升级前',W-200,H-330,92,fade(t,.8,BAR+1.2),600,10,'r')
    write(img,'网页版',W-200,H-198,62,.85*fade(t,.8,BAR+1.2),400,6,'r')
    a = fade(t,2*BAR,3*BAR-.02,.45)
    write(img,'水族箱',W/2,H*.335,330,a,600,70,'c')
    write(img,'桌面版　画质全面升级',W/2,H*.56,104,fade(t,2*BAR+.4,3*BAR-.02,.45),400,24,'c')
    return dim(img,ease(t/1.2)) if t<1.2 else img


def compare(t, k):
    name,title = PAIRS[k]
    f = int(round(t*FPS))
    u = .5*ease((t-HALF[0])/HALF[1])+.5*ease((t-FULL[0])/FULL[1])
    new = clip(name+'-new').get(f)
    img = new.copy() if u>=1 else wipe(clip(name+'-old').get(f),new,u,t)
    img = (img*ramp(.62,.62)).astype('u1')
    labels(img,u,fade(t,.1,2*BAR,.4),title)
    return img


def detail(t, k):
    name,title = DETAILS[k]
    img = (clip(name+'-new').get(int(round(t*FPS)))*ramp(.60,.60)).astype('u1')
    write(img,title,200,H-330,112,fade(t,.25,BAR-.05,.5),500,14)
    return img


def nine(t, k):
    name,title = NINES[k]
    img = (clip(name+'-new').get(int(round(t*FPS)))*ramp(.60,.62)).astype('u1')
    write(img,title,200,H-300,104,min(1,t/.12),600,14)
    return img


def wall(t):
    """从正中一缸拉开成九宫格"""
    z, f = 3-2*ease(t/1.5), int(t*FPS)
    gap, img = 14, np.full((H,W,3),10,'u1')
    cw,ch = W/3*z, H/3*z
    for n,s in enumerate(WALL):
        x0,y0 = W/2+(n%3-1.5)*cw, H/2+(n//3-1.5)*ch
        a,b,c,d = [int(round(v)) for v in (x0+gap/2,y0+gap/2,x0+cw-gap/2,y0+ch-gap/2)]
        if c<=0 or d<=0 or a>=W or b>=H:
            continue
        cell = cv2.resize(film(s).get(60+f),(c-a,d-b),interpolation=cv2.INTER_AREA if c-a<1920 else cv2.INTER_CUBIC)
        X0,Y0,X1,Y1 = max(a,0),max(b,0),min(c,W),min(d,H)
        img[Y0:Y1,X0:X1] = cell[Y0-b:Y1-b,X0-a:X1-a]
    k = fade(t,2.3,99,.6)
    if k:
        img = dim(img,1-.5*k)
        write(img,'九口缸，全部重做',W/2,H*.43,200,k,600,30,'c')
    return img


def ending(t):
    k = ease((t-.7)/1.6)
    img = clip('end-new').get(int(round(t*FPS)))
    img = dim(img,1-.55*k)
    write(img,'水族箱',W/2,H*.335,330,ease((t-1.1)/1.),600,70,'c')
    write(img,'桌面版　九口缸　4K 实时渲染',W/2,H*.56,104,ease((t-1.7)/1.),400,20,'c')
    write(img,'全片为程序实际渲染画面，新旧对比使用同一时刻的鱼群与机位',W/2,H-250,60,.9*ease((t-2.4)/1.),400,6,'c')
    out = (TOTAL+TAIL-END*BAR)-t
    return dim(img,ease(out/1.5)) if out<1.5 else img


# (起点小节, 画面函数)；相邻镜头之间叠化的秒数
SHOTS = [(0,opening,0)]
SHOTS += [(COMPARE+2*k,lambda t,k=k: compare(t,k),.18 if k else .35) for k in range(len(PAIRS))]
SHOTS += [(DETAIL+k,lambda t,k=k: detail(t,k),.30) for k in range(len(DETAILS))]
SHOTS += [(NINE+k/4,lambda t,k=k: nine(t,k),0) for k in range(len(NINES))]
SHOTS += [(GRID,wall,0),(END,ending,.5)]


def frame(i):
    t = i/FPS
    n = max(k for k,s in enumerate(SHOTS) if s[0]*BAR<=t+1e-6)
    at,draw,mix = SHOTS[n]
    dt = t-at*BAR
    img = draw(dt)
    if mix and dt<mix and n:
        was = SHOTS[n-1]
        img = cv2.addWeighted(img,dt/mix,was[1](t-was[0]*BAR),1-dt/mix,0)
    return img


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('out')
    ap.add_argument('--at')
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True,exist_ok=True)
    if a.at:
        ts = [float(x) for x in a.at.split(',')]
        sheet = np.zeros((360*((len(ts)+2)//3),1920,3),'u1')
        for n,t in enumerate(ts):
            sheet[n//3*360:n//3*360+360,n%3*640:n%3*640+640] = cv2.resize(frame(int(round(t*FPS))),(640,360),interpolation=cv2.INTER_AREA)
        Image.fromarray(sheet[...,::-1]).save(out/'preview.jpg',quality=92)
        return
    n = int(round((TOTAL+TAIL)*FPS))
    color = ['-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-pix_fmt','yuv420p','-movflags','+faststart']
    sound = ['-map','1:a','-af','loudnorm=I=-15:TP=-1.2:LRA=9','-ar','48000','-c:a','aac','-b:a','256k']
    conv = 'scale=out_color_matrix=bt709:out_range=tv'
    ff = subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-framerate',str(FPS),'-i','-','-i',str(ROOT/'.tmp/promo/score.wav'),
        '-filter_complex',f'[0:v]split[a][b];[a]{conv}[v4];[b]scale=1920:1080:flags=lanczos:out_color_matrix=bt709:out_range=tv[v2]',
        '-map','[v4]',*sound,'-c:v','hevc_nvenc','-preset','p6','-rc','vbr','-cq','22','-b:v','0','-tag:v','hvc1',*color,str(out/'画质升级宣传片-4K.mp4'),
        '-map','[v2]',*sound,'-c:v','libx264','-crf','18','-preset','medium',*color,str(out/'画质升级宣传片-1080p.mp4')],stdin=subprocess.PIPE)
    for i in range(n):
        ff.stdin.write(np.ascontiguousarray(frame(i)))
        if i%600==0:
            print(f'{i}/{n}',flush=True)
    ff.stdin.close()
    sys.exit(ff.wait())


if __name__=='__main__':
    main()
