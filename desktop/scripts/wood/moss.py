"""苔藓：moss_01 的 8 枝羽状微枝（扫描卡片）重排成紧凑图集，再组装成 8 个独立绒簇。
每片卡片沿轮廓收窄、沿中肋折成浅 V 并自然下垂；簇形分直立绒垫 / 贴面匍匐 / 垂挂三类。用法：python moss.py"""
import json
import numpy as np
from common import OUT, SRC, TMP, gauss, lin, load, lum, save, srgb, sstep, unit
from bake import gltf
A = 2048
# 图集里的微枝：源图 4096 下的裁框（左, 上, 右, 下）与主轴（根 → 梢），取自 1600 预览坐标 × 2.56
K = 2.56
FROND = [((82,135,252,415),(172,408,177,142)), ((1010,250,1256,742),(1142,460,1147,258)), ((1325,270,1500,550),(1418,540,1424,277)), ((90,1028,332,1340),(205,1200,262,1033)),
         ((420,1040,686,1428),(552,1300,525,1045)), ((778,995,975,1425),(893,1225,797,1000)), ((1126,1030,1392,1418),(1262,1300,1230,1035)), ((1036,250,1256,610),(1128,540,1147,258))]

def atlas():
    """每枝一格 512×1024，顺主轴摆正、根在下；返回每格的半宽轮廓"""
    d, t = SRC/'moss_01'/'textures', 'moss_01'; a = load(d/f'{t}_alpha_4k.png'); a = a[...,0] if a.ndim==3 else a; alb, nor, arm, dsp = load(d/f'{t}_diff_4k.jpg'), load(d/f'{t}_nor_gl_4k.jpg'), load(d/f'{t}_arm_4k.jpg'), load(d/f'{t}_disp_4k.png'); dsp = dsp[...,0] if dsp.ndim==3 else dsp
    ch = np.dstack([alb, nor, arm[...,:2], dsp, a]); big = np.zeros((A,A,10), np.float32); prof = []
    for i, (box, ax) in enumerate(FROND):
        x0, y0, x1, y1 = [int(v*K) for v in ax]; b = [int(v*K) for v in box]; u = np.array([x1-x0, y1-y0], float); L = np.hypot(*u); u /= L; r = np.array([-u[1], u[0]]); H, W = 1024, 512; B = np.stack(np.meshgrid(np.arange(b[0],b[2]), np.arange(b[1],b[3])), -1)[a[b[1]:b[3], b[0]:b[2]]>.35]-[x0,y0]; B = B[(B@u>-.02*L)&(B@u<1.06*L)]; h0, h1 = np.percentile(B@r, [.3,99.7]); hc = (h0+h1)/2; s = max(L*1.08/(H-24), (h1-h0)/(W-24))           # 摆正：输出 y 向上 = 主轴；太宽的枝整体缩小放进格子
        gy, gx = np.mgrid[0:H,0:W]; v, h = (H-12-gy)*s-L*.02, (gx-W/2)*s+hc; px, py = x0+u[0]*v+r[0]*h, y0+u[1]*v+r[1]*h; ins = (px>=b[0])&(px<b[2])&(py>=b[1])&(py<b[3]); xi, yi = np.clip(px,0,4094), np.clip(py,0,4094); X, Y = xi.astype(int), yi.astype(int); fx, fy = (xi-X)[...,None], (yi-Y)[...,None]
        c = (ch[Y,X]*(1-fx)+ch[Y,X+1]*fx)*(1-fy)+(ch[Y+1,X]*(1-fx)+ch[Y+1,X+1]*fx)*fy; c[...,9] *= ins; n = c[...,3:6]*2-1; nx, ny = n[...,0].copy(), n[...,1].copy(); c[...,3], c[...,4] = .5+.5*(nx*r[0]-ny*r[1]), .5+.5*(nx*u[0]-ny*u[1])    # 法线随卡片一起转（图像 y 朝下）
        cx, cy = i%4*W, i//4*H; c[:6,:,9] = c[-6:,:,9] = 0; c[:,:6,9] = c[:,-6:,9] = 0; big[cy:cy+H, cx:cx+W] = c; m = c[...,9]>.35; rows = []
        for k in range(7): y = int((H-12)*(1-k/6)); q = m[max(y-H//10,0):min(y+H//10,H)].any(0); idx = np.flatnonzero(q); rows.append((idx[0]/W-.5, idx[-1]/W-.5) if len(idx) else (-.02,.02))
        top = np.flatnonzero(m.any(1)); prof.append(dict(cell=(cx,cy), w=rows, lo=(H-top[-1])/H, hi=(H-top[0])/H, asp=W/H, c=float(-hc/s/W)))
    al = big[...,9]; m = al>.5; l = lin(big[...,:3]); g = gauss(np.dstack([l*m[...,None], m]), 2.5); L = np.maximum(lum(l), 1e-4)                     # 外推颜色，避免 mip 黑边
    hue = l/L[...,None]; green = np.array([.84,1.16,.20]); orange = sstep(1.0, 1.5, hue[...,0]/np.maximum(hue[...,1],.05)*1.15)*sstep(.02,.07,L); keep = .50*(1-orange*.75)[...,None]; tint = hue*keep+green*(1-keep); tint = tint/lum(tint.astype(np.float32))[...,None]         # 橙黄枯梢拉回橄榄绿，阴生水下苔更深
    stem = np.repeat(sstep(.55, .12, (np.arange(1024)[::-1]/1024))[:,None], A, 1); stem = np.vstack([stem, stem]); rgb = np.clip(tint*(L**.82*.40)[...,None], .004, .5)*(1-.45*stem)[...,None]; LL = lum(rgb); rgb = rgb*np.maximum(.033/np.maximum(LL,1e-4), 1)[...,None]
    q = rgb*m[...,None]; w = m.astype(np.float32)
    for s in (2, 5, 12, 30, 80): bw = gauss(w, s); bc = gauss(q, s); e = (w<.5)&(bw>.02); q[e] = bc[e]/bw[e][:,None]; w[e] = 1
    thick = np.clip(gauss(m.astype(np.float32), 9)*1.15-.25, 0, 1)*.65+np.clip(gauss(m.astype(np.float32), 22)-.35, 0, 1)*.5+.10; D = OUT/'moss_tuft'
    n = big[...,3:6]*2-1; n[~m] = [0,0,1]; n[...,:2] *= 1.0; n = unit(np.where(abs(n).sum(-1,keepdims=True)<.1, [0,0,1], n)); rough = np.clip(.58+.36*big[...,7], .55, .95); ao = np.clip(.45+.55*big[...,6], 0, 1)*(1-.35*stem)
    save(np.dstack([srgb(q), np.clip((al-.18)/.64, 0, 1)]), D/'alb.webp', 93); save(n*.5+.5, D/'nor.jpg', 93); save(np.dstack([ao, rough, np.clip(thick,0,1)]), D/'orm.jpg', 91); hh = big[...,8]*m; save(hh/max(hh.max(),1e-4), D/'hgt.jpg', 91)
    print('苔藓图集：占用 %.2f，反照率均值 %s'%(m.mean(), rgb[m].mean(0).round(3))); json.dump(prof, open(TMP/'moss_prof.json','w')); return prof

def card(rng, pr, root, d, up, L, curl, fold, seg=4):
    """一枝：沿 d 伸出、朝 up 弯，左右两片沿中肋折起。返回 v, n, uv, f"""
    d = unit(d); L = L/(min(pr['hi']+.01,.995)-pr['lo']); s = unit(np.cross(d, up)); nrm = np.cross(s, d); V, N, U, F = [], [], [], []; cx, cy = pr['cell']; p = np.array(root, float); t = d.copy(); c0 = pr['c']; lo, hi = pr['lo'], min(pr['hi']+.01, .995)
    for k in range(seg+1):
        u = lo+(hi-lo)*k/seg; j = u*6; a = min(int(j),5); f = j-a; wl, wr = [pr['w'][a][e]*(1-f)+pr['w'][a+1][e]*f for e in (0,1)]; wl, wr = min(wl-.012,-.02), max(wr+.012,.02); W = L*pr['asp']
        nn = unit(np.cross(s, t)); 
        for e in (min(wl,c0-.02), c0, max(wr,c0+.02)): V.append(p+s*(e-c0)*W+nn*abs(e-c0)*W*fold); N.append(unit(nn-s*np.sign(e-c0)*fold*.8)); U.append(((cx+256+e*512)/A, (cy+1024-u*1024)/A))
        a = curl/seg; t = unit(t*np.cos(a)-np.cross(s,t)*np.sin(a)); p = p+t*L*(hi-lo)/seg
        if k<seg: i = k*3; F += [(i,i+1,i+4),(i,i+4,i+3),(i+1,i+2,i+5),(i+1,i+5,i+4)]
    return np.array(V), np.array(N), np.array(U), np.array(F)

def tuft(prof, kind, seed, n, R, L):
    """kind：cushion 绒垫 / creep 匍匐 / hang 垂挂（主向 +x）"""
    rng = np.random.default_rng(seed); VV, NN, UU, FF, o = [], [], [], [], 0
    for i in range(n):
        a = i*2.39996+rng.normal(0,.35); q = ((i+.5)/n)**.5; c = np.array([np.cos(a), 0, np.sin(a)]); up = np.array([0,1.,0]); l = L*rng.uniform(.72,1.18)
        if kind=='cushion': el = np.deg2rad(82-62*q**1.15)+rng.normal(0,.14); root = c*q*R*(.72 if rng.random()<.68 else -.40)+[0,-.0012,0]; l *= .78 if q<.45 else 1; curl = rng.uniform(.25,.95)*(.4+q)
        elif kind=='creep': el = np.deg2rad(rng.uniform(6,34)); root = c*q*R*rng.uniform(-.70,.80)+[0,-.0006,0]; curl = rng.uniform(.15,.6); l *= .9
        else: a = rng.normal(0,.75); c = np.array([np.cos(a),0,np.sin(a)]); el = np.deg2rad(rng.uniform(-4,58)); root = np.array([rng.uniform(-.6,.5)*R, -.0010, rng.normal(0,.42)*R]); curl = rng.uniform(.5,1.35); l *= rng.uniform(.9,1.45)
        d = c*np.cos(el)+up*np.sin(el); side = unit(np.cross(up, c)); ref = unit(np.cross(side, d)*-1+side*rng.normal(0,.35)); ref = ref if ref[1]>=0 or kind!='creep' else -ref; pr = prof[int(rng.integers(len(prof)))]
        v, nn, u, f = card(rng, pr, root, d, ref, l, curl, rng.uniform(.10,.42), 3); dome = unit(v-np.array([0,-R*.9,0])); nn = unit(nn*np.sign((nn*dome).sum(1,keepdims=True)+1e-6)*.55+dome*.6); VV.append(v); NN.append(nn); UU.append(u); FF.append(f+o); o += len(v)
    return np.concatenate(VV), np.concatenate(NN), np.concatenate(UU), np.concatenate(FF)
KINDS = [('cushion',1,78,.0070,.0070), ('cushion',2,58,.0056,.0062), ('cushion',3,112,.0094,.0074), ('creep',4,66,.0088,.0068), ('creep',5,46,.0066,.0062), ('hang',6,50,.0058,.0080), ('hang',7,74,.0078,.0086), ('cushion',8,34,.0040,.0056)]
if __name__=='__main__':
    P = atlas(); M = [(f'moss_tuft_{chr(97+i)}_{k[0]}', *tuft(P, *k)) for i, k in enumerate(KINDS)]; gltf(OUT/'moss_tuft', 'moss_tuft', M)
    for m, v, n, u, f in M: print(f'{m:22s} {len(f)} 面，尺寸 {np.ptp(v,0).round(4)} m')
