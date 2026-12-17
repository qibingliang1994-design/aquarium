"""隐式木体：一件沉木 = 若干股根束，每股是带半径的曲线，表面按表皮卷起伏，股与股用指数平滑并融合。
全部属性都是三维位置的函数，所以网格怎么切、UV 怎么分都不影响连续性；木纹坐标沿每股累积，天然顺着枝条走。"""
import numpy as np
from common import TMP, unit, sstep

class Roll:
    """长卷的 mip 链（内存映射）。行 = 沿枝、列 = 绕枝，两向都环绕"""
    def __init__(s, name):
        s.lv = [np.load(TMP/f'long_{name}.npy', mmap_mode='r')]
        for i in range(1, 6): s.lv.append(np.load(TMP/f'long_{name}_{i}.npy', mmap_mode='r'))
    def at(s, sig, th, lod, full):
        """@param sig 沿枝坐标（以周长为单位） @param th 0..1 绕枝 @param lod 连续 mip 级；full=False 只取高度"""
        l = np.clip(lod, 0, 4.999); a = l.astype(np.int64); f = (l-a).astype(np.float32)[:,None]; c = slice(None) if full else slice(3,4)
        out = np.zeros((len(sig), 6 if full else 1), np.float32)
        for k in np.unique(a):
            m = a==k
            for lv, w in ((k, 1-f[m]), (k+1, f[m])):
                t = s.lv[lv]; h, W = t.shape[:2]; x, y = th[m]*W-.5, sig[m]*s.lv[0].shape[1]/s.lv[0].shape[0]*h-.5
                x0, y0 = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64); u, v = (x-x0).astype(np.float32)[:,None], (y-y0).astype(np.float32)[:,None]
                x1, y1, x0, y0 = (x0+1)%W, (y0+1)%h, x0%W, y0%h; g = lambda j, i: t[j, i][:,c].astype(np.float32)
                out[m] += w*((g(y0,x0)*(1-u)+g(y0,x1)*u)*(1-v)+(g(y1,x0)*(1-u)+g(y1,x1)*u)*v)
        return out
def make_mips(name):
    a = np.load(TMP/f'long_{name}.npy').astype(np.float32)
    for i in range(1, 6):
        a = a[:len(a)//2*2]; a = (a[::2]+a[1::2])/2; a = (a[:,::2]+a[:,1::2])/2; np.save(TMP/f'long_{name}_{i}.npy', a.astype(np.float16))

def vnoise(x, y, seed=0):
    """二维值噪声 0..1"""
    xi, yi = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64); u, v = x-xi, y-yi; u, v = u*u*(3-2*u), v*v*(3-2*v)
    def h(a, b): n = (a*374761393+b*668265263+seed*982451653)&0xffffffff; n = ((n^(n>>13))*1274126177)&0xffffffff; return ((n^(n>>16))&0xffff)/65535.
    return (h(xi,yi)*(1-u)+h(xi+1,yi)*u)*(1-v)+(h(xi,yi+1)*(1-u)+h(xi+1,yi+1)*u)*v

def relax(P, r, k=1.3):
    """急弯处把中轴捋顺，直到弯曲半径 ≥ k × 枝半径；否则弯内侧最近点会跳变，木纹断成一道横线"""
    P = P.astype(float).copy(); n = len(P); h = 4
    if n<2*h+3: return P
    for _ in range(400):
        a, b, c = P[:-2*h], P[h:-h], P[2*h:]; A = np.linalg.norm(np.cross(b-a, c-a), axis=1); kap = np.zeros(n); kap[h:-h] = 2*A/np.maximum(np.linalg.norm(b-a,axis=1)*np.linalg.norm(c-b,axis=1)*np.linalg.norm(c-a,axis=1), 1e-12); bad = kap*r*k>1
        if not bad.any(): break
        w = np.convolve(bad.astype(float), np.ones(4*h+1), 'same')>0; w[[0,-1]] = False; m = P.copy(); m[1:-1] = (P[:-2]+P[2:])/2; P[w] = P[w]*.35+m[w]*.65
    return P
class Strand:
    """P 中轴点（等距）、r 半径；torn 末端 / 首端撕裂；amp 起伏倍率；stretch 木纹沿枝拉伸（<1 更舒展）"""
    def __init__(s, P, r, roll='trunk', sig0=0., th0=0., twist=0., amp=1., stretch=.62, torn=None, seed=0, flat=1., fturn=.3, carve=False):
        P = P if carve else relax(P, np.asarray(r)*np.max(flat)); s.carve = carve; s.P, s.r, s.roll, s.amp, s.torn, s.seed = P.astype(np.float32), r.astype(np.float32), roll, amp, torn, seed
        n = len(P); T = unit(np.gradient(P, axis=0)); N = np.zeros_like(T); a = np.cross(T[0], [0,0,1.]) if abs(T[0][2])<.9 else np.cross(T[0], [0,1.,0]); N[0] = unit(a)
        for i in range(1, n): v = N[i-1]-T[i]*(N[i-1]@T[i]); N[i] = unit(v)                     # 平行移动标架，木纹不会无故打转
        s.T, s.N, s.B = T.astype(np.float32), N.astype(np.float32), np.cross(T, N).astype(np.float32)
        ds = np.r_[0, np.linalg.norm(np.diff(P, axis=0), axis=1)]; s.len = np.cumsum(ds); R = np.maximum(r, .0035)
        s.sig = (sig0+np.cumsum(ds/(2*np.pi*R))*stretch).astype(np.float32); s.th = (th0+twist*s.len/max(s.len[-1],1e-6)).astype(np.float32)
        # 截面压扁：flat = 长短轴比的开方，长轴方向沿枝慢慢转；再叠两瓣的低频凹凸，免得像车出来的圆棍
        f = np.broadcast_to(np.asarray(flat, np.float32), n); a = seed*1.7+fturn*2*np.pi*s.len/max(s.len[-1],1e-6); s.fc, s.fs = ((f-1)*np.cos(2*a)).astype(np.float32), ((f-1)*np.sin(2*a)).astype(np.float32)
        g = r[:,None]*1.45*f.max(); s.lo, s.hi = (P-g).min(0), (P+g).max(0)

class Wood:
    """@param k 融合半径占股半径的比例"""
    def __init__(s, strands, k=.27, kmax=.0048): s.S, s.k, s.kmax, s.rolls = strands, k, kmax, {n:Roll(n) for n in {q.roll for q in strands}}
    def near(s, lo, hi, reach): return [j for j, q in enumerate(s.S) if (q.lo-reach<hi).all() and (q.hi+reach>lo).all()]

    def one(s, q, p, foot, full):
        """点到一股的距离与表面属性。p n×3，空间上要聚在一起（先按包围盒裁掉远处的中轴点）"""
        c = (p.min(0)+p.max(0))/2; R = np.linalg.norm(p-c, axis=1).max(); dc = np.linalg.norm(q.P-c, axis=1)-q.r; keep = np.flatnonzero(dc<=dc.min()+2*R+1e-3); i0, i1 = max(keep[0]-1,0), min(keep[-1]+2, len(q.P))
        P = q.P[i0:i1]; m = len(P); d2 = (p*p).sum(1)[:,None]+(P*P).sum(1)[None]-2*(p@P.T); i = d2.argmin(1)
        best = None                                                                            # 最近点前后两段都投影一次，取近的
        for a in (np.maximum(i-1,0), np.minimum(i, m-2)):
            A, D = P[a], P[a+1]-P[a]; t = np.clip(((p-A)*D).sum(1)/np.maximum((D*D).sum(1),1e-14), 0, 1); v = p-A-D*t[:,None]; e = (v*v).sum(1)
            if best is None: best = [a, t, v, e]
            else: g = e<best[3]; best = [np.where(g, a, best[0]), np.where(g, t, best[1]), np.where(g[:,None], v, best[2]), np.where(g, e, best[3])]
        a, t, v, e = best; a = a+i0; L = lambda z: z[a]*(1-t)+z[a+1]*t if z.ndim==1 else z[a]*(1-t)[:,None]+z[a+1]*t[:,None]
        r, sig, x, y = L(q.r), L(q.sig), (v*L(q.N)).sum(1), (v*L(q.B)).sum(1); rho = np.sqrt(e); an = np.arctan2(y, x)
        ca, sa = np.cos(2*an), np.sin(2*an); r = r*(1+(L(q.fc)*ca+L(q.fs)*sa)*sstep(.1, .7, rho/np.maximum(r,1e-5)))
        th = an/(2*np.pi)+L(q.th); th = th-np.floor(th); q.last = (L(q.len), th, r); over = (v*L(q.T)).sum(1)    # over：超出两端的轴向量，让端头的木纹继续走
        sig = sig+over/(2*np.pi*np.maximum(r,.0035))*.6; W = s.rolls[q.roll].lv[0].shape[1]; lod = np.log2(np.maximum(foot/(2*np.pi*np.maximum(r,1e-4)/W), 1))
        A = s.rolls[q.roll].at(sig, th, lod, full); h = A[:,3 if full else 0]; hr = h*r*q.amp*sstep(.15, .6, rho/np.maximum(r,1e-5)); d = rho-r-hr
        tear = np.zeros(len(p), np.float32)
        if q.torn:
            for end in q.torn:
                g, rr, o = (q.len[-1], q.r[-1], L(q.len)+over) if end=='tip' else (0., q.r[0], -(L(q.len)+over)); z = o-(g if end=='tip' else 0.)
                n = vnoise(x/rr*2.6+q.seed, y/rr*2.6, q.seed)*.9+vnoise(x/rr*7, y/rr*7+q.seed, q.seed+1)*.75+vnoise(x/rr*17, y/rr*17, q.seed+2)*.3
                c = z+rr*(.2+2.0*n); d = np.maximum(d, c*.55); tear = np.maximum(tear, sstep(-.12, .05, (c*.55-(rho-r-hr))/np.maximum(r,1e-5)))     # 撕裂面：沿轴长短不齐的木纤维
        return d.astype(np.float32), r, A, tear

    def eval(s, p, foot=.0003, full=False, cand=None, reach=.012):
        """合成距离；full 时另给反照率、粗糙度、AO、细高度。p 为空间相邻的一批点"""
        cand = s.near(p.min(0), p.max(0), reach) if cand is None else cand
        if not cand: return (np.full(len(p), reach, np.float32),)+((None,)*5 if full else ())
        cut = [j for j in cand if s.S[j].carve]; cand = [j for j in cand if not s.S[j].carve]
        if not cand: return (np.full(len(p), reach, np.float32),)+((None,)*5 if full else ())
        D, R, X, E = zip(*(s.one(s.S[j], p, foot, full) for j in cand)); D = np.stack(D); R = np.stack(R); m = D.min(0)
        w = np.exp(-(D-m)/.004); k = np.minimum(s.k*(w*R).sum(0)/w.sum(0), s.kmax)+1e-5; e = np.exp(-(D-m)/k); f = m-k*np.log(e.sum(0)); hole = np.zeros(len(p), np.float32)
        for j in cut:                                                                          # 朽洞与裂沟：挖掉一条带毛边的槽，洞壁颜色压深
            c = -s.one(s.S[j], p, foot, False)[0]; kc = .0007; g = kc*np.logaddexp(f/kc, c/kc); hole = np.maximum(hole, sstep(-.0012, .0012, c-f)); f = g.astype(np.float32)
        if not full: return (f,)
        kt = np.minimum(k*.26, .0013)+1e-5; W = np.exp(-(D-m)/kt); W /= W.sum(0); X = np.stack(X); a = (W[...,None]*X).sum(0)          # 反照率切换带很窄，且高处先露 = 高度混合
        return f, a[:,:3], a[:,4], a[:,5], a[:,3], np.maximum((W*np.stack(E)).sum(0), hole)

    def locate(s, p):
        """每点归属的股、沿枝长度、绕枝角、半径；给 UV 分块用"""
        j = np.zeros(len(p), np.int32); o = np.zeros((len(p),3), np.float32)
        key = np.floor(p/.016).astype(int); k = np.lexsort((key[:,2],key[:,1],key[:,0])); cut = np.r_[0, np.flatnonzero(np.any(np.diff(key[k],axis=0),axis=1))+1, len(k)]
        for a, b in zip(cut[:-1], cut[1:]):
            i = k[a:b]; q = p[i].astype(np.float32); c = [x for x in s.near(q.min(0), q.max(0), .012) if not s.S[x].carve]; D, Z = [], []
            for x in c: D.append(s.one(s.S[x], q, .002, False)[0]); Z.append(np.stack(s.S[x].last, 1))
            m = np.argmin(D, 0); j[i] = np.array(c)[m]; o[i] = np.stack(Z)[m, np.arange(len(i))]
        return j, o
