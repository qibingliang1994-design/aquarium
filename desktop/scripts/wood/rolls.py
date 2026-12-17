"""表皮卷：把 rolls_cast.py 的命中点换成沿枝 × 绕枝的反照率 / 高度 / 粗糙度 / AO，首尾用最小误差切缝接成环。
高度 = 低频取射线半径（扫描几何），高频由扫描法线贴图在频域积分，两者一次求解。单位：占平均半径的比例。
用法：python rolls.py [卷名...]"""
import sys
import numpy as np
from common import HERE, SRC, TMP, bilinear, gauss, jload, lin, load, lum, pool, save, srgb, sstep, unit

def wet(l, rough, keep=.42):
    """风干的灰白木 → 浸透的暖褐：保留明度结构，压掉白藓与炭黑两头，色相往单宁色收，留 keep 的原色差"""
    L = np.maximum(lum(l), 1e-4); base = gauss(L, 90, (False, True)); t = L/np.maximum(base, 1e-3)      # 大块明暗（白藓、焦黑）按局部均值拉平
    mid = np.median(base); g = (base/mid)**.35*np.clip(t, .12, 2.6)**.92; g = g/(1+.16*np.maximum(g-1.5, 0)**2)
    hue = np.clip(l/L[...,None], .35, 2); warm = np.array([1.66,.86,.47], np.float32); dark = np.array([1.50,.90,.62], np.float32)
    k = sstep(.3, 1.3, g)[...,None]; ton = (dark*(1-k)+warm*k)*(1-keep)+hue*np.array([1.26,.945,.66], np.float32)*keep; ton /= lum(ton)[...,None]
    return np.clip(.074*g[...,None]*ton, .012, .6), rough

TONE = np.array([.116,.0625,.0325], np.float32)         # 浸水沉木的平均线性反照率

def fill(a, ok):
    """未命中处用周围值补（逐级放大的归一化高斯）"""
    w = ok.astype(np.float32)
    for s in (2, 6, 18, 60):
        m = w<.5
        if not m.any(): break
        b = gauss(w, s, (False, True)); c = gauss(a*(w if a.ndim==2 else w[...,None]), s, (False, True)); g = m&(b>.02)
        a = a.copy(); a[g] = c[g]/(b[g] if a.ndim==2 else b[g][:,None]); w = w.copy(); w[g] = 1
    return a

def heal(S, bad):
    """坏区（旁枝洞、锯痕）用同一卷沿枝错开的真实木纹补：羽化搬运，依次试几个错位，直到来源处也是好的"""
    n, W = bad.shape; bad = gauss(bad.astype(np.float32), 5, (False, True))>.06
    for k in (.34, -.34, .55, -.55, .8, -.8, .2, -.2):
        if not bad.any(): break
        d = int(k*W); idx = np.arange(n)+d; ok = ((idx>=0)&(idx<n))[:,None]&~bad[np.clip(idx,0,n-1)]; m = bad&ok; w = np.clip(gauss(m.astype(np.float32), 7, (False, True))*1.6, 0, 1)*ok; w = np.where(m, np.maximum(w,.999*(gauss(m.astype(np.float32),3,(False,True))>.75)), w)[...,None]
        S = S*(1-w)+S[np.clip(idx,0,n-1)]*w; bad = bad&~m
    return S
def seam(A, B):
    """A 尾接 B 头：动态规划找一条绕枝闭合的最小误差切缝，返回 0→1 的混合权重（缝两侧各羽化 6 行）"""
    e = gauss(((A-B)**2).sum(-1), 2, (False, True)); ov, W = e.shape; e[:8] = e[-8:] = 1e3; D = e.copy(); st = np.zeros(e.shape, np.int8)
    for x in range(1, W):
        p = D[:,x-1]; c = np.stack([np.r_[1e6,p[:-1]], p, np.r_[p[1:],1e6]]); k = c.argmin(0); st[:,x] = k-1; D[:,x] += c[k, np.arange(ov)]
    y = np.zeros(W, np.int32); y[-1] = D[:,-1].argmin()
    for x in range(W-1, 0, -1): y[x-1] = y[x]+st[y[x],x]
    y = y-(y[-1]-y[0])*(np.arange(W)/(W-1)-.5)                                                  # 绕一圈后首尾对上
    return sstep(-6, 6, np.arange(ov)[:,None]-y[None])[...,None]
def lap(A, B, feat):
    """重叠区：高频走切缝，颜色与高度的低频在整段重叠里缓慢过渡，避免绕枝一圈的色环和台阶"""
    ov = len(A); m = seam(feat(A), feat(B)); la, lb = gauss(A, 32, (False, True)), gauss(B, 32, (False, True)); w = sstep(0, ov-1, np.arange(ov))[:,None,None]; return (A-la)*(1-m)+(B-lb)*m+la*(1-w)+lb*w
def join(A, B, ov, feat): return np.concatenate([A[:-ov], lap(A[-ov:], B[:ov], feat), B[ov:]])
def ring(A, ov, feat): n = len(A); return np.concatenate([lap(A[n-ov:], A[:ov], feat), A[ov:n-ov]])

def build(name):
    info = jload(HERE/'rolls.json')[name]; z = np.load(TMP/f'cast_{name}.npz'); ok = z['ok']; H, W = ok.shape; r0 = float(z['r0']); src = info['src']; t = SRC/src/'textures'
    uv = z['uv'].reshape(-1,2)
    def tex(k):
        im = load(t/f'{src}_{k}_4k.jpg'); h, w = im.shape[:2]; return bilinear(im, uv[:,0]*w, (1-uv[:,1])*h).reshape(H, W, 3)       # Blender 的 v 朝上
    alb, arm, nm = lin(tex('diff')), tex('arm'), tex('nor_gl')*2-1
    n, T, B = z['n'], z['t'], z['b']; nw = unit(T*nm[...,:1]+B*nm[...,1:2]+n*nm[...,2:]); r = fill(z['r'], ok); rs = gauss(r, 70, (False, True))
    spike = ok&(abs(r-rs)<.38*rs); r = fill(np.where(spike, r, 0), spike)                                                                # 旁枝、翘皮这些远离本体的命中剔掉再补
    slope = lambda v: (np.clip(-v[...,0]/np.maximum(v[...,2],.22), -2.2, 2.2), np.clip(-v[...,1]/np.maximum(v[...,2],.22), -2.2, 2.2))
    gs, gt = slope(nw); gs, gt = fill(np.where(spike, gs, 0), spike), fill(np.where(spike, gt, 0), spike)
    # 自检：几何半径的坡度应与贴图法线坡度同号，绿通道方向若反了这里会变负
    ds, dt = float(z['ds']), 2*np.pi*r0/W; q = gauss(r, 5, (False, True)); cs = np.corrcoef(np.gradient(q, ds, axis=0)[spike], gauss(gs, 5, (False, True))[spike])[0,1]; ct = np.corrcoef(np.gradient(q, dt, axis=1)[spike], gauss(gt, 5, (False, True))[spike])[0,1]
    flip = unit(T*nm[...,:1]-B*nm[...,1:2]+n*nm[...,2:]); fs, ft = slope(flip); gh = lambda a: a-gauss(a, 8, (False, True)); rh = gh(gauss(r, 2, (False, True)))
    c2 = [np.corrcoef(np.gradient(rh, dt, axis=1)[spike], gh(v)[spike])[0,1] for v in (gt, ft)]
    alb, rough, ao = (fill(np.where(spike if a.ndim==2 else spike[...,None], a, 0), spike) for a in (alb, arm[...,1], arm[...,0]))
    r = r-gauss(r, W*.45, (False, True))+r0                                                                                              # 先去锥度和弯曲，首尾才接得平
    bad = ~spike; y = np.linspace(*info['range'], H)
    for a, b in info.get('cut', []): bad[(y>a)&(y<b)] = True
    S = heal(np.dstack([alb, rough, ao, r, gs, gt]), bad); S = ring(S, int(H*.16), lambda a: np.dstack([lum(a[...,:3])/max(lum(alb).mean(),1e-4), a[...,5]/r0*6, a[...,7]*.5]))
    alb, rough, ao, r, gs, gt = S[...,:3], *(S[...,i] for i in range(3, 8))
    H = len(r); fy, fx = np.meshgrid(np.fft.fftfreq(H, ds), np.fft.rfftfreq(W, dt), indexing='ij'); ky, kx = 2*np.pi*fy, 2*np.pi*fx; k2 = kx**2+ky**2; lam = (2*np.pi/(.22*r0))**2
    F = np.fft.rfft2; h = np.fft.irfft2((lam*F(r)-1j*ky*F(gs)-1j*kx*F(gt))/(lam+k2), (H, W)).astype(np.float32)
    h = h/r0; h = h-gauss(h, W*.9, (True, True)); h = .30*np.tanh(h/.30)                                                                # 去掉锥度和弯曲，留下一圈里的棱与沟
    alb, rough = wet(alb, rough); from PIL import Image
    def rs_(a, w=1024):
        f = lambda c: np.asarray(Image.fromarray(c.astype(np.float32)).resize((w, int(round(H/W*w))), Image.LANCZOS)); return f(a) if a.ndim==2 else np.dstack([f(a[...,i]) for i in range(a.shape[2])])
    w = 1536 if W>=1536 else 1024; out = dict(alb=rs_(alb, w), h=rs_(h, w), rough=rs_(rough, w), ao=rs_(ao, w)); np.savez(TMP/f'roll_{name}.npz', **{k:v.astype(np.float16) for k,v in out.items()})
    g = out['h']; save(np.concatenate([srgb(out['alb']), np.repeat(np.clip(.5+g*2.5,0,1)[...,None],3,2)], 1), TMP/f'roll_{name}.jpg', 88)
    print(f'{name:6s} {g.shape} 高度 std {g.std():.3f}，反照率均值 {out["alb"].mean((0,1)).round(3)}，法线/几何坡度相关 沿枝 {cs:.2f} 绕枝 {ct:.2f}，绿通道正/反 {c2[0]:.2f}/{c2[1]:.2f}', flush=True)

def long(name, segs, W=1024):
    """把几段表皮拼成长卷（首尾闭合）。段 = [卷, 起点, 长度, 绕枝错位, 是否镜像]，长度以一圈周长为单位。存 .npy 供多进程内存映射"""
    from PIL import Image
    def seg(q):
        n, a, l, sh, mir = q; z = np.load(TMP/f'roll_{n}.npz'); f = z['h'].astype(np.float32); k = {'barkB':.8, 'barkC':.75}.get(n, 1)
        S = np.dstack([z['alb'].astype(np.float32), f*k, z['rough'].astype(np.float32), z['ao'].astype(np.float32)]); w = S.shape[1]
        if w!=W: S = np.dstack([np.asarray(Image.fromarray(S[...,i]).resize((W, round(len(S)*W/w)), Image.LANCZOS)) for i in range(6)])
        S[...,:3] = np.clip(S[...,:3]*(TONE/S[...,:3].mean((0,1))), .008, .6)                     # 各卷色调归一
        S = np.take(S, np.arange(int(a*W), int((a+l)*W)), 0, mode='wrap'); S = np.roll(S, int(sh*W), 1); return S[:,::-1] if mir else S
    feat = lambda a: np.dstack([lum(a[...,:3])*9, a[...,3]*5]); ov = int(.22*W); P = seg(segs[0])
    for q in segs[1:]: P = join(P, seg(q), ov, feat)
    P = ring(P, ov, feat); np.save(TMP/f'long_{name}.npy', P.astype(np.float16))
    from field import make_mips; make_mips(name)
    save(np.rot90(np.concatenate([srgb(P[...,:3]), np.repeat(np.clip(.5+P[...,3:4]*2.5,0,1),3,2)], 1))[::2,::2], TMP/f'long_{name}.jpg', 88); print(f'长卷 {name} {P.shape[:2]}', flush=True)

if __name__=='__main__':
    J = jload(HERE/'rolls.json'); L = J.pop('long'); names = [n for n in sys.argv[1:] if n in J] if len(sys.argv)>1 else list(J)
    with pool(3) as ex: list(ex.map(build, names)); list(ex.map(long, L, L.values()))
