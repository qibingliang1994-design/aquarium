"""成形以后的局部修形。只动躯干网格和眼心，贴图跟着走；每项由鱼种配置打开，没写就不动。
snoutBlunt [x1, 强度, 上缘占比]：侧照描出来的吻端按直线收尖，正面成了尖喙。x1 以前的截面改按四分之一椭圆收口，宽和上缘一起变圆
softFlank [x0, x1, sig]：下颌轮廓骤降处，逐圈截面的宽度跟着突变，颊上折出一道竖台阶。把鼓起的源强沿体侧抹匀，再按轮廓重新鼓起来，侧影不变
snoutFill [x1, 强度]：照片里嘴微张或下颌内收，吻尖以下突然缺一块，成了上面一个尖喙。x1 以前按椭圆把下缘补圆
snoutWidth [[x, 半宽], …]：俯视的宽度表，只收不放。侧照鼓出来的吻和头一样宽，俯视成了圆柱；第一个点取眼前缘的原宽
lips {pts: [[x, z], …], w, amp, even}：沿合上的嘴缝（侧面投影）上下各鼓一条唇，嘴角处收平。颜色和法线上的缝另由 mouthSlit 描
headWarp [[x, 半宽, dz, 下沿 z0, 上沿 z1, 顶缘剩几成]]：眼或额整体上移、下移"""
import numpy as np
from common import blur, gauss, lum

sm = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a+1e-12), 0, 1))
unit = lambda v: v/(np.linalg.norm(v, axis=-1, keepdims=True)+1e-12)


def normals(P):
    """环面网格的几何法线，朝外"""
    s = np.gradient(P, axis=0)
    t = np.roll(P, -1, 1)-np.roll(P, 1, 1)
    n = np.cross(s, t)
    mid = P.mean(1, keepdims=True)
    out = np.sign((n*(P-mid)).sum((1, 2)))[:, None, None]
    return unit(n*np.where(out==0, 1, out))


def blunt(P, x1, k, up=1.0):
    x = P[:, :, 0].mean(1); tip = x.max(); lo = P[:, :, 2].min(1); hi = P[:, :, 2].max(1); half = np.abs(P[:, :, 1]).max(1)
    i = np.argmin(np.abs(x-x1)); t = np.clip((x-x1)/(tip-x1), 0, 1); cap = np.sqrt(1-t**2)
    grow = lambda q: np.where(x>x1, 1+k*(np.maximum(q[i]*cap/np.maximum(q, 1e-4), 1)-1), 1)
    wide = np.minimum(grow(half), 6); tall = np.minimum(1+(grow(hi-lo)-1)*up, 6)
    P[:, :, 1] *= wide[:, None]; P[:, :, 2] = lo[:, None]+(P[:, :, 2]-lo[:, None])*tall[:, None]


def fill_chin(P, x1, k):
    x = P[:, :, 0].mean(1); tip = x.max(); i = np.argmin(np.abs(x-x1)); zc = P[np.argmax(x), :, 2].mean(); lo = P[:, :, 2].min(1)
    t = np.clip((x-x1)/(tip-x1), 0, 1); want = (zc-lo[i])*np.sqrt(1-t**2); s = np.where(x>x1, 1+k*(np.maximum(want/np.maximum(zc-lo, 1e-3), 1)-1), 1)[:, None]
    P[:, :, 2] = np.where(P[:, :, 2]<zc, zc+(P[:, :, 2]-zc)*s, P[:, :, 2])


def narrow(P, table):
    x = P[:, :, 0].mean(1); half = np.abs(P[:, :, 1]).max(1); q = np.array(sorted(table), float); want = gauss(np.interp(x, q[:, 0], q[:, 1])[:, None].repeat(3, 1), 2)[:, 1]
    P[:, :, 1] *= np.where(x>q[0, 0], np.minimum(want/np.maximum(half, 1e-4), 1), 1)[:, None]


def lips(P, o):
    q = np.array(sorted(o['pts']), float); w, amp = o['w'], o['amp']; d = P[..., 2]-np.interp(P[..., 0], q[:, 0], q[:, 1])
    m = sm(5*w, 3*w, np.abs(d))*sm(q[0, 0]-5*w, q[0, 0]-w, P[..., 0]); m[:3] = 0; flat = blur(blur(P, o.get('even', 7), 1, True), 2, 0); P += (flat-P)*m[..., None]          # 扫描件自带的嘴沟先抹平，不然唇缝里是一排碎三角
    bump = np.exp(-((np.abs(d)-w)/(0.6*w))**2)*sm(q[0, 0]-w, q[0, 0]+2*w, P[..., 0])*sm(q[-1, 0]+0.002, q[-1, 0]-0.006, P[..., 0])
    P += normals(P)*(amp*bump)[..., None]


def flank(P, x0, x1, sig):
    """解 ∇²u = −f，u = y²，轮廓上为 0：f 抹匀以后宽度不再随下缘骤降突变"""
    d = 0.0025; pad = 0.06; x = P[:, :, 0].mean(1); o = np.argsort(x); z = P[:, :, 2]
    gx = np.arange(x0-pad, min(x1+pad, x.max()-0.004), d); gz = np.arange(z.min()-0.02, z.max()+0.02, d)
    lo, hi = np.interp(gx, x[o], z.min(1)[o]), np.interp(gx, x[o], z.max(1)[o]); inside = (gz[None]>lo[:, None]+d/2) & (gz[None]<hi[:, None]-d/2)
    u = np.zeros((len(gx), len(gz))); rows = [np.argmin(np.abs(x-q)) for q in gx]
    for a, i in enumerate(rows):
        s = P[i, :, 1]>=0; j = np.argsort(z[i][s]); u[a] = np.interp(gz, z[i][s][j], P[i, s, 1][j]**2, 0, 0)
    u = np.where(inside, u, 0); lap = lambda q: np.pad(q[2:, 1:-1]+q[:-2, 1:-1]+q[1:-1, 2:]+q[1:-1, :-2]-4*q[1:-1, 1:-1], 1)
    m = inside.astype(float); core = np.pad(inside[2:, 1:-1] & inside[:-2, 1:-1] & inside[1:-1, 2:] & inside[1:-1, :-2] & inside[1:-1, 1:-1], 1)
    f = np.where(core, lap(u), 0); g = sig/d; B = lambda q: blur(blur(q, g, 0), g, 1); f = B(f)/np.maximum(B(core.astype(float)), 0.05)
    free = inside.copy(); w = sm(x0-pad*0.5, x0, gx)*sm(x1+pad*0.5, x1, gx); free[w<=0] = False; v = u.copy()
    for _ in range(9000): v[1:-1, 1:-1] = np.where(free[1:-1, 1:-1], (v[2:, 1:-1]+v[:-2, 1:-1]+v[1:-1, 2:]+v[1:-1, :-2]-f[1:-1, 1:-1])/4, v[1:-1, 1:-1])
    ratio = np.clip(np.sqrt(np.maximum(v, 0)+1e-6)/np.sqrt(u+1e-6), 0.4, 2.2); ratio = 1+(np.where(inside, ratio, 1)-1)*w[:, None]
    fx = np.clip((P[..., 0]-gx[0])/d, 0, len(gx)-1.001); fz = np.clip((P[..., 2]-gz[0])/d, 0, len(gz)-1.001); i, j = fx.astype(int), fz.astype(int); a, b = fx-i, fz-j
    r = ratio[i, j]*(1-a)*(1-b)+ratio[i+1, j]*a*(1-b)+ratio[i, j+1]*(1-a)*b+ratio[i+1, j+1]*a*b
    P[..., 1] *= np.where((P[..., 0]>gx[0]) & (P[..., 0]<gx[-1]), r, 1)


def shift(x, z, plans, top):
    dz = 0*z
    for x_, half, d, z0, z1, rest in plans:
        dz = dz+d*np.exp(-((x-x_)/half)**2)*sm(z0, z1, z)*(1-(1-rest)*sm(z1, np.maximum(top, z1+1e-3), z))
    return dz


def reshape(C, P, N, eyes):
    """返回改过的 (P, N)，眼心就地改"""
    if not any(k in C for k in ('snoutBlunt', 'snoutFill', 'softFlank', 'headWarp', 'snoutWidth', 'lips')): return P, N
    old = normals(P); P = P.copy(); top = P[:, :, 2].max(1, keepdims=True)
    if 'softFlank' in C: flank(P, *C['softFlank'])
    if 'headWarp' in C:
        x = P[:, :, 0].mean(1); o = np.argsort(x)
        for e in eyes.values(): e['z'] = float(e['z']+shift(e['x'], np.array(e['z']), C['headWarp'], np.interp(e['x'], x[o], top[o, 0])))
        P[..., 2] += shift(P[..., 0], P[..., 2], C['headWarp'], top)
    if 'snoutFill' in C: fill_chin(P, *C['snoutFill'])
    if 'snoutBlunt' in C: blunt(P, *C['snoutBlunt'])
    if 'snoutWidth' in C: narrow(P, C['snoutWidth'])
    if 'lips' in C: lips(P, C['lips'])
    return P, unit(N+normals(P)-old)


def scales(rgb, pos, ppl, size, depth, x0, x1, tall=1.9):
    """原片过曝、看不出鳞的地方补鳞：前片压后片的覆瓦排列，大小照同一条鱼拍清楚的那几排。只改局部明暗，后面的法线和银光都由它推出来。已有鳞纹的地方不动"""
    h, w = rgb.shape[:2]; L = np.log(np.maximum(lum(rgb), 1e-3)); hp = gauss(L, 2.5)-gauss(L, 16); have = np.sqrt(gauss(hp**2, 34)); miss = sm(0.125, 0.07, have)
    d = np.linalg.norm(np.diff(pos, axis=1, prepend=pos[:, :1]), axis=-1); e = np.linalg.norm(np.diff(pos, axis=0, prepend=pos[:1]), axis=-1)
    u = np.cumsum(d, 1)/size; v = np.cumsum(e, 0); v = (v-v[h//2])/(size*tall)          # 量真实弧长，从背中线往两侧数
    rng = np.random.default_rng(9); wob = lambda: gauss(rng.standard_normal((h, w)), 40); a, b = wob(), wob(); u = u+0.16*a/a.std(); v = v+0.10*b/b.std()
    best = np.full((h, w), 1e9); rim = np.zeros((h, w)); tilt = np.zeros((h, w)); R = 0.74; r0 = np.floor(v*2)
    for dr in (-1, 0, 1, 2):
        r = r0+dr; off = 0.5*(r%2); c0 = np.floor(u-off)
        for dc in (-1, 0, 1):
            cu, cv = c0+dc+off+0.0, r/2; q = np.hypot(u-cu-0.5, (v-cv)*1.05); on = (q<R) & (cu<best); best = np.where(on, cu, best); rim = np.where(on, np.exp(-((R-q)/0.075)**2), rim); tilt = np.where(on, np.clip((u-cu-0.5)/R, -1, 1), tilt)
    m = miss*sm(x1, x1-0.04, pos[..., 0])*sm(x0, x0+0.02, pos[..., 0])
    return rgb*np.exp(m*depth*(0.35*tilt-rim))[..., None]
