"""四件沉木里三件的骨架（第四件 wood_fallen 直接取自扫描倒木，见 fallen.py）。单位米，y 朝上，+z 朝前玻璃。
思路：根和枝是同一股木头，从根梢进树干、再从枝梢出去，几股拧在一起就是树干，分叉处不存在“接上去”的枝。"""
import numpy as np
from common import unit, sstep
from field import Strand, Wood
DS = .002

def curve(ctrl, ds=DS):
    """向心 Catmull-Rom 过控制点，等弧长重采样"""
    c = np.asarray(ctrl, float); c = np.vstack([2*c[0]-c[1], c, 2*c[-1]-c[-2]]); out = []
    for i in range(1, len(c)-2):
        p0, p1, p2, p3 = c[i-1:i+3]; t0 = 0.; t1 = t0+np.linalg.norm(p1-p0)**.5; t2 = t1+np.linalg.norm(p2-p1)**.5; t3 = t2+np.linalg.norm(p3-p2)**.5; t = np.linspace(t1, t2, 60, endpoint=False)[:,None]
        a1, a2, a3 = (t1-t)/(t1-t0)*p0+(t-t0)/(t1-t0)*p1, (t2-t)/(t2-t1)*p1+(t-t1)/(t2-t1)*p2, (t3-t)/(t3-t2)*p2+(t-t2)/(t3-t2)*p3
        b1, b2 = (t2-t)/(t2-t0)*a1+(t-t0)/(t2-t0)*a2, (t3-t)/(t3-t1)*a2+(t-t1)/(t3-t1)*a3; out.append((t2-t)/(t2-t1)*b1+(t-t1)/(t2-t1)*b2)
    return resample(np.vstack(out+[c[-2:-1]]), ds)
def resample(P, ds=DS): s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]; n = max(int(s[-1]/ds), 8); q = np.linspace(0, s[-1], n+1); return np.stack([np.interp(q, s, P[:,i]) for i in range(3)], 1)

def wander(P, rng, amp, wave, keep=None):
    """让中轴自然歪扭：几个波长叠加，拐点处略尖（|sin| 型），keep 是 0..1 的保留权重"""
    n = len(P); s = np.arange(n)*DS; T = unit(np.gradient(P, axis=0)); a = unit(np.cross(T, [.31,.9,.28])); b = np.cross(T, a); d = np.zeros_like(P)
    for k, g in ((1, 1), (.47, .42), (.21, .16)):
        for ax in (a, b):
            q = s/(wave*k)+rng.random()*9; i = np.floor(q).astype(int); f = q-i; z = rng.uniform(-1, 1, i.max()+3); f = f*f*(3-2*f)*.6+f*.4; d += ax*((z[i]*(1-f)+z[i+1]*f)*amp*g)[:,None]
    w = sstep(0, .02, s)*(1 if keep is None else keep); return resample(P+d*np.broadcast_to(w, n)[:,None])

def lumpy(n, rng, wave):
    """平滑的一维噪声 -1..1，用来让粗细不匀"""
    x = np.arange(n)*DS/wave+rng.random(); i = x.astype(int); f = x-i; z = rng.uniform(-1, 1, i.max()+4); a, b, c, d = z[i], z[i+1], z[i+2], z[i+3]; return .5*(2*b+(c-a)*f+(2*a-5*b+4*c-d)*f*f+(3*b-a-3*c+d)*f**3)

def taper(n, r0, r1, tip=.0011, tail=.16, bump=None, p=1.):
    """半径：r0 → r1，最后 tail 段收成尖梢"""
    u = np.linspace(0, 1, n); r = r0+(r1-r0)*u**p; e = np.clip((u-1+tail)/tail, 0, 1); r = r*(1-e)**.9+tip*(1-(1-e)**.9)
    if bump is not None:
        for c, w, h in bump: r = r*(1+h*np.exp(-((u-c)/w)**2))
    return r
def knots(rng, n): return [(rng.uniform(.08,.85), rng.uniform(.012,.035), rng.uniform(.10,.30)) for _ in range(n)]

def twig(rng, parent, u, L, r0, ang, az=None, depth=1, roll='limb', up=.25, torn=False, wild=1., out=None, floor=None):
    """从 parent 的中轴里长出来的侧枝：先贴着母枝走一小段再外弯，根部整段埋在母枝内"""
    out = [] if out is None else out; i = int(u*(len(parent.P)-1)); T, N, B = parent.T[i], parent.N[i], parent.B[i]; az = rng.uniform(0, 2*np.pi) if az is None else az
    R = parent.r[i]; D = unit(T*np.cos(ang)+(N*np.cos(az)+B*np.sin(az))*np.sin(ang)+np.array([0,up,0])); j = max(i-int(R*1.1/DS), 0); p0 = parent.P[j]
    P = curve([p0, parent.P[i]+D*R*.35, parent.P[i]+D*(R*1.5), parent.P[i]+D*(R+L*.4)+np.array([0,up*L*.06,0]), parent.P[i]+D*(R+L)+np.array([0,up*L*.2,0])])
    P = wander(P, rng, min(L*.10, .011)*wild, max(L*.36, .022), keep=sstep(R*1.2, R*1.2+.02, np.arange(len(P))*DS))
    if floor is not None: P[:,1] = np.maximum(P[:,1], floor+r0)
    n = len(P); s0 = sstep(0, 1, np.arange(n)*DS/max(R*1.3, .004)); r = taper(n, r0, r0*.46, tail=.42, bump=knots(rng, 1+int(L/.05)), tip=.00065) if not torn else r0*(1-.25*np.linspace(0,1,n))
    s = Strand(P, r*(.55+.45*s0), roll, rng.random()*7, rng.random(), rng.uniform(-.4,.4), amp=.9, stretch=.55, torn=('tip',) if torn else None, seed=int(rng.integers(1,9999))); out.append(s)
    if depth>1 and L>.035:
        for _ in range(int(rng.integers(1, 3))): twig(rng, s, rng.uniform(.35,.75), L*rng.uniform(.3,.55), r0*rng.uniform(.5,.68), rng.uniform(.5,1.), depth=depth-1, up=up, out=out, wild=wild, floor=floor)
    return out

def bundle(axis, phase, off, turns):
    """绕树干轴拧着走的一股：返回 u∈[0,1] 上的点"""
    T = unit(np.gradient(axis, axis=0)); N = np.zeros_like(T); N[0] = unit(np.cross(T[0], [.2,.1,1.]))
    for i in range(1, len(T)): N[i] = unit(N[i-1]-T[i]*(N[i-1]@T[i]))
    B = np.cross(T, N); a = phase+np.linspace(0, turns*2*np.pi, len(T)); return axis+(N*np.cos(a)[:,None]+B*np.sin(a)[:,None])*np.asarray(off).reshape(-1,1)

def main_wood():
    rng = np.random.default_rng(20261216); S = []
    axis = curve([(-.168,.100,.0), (-.152,.150,.008), (-.112,.198,.014), (-.055,.226,.0), (.002,.236,-.014), (.056,.270,-.010), (.112,.304,.008), (.176,.302,.018), (.236,.334,.006), (.318,.384,-.012)]); n = len(axis); at = lambda f: int(f*(n-1))
    def strand(root, f0, f1, branch, phase, off, r, turns=.5, wob=.0075, flat=1.18, **k):
        """root：根梢 → 冠；中段绕树干轴走 f0..f1；branch：离开树干后的枝。r 按全长等分给"""
        seg = bundle(axis[at(f0):at(f1)+1], phase, np.linspace(off[0], off[1], at(f1)-at(f0)+1), turns*(f1-f0)); mid = seg[::max(len(seg)//8,1)]; R0 = np.array(root, float)
        P = curve(np.vstack([R0, mid]+([np.array(branch)] if branch is not None else []))); m = len(P); i = np.arange(m)*DS; l0 = np.linalg.norm(np.diff(R0, axis=0), axis=1).sum(); l1 = l0+len(seg)*DS
        P = wander(P, rng, wob, .052, keep=1-.72*sstep(l0*.75, l0+.02, i)*(1-sstep(l1, l1+.04, i))); P[:,1] = np.maximum(P[:,1], .0022); m = len(P); u = np.arange(m)/(m-1); q = np.interp(u, np.linspace(0,1,len(r)), r)
        q = q*(1+.13*lumpy(m, rng, .034)*sstep(0, .03, np.arange(m)*DS))
        S.append(Strand(P, q, 'trunk', rng.random()*7, rng.random(), rng.uniform(-.25,.25), amp=1.45, flat=1+(flat-1)*(.5+.9*sstep(0,.15,u)), fturn=rng.uniform(-.6,.6), seed=int(rng.integers(1,9999)), **k)); return S[-1]
    a = strand([(.112,.004,.156), (.078,.010,.120), (.030,.016,.112), (.006,.034,.078), (-.046,.038,.070), (-.078,.066,.046), (-.122,.092,.030)], .08, 1., None, .4, (.021,.004), [.0009,.0062,.0098,.0122,.0142,.0138,.0142,.0136,.0126,.0118,.0102,.0086,.0064,.0036,.0013], flat=1.3)
    b = strand([(-.292,.003,.140), (-.262,.010,.122), (-.252,.030,.084), (-.222,.050,.068), (-.196,.090,.034)], .04, .40, [(.020,.286,.008), (.044,.330,-.008), (.086,.346,-.034), (.120,.392,-.044)], 2.0, (.021,.015), [.0009,.0066,.0108,.0140,.0150,.0144,.0136,.0120,.0084,.0062,.0046,.0030,.0012], flat=1.35)
    c = strand([(-.340,.004,-.064), (-.302,.009,-.032), (-.272,.036,-.038), (-.232,.056,-.012), (-.198,.098,-.006)], .03, .60, [(.142,.270,.040), (.186,.262,.066), (.226,.282,.070), (.280,.268,.090)], 3.4, (.021,.012), [.0009,.0062,.0104,.0132,.0146,.0140,.0134,.0118,.0090,.0064,.0048,.0032,.0012], flat=1.25)
    d = strand([(.014,.003,-.156), (-.030,.010,-.122), (-.058,.034,-.104), (-.094,.050,-.058), (-.140,.094,-.024)], .06, .88, None, 4.9, (.020,.006), [.0009,.0060,.0096,.0124,.0134,.0130,.0124,.0112,.0088,.0056,.0012], flat=1.2)
    e = strand([(-.168,.003,.168), (-.160,.008,.134), (-.170,.026,.102), (-.150,.050,.070), (-.160,.086,.030)], .03, .20, [(-.146,.226,.010), (-.172,.262,-.002), (-.202,.292,-.020), (-.196,.336,-.036), (-.226,.364,-.040), (-.222,.398,-.054)], 1.2, (.018,.021), [.0009,.0046,.0068,.0078,.0092,.0112,.0122,.0116,.0100,.0080,.0062,.0048,.0034,.0022,.0011], wob=.0095, flat=1.3)
    g = strand([(-.240,.003,-.146), (-.216,.020,-.104), (-.224,.054,-.066), (-.190,.092,-.028)], .03, .50, None, 5.9, (.020,.012), [.0009,.0056,.0088,.0108,.0120,.0118,.0108,.0090,.0040], flat=1.3)
    S.append(Strand(axis[at(.05):at(.62)], np.interp(np.linspace(0,1,at(.62)-at(.05)), [0,.2,.5,1], [.006,.0165,.0145,.006]), 'trunk', 2., .3, amp=1.2, seed=3))
    # 树干腹面一道朽沟、冠部一个旧洞
    q = bundle(axis[at(.16):at(.50)], 1.25, .0265, .28); u = np.linspace(0,1,len(q)); S.append(Strand(q, .0062*np.sin(np.pi*u)**.7*(1+.25*np.sin(u*17))+.0004, 'limb', 1.3, .1, amp=2.2, flat=1.25, seed=9, carve=True))
    q = curve([(-.150,.150,.040), (-.140,.160,.018), (-.132,.168,.002)]); S.append(Strand(q, np.linspace(.0066,.0035,len(q)), 'limb', 4., .5, amp=1.6, flat=1.3, seed=21, carve=True))
    for p, u, L, r, ang, az, dep, tr in ((a,.80,.095,.0046,.75,1.4,2,0), (a,.91,.050,.0030,.7,4.2,1,0), (a,.70,.026,.0056,.95,2.6,1,1), (b,.84,.056,.0034,.8,.4,2,0), (b,.92,.034,.0022,.75,3.1,1,0), (c,.84,.056,.0030,.8,5.1,2,0), (c,.93,.030,.0020,.7,1.7,1,0),
                                          (e,.70,.074,.0036,.85,2.4,2,0), (e,.83,.046,.0026,.8,5.2,1,0), (e,.58,.018,.0046,1.0,.6,1,1), (d,.86,.060,.0036,.8,.9,2,0)): twig(rng, p, u, L, r, ang, az, dep, torn=bool(tr), out=S)
    for p, u, L, r, ang, az, dep in ((a,.20,.080,.0062,.6,1.2,2), (a,.09,.044,.0032,.65,4.0,1), (b,.19,.072,.0058,.6,2.2,2), (b,.09,.040,.0030,.7,5.0,1), (c,.17,.078,.0060,.6,4.4,2), (c,.26,.060,.0044,.7,1.0,1), (d,.17,.064,.0052,.65,.6,2), (g,.16,.050,.0036,.7,2.0,1)):     # 根梢再分须：朝根尖方向分
        twig(rng, Strand(p.P[::-1], p.r[::-1]), 1-u, L, r, ang, az, dep, roll='trunk', up=-.12, out=S, floor=-.001)
    return [Wood(S)]

def spider_wood():
    rng = np.random.default_rng(77); S = []; G = np.pi*(3-5**.5); M = 10
    for i in range(M):
        a, b = i*G+.4, (i+3.5)*G+rng.uniform(-.4,.4); lean = rng.uniform(.10,.16); cr = np.array([np.cos(a)*.012, .062+.012*np.sin(i*2.1), np.sin(a)*.010]); ro = np.array([np.cos(a), 0, np.sin(a)*.75])
        L, h = rng.uniform(.15,.245), rng.uniform(.17,.30); o = np.array([np.cos(b), 0, np.sin(b)*.62])
        c = [ro*lean+[0,.003,0], ro*lean*.62+[0,.016+.016*rng.random(),0], cr+ro*.022-[0,.012,0], cr+o*.012+[0,.024,0], o*L*.34+[0,h*.46,0], o*L*.64+[0,h*.64,0], o*L+[0,h,0]]
        P = wander(curve(c), rng, .0115, .052, keep=None); P[:,1] = np.maximum(P[:,1], .002); n = len(P); big = 1.25 if i in (0,4,7) else .92
        r = np.interp(np.arange(n)/(n-1), [0,.12,.3,.42,.6,.85,1], np.array([.0016,.0046,.0082,.0086,.0058,.0028,.0007])*big); s = Strand(P, r, 'trunk' if i%2 else 'limb', rng.random()*7, rng.random(), rng.uniform(-.5,.5), seed=int(rng.integers(1,9999))); S.append(s)
        for _ in range(3+(i%3==0)): twig(rng, s, rng.uniform(.46,.88), rng.uniform(.05,.115), rng.uniform(.0020,.0030)*big, rng.uniform(.55,1.05), depth=2, out=S, wild=1.1, up=.12)
        if i%2==0: q = Strand(P[::-1], r[::-1]); twig(rng, q, .84, .05, .0028, .7, None, 1, up=-.1, out=S, floor=0., wild=1.2)
    k = curve([(-.018,.040,.004), (0,.066,0), (.012,.094,-.004)]); S.append(Strand(k, np.interp(np.arange(len(k))/(len(k)-1), [0,.5,1], [.0035,.0150,.008]), 'trunk', 3, .2, seed=5))
    return [Wood(S)]

def branch_set():
    out = []
    for i, (c, r0, tw) in enumerate((
        ([(0,.02,0), (.10,.055,.012), (.20,.066,-.006), (.31,.112,-.016), (.42,.126,.010), (.50,.172,.022), (.575,.196,.012)], .0098, 6),
        ([(0,.02,0), (.09,.030,-.014), (.17,.072,-.010), (.27,.088,.016), (.37,.140,.020), (.465,.152,.0)], .0084, 5),
        ([(0,.02,0), (.07,.052,.012), (.15,.062,.020), (.23,.104,.004), (.32,.112,-.016), (.395,.150,-.012)], .0072, 4))):
        rng = np.random.default_rng(400+i); P = wander(curve(c), rng, .0085, .075); n = len(P); S = [Strand(P, taper(n, r0, r0*.36, tail=.26, tip=.0007, bump=knots(rng, 5), p=.85), 'trunk' if i!=1 else 'limb', rng.random()*7, rng.random(), .3, torn=('root',), seed=11+i)]
        # 另有一股细木拧在主枝下半段，截面不再是正圆
        m = int(n*.62); q = bundle(S[0].P[int(n*.05):m], rng.random()*6, r0*.62, .45); S.append(Strand(resample(q), taper(len(resample(q)), r0*.62, r0*.3, tail=.5, tip=.0009), 'trunk', rng.random()*7, rng.random(), seed=31+i))
        for j in range(tw): u = .26+.62*(j+rng.uniform(.1,.9))/tw; twig(rng, S[0], u, rng.uniform(.06,.14)*(1.15-.6*u), r0*(.5-.2*u), rng.uniform(.45,.85), j*2.4+rng.random(), depth=2, out=S, up=.1)
        out.append(Wood(S))
    return out
PIECES = {'wood_classic_main':main_wood, 'wood_root_spider':spider_wood, 'wood_branch_set':branch_set}
