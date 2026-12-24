"""《水族箱》的声音：python -X utf8 tools/promo/desk_score.py [--draft] → .tmp/promo/desk-music.wav、desk-hands.wav
每分 120 拍，电钢琴、贝斯加轻鼓，全部公式合成，没有外来素材。落食、吃食、拍水和水声用程序自己的 src/sound.js 算，时刻照录制时记下的放。
灯调暗时音乐跟着闷下去，开回日光再亮出来；换缸落在拍上。desk-hands 只有操作声和水声，留给在抖音里另配歌。"""
import json
import subprocess
import sys
import wave
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parent))
from desk_cut import FLASH, FLY, HOLD, FPS, ROOT, TOTAL, W, clicks, plan, snap, tape
from light_score import loud
from score import SR, band, bass, fftconvolve, hz, shaker

LEN = TOTAL()/FPS
BEAT, N, TAIL = .5, int(LEN*SR), int(3*SR)
rng = np.random.default_rng(120)
T = np.arange(N+TAIL)/SR
WILD = dict(outdoor='wild',lotus='wild',river='flow',stream='flow')           # 各场用哪种水声，其余是鱼缸


class Bus:
    """一条干声、一条送混响"""
    def __init__(self):
        self.dry, self.wet = np.zeros((2,N+TAIL)), np.zeros((2,N+TAIL))

    def put(self, x, t, pan=0., send=.2, gain=1.):
        i = max(0,int(t*SR))
        side = np.array([np.cos((pan+1)*np.pi/4),np.sin((pan+1)*np.pi/4)])[:,None]*1.2
        x = x*gain if x.ndim==2 else side*x*gain
        x = x[:,:max(0,N+TAIL-i)]
        self.dry[:,i:i+x.shape[1]] += x
        self.wet[:,i:i+x.shape[1]] += x*send

    def mix(self, ir):
        return self.dry+np.array([fftconvolve(w,r)[:N+TAIL] for w,r in zip(self.wet,ir)])*.5


# —— 乐器 ——
def rhodes(m, dur, v=.5):
    """电钢琴：音叉的钟声头 + 圆的身子，弹得重时才有一点毛边"""
    t = np.arange(int((dur+.35)*SR))/SR
    f = hz(m)
    head = .9*v*np.exp(-t*9)*np.sin(2*np.pi*f*14.02*t)*(f<700)
    body = np.sin(2*np.pi*f*t+(.35+1.5*v)*np.exp(-t*2.6)*np.sin(2*np.pi*f*t)+.25*head)
    x = body*np.exp(-t*(.9+f/900))+.10*np.sin(4*np.pi*f*t)*np.exp(-t*3)
    off = np.clip((dur+.35-t)/.33,0,1)
    return x*(1-np.exp(-t*380))*off*off*(1+.05*np.sin(2*np.pi*4.6*t))*v*.42


def pluck(m, v=.3):
    """拇指琴一类的短音，挑旋律用"""
    t = np.arange(int(1.1*SR))/SR
    f = hz(m)
    tap = band(rng.normal(size=len(t)),900,3800)*np.exp(-t*210)*.25
    return v*(np.sin(2*np.pi*f*t)*np.exp(-t*5.2)+.30*np.sin(2*np.pi*f*5.4*t)*np.exp(-t*26)+tap)*(1-np.exp(-t*900))


def kick(v=.5):
    t = np.arange(int(.32*SR))/SR
    return v*(np.sin(2*np.pi*(52*t+3.4*(1-np.exp(-t*34))))*np.exp(-t*12)+.10*band(rng.normal(size=len(t)),1200,4200)*np.exp(-t*260))


def rim(v=.2):
    """鼓边，比军鼓轻"""
    t = np.arange(int(.16*SR))/SR
    return v*(np.sin(2*np.pi*430*t)*np.exp(-t*60)+.6*np.sin(2*np.pi*1720*t)*np.exp(-t*95)+.5*band(rng.normal(size=len(t)),1800,7000)*np.exp(-t*70))


def snare(v=.2):
    t = np.arange(int(.22*SR))/SR
    return v*(.6*np.sin(2*np.pi*190*t)*np.exp(-t*30)+.8*band(rng.normal(size=len(t)),900,7500)*np.exp(-t*24))


def sweep(v=.1):
    """甩镜的风声，很短，最响处对着拍"""
    n = int(.34*SR)
    x, u = rng.normal(size=n), np.linspace(0,1,n)
    return v*(band(x,300,1400)+.5*band(x,1400,5200)*u)*np.exp(-((u-.52)/.20)**2)


# —— 程序自己的声音 ——
def own():
    """让 node 跑一遍程序的 sound.js，拿到落食、吃食、拍水、敲玻璃和三种水声"""
    out = ROOT/'.tmp/promo/own'
    out.mkdir(parents=True,exist_ok=True)
    js = f"""import {{ writeFileSync }} from 'node:fs';
const m = await import({json.dumps((ROOT/'desktop/src/sound.js').as_uri())}), save = (n, p) => {{ const o = new Float32Array(p[0].length*2); o.set(p[0]); o.set(p[1],p[0].length); writeFileSync({json.dumps(out.as_posix())}+'/'+n+'.f32', o); }};
for(let k=1;k<6;k++){{ save('sip'+k,m.sipClip({SR},k)); if(k<4){{ save('plop'+k,m.plopClip({SR},k)); save('slap'+k,m.slapClip({SR},k)); }} }}
save('tank',m.waterLoop({{ sr:{SR}, sec:14, seed:5, air:true }})); save('wild',m.waterLoop({{ sr:{SR}, sec:14, seed:6, air:false, wild:true }})); save('flow',m.waterLoop({{ sr:{SR}, sec:14, seed:7, air:false, flow:true }}));"""
    subprocess.run(['node','--input-type=module','-e',js],check=True)
    return {p.stem:np.fromfile(p,'<f4').reshape(2,-1).astype(float) for p in out.glob('*.f32')}


def tap(up=False, v=1.):
    """鼠标微动：按下脆一点，松开轻一点"""
    t = np.arange(int(.06*SR))/SR
    n = band(rng.normal(size=len(t)),1700,7200)*np.exp(-t*(520 if up else 380))
    return v*((.5 if up else 1.)*n+(.16 if up else .32)*np.sin(2*np.pi*(410 if up else 330)*t)*np.exp(-t*190))


def shutter():
    t = np.arange(int(.22*SR))/SR
    one = lambda d,a,f: a*np.exp(-np.clip(t-d,0,None)*f)*(t>=d)*band(rng.normal(size=len(t)),700,6500)
    return one(0,1,190)+one(.052,.75,120)+.5*np.sin(2*np.pi*160*t)*np.exp(-t*50)


def paper():
    """照片贴到墙上"""
    t = np.arange(int(.20*SR))/SR
    return band(rng.normal(size=len(t)),350,3000)*np.exp(-t*48)+.7*np.sin(2*np.pi*120*t)*np.exp(-t*40)


def span():
    """水声在成片里的安排：[(哪种, 起, 止)]"""
    out = []
    for name,a,b in plan():
        kind = WILD.get(name,'tank')
        if out and out[-1][0]==kind:
            out[-1][2] = b/FPS
        else:
            out.append([kind,a/FPS,b/FPS])
    return out


def hands():
    """操作声（送进混响前的两条轨）和垫底的水声"""
    b, lib, bed = Bus(), own(), np.zeros((2,N+TAIL))
    for kind,a,z in span():
        loop = np.tile(lib[kind],(1,int(LEN/14)+2))[:,:N+TAIL]
        env = np.clip((T-a+.12)/.24,0,1)*np.clip((z+.12-T)/.24,0,1) if z<LEN-.05 else np.clip((T-a+.12)/.24,0,1)
        env = env if a>0 else env.clip(0,1)*0+np.clip((z+.12-T)/.24,0,1)
        g = {'tank':.0075,'wild':.0060,'flow':.0095}[kind]                       # 垫在底下，别盖过点击声
        bed += loop/np.sqrt((loop**2).mean())*env*g
    for name,a,z in plan():
        q = tape(name)
        side = lambda x: float(np.clip(x/W*1.4-.7,-.7,.7))
        last = -1
        for m in q['marks']:
            t = (a+m[0])/FPS
            if m[0]+a>z+12:
                continue
            if m[1]=='down':
                b.put(tap(),t,side(m[3]),.10,.17)
            elif m[1]=='up':
                b.put(tap(True),t,side(m[3]),.10,.17)
            elif m[1]=='wheel':
                for k in range(9):
                    b.put(tap(True),t+.06+k*.105,side(m[3]),.05,.05)
        for f,kind,x in q.get('ears',[]):
            t = (a+f)/FPS
            if kind=='knock' or a+f>z or kind=='sip' and t-last<.07:
                continue
            last = t if kind=='sip' else last
            n = {'sip':5,'plop':3,'slap':3}[kind]
            b.put(lib[f'{kind}{rng.integers(1,n+1)}'],t,0,.15,{'sip':.9,'plop':1.7,'slap':1.5}[kind]*rng.uniform(.8,1.15))
    _, down = snap()
    b.put(shutter(),(down+FLASH)/FPS,.3,.25,.20)
    b.put(paper(),(down+FLASH+HOLD+FLY-1)/FPS,.35,.30,.30)
    return b, bed


# —— 音乐 ——
CHORDS = [(36,[64,67,71,74]),(33,[64,67,71,72]),(29,[64,67,69,72]),(31,[62,65,69,72])]      # C△9、Am9、F△9、G11，一小节一个
TUNE = {0:[(0,79),(1.5,76),(2.5,74)],1:[(.5,72),(1.5,74),(3,76)],2:[(0,81),(1.5,79),(2.5,76)],3:[(.5,74),(2,79),(3.5,76)]}


def cues():
    """音乐要跟着变的几处（秒）：暗、开回日光、深海蓝、往下点、锦鲤池、按快门、照片落墙"""
    first = [m[0]/FPS for m in tape('classic')['marks'] if m[1]=='down'][:3]
    p = {n:a/FPS for n,a,_ in plan()}
    blue = p['reef']+[m[0] for m in tape('reef')['marks'] if m[1]=='down'][1]/FPS
    _, down = snap()
    return dict(dusk=first[0],night=first[1],day=first[2],blue=blue,run=p['planted'],last=p['outdoor'],snap=down/FPS,land=(down+FLASH+HOLD+FLY-1)/FPS)


def music():
    b, c = Bus(), cues()
    human = lambda v: rng.normal(0,.006)+v
    bars = int(np.ceil(c['land']/2))+1
    stop = c['snap']-.02                                                      # 按快门那一下乐队停住，照片落墙时再给最后一个和弦
    for k in range(bars):
        t0 = k*2
        root, up = CHORDS[k%4]
        full = t0>=c['day']-.3
        run = c['run']-.3<=t0+.01<c['last']
        for at,dur,v,part in ((0,.85,.50,up),(1.5,.40,.34,up[1:]),(2.5,.80,.40,up)) if not run else ():
            t = t0+at*BEAT
            if t<stop:
                for i,m in enumerate(part):
                    b.put(rhodes(m,dur,v*rng.uniform(.88,1.08)),human(t+i*.009),-.25+.16*i,.22,.62)
        for at,m,dur in ((0,root,.42),(1.5,root,.20),(2,root+7,.35),(3.5,root+12,.18)):
            t = t0+at*BEAT
            if full and t<stop:
                b.put(bass(m+(12 if m<33 else 0),dur,.34),human(t),0,.04)
        for s in range(8):
            t = t0+s*.25
            if not full or t>=stop:
                continue
            soft = c['blue']<=t<c['run']-.05                                 # 深海蓝那段鼓退到很轻
            if s in (0,5) or s==3 and k%2:
                b.put(kick(.40 if not soft else .22),human(t),0,.03)
            if s in (2,6):
                b.put(rim(.19 if not soft else .10) if not run else snare(.15),human(t),.12,.22)
            b.put(shaker((.105 if s%2 else .070)*(.6 if soft else 1)),human(t+(.018 if s%2 else 0)),.35,.10)
        for at,m in TUNE[k%4]:
            t = t0+at*BEAT
            if t0>=6 and t<stop and not run and not c['blue']<=t<c['blue']+1.0:
                b.put(pluck(m,.17*rng.uniform(.85,1.1)),human(t),.28 if k%2 else -.28,.45)
    # 往下点：一口缸一个和弦，一级一级往上走
    climb = [(41,[60,64,69]),(43,[62,67,71]),(45,[64,69,72]),(47,[62,67,74]),(48,[67,72,76]),(50,[69,74,77]),(52,[71,76,79]),(53,[72,77,81]),(55,[74,79,83])]
    for (name,a,_),(r,up) in zip(plan()[2:11],climb):
        t = (a+6)/FPS
        for i,m in enumerate(up):
            b.put(rhodes(m,.40,.62),t+i*.004,-.2+.2*i,.25,.75)
        b.put(pluck(up[-1]+12,.16),t,.2,.5)
        b.put(bass(r-(0 if r<48 else 12),.32,.32),t,0,.04)
    for _,a,_ in plan()[1:12]:
        b.put(sweep(.085),(a+6)/FPS-.18,0,.15)
    for i,m in enumerate([48,64,67,71,74,79]):                                # 照片落墙：收在 C△9
        b.put(rhodes(m,3.0,.60),c['land']+i*.022,-.3+.12*i,.40,.80)
    b.put(bass(36,2.2,.36),c['land'],0,.05)
    b.put(kick(.36),c['land'],0,.05)
    b.put(pluck(83,.16),c['land']+.5,.2,.6)
    b.put(pluck(86,.13),c['land']+1.0,-.2,.6)
    return b, c


def save(x, name, target):
    for _ in range(3):
        x = np.tanh(x*10**((target-loud(x))/20)/.92)*.87
    x[:,:int(.004*SR)] *= np.linspace(0,1,int(.004*SR))
    x[:,-int(.35*SR):] *= np.linspace(1,0,int(.35*SR))**1.5
    path = ROOT/f'.tmp/promo/desk-{name}.wav'
    with wave.open(str(path),'wb') as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(SR)
        f.writeframes((x.T*32767).astype('<i2').tobytes())
    rms = [20*np.log10(np.sqrt((x[:,int(a*SR):int((a+1)*SR)]**2).mean())+1e-9) for a in range(int(LEN))]
    print(path,f'{x.shape[1]/SR:.2f} 秒 {loud(x):.1f} LUFS 峰值 {20*np.log10(abs(x).max()):.1f} dB','每秒',' '.join(f'{r:.0f}' for r in rms))


def main():
    t = np.arange(int(1.6*SR))/SR
    ir = np.array([band(rng.normal(size=len(t)),220,6000)*np.exp(-t*4.2)*(1-np.exp(-t*90)) for _ in range(2)])
    ir /= np.sqrt((ir**2).sum(1,keepdims=True))
    b, c = music()
    taps, bed = hands()
    m, fx = b.mix(ir), taps.mix(ir)
    # 灯暗音乐也闷：黄昏收一半，夜灯只剩低处，日光一下全开；深海蓝再闷一次，浅一些
    line = lambda *k: np.interp(T,[a for a,_ in k],[v for _,v in k])
    dark = np.array([band(q,hi=420) for q in m])
    mid = np.array([band(q,hi=1500) for q in m])
    a = line((0,0),(c['dusk'],0),(c['dusk']+.5,1),(c['day'],1),(c['day']+.35,0),(c['blue'],0),(c['blue']+.7,.62),(c['run']-.1,.62),(c['run']+.15,0))
    n = line((0,0),(c['night'],0),(c['night']+.4,1),(c['day'],1),(c['day']+.35,0))
    m = m*(1-a)+mid*(a-np.minimum(a,n*.85))+dark*1.35*np.minimum(a,n*.85)
    m, fx, bed = (np.array([band(q-.55*band(q,hi=150,order=1),lo=34) for q in x[:,:N]]) for x in (m,fx,bed))
    m = m+.8*np.array([band(q,lo=3200) for q in m])                          # 手机喇叭上提一点亮度
    fx *= .30/np.quantile(abs(fx),.9998)
    print('点击和落食的峰值',round(float(abs(fx).max()),2),'水声',round(20*np.log10(np.sqrt((bed**2).mean())),1),'dB')
    save(m/np.sqrt((m**2).mean())*.10+fx*.62+bed*.8,'music',-14.5)
    save(fx+bed,'hands',-23)
    print({k:round(v,2) for k,v in c.items()})


if __name__=='__main__':
    main()
