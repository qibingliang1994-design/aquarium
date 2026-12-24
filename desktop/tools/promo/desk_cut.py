"""《水族箱》后期：python tools/promo/desk_cut.py cut [--draft]|at 格,格…|cover|plan
把 desk.py 录的各场按时间表接起来：换缸向右甩镜，画鼠标箭头、点击水波和操作提示，拍照定格后照片飞上墙，提亮调色，配声音出两版成片。
时间表、鼠标轨迹和每一下的时刻都来自录制时的 json，配乐 desk_score.py 用同一张表。"""
import json
import math
import shutil
import subprocess
import sys
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
sys.path.insert(0,str(Path(__file__).resolve().parent))
from desk_marks import ARROW, H, W, hint, paste, ring
from desk_wall import crop, photo

ROOT = Path(__file__).resolve().parents[3]
DESK, OUT = ROOT/'.tmp/promo/desk', ROOT/'docs/promo/水族箱'
FPS, WHIP = 60, 13                                        # WHIP：甩一下用多少格
ORDER = ['classic','reef','planted','iwagumi','donha','yururi','ashy','pond','lotus','river','stream','outdoor','end']
DRAFT = '-draft' if '--draft' in sys.argv else ''
FLASH, HOLD, FLY = 3, 24, 34                                                # 按下拍照后第几格闪、定格多少格、飞上墙多少格


# —— 时间表 ——
@lru_cache
def tape(name):
    return json.loads((DESK/f'{name}{DRAFT}.json').read_text(encoding='utf8'))


@lru_cache
def plan():
    """每场在成片里从第几格开始、到第几格换下一场。返回 [(名, 起, 甩镜起点)]，最后一场的终点是片长"""
    out, g = [], 0
    for name in ORDER:
        marks = tape(name)['marks']
        if name=='outdoor':
            down = next(m[0] for m in reversed(marks) if m[1]=='down' and m[0]<=next(q[0] for q in marks if q[1]=='photo'))
            land = next(m[0] for m in tape('end')['marks'] if m[1]=='land')
            end = g+down+FLASH+HOLD+FLY-land                                    # 落到墙上的那一格，和片尾那条里补上照片的那一格对齐
        elif name=='end':
            end = g+len(tape(name)['mouse'])
        else:
            end = g+next(m[0] for m in marks if m[1]=='cut')+2
        out.append((name,g,end))
        g = end
    return out


TOTAL = lambda: plan()[-1][2]


def where(f):
    """第 f 格由哪场的哪一格组成：(名, 格, 下一场名|None, 下一场的格, 甩到哪儿 0–1)"""
    k = max(i for i,p in enumerate(plan()) if p[1]<=f)
    name, a, _ = plan()[k]
    if k and name!='end' and f-a<WHIP:
        q, qa, _ = plan()[k-1]
        return q, f-qa, name, f-a, (f-a+1)/(WHIP+1)
    return name, f-a, None, 0, 0


def snap():
    """拍照那场：(起, 按下的格)，都是成片里的格号"""
    _, a, _ = plan()[-2]
    marks = tape('outdoor')['marks']
    p = next(m[0] for m in marks if m[1]=='photo')
    return a, a+next(m[0] for m in reversed(marks) if m[1]=='down' and m[0]<=p)


# —— 调色和换场 ——
def curves():
    """日光缸在手机上偏灰：先整体提一档，再加反差，亮部收肩；暗场的黑位不动"""
    v = np.linspace(0,1,256)
    c = 1-(1-v)**1.34
    c = c-.040*np.sin(2*np.pi*np.clip(c,0,1))
    c = np.where(c>.90,.90+(1-np.exp(-(c-.90)/.10))*.10,c)
    t = np.array([1.012,1.0,.985])                                            # 微微偏暖
    return (np.clip(c[:,None]*(1+(t-1)*np.sin(np.pi*v)[:,None]),0,1)*255+.5).astype(np.uint8)


CURVE = curves()


def grade(x):
    return np.stack([CURVE[:,c][x[...,c]] for c in range(3)],-1)


ease = lambda u: u*u*(3-2*u)


def whip(a, b, u):
    """向右甩：下一口缸从右边进来。速度中间快两头慢，按当格走过的距离横向糊"""
    s = lambda t: 0. if t<=0 else 1. if t>=1 else (t**3*(6*t*t-15*t+10))
    lo, hi = s(u-.5/(WHIP+1)), s(u+.5/(WHIP+1))
    n = max(1,int((hi-lo)*W))
    both = np.concatenate([a,b],1).astype(np.uint32)
    c = np.concatenate([np.zeros((H,1,3),np.uint32),np.cumsum(both,1,dtype=np.uint32)],1)
    x0 = np.clip(int(s(u)*W-n/2)+np.arange(W),0,2*W)
    x1 = np.clip(x0+n,0,2*W)
    x0 = np.minimum(x0,x1-1)
    return ((c[:,x1]-c[:,x0])/(x1-x0)[None,:,None]).astype(np.uint8)


# —— 一格 ——
HINT = dict(reef=1500)                                                       # 提示行的高度，默认 1400（柜门上）；珊瑚礁那场缸放低了，往下挪


def pointer(f):
    """这一格箭头在哪儿、按没按。甩镜时手不跟着甩，从上一场的位置滑到下一场的位置"""
    a, i, b, j, u = where(f)
    m = tape(a)['mouse']
    p = m[min(i,len(m)-1)]
    if b:
        q = tape(b)['mouse'][j]
        return [p[k]+(q[k]-p[k])*ease(u) for k in (0,1)]+[q[2]]
    return p


def seen(f):
    """箭头露多少：逗鱼时程序在水面上把箭头换成光点，回到主栏上才有箭头"""
    a, i, b, *_ = where(f)
    if a=='outdoor' and not b and i>next(m[0] for m in tape(a)['marks'] if m[1]=='up'):
        return float(np.clip((pointer(f)[0]-770)/40,0,1))
    return 1.


def notes():
    """成片里的每一条提示：(起, 止, 场, 文字)"""
    out = []
    for name,a,b in plan():
        says = [(a+m[0],m[2]) for m in tape(name)['marks'] if m[1]=='say']
        for k,(g,s) in enumerate(says):
            out.append((max(g,a+(WHIP if a else 0)),says[k+1][0] if k+1<len(says) else b+3,name,s))
    return out


def clicks():
    return [(a+m[0],m[3],m[4]) for name,a,b in plan() for m in tape(name)['marks'] if m[1]=='down' and a+m[0]<b+WHIP]


def overlay(f, x):
    """箭头、水波、提示"""
    for g,s,name,text in notes():
        if g<=f<s:
            v = min(1,(f-g+1)/9)*min(1,(s-f)/6)
            im = hint(text,(f-g)//(6 if text[0]=='滚' else 9)%4)
            paste(x,im,6-22*(1-ease(min(1,(f-g+1)/14))),HINT.get(name,1400)-im.height/2,ease(v))
    a, down = snap()
    if f>=down+FLASH+2:
        if f<down+FLASH+HOLD+FLY:
            return
    for g,cx,cy in clicks():
        if 0<=f-g<24:
            im = ring(f-g)
            paste(x,im,cx-im.width/2,cy-im.height/2)
    px, py, on = pointer(f)
    near = min((abs(f-g-3) for g,*_ in clicks()),default=99)
    k = 1-.15*max(0,1-near/5) if not on else .85
    im, pad = ARROW(round(74*k))
    paste(x,im,px-pad,py-pad,seen(f))


@lru_cache(1)
def shot():
    return photo('shot',1 if DRAFT else 2)


def fly(f, x):
    """定格 → 缩成一张照片 → 挂到墙上那一格。落定以后和墙上刷的那张重合，几格里化掉"""
    _, down = snap()
    t = f-down-FLASH
    if t<0:
        return x
    a, c = shot(), crop('shot')
    u = ease(float(np.clip((t-HOLD+1)/FLY,0,1)))
    u = u**.92
    late = (t-HOLD-FLY+1)/10
    if late>=1:
        return x
    slot = next(m[2] for m in tape('end')['marks'] if m[1]=='land')
    (sx0,sy0),(sx1,sy1) = slot
    mix = lambda p,q: p+(q-p)*u
    box = [mix(0,sx0),mix(0,sy0)-150*math.sin(math.pi*u)*(1-u),mix(W,sx1),mix(H,sy1)-150*math.sin(math.pi*u)*(1-u)]
    cut = [mix(0,c[0])*a.width,mix(0,c[1])*a.height,mix(1,c[2])*a.width,mix(1,c[3])*a.height]
    w, h = max(2,round(box[2]-box[0])), max(2,round(box[3]-box[1]))
    im = Image.fromarray(grade(np.asarray(a.resize((w,h),Image.LANCZOS if w<W else Image.BOX,box=cut))))
    edge = round(mix(26,3.2)*min(1,t/5+.2)) if t>1 else 0
    pad = 70
    card = Image.new('RGBA',(w+2*edge+2*pad,h+2*edge+2*pad),(0,0,0,0))
    if u>0:
        dark = Image.new('L',card.size,0)
        ImageDraw.Draw(dark).rectangle((pad+4,pad+14,pad+w+2*edge+4,pad+h+2*edge+18),fill=int(120*min(1,u*5)*(1-.4*u)))
        card.putalpha(dark.filter(ImageFilter.GaussianBlur(20*(1-u)+4)))
    ImageDraw.Draw(card).rectangle((pad,pad,pad+w+2*edge-1,pad+h+2*edge-1),fill=(246,245,241,255))
    if u==0:                                                                 # 定格时白边画在画面里侧
        im = im.crop((edge,edge,w-edge,h-edge)) if edge else im
        x[:] = 246
        x[edge:H-edge,edge:W-edge] = np.asarray(im)
    else:
        card.paste(im,(pad+edge,pad+edge))
        turn = -5.5*math.sin(math.pi*u)
        cx, cy = (box[0]+box[2])/2, (box[1]+box[3])/2
        card = card.rotate(turn,Image.BICUBIC,expand=True)
        paste(x,card,cx-card.width/2,cy-card.height/2,1-max(0,late))
    k = .92*math.exp(-t/4.5)
    return (x+(255-x)*k).astype(np.uint8) if k>.01 else x


def frame(f, a, b, u):
    x = grade(whip(a,b,u) if b is not None else a)
    x = fly(f,x)
    if x.flags.writeable is False:
        x = x.copy()
    overlay(f,x)
    return x


# —— 读素材、合成 ——
def read(name, skip):
    """逐格读一场，从第 skip 格（60 帧计）起；小样是 30 帧，每格用两次"""
    fps = tape(name)['fps']
    k = FPS//fps
    vf = 'scale=in_color_matrix=bt709:in_range=tv'+('' if DRAFT else f':w={W}:h={H}:flags=area')
    p = subprocess.Popen(['ffmpeg','-v','error','-ss',f'{max(0,skip//k-.5)/fps:.5f}','-i',str(DESK/f'{name}{DRAFT}.mp4'),'-vf',vf,'-pix_fmt','rgb24','-f','rawvideo','-'],stdout=subprocess.PIPE)
    try:
        first = skip%k
        while len(b := p.stdout.read(W*H*3))==W*H*3:
            a = np.frombuffer(b,np.uint8).reshape(H,W,3)
            for _ in range(first,k):
                yield a
            first = 0
    finally:
        p.kill()


def frames(lo, hi):
    """按成片顺序给出 [lo, hi) 每一格的原料"""
    src = {}
    def get(name, i):
        if name not in src:
            src[name] = [read(name,i),i,None]
        s = src[name]
        while s[2] is None or s[1]<=i:
            n = next(s[0],None)
            if n is None:
                assert name in ('outdoor','end') or s[2] is not None,f'{name} 少了第 {i} 格'
                break
            s[2], s[1] = n, s[1]+1
        return s[2]
    for f in range(lo,hi):
        a, i, b, j, u = where(f)
        yield f, get(a,i), get(b,j) if b else None, u


def part(lo, hi, *_):
    lo, hi = int(lo), int(hi)
    enc = subprocess.Popen(['ffmpeg','-y','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-framerate',str(FPS),'-i','-','-vf','eq=saturation=1.07,scale=out_color_matrix=bt709:out_range=tv',
        '-c:v','libx264','-preset','slow' if not DRAFT else 'veryfast','-crf','16' if not DRAFT else '20','-profile:v','high','-threads','4','-pix_fmt','yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',str(DESK/f'part-{lo:04d}{DRAFT}.mp4')],stdin=subprocess.PIPE)
    with ThreadPoolExecutor(2) as ex:
        wait = deque()
        for q in frames(lo,hi):
            wait.append(ex.submit(frame,*q))
            if len(wait)>4:
                enc.stdin.write(wait.popleft().result().tobytes())
        while wait:
            enc.stdin.write(wait.popleft().result().tobytes())
    enc.stdin.close()
    if enc.wait():
        raise RuntimeError('编码失败')


def at(want, *_):
    """只出几格静帧拼图"""
    want = [int(v) for v in want.split(',')]
    s = Image.new('RGB',(480*len(want),853))
    for k,f in enumerate(want):
        im = Image.fromarray(frame(*next(frames(f,f+1))))
        im.save(DESK/f'cut-{f:04d}.png',compress_level=1)
        s.paste(im.resize((480,853),Image.LANCZOS),(480*k,0))
    s.save(DESK/'cut-at.jpg',quality=92)


def cut(*_):
    n = TOTAL()
    edge = [n*k//6 for k in range(7)]
    more = ['--draft'] if DRAFT else []
    jobs = [subprocess.Popen([shutil.which('python'),'-X','utf8',__file__,'part',str(a),str(b),*more]) for a,b in zip(edge,edge[1:])]
    if any([j.wait() for j in jobs]):
        raise RuntimeError('有一段没合成出来')
    (DESK/'parts.txt').write_text(''.join(f"file 'part-{a:04d}{DRAFT}.mp4'\n" for a in edge[:-1]))
    for wav,name in (('music','水族箱.mp4'),('hands','水族箱-只有操作声.mp4')):
        sound = ROOT/f'.tmp/promo/desk-{wav}.wav'
        out = DESK/f'cut-{wav}-draft.mp4' if DRAFT else OUT/name
        extra = ['-i',str(sound),'-map','0:v','-map','1:a','-c:a','aac','-b:a','320k'] if sound.exists() else []
        subprocess.run(['ffmpeg','-y','-v','error','-f','concat','-i',str(DESK/'parts.txt'),*extra,'-c:v','copy','-movflags','+faststart',str(out)],check=True)
    print(n,'格',f'{n/FPS:.2f} 秒')


def cover(*_):
    """封面：竖的用片尾那面墙，横的另拍一张底图（desk.py cover）"""
    a, b = Image.open(DESK/'photo-end.png').convert('RGB'), Image.open(DESK/'photo-cover.png').convert('RGB')
    def out(im, box, size, name):
        im = im.crop([round(v*im.width/1080) if im is a else round(v*im.width/1440) for v in box]).resize(size,Image.LANCZOS)
        Image.fromarray(grade(np.asarray(im))).save(OUT/name,quality=94)
    out(a,(0,0,1080,1920),(1080,1920),'封面-9x16.jpg')
    out(a,(0,80,1080,1520),(1080,1440),'封面-3x4.jpg')
    out(b,(0,0,1440,1080),(1440,1080),'封面-4x3.jpg')


def show(*_):
    for name,a,b in plan():
        print(f'{name:9}{a:6}{b:6}  {a/FPS:6.2f}–{b/FPS:5.2f} 秒  拍内 {a%30:2}',[(a+m[0],m[1],m[2] if m[1]=='say' else '') for m in tape(name)['marks'] if m[1] in ('say','cut','photo','land')])


if __name__=='__main__':
    a = [v for v in sys.argv[1:] if v!='--draft']
    dict(cut=cut,part=part,at=at,cover=cover,plan=show)[a[0]](*a[1:])
