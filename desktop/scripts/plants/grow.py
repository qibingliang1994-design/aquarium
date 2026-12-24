"""十种水草的生长规则 → 骨架（Plant）。每个变体用自己的随机源，株高、分枝、弯曲、叶序偏差、疏密都不同。长度单位米。"""
import math
import numpy as np
from mesher import Plant, rot, unit, UP
D = math.radians; MM = 1e-3

def horiz(a): return np.array([math.cos(a),0,math.sin(a)])
def axis(rng, p, d, seg, wob, trop, nod=0):
    """茎轴：逐节前进，慢变随机弯曲 + 向光，末段可低头；返回点列与每节走向"""
    P, T = [np.array(p,float)], []; d = unit(np.array(d,float)); k = unit(rng.normal(size=3)); nd = horiz(rng.uniform(0,7)); n = len(seg)
    for i, s in enumerate(seg):
        k = unit(k+0.45*rng.normal(size=3)); d = rot(d, unit(np.cross(d,k)), wob*rng.uniform(0.3,1)); d = unit(d+UP*trop+nd*nod*smooth01((i/n-0.7)/0.3))
        P.append(P[-1]+d*s); T.append(d)
    return np.array(P), np.array(T+[T[-1]])
def smooth01(x): x = min(max(x,0),1); return x*x*(3-2*x)

class Cells:
    """同一叶龄的图块轮着用，避免相邻两片同图"""
    def __init__(self, at, rng): self.r, self.by = rng, {a:[i for i,c in enumerate(at['cells']) if c['age']==a] for a in ('old','mid','young')}; self.last = -1
    def __call__(self, t):
        """t：0 老 → 1 新"""
        t += self.r.normal(0,0.07); L = self.by['old' if t<0.3 else 'mid' if t<0.78 else 'young']; i = self.last
        while i==self.last: i = int(self.r.choice(L))
        self.last = i; return i

def stem_plant(pl, at, rng, H, o, p=(0,0,0), d=UP, depth=0, t0=0.0, az0=None):
    """有茎草：节间向顶端缩短，每节 whorl 片叶交互错开；老叶平展下垂，新叶直立拥挤；可从叶腋分枝"""
    seg, z = [], 0.0
    while z<H: r = H-z; s = o['node']*rng.uniform(0.8,1.2)*(o.get('cmin',0.30)+(1-o.get('cmin',0.30))*smooth01(r/(o['crowd'])))*(1 if z>o['node']*1.5 else 0.8); seg.append(max(s, o['node']*0.16)); z += seg[-1]
    P, T = axis(rng, p, d, seg, o['wob']*(1.3 if depth else 1), o['trop'], o.get('nod',0)*rng.uniform(0.3,1)); n = len(P); c = o['cells']; az = rng.uniform(0,7) if az0 is None else az0; W = o['whorl']
    rad = np.array([o['r']*(0.75 if depth else 1)*(1-0.55*i/n) for i in range(n)]); rad[1:-1] *= 1.12; q = o.get('ring',1); k = sorted({*range(0,n,q), n-1}); pl.tube(P[k], rad[k], v=(t0*0.6, 1), sides=o.get('sides',5)); up0 = np.array([0.31,0,0.95])
    br = set(rng.choice(np.arange(int(n*0.2)+1, max(int(n*0.62),int(n*0.2)+2)), size=min(o['branch'] if not depth else 0, max(1,int(n*0.35))), replace=False).tolist()) if o['branch'] and not depth else set()
    for i in range(1 if not depth else 2, n):
        f = t0+(1-t0)*(P[i][1]-p[1] if False else i/(n-1)); left = (n-1-i); s = unit(np.cross(T[i], up0)); q = np.cross(T[i], s); az += D(o['step'])+rng.normal(0,0.16)
        w = W if isinstance(W,int) else int(rng.integers(W[0],W[1]+1))
        for k in range(w):
            if f<0.22 and rng.random()<o['shed']*(1-f/0.22): continue                              # 基部老叶脱落
            a = az+2*math.pi*k/w+rng.normal(0,0.10); out = s*math.cos(a)+q*math.sin(a)
            size = o['L']*rng.uniform(0.85,1.15)*(0.80+0.20*smooth01(f/0.35))*min(1, o['tip']+(1-o['tip'])*left/o['grow'])     # 顶芽还没长开
            e = o['e0']+(o['e1']-o['e0'])*smooth01((f-0.15)/0.85)+(D(o.get('etip',18))*max(0,1-left/3))+rng.normal(0,0.13)
            t = unit(out*math.cos(e)+T[i]*math.sin(e)); pl.leaf(p=P[i]+out*rad[i]*0.6, t=t, n=unit(T[i]*math.cos(e)-out*math.sin(e)), L=size, cell=c(f), f=f, bend=o['bend']*rng.uniform(0.4,1.5)*(1.25-0.8*f), bp=1.3, twist=rng.normal(0,o['tw']), side=rng.normal(0,0.18),
                fold=o['fold']*rng.uniform(0.5,1.4)+0.15*max(0,1-left/4), curl=o['curl']*rng.uniform(0.2,1.5), wave=o.get('wave',0)*size, wf=rng.uniform(1.5,3), ph=rng.uniform(0,7), ws=rng.uniform(0.9,1.1))
        if i in br:
            a = az+D(90)*(0 if rng.random()<.5 else 2)+rng.normal(0,.2); out = s*math.cos(a)+q*math.sin(a)
            stem_plant(pl, at, rng, max(H*(1-i/n)*rng.uniform(0.6,1.02), o['node']*4), {**o,'branch':0}, P[i], unit(out*0.75+T[i]), 1, max(0.15,f*0.85), a+D(90))

def lerp(a, b, t): return a+(b-a)*t
def rotala(at, rng, i, n):
    pl = Plant(at); H = [0.062,0.15,0.095,0.118,0.076,0.135,0.105,0.088][i]
    stem_plant(pl, at, rng, H, dict(node=rng.uniform(4.6,6.6)*MM, crowd=0.028, sides=4, wob=0.05, trop=0.05, nod=0.10, r=0.75*MM, whorl=2, step=90, shed=0.5, L=rng.uniform(7.8,9.6)*MM, tip=0.30, grow=5, e0=D(-12), e1=D(34), bend=0.45, tw=0.25, fold=0.16, curl=0.14, branch=[2,0,2,1,1,1,2,2][i], cells=Cells(at,rng)))
    return pl
def ludwigia(at, rng, i, n):
    pl = Plant(at); H = [0.10,0.19,0.145,0.165,0.12,0.21,0.135,0.178][i]
    stem_plant(pl, at, rng, H, dict(node=rng.uniform(9,12.5)*MM, crowd=0.045, ring=1, wob=0.05, trop=0.05, nod=0.07, r=1.1*MM, whorl=2, step=90, shed=0.5, L=rng.uniform(21,28)*MM, tip=0.26, grow=6, e0=D(-6), e1=D(40), bend=0.8, tw=0.4, fold=0.22, curl=0.10, wave=0.012, branch=[1,1,2,0,2,1,2,1][i], cells=Cells(at,rng)))
    return pl
def stemgreen(at, rng, i, n):
    pl = Plant(at); H = [0.09,0.185,0.13,0.155,0.11,0.17,0.14,0.12][i]
    stem_plant(pl, at, rng, H, dict(node=rng.uniform(5.2,7)*MM, crowd=0.035, wob=0.035, trop=0.07, nod=0.05, r=0.75*MM, whorl=(2,3), step=74, shed=0.6, L=rng.uniform(13,17)*MM, tip=0.32, grow=6, e0=D(4), e1=D(46), bend=0.55, tw=0.35, fold=0.2, curl=0.1, branch=[1,0,1,0,2,0,1,1][i], cells=Cells(at,rng)))
    return pl
def pearl(at, rng, i, n):
    pl = Plant(at); H = [0.055,0.11,0.08,0.095,0.065,0.10,0.072,0.088][i]; k = [5,4,4,4,5,4,4,5][i]; a0 = rng.uniform(0,7); c = Cells(at,rng)
    for j in range(k):
        a = a0+j*2*math.pi/k+rng.normal(0,0.35); h = horiz(a); lean = rng.uniform(0.08,0.48)
        stem_plant(pl, at, rng, H*rng.uniform(0.62,1.05), dict(node=rng.uniform(5.2,6.8)*MM, crowd=0.016, wob=0.11, trop=0.045, nod=0.12, r=0.42*MM, sides=3, ring=2, whorl=(3,4), step=52, shed=0.35, L=rng.uniform(6.2,8.2)*MM, tip=0.4, grow=4, e0=D(2), e1=D(36), bend=0.7, tw=0.35, fold=0.07, curl=0.26, branch=1 if rng.random()<.3 else 0, cells=c), h*rng.uniform(1,4)*MM, unit(UP+h*lean))
    return pl
def stellata(at, rng, i, n):
    pl = Plant(at); H = [0.11,0.20,0.15,0.225,0.13,0.17,0.185,0.145][i]
    stem_plant(pl, at, rng, H, dict(node=rng.uniform(15,21)*MM, crowd=0.05, cmin=0.42, wob=0.045, trop=0.06, nod=0.05, r=1.5*MM, whorl=[(6,8),(5,7),(7,8),(5,6),(7,9),(6,7),(6,7),(7,8)][i], step=26, shed=0.5, L=rng.uniform(42,56)*MM, tip=0.30, grow=4.5, e0=D(12), e1=D(28), etip=34, bend=1.05, tw=0.5, fold=0.28, curl=0.05, wave=0.010, branch=[0,0,1,0,0,0,0,1][i], cells=Cells(at,rng)))
    return pl

def montecarlo(at, rng, i, n):
    """匍匐茎贴地蔓延、节上成对出叶；边缘由走茎长短决定，天然不规则。叶片小而厚，多数叶缘下翻成拱面，少数上翘成勺；压在下层的是老叶"""
    pl = Plant(at); c = Cells(at,rng); R = [28.5,35,25.5,31.5,38,27.5,34,31][i]*MM; want = [500,600,440,550,640,470,585,535][i]; m = rng.uniform(0.2,0.35,4); ph = rng.uniform(0,7,4)
    edge = lambda a: R*(0.80+0.5*sum(m[k]*math.sin((k+2)*a+ph[k]) for k in range(4))*0.7); got, tips = [], []
    def put(p, out, f, hgt, rr, reach):
        pet = hgt*rng.uniform(0.8,1.2); lean = min(math.atan2(reach,pet)+rng.uniform(0,0.2), 1.1); pet = min(pet/math.cos(lean), 13*MM); S = rng.uniform(2.5,3.8)*MM*(1 if f<.8 else rng.uniform(.62,.85)); cup = rng.random()<.25
        q = p+UP*pet*math.cos(lean)+out*pet*math.sin(lean); mid = q+out*S*0.5
        for g, gs in got:
            d = mid-g
            if math.hypot(d[0],d[2])<0.50*(S+gs)*0.5 and abs(d[1])<2.0*MM: return False
        got.append((mid,S)); e = rng.normal(0.24,0.34)
        if rng.random()<(0.5 if rr>0.6 else 0.22): pl.tube([p, q], [0.30*MM,0.22*MM], v=(0.3,0.75), sides=3, keep=False)
        pl.leaf(p=q-out*0.2*MM, t=unit(out*math.cos(e)+UP*math.sin(e)), n=unit(UP*math.cos(e)-out*math.sin(e)), L=S, cell=c(f), bend=rng.uniform(-0.5,-0.1) if cup else rng.uniform(0.4,1.2), twist=rng.normal(0,0.35), fold=rng.uniform(0.15,0.32) if cup else rng.uniform(-0.06,0.08), curl=0 if cup else rng.uniform(0.22,0.50), side=rng.normal(0,.2)); return True
    k = int(rng.integers(6,10)); a0 = rng.uniform(0,7); starts = [(np.array([0,0.8*MM,0])+horiz(a0+j*2*math.pi/k)*2*MM, a0+j*2*math.pi/k+rng.normal(0,.25), 0) for j in range(k)]; run = []
    while starts:
        p, a, g = starts.pop(0); P = [p]; s = 0
        while True:
            a += rng.normal(0,0.22); st = rng.uniform(3.6,5.4)*MM; q = P[-1]+horiz(a)*st; q[1] = (0.8+0.9*rng.random()+0.5*g)*MM; P.append(q); s += st
            if g<2 and rng.random()<0.30: starts.append((q.copy(), a+rng.choice([-1,1])*rng.uniform(0.6,1.2), g+1))
            if math.hypot(q[0],q[2])>edge(math.atan2(q[2],q[0]))*rng.uniform(0.68,0.95) or len(P)>16: break
        run.append(P); pl.tube(P[::2]+([P[-1]] if len(P)%2==0 else []), 0.38*MM, v=(0.1,0.7), sides=3)
    nodes = [(p, unit(np.append(P[min(j+1,len(P)-1)]-P[max(j-1,0)],[])), j/(len(P)-1)) for P in run for j, p in enumerate(P)]; tries = 0
    while len(got)<want and tries<want*30:
        tries += 1; a = rng.uniform(0,7); x = horiz(a)*edge(a)*math.sqrt(rng.random())                     # 叶片去找空位：轮廓内均匀取点，接到最近的节上
        p, d, f = nodes[int(np.argmin([np.hypot(*(q[0]-x)[[0,2]]) for q in nodes]))]; o = (x-p)*[1,0,1]; reach = float(np.linalg.norm(o)); rr = math.hypot(x[0],x[2])/R; dome = 1-0.55*min(rr,1)**2
        if reach<9*MM: put(p, unit(o/max(reach,1e-6)+horiz(rng.uniform(0,7))*0.5), lerp(0.05,0.85,0.65*(z := rng.random())+0.35*rng.random())+0.3*max(0,rr-0.6), lerp(2.2,11.5,z)*MM*dome, rr, max(0,reach-1.5*MM))
    return pl

def blade_leaf(pl, rng, p, h, e, L, cell, pet, r, **k):
    """带柄的基生叶：叶柄为细管，弧线向外，末端削尖插进中脉；叶片接着叶柄的走向继续弯"""
    side = rng.normal(0,0.12); d = unit(h*math.cos(e)+UP*math.sin(e)); P = [np.array(p,float)]; m = 4; ax = unit(np.cross(UP,h)+1e-9)
    for j in range(m): d = rot(d, ax, k['arch']/m); d = rot(d, UP, side/m); P.append(P[-1]+d*pet/m)
    pl.tube(P+[P[-1]+d*L*0.07], [*np.linspace(r*1.35,r*0.75,m+1), r*0.12], v=(0.05,0.85), sides=4); nrm = unit(np.cross(ax, d)); nrm = nrm if nrm[1]>0 or e>1.3 and np.dot(nrm,h)<0 else -nrm
    pl.leaf(p=P[-1]-d*pet*0.03, t=d, n=nrm, L=L, cell=cell, big=1, **{a:b for a,b in k.items() if a!='arch'})

def crown(at, rng, i, n):
    """莲座：137.5° 叶序，外圈老叶长而外展，中心新叶短而直立"""
    pl = Plant(at); N = [11,16,9,13,18,12,14,10][i]; S = [0.95,1.2,0.75,1.05,1.15,0.85,1.3,0.9][i]; c = Cells(at,rng); az = rng.uniform(0,7)
    for j in range(N):
        f = j/(N-1); az += D(137.5)+rng.normal(0,0.14); h = horiz(az); e = D(lerp(42,82,f**0.8))+rng.normal(0,0.09); size = lerp(1,0.42,max(0,(f-0.45)/0.55)**1.3)*rng.uniform(0.86,1.12)*(0.88 if f<.15 else 1)
        L = 0.135*S*size; blade_leaf(pl, rng, h*(5-3.5*f)*MM*S+UP*f*5*MM, h, e, L, c(f*0.98), L*rng.uniform(0.42,0.75), 1.5*MM*S, arch=lerp(0.35,0.1,f), bend=rng.uniform(0.35,1.15)*lerp(1.15,0.35,f), bp=1.4, twist=rng.normal(0,0.35), side=rng.normal(0,0.22), fold=rng.uniform(0.10,0.30)+0.35*max(0,f-0.8)/0.2, curl=rng.uniform(-0.05,0.18), wave=L*rng.uniform(0.010,0.028), wf=rng.uniform(1.4,2.8), ph=rng.uniform(0,7), ws=rng.uniform(0.88,1.12)*(1-0.35*max(0,f-.8)/.2))
    return pl

def crypt(at, rng, i, n):
    """椒草：没有地上茎，叶全从基部一点放射。叶柄细长，叶片窄，叶缘密波浪；外圈老叶摊平，叶尖下垂，新叶直立"""
    pl = Plant(at); N = [13,17,11,19,15,12,21,14][i]; S = [0.95,1.12,0.80,1.05,1.0,0.88,1.18,0.92][i]; c = Cells(at,rng); az = rng.uniform(0,7)
    for j in range(N):
        f = j/(N-1); az += D(137.5)+rng.normal(0,0.22); h = horiz(az); e = D(lerp(33,80,f**0.9))+rng.normal(0,0.12); size = lerp(1,0.45,max(0,(f-0.5)/0.5)**1.4)*rng.uniform(0.78,1.14); L = 0.066*S*size
        blade_leaf(pl, rng, h*lerp(3.4,0.6,f)*MM*S+UP*1.0*MM, h, e, L, c(f*0.96), L*rng.uniform(0.42,0.85), 0.62*MM*S, arch=lerp(0.42,0.10,f), bend=rng.uniform(0.55,1.35)*lerp(1.2,0.45,f), bp=1.35, twist=rng.normal(0,0.45), side=rng.normal(0,0.30),
            fold=rng.uniform(0.12,0.30)+0.4*max(0,f-0.8)/0.2, curl=rng.uniform(-0.04,0.10), wave=L*rng.uniform(0.022,0.040), wf=rng.uniform(3.4,5.2), ph=rng.uniform(0,7), ws=rng.uniform(0.82,1.14))
    for j in range(8):
        h = horiz(rng.uniform(0,7)); Q = [UP*1.5*MM]
        for q in range(3): h = unit(h+rng.normal(0,.4,3)*[1,0,1]); Q.append(Q[-1]+h*rng.uniform(1.5,4)*MM); Q[-1][1] = max(.2*MM, Q[-2][1]*.4)
        pl.tube(Q, [0.32*MM,0.27*MM,0.2*MM,0.1*MM], 'root', sides=3, keep=False)
    return pl

def java(at, rng, i, n):
    """根茎横走，叶自上侧排出；根茎下侧生褐色须根。生长端在 +x"""
    pl = Plant(at); N = [9,13,7,11,15,10,12,8][i]; Lr = [38,58,30,48,66,42,52,34][i]*MM; S = [0.95,1.15,0.8,1.05,0.9,1.25,1.0,0.75][i]; c = Cells(at,rng); m = 7; a = 0; P = [np.array([-Lr/2,2.6*MM,0])]
    for j in range(m): a += rng.normal(0,0.16); P.append(P[-1]+np.array([math.cos(a),0,math.sin(a)])*Lr/m); P[-1][1] = (2.6+rng.uniform(-.5,.6)+0.8*max(0,j-4))*MM
    P = np.array(P); P[:,[0,2]] -= P[:,[0,2]].mean(0); pl.tube(P, np.array([1.5,2.0,2.1,1.9,2.1,1.8,1.6,0.9])*MM*(0.8+0.25*S), 'rhizome', sides=6); at_ = lambda s: np.array([np.interp(s*m, range(m+1), P[:,k]) for k in range(3)])
    for j in range(N):
        f = (j+0.5)/N+rng.normal(0,0.02); f = min(max(f,0.03),0.98); p = at_(f); az = rng.normal(0,0.45)+(D(78) if j%2 else D(-78))*rng.uniform(0.45,1.1)-(0 if f>.25 else D(60)*np.sign((j%2)-.5)*-1*(0.25-f)*3); h = horiz(az); young = max(0,(f-0.78)/0.22)
        L = 0.135*S*rng.uniform(0.72,1.12)*lerp(1,0.35,young**0.8); e = D(rng.uniform(46,74))+0.15*young
        blade_leaf(pl, rng, p+UP*1.0*MM, h, e, L, c(lerp(0.05,0.72,f)+0.3*young), L*rng.uniform(0.12,0.24), 0.95*MM*S, arch=0.15, bend=rng.uniform(0.45,1.25), bp=1.5, twist=rng.normal(0,0.45), side=rng.normal(0,0.25), fold=rng.uniform(0.05,0.2), curl=rng.uniform(-0.05,0.12), wave=L*rng.uniform(0.012,0.03), wf=rng.uniform(1.6,3.2), ph=rng.uniform(0,7), ws=rng.uniform(0.85,1.15))
    for j in range(int(10+N)):
        p = at_(rng.random()); h = horiz(rng.uniform(0,7)); Q = [p]; s = rng.uniform(2.5,5.5)*MM
        for q in range(4): h = unit(h+np.array([rng.normal(0,.45),0,rng.normal(0,.45)])); x = Q[-1]+h*s; x[1] = max(0.25*MM, Q[-1][1]*0.45+rng.uniform(0,.5)*MM); Q.append(x)
        pl.tube(Q, [0.32*MM,0.28*MM,0.24*MM,0.2*MM,0.12*MM], 'root', sides=3, keep=False)
    return pl

def vallis(at, rng, i, n):
    """基生带叶：下半段直立，上半段越来越弯，叶身缓慢自转，叶缘微波"""
    pl = Plant(at); N = [8,11,7,9,12,8,10,9][i]; H = [0.27,0.40,0.22,0.34,0.30,0.45,0.36,0.25][i]; wide = [1,1.1,0.75,0.95,0.6,1.2,0.65,0.85][i]; c = Cells(at,rng); az = rng.uniform(0,7)
    def rosette(o, N, H):
        nonlocal az
        for j in range(N):
            f = j/(N-1); az += D(137.5)+rng.normal(0,0.3); h = horiz(az); L = H*lerp(1.0,0.38,f**2.2)*rng.uniform(0.78,1.1); e = D(lerp(76,87,f))+rng.normal(0,0.045)
            pl.leaf(p=o+h*lerp(3.2,0.6,f)*MM, t=unit(h*math.cos(e)+UP*math.sin(e)), n=unit(UP*math.cos(e)-h*math.sin(e)), L=L, cell=c(f*0.95), big=1, bend=rng.uniform(1.0,2.9)*lerp(1,0.5,f), bp=rng.uniform(1.8,3.0), twist=rng.normal(0,1.5), side=rng.normal(0,0.3), fold=rng.uniform(0.05,0.25), curl=0.05, wave=rng.uniform(0.5,1.1)*MM, wf=rng.uniform(5,8), ph=rng.uniform(0,7), ws=wide*H/L*rng.uniform(0.85,1.1)*0.030/0.034*(0.30/H)**0.6)
        for j in range(7):
            h = horiz(rng.uniform(0,7)); Q = [o+UP*2*MM]
            for q in range(3): h = unit(h+rng.normal(0,.4,3)*[1,0,1]); Q.append(Q[-1]+h*rng.uniform(2,5)*MM); Q[-1][1] = max(.2*MM, Q[-2][1]*.4)
            pl.tube(Q, [0.35*MM,0.3*MM,0.25*MM,0.12*MM], 'root', sides=3, keep=False)
    rosette(np.zeros(3), N, H)
    if i in (2,4,7):                                                         # 走茎带出一株小苗
        a = rng.uniform(0,7); e = horiz(a)*rng.uniform(26,42)*MM; mid = e*0.5+np.cross(UP,e)*0.2+UP*1.5*MM; pl.tube([UP*1.5*MM, mid, e+UP*1.2*MM], 0.7*MM, sides=5); rosette(e, 5, H*0.45)
    return pl

GROW = dict(plant_rotala=rotala, plant_ludwigia=ludwigia, plant_stemgreen=stemgreen, plant_pearl=pearl, plant_montecarlo=montecarlo, plant_stellata=stellata, plant_vallis=vallis, plant_java=java, plant_crown=crown, plant_crypt=crypt)
# 高模 / LOD 的叶片网格：rows = 叶长方向分段位置，cols = 横向格数
DETAIL = {
 'plant_rotala': (dict(rows=[0,.30,.72,1],cols=2,flat=.3), dict(rows=[0,.5,1],cols=1,sides=3,step=3,keep=0.62,widen=1.25)),
 'plant_ludwigia': (dict(rows=[0,.22,.48,.76,1],cols=2,flat=.4), dict(rows=[0,.5,1],cols=1,sides=3,step=3,keep=0.75,widen=1.2)),
 'plant_stemgreen': (dict(rows=[0,.32,.68,1],cols=2,flat=.45), dict(rows=[0,.5,1],cols=1,sides=3,step=3,keep=0.62,widen=1.3)),
 'plant_pearl': (dict(rows=[0,.45,1],cols=2), dict(rows=[0,1],cols=1,sides=3,step=4,keep=0.45,widen=1.6)),
 'plant_montecarlo': (dict(rows=[0,.45,1],cols=2), dict(rows=[0,1],cols=1,sides=3,step=3,keep=0.55,widen=1.28)),
 'plant_stellata': (dict(rows=[0,.16,.34,.52,.7,.87,1],cols=1), dict(rows=[0,.5,1],cols=1,sides=3,step=2,keep=0.8,widen=1.2)),
 'plant_vallis': (dict(rows=list(np.linspace(0,1,23)),cols=2), dict(rows=list(np.linspace(0,1,10)),cols=1,sides=3,step=3)),
 'plant_java': (dict(rows=[0,.07,.16,.26,.36,.46,.56,.66,.76,.86,.94,1],cols=4), dict(rows=[0,.2,.45,.72,1],cols=2,sides=3,step=3)),
 'plant_crypt': (dict(rows=list(np.linspace(0,1,19)),cols=4), dict(rows=list(np.linspace(0,1,8)),cols=2,sides=3,step=2)),
 'plant_crown': (dict(rows=[0,.07,.16,.26,.36,.46,.56,.66,.76,.86,.94,1],cols=4), dict(rows=[0,.2,.45,.72,1],cols=2,sides=3,step=2)),
}
