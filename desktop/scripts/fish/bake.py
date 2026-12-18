"""第二步（Blender，只用它的射线求交）：给每块贴图逐像素取扫描件的颜色与法线。 blender -b -P bake.py -- <鱼种>
躯干沿曲面法线取，鳍摊平后从两侧各取一次。产物 bake.npz：每块 rgb（sRGB 0–1）、nrm（物体空间）、hit、鳍另有厚度 th 与中面起伏 mid；layout.json 记每块在图集里的位置"""
import base64, bpy, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from common import RAW, TMP, argv, blur, box, cfg, fill, sample

name = argv()[0]; C = cfg(name); work = TMP/name; S = np.load(work/'shape.npz'); V, F, UV, fin, P = (S[k] for k in ('V', 'F', 'UV', 'fin', 'P'))
g = json.loads(next((RAW/C['scan']/'raw'/'source').glob('*.gltf')).read_text('utf8')); blob = base64.b64decode(g['buffers'][0]['uri'].split(',', 1)[1]); vw = max((g['bufferViews'][i['bufferView']] for i in g['images']), key=lambda v:v['byteLength']); (work/'scan.jpg').write_bytes(blob[vw.get('byteOffset', 0):][:vw['byteLength']])      # 用模型内嵌的那张：压缩包里另放的贴图朝向不同
im = bpy.data.images.load(str(work/'scan.jpg')); im.colorspace_settings.name = 'Non-Color'; W, H = im.size; px = np.empty(W*H*4, np.float32); im.pixels.foreach_get(px); TEX = px.reshape(H, W, 4)[..., :3]      # 行从下往上，与 uv 同向
E1, E2 = V[F[:, 1]]-V[F[:, 0]], V[F[:, 2]]-V[F[:, 0]]; FN = np.cross(E1, E2); area = np.linalg.norm(FN, axis=1)/2; ua = np.abs(np.linalg.det(np.stack([UV[:, 1]-UV[:, 0], UV[:, 2]-UV[:, 0]], 1)))/2; dens = np.sqrt(ua.sum()*W*H/area.sum()); ppl = C['ppl']; print(f'扫描贴图 {W}×{H}，每体长 {dens:.0f} 像素；目标 {ppl}')
k = int(dens/ppl/2); TEX = np.stack([box(TEX[..., c], k) for c in range(3)], -1).astype(np.float32) if k>0 else TEX
VN = np.zeros_like(V)
for i in range(3): np.add.at(VN, F[:, i], FN)
VN /= np.linalg.norm(VN, axis=1)[:, None]+1e-12


class Skin:
    def __init__(self, keep): self.id = np.flatnonzero(keep); self.T = BVHTree.FromPolygons([Vector(v) for v in V], F[self.id].tolist(), epsilon=0)
    def cast(self, o, d, far):
        """o d: (h, w, 3)。返回 hit、位置、颜色、插值法线"""
        h, w = o.shape[:2]; o = o.reshape(-1, 3); d = d.reshape(-1, 3); idx = np.full(len(o), -1); loc = np.zeros((len(o), 3)); rc = self.T.ray_cast
        for i, (a, b) in enumerate(zip(o.tolist(), d.tolist())):
            r = rc(a, b, far)
            if r[0] is not None: idx[i] = r[2]; loc[i] = r[0]
        ok = idx>=0; f = self.id[idx[ok]]; p = loc[ok]; A, B, K = V[F[f, 0]], V[F[f, 1]], V[F[f, 2]]; n = np.cross(B-A, K-A); dd = (n*n).sum(1)+1e-30; wb = (np.cross(p-A, K-A)*n).sum(1)/dd; wc = (np.cross(B-A, p-A)*n).sum(1)/dd; wt = np.stack([1-wb-wc, wb, wc], 1)
        uv = (UV[f]*wt[..., None]).sum(1); rgb = np.zeros((len(o), 3), np.float32); nr = np.zeros((len(o), 3), np.float32); rgb[ok] = sample(TEX, uv[:, 0]*W, uv[:, 1]*H); q = (VN[F[f]]*wt[..., None]).sum(1); nr[ok] = q/(np.linalg.norm(q, axis=1)[:, None]+1e-12)
        return ok.reshape(h, w), loc.reshape(h, w, 3), rgb.reshape(h, w, 3), nr.reshape(h, w, 3)


out = {}; rects = {}
# ---- 躯干：u 沿体长（弧长均匀），v 绕身一圈（腹中线 → 左侧 → 背 → 右侧 → 腹中线） ----
ns, nt = P.shape[:2]; Pw = np.concatenate([P, P[:, :1]], 1); ds = np.linalg.norm(np.diff(Pw, axis=0), axis=2).mean(1); dt = np.linalg.norm(np.diff(Pw, axis=1), axis=2); dt = np.percentile(dt, 85, axis=0); cs = np.concatenate([[0], np.cumsum(ds)]); ct = np.concatenate([[0], np.cumsum(dt)])
bw, bh = int(np.ceil(cs[-1]*ppl/4)*4), int(np.ceil(ct[-1]*ppl/4)*4); print('躯干贴图', bw, bh)
gi = np.interp((np.arange(bw)+0.5)/bw*cs[-1], cs, np.arange(ns)); gj = np.interp((np.arange(bh)+0.5)/bh*ct[-1], ct, np.arange(nt+1)); Ps = blur(blur(P, 2.0, 0), 2.0, 1, True); Ps[:3] = P[:3]
dS = np.gradient(Ps, axis=0); dT = np.gradient(np.concatenate([Ps[:, -2:], Ps, Ps[:, :2]], 1), axis=1)[:, 2:-2]; Ng = np.cross(dT, dS); Ng /= np.linalg.norm(Ng, axis=2)[..., None]+1e-12
if (Ng[ns//2]*(Ps[ns//2]-Ps[ns//2].mean(0))).sum()<0: Ng = -Ng
Ng[0] = Ng[1].mean(0)/np.linalg.norm(Ng[1].mean(0)); wrap = lambda A: np.concatenate([A, A[:, :1]], 1); J, I = np.meshgrid(gi, gj); at = lambda A: sample(wrap(A), I+0.5, J+0.5)
pos, nor = at(P), at(Ng); nor /= np.linalg.norm(nor, axis=2)[..., None]; sk = Skin(fin==0); reach = C.get('reach', 0.008); hit, loc, rgb, nr = sk.cast(pos+nor*reach, -nor, reach*2.2); hit &= (nr*nor).sum(2)>0.2
bad = at(S['bad'].astype(float)[..., None])[..., 0]>0.02; hole = at(S['hole'].astype(float)[..., None])[..., 0]>0.02; print('躯干命中 %.3f' % hit.mean())
out |= dict(body_rgb=rgb, body_nrm=nr, body_hit=hit & ~hole, body_pos=pos, body_N=nor, body_bad=bad, body_hole=hole, gi=gi, gj=gj, cs=cs, ct=ct, Ng=Ng, Ps=Ps); rects['body'] = [bw, bh]
# ---- 鳍：奇鳍投到 xz 平面；偶鳍投到各自的最佳平面，a = 根→梢，b = 横向 ----
IDS = dict(dorsal=1, anal=2, caudal=3, pectoralL=4, pectoralR=5, pelvicL=6, pelvicR=7, dorsal2=8); planes = {}
for k in C['fins']:
    m = fin==IDS[k]
    if m.sum()<200: print('跳过', k); continue
    c = V[F[m]].reshape(-1, 3); sunk = C.get('root', 0.03)
    if k in ('dorsal', 'dorsal2', 'anal', 'caudal'):
        o = np.zeros(3); a, b, n = np.array([1., 0, 0]), np.array([0, 0, 1.]), np.array([0, -1., 0]); lo, hi = c.min(0)[[0, 2]], c.max(0)[[0, 2]]; lo = lo-0.006; hi = hi+0.006
        if k=='caudal': hi[0] = min(hi[0]+sunk, C['base']+sunk); lo[1] = min(lo[1], 2*C['mirrorTail']-hi[1]) if 'mirrorTail' in C else lo[1]
        elif k=='anal': hi[1] += 0.004
        else: lo[1] -= 0.004
    else:
        g = c.mean(0); q = c-g; w, e = np.linalg.eigh(q.T@q); n = e[:, 0]; n = n if n[1]*g[1]>0 else -n; near = c[np.abs(c[:, 1])<np.percentile(np.abs(c[:, 1]), 6)].mean(0); a = g-near; a -= n*(a@n); a /= np.linalg.norm(a); b = np.cross(n, a); o = near; r = c-o; lo = np.array([(r@a).min()-0.004, (r@b).min()-0.006]); hi = np.array([(r@a).max()+0.006, (r@b).max()+0.006])
    fw, fh = (np.ceil((hi-lo)*ppl/4)*4).astype(int); A, B = np.meshgrid(lo[0]+(np.arange(fw)+0.5)/fw*(hi[0]-lo[0]), hi[1]-(np.arange(fh)+0.5)/fh*(hi[1]-lo[1])); base = o+A[..., None]*a+B[..., None]*b
    part = Skin(m if k!='caudal' else (m | (V[F].mean(1)[:, 0]<C['base']+sunk*1.5))); r = [part.cast(base+n*0.3*s, np.broadcast_to(-n*s, base.shape), 0.6) for s in (1, -1)]; h = r[0][0] & r[1][0]; h &= (A>-C['rootClip']) if 'rootClip' in C and k not in ('dorsal', 'dorsal2', 'anal', 'caudal') else True; d = [(x[1]-o)@n for x in r]          # rootClip：偶鳍根以内（A < 0）的那截不要，compose 会把它摆到鳍根前面，贴着体侧成一片翘起的皮（青鳉胸鳍）
    out |= {f'{k}_hit':h, f'{k}_rgb0':r[0][2], f'{k}_rgb1':r[1][2], f'{k}_nrm0':r[0][3], f'{k}_nrm1':r[1][3], f'{k}_th':np.where(h, d[0]-d[1], 0), f'{k}_mid':np.where(h, (d[0]+d[1])/2, 0), f'{k}_base':base}; rects[k] = [int(fw), int(fh)]; planes[k] = dict(o=o.tolist(), a=a.tolist(), b=b.tolist(), n=n.tolist(), lo=lo.tolist(), hi=hi.tolist()); print(k, fw, fh, '覆盖 %.2f' % h.mean(), '厚度中位 %.4f' % np.median(out[f'{k}_th'][h]))
    if k=='caudal' and 'mirrorTail' in C:                                       # 雌剑尾：下叶是雄鱼的剑根，换成上叶按 z = mirrorTail 翻下来的样子（两叶对称的圆尾）
        zc = C['mirrorTail']; zr = B[:, 0]; src = np.clip(np.round((hi[1]-(2*zc-zr))/(hi[1]-lo[1])*fh-0.5).astype(int), 0, fh-1); low = zr<zc
        for q in ('hit', 'rgb0', 'rgb1', 'nrm0', 'nrm1', 'th', 'mid'): z_ = out[f'{k}_{q}']; z_[low] = z_[src[low]]; out[f'{k}_{q}'] = z_
        for q in ('nrm0', 'nrm1'): out[f'{k}_{q}'][low, 2] *= -1
        print('尾鳍下叶按上叶翻下来，翻转线 z =', zc)
# ---- 借奇鳍：扫描里没有这片鳍（雌剑尾的臀鳍：雄鱼扫描上那里是生殖足）：拿另一片奇鳍的整张图按 scale 缩小、上下翻转，鳍基前端对到 at ----
for k, g in C.get('borrowOdd', {}).items():
    src = g['from']; sp = planes[src]; sx, sc = (g['scale'], g['scale']) if np.isscalar(g['scale']) else g['scale']; (ax, az), (dx, dz) = g['at'], g['src']; lo = np.array([ax+(sp['lo'][0]-dx)*sx, az-(sp['hi'][1]-dz)*sc]); hi = np.array([ax+(sp['hi'][0]-dx)*sx, az-(sp['lo'][1]-dz)*sc])          # scale 可写 [横, 竖]：臀鳍比背鳍短得多、高得没那么少
    fw, fh = (np.ceil((hi-lo)*ppl/4)*4).astype(int); A, B = np.meshgrid(lo[0]+(np.arange(fw)+0.5)/fw*(hi[0]-lo[0]), hi[1]-(np.arange(fh)+0.5)/fh*(hi[1]-lo[1])); xd, zd = dx+(A-ax)/sx, dz-(B-az)/sc; sw, sh_ = rects[src]
    u = np.clip(np.round((xd-sp['lo'][0])/(sp['hi'][0]-sp['lo'][0])*sw-0.5).astype(int), 0, sw-1); v = np.clip(np.round((sp['hi'][1]-zd)/(sp['hi'][1]-sp['lo'][1])*sh_-0.5).astype(int), 0, sh_-1); pick = lambda q: out[f'{src}_{q}'][v, u]
    fl = lambda q: pick(q)*np.array([1, 1, -1.])
    out |= {f'{k}_hit':pick('hit'), f'{k}_rgb0':pick('rgb0'), f'{k}_rgb1':pick('rgb1'), f'{k}_nrm0':fl('nrm0'), f'{k}_nrm1':fl('nrm1'), f'{k}_th':pick('th')*sc, f'{k}_mid':pick('mid')*sc, f'{k}_base':np.stack([A, 0*A, B], -1)}
    rects[k] = [int(fw), int(fh)]; planes[k] = dict(o=[0, 0, 0], a=[1, 0, 0], b=[0, 0, 1], n=[0, -1, 0], lo=lo.tolist(), hi=hi.tolist(), borrow=src); print(k, '借', src, '缩', (sx, sc), fw, fh, '覆盖 %.2f' % out[f'{k}_hit'].mean())
# ---- 借鳍：标本的鳍贴死在身上、扫不出来（剑尾鱼的胸鳍）：借另一片鳍的膜，按给定的长宽重排成圆扇形；位置姿态由 compose 按 droop 摆 ----
for k, g in C.get('borrow', {}).items():
    src = g['from']; s = 1 if k.endswith('L') else -1; ln, wd = g['len'], g['wid']; n = np.array([0, s, 0.]); a = np.array([-1., 0, 0]); b = np.cross(n, a); lo = np.array([-0.004, -wd/2-0.006]); hi = np.array([ln+0.006, wd/2+0.006])
    fw, fh = (np.ceil((hi-lo)*ppl/4)*4).astype(int); A, B = np.meshgrid(lo[0]+(np.arange(fw)+0.5)/fw*(hi[0]-lo[0]), hi[1]-(np.arange(fh)+0.5)/fh*(hi[1]-lo[1])); t = A/ln; pk = g.get('peak', 0.6)
    hw = wd/2*np.where(t<pk, 0.42+0.58*np.sin(np.pi/2*np.clip(t/pk, 0, 1)), np.sqrt(np.clip(1-((t-pk)/(1-pk))**2, 0, 1))); hit = (t>=0) & (t<=1) & (np.abs(B)<=hw)
    sh = out[f'{src}_hit']; cols = np.flatnonzero(sh.any(0)); c0, c1 = cols.min(), cols.max(); ci = np.clip(np.round(c0+np.clip(t, 0, 1)*(c1-c0)).astype(int), c0, c1)
    rows = np.arange(sh.shape[0])[:, None]; top = np.where(sh, rows, 1e9).min(0); bot = np.where(sh, rows, -1e9).max(0); v = np.clip(B/np.maximum(hw, 1e-6), -1, 1); ri = np.clip(np.round((top[ci]+bot[ci])/2-v*(bot[ci]-top[ci])/2).astype(int), 0, sh.shape[0]-1)
    pick = lambda q: out[f'{src}_{q}'][ri, ci]; th = float(np.median(out[f'{src}_th'][sh])); nn = np.broadcast_to(n, (fh, fw, 3)).astype(np.float32)
    out |= {f'{k}_hit':hit, f'{k}_rgb0':pick('rgb0'), f'{k}_rgb1':pick('rgb1'), f'{k}_nrm0':nn, f'{k}_nrm1':-nn, f'{k}_th':np.where(hit, th, 0), f'{k}_mid':np.zeros((fh, fw)), f'{k}_base':np.array(g['o'])*[1, s, 1]+A[..., None]*a+B[..., None]*b}
    rects[k] = [int(fw), int(fh)]; planes[k] = dict(o=(np.array(g['o'])*[1, s, 1]).tolist(), a=a.tolist(), b=b.tolist(), n=n.tolist(), lo=lo.tolist(), hi=hi.tolist(), borrow=src); print(k, '借', src, fw, fh, '覆盖 %.2f' % hit.mean())
# ---- 眼：正侧面两张 ----
e = C['eye']; n = C.get('eyePx', 256); r = e['r']*1.5; A, B = np.meshgrid((np.arange(n)+0.5)/n*2-1, 1-(np.arange(n)+0.5)/n*2)
for s, k in ((1, 'eyeL'), (-1, 'eyeR')): q = np.stack([e['x']+A*r, np.full_like(A, 0.3*s), e['z']+B*r], 2); h = sk.cast(q, np.broadcast_to(np.array([0, -1.*s, 0]), q.shape), 0.3); out |= {f'{k}_rgb':h[2], f'{k}_y':h[1][..., 1]}
np.savez(work/'bake.npz', **out); (work/'bake.json').write_text(json.dumps(dict(rects=rects, planes=planes, ppl=ppl), indent=1), 'utf8')
