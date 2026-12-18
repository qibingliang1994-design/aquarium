"""第一步（Blender）：扫描件摆正、拉直，取躯干曲面，分出各鳍。 blender -b -P shape.py -- <鱼种>
躯干：从体内中轴向外打射线，第一个碰到的就是皮肤（不会被张开的胸鳍挡住）；鳍根处射线会钻进鳍里，识别成尖刺后按周围补平
产物 .tmp/fish/<鱼种>/shape.npz：V F UV（摆正拉直后的扫描）、fin（每面属于哪片鳍，0 = 躯干）、P（躯干曲面网格 ns × nt × 3）、bad（补过的格子）"""
import bpy, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from common import RAW, TMP, argv, blur, cfg, fill, morph

IDS = dict(dorsal=1, anal=2, caudal=3, pectoralL=4, pectoralR=5, pelvicL=6, pelvicR=7, dorsal2=8)
name = argv()[0]; C = cfg(name); work = TMP/name; work.mkdir(parents=True, exist_ok=True)


def load():
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=str(next((RAW/C['scan']/'raw'/'source').glob('*.gltf'))))
    ob = max((o for o in bpy.data.objects if o.type=='MESH'), key=lambda o:len(o.data.vertices)); me = ob.data; me.calc_loop_triangles(); n = len(me.vertices)
    V = np.empty(n*3, np.float32); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3).astype(float); M = np.array(ob.matrix_world); V = V@M[:3, :3].T+M[:3, 3]
    t = len(me.loop_triangles); F = np.empty(t*3, np.int32); me.loop_triangles.foreach_get('vertices', F); L = np.empty(t*3, np.int32); me.loop_triangles.foreach_get('loops', L)
    uv = np.empty(len(me.loops)*2, np.float32); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)[L].reshape(-1, 3, 2); F = F.reshape(-1, 3)
    # 按位置焊接：扫描在贴图接缝处把顶点拆开了
    _, first, inv = np.unique(np.round(V/np.ptp(V, axis=0).max()*1e6).astype(np.int64), axis=0, return_index=True, return_inverse=True); V = V[first]; F = inv.reshape(-1)[F]
    ok = (F[:, 0]!=F[:, 1]) & (F[:, 1]!=F[:, 2]) & (F[:, 0]!=F[:, 2]); return V, F[ok], uv[ok]


def solid(F, n, least=1500):
    """去掉悬空碎片，只留大块（胸鳍常和身体断开，要留）"""
    lab = np.arange(n)
    for _ in range(400):
        m = np.minimum(np.minimum(lab[F[:, 0]], lab[F[:, 1]]), lab[F[:, 2]]); new = lab.copy()
        for k in range(3): np.minimum.at(new, F[:, k], m)
        new = new[new]
        if (new==lab).all(): break
        lab = new
    root = lab[F[:, 0]]; ids, c = np.unique(root, return_counts=True); return np.isin(root, ids[c>=least]), len(ids)


V, F, UV = load(); keep, comps = solid(F, len(V)); print(f'扫描 {len(V)} 点 {len(F)} 面，连通块 {comps}，丢掉碎面 {int((~keep).sum())}'); F = F[keep]; UV = UV[keep]
used = np.unique(F); re = np.full(len(V), -1); re[used] = np.arange(len(used)); V = V[used]; F = re[F]
# ---- 摆正：主轴 → 前后 / 上下 / 左右；flip 把头转到 +x、背转到 +z ----
Q = V-V.mean(0); w, ax = np.linalg.eigh(Q.T@Q); ax = ax[:, ::-1]; ax = ax if np.linalg.det(ax)>0 else ax*[1, 1, -1]; Q = Q@ax; Q = np.stack([Q[:, 0], -Q[:, 2], Q[:, 1]], 1)
fx, fz = C.get('flip', [1, 1]); Q *= [fx, fx*fz, fz]; a = np.radians(C.get('pitch', 0)); Q = Q@np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]]); r_ = np.radians(C.get('roll', 0)); Q = Q@np.array([[1, 0, 0], [0, np.cos(r_), np.sin(r_)], [0, -np.sin(r_), np.cos(r_)]])          # roll：标本侧躺歪了（虾虎），绕体轴转正
L = np.ptp(Q[:, 0]); V = Q/L; V[:, 0] -= V[:, 0].max()-0.5
if C.get('crop') is not None:                                                # 只用扫描的前一截（雌剑尾：同一件雄鱼扫描去掉剑）：剪掉 x < crop 的面，按剩下的重新归一；参数里的坐标都按剪过的算
    k_ = (V[F][..., 0]>C['crop']).all(1); F = F[k_]; UV = UV[k_]; used = np.unique(F); re = np.full(len(V), -1); re[used] = np.arange(len(used)); V = V[used]; F = re[F]; s_ = np.ptp(V[:, 0]); V = V/s_; V[:, 0] -= V[:, 0].max()-0.5; print('剪掉剑以后长度比', round(float(s_), 4))
tree = lambda V, F: BVHTree.FromPolygons([Vector(v) for v in V], F.tolist(), epsilon=0)
T = tree(V, F)


def chord(T, x, z):
    """竖直位置 z 处左右两侧的皮肤（从外往里），没有就 None"""
    a = T.ray_cast(Vector((x, 0.5, z)), Vector((0, -1, 0))); b = T.ray_cast(Vector((x, -0.5, z)), Vector((0, 1, 0))); return (a[0].y, b[0].y) if a[0] and b[0] else None


# ---- 中线：躯干每一截取左右皮肤的中点（胸鳍挡住的那段按高处取），尾部弯的拉直 ----
bx0, bx1 = C['base'], 0.5; xs = np.linspace(-0.49, 0.485, 120); mid = []; top = []; bot = []
for x in xs:
    s = V[np.abs(V[:, 0]-x)<0.006]; z0, z1 = s[:, 2].min(), s[:, 2].max(); zz = np.linspace(z0, z1, 60); c = [chord(T, x, z) for z in zz]; th = np.array([v[0]-v[1] if v else 0 for v in c]); m = np.array([(v[0]+v[1])/2 if v else np.nan for v in c])
    k = th>max(C.get('thin', 0.016), th.max()*0.35) if x>bx0 else th>0; k &= zz>(z0+z1)/2-0.02 if x>bx0 else True; mid.append(np.nanmedian(m[k]) if k.any() else np.nan)
mid = np.array(mid); g = ~np.isnan(mid); c = np.polyfit(xs[g], mid[g], C.get('bend', 5)); print('中线偏移（体长 %）', np.round(np.polyval(c, np.linspace(-0.5, 0.5, 11))*100, 2)); V[:, 1] -= np.polyval(c, V[:, 0]); T = tree(V, F)

# ---- 躯干曲面：中轴沿体高中点走，头端与尾端的射线逐渐前倾 / 后倾，收成半球 ----
ns, nt = C.get('grid', [420, 288]); hx0, hx1 = bx0, 0.5-C['nose']; th0 = C.get('thin', 0.016)
def spine(x):
    """这一截躯干的上下缘：从中间厚处往上下走，厚度降到鳍的量级就停"""
    s = V[np.abs(V[:, 0]-x)<0.006]; zz = np.linspace(s[:, 2].min(), s[:, 2].max(), 160); t = np.array([(lambda c:c[0]-c[1] if c else 0)(chord(T, x, z)) for z in zz]); i = int(np.argmax(np.convolve(t, np.ones(9)/9, 'same'))); lo = hi = i
    while lo>0 and t[lo-1]>th0: lo -= 1
    while hi<len(zz)-1 and t[hi+1]>th0: hi += 1
    return zz[lo], zz[hi]
sx = np.linspace(hx0, hx1, 90); e = np.array([spine(x) for x in sx])
for k, far in ((0, np.min), (1, np.max)):                                    # 张开的胸鳍、腹鳍会带偏个别截面：沿体长剔除离群值再补；外缘离得很近说明这里没有鳍，直接用外缘
    o = np.array([far(V[np.abs(V[:, 0]-x)<0.004, 2]) for x in sx]); no = np.abs(o-e[:, k])<C.get('crest', 0.022); e[no, k] = o[no]; good = np.ones(len(sx), bool)
    for _ in range(6): f = np.polyfit(sx[good], e[good, k], 7); r = np.abs(np.polyval(f, sx)-e[:, k]); good = r<max(0.004, 2.5*np.median(r[good]))
    e[:, k] = np.interp(sx, sx[good], e[good, k]); print('上缘' if k else '下缘', '剔除截面', int((~good).sum()))
cz = np.polyfit(sx, e.mean(1), 6); axis = lambda x: np.polyval(cz, x)
s = np.linspace(0, 1, ns); cap = C.get('cap', 0.16); P = np.zeros((ns, nt, 3)); R = np.full((ns, nt), np.nan); O = np.zeros((ns, 3)); D = np.zeros((ns, nt, 3)); ang = np.linspace(0, 2*np.pi, nt, endpoint=False)-np.pi/2      # 从腹中线起绕一圈，接缝在肚皮
for i, u in enumerate(s):
    x = hx1+(hx0-hx1)*max(0, (u-cap)/(1-cap)); tilt = np.cos(min(1, u/cap)*np.pi/2); O[i] = [x, 0, axis(x)]
    r = np.sqrt(max(0, 1-tilt*tilt)); D[i] = np.stack([np.full(nt, tilt), r*np.cos(ang), r*np.sin(ang)], 1)
    for j in range(nt):
        h = T.ray_cast(Vector(O[i]), Vector(D[i, j]))
        if h[0] is not None: R[i, j] = h[3]
# 尖刺 = 射线钻进鳍根：先除掉同截面的椭圆（侧扁的鱼背、腹本来就远），剩下的比值该接近 1，比邻域中位数高出一截的就是
miss = np.isnan(R); A = np.degrees(ang); side = (np.abs(A)<28) | (np.abs(A-180)<28); lim = np.stack([np.interp(O[:, 0], sx, e[:, k]) for k in (0, 1)], 1); Hs = np.where(np.sin(ang)[None]>0, (lim[:, 1]-O[:, 2])[:, None], (O[:, 2]-lim[:, 0])[:, None]); Wd = np.nanmedian(np.where(side, R, np.nan), 1)[:, None]
rs = np.linalg.norm(D[..., 1:], axis=2); E = 1/np.sqrt((D[..., 0]/C['nose'])**2+(D[..., 1]/Wd)**2+(D[..., 2]/np.maximum(Hs, 1e-3))**2); body = O[:, 0]<hx1-1e-6; E[~body] = np.nanmedian(R[~body], 1)[:, None]
q = np.where(miss, np.nan, R/E); bad = miss.copy(); tall = O[:, 2][:, None]+D[..., 2]*np.where(miss, 0, R); bad |= body[:, None] & ((tall>lim[:, 1][:, None]+0.002) | (tall<lim[:, 0][:, None]-0.002))
for it in range(5):
    n = np.where(bad, np.nan, q); med = np.nanmedian(np.stack([np.roll(np.roll(np.pad(n, ((12, 12), (0, 0)), mode='edge'), i, 0)[12:-12], j, 1) for i in (-12, -6, 0, 6, 12) for j in range(-24, 25, 4)]), 0); bad |= np.where(miss, False, q>med*1.10+0.02)
R0 = np.where(bad, 1, q)
for part in C.get('roots', []):                                              # 鳍根范围手工给：[x0, x1, 角度0, 角度1]（度，0 = 左侧平、90 = 背、−90 = 腹）
    X = O[:, 0][:, None]+0*E; A = np.degrees(ang)[None, :]+0*E; bad |= (X>part[0]) & (X<part[1]) & (A>part[2]) & (A<part[3])
for part in C.get('keep', []):                                               # 反过来：这一片的“尖刺”是真的肉（青鳉胸鳍基的肉垫），不补平
    X = O[:, 0][:, None]+0*E; A = np.degrees(ang)[None, :]+0*E; bad &= ~((X>part[0]) & (X<part[1]) & (A>part[2]) & (A<part[3])) | miss
bad = morph(np.pad(bad, ((0, 0), (12, 12)), mode='wrap'), 4)[:, 12:-12]; R1 = fill(np.pad(R0, ((0, 0), (64, 64)), mode='wrap'), ~np.pad(bad, ((0, 0), (64, 64)), mode='wrap'))[:, 64:-64]
soft = blur(blur(R1, 5, 0), 5, 1, True); k = blur(blur(bad.astype(float), 3, 0), 3, 1, True)[..., None][..., 0]; k = np.clip(k*1.6, 0, 1); R2 = (R1*(1-k)+soft*k)*E
# 眼窝：扫描的眼睛是塌的，整块挖掉按周围补平，眼球另做
E2 = O[:, None]+D*R2[..., None]; eye = C['eye']; hole = np.zeros(R2.shape, bool)
for k, sg in (('L', 1), ('R', -1)): q = {**eye, **eye.get(k, {})}; hole |= (np.hypot(E2[..., 0]-q['x'], E2[..., 2]-q['z'])<q['r']*eye.get('dig', 1.2)) & (E2[..., 1]*sg>0.012)
R2 = fill(np.pad(R2, ((0, 0), (64, 64)), mode='wrap'), ~np.pad(hole, ((0, 0), (64, 64)), mode='wrap'))[:, 64:-64]; P = O[:, None]+D*R2[..., None]
if C.get('tip'):                                                             # 标本张着嘴：朝前的射线穿进口腔打空，补出来的点冲出吻端成“鸟嘴”。按扫描的正面轮廓（每个 y、z 小格里最靠前的 x）截齐
    g_ = C['tip']; lo_ = V[:, 1:].min(0); idx = lambda q: tuple(np.clip(np.round((q-lo_)/g_).astype(int), 0, None).T); Xf = np.full(tuple(np.round(np.ptp(V[:, 1:], 0)/g_).astype(int)+2), -9.0); np.maximum.at(Xf, idx(V[:, 1:]), V[:, 0])
    for ax_ in (0, 1): Xf = np.maximum(Xf, np.maximum(np.roll(Xf, 1, ax_), np.roll(Xf, -1, ax_)))
    for k_ in range(C.get('tipClose', 0)): Xf = np.maximum(Xf, np.maximum(np.roll(Xf, 1, 1), np.roll(Xf, -1, 1)))          # 闭运算（竖向）：嘴缝填平，截出来是合上的嘴，不是一道凹槽
    for k_ in range(C.get('tipClose', 0)): Xf = np.minimum(Xf, np.minimum(np.roll(Xf, 1, 1), np.roll(Xf, -1, 1)))
    i_ = idx(np.clip(P[..., 1:].reshape(-1, 2), lo_, V[:, 1:].max(0))); cut = np.minimum(P[..., 0].reshape(-1), Xf[i_]).reshape(P.shape[:2]); print('吻端截齐的格子', int((cut<P[..., 0]-1e-4).sum()), '最多截掉', round(float((P[..., 0]-cut).max()), 4)); P[..., 0] = np.where(P[..., 0]>hx1, cut, P[..., 0])
if C.get('lip'):                                                             # 标本上颌前伸（固定时吻部外突），盖过下颌成“鸟嘴”：嘴缝以上、x0 以前的一截按离吻端的远近往后收 dx
    x0_, z0_, dx_ = C['lip']; w_ = np.clip((P[..., 0]-x0_)/(0.5-x0_), 0, 1)**1.5*np.clip((P[..., 2]-z0_)/0.008, 0, 1); P[..., 0] -= dx_*w_; print('上颌后收的格子', int((w_>0.05).sum()))
if C.get('symTail'):                                                         # 雌剑尾：雄鱼尾柄下缘连着剑根，又厚又低；x 从 x0 往后到 x1，下半截按上半截的高度收拢成对称的尾柄
    x0_, x1_ = C['symTail']
    for i in range(len(P)):
        w_ = np.clip((x0_-O[i, 0])/(x0_-x1_), 0, 1)
        if w_<=0: continue
        zc_ = O[i, 2]; up_ = P[i, :, 2].max()-zc_; dn_ = zc_-P[i, :, 2].min(); lo_ = P[i, :, 2]<zc_
        if dn_>up_: P[i, lo_, 2] = zc_-(zc_-P[i, lo_, 2])*(1-w_*(1-up_/dn_))
    w_ = np.clip((x0_-sx)/(x0_-x1_), 0, 1); c_ = axis(sx); e[:, 0] = np.where(e[:, 1]-c_<c_-e[:, 0], c_-(c_-e[:, 0])*(1-w_*(1-(e[:, 1]-c_)/np.maximum(c_-e[:, 0], 1e-6))), e[:, 0])          # 轮廓线（compose 拿它裁尾鳍根）跟着收
    print('尾柄下缘收拢', x0_, x1_)
print('补平的格子占比 %.3f' % bad.mean(), '半径范围', np.round([R2.min(), R2.max()], 4))
# ---- 分鳍：离躯干曲面外侧超过阈值的面 ----
def surf_tree(P):
    n, m = P.shape[:2]; i = np.arange(n-1)[:, None]*m; j = np.arange(m)[None]; a = i+j; b = i+(j+1)%m; f = np.stack([np.stack([a, b, b+m], -1), np.stack([a, b+m, a+m], -1)], 2).reshape(-1, 3); return tree(P.reshape(-1, 3), f), f
B, bf = surf_tree(P); cen = V[F].mean(1); near = [B.find_nearest(Vector(c)) for c in cen]; d = np.array([(Vector(c)-h[0]).length for c, h in zip(cen, near)]); pos = np.array([h[0] for h in near])
ctr = np.stack([np.clip(cen[:, 0], hx0, hx1), 0*cen[:, 0], axis(np.clip(cen[:, 0], hx0, hx1))], 1); out = np.linalg.norm(cen-ctr, axis=1)>np.linalg.norm(pos-ctr, axis=1); away = out & (d>C.get('lift', 0.006)); away |= cen[:, 0]<hx0
fin = np.zeros(len(F), np.int8)
for k, b in C['fins'].items():                                              # 每片鳍给一个盒子 [x0, x1, y0, y1, z0, z1]
    m = away & (cen[:, 0]>=b[0]) & (cen[:, 0]<=b[1]) & (cen[:, 1]>=b[2]) & (cen[:, 1]<=b[3]) & (cen[:, 2]>=b[4]) & (cen[:, 2]<=b[5]); fin[m & (fin==0)] = IDS[k]; print(k, int(m.sum()), '面')
if C.get('vote'):                                                          # 鳍挨得近、盒子分不开时（剑尾鱼的生殖足夹在两片腹鳍中间）：离体的面按连通块整块归类，归给盒子里装得下最多的那片鳍；左右按块的重心
    lab = np.arange(len(V)); A_ = F[away]
    for _ in range(400):
        m = np.minimum(np.minimum(lab[A_[:, 0]], lab[A_[:, 1]]), lab[A_[:, 2]]); new = lab.copy()
        for k in range(3): np.minimum.at(new, A_[:, k], m)
        new = new[new]
        if (new==lab).all(): break
        lab = new
    root = np.full(len(F), -1); root[away] = lab[F[away, 0]]; fin[:] = 0
    for r in np.unique(root[away]):
        m = root==r; c = cen[m]; best, frac = 0, 0.0
        for k, b in C['fins'].items():
            f = ((c[:, 0]>=b[0]) & (c[:, 0]<=b[1]) & (c[:, 1]>=b[2]) & (c[:, 1]<=b[3]) & (c[:, 2]>=b[4]) & (c[:, 2]<=b[5])).mean()
            if f>frac+1e-9: best, frac = IDS[k], f
        if best in (4, 5, 6, 7) and frac>0.5 and min((c[:, 1]>=0).mean(), (c[:, 1]<0).mean())>0.25: fin[m] = (4 if best<6 else 6)+(c[:, 1]<0); continue          # 左右两片贴在一起成了一块（青鳉合拢的腹鳍）：按每个面在中线哪一侧分
        if best in (4, 5, 6, 7): best = (4 if best<6 else 6)+(c[:, 1].mean()<0)
        fin[m] = best if frac>0.5 else 0
    for k in C['fins']: print('按块归类', k, int((fin==IDS[k]).sum()), '面')
for k in C.get('drop', []): print('丢掉', k, int((fin==IDS[k]).sum()), '面'); fin[fin==IDS[k]] = -1          # 雌剑尾：雄鱼扫描上的生殖足先按臀鳍分出来再整块丢掉，臀鳍另借
fin[away & (fin==0)] = -1; print('离体但没归到任何鳍', int((fin==-1).sum()))
for bx_, bz_, br_ in C.get('bodyAt', []): m = (fin==-1) & (np.hypot(cen[:, 0]-bx_, cen[:, 2]-bz_)<br_); fin[m] = 0; print('离体但归回躯干（鼓出的眼、鼻孔）', int(m.sum()))          # 不然烘焙时那里取不到皮，眼窝上缘成了黑洞
if C.get('lipsBody'): m = (fin==-1) & (cen[:, 0]>hx1); fin[m] = 0; print('吻端离体的面（张开的唇）归回躯干', int(m.sum()))          # 不然正面看嘴的位置是个洞，躯干取色也取不到唇
np.savez_compressed(work/'shape.npz', V=V, F=F, UV=UV, fin=fin, P=P, bad=bad, hole=hole, O=O, D=D, R=R2, hx=[hx0, hx1], edges=np.column_stack([sx, e]), **({'sc': 1/s_} if C.get('crop') is not None else {}))          # sc：剪过以后坐标放大了几倍（compose 按它放大按全长写死的长度阈值；没写 crop 的鱼不存，按 1）
