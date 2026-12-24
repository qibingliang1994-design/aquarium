"""《一粒光》的声音：python -X utf8 tools/promo/light_score.py → .tmp/promo/light-music.wav、light-water.wav
全部公式合成，没有外来素材。没有鼓点舞曲：水下闷，出水亮，退出屏幕以后池塘的声音缩成一只小喇叭，点鼠标的那一下音乐停住，只剩房间。
光点有自己的声音（泛音嗡鸣，鱼碰到它时一声细铃），左右和远近按画面里的位置算。light-water 只有环境声和音效，留给在抖音里另配歌。"""
import json
import subprocess
import sys
import wave
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parent))
from score import ROOT, SR, band, bell, bubble, fftconvolve, hz, kick, pad, piano, whoosh
from light_shots import SHOTS

CUT, ROOM, CLICK, LEN = 16.5, 20.4, 24.3, 26.3                             # 出水、退出屏幕、点鼠标、结束
N, TAIL = int(LEN*SR), int(4*SR)
rng = np.random.default_rng(7)
T = np.arange(N+TAIL)/SR
line = lambda *k: np.interp(T,[a for a,_ in k],[b for _,b in k])


class Bus:
    """一条干声、一条送混响"""
    def __init__(self):
        self.dry, self.wet = np.zeros((2,N+TAIL)), np.zeros((2,N+TAIL))

    def put(self, x, t, pan=0., send=.4, gain=1.):
        i = int(t*SR)
        side = np.array([np.cos((pan+1)*np.pi/4),np.sin((pan+1)*np.pi/4)])[:,None]*1.2
        x = x*gain if x.ndim==2 else side*x*gain
        x = x[:,:max(0,N+TAIL-i)]
        self.dry[:,i:i+x.shape[1]] += x
        self.wet[:,i:i+x.shape[1]] += x*send

    def mix(self, ir):
        return self.dry+np.array([fftconvolve(w,r)[:N+TAIL] for w,r in zip(self.wet,ir)])*.6


def where():
    """光点在画面里的左右（−1…1）和离镜头多远，每 1/30 秒一个"""
    out = []
    for s,n in ((SHOTS['reef'],495),(SHOTS['pond'],295)):
        for i in range(n):
            q = s.at(i/30,None)
            P, L = np.array(q['pos'],float), np.array(q['lure'],float)
            f = np.array(q['tgt'],float)-P
            f /= np.linalg.norm(f)
            r = np.cross(f,q.get('up',[0,1,0]))
            r /= np.linalg.norm(r)
            z = max((L-P)@f,.05)
            out.append((np.clip((L-P)@r/z/(np.tan(np.radians(q['fov']/2))*.5625),-1.2,1.2),np.linalg.norm(L-P)))
    return np.array(out)[:int(LEN*30)+1]


def touches():
    """礁缸里鱼碰到光的时刻（秒），cine.py --track 记下来的；隔得太近的并成一声，开头那几下由落光的铃声代替"""
    hits = [r['hits'] for r in json.loads((ROOT/'.tmp/promo/film/reef-track.json').read_text())]
    out = []
    for i in range(1,len(hits)):
        if hits[i]>hits[i-1] and i/30>.9 and (not out or i/30-out[-1]>.09):
            out.append(i/30)
    return out


def light(b, high):
    """光点的声音"""
    w = where()
    t = np.arange(len(w))/30
    side, far = np.interp(T,t,w[:,0])*.6, np.interp(T,t,w[:,1])
    near = np.clip(.42/(far+.12),0,1.5)*np.where(T<CUT,1,.8)
    near *= line((0,0),(.25,.2),(1.0,1),(CLICK,1),(CLICK+.03,0),(LEN+4,0))*line((0,1),(ROOM,1),(ROOM+1.6,.35),(LEN+4,.35))
    x = sum(a*np.sin(2*np.pi*f*T+.6*np.sin(2*np.pi*r*T+k)) for k,(f,a,r) in enumerate(((hz(78),.5,.31),(hz(85),.34,.43),(hz(90),.22,.57),(hz(97),.10,.73))))
    x *= near*(.72+.28*np.sin(2*np.pi*5.1*T)*np.sin(2*np.pi*.37*T))*.075
    pan = np.array([np.cos((side+1)*np.pi/4),np.sin((side+1)*np.pi/4)])
    b.dry += pan*x
    b.wet += pan*x*.8
    for t0,m,v in ((.03,102,.040),(.27,98,.046),(.50,97,.052),(.74,93,.058)):                # 光落下来，铃声跟着往下走
        b.put(bell(m,v),t0,-.35+.4*t0,.9)
    last, k = -9, 0
    for s in touches():                                                     # 鱼碰一下光响一声，画面里光同时亮一点；连着碰就一声比一声高。走 high 那条，不过水下的闷音
        k = k+1 if s-last<.55 else 0
        x = bell((86,88,90,93,95,98,100,102)[min(k,7)],(.17 if k==0 else .135)*(1+.4*s/CUT))
        high.put(x*np.exp(-np.arange(len(x))/SR*2.2),s,float(w[int(s*30),0])*.7,.7)
        last = s
    for s in (CUT+1.7,CUT+2.6,CUT+3.9,CUT+5.0,CUT+6.3,CUT+7.1):      # 池塘里没有鱼碰它，只留几声远的
        b.put(bell(rng.choice([90,93,95,98]),.026),s,float(w[int(s*30),0])*.7,.9)


def music():
    b, high = Bus(), Bus()
    for notes,t,d,g,br in (([35,47,54],0,6.8,.050,420),([62,66,73],.6,6,.020,900),([31,43,50],5.6,4.6,.050,380),([62,69],5.8,3.4,.014,800),
                           ([35,47],9.2,3,.045,420),([31,43,50,62],11.2,2.6,.050,700),([33,45,52,64],12.9,2.6,.055,1000),([35,47,54,66,69],14.4,2.7,.060,1500),
                           ([26,38,50,57,66],CUT-.25,5.2,.075,1500),([62,69,76,78],CUT-.1,4.6,.028,3200),([31,43,55,62],ROOM+.2,4.9,.050,650),([66,69,74],ROOM+.3,4.6,.016,1500)):
        b.put(pad(notes,d,br),t,0,.55,g*2.6)
    # 钢琴动机：四个音，出现三次，每次高一点
    for m,t,v in ((78,1.02,.30),(71,1.80,.34),(74,2.28,.32),(78,2.76,.36),(76,3.45,.40),(71,4.35,.36),(74,4.80,.36),(81,5.22,.42),(78,5.95,.34),
                  (62,7.55,.40),(66,8.35,.30),(71,9.95,.32),(74,10.42,.34),(78,10.90,.40),
                  (78,CUT+1.15,.38),(81,CUT+1.62,.38),(86,CUT+2.10,.40),(85,CUT+2.85,.34),
                  (74,ROOM+.95,.32),(73,ROOM+1.75,.28),(69,ROOM+2.65,.30),(78,CLICK+.78,.26)):
        b.put(piano(m,4.5,v),t,.12*(1 if m>75 else -1),.75,1.15)
    for m,v in ((38,.5),(50,.45),(62,.42),(69,.40),(74,.40),(78,.44)):                  # 出水的那个和弦
        b.put(piano(m,6,v),CUT+rng.uniform(0,.03),(m-60)/60,.7,.95)
    # 追逐和聚拢：低音脉搏加越来越密的拨奏
    for s,e,lo,hi,step in ((2.6,5.75,.10,.34,.5556),(11.35,CUT-.35,.16,.62,.5556)):
        for t in np.arange(s,e,step):
            u = (t-s)/(e-s)
            b.put(band(kick(.9),hi=170+260*u),t,0,.12,lo+(hi-lo)*u)
            b.put(band(kick(.6),hi=170+260*u),t+.17,0,.10,(lo+(hi-lo)*u)*.5)
    run = {0:[55,62,66,69,74,69,66,62],1:[57,64,69,73,76,73,69,64],2:[59,66,71,74,78,74,71,66]}
    for k,t in enumerate(np.arange(11.4,CUT-.22,.2778/1.0)):
        u = (t-11.4)/(CUT-11.4)
        m = run[0 if t<13 else 1 if t<14.6 else 2][k%8]
        b.put(piano(m,1.6,.22+.30*u),t,.35*(-1)**k,.5,.50+.60*u)
        if u>.45:
            b.put(piano(m+12,1.2,.2+.2*u),t+.1389,-.35*(-1)**k,.5,.50*u)
    b.put(whoosh(1.5,.50),CUT-1.42,0,.4)                                                # 往光里冲，吸一口气
    light(b,high)
    return b, high


def nature():
    b = Bus()
    under = line((0,1),(CUT-.02,1),(CUT+.02,0),(LEN+4,0))                               # 水下底噪
    for ch in (0,1):
        x = band(rng.normal(size=N+TAIL),35,260)*(.75+.25*np.sin(2*np.pi*.17*T+ch*1.7))
        b.dry[ch] += .20*x*under*line((0,1),(6.6,1),(7.4,.55),(8.8,.55),(9.6,1.1),(LEN+4,1.1))
        b.dry[ch] += .012*band(rng.normal(size=N+TAIL),500,1700)*under*(.6+.4*np.sin(2*np.pi*.23*T+ch))
    b.put(band(kick(.9),hi=240),.02,0,.6,.55)                                             # 第一格就有声音：很低的一声落水
    for s in (.15,.42,1.05,2.7,3.6,4.4,5.3,6.2,7.0,8.9,9.3,10.8,11.9,12.7,13.6,14.3,15.0,15.7):
        for k in range(rng.integers(2,5)):
            b.put(bubble(rng.uniform(.05,.13)),s+k*rng.uniform(.045,.10),rng.uniform(-.7,.7),.4)
    for t,d,v,p in ((2.05,.7,.20,-.3),(4.75,.8,.26,.5),(5.75,1.1,.28,0),(8.62,.65,.62,-.2),(9.45,.9,.24,.4),(11.0,1.0,.28,.3),(12.4,.9,.24,-.5),(13.7,.9,.26,.5),(14.9,.9,.28,-.4)):
        b.put(band(whoosh(d,v),hi=900),t,p,.5)                                          # 鱼从身边过、镜头甩过去
    n = int(1.1*SR)                                                                     # 出水：一声水花，随后安静
    t = np.arange(n)/SR
    for p in (-.6,.6):
        b.put(band(rng.normal(size=n),350,6500)*np.exp(-t*5.5)*(1-np.exp(-t*140))*.20,CUT-.02,p,.5)
    for s in np.sort(CUT+.1+rng.exponential(.30,14)):
        b.put(bubble(rng.uniform(.05,.14)),min(s,CUT+2),rng.uniform(-.7,.7),.5)

    pond = np.zeros((2,N+TAIL))                                                        # 夜里的池塘：细水声和虫鸣
    up = line((0,0),(CUT,0),(CUT+.5,1),(LEN+4,1))
    for ch in (0,1):
        pond[ch] += .040*band(rng.normal(size=N+TAIL),380,2600)*(.6+.4*np.sin(2*np.pi*.31*T+ch*2)*np.sin(2*np.pi*.47*T))
        for f,rate,r,g in ((4180,2.15,19,.030),(4720,1.62,24,.018)):
            chirp = np.clip(np.sin(2*np.pi*rate*(T+ch*.013)),0,1)**.6*np.clip(np.sin(2*np.pi*r*T),0,1)
            pond[ch] += g*(1.1-.4*ch if f<4500 else .7+.4*ch)*chirp*np.sin(2*np.pi*f*T)
    pond *= up
    small = np.array([band(pond.mean(0),700,5200)]*2)*.55                              # 退出屏幕：立体声收成一只小喇叭
    out = line((0,0),(ROOM+.5,0),(ROOM+2.4,1),(LEN+4,1))
    b.dry += pond*(1-out)+small*out*line((0,1),(CLICK,1),(CLICK+.06,.30),(LEN+4,.30))
    b.wet += (pond*(1-out)+small*out)*.25
    room = band(rng.normal(size=N+TAIL),70,240)*.11+.012*np.sin(2*np.pi*100*T)+band(rng.normal(size=N+TAIL),300,1400)*.020      # 机箱风扇
    b.dry += room*out
    n = int(.14*SR)
    t = np.arange(n)/SR
    one = lambda d,a,f: a*np.exp(-np.clip(t-d,0,None)*f)*(t>=d)*band(rng.normal(size=n),1500,6800)
    b.put(one(0,1,430)+one(.0025,.5,260)+one(.085,.55,480)+.5*np.sin(2*np.pi*310*t)*np.exp(-t*160),CLICK-.004,.35,.10,1.25)      # 鼠标：按下、松开
    return b


def loud(x):
    """按 BS.1770 量整段响度：交给 ffmpeg，返回 LUFS"""
    r = subprocess.run(['ffmpeg','-hide_banner','-nostats','-f','f32le','-ar',str(SR),'-ac','2','-i','-','-af','ebur128','-f','null','-'],input=x.T.astype('<f4').tobytes(),capture_output=True)
    return float(r.stderr.decode('utf8','ignore').split('I:')[-1].split('LUFS')[0])


def save(x, name, target):
    for _ in range(3):                                                                # 软限幅会吃掉一点响度，来回校几次
        x = np.tanh(x*10**((target-loud(x))/20)/.92)*.87
    x[:,:int(.004*SR)] *= np.linspace(0,1,int(.004*SR))
    x[:,-int(.12*SR):] *= np.linspace(1,0,int(.12*SR))
    path = ROOT/f'.tmp/promo/light-{name}.wav'
    with wave.open(str(path),'wb') as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(SR)
        f.writeframes((x.T*32767).astype('<i2').tobytes())
    rms = [20*np.log10(np.sqrt((x[:,int(a*SR):int((a+1)*SR)]**2).mean())+1e-9) for a in range(int(LEN))]
    print(path,f'{loud(x):.1f} LUFS 峰值 {20*np.log10(abs(x).max()):.1f} dB','每秒',' '.join(f'{r:.0f}' for r in rms))


def main():
    t = np.arange(int(3.2*SR))/SR
    ir = np.array([band(rng.normal(size=len(t)),180,5200)*np.exp(-t*2.1)*(1-np.exp(-t*60)) for _ in range(2)])
    ir /= np.sqrt((ir**2).sum(1,keepdims=True))
    b, high = music()
    m, fx = b.mix(ir), nature().mix(ir)
    # 水下的音乐蒙一层，出水打开；点鼠标以后连混响一起收掉，只留最后一个钢琴音
    deep = np.array([band(c,hi=1500) for c in m])
    air = line((0,.35),(CUT-.6,.55),(CUT-.05,.8),(CUT+.02,1),(LEN+4,1))
    m = m*air+deep*(1-air)+high.mix(ir)
    m *= line((0,1),(CUT-.10,1),(CUT-.04,.25),(CUT,1),(ROOM+.4,1),(ROOM+2.4,.62),(CLICK-.01,.62),(CLICK+.10,.05),(CLICK+.70,.05),(CLICK+.76,.9),(LEN+4,.9))
    m, fx = (np.array([band(c-.62*band(c,hi=170,order=1),lo=34) for c in x[:,:N]]) for x in (m,fx))        # 手机喇叭放不出两百赫兹以下，把响度让给中频
    save(m+fx,'music',-14.5)
    save(fx,'water',-24)


if __name__=='__main__':
    main()
