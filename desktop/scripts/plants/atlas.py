"""摆正的实拍叶 → 每物种一套图集 alb.webp / nor.jpg / orm.jpg，并返回每个格子的 UV 与轮廓，供建网格用。
实拍提供：叶脉走向、明暗斑驳、病斑、法线、粗糙度、叶缘起伏。按物种给定：轮廓比例、叶龄底色、叶肉厚度。"""
import numpy as np
from imgops import *
PAD = 10
hexlin = lambda h: lin(np.array([int(h[i:i+2],16)/255 for i in (1,3,5)], np.float32))

def outline(v, sh, rng=None):
    """半宽（0..1）：β 型轮廓 + 基部收成叶柄；sh = (基部钝度, 尖端钝度, 叶柄段, 叶柄半宽)，指数越小越钝"""
    p, q, vp, wp = sh; t = np.clip((v-vp)/(1-vp), 0, 1); m = p/(p+q); w = (t**p*(1-t)**q)/(m**p*(1-m)**q)
    k = 0.05; b = np.where(v<max(vp,m), wp, 0)
    return np.where(t>=1, 0, np.where(v<max(vp,m), k*np.logaddexp(w/k, b/k)-k*np.log1p(np.exp(-np.abs(w-b)/k))*0.5, w))

def cell(s, c, sp, rng):
    """一片叶 → 局部图块。坐标：行 0 = 叶尖"""
    h, (age, a) = c['h'], (c['age'], c['a']); hw = h*a/2; w = int(2*np.ceil(hw*1.06)+2*PAD); H = h+2*PAD
    y = np.arange(H)+0.5-PAD; v = np.clip(1-y/h, 0, 1); cx = w/2; x = np.arange(w)+0.5-cx
    # 轮廓：物种比例 × 左右各自的低频起伏 × 实拍叶缘残差
    res = []
    for e in (s['wl'], s['wr']):
        e = np.interp(np.linspace(0,1,512), np.linspace(0,1,len(e)), e); r = np.clip(e/np.maximum(smooth1(e,40),1e-6),0.96,1.04)
        r = smooth1(r, 7); res.append(np.interp(1-v, np.linspace(0,1,512), r)*(1+0.04*noise1(H, 4, rng)+0.004*noise1(H, 22, rng)))
    o = outline(v, c['sh']); L, R = o*res[0]*hw, o*res[1]*hw
    half = np.where(x[None]<0, L[:,None], R[:,None]); u = np.clip(x[None]/np.maximum(half,1.0), -1, 1)
    px = np.minimum(half-np.abs(x)[None], (np.minimum(y, h-y))[:,None]); alpha = np.clip(px+0.5, 0, 1)
    # 采样：源条带的 v 区间可裁（避开坏尖），u 向内收 4% 避开背景
    n, m = s['vein'].shape; v0, v1 = c.get('v', (0.02, 0.97)); sv = (1-(v0+(v1-v0)*v))*n; su = (u*0.96*(1 if c['flip']>0 else -1)*0.5+0.5)*m
    S = lambda k: bilinear(s[k], su, np.broadcast_to(sv[:,None], su.shape))
    col, vein, rgh = S('col'), np.clip(S('vein'),0,1.4)/1.1, S('rgh'); nx, ny = S('nx')*(c['flip']), S('ny')
    g = sp['ages'][age]; k = max(2, h//90)
    # 主脉：实拍脊线强度 + 主脉向叶尖递减的粗细（脊线已对到 u = 0）；带叶没有突出主脉，只用实拍
    mid = np.exp(-(np.abs(x)[None]/np.maximum(hw*sp.get('mid',0.06)*(1.15-0.8*v[:,None]),0.9))**2)*sp.get('midk',1)
    vv = np.clip(np.maximum(vein, mid*(0.55+0.45*np.clip(blur(vein, k*3, 1),0,1))), 0, 1)
    # 颜色：底色（叶龄、叶尖与叶缘偏色）× 实拍明暗 × 一部分实拍色差（病斑、黄斑）
    lm = np.maximum(lum(col),1e-3); det = np.clip(lm/np.maximum(blur(lm, h//5, w//3),1e-3), 0.25, 2.2)**sp.get('det',0.8)
    chroma = np.clip(col/lm[...,None],0.05,4); med = np.median(chroma[alpha>0.5],0); dev = np.clip(chroma/med, 0.5, 2.0)**sp.get('chroma',0.45)
    base = g['c'][None,None]*(1-0); tip = smooth(0.35,1.0,v)[:,None]*g.get('kt',0.5)+smooth(0.55,1.0,np.abs(u))*g.get('ke',0.2)
    rgb = base+(g['t'][None,None]-base)*np.clip(tip,0,1)[...,None]; foot = smooth(0.22,0.0,v)[:,None,None]*sp.get('foot',0.45); rgb = rgb+(g['v']-rgb)*foot
    blot = blur(rng.normal(0,1,(H,w)).astype(np.float32), min(h//24,w//3)); rgb = rgb*(1+0.06*np.clip(blot/(blot.std()+1e-9),-2,2))[...,None]       # 叶面大块深浅
    rgb = rgb*det[...,None]*dev; rgb = rgb+(g['v']-rgb)*(np.clip(vv,0,1)*sp.get('veinmix',0.45))[...,None]
    # 法线：去掉扫描自带的大弯（形状由网格给），保留脉络与皱褶
    K = sp.get('bump',1.0); nx = (nx-0.75*blur(nx, h//14, max(2,w//10)))*K; ny = (ny-0.75*blur(ny, h//14, max(2,w//10)))*K
    ln = np.hypot(nx,ny); f = np.minimum(1, 0.6/np.maximum(ln,1e-6)); nx, ny = nx*f, ny*f; nor = np.dstack([nx,ny,np.sqrt(1-nx*nx-ny*ny)])*0.5+0.5
    rg = np.clip(sp['rough']+0.9*(rgh-np.median(rgh[alpha>0.5]))+0.06*vv, 0.18, 0.9)
    stalk = smooth(0.30,0.12,o)[:,None]*smooth(0.5,0.2,v)[:,None]
    th = np.clip(g['th']+0.05*(1/np.maximum(det,0.4)-1)+np.maximum(vv*sp.get('lat',0.6), mid*(0.6+0.4*vv))*(sp.get('midth',0.56)-g['th'])+stalk*0.35+0.05*smooth(0.5,0,v)[:,None], 0.02, 0.97)
    ao = np.clip(1-0.22*np.clip(blur(vein,1)-0.3*vein,0,1)-0.18*smooth(0.15,0,v)[:,None], 0.4, 1)
    return dict(alb=rgb, a=alpha, nor=nor, orm=np.dstack([ao,rg,th]), cx=cx, px=w, py=H, h=h, L=L[::-1], R=R[::-1], PAD=PAD)

def strip(s, st, H, rng):
    """茎 / 叶柄 / 根：带叶的平行纤维纹，纵贯全图；u 方向 0..1 对应半圈（网格用镜像绕回，无接缝）"""
    w = st.get('w', 96); n, m = s['vein'].shape; y = np.linspace(0.02,0.86,H); x = np.linspace(0.12,0.88,w+2*PAD)
    S = lambda k: bilinear(s[k], np.broadcast_to(x[None]*m,(H,w+2*PAD)), np.broadcast_to((1-y*0.9)[:,None]*n,(H,w+2*PAD)))
    lm = lum(S('col')); det = np.clip(lm/blur(lm, H//30, w//3),0.4,2)**0.8; t = np.linspace(1,0,H)[:,None,None]
    c0, c1 = hexlin(st['c'][0]), hexlin(st['c'][1]); rgb = (c0+(c1-c0)*smooth(0.15,0.95,t))*det[...,None]*(1+0.12*noise1(H,40,rng))[:,None,None]
    nx, ny = S('nx'), S('ny'); nx = np.clip(nx-blur(nx,H//30,w//3),-.5,.5); ny = np.clip(ny-blur(ny,H//30,w//3),-.5,.5)
    th = np.broadcast_to((0.95-0.2*t[...,0])*st.get('th',1), lm.shape); v = np.clip(S('vein'),0,1)
    return dict(alb=rgb, a=np.ones((H,w+2*PAD),np.float32), nor=np.dstack([nx,ny,np.sqrt(1-nx*nx-ny*ny)])*0.5+0.5, orm=np.dstack([1-0.25*v, np.clip(0.5+0.25*(S('rgh')-0.5)+0.1*v,0.2,0.9), th-0.1*v]), w=w)

def build(S, sp, out, rng):
    """返回 {cells:[{age, uv(), L, R}], strips:{名:(u0,u1)}}"""
    W, H = sp['size']; A = np.zeros((H,W,3),np.float32); M = np.zeros((H,W),np.float32); N = np.zeros((H,W,3),np.float32)+[.5,.5,1]; O = np.zeros((H,W,3),np.float32)+[1,.5,.5]
    def put(b, x, y):
        h, w = b['a'].shape; z = (slice(y,y+h), slice(x,x+w)); A[z], M[z], N[z], O[z] = b['alb'], b['a'], b['nor'], b['orm']
    x, strips, cells = 0, {}, []
    for k, st in sp['strips'].items():
        b = strip(S[st.get('src','blade1')], st, H, rng); put(b, x, 0); strips[k] = ((x+PAD)/W, (x+PAD+b['w'])/W); x += b['w']+2*PAD
    X0 = x; todo = []
    for age, srcs in sp['cells'].items():
        for i, q in enumerate(srcs):
            q = dict(src=q) if isinstance(q,str) else dict(q); g = sp['ages'][age]; j = lambda r: 1+r*rng.uniform(-1,1); sh = q.get('sh', g.get('sh', sp['sh']))
            q.update(age=age, h=int(q.get('h',sp['h'])*g.get('hs',1)), a=q.get('a',g.get('a',sp['a']))*j(0.10), sh=(sh[0]*j(0.12),sh[1]*j(0.12),sh[2]*j(0.2),sh[3]), flip=1 if i%2==0 else -1); todo.append(q)
    todo.sort(key=lambda q:-q['h']); y = row = 0
    for f in np.arange(2.5,0.3,-0.02):                                       # 取放得下的最大缩放，图集不留空
        yy, rr, xx = 0, 0, X0
        for q in todo:
            h = int(q['h']*f); w = int(2*np.ceil(h*q['a']/2*1.06)+2*PAD); h += 2*PAD
            if xx+w>W-12: xx, yy, rr = X0, yy+rr, 0
            xx += w; rr = max(rr,h)
        if yy+rr<=H and X0+w<=W and max(q['h'] for q in todo)*f+2*PAD<=H: break
    for q in todo: q['h'] = int(q['h']*f)
    for q in todo:
        b = cell(S[q['src']], q, sp, rng); h, w = b['a'].shape
        if x+w>W-12: x, y, row = X0, y+row, 0
        if y+h>H: raise SystemExit(f"图集放不下：{q}")
        put(b, x, y); row = max(row, h)
        cells.append(dict(age=q['age'], src=q['src'], u=(x+b['cx'])/W, v0=(y+PAD+q['h'])/H, v1=(y+PAD)/H, sx=1/W, hpx=q['h'], L=b['L'][PAD:-PAD], R=b['R'][PAD:-PAD])); x += w
    ok = M>0.5; A[~ok & (M<=0)] = 0
    for T in (A, O): T[:] = inpaint_img(T, ok)
    l = np.maximum(lum(A),1e-4); t = np.clip(l, 0.030, 0.62); A = A*(t/l)[...,None]; A = np.clip(A, 0.006, 0.78)
    l = lum(A); A += np.maximum(0.027-l,0)[...,None]                        # 有损压缩后仍不跌破 0.02
    r, g = A[...,0], A[...,1]; A[...,2] = np.minimum(A[...,2], lin(srgb(g)*1.08))           # 蓝不越过绿：assets.js 按「品红」剔花瓣，酒红叶不能被误删
    N /= 1
    save(np.dstack([srgb(A),M]), out/'alb.webp', 93); save(N, out/'nor.jpg', 93); save(O, out/'orm.jpg', 92)
    print(f"  图集 {W}×{H}，{len(cells)} 片叶，占用到 {y+row}/{H}", flush=True)
    return dict(cells=cells, strips=strips)

def inpaint_img(a, ok):
    """轮廓外填最近叶片的颜色：逐级缩小带权平均，再逐级放大补洞（mip 与压缩块不会混进底色）"""
    L = [(a*ok[...,None], ok.astype(np.float32))]
    while min(L[-1][1].shape)>2:
        c, w = L[-1]; h, k = (d//2*2 for d in w.shape); q = lambda z: z[0:h:2,0:k:2]+z[1:h:2,0:k:2]+z[0:h:2,1:k:2]+z[1:h:2,1:k:2]
        C, S = q(c), q(w); L.append((C/np.maximum(S,1e-6)[...,None]*(S>0)[...,None], np.minimum(S,1)))
    f = L[-1][0]
    for c, w in reversed(L[:-1]):
        u = np.repeat(np.repeat(f,2,0),2,1); u = np.pad(u, ((0,c.shape[0]-u.shape[0]),(0,c.shape[1]-u.shape[1]),(0,0)), mode='edge'); f = np.where(w[...,None]>0, c, u)
    return f.astype(np.float32)
