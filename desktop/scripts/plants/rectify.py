"""实拍叶片 → 摆正的长条：v 沿主脉（0 叶基 → 1 叶尖），u 横跨叶面（−1 左缘、0 主脉、+1 右缘）。
主脉由实拍高度与反照率里的脊线用动态规划找出，不是手画。输出各通道与叶脉图（veins）缓存在 .tmp/plants/rect/。"""
import concurrent.futures as cf, json, pathlib, sys
import numpy as np
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from imgops import *
HERE = pathlib.Path(__file__).resolve().parent; DESK = HERE.parents[1]
SRC, TMP = DESK/'.assets-src', DESK.parent/'.tmp'/'plants'

def channels(src):
    """→ 颜色（线性）、高度、法线、粗糙度、轮廓"""
    if src['kind']=='leafset':
        n = src['id']; d = SRC/'leafsets'/n; f = lambda k: d/f'{n}_4K-JPG_{k}.jpg'
        return lin(load(f('Color'),'RGB')), load(f('Displacement')), load(f('NormalGL'),'RGB'), load(f('Roughness'),'L'), load(f('Opacity'),'L')
    n, r = src['id'], src['res']; t = SRC/'models'/n/'textures'
    disp = load(next(t.glob(f'{n}_disp_{r}.*'))); a = load(next(t.glob(f'{n}_alpha_{r}.*')),'L')
    return lin(load(t/f'{n}_diff_{r}.jpg','RGB')), disp if disp.ndim==2 else disp[...,0], load(t/f'{n}_nor_gl_{r}.jpg','RGB'), load(t/f'{n}_arm_{r}.jpg','RGB')[...,1], a

def curve(pts, n):
    """Catmull-Rom 过控制点，按弧长均匀取样"""
    p = np.array(pts, float); p = np.vstack([2*p[0]-p[1], p, 2*p[-1]-p[-2]]); out = []
    for i in range(1, len(p)-2):
        t = np.linspace(0,1,200,endpoint=False)[:,None]; a,b,c,d = p[i-1:i+3]
        out.append(0.5*(2*b+(c-a)*t+(2*a-5*b+4*c-d)*t*t+(3*b-a-3*c+d)*t**3))
    q = np.vstack(out+[p[-2:-1]]); s = np.r_[0, np.cumsum(np.hypot(*np.diff(q,axis=0).T))]; k = np.linspace(0, s[-1], n)
    return np.c_[np.interp(k,s,q[:,0]), np.interp(k,s,q[:,1])], s[-1]

def frame(P):
    T = np.gradient(P, axis=0); T = np.c_[smooth1(T[:,0],9), smooth1(T[:,1],9)]; T /= np.linalg.norm(T,axis=1)[:,None]
    return T, np.c_[-T[:,1], T[:,0]]          # 图像 y 向下：叶尖朝上时，−90° 方向指向画面右侧

def extent(mask, P, N, half, sign):
    """从中线向外走，跨过 ≤ 3% 的小孔（虫洞），遇到真边缘停"""
    k = np.arange(0, half, 1.0); m = bilinear(mask, P[:,0,None]+sign*N[:,0,None]*k, P[:,1,None]+sign*N[:,1,None]*k)>0.5
    gap, w, on = int(half*0.06), np.zeros(len(P)), np.ones(len(P), bool); last = np.zeros(len(P))
    for i in range(len(k)):
        last = np.where(m[:,i]&on, i, last); on &= (i-last)<=gap
    return last+w

def ridge(col, hgt, r, sc, sd):
    """叶脉强度：反照率高通（sc = ±1 脉比叶肉亮 / 暗）与高度高通（sd = −1 脉是沟，+1 是棱，0 不可信）"""
    L = np.log(lum(col)+0.01); v = 0
    for a, s in ((L, sc), (hgt, sd)):
        if not s: continue
        h = s*(blur(a,max(1,r//5))-blur(a,r)); v = v+np.clip(h/(np.percentile(np.abs(h),95)+1e-6), -0.5, 1.6)*abs(s)
    return v/(abs(sc)+abs(sd))

def rectify(src, pts, size):
    col, hgt, nor, rgh, mask = src['_ch']; h, w = mask.shape; W, H = size
    P, length = curve([(x*w, y*h) for x, y in pts], H); half = length*src.get('half', 0.35)
    if src.get('mid')=='mask':                                        # 带叶：先取轮廓中线，再只在中线附近找主脉沟
        k = np.arange(-half, half, 2.0)
        for _ in range(3):
            _, N = frame(P); m = bilinear(mask, P[:,0,None]+N[:,0,None]*k, P[:,1,None]+N[:,1,None]*k)>0.5
            c = (m*k).sum(1)/np.maximum(m.sum(1),1); P = P+N*smooth1(c, H//60)[:,None]
    for it in range(2):                                              # 第二轮用找到的主脉做中线
        T, N = frame(P); wl, wr = extent(mask, P, N, half, -1), extent(mask, P, N, half, 1)
        u = np.linspace(-1,1,W); rx = lambda c: bilinear(c, P[:,0,None]+N[:,0,None]*xs, P[:,1,None]+N[:,1,None]*xs)
        env = lambda e: np.maximum(smooth1(runmin(e, H//90), H//90)-1.5, 1)
        wl, wr = env(wl), env(wr); xs = np.where(u<0, u*wl[:,None], u*wr[:,None])
        if it: break
        # 主脉：在半宽 0.45 内找累计强度最大的连续路径
        r = max(3, int((wl+wr).max()*0.05)); s = W//128; c, g = rx(col)[::s,::s], rx(hgt)[::s,::s]
        v = ridge(c, g, 5, src['sc'], src['sd']); n = v.shape[1]; uu = np.linspace(-1,1,n); lim = np.abs(uu)<src.get('lim',0.45)
        cost = np.where(lim, -v+0.5*uu*uu, 9); acc = cost.copy(); back = np.zeros(v.shape, int)
        for y in range(1, len(v)):
            c3 = np.stack([np.roll(acc[y-1],1)+0.25, acc[y-1], np.roll(acc[y-1],-1)+0.25]); b = c3.argmin(0); acc[y] += c3[b, np.arange(n)]; back[y] = b-1
        k = int(acc[-1].argmin()); path = np.zeros(len(v))
        for y in range(len(v)-1, -1, -1): path[y] = uu[k]; k = int(np.clip(k+back[y,k],0,n-1))
        path = np.interp(np.arange(H), np.arange(len(v))*s, smooth1(path, src.get('sm',6))); fade = smooth(0,0.04,np.linspace(0,1,H))*smooth(1,0.95,np.linspace(0,1,H))
        off = np.where(path<0, path*wl, path*wr)*fade; P = P+N*off[:,None]; P = np.c_[smooth1(P[:,0],H//src.get('ps',120)), smooth1(P[:,1],H//src.get('ps',120))]
    inside = rx(mask)>0.6; C, G, R = rx(col), rx(hgt), rx(rgh); nm = rx(nor)*2-1
    # 切线法线转到新坐标：+x = N，+y = T（图像 y 向下，法线 y 向上）
    nx = nm[...,0]*N[:,0,None]-nm[...,1]*N[:,1,None]; ny = nm[...,0]*T[:,0,None]-nm[...,1]*T[:,1,None]
    fill = lambda a: inpaint(a, inside)
    C, G, R, nx, ny = fill(C), fill(G), fill(R), fill(nx), fill(ny)
    # 叶缘略微内收处可能带背景色：最外 3% 用内侧颜色
    V = np.clip(np.maximum(ridge(C,G,max(3,W//40),src['sc'],src['sd']), 0.8*ridge(C,G,max(6,W//16),src['sc'],src['sd'])), 0, 1.5)
    f = lambda a: a[::-1].astype(np.float32)                          # 存成叶尖在上（行 0 = 叶尖）
    return dict(col=f(C), hgt=f(G), nx=f(nx), ny=f(ny), rgh=f(R), vein=f(V), wl=f(wl)/length, wr=f(wr)/length)

def inpaint(a, ok):
    a = a.copy(); m = ok.astype(np.float32)
    if m.all(): return a
    for r in (2,4,8,16,32,64):
        w = blur(m, r); t = blur(a*(m[...,None] if a.ndim==3 else m), r); g = (m<0.5)&(w>0.02)
        a[g] = t[g]/(w[g][...,None] if a.ndim==3 else w[g]); m[g] = 1
    return a

def _job(key, src, d, force):
    st = d/f'{key}.stamp'; n = len(src['leaves']); stamp = json.dumps(src, sort_keys=True)
    if not force and st.is_file() and st.read_text(encoding='utf8')==stamp: return
    src = {**src, '_ch':channels(src)}
    for i, pts in enumerate(src['leaves']): np.savez(d/f'{key}{i}.npz', **rectify(src, pts, src['size']))
    st.write_text(stamp, encoding='utf8'); print('摆正', key, n, '片', flush=True)

def strips(force=False):
    """全部源叶 → {名: 通道字典}，磁盘缓存按来源失效；每个来源一个线程"""
    cfg = json.loads((HERE/'leaves.json').read_text(encoding='utf8')); d = TMP/'rect'; d.mkdir(parents=True, exist_ok=True)
    with cf.ThreadPoolExecutor(5) as ex: list(ex.map(lambda k: _job(k, cfg[k], d, force), cfg))
    return Lazy(d)
class Lazy(dict):
    """用到哪片读哪片（全部展开有几个 GB）"""
    def __init__(self, d): self.d = d
    def __missing__(self, k): self[k] = v = {a:b.astype(np.float32) for a, b in np.load(self.d/f'{k}.npz').items()}; return v
