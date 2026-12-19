"""描鳍条：在原件（扫描或照片）的鳍上逐根找出真实的鳍条，再画成“粗根渐细、到外缘分叉”的厚度图
根数按文献（species/<种>.json 的 facts.rays），每一根的位置、走向、分叉点都跟着原件走：
  1 走向：结构张量给出每处纹理的方向，用三次多项式拟合成一片光滑的扇形，噪点和鳞片反光带不偏
  2 拉直：从鳍基出发沿走向积分，把鳍摊成“横轴 = 第几处鳍基、纵轴 = 离鳍基多远”的图，真鳍条在图上是竖线，沿竖向一平均就从噪点里冒出来
  3 挑线：动态规划选出根数恰好、间距连贯、最亮的那一组，再逐根左右微调贴住亮脊；过了分叉点按一对线去贴"""
import numpy as np
from PIL import Image, ImageDraw
from common import fin_rays, gauss, sample

S, T = 420, 160                                                                                      # 拉直图的格数


def terms(u, v): return np.stack([np.ones_like(u), u, v, u*u, u*v, v*v, u**3, u*u*v, u*v*v, v**3], -1)


def flow(l, mask, base, a0, priorW=0.10):
    """走向场：返回函数 (u, v) → 单位向量，指向鳍缘。a0 = 各鳍基点的大致方位（像素坐标系），只在原件看不清的地方起作用
    priorW：大致方位的权重（species 的 rays.<鳍>.priorW，默认 0.10）。红鼻剪刀尾鳍上横着的黑白斑块把纹理走向带成水平，鳍条画不进上下叶，加大它让鳍条按 a 张开"""
    h, w = l.shape; hp = np.clip(l/np.maximum(gauss(l, 10), 4e-3)-1, -0.8, 0.8)*mask; gy, gx = np.gradient(gauss(hp, 1.6)); xx, yy, xy = (gauss(q, 9) for q in (gx*gx, gy*gy, gx*gy)); t = xx+yy+1e-7; c2, s2 = -(xx-yy)/t, -2*xy/t; co = np.hypot(c2, s2)
    pu, pv, pa = [], [], []
    for f in np.linspace(0, 0.4*max(h, w), 12): pu.append(base[:, 0]+np.cos(a0)*f); pv.append(base[:, 1]+np.sin(a0)*f); pa.append(a0)
    pu, pv, pa = map(np.concatenate, (pu, pv, pa)); on = mask[::4, ::4] & (gauss(mask.astype(float), 8)[::4, ::4]>0.9); j, i = np.meshgrid(np.arange(w)[::4], np.arange(h)[::4]); near = np.cos(2*(np.arctan2(s2[::4, ::4], c2[::4, ::4])/2-prior(pu, pv, pa, j, i))); on &= near>0.2          # 与大致方位差太多的是横纹、破口
    U = lambda u: (u-w/2)/w*2; V = lambda v: (v-h/2)/h*2; A = np.concatenate([terms(U(j[on]), V(i[on])), terms(U(pu), V(pv))]); W = np.concatenate([co[::4, ::4][on]**2, np.full(len(pu), priorW*max(on.sum(), 50)/len(pu))]); y = np.concatenate([np.stack([c2[::4, ::4][on], s2[::4, ::4][on]], -1), np.stack([np.cos(2*pa), np.sin(2*pa)], -1)])
    K = np.linalg.solve((A*W[:, None]).T@A+1e-4*W.sum()*np.eye(10), (A*W[:, None]).T@y); mean = np.array([np.cos(a0).mean(), np.sin(a0).mean()])
    def at(u, v):
        q = terms(U(np.clip(u, 0, w)), V(np.clip(v, 0, h)))@K; a = np.arctan2(q[..., 1], q[..., 0])/2; d = np.stack([np.cos(a), np.sin(a)], -1); return d*np.where((d@mean)<0, -1, 1)[..., None]
    return at


def prior(pu, pv, pa, j, i):
    """离得最近的先验线的方位"""
    k = ((j[..., None]-pu[::3])**2+(i[..., None]-pv[::3])**2).argmin(-1); return pa[::3][k]


def pick(p, n, rough=0.35, minGap=0.35):
    """从剖面 p 里挑 n 条线：总亮度最高、相邻间距变化不突兀（二阶动态规划）"""
    S_ = len(p); g0 = S_/n; gs = np.unique(np.clip(np.round(g0*np.linspace(minGap, 1.7, 28)), 2, None).astype(int)); G = len(gs); best = np.full((S_, G), -1e9); back = []; edge = g0*0.9; s = np.arange(S_); best[:] = (p-0.6*np.maximum(s-edge, 0)/g0)[:, None]; pen = rough*np.log(gs[:, None]/gs[None])**2*4+0.10*np.log(gs/g0)[:, None]**2       # pen[新间距, 旧间距]
    for _ in range(n-1):
        new = np.full((S_, G), -1e9); arg = np.zeros((S_, G), int)
        for gi, g in enumerate(gs): q = best[:-g]-pen[gi][None]; k = q.argmax(1); new[g:, gi] = p[g:]+q[np.arange(len(q)), k]; arg[g:, gi] = k
        back.append(arg); best = new
    best = best-0.6*(np.maximum(S_-1-s-edge, 0)/g0)[:, None]; i, g = np.unravel_index(best.argmax(), best.shape); out = [i]
    for arg in back[::-1]: k = arg[i, g]; i = i-gs[g]; g = k; out.append(i)
    return np.array(out[::-1])


def follow(Q, s0, lim, stiff=1.6):
    """一条线左右微调贴住亮脊：t 方向动态规划，lim = 最多偏几格"""
    o = np.arange(-lim, lim+1); Q = gauss(Q, 1.5)*np.clip(np.interp(np.arange(T)/T, [0.02, 0.12, 0.8, 1], [0, 1, 1, 0.3]), 0, 1)[:, None]; C = sample(Q, np.broadcast_to(s0+o+0.5, (T, len(o))), np.broadcast_to(np.arange(T)[:, None]+0.5, (T, len(o))))-0.10*(o/max(lim, 1))**2; best = C[0]-0.05*np.abs(o); arg = []; d = np.abs(o[:, None]-o[None]); pen = stiff*d+(d>1)*9
    for t in range(1, T): q = best[None]-pen; k = q.argmax(1); arg.append(k); best = C[t]+q[np.arange(len(o)), k]
    k = int(best.argmax()); out = [k]
    for a in arg[::-1]: k = a[k]; out.append(k)
    return gauss(o[np.array(out[::-1])][None].astype(float).repeat(3, 0), 9)[1]


def comb(l, mask, base, a0, priorW=0.10, streamer=False):
    """顺着走向从鳍基走到鳍缘。返回 pos(s, t) → 像素位置（s = 第几处鳍基 0..1，t = 走到多远 0..1）与走向场"""
    h, w = l.shape; at = flow(l, mask, base, a0, priorW); s = np.linspace(0, 1, S); t0 = np.linspace(0, 1, len(base)); p = np.stack([np.interp(s, t0, base[:, i]) for i in (0, 1)], -1); step = max(h, w)/400; path = [p]
    for _ in range(600): d = at(p[:, 0], p[:, 1]); q = p+d*step/2; p = p+at(q[:, 0], q[:, 1])*step; path.append(p)
    path = np.array(path); ins = (path[..., 0]>0) & (path[..., 0]<w-1) & (path[..., 1]>0) & (path[..., 1]<h-1); on = ins & (sample(mask.astype(float), path[..., 0]+0.5, path[..., 1]+0.5)>0.5); idx = np.arange(len(path))[:, None]
    if streamer:
        # 马夫鱼第四背棘横过其余鳍条上方。只沿鳍基相连的第一段膜描线，不能越过水隙接到长丝上。
        on &= np.cumsum(on & ~np.vstack([np.zeros_like(on[0]), on[:-1]]), axis=0)<=1
    D = np.where(on, idx, 0).max(0).astype(float)
    D = np.maximum(gauss(np.sort(np.stack([np.roll(D, k) for k in range(-6, 7)]), 0)[6][None].repeat(3, 0), 6)[1], 4)          # 每处鳍基的鳍条长（步数），去掉破口造成的突变
    return (lambda s_, t_: (lambda a, b: np.stack([sample(path[..., i], a, b) for i in (0, 1)], -1))(np.clip(s_, 0, 1)*(S-1)+0.5, np.clip(t_*np.interp(np.clip(s_, 0, 1), s, D), 0, len(path)-1)+0.5)), at


def trace(l, mask, base, a0, n, fork=(0.38, 0.62), plain=(2, 0), width=0.15, twice=True, info=None, priorW=0.10, distinct=False, streamer=False):
    """l 亮度，mask 鳍的范围，base 鳍基曲线（像素，首尾 = 第一根、最后一根），a0 各点方位，n 根数，fork 分叉点的范围（占鳍条长），plain 头尾各几根不分叉，width 根部粗细 / 间距
    distinct：密鳍按横向间距定笔宽，限制两条主干追上同一条亮纹，并保留分叉前的主干宽度
    返回（鳍条图 0..1，走向图，每根线的像素折线）"""
    h, w = l.shape; s = np.linspace(0, 1, S); tt = np.linspace(0, 1, T); pos, at = comb(l, mask, base, a0, priorW, streamer)
    G = pos(np.broadcast_to(s, (T, S)), np.broadcast_to(tt[:, None], (T, S))); gap = np.linalg.norm(G[int(T*0.25), 1:]-G[int(T*0.25), :-1], axis=-1).sum()/n          # 四分之一高处的平均间距（像素）
    if distinct:
        # 斜鳍的鳍基有一部分与鳍条同向，只有垂直分量是可用的空隙。
        p = G[int(T*0.25)]
        v = np.gradient(p, axis=0); d = at(*p.T)
        gap = np.abs(d[:, 0]*v[:, 1]-d[:, 1]*v[:, 0]).sum()/n
    hp = np.clip(l/np.maximum(gauss(l, gap*0.75), 4e-3)-1, -0.7, 0.7)*mask; hp = gauss(hp, max(0.8, gap*0.07)); Q = sample(hp, G[..., 0]+0.5, G[..., 1]+0.5); Q = Q/np.maximum(np.sqrt(np.maximum(gauss(Q*Q, 14), 0)), 0.3*Q.std()+1e-6); Q = gauss(Q, 1.0); Q = Q-gauss(Q, S/n*0.8)
    band = Q[int(T*0.10):int(T*0.46)].mean(0); band = band/(band.std()+1e-6); s0 = pick(band, n, minGap=0.7 if distinct else 0.35); lim = max(2, int(S/n*0.34)); lines = []; sp = np.gradient(s0.astype(float)) if n>2 else np.full(n, S/n)
    for i in range(n):
        o = follow(Q, s0[i], lim)
        if distinct:
            # 两侧各留一半余地给相邻主干，仍沿照片的亮脊微调。
            lo = (s0[i]-s0[i-1]-0.60*S/n)*0.5 if i else s0[i]
            hi = (s0[i+1]-s0[i]-0.60*S/n)*0.5 if i<n-1 else S-1-s0[i]
            o = np.clip(o, -lo, hi)
        c = s0[i]+o; forked = plain[0]<=i<n-plain[1]; b = None
        if forked:
            for f0 in np.linspace(*fork, 7):
                for dm in (0.16, 0.20, 0.24, 0.28): d = dm*sp[i]*np.clip((tt-f0)/(1-f0), 0, 1)**0.62; m = tt>f0; y = np.arange(T)[m]+0.5; v = (sample(Q, (c+d)[m]+0.5, y)+sample(Q, (c-d)[m]+0.5, y)).mean()-sample(Q, c[m]+0.5, y).mean()+0.10*m.mean(); b = (v, f0, d) if b is None or v>b[0] else b
        lines.append(dict(s=c, fork=b[1] if b else 2, d=b[2] if b else 0*tt, sp=sp[i]))
    # ---- 画：4 倍放大的多边形条带，根粗梢细；二次分叉在外侧 ----
    k = 4; im = Image.new('L', (w*k, h*k)); dr = ImageDraw.Draw(im); w0 = gap*width; polys = []
    def strip(c, t_, w1, w2, val=255):
        p = pos(c/(S-1), t_); d = np.gradient(p, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True)+1e-9; nn = np.stack([-d[:, 1], d[:, 0]], -1); e = np.linspace(0, 1, len(p))[:, None]; r = w1*(1-e)+w2*e
        if distinct and t_[0]==0 and not one: r = np.interp(t_, [0, f1, t_[-1]], [w1, wf, w2])[:, None]
        q = np.concatenate([p+nn*r, (p-nn*r)[::-1]]); dr.polygon([tuple(v) for v in q*k], fill=val); polys.append(p)
    for L in lines:
        w1 = w0*(1.0 if L['sp']>S/n*0.6 else 0.7); f1 = min(L['fork'], 1); wf = w1*(1-0.45*f1); one = f1>=1; m = tt<=f1+(0 if one else 0.10); strip(L['s'][m], tt[m], w1, w1*0.35 if one else wf*0.25)          # 主干过了分叉点再收尖，接缝处不留缺口
        if one: continue
        f2 = f1+(1-f1)*0.55; kids = [(g*L['d'], g) for g in (-1, 1)]
        for d_, g in kids:
            c = L['s']+d_; a = (tt>=f1-0.02) & (tt<=(f2+0.08 if twice else 1)); strip(c[a], tt[a], wf*0.60, wf*(0.16 if twice else 0.40))
            if twice:
                a = tt>=f2-0.02; e2 = 0.36*L['d']*np.clip((tt-f2)/(1-f2), 0, 1)**0.7
                for g2 in (-1, 1): strip((c+g2*e2)[a], tt[a], wf*0.36, wf*0.24)
    R = np.asarray(im.resize((w, h), Image.BOX)).astype(float)/255; R = gauss(R, max(0.6, w0*0.22)); d = at(*np.meshgrid(np.arange(w)+0.5, np.arange(h)+0.5))
    if info is not None: info.update(Q=Q, s0=s0, gap=gap, lines=lines)
    return np.clip(R*1.25, 0, 1), np.arctan2(d[..., 1], d[..., 0]), polys


def roots(k, pl, size, R, body, hit):
    """鳍基曲线（像素）与各处大致方位（像素坐标系，y 朝下）。奇鳍沿背脊 / 臀缘；尾鳍从鳞片盖住的那截之外起，偶鳍从鳍柄外起，取整片鳍的高度
    pl、size 该鳍所在平面与贴图尺寸；R = species 的 rays[k]；body = 躯干曲面网格"""
    w, h = size; s = np.linspace(0, 1, 60); to = lambda x, z: np.stack([(x-pl['lo'][0])/(pl['hi'][0]-pl['lo'][0])*w, (pl['hi'][1]-z)/(pl['hi'][1]-pl['lo'][1])*h], -1)
    if 'line' in R: a, b = np.array(R['line'], float)*[w, h]; return a+(b-a)*s[:, None], np.radians(R['dir'][0]+(R['dir'][1]-R['dir'][0])*s)          # 扫描的偶鳍姿态各异：鳍柄外的起线（贴图的比例坐标，前缘在先）与两端方位（度，y 朝下）直接量
    if k in ('dorsal', 'dorsal2', 'anal'): a = np.radians(R['a'][0]+(R['a'][1]-R['a'][0])*s); q = R.get('root', R['x']); e = np.array([[r[:, 0].mean(), r[:, 2].min(), r[:, 2].max()] for r in body]); e = e[np.argsort(e[:, 0])]; x = q[0]+(q[1]-q[0])*s; return to(x, np.interp(x, e[:, 0], e[:, 1 if k=='anal' else 2])), -a
    tail = k=='caudal'; a = np.radians(R['a'][0]+(R['a'][1]-R['a'][0])*s) if tail else np.radians(np.linspace(-1, 1, 60)*R.get('fan', 14)); c = to(body[-1, :, 0].mean()-R.get('off', 0.03), 0)[0] if tail else to(pl['lo'][0]+(pl['hi'][0]-pl['lo'][0])*R.get('off', 0.16), 0)[0]; c = int(np.clip(c, 0, w-1)); on = np.nonzero(hit[:, c])[0]; m = 0.03*(on[-1]-on[0])
    y = on[-1]-m-(on[-1]-on[0]-2*m)*s; return np.stack([np.full(60, c+0.5), y if tail else y[::-1]], -1), -a if tail else a


def fin(k, l, mask, pl, size, C, body):
    """一片鳍的鳍条图与走向：描出来的鳍条为主，原件自己的明暗做细节；膜上的细丝压到一半以下。没写根数的鳍（脂鳍）只用原件纹理"""
    fine, ang = fin_rays(l, mask); n = k.rstrip('LR') if k[:2]=='pe' else k; R = C['rays'].get(k) or C['rays'].get(n, {})
    if 'n' not in R: return (fine*0.5 if n=='dorsal2' else fine), ang
    base, a0 = roots(k, pl, size, R, body, mask); r, ang, _ = trace(l, mask, base, a0, R['n'], **{q:R[q] for q in ('fork', 'plain', 'width', 'twice', 'priorW', 'distinct', 'streamer') if q in R})
    if R.get('distinct'):
        # 尾柄出口为竖线，沿横轴渐显，避免长尾叶让中央短条整段变淡。第二背与第一背一样从背脊长出。
        if k=='caudal': r = r*np.clip((base[0, 0]-np.arange(size[0])-0.5)/(0.05*size[0]), 0, 1)
        # 珠斑、反光仍来自原照，降低它们对骨架连续性的影响。
        return np.clip((1-r)*0.19*fine+r*(0.82+0.25*(fine-0.3)), 0, 1), ang
    if k not in ('dorsal', 'anal'): u, v = np.meshgrid(np.arange(size[0])+0.5, np.arange(size[1])+0.5); m = base.mean(0); e = np.array([np.cos(a0).mean(), np.sin(a0).mean()]); L = 0.10*max(size); i = np.abs(np.stack([u, v], -1).reshape(-1, 1, 2)[::1]-base[::6][None]).sum(-1).argmin(1).reshape(u.shape); q = ((u-base[::6][i, 0])*np.cos(a0[::6][i])+(v-base[::6][i, 1])*np.sin(a0[::6][i])); r = r*np.clip(q/L, 0, 1)          # 起线处渐显，不露一道齐头
    return np.clip((1-r)*0.38*fine+r*(0.70+0.6*(fine-0.3)), 0, 1), ang
