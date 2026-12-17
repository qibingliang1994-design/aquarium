"""骨架（叶片与管段清单）→ 三角网。同一骨架按 detail 出高模与 LOD，两级轮廓一致。坐标 y 向上。"""
import math
import numpy as np
UP = np.array([0,1,0.])
unit = lambda v: v/max(np.linalg.norm(v),1e-9)
def cross(a, b): return np.array([a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]])
def rot(v, k, a):
    c, s = math.cos(a), math.sin(a); return v*c+cross(k,v)*s+k*np.dot(k,v)*(1-c)

class Plant:
    def __init__(self, atlas): self.at, self.leaves, self.tubes = atlas, [], []
    def leaf(self, **k): self.leaves.append(k)
    def tube(self, pts, rad, strip='stem', v=(0,1), sides=5, keep=True): self.tubes.append(dict(pts=np.array(pts,float), rad=np.broadcast_to(np.asarray(rad,float),(len(pts),)).copy(), strip=strip, v=v, sides=sides, keep=keep))

def ring_widths(c, rows):
    """各排顶点的半宽：弦线必须包住轮廓（中间靠 alpha 修边）"""
    key = tuple(rows); memo = c.setdefault('_w', {})
    if key in memo: return memo[key]
    n = len(c['L']); out = []
    for e in (c['L'], c['R']):
        f = lambda v: e[np.clip((np.asarray(v)*n).astype(int),0,n-1)]; w = f(rows)+2.5
        cap = e.max()*1.10+3
        for _ in range(60):
            w = np.minimum(w, cap)
            for i in range(len(rows)-1):
                t = np.linspace(0,1,24); d = (f(rows[i]+(rows[i+1]-rows[i])*t)+1.5-(w[i]*(1-t)+w[i+1]*t)).max()
                if d>0: w[i] += d*0.55; w[i+1] += d*0.55
        out.append(np.minimum(w, cap))
    memo[key] = out; return out

def leaf_mesh(l, at, d):
    """p 起点、t 初始走向、n 叶面法向（正面）、L 长度；bend 总弯角（正 = 叶尖下垂）、bp 弯曲集中度、twist 扭转、fold V 形折角、curl 横向卷、wave 叶缘起伏"""
    c = at['cells'][l['cell']]; rows, cols = d; rows = np.asarray(rows,float); L = l['L']; m = L/c['hpx']*l.get('ws',1)
    wl, wr = ring_widths(c, rows); sub = 6; nR = len(rows); P, F = [], []
    t, n = unit(l['t']), l['n']; n = unit(n-t*np.dot(n,t)); p = np.array(l['p'],float); bend, bp, tw, side = l.get('bend',0), l.get('bp',1.0), l.get('twist',0), l.get('side',0)
    vprev = 0
    for i, v in enumerate(rows):
        for k in range(sub if i else 0):
            a, b = vprev+(v-vprev)*k/sub, vprev+(v-vprev)*(k+1)/sub; q = (b**bp-a**bp); s = cross(t,n)
            t2 = rot(t, s, -bend*q); n = rot(n, s, -bend*q); t = t2
            if side: g = side*(b-a); t, n = rot(t, n, g), n
            if tw: n = rot(n, t, tw*(b-a))
            t = unit(t); n = unit(n-t*np.dot(n,t)); p = p+t*L*(b-a)
        vprev = v; P.append(p.copy()); F.append((t.copy(), n.copy(), cross(t,n)))
    fold, curl, wa, wf, ph = l.get('fold',0.2), l.get('curl',0), l.get('wave',0), l.get('wf',3), l.get('ph',0)
    us = np.linspace(-1,1,cols+1) if cols>1 else np.array([-1,1.]); V, UV = [], []
    ref = []
    for i, v in enumerate(rows):
        t, n, s = F[i]
        for u in us:
            ref.append(n)
            w = (wl if u<0 else wr)[i]; x = u*w*m; z = abs(x)*math.tan(fold) if cols>1 else 0; z -= curl*abs(u)**2*w*m
            if wa: z += wa*abs(u)**1.5*math.sin(ph+wf*2*math.pi*v+(1.9 if u>0 else 0)+0.7*math.sin(ph*3+v*5))*min(1,4*v)*min(1,5*(1.02-v)+0.2)
            V.append(P[i]+s*x+n*z); UV.append((min(max(c['u']+u*w*c['sx'],0),1), c['v0']+(c['v1']-c['v0'])*v))
    C = len(us); T = []
    for i in range(nR-1):
        for j in range(C-1):
            a, b, e, f = i*C+j, i*C+j+1, (i+1)*C+j+1, (i+1)*C+j
            T += [(a,b,e),(a,e,f)] if (i+j)%2 else [(a,b,f),(b,e,f)]
    V, T = np.array(V), np.array(T)
    N = normals(V,T,np.array(ref))
    if cols==1:                                                       # 单格宽的叶片用法线补出中脉折面的明暗
        N += np.array([F[i][2]*-u*(math.tan(fold)+0.12) for i in range(nR) for u in us]); N /= np.linalg.norm(N,axis=1)[:,None]
    return V, N, np.array(UV), T

def normals(V, T, ref):
    g = np.cross(V[T[:,1]]-V[T[:,0]], V[T[:,2]]-V[T[:,0]]); N = np.zeros_like(V)
    for k in range(3): np.add.at(N, T[:,k], g)
    if (N*ref).sum()<0: raise AssertionError('叶面绕序反了')
    l = np.linalg.norm(N,axis=1); bad = l<1e-12; N[bad] = ref[bad]; return N/np.maximum(np.linalg.norm(N,axis=1),1e-12)[:,None]

def tube_mesh(tb, at, sides, step):
    P, R = tb['pts'], tb['rad']; s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))]; s /= s[-1]
    if step>1: k = sorted(set(list(range(0,len(P),step))+[len(P)-1])); P, R, s = P[k], R[k], s[k]
    T = np.gradient(P, axis=0); T = np.array([unit(t) for t in T]); n = cross(T[0],[0.31,0.2,0.93]); n = unit(n); V, N, UV = [], [], []
    u0, u1 = at['strips'][tb['strip']]; v0, v1 = tb['v']
    for i in range(len(P)):
        n = unit(n-T[i]*np.dot(n,T[i])); b = cross(T[i],n)
        for j in range(sides+1):
            a = 2*math.pi*j/sides; d = n*math.cos(a)+b*math.sin(a); V.append(P[i]+d*R[i]); N.append(d); q = abs(2*j/sides-1); UV.append((u0+(u1-u0)*q, 0.995-0.99*(v0+(v1-v0)*s[i])))
    S = sides+1; F = []
    for i in range(len(P)-1):
        for j in range(sides): a, b, c, d = i*S+j, i*S+j+1, (i+1)*S+j+1, (i+1)*S+j; F += [(a,b,c),(a,c,d)]
    return np.array(V), np.array(N), np.array(UV), np.array(F)

def mesh(pl, at, d):
    """d: rows / cols 叶片网格，keep 保留比例（少留的叶片按比例放宽），sides / step 管段"""
    out = []; n = len(pl.leaves); acc = 0.0; keep = d.get('keep',1)
    for l in pl.leaves:
        acc += l.get('imp',keep) if keep<1 else 1
        if acc<1: continue
        acc -= 1; l = {**l, 'ws':l.get('ws',1)*d.get('widen',1)}; out.append(leaf_mesh(l, at, (d['rows'], 1 if l.get('f',1)<d.get('flat',0) else d['cols'])))
    for t in pl.tubes:
        if keep<1 and not t['keep']: continue
        out.append(tube_mesh(t, at, d.get('sides',t['sides']), d.get('step',1)))
    V, N, UV, T, o = [], [], [], [], 0
    for v, nn, uv, t in out: V.append(v); N.append(nn); UV.append(uv); T.append(t+o); o += len(v)
    V = np.concatenate(V); f = 1.5e-3; y = V[:,1]; V[:,1] = np.where(y<f, f*np.exp(np.minimum((y-f)/f,0)), y)        # 触地的叶子贴着地面铺开，不穿土
    V[:,1] -= V[:,1].min(); return V, np.concatenate(N), np.concatenate(UV), np.concatenate(T)
