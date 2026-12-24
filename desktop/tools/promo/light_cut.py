"""《一粒光》后期：python tools/promo/light_cut.py screen|cut|cover
screen 把池塘横幅画面拆成屏幕贴图，光灭的那一刻在原处留下鼠标箭头；cut 接三场、调色、上字幕、配声音，出两版成片：带配乐的，和只有环境声、留给另配歌的；cover 用池塘静帧出三种比例的封面。"""
import shutil
import subprocess
import sys
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[3]
FILM = ROOT/'.tmp/promo/film'
IN, CLICK = 117, 117                                                    # 池塘第几格开始放进屏幕、进屏幕后第几格点下鼠标


def arrow(h):
    """系统鼠标箭头：白底黑边，尖在左上角；返回图和尖的位置"""
    k, pad = 4, 24
    p = [(0,0),(0,17.2),(3.9,13.6),(6.6,19.8),(9.4,18.6),(6.8,12.6),(12,12.2)]
    s = h/20*k
    q = [(x*s+pad*k,y*s+pad*k) for x,y in p]
    size = (int(12*s+2*pad*k),int(20*s+2*pad*k))
    dark = Image.new('L',size,0)
    ImageDraw.Draw(dark).polygon([(x+.5*s,y+.9*s) for x,y in q],fill=150)
    dark = dark.filter(ImageFilter.GaussianBlur(1.0*s))
    im = Image.merge('RGBA',[Image.new('L',size,0)]*3+[dark])
    d = ImageDraw.Draw(im)
    d.polygon(q,fill=(246,247,250,255))
    d.line(q+q[:2],fill=(8,8,10,255),width=round(.95*s),joint='curve')
    return im.resize((size[0]//k,size[1]//k),Image.LANCZOS), pad


def screen():
    out = FILM/'screen'
    out.mkdir(exist_ok=True)
    subprocess.run(['ffmpeg','-v','error','-y','-i',str(FILM/f'pond-wide-{IN:04d}.mp4'),'-start_number','0','-compression_level','1',str(out/'%04d.png')],check=True)

    def mark(f):
        a = f-CLICK
        file = out/f'{f:04d}.png'
        im = Image.open(file).convert('RGB')
        k = {0:.80,1:.80,2:.84,3:.92}.get(a,1)                          # 点下去缩一下
        m, pad = arrow(round(165*k))
        m.putalpha(m.getchannel('A').point(lambda v:int(v*min(1,(a+1)/3))))
        im.paste(m,(im.width//2-pad,im.height//2-pad),m)
        im.save(file,compress_level=1)
    todo = [int(p.stem) for p in out.glob('*.png') if int(p.stem)>=CLICK]
    with ThreadPoolExecutor(8) as ex:
        list(ex.map(mark,todo))
    print('屏幕贴图',len(list(out.glob('*.png'))))


# —— 合成 ——
W, H, FPS = 1080, 1920, 30
REEF, POND, ROOM = 495, IN, 177                                        # 三场各多少格
A, B = REEF, REEF+POND                                                 # 两个接口：撞进光里、退出屏幕
TOTAL = A+POND+ROOM
WORDS = [(.55,2.55,'我往海里 放了一粒光'),(2.85,4.3,'有一条鱼 跟来了'),(4.65,6.2,'然后 是一群'),(7.55,8.8,'洞里还有一条 没睡',560),
         (12.2,14.9,'它去哪儿 它们就去哪儿'),(21.25,23.3,'这片海 没有一滴水'),(24.5,26.2,'那粒光 是你的鼠标',1470)]
TEXT_Y, FONT = 1300, 'C:/Windows/Fonts/NotoSerifSC-VF.ttf'


def words():
    """字幕：细宋体、字距放宽，一个字一个字亮起来，整句一起淡掉。返回 {格: (左, 上, 图)}"""
    font = ImageFont.truetype(FONT,54)
    font.set_variation_by_axes([380])
    out = {}
    for t0,t1,s,*y in WORDS:
        step = [26 if c==' ' else 54+9 for c in s]
        w, x0 = sum(step)-9, 40
        glyph = []
        for k,c in enumerate(s):
            g = Image.new('L',(w+80,130),0)
            if c!=' ':
                ImageDraw.Draw(g).text((x0+sum(step[:k]),24),c,font=font,fill=255)
            glyph.append(np.asarray(g,np.float32)/255)
        for f in range(round(t0*FPS),round(t1*FPS)+1):
            t, a = f/FPS-t0, np.zeros_like(glyph[0])
            for k,g in enumerate(glyph):
                u = np.clip((t-.05*k)/.45,0,1)
                a = a+g*u*u*(3-2*u)
            v = np.clip((t1-f/FPS)/.35,0,1)
            out[f] = ((W-w)//2-x0,(y or [TEXT_Y])[0],a*v*v*(3-2*v))
    return out


def blur(x, s):
    """大半径柔光：缩小再高斯再放大，够用且快"""
    im = Image.fromarray((np.clip(x,0,1)*255).astype(np.uint8)).resize((x.shape[1]//4,x.shape[0]//4),Image.BOX).filter(ImageFilter.GaussianBlur(s/4))
    return np.asarray(im.resize((x.shape[1],x.shape[0]),Image.BILINEAR),np.float32)/255


def curves():
    """调色曲线：黑位微微托起偏青，亮部收肩偏暖，中间加一点反差"""
    v = np.linspace(0,1,256)
    c = v-.050*np.sin(2*np.pi*v)                                            # 轻 S
    c = np.where(c>.86,.86+(1-np.exp(-(c-.86)/.13))*.18,c)
    sh, hi = (1-v)**4, np.clip((v-.45)/.55,0,1)
    return np.stack([c+sh*.004+hi*.010,c+sh*.008+hi*.002,c+sh*.015-hi*.016],1).astype(np.float32)


CURVE = curves()
yy, xx = np.mgrid[0:H,0:W].astype(np.float32)
VIG = (1-.30*np.clip((((xx-W/2)/(W*.72))**2+((yy-H/2)/(H*.62))**2),0,1.2)**1.4)[...,None]
LINE = words()


def flash(f):
    """撞进光里的那几格：两边的光斑融成一片暖白"""
    d = f-A+.5
    return float(np.exp(-(d/(3.2 if d<0 else 5.0))**2))*.92


def grade(f, x):
    """一格画面（0–255）调色、柔光、暗角、颗粒、字幕"""
    x = np.stack([CURVE[:,c][x[...,c]] for c in range(3)],-1)
    lift = np.clip((f-A-50)/90,0,1)                                         # 月夜和房间在手机上偏暗，慢慢提一档，高光不动
    x = 1-(1-x)**(1+1.0*lift*lift*(3-2*lift))
    y = x@np.array([.2126,.7152,.0722],np.float32)
    x = y[...,None]+(x-y[...,None])*np.array([.93,.96,1.0],np.float32)     # 红收一点，别艳
    glow = blur(np.clip((x-.62)/.38,0,1)*x,46)
    x = 1-(1-x)*(1-glow*np.array([.34,.22,.13],np.float32))
    x = x*VIG
    k = flash(f)
    if k>.004:
        x = x+(np.array([1,.955,.87],np.float32)-x)*k
    end = np.clip((TOTAL-1-f)/17,0,1)                                       # 片尾沉进黑里，接得回第一格
    x = x*(end*end*(3-2*end))*min(1,(f+2)/5)
    if f in LINE:
        x0, y0, a = LINE[f]
        s = np.s_[y0:y0+a.shape[0],x0:x0+a.shape[1]]
        soft = blur(np.pad(a,((60,60),(60,60))),18)
        q = np.s_[y0-60:y0+a.shape[0]+60,max(0,x0-60):min(W,x0+a.shape[1]+60)]
        cut = soft[:,max(0,60-x0):max(0,60-x0)+q[1].stop-q[1].start]
        x[q] *= 1-np.clip(cut*1.5,0,.55)[...,None]
        x[s] = x[s]+(np.array([.965,.955,.93],np.float32)-x[s])*(a*.96)[...,None]
    r = np.random.default_rng(f)
    g = np.asarray(Image.fromarray(r.normal(size=(H*2//3,W*2//3)).astype(np.float32)).resize((W,H),Image.BICUBIC))
    x = x+(g*(.0055-.003*np.clip(y,0,1)))[...,None]                         # 颗粒：暗部多、亮部少，只够把蓝色渐变的断层打散；再重平台转码就糊
    return (np.clip(x,0,1)*255+.5).astype(np.uint8)


def read(path, skip=0):
    """逐格读一段素材，从第 skip 格起"""
    seq = '%' in str(path)
    src = ['-framerate',str(FPS),'-start_number',str(skip),'-i',str(path)] if seq else ['-ss',f'{max(0,skip-.5)/FPS:.5f}','-i',str(path)]
    p = subprocess.Popen(['ffmpeg','-v','error',*src,'-vf','null' if seq else 'scale=in_color_matrix=bt709:in_range=tv','-pix_fmt','rgb24','-f','rawvideo','-'],stdout=subprocess.PIPE)
    try:
        while len(b := p.stdout.read(W*H*3))==W*H*3:
            yield np.frombuffer(b,np.uint8).reshape(H,W,3)
    finally:
        p.kill()


def clips(name, first, lo, hi):
    """分段拍的素材，文件名带起始格号；first 是这一场在成片里的第一格。给出 [lo, hi) 里的每一格"""
    files = sorted(FILM.glob(f'{name}-[0-9][0-9][0-9][0-9].mp4'))
    starts = [first+int(p.stem[-4:]) for p in files]
    for p,a,b in zip(files,starts,starts[1:]+[hi]):
        if a<hi and b>lo:
            f = max(lo,a)
            for x in read(p,f-a):
                if f>=min(b,hi):
                    break
                yield f, x
                f += 1
            assert f==min(b,hi),f'{p.name} 少了第 {f} 格往后的画面'


MELT = 8                                                                # 退出屏幕处叠化几格：两边内容本来就对得上，只为化掉清晰度的差


def frames(lo=0, hi=TOTAL):
    """按成片顺序给出 [lo, hi) 的每一格"""
    if lo<A:
        yield from clips('reef',0,lo,min(hi,A))
    if lo<B+MELT and hi>A:
        tail = dict(clips('pond',A,max(lo,B),B+MELT)) if hi>B else {}
        if lo<B:
            yield from clips('pond',A,max(lo,A),min(hi,B))
    else:
        tail = {}
    if hi>B:
        f = max(lo,B)
        for x in read(FILM/'room/%04d.png',f-B):
            if f>=hi:
                break
            if f in tail:
                u = (f-B+1)/(MELT+1)
                x = (tail[f]*(1-u)+x*u).astype(np.uint8)
            yield f, x
            f += 1
        assert f==hi,f'房间少了第 {f} 格往后的画面'


def part(lo, hi):
    """合成 [lo, hi) 这一段，单独成一个文件"""
    lo, hi = int(lo), int(hi)
    enc = subprocess.Popen(['ffmpeg','-y','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-framerate',str(FPS),'-i','-','-vf','scale=out_color_matrix=bt709:out_range=tv',
        '-c:v','libx264','-preset','slow','-crf','16','-profile:v','high','-threads','4','-pix_fmt','yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',str(FILM/f'part-{lo:04d}.mp4')],stdin=subprocess.PIPE)
    with ThreadPoolExecutor(2) as ex:
        wait = deque()
        for f,x in frames(lo,hi):
            wait.append(ex.submit(grade,f,x))
            if len(wait)>4:
                enc.stdin.write(wait.popleft().result().tobytes())
        while wait:
            enc.stdin.write(wait.popleft().result().tobytes())
    enc.stdin.close()
    if enc.wait():
        raise RuntimeError('编码失败')


def cut(only=''):
    """分六段同时合成再接起来。only 给帧号（逗号隔开）就只出静帧拼图，用来看调色"""
    if only:
        want = [int(v) for v in only.split(',')]
        ims = [Image.fromarray(grade(f,x)) for v in want for f,x in frames(v,v+1)]
        s = Image.new('RGB',(480*len(ims),853))
        for k,im in enumerate(ims):
            im.save(FILM/f'cut-{want[k]:04d}.png',compress_level=1)
            s.paste(im.resize((480,853),Image.LANCZOS),(480*k,0))
        s.save(FILM/'cut-at.jpg',quality=92)
        return
    edge = [TOTAL*k//6 for k in range(7)]
    jobs = [subprocess.Popen([shutil.which('python'),'-X','utf8',__file__,'part',str(a),str(b)]) for a,b in zip(edge,edge[1:])]
    if any([j.wait() for j in jobs]):
        raise RuntimeError('有一段没合成出来')
    (FILM/'parts.txt').write_text(''.join(f"file 'part-{a:04d}.mp4'\n" for a in edge[:-1]))
    out = ROOT/'docs/promo/一粒光'
    for wav,name in (('music','一粒光.mp4'),('water','一粒光-只有环境声.mp4')):
        subprocess.run(['ffmpeg','-y','-v','error','-f','concat','-i',str(FILM/'parts.txt'),'-i',str(ROOT/f'.tmp/promo/light-{wav}.wav'),'-map','0:v','-map','1:a','-c:v','copy','-c:a','aac','-b:a','320k','-movflags','+faststart',str(out/name)],check=True)
    print(out,TOTAL,'格')


def cover(tall, wide):
    """封面：tall 是竖幅静帧（出 9:16 和 3:4），wide 是横幅静帧（出 4:3）"""
    def make(path, box, size, y, px, name):
        im = np.asarray(Image.open(path).convert('RGB').crop(box).resize(size,Image.LANCZOS))
        x = 1-(1-np.stack([CURVE[:,c][im[...,c]] for c in range(3)],-1))**1.45
        x = 1-(1-x)*(1-blur(np.clip((x-.62)/.38,0,1)*x,46)*np.array([.34,.22,.13],np.float32))
        font = ImageFont.truetype(FONT,px)
        font.set_variation_by_axes([420])
        t = Image.new('L',size,0)
        for k,c in enumerate('一粒光'):
            ImageDraw.Draw(t).text((size[0]/2+(k-1)*px*1.32,y),c,font=font,fill=255,anchor='mm')
        a = np.asarray(t,np.float32)/255
        x = x*(1-np.clip(blur(a,70)*1.6,0,.6))[...,None]
        x = x+(np.array([.97,.955,.92],np.float32)-x)*a[...,None]
        Image.fromarray((np.clip(x,0,1)*255).astype(np.uint8)).save(ROOT/'docs/promo/一粒光'/name,quality=94)
    w, h = Image.open(wide).size
    make(tall,(0,0,1080,1920),(1080,1920),1625,150,'封面-9x16.jpg')
    make(tall,(0,280,1080,1720),(1080,1440),1330,130,'封面-3x4.jpg')
    make(wide,((w-h)//2,h//8+130,(w+h)//2,h*7//8+130),(1440,1080),985,110,'封面-4x3.jpg')


if __name__=='__main__':
    globals()[sys.argv[1]](*sys.argv[2:])
