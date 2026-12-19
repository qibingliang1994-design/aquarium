"""第一、二步的照片版（普通 Python）：一张标准侧面照 → 与扫描路线同格式的 shape.npz / bake.npz / bake.json，之后同样交给 compose.py
侧面轮廓、花纹、鳞片、色素点、鳍条、虹膜全部取自照片；正面和背面的形体按“体宽曲线 + 截面形状”生成（照片里没有），参数写在 species/<鱼种>.json 的 section
嘴、唇、鼻孔、鳃膜按照片里量的位置塑形（mouth）；背和腹的颜色来自 refs/ 里的正俯视、正仰视图（views），来源见 sources.json
坐标：照片像素（已扣掉 frame 的偏移）→ x 向前、z 向上，全长归一"""
import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image, ImageDraw
from common import HERE, RAW, TMP, argv, blur, cfg, enc, fill, gauss, grain, lin, lum, morph, sample
from rays import fin

name = argv()[0]; C = cfg(name); F = C['photo']; work = TMP/name; work.mkdir(parents=True, exist_ok=True); ppl = C['ppl']; NS, NT = 420, 288
sm = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a+1e-12), 0, 1)); unit = lambda v: v/(np.linalg.norm(v, axis=-1, keepdims=True)+1e-12)
def load_photo(key):
    im = Image.open(RAW/F[key]).convert('RGB')
    if F.get('mirror'): im = im.transpose(Image.FLIP_LEFT_RIGHT)      # 照片鱼头朝右时，坐标按镜像后量
    return np.asarray(im)[oy:, ox:].astype(np.float64)/255


ox, oy = F['origin']; im = load_photo('file'); H, W = im.shape[:2]
snout, tip, z0y = F['snout'][0], F['tip'][0], F['snout'][1]; S = tip-snout                           # 每体长多少照片像素
X = lambda px: 0.5-(px-snout)/S; Z = lambda py: (z0y-py)/S; U = lambda x: snout+(0.5-x)*S; V = lambda z: z0y-z*S
photo = lin(im)
def region(poly, soft=0):
    """多边形 → 掩膜"""
    m = Image.new('L', (W, H)); ImageDraw.Draw(m).polygon([tuple(p) for p in poly], fill=255); m = np.asarray(m)/255.0; return gauss(m, soft) if soft else m


# ================ 体形 ================
def curve(pts, x):
    """折线过点的光滑曲线：先插值再沿体长轻轻抹平"""
    p = np.array(sorted([(X(a), Z(b)) for a, b in pts])); return np.interp(x, p[:, 0], p[:, 1])
x0 = X(F['base']); t = np.linspace(0, 1, NS); xs = 0.5-(0.5-x0)*(0.62*t+0.38*t**1.7)*(t*1.015/(t+0.015))-1e-6; fine = np.linspace(x0-0.02, 0.5, 4000)
def smooth(k, n): return np.interp(xs, fine, np.convolve(np.pad(curve(F[k], fine), 60, mode='reflect', reflect_type='odd'), np.hanning(n)/np.hanning(n).sum(), 'same')[60:-60])
tight = sm(0.455, 0.49, xs); top, bot = (smooth(k, 81)*(1-tight)+smooth(k, 13)*tight for k in ('top', 'bottom'))                # 吻端转折急，少抹一点
nose = np.sqrt(np.clip((0.5-xs)/F.get('blunt', 0.016), 0, 1)); mid = (top+bot)/2; half = np.maximum((top-bot)/2*np.where(nose<1, nose, 1), 1e-4); sec = C['section']; wx = np.array(sec['x'])[::-1]; w = np.interp(xs, wx, np.array(sec['half'])[::-1]); w = np.maximum(blur(w[:, None], 5, 0)[:, 0]*np.where(nose<1, nose, 1), 1e-4)
up, dn = np.interp(xs, wx, np.array(sec['up'])[::-1]), np.interp(xs, wx, np.array(sec['down'])[::-1])      # 截面上下半的饱满程度：2 = 椭圆，> 2 偏方，< 2 起棱
fat = np.interp(xs, wx, np.array(sec['belt'])[::-1])                                                   # 最宽处的高度（−1 腹 … +1 背）
th = np.linspace(-np.pi/2, np.pi/2, 721); P = np.zeros((NS, NT, 3))
for i in range(NS):
    c, s = np.cos(th), np.sin(th); n = np.where(s>0, up[i], dn[i]); m = mid[i]+fat[i]*half[i]; y = w[i]*np.maximum(c, 0)**(2/n); z = m+np.where(s>0, top[i] if 0 else mid[i]+half[i]-m, m-(mid[i]-half[i]))*np.sign(s)*np.abs(s)**(2/n)
    a = np.concatenate([[0], np.cumsum(np.hypot(np.diff(y), np.diff(z)))]); q = np.linspace(0, a[-1], NT//2+1); yy, zz = np.interp(q, a, y), np.interp(q, a, z); yy[[0, -1]] = 0; P[i, :NT//2+1] = np.stack([np.full(NT//2+1, xs[i]), yy, zz], -1); P[i, NT//2+1:] = P[i, 1:NT//2][::-1]*[1, -1, 1]
def normals(P):
    dS = np.gradient(P, axis=0); dT = np.gradient(np.concatenate([P[:, -2:], P, P[:, :2]], 1), axis=1)[:, 2:-2]; N = unit(np.cross(dT, dS)); N = N if (N[NS//2]*(P[NS//2]-P[NS//2].mean(0))).sum()>0 else -N; N[0] = unit(N[1].mean(0)); return N
# 头部起伏：鳃盖微鼓、后缘一级台阶，眼眶浅窝
Ng = normals(P); gc = np.array(C['gillEdge']); dg = P[..., 0]-np.interp(P[..., 2], gc[:, 1], gc[:, 0]); lat = sm(0.3, 0.8, np.abs(Ng[..., 1]))*sm(gc[0, 1]-0.01, gc[0, 1]+0.02, P[..., 2])*sm(gc[-1, 1]+0.01, gc[-1, 1]-0.02, P[..., 2]); e = C['eye']; de = np.hypot(P[..., 0]-e['x'], P[..., 2]-e['z'])/e['r']
P = P+Ng*(sec.get('gill', 0.0035)*sm(-0.002, 0.004, dg)*sm(0.075, 0.02, dg)*lat-0.10*e['r']*sm(1.25, 0.9, de)*sm(0.3, 0.8, np.abs(Ng[..., 1])))[..., None]
# 嘴：嘴裂是从吻端斜向后下的一道沟，两侧是唇；下颌比上吻略靠前
M = F['mouth']; ml = np.array(sorted([(X(a), Z(b)) for a, b in M['line']])); cos_ = 1/np.hypot(1, np.gradient(ml[:, 1], ml[:, 0])); cos_[-1] = 1
def mouth(p):
    """到嘴裂的有向距离（上吻为正）与嘴裂的有效范围（过嘴角后收掉）"""
    x, z = p[..., 0], p[..., 2]; return (z-np.interp(x, ml[:, 0], ml[:, 1]))*np.interp(x, ml[:, 0], cos_), sm(ml[0, 0]-0.003, ml[0, 0]+0.006, x)
bell = lambda d, w: np.exp(-(d/w)**2)
dm, km = mouth(P); gv, (lu, ll) = M.get('groove', 0.0042), M.get('lips', [0.0012, 0.0018]); P = P+Ng*(km*(-gv*bell(dm, 0.0017)+lu*bell(dm-0.0052, 0.003)+ll*bell(dm+0.0055, 0.0034)))[..., None]          # 嘴缝深度与上下唇的鼓起; P[..., 0] += M.get('jut', 0.004)*sm(0.001, -0.003, dm)*sm(0.478, 0.498, P[..., 0])
Ps = blur(blur(P, 0.8, 0), 0.8, 1, True); Ps[:2] = P[:2]; Ng = normals(Ps); Pw = np.concatenate([P, P[:, :1]], 1); ds = np.linalg.norm(np.diff(Pw, axis=0), axis=2).mean(1); dt = np.percentile(np.linalg.norm(np.diff(Pw, axis=1), axis=2), 85, axis=0); cs = np.concatenate([[0], np.cumsum(ds)]); ct = np.concatenate([[0], np.cumsum(dt)])
bw, bh = int(np.ceil(cs[-1]*ppl/4)*4), int(np.ceil(ct[-1]*ppl/4)*4); gi = np.interp((np.arange(bw)+0.5)/bw*cs[-1], cs, np.arange(NS)); gj = np.interp((np.arange(bh)+0.5)/bh*ct[-1], ct, np.arange(NT+1)); J, I = np.meshgrid(gi, gj); wrap = lambda A: np.concatenate([A, A[:, :1]], 1); at = lambda A: sample(wrap(A), I+0.5, J+0.5); pos, N = at(Ps), unit(at(Ng))

# ================ 躯干取色 ================
xx = pos[..., 0]; zt, zb = np.interp(xx, xs[::-1], (mid+half)[::-1]), np.interp(xx, xs[::-1], (mid-half)[::-1]); arc = I/(NT/2); arc = np.where(arc>1, 2-arc, arc); tz = np.clip((pos[..., 2]-zb)/(zt-zb+1e-9), 0, 1); f = 0.5+(0.75*tz+0.25*arc-0.5)*(F.get('inset', 0.955)-0.10*sm(0.475, 0.498, xx))      # 背腹转过去的地方照片里是擦着看的：按弧长摊开一点，少拉伸，也避开轮廓边的背景色
real = lambda x, f: (lambda a, b: b+(a-b)*f)(curve(F['top'], x), curve(F['bottom'], x)); px, py = U(xx), V(real(xx, f)); small = S/ppl
def presample(a): return np.stack([gauss(a[..., i], max(0.35*small, 0.5)) for i in range(3)], -1) if small>1.3 else a
eye_src = presample(photo)
src = presample(lin(load_photo('trunk'))) if F.get('trunk') else eye_src      # 胸鳍遮住的躯干可用同一张照片的邻近花纹补齐
rgb = sample(src, px, py)
de2 = np.hypot(xx-e['x'], pos[..., 2]-e['z'])/e['r']; wq = (sm(1.5, 1.25, de2)*sm(0.3, 0.6, np.abs(N[..., 1])))[..., None]; rgb = rgb*(1-wq)+sample(eye_src, U(xx), V(pos[..., 2]))*wq          # 眼圈直接按正侧面投影取，圆才是圆的
occ = sample(region(F['block'], 1.5), px, py)>0.02 if F.get('block') else np.zeros((bh, bw), bool)
if occ.any():                                                                                          # 草叶或胸鳍挡住的皮肤从两侧补。graft 为负时只取靠尾的一侧，避开头部的眼睛和鳃盖
    d = F['graft']; take = lambda s: sample(src, U(xx+s), V(real(xx+s, f))); left, right = take(d), take(-abs(d)); col = np.arange(bw)[None]; o = occ.astype(float); has = o.any(1); a0 = np.where(has, occ.argmax(1), 0)[:, None]; a1 = np.where(has, bw-occ[:, ::-1].argmax(1), 1)[:, None]; k = sm(0.05, 0.95, (col-a0)/np.maximum(a1-a0, 1))[..., None]; g = left*(1-k)+right*k
    g3 = lambda q, r: np.stack([gauss(q[..., i], r) for i in range(3)], -1); ok = ~morph(occ, 3); lo = np.swapaxes(fill(np.swapaxes(g3(np.where(ok[..., None], rgb, 0), 8)/np.maximum(gauss(ok.astype(float), 8), 1e-3)[..., None], 0, 1), ok.T, wrap=True), 0, 1); g = g*np.clip(g3(lo, 10)/np.maximum(g3(g, 10), 4e-3), 0.5, 2); m = np.clip(gauss(morph(occ, 4).astype(float), F.get('graftSoft', 2)), 0, 1)[..., None]; rgb = rgb*(1-m)+g*m
if name=='stiphodon': scales = rgb
gr = F.get('grade', {}); mx = rgb.max(-1); red = sm(1.25, 2.2, rgb[..., 0]/np.maximum(rgb[..., 1], 1e-3))*sm(0.02, 0.06, mx); rgb = rgb*(1+red[..., None]*(np.array(gr.get('red', [1, 1, 1]))-1)); bl = (rgb[..., 2]-rgb[..., 0])/(mx+1e-3); cool = sm(0.12, 0.4, bl)*(1-sm(0.70, 0.90, bl))*(1-np.clip(gauss(sm(0.70, 0.90, bl), 4)*3, 0, 1)); cool = np.maximum(cool, sm(0.80, 0.88, tz)*(1-red)*(1-sm(0.70, 0.90, bl))*sm(0.36, 0.30, xx))*gr.get('cool', 1); rgb = rgb*(1-cool[..., None])+cool[..., None]*lum(rgb)[..., None]*np.array(gr.get('back', [1, 1, 1])); rgb = rgb*gr.get('sat', 1)+lum(rgb)[..., None]*(1-gr.get('sat', 1))      # 白平衡偏蓝：背部还原成本来的橄榄灰，霓虹线不动；霓虹线边上那几个像素是蓝红过渡色，不算偏蓝的背（否则沿边描出一道橄榄褐线）
# 头部：照片的偏蓝环境光把头顶和吻部罩成了浅蓝，真鱼是深橄榄灰，只有眼前那条上颌骨是青的 → 按区域还原，明暗细节保留
dm, km = mouth(pos); g1 = lambda q, r: gauss(q, r)
if 'crown' in F:                                                                                       # 宝莲灯：环境光把头顶、吻部罩成浅蓝，按区域还原；照片色偏不大的鱼（神仙鱼）不写 crown，整段跳过
    g1 = lambda q, r: gauss(q, r); Lr = lum(rgb); fine_ = np.clip(Lr/np.maximum(g1(Lr, 14), 4e-3), 0.45, 1.5)[..., None]; dm, km = mouth(pos); crown = sample(region(F['crown'], 7), px, py); cy = sm(0.80, 0.93, (rgb[..., 2]-rgb[..., 0])/(rgb.max(-1)+1e-3))*sm(0.500, 0.480, xx)*sm(0.020, 0.010, pos[..., 2])*sm(-0.001, 0.002, dm)
    ex_, ez_ = (xx-e['x'])/e['r'], (pos[..., 2]-e['z'])/e['r']; crown = np.maximum(crown, sm(1.26, 1.12, np.hypot(ex_, ez_))*sm(-0.15, 0.35, ex_*0.6+ez_*0.8)*(1-cy))                  # 眼睑也是深色的，浅蓝只是环境光
    crown = np.maximum(crown, sm(0.472, 0.490, xx)*sm(-0.002, 0.004, dm)*(1-cy))[..., None]; jaw = (sm(0.452, 0.474, xx)*sm(0.004, -0.002, dm)*(1-cy))[..., None]; tone = np.array(gr['crown'])*(1-sm(0.455, 0.49, xx)[..., None])+np.array(gr['snout'])*sm(0.455, 0.49, xx)[..., None]
    rgb = rgb*(1-crown)+crown*tone*fine_; rgb = rgb*(1-jaw)+jaw*np.array(gr['jaw'])*fine_*(0.55+0.45*np.clip(g1(Lr, 14)/0.25, 0, 1.3))[..., None]
if 'ventralGain' in gr: rgb *= (1+(gr['ventralGain']-1)*sm(0.68, 0.08, tz)**2)[..., None]              # 还原原照投在下腹部的大面积阴影，保持鳞片纹理
if name=='pearl':
    # 珠点的上缘偏黄、下缘偏蓝。在亮点内合并邻域色度，逐点保留亮度和暗底。
    l0 = lum(rgb)
    lo = np.stack([gauss(rgb[..., i], 8) for i in range(3)], -1)
    weight = sm(0.05, 0.17, l0)*sm(0.015, 0.08, gauss(l0, 3)-gauss(l0, 17))*sm(0.345, 0.285, xx)
    rgb = rgb*(1-weight[..., None])+lo*(weight*l0/np.maximum(lum(lo), 0.002))[..., None]
lu = lum(rgb); rgb = rgb*np.where(sm(0.72, 0.80, tz)>0, np.minimum(1, (g1(lu, 22)*(2.6 if name=='pearl' else 1.18)+0.004)/np.maximum(lu, 1e-4)), 1)[..., None]                                    # 背脊上每片鳞的反光点被拉长成白道，压回去
if name=='stiphodon':
    # 俯视补图的胸鳍跨过项背外缘。两侧保留原片金鳞，按朝上程度去顶光，只有中线过渡到俯视。
    nape = sm(0.11, 0.225, xx)*sm(0.41, 0.365, xx)
    keep = nape*sm(0.55, 0.73, tz)
    cap = np.minimum(1, (g1(lu, 22)*1.45+0.004)/np.maximum(lu, 1e-4))
    rgb += keep[..., None]*(scales*(cap*(1-0.47*sm(0.55, 0.965, N[..., 2])))[..., None]-rgb)
# 背面与腹面：侧面照片在这里是擦着看的，改用正俯视 / 正仰视图投影（沿体轴按关键点对齐，横向按该处体宽对齐），转角处过渡，颜色跟侧面照片逐段对齐
def view(k, sgn):
    V_ = F['views'][k]; q = lin(np.asarray(Image.open(HERE/V_['file']).convert('RGB')).astype(np.float64)/255); h_, w_ = q.shape[:2]; kp = np.array(V_['x'], float); bg = np.median(q[:60, :60].reshape(-1, 3), 0); on = gauss((np.abs(q-bg).max(-1)>0.035).astype(float), 2)>0.5; rows = np.arange(h_)[:, None]; n_ = np.maximum(on.sum(0), 1)
    lo, hi = np.where(on, rows, h_).min(0), np.where(on, rows, -1).max(0); ux = np.arange(w_); good = (hi>lo) & ((ux<V_['eyes'][0]) | (ux>V_['eyes'][1])) & (ux>kp[0, 0]+3) & (ux<kp[-1, 0]+20); f1 = lambda a: gauss(np.interp(ux, ux[good], a[good])[None].repeat(9, 0), 12)[4]; mid_, hw = f1((lo+hi)/2), f1((hi-lo)/2)
    if name=='stiphodon' and k=='dorsal':   # 按胸鳍前后的真实躯干边界插值，排除张开的鳍
        good &= (ux<248) | (ux>488)
        mid_, hw = f1((lo+hi)/2), f1((hi-lo)/2)
    u_ = np.interp(-xx, -kp[:, 1], kp[:, 0]); s_ = np.clip(pos[..., 1]/np.maximum(np.interp(xx, xs[::-1], w[::-1]), 1e-4), -0.93, 0.93); o_ = np.stack([gauss(q[..., i], 0.8) for i in range(3)], -1); c_ = sample(o_, u_+0.5, np.interp(u_, ux, mid_)+sgn*s_*np.interp(u_, ux, hw)+0.5)
    nz = sgn*N[..., 2]; wt = sm(*V_['blend'], nz)*sm(kp[-1, 1]-0.005, kp[-1, 1]+0.03, xx)*sm(0.4975, 0.485, xx)*sm(*V_.get('side', [1.2, 1.1]), np.abs(s_)); band = ((nz>V_['blend'][0]-0.1) & (nz<V_['blend'][1])).astype(float)[..., None]; m1 = lambda a: np.stack([gauss(((a*band).sum(0)/np.maximum(band.sum(0), 1))[None, :, i].repeat(9, 0), 40)[4] for i in range(3)], -1)
    if 'coverage' in V_: wt *= np.interp(u_, *np.array(V_['coverage']).T)   # 按原图横坐标退让虚构的鳍、底色和遮挡
    if name=='stiphodon' and k=='dorsal': wt *= 1-nape*sm(0.18, 0.70, np.abs(s_))
    if V_.get('detailOnly'):
        # 高饱和鱼身只采补图的相对明暗，保留实拍色相与带纹。
        l = lum(c_)
        return rgb*np.clip(l/np.maximum(gauss(l, 46), 0.004), 0.52, 1.52)[..., None], wt[..., None]
    r_ = np.clip(m1(rgb)/np.maximum(m1(c_), 4e-3), 0.4, 2.2)[None]**(V_['match']*sm(1.0, V_['blend'][0], nz))[..., None]; return c_*r_*V_.get('gain', 1), wt[..., None]
for k, sgn in (('dorsal', 1), ('ventral', -1)):
    if k in F.get('views', {}): c_, wt = view(k, sgn); rgb = rgb*(1-wt)+c_*wt
if name=='angelfish':
    # 原片金色背鳞被统一的背部去色抹灰，侧面延续到背脊，向头尾两端渐变到既有俯视。
    guard = sm(1.55, 1.95, de2)
    edge = sm(0.68, 0.80, tz)*sm(-0.14, -0.08, xx)*sm(0.38, 0.30, xx)*guard
    sel = edge>0
    gold = sample(src, px[sel], py[sel])
    gold += sm(0.16, 0.055, lum(gold))[:,None]*(lum(gold)[:,None]-gold)
    rgb[sel] += edge[sel,None]*(gold-rgb[sel])
    # 只替换烙在体侧的静止胸鳍。往上偏取同一条鱼的鳞列，顺着两条黑带的斜度对齐，真鳍仍读原图。
    mask = sample(region([(454,758),(550,736),(704,703),(803,740),(765,887),(662,913),(528,840),(459,801)], 8), px, py)
    sel = mask>0
    flank = sample(src, px[sel]+22, 636+0.72*(py[sel]-800))
    # 暗带上的蓝色环境光会被当作虹彩，先去除色偏，并让邻近银鳞的色温接近遮挡区。
    tone = lum(flank)[:,None]
    flank += (0.54+0.46*sm(0.20, 0.065, tone))*(tone-flank)
    rgb[sel] += mask[sel,None]*(flank-rgb[sel])
    # 颏下朝前的窄面用横向位置取样，绕开原照下缘的绿背景及颏缘反光。
    jaw = V(pos[..., 2]); across = S*pos[..., 1]
    mask = guard*sm(650, 721, jaw)*sm(1015, 928, jaw)*sm(0.30, 0.355, xx)*sm(55, 28, np.abs(across))
    sel = mask>0
    cheek = np.interp(jaw[sel], [650, 740, 810, 850, 1015], [166, 205, 248, 302, 375])
    skin = sample(src, cheek+(0.55+0.65*sm(800, 855, jaw[sel]))*across[sel], jaw[sel])
    skin += sm(805, 847, jaw[sel,None])*0.62*(lum(skin)[:, None]-skin)
    rgb[sel] += mask[sel,None]*(skin-rgb[sel])
# 细部高度图（体长为单位）：嘴裂、唇、鼻孔、鳃膜下缘、泄殖孔
lip_ = km*bell(dm, 0.0055)
if M.get('fade'):                           # 原照上唇缘逐渐隐入面颊，仅减弱附加的刻线和暗色，保留几何嘴沟的范围
    km = km*sm(X(M['fade'][1]), X(M['fade'][0]), xx)*0.55
h = np.zeros((bh, bw)); dark = np.ones((bh, bw)); h += km*(-0.0016*bell(dm, 0.0012)+0.0005*bell(dm-0.0042, 0.0022)+0.0007*bell(dm+0.0046, 0.0026)); dark *= (1-0.82*km*bell(dm, 0.00115))*(1-0.45*km*bell(dm-0.003, 0.0042))*(1-0.62*km*bell(dm+0.0025, 0.0048))
for a, b, r_ in M.get('nostril', []): q = np.hypot(xx-X(a), (pos[..., 2]-Z(b))*1.25)/r_; h += -0.0020*bell(q, 0.75)+0.0007*bell(q-1.35, 0.45); dark *= 1-0.72*bell(q, 0.78)
low_ = sm(-0.15, -0.5, N[..., 2]); ay = np.abs(pos[..., 1]); i0, i1 = M['isthmus']
if M.get('isthmusWidth'):                    # 宽头鱼的鳃峡按实测半宽向后弯，鳃膜在侧面柔和收尾
    q = ay/M['isthmusWidth']
    di = (xx-i1+(i1-i0)*q*q)*0.7
    low_ = low_*sm(1.07, 0.82, q)
else: di = (xx-(i1-(i1-i0)*np.clip(ay/0.036, 0, 1.3)))*0.7
h += low_*(0.35 if 'ventral' in F.get('views', {}) else 1)*(-0.0012*bell(di, 0.0013)+0.0007*bell(di-0.004, 0.003)); dark *= 1-(0 if 'ventral' in F.get('views', {}) else 0.45)*low_*bell(di, 0.0013); v_ = np.hypot((xx-M['vent'])/0.0075, ay/0.0032); h += low_*(0.0008*bell(v_, 1.3)-0.0016*bell(v_, 0.5)); dark *= 1-0.45*low_*bell(v_, 0.55)
rgb = rgb*dark[..., None]
out = dict(body_h=h.astype(np.float32), body_lip=lip_.astype(np.float32), body_rgb=enc(np.clip(rgb, 0, 1)).astype(np.float32), body_nrm=N.astype(np.float32), body_hit=np.ones((bh, bw), bool), body_pos=pos, body_N=N, gi=gi, gj=gj, cs=cs, ct=ct, Ng=Ng, Ps=Ps); rects = dict(body=[bw, bh]); planes = {}

# ================ 鳍 ================
def loop(poly, n=14):
    """鳍的轮廓：过点的闭合光滑曲线（Catmull-Rom），不留折角"""
    p = np.array(poly, float); t = (np.arange(n)/n)[:, None]; q = [0.5*(2*b+(c-a)*t+(2*a-5*b+4*c-d)*t**2+(3*b-a-3*c+d)*t**3) for a, b, c, d in zip(np.roll(p, 1, 0), p, np.roll(p, -1, 0), np.roll(p, -2, 0))]; return np.concatenate(q)
def membrane(k, pl, u, v, mask, root=0):
    """半透明的鳍后面是虚掉的水草：鳍条是细亮线，只在高频里，逐根描出来（rays.py）。带色素的根部偏红，直接取照片颜色，也顺着鳍条散开"""
    c = sample(photo, u, v); ray, ang = fin(k, lum(c), mask, pl, mask.shape[::-1], C, P)
    r = sm(1.10, 1.9, gauss(c[..., 0], 2)/np.maximum(gauss(c[..., 1], 2), 1e-3)); r = grain(gauss(r, 1.5), ang, 26); r = np.clip(r*(0.75+0.5*ray), 0, 1)*sm(0.04, 0.30, r); r = np.maximum(r, root)
    if k.rstrip('LR') in F.get('finNoRed', {}): r = r*(1-F['finNoRed'][k.rstrip('LR')])                                  # finNoRed：这片鳍本来没有红色素，偏红的是照片里鳍后面的别的东西（神仙鱼尾鳍后面那条黄神仙）
    if k.rstrip('LR') in F.get('finDark', {}):                                                       # 神仙鱼：竖带一直通到背鳍、臀鳍上，色素是黑的不是红的 → 比本片鳍的中位亮度暗的地方按色素取照片颜色
        L_ = gauss(lum(c), 2); md = np.median(L_[mask>0.5]) if (mask>0.5).any() else 1; r = np.maximum(r, sm(0.15, 0.6, 1-L_/max(md, 1e-4))*F['finDark'][k.rstrip('LR')])
    if k.rstrip('LR') in F.get('finInk', {}):                                                        # finInk {鳍: [lo, hi]}（默认没有）：大半片鳍都是黑色素的（熊猫鼠背鳍），按中位比就比不出来 → 按绝对亮度（线性）取：暗于 lo 的算满色素，亮于 hi 的不算
        lo_, hi_ = F['finInk'][k.rstrip('LR')]; r = np.maximum(r, sm(hi_, lo_, gauss(lum(c), 3)))
    if k.rstrip('LR') in F.get('finLight', {}):                                                      # finLight（红鼻剪刀尾鳍的白斑）：比本片鳍的中位亮出一倍以上的色块也是色素，按色素取照片颜色；膜上的鳍条反光只亮几成，不算
        L_ = gauss(lum(c), 3); md = np.median(L_[mask>0.5]) if (mask>0.5).any() else 1; r = np.maximum(r, sm(0.8, 2.0, L_/max(md, 1e-4)-1)*F['finLight'][k.rstrip('LR')])
    if k.rstrip('LR') in F.get('finPhoto', {}): r = np.maximum(r, F['finPhoto'][k.rstrip('LR')]*mask)                      # finPhoto（神仙鱼）：鳍膜本身不透、带灰银色和黑带，照片里的鳍色就是鳍自己的颜色，按这个比例整片取照片色
    c = grain(c, ang, 4); red_ = np.array(gr.get('red', [1, 1, 1]), float); c = c*(1+r[..., None]*(np.array(gr.get('root', red_))*(1-np.asarray(root)[..., None])+red_*np.asarray(root)[..., None]-1)); c = c*gr.get('sat', 1)+lum(c)[..., None]*(1-gr.get('sat', 1)); grey = (0.10+0.26*ray)[..., None]*np.array([1.0, 1.0, 0.94])
    if k.rstrip('LR') in F.get('finNoBlue', {}): bx = sm(0.01, 0.05, c[..., 2]-np.maximum(c[..., 0], c[..., 1]))[..., None]*F['finNoBlue'][k.rstrip('LR')]; c = c*(1-bx)+lum(c)[..., None]*bx      # finNoBlue：鳍缝里透出来的蓝色背景（神仙鱼尾柄上缘）压成灰
    return (grey*(1-r[..., None])+np.clip(c, 0, 1)*r[..., None]).astype(np.float32), ray, r
def plane(k, lo, hi, o, a, b, n, poly):
    fw, fh = (np.ceil((np.array(hi)-lo)*ppl/4)*4).astype(int); A, B = np.meshgrid(lo[0]+(np.arange(fw)+0.5)/fw*(hi[0]-lo[0]), hi[1]-(np.arange(fh)+0.5)/fh*(hi[1]-lo[1])); a, b = np.array(a, float), np.array(b, float); base = np.array(o, float)+A[..., None]*a+B[..., None]*b; m = region(loop(poly), 1.0); return int(fw), int(fh), A, B, base, m
for k, poly in F['fins'].items():
    if k in ('pelvic', 'pectoral'): continue
    q = np.array([(X(a), Z(b)) for a, b in poly]); lo, hi = q.min(0)-0.006, q.max(0)+0.006
    if k=='caudal': hi[0] = x0+0.03
    fw, fh, A, B, base, m = plane(k, lo, hi, [0, 0, 0], [1, 0, 0], [0, 0, 1], None, poly); u, v = U(A), V(B); hit = sample(m, u, v)>0.5; c, ray, r = membrane(k, dict(lo=lo, hi=hi), u, v, hit, sm(0.036, 0.004, x0-A) if k=='caudal' else 0)
    if k=='caudal': c_ = np.interp(A, xs[::-1], mid[::-1]); h_ = np.interp(A, xs[::-1], half[::-1]); hit = np.where(A<x0+0.004, hit, np.abs(B-c_)<h_*0.92); raw = np.clip(sample(photo, u, v)*(np.array(gr.get('red', [1, 1, 1]))), 0, 1); raw = (lambda bx: raw*(1-bx)+lum(raw)[..., None]*bx)(sm(0.01, 0.05, raw[..., 2]-np.maximum(raw[..., 0], raw[..., 1]))[..., None]*F.get('finNoBlue', {}).get('caudal', 0)); out |= {f'caudal_src{i}':enc(raw).astype(np.float32) for i in (0, 1)}          # 伸进尾柄里的一截比尾柄窄，不露边
    out |= {f'{k}_hit':hit, f'{k}_rgb0':c, f'{k}_rgb1':c, f'{k}_ray':ray, f'{k}_pig':r, f'{k}_th':np.where(hit, 1e-4, 0), f'{k}_mid':0*A, f'{k}_base':base}; rects[k] = [fw, fh]; planes[k] = dict(o=[0, 0, 0], a=[1, 0, 0], b=[0, 0, 1], n=[0, -1, 0], lo=lo.tolist(), hi=hi.tolist())
for k in ('pelvic', 'pectoral'):                                                                       # 偶鳍：照片里只看得见一侧，左右共用；胸鳍贴着身子看不清，用腹鳍的鳍条
    G = F['fins'][k]
    if 'filament' in G:
        # 珍珠马甲腹鳍的长触丝。逐段记录中心和半径，避开斜穿细丝的鳍膜和水体。
        strand = np.array(G['filament'], float)
        uv, radius = strand[:, :2], strand[:, 2]
        axis = unit(uv[-1]-uv[0])
        along = (uv-uv[0])@axis/S
        height = (uv-uv[0])@np.array([axis[1], -axis[0]])/S
        fw, fh = int(4*np.ceil(along[-1]*ppl/4)), 32
        d = (np.arange(fw)+.5)/fw*along[-1]
        u, v, rad = (np.interp(d, along, a) for a in strand.T)
        phi = (np.arange(fh)[:, None]+.5)/fh*2*np.pi
        color = sample(photo, np.broadcast_to(u, (fh, fw)), v+.72*rad*np.sin(phi)).astype('f4')
        radius = radius/np.hypot(1, np.gradient(uv[:, 1], uv[:, 0]))/S
        for side in ('L', 'R'):
            key = k+side
            out[key+'_rgb0'] = color
            rects[key] = [fw, fh]
            planes[key] = dict(at=G['at'], filament=np.stack([along, height, radius], 1).tolist())
        continue
    poly = F['fins']['pelvic']['poly'] if 'poly' not in G else G['poly']; R0 = F['fins']['pelvic'] if 'poly' not in G else G; r0, r1 = np.array(R0['root'], float), np.array(R0['tip'], float); ax = (r1-r0)/np.linalg.norm(r1-r0); by = np.array([-ax[1], ax[0]]); by = by if by[1]<0 else -by; kx, ky = G.get('scale', [1, 1]); q = (np.array(poly)-r0); la, lb = q@ax/S*kx, q@by/S*ky; lo, hi = np.array([la.min()-0.004, lb.min()-0.006]), np.array([la.max()+0.006, lb.max()+0.006])
    for s, side in ((1, 'L'), (-1, 'R')):
        o = [G['at'][0], s*0.03, G['at'][1]]; fw, fh, A, B, base, m = plane(k, lo, hi, o, [-1, 0, 0], [0, 0, 1], None, poly); u, v = r0[0]+(A/kx*ax[0]+B/ky*by[0])*S, r0[1]+(A/kx*ax[1]+B/ky*by[1])*S; hit = sample(m, u, v)>0.5; c, ray, r = membrane(k+side, dict(lo=lo, hi=hi), u, v, hit); n_ = f'{k}{side}'
        out |= {f'{n_}_hit':hit, f'{n_}_rgb0':c, f'{n_}_rgb1':c, f'{n_}_ray':ray, f'{n_}_pig':r, f'{n_}_th':np.where(hit, 1e-4, 0), f'{n_}_mid':0*A, f'{n_}_base':base}; rects[n_] = [fw, fh]; planes[n_] = dict(o=o, a=[-1, 0, 0], b=[0, 0, 1], n=[0, 1, 0], lo=lo.tolist(), hi=hi.tolist())
# ================ 眼 ================
n = 256; r = e['r']*1.5; A, B = np.meshgrid((np.arange(n)+0.5)/n*2-1, 1-(np.arange(n)+0.5)/n*2); eye = enc(sample(photo, U(e['x']+A*r), V(e['z']+B*r))).astype(np.float32); out |= dict(eyeL_rgb=eye, eyeR_rgb=eye)
np.savez(work/'shape.npz', P=P, hole=np.zeros((NS, NT), bool)); np.savez(work/'bake.npz', **out); (work/'bake.json').write_text(json.dumps(dict(rects=rects, planes=planes, ppl=ppl), indent=1), 'utf8')
print('躯干贴图', bw, bh, '照片每体长', round(S), '像素；体高', round(float((top-bot).max()), 3), '体宽', round(float(w.max()*2), 3), {k:v for k, v in rects.items() if k!='body'})
