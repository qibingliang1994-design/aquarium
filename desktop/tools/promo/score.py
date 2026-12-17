"""宣传片配乐：python tools/promo/score.py → .tmp/promo/score.wav。全部用公式合成，没有外来素材，不涉及版权。
D 大调 72 拍，一小节 3.333 秒 = 200 帧；段落与 cut.py 的分镜共用 plan.py，画面切换都落在小节线上。"""
import sys
import wave
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parent))
from plan import ROOT, BAR, BEAT, TAIL, TOTAL, COMPARE, DETAIL, NINE, END, wipes
try:
    from scipy.signal import fftconvolve, butter, sosfilt
except ImportError:
    sys.path.append(str(ROOT/'.tmp/stones/lib'))
    from scipy.signal import fftconvolve, butter, sosfilt

SR = 48000
N = int((TOTAL+TAIL)*SR)
rng = np.random.default_rng(72)
hz = lambda m: 440*2**((m-69)/12)
dry, wet = np.zeros((2,N)), np.zeros((2,N))


def put(x, t, pan=0., send=.4, gain=1.):
    """x 放到 t 秒处；pan −1 左 … 1 右；send 是送进混响的量"""
    i = int(t*SR)
    x = x[:max(0,N-i)]*gain
    side = np.array([np.cos((pan+1)*np.pi/4),np.sin((pan+1)*np.pi/4)])[:,None]
    dry[:,i:i+len(x)] += side*x
    wet[:,i:i+len(x)] += side*x*send


def band(x, lo=None, hi=None, order=2):
    kind, f = ('bandpass',[lo,hi]) if lo and hi else ('highpass',lo) if lo else ('lowpass',hi)
    return sosfilt(butter(order,f,kind,fs=SR,output='sos'),x)


def piano(m, dur=4., v=.6):
    """毡布钢琴：非谐泛音，高次衰减快；力度小时泛音少"""
    t = np.arange(int(dur*SR))/SR
    f, x = hz(m), np.zeros(int(dur*SR))
    for k in range(1,11):
        fk = f*k*np.sqrt(1+.00035*k*k)
        if fk>9000:
            break
        x += np.sin(2*np.pi*fk*t+rng.uniform(0,6.28))*k**-(1.9-.7*v)*(.75*np.exp(-t*(1.1+.45*k)*(f/260)**.4)+.25*np.exp(-t*.5*(1+.2*k)))
    tap = band(rng.normal(size=len(t)),200,1800)*np.exp(-t*90)*.10
    x = (x+tap)*(1-np.exp(-t*420))
    return x*np.minimum(1,(dur-t)/.25)*v


def pad(notes, dur, bright=900.):
    t = np.arange(int(dur*SR))/SR
    out = np.zeros((2,len(t)))
    for m in notes:
        for ch in (0,1):
            for d in (-.06,.05,.11):
                f = hz(m+d*(1 if ch else -1))
                ph = rng.uniform(0,6.28)
                out[ch] += sum(np.sin(2*np.pi*f*k*t+ph*k)/k**1.5 for k in range(1,7))
    env = np.minimum(1,t/1.1)*np.minimum(1,(dur-t)/1.3)
    return np.array([band(c,hi=bright) for c in out])*env*(1+.08*np.sin(2*np.pi*.21*t))


def lay_pad(notes, t, dur, gain, bright=900.):
    x = pad(notes,dur,bright)*gain
    i = int(t*SR)
    x = x[:,:N-i]
    dry[:,i:i+x.shape[1]] += x*.7
    wet[:,i:i+x.shape[1]] += x*.6


def bell(m, v=.2):
    t = np.arange(int(3.5*SR))/SR
    return v*sum(a*np.sin(2*np.pi*hz(m)*r*t)*np.exp(-t*d) for r,a,d in ((1,1,1.3),(2.0,.35,2.4),(3.01,.18,4),(5.4,.08,8)))*(1-np.exp(-t*600))


def bass(m, dur, v=.3):
    t = np.arange(int(dur*SR))/SR
    return v*(np.sin(2*np.pi*hz(m)*t)+.22*np.sin(4*np.pi*hz(m)*t))*(1-np.exp(-t*60))*np.exp(-t*.45)*np.minimum(1,(dur-t)/.2)


def kick(v=.5):
    t = np.arange(int(.5*SR))/SR
    return v*np.sin(2*np.pi*(46*t+4.2*(1-np.exp(-t*26))))*np.exp(-t*8.5)


def shaker(v=.05):
    t = np.arange(int(.12*SR))/SR
    return v*band(rng.normal(size=len(t)),6500)*np.exp(-t*42)*(1-np.exp(-t*300))


def bubble(v=.05):
    t = np.arange(int(.14*SR))/SR
    f0 = rng.uniform(420,1100)
    return v*np.sin(2*np.pi*f0*(t+1.9*t*t))*np.exp(-t*34)*(1-np.exp(-t*500))


def whoosh(dur, v=.16):
    """扫光声：噪声带通从低扫到高，再收住"""
    n = int(dur*SR)
    x, u = rng.normal(size=n), np.linspace(0,1,n)
    parts = [band(x,f,f*1.9) for f in (260,520,1000,1900,3600)]
    c = u*4.2
    return v*sum(p*np.exp(-((c-k)/.85)**2) for k,p in enumerate(parts))*np.sin(np.pi*u)**1.4


# 每小节的和弦：根音（低音）与上方音
D, BM, G, A, EM, DF = (38,[62,66,69,76]), (35,[62,66,69,73]), (31,[62,66,69,71]), (33,[61,64,69,76]), (40,[62,67,71,78]), (30,[62,66,69,74])
CHORDS = [D,G,D, D,BM,G,A,D,BM,G,A, EM,G,DF,A,BM,G, G,A,BM,A, D,D]


def main():
    for b,(root,top) in enumerate(CHORDS):
        t, first = b*BAR, b==0
        lay_pad([root+12,*top[:3]],t,BAR+1.2,.010 if first else .016+.006*(DETAIL<=b<END),420 if first else 1100+500*(b>=DETAIL))
        if b==1:
            continue
        if first:                                                # 升级前：只有几个远远的单音
            for k,m in ((0,74),(2,69),(3,66)):
                put(piano(m,4,.22),t+k*BEAT,-.2,.9)
            continue
        if b<COMPARE:
            continue
        # 琶音：八分音符上行再回落；特写段加高八度的应答
        walk = [top[0]-12,top[1],top[2],top[3],top[2],top[1],top[3],top[2]] if b<END else [top[0]-12,top[2],top[3]]
        for k,m in enumerate(walk):
            put(piano(m,3.2,.34+.10*(k%4==0)+.05*rng.random()),t+k*BEAT/2+rng.uniform(0,.008),-.35+.1*k,.42)
        put(piano(root+12,4.5,.42),t,0,.3)
        put(bass(root+12 if root<35 else root,BAR,.17),t,0,.05)
        if DETAIL<=b<END:
            for k in (0,2):
                put(kick(.30),t+k*BEAT,0,.08)
            for k in range(8):
                put(shaker(.030 if k%2 else .016),t+k*BEAT/2,.3,.2)
            for k,m in ((1.5,top[3]+12),(3,top[2]+12)):
                put(bell(m,.055),t+k*BEAT,.4,.8)
    for k in range(9):                                           # 九缸快剪：一拍一个亮点
        put(bell([74,76,78,81,83,81,78,81,86][k],.12),NINE*BAR+k*BEAT,-.5+k/8,.7)
        put(kick(.20),NINE*BAR+k*BEAT,0,.08)
    for t in (2*BAR,END*BAR):                                    # 片名、片尾：和弦一起落下
        for j,m in enumerate((38,50,57,62,66,69,76)):
            put(piano(m,6,.62),t+j*.012,-.4+j*.13,.6)
        put(kick(.55),t,0,.3)
        put(bell(86,.10),t+.02,.3,.9)
    for t,dur in wipes():
        put(whoosh(dur+.5,.20),t-.1,0,.45)
    for t in np.sort(np.concatenate([rng.uniform(0,BAR*1.2,7),rng.uniform(BAR*2.5,TOTAL-2,46)])):      # 零星气泡，两三个一串
        for k in range(rng.integers(1,4)):
            put(bubble(rng.uniform(.012,.035)),t+k*rng.uniform(.05,.11),rng.uniform(-.8,.8),.5)
    t = np.arange(int(3.6*SR))/SR                                # 混响：指数衰减的立体声噪声，高频先没
    ir = np.array([band(rng.normal(size=len(t)),180,5200)*np.exp(-t*1.75)*(1-np.exp(-t*70)) for _ in range(2)])
    ir /= np.sqrt((ir**2).sum(1,keepdims=True))
    mix = dry+np.array([fftconvolve(w,i)[:N] for w,i in zip(wet,ir)])*.62
    mix = np.array([band(c,32) for c in mix])
    u = np.arange(N)/SR
    mix *= np.minimum(1,u/.4)*np.clip((TOTAL+TAIL-u)/2.6,0,1)
    mix = np.tanh(mix/np.percentile(abs(mix),99.9)*.80)*.86
    path = ROOT/'.tmp/promo/score.wav'
    with wave.open(str(path),'wb') as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(SR)
        f.writeframes((mix.T*32767).astype('<i2').tobytes())
    print(path,f'{N/SR:.1f} 秒')


if __name__=='__main__':
    main()
