"""缸灯条款（规格 docs/desktop-lighting-spec.md）：python tools/lighting.py [证据目录] [--only L1.1,L2.2] [--scene reef] [--self-check]
  --save-ref 目录   把全部机位存成无损图，作默认画面的参照（L5.2）
  --ref 目录        与参照逐像素比，最大差 ≤ 1/255
灯的状态走 __dt.light.set({ master, zones:[左,中,右], ch:{ 通道:0..1 }, screen, fluor })。页面没有这个接口（旧版）时退回旧的几个量，所以能拿旧版当反例。
比值都在线性缓冲上量：关室内光，时间与鱼群定住，只让间接光收敛。"""
import sys
sys.dont_write_bytecode = True
import json, math, pathlib
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
import clip, waivers
from driver import Browser, Run, lum, parser, unpack, write
from slot import hold

SETTLE, PEAKS = 260, dict(violet=(415,15),royal=(450,20),blue=(470,25),green=(525,33),red=(660,20))
# 中、左、右三段对应 lamps.js 的次序 0、1、2。最后一帧固定帧号：软影与玻璃管的抖动网点逐帧不同，不对齐的话两张图比的是两套噪点
APPLY = """async ([s,n])=>{ const d=__dt, w=window; d.F.room.value=0;
  if(d.light){ d.light.set({ day:0, tint:[1,1,1], master:1, zones:[1,1,1], fluor:1, screen:null, ...s, ch:{ ...Object.fromEntries(d.light.channels.map(k=>[k,k==='white'?1:0])), ...(s.ch??{}) } });
    if(w.__plain) d.F.see.forEach((r,i)=>r.value.set(+(i===0),+(i===1),+(i===2))); }
  else { const K=w.K0??=d.gi.K.value.clone(), C=w.C0??=d.lampCol.value.clone(), c=s.ch??{}, z=s.zones??[1,1,1], T=w.__table;
    d.F.lamp.value=s.master??1; d.gi.K.value.set(K.x*z[1],K.y*z[0],K.z*z[2]);
    const v=C.toArray().map((x,i)=>x*(c.white??1)+Object.entries(T).reduce((a,[k,t])=>a+t[i]*(c[k]??0),0)); d.lampCol.value.setRGB(...v); }
  if(n>=200) d.clearGI(); for(let i=0;i<n;i++){ d.still(i===n-1 ? 900 : undefined); if(i%8===7) await d.renderer.backend.device.queue.onSubmittedWorkDone(); } }"""


# ---------- 独立于页面代码再算一遍通道颜色 ----------
def table():
    L = np.arange(380,781.); lobe = lambda a,m,s1,s2: a*np.exp(-.5*((L-m)*np.where(L<m,s1,s2))**2)
    cmf = [lobe(.362,442,.0624,.0374)+lobe(1.056,599.8,.0264,.0323)+lobe(-.065,501.1,.049,.0382), lobe(.821,568.8,.0213,.0247)+lobe(.286,530.9,.0613,.0322), lobe(1.217,437,.0845,.0278)+lobe(.681,459,.0385,.0725)]
    M = np.array([[3.2406,-1.5372,-.4986],[-.9689,1.8758,.0415],[.0557,-.2040,1.0570]]); out = {}
    for k,(m,w) in PEAKS.items():
        s = np.exp(-.5*((L-m)*2.3548/w)**2); c = M@np.array([(s*v).sum() for v in cmf]); c = c-min(0,c.min()); out[k] = (c/c.max()).tolist()
    return out


def uv(c):
    X,Y,Z = np.array([[.4124,.3576,.1805],[.2126,.7152,.0722],[.0193,.1192,.9505]])@np.asarray(c,float); s = X+15*Y+3*Z; return np.array([4*X/s,9*Y/s])


# ---------- 判据 ----------
def near(ratios, aim, tol): return bool(ratios) and all(math.isfinite(v) and abs(v-aim)<=tol for v in ratios.values())
def linear(x, y):
    """过原点的线性拟合优度"""
    x,y = np.asarray(x,float),np.asarray(y,float); k = (x*y).sum()/(x*x).sum(); return float(1-((y-k*x)**2).sum()/max(((y-y.mean())**2).sum(),1e-30))
def glow(x, y, base, white, red): return y[-1]>.05*base and linear(x,y)>=.99 and max(abs(white),abs(red))<=1e-3*base
def lag(d, i): return float(np.abs(np.asarray(d)-np.asarray(i)).max())


def self_check():
    r = np.random.default_rng(1); x = np.linspace(0,1,11); t = np.linspace(0,1,20)
    cases = {
        'L1.1':dict(同源=near(dict(a=.501,b=.4993),.5,.01),漏一处=near(dict(a=.5,b=.76),.5,.01),没样本=near({},.5,.01)),
        'L1.2':dict(可加=near(dict(a=1.004),1,.015),多算一份=near(dict(a=1.4),1,.015)),
        'L2.2':dict(线性=glow(x,x*.4,1,0,0),没接通=glow(x,x*0,1,0,0),白光也发=glow(x,x*.4,1,.02,0),阶跃=glow(x,(x>.5)*.4,1,0,0)),
        'L3.2':dict(平滑=band(np.full(900,.01)*r.normal(1,5e-4,900),np.full(900,1.))['p99']<=.005,三级=band(np.round(np.linspace(.004,.008,900)/.002)*.002,np.linspace(.4,.8,900))['p99']<=.005),
        'L3.3':dict(同步=lag(t,t-.02)<=.05,慢半拍=lag(t,np.maximum(0,t-.2))<=.05)}
    bad = []
    for k,c in cases.items():
        ok,*neg = c.values(); print(k,c)
        if not ok or any(neg): bad.append(k)
    return bad


def band(dim, full):
    """同一批发光像素，暗档 ÷ 亮档应处处相同。量化粗了，比值就散开"""
    q = dim/full; m = np.median(q); return dict(median=float(m),p99=float(np.percentile(np.abs(q/m-1),99)),levels=int(len(np.unique(dim))))


# ---------- 量 ----------
class Meter:
    def __init__(self, r): self.r = r; self.names = None
    def put(self, n=SETTLE, **s): self.r.ev(APPLY,[s,n])
    def face(self, **s): self.put(**s); return lum(self.r.hdr('face'))
    def at(self, cam): self.r.pose(cam); self.r.still(2); self.names = None                             # 换机位后先画一遍，否则读到的 G-buffer 和标签还是上一个机位的
    def bytes(self, i): return unpack(self.r.ev('i=>__dt.pixels("g",i)',i),'u1')/255                  # G-buffer 的 0、2 两张是 8 位
    def regions(self, a, ref=None):
        if self.names is None: _, self.names = self.r.labels()
        return {str(n):float(a[self.names==n].mean()) for n in np.unique(self.names) if (self.names==n).sum()>400}
    def ratio(self, a, ref): R = self.regions(ref); return {k:round(v/R[k],4) for k,v in self.regions(a).items() if R[k]>1e-3}


def source(m):
    """L1.1 总亮度、三区各调一半，处处都是一半"""
    out = {}
    for cam in ('cam_hero','cam_underwater_up'):
        m.at(cam); full = m.face(); out[cam] = dict(master=m.ratio(m.face(master=.5),full),zones=m.ratio(m.face(zones=[.5]*3),full))
    return dict(data=out,passed=all(near(v,.5,.01) for c in out.values() for v in c.values()))


def zones(m):
    """L1.2 单区相加 = 全开；三区全灭时什么都不剩"""
    out = {}
    for cam in ('cam_hero','cam_underwater_up'):
        m.at(cam); full = m.face(); parts = [m.face(zones=[float(i==j) for j in range(3)]) for i in range(3)]; out[cam] = dict(sum=m.ratio(sum(parts),full),off=float(m.face(zones=[0,0,0]).max()))
    return dict(data=out,passed=all(near(c['sum'],1,.015) and c['off']<=1e-3 for c in out.values()))


def screen(m):
    """L1.3 只动背光屏：发光面减半，主灯直射不变"""
    if m.r.ev('__dt.def.backdrop.kind')!='screen': return dict(skipped='这口缸没有背光屏',passed=True)
    if not m.r.ev('!!__dt.light'): return dict(error='没有背光屏的独立控制',passed=False)
    m.at('cam_hero'); m.put(); a = lum(m.r.hdr('lit')); emit = m.r.hdr('g',1)[...,3]>1.5; _, n = m.r.labels(); film = emit & (n=='film'); m.put(); a2 = lum(m.r.hdr('lit')); m.put(screen=dict(k=.5)); b = lum(m.r.hdr('lit'))
    rest = ~emit & (n!='空') & (a>1e-3); noise = float(abs(a2[rest].mean()/a[rest].mean()-1)); d = dict(screen=float(b[film].mean()/a[film].mean()),main=float(b[rest].mean()/a[rest].mean()),noise=noise)
    return dict(data=d,passed=abs(d['screen']-.5)<=.01 and abs(d['main']-1)<=max(2*noise,2e-3))


def additive(m):
    """L2.1 单通道相加 = 混合；近水面的灰球色度对得上独立算的通道表"""
    ch = [c for c in (m.r.ev('__dt.light?.channels') or ['white','blue','royal','violet']) if c!='moon']; m.at('cam_hero'); half = {c:.6 for c in ch}
    off = {c:0 for c in ch}; mix = m.face(ch=half); parts = [m.face(ch=off|{c:.6}) for c in ch]; add = m.ratio(sum(parts),mix); T = table()|{'white':m.r.ev('__dt.def.lamp.col')}; duv = {}
    p = [.15,1.62,.35]; m.r.ev("p=>{__dt.gauge('ball',{p,r:.10});__dt.look([p[0],p[1],p[2]+2.2],p,12)}",p); sig = np.array(m.r.ev('__dt.def.water.sigma'))
    for c in ch:
        m.put(40,ch=off|{c:1}); a = m.r.hdr('lit')[...,:3]; h,w = a.shape[:2]; v = a[h//2-90:h//2-50,w//2-25:w//2+25].reshape(-1,3).mean(0)/np.exp(-sig*(1.84-p[1]-.06)); duv[c] = float(np.hypot(*(uv(v)-uv(T[c]))))
    m.r.ev("()=>__dt.gauge(null)")
    d = dict(sum=add,duv=duv); ok = near(add,1,.015)
    if not ok:                                                                                             # 再关掉窄带底色修正量一次，分清是那项修正还是光本身不可加（豁免据此核验）
        m.r.ev("()=>{window.__plain=true}"); m.at('cam_hero'); mix = m.face(ch=half); d['plain'] = m.ratio(sum(m.face(ch=off|{c:.6}) for c in ch),mix); m.r.ev("()=>{delete window.__plain}")
    return dict(data=d,passed=ok and max(duv.values())<=.0055)


def fluorescence(m):
    """L2.2 关掉荧光再拍一张相减，得到荧光本身。发射 ≤ 吸收按珊瑚区合计"""
    if not m.r.ev('!!__dt.def.corals?.length'): return dict(skipped='没有珊瑚',passed=True)
    m.at('cam_coral_white'); m.r.ev('()=>__dt.set({room:0})'); g = m.bytes(2); mask = g[...,2]>.02; alb = m.bytes(0)[...,:3]**2
    if mask.sum()<2000: return dict(error='荧光像素太少',passed=False)
    def em(ch):
        a = []
        for f in (1,0): m.put(80,ch=dict(white=0)|ch,fluor=f); m.r.still(1,900); a.append(m.r.hdr('lit')[...,:3][mask].astype('f8'))
        return (a[0]-a[1]), a[1]
    x = np.linspace(0,1,11); y, base = [], None
    for k in x: e, off = em(dict(royal=float(k))); y.append(float(e.sum(1).mean()))
    absorbed = float((off[:,2]/np.maximum(alb[mask][:,2],.02)*(1-alb[mask][:,2])).mean()); base = float(off.sum(1).mean()); white = float(em(dict(white=1))[0].sum(1).mean()); red = float(em(dict(red=1))[0].sum(1).mean()) if 'red' in (m.r.ev('__dt.light?.channels') or []) else 0.
    d = dict(royal=y,r2=linear(x,y) if y[-1]>0 else None,offMean=base,white=white,red=red,emittedOverAbsorbed=y[-1]/absorbed,pixels=int(mask.sum()))
    return dict(data=d,passed=bool(glow(x,y,base,white,red) and d['emittedOverAbsorbed']<=1))


def smooth(m):
    """L3.2 1% 亮度时发光面的相对误差"""
    m.at('cam_hero'); m.put(4); emit = m.r.hdr('g',1)[...,3]>1.5
    if emit.sum()<500: m.r.ev('()=>__dt.look([0,1.2,4.5],[0,__dt.lamps.lamps[0].pos.value.y,0],40)'); m.put(4); emit = m.r.hdr('g',1)[...,3]>1.5        # 吊灯缸的默认机位拍不到灯，抬头看
    full = lum(m.r.hdr('lit')); out = {}
    for k in (.06,.01): m.put(4,master=k); out[str(k)] = band(lum(m.r.hdr('lit'))[emit & (full>1e-2)].astype('f8'),full[emit & (full>1e-2)].astype('f8'))
    return dict(data=out|dict(pixels=int(emit.sum())),passed=all(v['p99']<=.005 and abs(v['median']/float(k)-1)<=.01 for k,v in out.items()))


def sync(m, n=300, step=20):
    """L3.3 5 秒渐变，直射与间接各自归一后的最大差"""
    m.at('cam_hero'); m.put(); rd = lambda: [float(lum(m.r.hdr('lit',i)).mean()) for i in (0,1)]; a = rd(); t = []
    for i in range(0,n,step):
        m.r.ev("""async ([i,s,n])=>{const d=__dt,L=d.light;for(let j=i+1;j<=i+s;j++){const k=1-.8*j/n;if(L)L.set({master:k});else d.F.lamp.value=k;d.still()}await d.renderer.backend.device.queue.onSubmittedWorkDone()}""",[i,step,n]); t.append(rd())
    m.put(master=.2); e = rd(); c = [[(a[j]-v[j])/(a[j]-e[j]) for j in (0,1)] for v in t]; g = lag(*zip(*c))
    return dict(data=dict(lag=g,curve=c),passed=g<=.05)


def lampE(p, K, sig):
    """按灯位独立算一点朝上的直射照度（每单位灯光，三波段）：三段 ±0.62 的灯带，朗伯出光，扣水程吸收。不含遮挡"""
    E = np.zeros(3); ly = LAMP[0]
    for x,k in zip((.15,-1.35,1.45),K):
        v = np.array([x+np.clip(p[0]-x,-.62,.62)*.85,ly,.02])-p; d2 = v@v; l = v/math.sqrt(d2); t = np.clip((l[1]-.2)/.62,0,1); E += k*max(l[1],0)**1.6*t*t*(3-2*t)/max(d2,.05)*l[1]*np.exp(-sig*(LAMP[1]-p[1])/max(l[1],.05))
    return E


# 固定的备选点。造景各不相同，哪几个没被枝叶挡住由画面上的灰球判断（不用探头自己的读数），取前 10 个
SPOTS = [[x,y,z] for x,y,z in ((-1.3,1.45,.45),(-.7,1.5,.5),(-.1,1.5,.5),(.5,1.5,.5),(1.2,1.45,.45),(-.9,1.1,.6),(0,1.1,.62),(.9,1.1,.6),(.4,.75,.62),(.7,1.3,.55),(-1.5,1.2,.6),(1.5,1.2,.6),(-.4,1.3,.6),(.3,1.3,.6),(-1.1,1.6,.2),(1.0,1.6,.2),(-.5,.95,.65),(.2,.95,.65))]
LAMP = None


PRESET = "async id=>{const {PRESETS,kindOf,toState}=await import('/src/light/presets.js'),c=__dt.light.channels,p=PRESETS[kindOf(c)];if(!id)return Object.keys(p);__dt.light.set(toState(p[id],c))}"


def presets(m):
    """L2.3 每个预设三个机位，非光源死白与 T6.1 同口径；single = 任一颜色通道顶满的占比，只作参考"""
    out = {}; cams = [c for c in ('cam_hero','cam_underwater_up','cam_coral_white','cam_plant_macro') if c in m.r.cams][:3]
    for c in cams:
        m.at(c); _, n = m.r.labels(); emit = m.r.hdr('g',1)[...,3]>1.5; body = ~np.isin(n,['空','室内','wall','led','film'])
        for k in m.r.ev(PRESET,None):
            m.r.ev(PRESET,k); m.r.still(150); a = m.r.screen(); v = clip.measure(a,emit,body); out[f'{k}/{c}'] = dict(white=round(v['white'],5),single=round(float((a[~emit]>=253).any(-1).mean()),4)); m.r.image(f'L2.3-{k}-{c}',a)
    return dict(data=out,passed=all(v['white']<.005 for v in out.values()))


def jumps(m, n=90):
    """L3.3 5 秒渐变途中逐帧取成片：二阶差分扣掉线性趋势，跳变像素的口径与 T6.2 相同。鱼定住，只看灯与间接光"""
    out = {}
    for cam in ('cam_hero','cam_wood_root'):
        m.at(cam); m.put(); m.r.still(30); seq = []; hit = []
        for i in range(n):
            m.r.ev("k=>{__dt.light.set({master:k});__dt.still()}",1-.8*(i+60)/300 if i else 1-.8*60/300); seq = (seq+[m.r.screen().astype('i2')])[-3:]
            if len(seq)==3 and i>8: hit.append(float((np.abs(seq[2]-2*seq[1]+seq[0]).max(-1)>40).mean()))
        out[cam] = dict(mean=float(np.mean(hit)),worst=float(np.max(hit)))
    return dict(data=out,passed=all(v['mean']<.01 for v in out.values()))


def optics(m):
    """独立算式要用的灯位、灯色、三段光强与水的消光系数"""
    global LAMP
    LAMP = m.r.ev("()=>{const d=__dt;return [d.lamps.lamps[0].pos.value.y,d.dims.WY]}"); m.sig = np.array(m.r.ev('__dt.def.water.sigma')); m.L = np.array(m.r.ev("()=>{const l=__dt.lamps,c=l.color.value;return [c.r,c.g,c.b].map(v=>v*l.intensity.value)}")); m.K = m.r.ev('__dt.lamps.K.value.toArray()')


def probe(m):
    """L4.1 探头：直射对独立算式，总量对同点灰球，亮度减半读数减半，躲到石头后面读数与画面一起掉"""
    m.at('cam_hero'); m.put(); optics(m)
    m.r.ev('()=>__dt.set({caustic:0})'); rd = lambda p: m.r.ev('p=>__dt.meter(p)',list(map(float,p))); ball = lambda p: ballE(m,p); rows = []
    spots = []
    for p in SPOTS:
        if len(spots)<10 and abs(float(lum(ball(p)[0])/lum(lampE(np.array(p),m.K,m.sig)*m.L))-1)<=.05: spots.append(p)
    if len(spots)<10: return dict(error=f'画面上没被挡住的点只有 {len(spots)} 个',passed=False)
    open10 = spots; m.r.ev('()=>__dt.gauge(null)'); m.r.still(4); spots = spots+[shade(m)]; got = [rd(p) for p in spots]
    for p,g in zip(spots,got):
        b = ball(p).sum(0); D,I = np.array(g['direct']),np.array(g['indirect']); rows.append(dict(p=[round(float(v),2) for v in p],ppfd=round(g['ppfd'],1),direct=float(lum(D)/lum(lampE(np.array(p),m.K,m.sig)*m.L)),ball=float(lum(D+I)/lum(b)),ballE=float(lum(b))))
    m.put(40,master=.5); half = [rd(p)['ppfd']/g['ppfd'] for p,g in zip(open10,got)]; *open_,hid = rows; drop = dict(ppfd=got[-1]['ppfd']/got[-2]['ppfd'],ball=hid['ballE']/open_[-1]['ballE']); m.r.ev('()=>{__dt.gauge(null);__dt.set({caustic:1})}')
    return dict(data=dict(rows=rows,half=half,behind=drop),passed=all(abs(r['direct']-1)<=.05 and abs(r['ball']-1)<=.05 for r in open_) and near(dict(enumerate(half)),.5,.005) and drop['ppfd']<.7 and drop['ball']<.7)


def ballE(m, p, r=.05):
    """同点灰球顶部的照度，直射与间接分开：从正上方的水里往下看，球顶法线朝上"""
    a = m.r.ev("([p,r])=>{const d=__dt;d.gauge('ball',{p:[p[0],p[1]-r,p[2]],r});d.look([p[0],p[1]+.15,p[2]+.001],p,20);d.still(900)}",[list(map(float,p)),r]); v = [m.r.hdr('lit',i)[...,:3] for i in (0,1)]; h,w = v[0].shape[:2]
    return np.array([x[h//2-6:h//2+6,w//2-6:w//2+6].reshape(-1,3).mean(0) for x in v])*math.pi/(round(255*.18**.5)/255)**2


def shade(m):
    """底床上方直射最弱的一格。只用探头找位置，暗不暗由灰球说了算"""
    c = [(x,z) for x in np.arange(-1.5,1.6,.25) for z in (-.3,0,.3)]; got = [m.r.ev("([x,z])=>{const p=[x,__dt.tank.bedY(x,z)+.14,z];return __dt.meter(p).then(v=>[v.direct[1],p])}",[float(x),z]) for x,z in c]; return min(got)[1]


def budget(m):
    """L4.2 落进水面的光不超过灯的总输出；底床中部的读数在同类缸的实测区间"""
    m.at('cam_hero'); m.put(); optics(m); bed = []
    for x in (-.6,-.3,0,.3,.6):                                                                          # 底床中部没被珊瑚、石头挡住的点：直射要够到独立算式的九成
        for z in (.35,.45,.55,.65):
            q = [x,m.r.ev("([x,z])=>__dt.tank.bedY(x,z)+.03",[x,z]),z]; v = m.r.ev('p=>__dt.meter(p)',q)
            if lum(np.array(v['direct']))>=.9*lum(lampE(np.array(q),m.K,m.sig)*m.L): bed.append(v['ppfd'])
    if len(bed)<4: return dict(error=f'底床中部只有 {len(bed)} 个点没被挡住',passed=False)
    reef = 'royal' in m.r.ev('__dt.light.channels'); lo,hi = (80,200) if reef else (50,200)
    hx,hz,wy = m.r.ev('[__dt.dims.HX,__dt.dims.HZ,__dt.dims.WY]'); g = [m.r.ev("p=>__dt.meter(p)",[float(x*hx*2-hx),wy-.02,float(z*hz*2-hz)]) for x in (np.arange(10)+.5)/10 for z in (np.arange(5)+.5)/5]
    into = float(np.mean([v['directPPFD'] for v in g]))*4*hx*hz*.26**2; med = float(np.median(bed)); return dict(data=dict(bed=[round(v) for v in bed],median=med,intoWater=into,lamp=g[0]['lamp'],range=[lo,hi]),passed=lo<=med<=hi and .1*g[0]['lamp']<into<=g[0]['lamp'])


CLAUSES = {'L1.1':source,'L1.2':zones,'L1.3':screen,'L2.1':additive,'L2.2':fluorescence,'L2.3':presets,'L3.2':smooth,'L3.3':sync,'L3.3抖':jumps,'L4.1':probe,'L4.2':budget}


def shots(r, root, ref):
    """全部机位的成片。固定步长、新开的页，同样的代码逐像素相同"""
    out = {}; d = pathlib.Path(root)/r.args.scene; d.mkdir(parents=True,exist_ok=True); r.ev('__dt.step(40)')
    for c in r.cams:
        r.ev('c=>__dt.calib(!!c.calib)',r.cams[c]); r.pose(c); r.ev('__dt.step(30)'); a = r.screen()
        if not ref: Image.fromarray(a).save(d/f'{c}.png',compress_level=1); continue
        b = np.asarray(Image.open(d/f'{c}.png').convert('RGB')); e = np.abs(a.astype('i2')-b.astype('i2')); out[c] = dict(max=int(e.max()),changed=float((e>0).mean()))
        if e.max()>1: r.image(f'L5.2-{c}',np.clip(e.astype('i4')*32,0,255))
    return dict(data=out,passed=all(v['max']<=1 for v in out.values()))


TABLE, WORD = waivers.load(), {'pass':'过','waived':'豁免','new':'未过'}
def kind(scene, k, d): return waivers.classify(scene,k,d,TABLE)[0]               # 条款的 passed 与阈值不动，只给未过的归类


def main():
    ap = parser('1280x720'); ap.add_argument('--only'); ap.add_argument('--self-check',action='store_true'); ap.add_argument('--save-ref'); ap.add_argument('--ref'); a = ap.parse_args()
    if a.self_check: bad = self_check(); print('自检',f'没守住 {bad}' if bad else '全部守住'); return bool(bad)
    order = a.only.split(',') if a.only else [] if a.save_ref or a.ref else list(CLAUSES)
    if bad := set(order)-set(CLAUSES): ap.error(f'没有这条 {bad}')
    hold(); r = Run(a,order); data = {}
    with sync_playwright() as p:
        b = Browser(p,r.w,r.h,hold.index); r.open(b)
        if a.save_ref or a.ref: data['L5.2'] = shots(r,a.save_ref or a.ref,bool(a.ref)); r.ev('__dt.reset()')
        r.ev('t=>{window.__table=t}',table()); m = Meter(r)
        for k in order:
            if hasattr(m,'used'): r.ev('()=>{__dt.reset();delete window.K0;delete window.C0}')
            m.used = True; data[k] = CLAUSES[k](m); print(k,WORD[kind(a.scene,k,data[k])],json.dumps({x:y for x,y in data[k].items() if x!='passed'},ensure_ascii=False)[:900],flush=True)
        b.close(not r.errors)
    data['errors'] = r.errors; write(r.out/'lighting.json',data); kinds = {k:kind(a.scene,k,v) for k,v in data.items() if k!='errors'}; bad = [k for k,v in kinds.items() if v=='new']; let = [k for k,v in kinds.items() if v=='waived']
    if 'L5.2' in data: print('L5.2','过' if data['L5.2']['passed'] else '未过',json.dumps(data['L5.2']['data'])[:700])
    print(r.out,'未过：'+'、'.join(bad) if bad else '全过','已知豁免：'+'、'.join(let) if let else '',r.errors[:2]); return bool(bad or r.errors)


if __name__=='__main__': sys.exit(main())
