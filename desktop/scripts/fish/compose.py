"""第三步（普通 Python，numpy + Pillow）：合成图集与网格，写成桌面版资产 public/assets/models/fish_<鱼种>/。 python -X utf8 compose.py <鱼种>
贴图：alb.webp = 颜色 + 不透明度（鳍膜半透明）；nor.jpg = 切线空间法线（v 朝下）；orm.jpg = 厚度 / 粗糙度 / 银色反光层
网格属性沿用照片鱼的顶点步态：_FIN（部位, 权重, 收拢角）、_PIV 枢轴、_DETAIL（鳃盖外掀, 鳃缝, 鳞, 0）、_EYE 眼球局部坐标"""
import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image
from concurrent.futures import ThreadPoolExecutor
from common import HERE, OUT, TMP, argv, blur, cfg, enc, fill, gauss, grain, lin, lum, morph, sample
from rays import fin
from reshape import reshape, scales
from finish import back_rim, finish, tip_matte, face

name = argv()[0]; C = cfg(name); work = TMP/name; S = np.load(work/'shape.npz'); K = dict(np.load(work/'bake.npz')); J = json.loads((work/'bake.json').read_text('utf8')); ppl = J['ppl']; G = 32; AW = C.get('atlas', 2432)
sm = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a+1e-12), 0, 1)); unit = lambda v: v/(np.linalg.norm(v, axis=-1, keepdims=True)+1e-12)
wrapfill = lambda a, ok: np.swapaxes(fill(np.swapaxes(a, 0, 1), ok.T, wrap=True), 0, 1)            # 贴图的纵向绕身一圈
sc_ = float(S['sc']) if 'sc' in S else 1.0                                                     # 雌剑尾剪掉剑以后坐标放大了 1/0.725：下面按全长写死的长度阈值跟着放大（没写 crop 的鱼是 1，行为不变）
tiles = {}                                                                                          # 名字 → (rgb 线性, 不透明度, 法线 ts, 厚度, 粗糙度, 反光)


slice_ = '--slice' in argv()
if slice_:
    if name not in ('cardinal','clown','angelfish'): raise ValueError(name)
    C.update(mesh=[128,64] if name=='cardinal' else [156,80], veil={}, finCell=0.009)
    if name=='cardinal': C.update(tailEven=1,tailSkin=0.016,tailBlush=0.32)
    OUT = OUT/'slice'


def ts(h, k):
    """高度图（像素为单位）→ 切线空间法线，v 朝下"""
    dy, dx = np.gradient(h*k); return unit(np.stack([-dx, -dy, np.ones_like(h)], -1))
def despeck(c, sig, k, floor):
    """湿标本上的针尖高光：亮度不得超过周围的 k 倍"""
    l = lum(c); top = gauss(l, sig)*k+floor; return c*np.minimum(1, top/np.maximum(l, 1e-6))[..., None]


def veil(k, a, pig):
    """veil {鳍: [膜, 色素]}：鳍膜和色素把背景散射掉的比例，与原覆盖率按独立两层叠加。真鳍透光却看不清后面的轮廓，只靠 film 会露出珊瑚、水草的硬边。透进来的光由厚度通道另算，逆光照样亮。
    封顶 0.94：着色器把 0.98 以上当实体，再高就不按鳍膜处理了"""
    v = C.get('veil'); v = v and v.get(k.rstrip('LR'), v.get('all'))
    return a if not v else np.clip(1-(1-a)*(1-v[0])*(1-v[1]*sm(0.05, 0.6, pig)), 0, np.maximum(a, 0.94))


def fin_tile(k):
    h0 = K[f'{k}_hit']
    if f'{k}_ray' in K:                                                                               # 照片路线：鳍条与色素已经分好
        pig_thick = C.get('finPigThick', {}).get(k.rstrip('LR'), C.get('pigThick', 0.95))    # 蓝吊的背臀鳍有黑缘，不能沿用黄尾薄膜的权重
        c, ray, pig, th = K[f'{k}_rgb0'].astype(float), K[f'{k}_ray'], K[f'{k}_pig'], K[f'{k}_th']; a = np.clip(C.get('film', 0.16)+C.get('rayAlpha', 0.5)*ray+0.75*pig, 0, 0.97)*(1-0.5*C.get('pale', {}).get(k.rstrip('LR'), 0)); a = veil(k, a, pig); return c, a, sm(0.35, 0.75, gauss(h0.astype(float), 1.0)), ts(gauss(ray, 1.0), C.get('rayBump', 1.9)), np.clip(0.10+0.5*ray+pig_thick*pig, 0, 1), 0.46-0.12*ray, h0, th          # pigThick：色素记进鳍厚度的比重（默认 0.95 不变）；整片鳍都带红色素的鱼（唐鱼背鳍）厚度通道被色素压满，鳍条的峰看不出来
    best = C.get('finSide', {}).get(k); c = [lin(np.clip(K[f'{k}_rgb{i}'], 0, 1)) for i in (0, 1)]; c = c[best] if best is not None else c[int(lum(c[1])[h0].mean()>lum(c[0])[h0].mean()*1.15)]; l = lum(c); ok = morph(h0, 2, False)
    for _ in range(60):                                                                             # 边缘一圈是扫描背景的纯黑：从外往里剥，剥到有颜色为止
        rim = ok & ~morph(ok, 1, False); cut = rim & (l<C.get('void', 0.0055));
        if not cut.any(): break
        ok &= ~cut
    good = morph(ok, 3, False); ok = morph(morph(ok, 5, False), 5); lab = keep_big(ok); ok = lab; ok = ~keep_big(~ok) if (~ok).any() else ok; ok &= morph(h0, 1, False) | morph(ok, 2, False); m = int(C.get('mend', 0.010)*ppl); ok = np.pad(ok, m+2); ok = morph(morph(ok, m), m, False)[m+2:-m-2, m+2:-m-2] | ok[m+2:-m-2, m+2:-m-2]     # 鳍缘的豁口补平
    bw_ = C.get('borrow', {}).get(k, {})
    if bw_.get('fillVoid'): l0_ = lum(c); good &= ~(l0_<bw_['fillVoid']*np.median(l0_[good & ok]))          # 借来的鳍按长宽重排时把原件鳍缘外的黑底也拉了进来，成了鳍面上的暗洞：比中位暗这么多倍的当空洞，由四周补
    c = fill(c, good & ok); c = despeck(c, 5, 1.9, 0.01)
    if bw_.get('flat'): c = blur(c, bw_['flat'], 1)          # 借来的鳍按长宽重排后，原件的鳍条被拉成横穿的竖纹，和 rays 描的鳍条交成格子：只沿根→梢（贴图横向）抹（一维高斯，像素），横穿的竖纹没了，顺着鳍条走的明暗留着
    th = fill(K[f'{k}_th'], ok); ray, ang = fin(k, lum(c), ok, J['planes'][k], J['rects'][k], C, K['Ps']); c = grain(c, ang, 3); l = lum(c)          # 湿标本鳍上的麻点是反光，顺着鳍条抹掉
    if C.get('finGlare'):                                                                           # 标本鳍上的大块发白（叶尖干了、反光）：比周围、也比整片鳍的中位亮出一截又不带颜色的地方，亮度压回去，色相不动；不然后面按亮度给的不透明度会把它变成一块白膜
        of_ = ok.astype(float); lb = np.minimum(gauss(l*of_, 40)/np.maximum(gauss(of_, 40), 1e-3), np.median(l[ok])*C['finGlare']); gw = sm(C['finGlare'], C['finGlare']+0.35, gauss(l, 3)/np.maximum(lb, 1e-3))*(1-sm(0.15, 0.35, (c.max(-1)-c.min(-1))/(c.max(-1)+2e-3)))*ok; c = c*(1+gw*(lb/np.maximum(l, 1e-3)-1))[..., None]; l = lum(c)
    s = np.clip((c.max(-1)-c.min(-1))/(c.max(-1)+2e-3), 0, 1); meat = sm(0.006, 0.013, gauss(th, 2))*(sm(C['meatFrom'], C['meatFrom']+0.2, np.arange(l.shape[1])/l.shape[1])[None] if 'meatFrom' in C else 1) if k=='caudal' else 0*l; a = np.clip(C.get('film', 0.34)+0.34*ray+0.30*sm(0.25, 0.7, gauss(s, 3))+0.9*sm(0.05, 0.30, gauss(l, 3)), 0, 0.97); a = a+(1-a)*meat     # 膜薄而透，鳍条与色素处更实；尾根的肉才算厚（meatFrom：叶尖在标本里卷起来量着也厚，不算）
    pale = C.get('pale', {}).get(k.rstrip('LR'), 0)
    c = np.clip(c/np.maximum(a, C.get('unmul', 0.3))[..., None], 0.004, 0.72); c = c*(1-pale)          # 扫描色是“膜色 × 不透明度”，除回膜色；下限越高，薄膜处提得越少（不发白）
    c = c+pale*lum(c)[..., None]*np.array([0.62, 0.64, 0.60]); a = a*(1-0.5*pale); n = ts(gauss(ray, 1.0), C.get('rayBump', 1.9)); edge = gauss(ok.astype(float), 1.0); cov = sm(0.35, 0.75, edge); thick = np.clip(0.12+0.5*ray+meat, 0, 1)
    return c, a, cov, n, thick, np.clip(0.46-0.12*ray, 0.2, 0.6), ok, th
def keep_big(m):
    """最大的连通块（4 邻接，标签传播）"""
    h, w = m.shape; lab = np.where(m, np.arange(h*w).reshape(h, w)+1, 0)
    for _ in range(6000):
        p = np.pad(lab, 1); q = np.maximum.reduce([p[1:-1, 1:-1], p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]])*m
        for ax in (0, 1):                                                                           # 沿行列一次冲到底，收敛快得多
            for rev in (0, 1):
                z = np.flip(q, ax) if rev else q; z = np.moveaxis(z, ax, 0).copy()
                for i in range(1, len(z)): z[i] = np.where(z[i]>0, np.maximum(z[i], z[i-1]), 0)
                z = np.moveaxis(z, 0, ax); q = np.flip(z, ax) if rev else z
        if (q==lab).all(): break
        lab = q
    ids, n = np.unique(lab[lab>0], return_counts=True); return lab==ids[n.argmax()] if len(ids) else m
bg = ThreadPoolExecutor(4); fin_job = {k: bg.submit(fin_tile, k) for k, pl in J['planes'].items() if 'filament' not in pl}                  # 各鳍的贴图互不相干，也不依赖躯干：先在后台算着

# ================ 躯干 ================
P, Ng = K['Ps'], K['Ng']; ns, nt = P.shape[:2]; cs, ct, gi, gj = (K[k] for k in ('cs', 'ct', 'gi', 'gj')); bh, bw = K['body_hit'].shape; pos, N = K['body_pos'].astype('f4'), unit(K['body_N']).astype('f4')
ok = morph(K['body_hit'], 4, False); rgb = lin(np.clip(K['body_rgb'], 0, 1)); eyes = {s: {**C['eye'], **C['eye'].get(s, {})} for s in 'LR'}; iris = {}
for s, e in eyes.items():                                                                           # 眼圈：射线在塌陷处取不准，改用正侧面那张
    im = lin(np.clip(K[f'eye{s}_rgb'], 0, 1)); n = len(im); r = C['eye']['r']*1.5; m = (np.hypot(pos[..., 0]-e['x'], pos[..., 2]-e['z'])<1.5*e['r']) & ((pos[..., 1]>0)==(s=='L')); a, b = (np.flatnonzero(m.any(i)) for i in (1, 0)); at = np.s_[a[0]:a[-1]+1, b[0]:b[-1]+1]; m, q = m[at], pos[at].astype(float); d = np.hypot(q[..., 0]-e['x'], q[..., 2]-e['z'])/e['r']; u = ((q[..., 0]-C['eye']['x'])/r+1)/2*n; v = (1-(q[..., 2]-C['eye']['z'])/r)/2*n
    inside = m & (u>1) & (u<n-1) & (v>1) & (v<n-1); w = sm(1.5, 1.3, d)*inside; col = rgb[at] if 'photo' in C else sample(im, u, v); ring = sm(0.93, 1.0, d); rgb[at] = rgb[at]*(1-w[..., None])+w[..., None]*(col*ring[..., None]+0.012*(1-ring[..., None])); ok[at] |= inside & (d<1.45)
    a, b = np.meshgrid((np.arange(256)+0.5)/128-1, 1-(np.arange(256)+0.5)/128); q = e['r']*1.12; iris[s] = sample(im, ((e['x']+a*q-C['eye']['x'])/r+1)/2*n, (1-(e['z']+b*q-C['eye']['z'])/r)/2*n)
clone = np.zeros((bh, bw)); src = np.zeros((bh, bw, 2))
for x_, z_, rx_, rz_, dx_, dz_ in C.get('patch', []):                                                # 鳃口露出的血块、伤口：颜色由四周补，鳞片细节从旁边 (dx, dz) 处借
    w = sm(1.25, 0.85, np.hypot((pos[..., 0]-x_)/rx_, (pos[..., 2]-z_)/rz_)); ok &= w<0.02; src = np.where((w>clone)[..., None], [dx_, dz_], src); clone = np.maximum(clone, w)
_j, _i = np.meshgrid(gi, gj); gap = sample(np.concatenate([S['hole'], S['hole'][:, :1]], 1).astype(float)[..., None], _i+0.5, _j+0.5)[..., 0]; gap = np.maximum(gap, morph(morph(~K['body_hit'], 6, False), 6)*(np.abs(N[..., 2])>0.6)); gap = gap*np.min([sm(1.40, 1.55, np.hypot(pos[..., 0]-e['x'], pos[..., 2]-e['z'])/e['r']) for e in eyes.values()], 0)          # 眼窝也记成了口子，但眼圈的皮上面已经从正侧面取到，不能再补一遍
gm = morph(gap>0.08, int(C.get('gapGrow', 0.006)*ppl)); ok &= ~gm; gapS = gauss(gm.astype(float), 4)          # 切掉鳍留下的口子（网格上记了的，加上背、腹中线附近射线大片落空的）：断面和它边上翘起的一圈都不能用，由两侧的皮补
rgb = wrapfill(rgb, ok)
if clone.any():                                                                                     # borrowSig：借细节时“细节”的尺度（高斯半径，像素），默认 14 只借鳞缘；斑驳大的鱼（青鳉）要放大，不然补出来是一块光板
    side = np.where(pos[..., 1]>0, 1, -1); dv = side*(1 if pos[int(bh*0.25), bw//2, 2]>pos[int(bh*0.22), bw//2, 2] else -1); jj, ii = np.meshgrid(np.arange(bw), np.arange(bh)); hf = rgb/np.maximum(np.stack([gauss(rgb[..., i], C.get('borrowSig', 14)) for i in range(3)], -1), 1e-3); rgb = rgb*(1+clone[..., None]*(np.clip(sample(hf, jj-src[..., 0]*ppl+0.5, ii+src[..., 1]*ppl*dv+0.5), 0.4, 2)-1))
if gm.any():                                                                                        # 补出来的皮没有细节：鳞片与色素点从旁边借（往离中线远的一侧取），背脊中线比两侧深
    _c = np.arange(bh)[:, None]+0.5; mid_ = bh/2; sh = np.where(_c<mid_, -1, 1)*np.where(N[..., 2]>0, 1, -1)*0.030*ppl; hf = rgb/np.maximum(np.stack([gauss(rgb[..., i], C.get('borrowSig', 14)) for i in range(3)], -1), 1e-3); hf = np.clip(sample(hf, np.broadcast_to(np.arange(bw)[None]+0.5, (bh, bw)), np.broadcast_to(_c+sh, (bh, bw))), 0.4, 2); up_ = sm(0.2, 0.5, N[..., 2]); rgb = rgb*(1+gapS[..., None]*(hf*(1-0.30*up_[..., None])-1))
rgb = despeck(rgb, 7, C.get('spark', 1.55), 0.012)
if C.get('recolor'): from recolor import apply as _recolor; rgb = _recolor(C, rgb, pos, N, ok)          # S′ 路线：花色换成目标种的照片（recolor.py），没写就不动
# 左右打光不均：低频亮度取两侧的几何平均（贴图纵向就是左右镜像）
low = np.stack([gauss(np.log(np.maximum(lum(rgb), 1e-3)), 90)]*1)[0]; flip = np.interp(ct[-1]-(np.arange(bh)+0.5)/bh*ct[-1], (np.arange(bh)+0.5)/bh*ct[-1], np.arange(bh)); f0 = np.clip(flip.round().astype(int), 0, bh-1); rgb = rgb*np.exp((low[f0]-low)*0.5)[..., None]
rgb *= C.get('gain', 1.0)
if C.get('shadowFloor'):                                                                            # 暗色条带先按原始明暗比例补中性光，避免软下限压平鳞纹
    darkL = lum(rgb)
    rgb += (darkL*np.maximum(0, C['shadowFloor']/np.maximum(gauss(darkL, 7), 0.004)-1))[..., None]
if name=='gold':
    from coats import crown
    # 先把原片色斑接到头顶，再由当地表面方向算粗糙度、银层和切线法线。
    row, u, v, mask = crown(pos)
    rgb[row] += (sample(rgb, u, v)-rgb[row])*mask[..., None]
rgb = face(C, rgb, pos, ppl)
if C.get('scaleFill'): rgb = scales(rgb, pos, ppl, *C['scaleFill'])          # scaleFill [一片鳞露出的长, 深浅, 尾端 x, 头端 x]
L = lum(rgb); kn = C.get('knee', 0.42); cap_ = lambda v: np.where(v>kn, kn+0.20*np.tanh((v-kn)/0.20), v)          # 亮部收进 0.6 以内：银鳞的亮来自反光，不来自白底色
scaly = C.get('scaly', 0 if 'photo' in C else 1.0)                                                    # 体侧鳞列：只压大块亮度，鳞片级的明暗留着再加强一点（标本是在柔光棚里拍的，反差比水里低）。逐像素封顶会把它们一起压平
if scaly: lo_ = np.maximum(gauss(L, 18), 1e-3); fl_ = sm(0.16, 0.40, lo_); rgb = rgb*(np.minimum(cap_(lo_)*(1-0.10*fl_)*np.clip(L/lo_, 0.3, 1.5)**(1+scaly*fl_), 0.66)/np.maximum(L, 1e-6))[..., None]
else: rgb = rgb*(cap_(L)/np.maximum(L, 1e-6))[..., None]
L = lum(rgb)
mx, mn = rgb.max(-1), rgb.min(-1); sat = (mx-mn)/(mx+1e-3); Ls = gauss(L, 10); blue = np.clip((rgb[..., 2]-rgb[..., 0])/(mx+1e-3), 0, 1); ss = gauss(blue, 8)
guan = np.clip(sm(0.06, 0.45, Ls)*0.72+sm(0.02, 0.25, ss)*C.get('blueGuan', 0.5), 0.05, 0.95)*(1-0.75*sm(0.35, 0.8, gauss(sat, 8))*(1-sm(0.02, 0.25, ss)))      # 银色反光层：亮而不红的地方，加上蓝绿虹彩斑（blueGuan：蓝斑记进反光层的比重，默认 0.5 不变；三角灯的黑三角斑边上泛蓝，整块按反光层算会渲成青灰色，实为丝绒黑）
if C.get('neon'):                                                                                     # 霓虹线：虹彩细胞里成叠的鸟嘌呤片，底下垫着黑色素。反光层打满，本身的颜色就是反射色
    nm = sm(0.80, 0.94, np.clip((rgb[..., 2]-rgb[..., 0])/(mx+1e-3), 0, 1))*sm(0.04, 0.16, L/np.maximum(Ls, 1e-3)*0.2); nm = gauss(nm, 1.5)*sm(0.25, 0.45, gauss(nm, 10))*(1-sm(0.35, 0.65, N[..., 2])*sm(0.36, 0.40, pos[..., 0]));          # 头顶不长霓虹线
    sg = C.get('neonSmooth', 0)
    if sg:                                                                                          # 霓虹线的边按大尺度走：逐像素阈值会被边上的色素点咬出锯齿（反光层边缘一圈起皮）。线内的亮斑按中等尺度压平，留下细的闪点
        nm = sm(0.3, 0.7, gauss(nm, sg))*(0.8+0.2*np.clip(nm, 0, 1)); fl_ = np.clip(gauss(L, 4*sg)/np.maximum(gauss(L, sg), 1e-3), 0.6, 1.4)**C.get('neonFlat', 0.6); rgb = rgb*(1+nm*(fl_-1))[..., None]
    nm = nm*(1-0.45*sm(0.452, 0.462, pos[..., 0]))*(1-(K['body_lip'] if 'body_lip' in K else 0)); guan = np.minimum(guan, 0.22)*(1-nm)+nm; guan = guan*(1-0.8*(K['body_lip'] if 'body_lip' in K else 0))
if scaly: guan = guan*np.clip(L/np.maximum(Ls, 1e-3), 0.15, 1.3)**C.get('silverGrain', 1.5)          # 反光片长在鳞片中间，鳞缘与囊袋处被黑色素盖着：银光跟着鳞片的明暗走，否则是一层均匀的亮把鳞纹冲淡
# hpCut（照片路线）：色块边（蓝带上下沿）的亮度台阶不当成起伏，只留鳞片、色素点那一级
polish = 0.16 if scaly else 0.10
hp = L/np.maximum(gauss(L, 9), 1e-3)-1; hp = np.clip(gauss(hp, 1.0), -0.6, 0.6); hp = hp-gauss(hp, C['hpCut']) if C.get('hpCut') else hp; rough = np.clip(C.get('roughBase', 0.40)-polish*guan-0.10*hp, 0.2, 0.6)
back = sm(0.45, 0.85, N[..., 2]); guan = guan*(1-0.85*back)*(1-0.8*sm(0.36, 0.39, pos[..., 0])*sm(0.05, 0.35, N[..., 2])); rough = rough+0.12*back; guan = guan*(1-0.8*sm(0.02, 0.2, gauss(gap, 6))); rgb = rgb*(1-0.42*back)[..., None]
if name=='angelfish':                         # 扁高体形的背缘很窄，银光从侧鳞过渡到朝上的粗糙鳞面
    arch = sm(0.058, 0.165, pos[..., 2])*sm(0.09, 0.33, N[..., 2])*sm(0.37, 0.27, pos[..., 0])
    guan *= 1-0.94*arch
    rough += (0.78-rough)*arch
    rgb *= (1-0.62*arch*sm(0.22, 0.60, N[..., 2]))[...,None]
rgb, guan = back_rim(C, rgb, guan, pos, N, ppl)
if C.get('backMatte'):                        # 背脊朝天的一条只受掠射光，镜面一亮就从斜下方看成一条白带：收掉银光，做粗
    bm_ = C['backMatte']*sm(0.12, 0.60, N[..., 2]); guan = guan*(1-0.94*bm_); rough = rough+(0.78-rough)*bm_
under = sm(-0.25, -0.75, N[..., 2]); rgb = rgb*(1-C.get('under', 0.30)*under)[..., None]; guan = guan*(1-0.55*under)                    # 腹面朝下，真鱼的腹部反照率在 0.5 上下，留出余量才看得见鳞
gc = np.array(C['gillEdge']); dg = (pos[..., 0]-np.interp(pos[..., 2], gc[:, 1], gc[:, 0]))/0.0035; gz = np.exp(-0.5*dg**2)*sm(gc[0, 1], gc[0, 1]+0.03, pos[..., 2])*sm(gc[-1, 1], gc[-1, 1]-0.03, pos[..., 2])*sm(0.3, 0.7, np.abs(N[..., 1])); rgb = rgb*(1-0.42*gz)[..., None]; guan = guan*(1-0.6*gz)      # 鳃盖后缘：沿弧线的一道细沟
# 法线：几何法线相对光滑曲面，再叠加颜色图推出的鳞缘细起伏
wr = np.concatenate([P, P[:, :1]], 1); I, JJ = np.meshgrid(gi, gj); grid = lambda A: sample(np.concatenate([A, A[:, :1]], 1), JJ+0.5, I+0.5); dS = np.gradient(P, axis=0); dT = np.gradient(np.concatenate([P[:, -2:], P, P[:, :2]], 1), axis=1)[:, 2:-2]
T = grid(dS); T = unit(T-N*(T*N).sum(-1, keepdims=True)); B = grid(dT); B = unit(B-N*(B*N).sum(-1, keepdims=True)-T*(B*T).sum(-1, keepdims=True)); nr = wrapfill(K['body_nrm'], ok & K['body_hit'] & ((K['body_nrm']*N).sum(-1)>0.35)); t0 = np.stack([(nr*T).sum(-1), (nr*B).sum(-1)], -1); t0 -= np.stack([gauss(t0[..., i], 60) for i in (0, 1)], -1)*0.5
det = ts(hp, C.get('scaleBump', 1.6))[..., :2]
if scaly: det = det+ts(0.22*np.tanh((gauss(L, 6)/np.maximum(gauss(L, 30), 1e-3)-1)/0.22), 4.0*scaly)[..., :2]*sm(0.20, 0.42, gauss(L, 18))[..., None]          # 一片鳞一个小坡：银光才会一片一片地亮
holeN = grid(S['hole'].astype(float)[..., None])[..., 0]; rgb = rgb*(1-0.5*sm(0.1, 0.5, holeN)*sm(0.3, 0.7, N[..., 2]))[..., None]; holeN = np.maximum(holeN, clone)*(1-gapS); bare = np.maximum(holeN, gapS); t0[..., 0] += 0.35*np.clip(dg, -2, 2)*gz; fineN = ts(K['body_h']*ppl, 1.0)[..., :2] if 'body_h' in K else 0*t0; t0 = np.clip(t0*(1-sm(0.0, 0.4, bare))[..., None]*C.get('relief', 1.25)+det*((1-sm(0.0, 0.4, holeN))*(1+0.7*under))[..., None]+fineN, -0.85, 0.85); nrm = np.dstack([t0, np.sqrt(np.maximum(1-(t0**2).sum(-1), 0.05))])
def balance(rgb, guan):
    for _ in range(3):                                                                                  # 定稿后两侧的平均亮度对齐：前面逐步压亮、收边会把两侧重新拉开。霓虹线不算，它的亮度是反光
        L = lum(rgb); q = guan<0.5; mL, mR = (L[(N[..., 1]*s>0.3) & (q if q.mean()>0.3 else True)].mean() for s in (1, -1)); rgb = np.minimum(rgb*np.where(N[..., 1]>0, np.sqrt(mR/mL), np.sqrt(mL/mR))[..., None]**sm(0, 0.3, np.abs(N[..., 1]))[..., None], 0.72)
    return rgb

rgb = balance(rgb, guan)
if 'snout' in C:                                                                                    # 吻端：标本泡过水，吻部发暗、表皮起皱 → 大块颜色按周向取吻后一圈头皮的颜色（snoutSkipEye：这一圈压着眼窝时避开它，否则吻端染成眼窝的黑；两种样板鱼没开，免得改动已签收的成品），鳞点细节留一半，起伏收平
    x1, x2, k_, fl_, *lift = C['snout']; w_ = sm(x1, x2, pos[..., 0])*k_; e_ = C['eye']; band = ok & (pos[..., 0]>x1-0.02) & (pos[..., 0]<x1) & (((pos[..., 0]-e_['x'])**2+(pos[..., 2]-e_['z'])**2>(1.4*e_['r'])**2) | (not C.get('snoutSkipEye'))); nb = band.sum(1); ref = np.stack([(rgb[..., i]*band).sum(1)/np.maximum(nb, 1) for i in range(3)], -1); ref = np.stack([np.interp(np.arange(bh), np.flatnonzero(nb>0), ref[nb>0, i]) for i in range(3)], -1)
    ref = np.stack([gauss(ref[:, i][:, None].repeat(9, 1), 6)[:, 4] for i in range(3)], -1)[:, None]; hf_ = np.clip(rgb/np.maximum(np.stack([gauss(rgb[..., i], 6) for i in range(3)], -1), 1e-3), 0.6, 1.5)**0.5; rgb = rgb*(1-w_[..., None])+ref*hf_*w_[..., None]*(1+(lift[0] if lift else 0)*sm(x1, x2+0.02, pos[..., 0]))[..., None]
    t0 = t0*(1-fl_*w_/max(k_, 1e-3))[..., None]; nrm = np.dstack([t0, np.sqrt(np.maximum(1-(t0**2).sum(-1), 0.05))])
mouth_ = C.get('photo', {}).get('mouth', {})
if mouth_.get('fade'):                      # 极点不同方向共用一个颜色，向外过渡回唇面的侧照
    k_ = int(ppl*0.024); a_ = sm(0.35, 1, (np.arange(k_)+0.5)/k_)
    rgb[:, :k_] += (rgb[:, k_-6:k_].mean((0, 1))-rgb[:, :k_])*(1-a_)[None, :, None]
    guan[:, :k_] += (guan[:, k_-6:k_].mean()-guan[:, :k_])*(1-a_)             # 极点的银色反光层与邻圈一致，避免下唇出现暗圆斑
    nrm[:, :k_, :2] *= a_[None, :, None]
guan, rough, nrm = tip_matte(C, guan, rough, nrm, pos); t0 = nrm[..., :2] if 'mouthClean' in C else t0
if C.get('mouthSlit'):                                                                                  # mouthSlit {pts: [[x, z], …], w, dark, depth}：标本的嘴是合上的，看不出嘴裂。沿给的折线（侧面投影，体轴坐标，按烘焙时的位置，不含 snoutLift；照片路线 photo.mouth 是另一回事）画一道细缝：颜色压暗、反光层去掉、法线往里凹一道
    mo_ = C['mouthSlit']; q_ = np.array(mo_['pts'], float); px_ = pos[..., [0, 2]].astype(float); dm_ = np.full(px_.shape[:2], 9.0)
    for a_, b_ in zip(q_[:-1], q_[1:]): ab_ = b_-a_; tt_ = np.clip(((px_-a_)@ab_)/(ab_@ab_), 0, 1); dm_ = np.minimum(dm_, np.linalg.norm(px_-a_-tt_[..., None]*ab_, axis=-1))
    mg_ = np.exp(-0.5*(dm_/mo_.get('w', 0.001))**2)*(pos[..., 0]>q_[:, 0].min()-0.004); rgb = rgb*(1-mo_.get('dark', 0.6)*mg_)[..., None]; guan = guan*(1-mg_)
    t0 = np.clip(t0+ts(-mg_*mo_.get('depth', 2.0), 1.0)[..., :2], -0.85, 0.85); nrm = np.dstack([t0, np.sqrt(np.maximum(1-(t0**2).sum(-1), 0.05))])
# 蓝吊的剪刀纹以黑素细胞为主，仅有零散虹彩细胞（Goda 等，1998，PMID 18465994）。按最终底色限制暗区银光。
if C.get('darkSilver'): guan *= sm(0, C['darkSilver'], lum(rgb))
skin_ = C.get('tailSkin', 0); even_ = C.get('tailEven', 1 if skin_ else 0)
# 躯干末端接一段薄下来的尾基。它和尾鳍根部都取同一张原图的同一位置（鳞片叶、鳍条根在原件里本来就是连着的），只把大块颜色对齐到躯干 → 谁压着谁都没有接缝
ext = int(C.get('tailExt', 0.032)*ppl/4)*4; x0 = P[-1, :, 0].mean(); zlo, zhi = P[-1, :, 2].min(), P[-1, :, 2].max(); cz, hz = (zlo+zhi)/2, (zhi-zlo)/2; g3 = lambda q, r: np.stack([gauss(q[..., i], r) for i in range(3)], -1); cat = lambda a, b: np.concatenate([a, b], 1); TP = J['planes']['caudal']; TW, TH = J['rects']['caudal']
tsrc = [despeck(lin(np.clip(K[f'caudal_src{i}'], 0, 1)) if f'caudal_src{i}' in K else fill(lin(np.clip(K[f'caudal_rgb{i}'], 0, 1)), morph(K['caudal_hit'], 3, False)), 7, 1.7, 0.012) for i in (0, 1)]          # 0 右 1 左
tail_at = lambda q, x, z: sample(q, (x-TP['lo'][0])/(TP['hi'][0]-TP['lo'][0])*TW, (TP['hi'][1]-z)/(TP['hi'][1]-TP['lo'][1])*TH)
left = grid(P)[:, -1, 1]>0; lastz = grid(P)[:, -1, 2]; a0, a1 = bw-int(0.026*ppl), bw-int(0.010*ppl); tone = [None, None]
for i, on in ((0, ~left), (1, left)):
    if skin_: on = on & (np.abs(lastz-cz)<0.9*hz)          # 上下缘几行已经绕到背、腹中线，颜色不是体侧的
    q = tail_at(tsrc[i], pos[on][:, a0:, 0], pos[on][:, a0:, 2]); w = a1-a0; r_ = np.clip(rgb[on][:, a0:a1].mean(1)/np.maximum(q[:, :w].mean(1), 4e-3), 0.3, 3.5); r_ = g3(r_[:, None].repeat(9, 1), 22)[:, 4]; o = np.argsort(lastz[on]); zz = np.clip(lastz[on][o], cz-hz*0.9, cz+hz*0.9); tone[i] = (zz, r_[o], g3(rgb[on][:, a0-60:a0].mean(1)[:, None].repeat(9, 1), 22)[:, 4][o])
def rooted(i, x, z):
    """尾根原图，色调对齐到躯干；大块亮度不低于 tailTone（标本的尾根是湿的、贴着黑底，拍得发暗）"""
    zz, r_, ref = tone[i]; q = tail_at(tsrc[i], x, z)*np.stack([np.interp(z, zz, r_[:, j]) for j in range(3)], -1)
    if even_:                                                                           # tailEven（0–1）：原图尾根沿体长本身就明暗、色相不匀（雌剑尾：尾柄末端一道发白的虹彩带，紧接着深色的鳍根），只对齐到躯干一列还不够 → 大块颜色按这一行躯干末端之前（a0 往前 60 列，和 hold 同一段）的颜色拉平，只留鳞片、鳍条那一级的细节
        lo_ = np.maximum(np.stack([gauss(q[..., j], 14) for j in range(3)], -1), 4e-3); q = q*np.clip(np.stack([np.interp(z, zz, ref[:, j]) for j in range(3)], -1)/lo_, 0.4, 2.5)**(even_ if not skin_ else even_*sm(1.6, 0.4, (x0-x)/(ext/ppl+skin_))[..., None])
    l_ = np.maximum(gauss(lum(q), 14), 4e-3); return np.clip(q*np.maximum(1, C.get('tailTone', 0)/l_)[..., None], 0.004, 0.72)
XX = np.broadcast_to((x0-(np.arange(ext)+0.5)/ppl)[None], (bh, ext)); slope = gauss(((P[-1, :, 2]-P[-9, :, 2])/(P[-1, :, 0]-P[-9, :, 0]))[None].repeat(3, 0), 4)[1]; flap = lambda z, s, q: cz+(z-cz)*(1-0.05*q)-s*q*ext/ppl*(1-0.4*q)          # 外形接着尾柄的走势往后收或往外张
ZZ = flap(lastz[:, None], np.interp(gj, np.arange(nt+1), np.append(slope, slope[0]))[:, None], (x0-XX)*ppl/ext); both = lambda x, z: np.where(left[:, None, None], rooted(1, x, z), rooted(0, x, z)); xe_, ze_ = np.concatenate([pos[:, a0:, 0], XX], 1), np.concatenate([pos[:, a0:, 2], ZZ], 1); tail = both(xe_, ze_); m_ = bw-a0; wq = sm(0.026, 0.008, xe_[:, :m_]-x0)
if C.get('twinTail'):                                                                               # 尾柄末环收成一个点，颜色也逐渐收至同一圈的均值
    tip_ = tail[:, m_:]; tip_ += (tip_.mean(0)-tip_)*sm(0.36, 0.95, np.linspace(0, 1, ext))[None, :, None]
thin_ = lambda x: 1-C.get('tailThin', 0.5)*sm(0.0, 0.055+1.5*skin_, x0-x); tl = np.linspace(0, 1, ext)[None]; lt = lum(tail); tn = ts(np.clip(gauss(lt/np.maximum(gauss(lt, 9), 1e-3)-1, 1.0), -0.6, 0.6), C.get('scaleBump', 1.6))
def join(a, e):
    """躯干末几列渐变到尾基的值，再接上尾基"""
    w = wq[..., None] if a.ndim==3 else wq; a = a.copy(); a[:, a0:] = a[:, a0:]*(1-w)+e[:, :m_]*w; return cat(a, e[:, m_:])
hold = lambda a: np.repeat(gauss(a[:, a0-60:a0].mean(1)[:, None].repeat(9, 1), 8)[:, 4:5], m_+ext, 1); fade_ = 1-sm(0.0, 0.8, np.concatenate([0*wq, np.broadcast_to(tl, (bh, ext))], 1)) if not skin_ else 1-sm(0.0, ext/ppl+skin_, x0-xe_)
Lt_ = lum(tail); hpT = np.clip(gauss(Lt_/np.maximum(gauss(Lt_, 9), 1e-3)-1, 1.0), -0.6, 0.6)          # 尾基的粗糙度也跟着鳞片明暗起伏，不是一圈平的
if slice_:
    # 以两侧到中面的距离估算横向光程。腹腔与头骨额外遮光；薄背缘、尾柄保留透射。
    width = 2*np.abs(pos[..., 1])
    core = sm(0.01,0.065,width)*sm(-0.13,0.12,pos[..., 0])
    thickness = 1-np.exp(-width*(20 if name=='cardinal' else 28)-core*1.7)
    # 富色素的尾肌与吻端不能和透明鳍膜一样漏光。
    thickness += (1-thickness)*((.74 if name=='cardinal' else .48)*sm(-.09,-.29,pos[...,0])+.6*sm(.38,.49,pos[...,0]))
    rough = np.clip(0.32+(rough-0.37)*1.6, 0.13, 0.73)
    if name=='clown':
        orange = sm(0.06,0.25,rgb[...,0]-rgb[...,1])
        rgb = rgb*(1+orange[...,None]*[0.42,-0.12,-0.28])
tiles['body'] = (join(rgb, tail), cat(np.ones((bh, bw)), np.broadcast_to(1-sm(0.40, 0.95, tl), (bh, ext))), unit(join(nrm, tn)), cat(thickness if slice_ else np.ones((bh, bw)), thin_(XX)), join(rough, np.clip(hold(rough)-0.10*hpT, 0.2, 0.6)), join(guan, hold(guan)*fade_))
if slice_:
    arc = ((lastz[:,None]-cz)/hz)**2
    tiles['body'][3][:,-ext:] = thickness[:,-1:]*(1-0.45*tl)
    tiles['body'][1][:,-ext:] = sm(1,0.18,tl+0.43*arc-0.11*hpT[:,m_:])
elif C.get('tailSkin'):                               # 鳍根在这一段里是实心的（见下），躯干只在最后一截淡掉，不会两层一起变透
    tiles['body'][1][:, -ext:] = sm(1, 0.45, tl-0.25*hpT[:, m_:])
elif C.get('tailFeather'):                          # 躯干末环按实拍纹理渐隐，保留鳞甲和珠斑的边界
    tiles['body'][1][:, -ext:] = sm(1, 0, tl-tl*(1-tl)*np.clip(0.55+hpT[:, m_:], 0, 1))
if C.get('twinTail'): tiles['body'][1][:, -ext:] = sm(0.75, 0.1, tl-0.3*hpT[:, m_:]) if skin_ else 1  # 双尾中间没有单片尾膜遮挡，尾柄须保留实体；有 tailSkin 时两片尾根本身是实的，只把圆顶的边化进去

# ================ 鳍 ================
top = np.array([[r[:, 0].mean(), r[:, 2].min(), r[:, 2].max()] for r in P]); top = top[np.argsort(top[:, 0])]; fins = {}
crest = [np.array([cs_i for cs_i in r]) for r in (P[:, :, 2].argmax(1), P[:, :, 2].argmin(1))]
def edge_rgb(x, up):
    """躯干背脊（或臀缘）在体轴 x 处的颜色"""
    r = crest[0 if up else 1]; row = np.interp(r, np.arange(nt+1), ct)/ct[-1]*bh; col = cs/cs[-1]*bw; q = np.mean([sample(tiles['body'][0], col, row+d) for d in (-26, -18, 18, 26)], 0); q = np.stack([gauss(np.repeat(q[None, :, i], 25, 0), 4)[12] for i in range(3)], -1); o = np.argsort(top_x); return np.stack([np.interp(x, top_x[o], q[o, i]) for i in range(3)], -1)
top_x = P[:, :, 0].mean(1)
for k in J['planes']:
    if 'filament' in J['planes'][k]:
        c = K[k+'_rgb0']; a = np.ones(c.shape[:2])
        tiles[k] = (c, a, np.broadcast_to([0,0,1.], c.shape), 0.76*a, 0.52*a, 0*a)
        continue
    c, a, cov, n, thick, ro, ok, th = fin_job[k].result(); base = K[f'{k}_base']; x, z = base[..., 0], base[..., 2]
    if k=='caudal':
        zl_, zh_ = (np.interp(x, top[:, 0], top[:, i]) for i in (1, 2)); in_ = np.abs(z-(zl_+zh_)/2)<(zh_-zl_)/2*0.92; cov = cov*np.where(x>x0, in_*(x<x0+0.016), sm(0.002, -0.002, np.abs(z-cz)-hz*0.96-C.get('tailFan', 1.1)*np.clip(x0-0.008-x, 0, None)))          # 伸进尾柄里的一截比那里的尾柄窄，出来以后再斜着张开，不露台阶
        tr_ = C.get('tailRoot', 0.028); d_ = x0-x-0.03*(gauss(thick, 1.2)-gauss(thick, 14))
        end_ = max(tr_+0.024, ext/ppl) if C.get('tailFeather') else tr_+0.024
        flesh = sm(end_, 0 if C.get('tailFeather') else tr_, d_)*sm(1.18, 0.92, np.abs(z-cz)/(hz+0.35*np.clip(x0-x, 0, None)))
        if 'caudal_pig' in K and not C.get('tailFeather'): flesh *= sm(0.15, 0.45, gauss(K['caudal_pig'], 3))    # 照片尾基已在色素层渐变，重复截断会留下竖线
        if C.get('tailSkin'):                        # tailSkin（全长单位）：尾柄的皮沿鳍条往尾鳍里伸多远。躯干末段底下保持实心，出来以后顺着鳍条一条长一条短地变薄，没有一条竖直的截断线
            r_ = gauss(K['caudal_ray'], 1.5); r_ = np.clip((r_-gauss(r_, 16))/(2.5*r_[ok].std()+1e-6)+0.5, 0, 1); zr_ = np.clip(np.abs(z-cz)/(hz+0.35*np.clip(x0-x, 0, None)), 0, 1)
            end_ = ext/ppl+C['tailSkin']*(0.25+0.75*r_)*(1-0.35*zr_**2); flesh = sm(end_+0.35*C['tailSkin'], end_-0.35*C['tailSkin'], x0-x)*sm(1.18, 0.92, np.abs(z-cz)/(hz+0.35*np.clip(x0-x, 0, None)))
        i = C.get('finSide', {}).get(k, 1)
        if skin_:                                        # 换花色时尾根跟着那条鱼自己的尾柄末端上色：给一列躯干颜色，取出尾根每个像素的颜色
            on_ = np.flatnonzero((left if i else ~left) & (np.abs(lastz-cz)<0.9*hz)); on_ = on_[np.argsort(lastz[on_])]; root_at = (flesh, lambda e, z=z: np.stack([np.interp(z, lastz[on_], gauss(e[on_, j][:, None].repeat(9, 1), 8)[:, 4]) for j in range(3)], -1))
        sil = 0*a
        if skin_: side_ = lambda b: root_at[1](np.repeat(b[:, a0-60:a0].mean(1)[:, None], 3, 1))[..., 0]; sil = side_(guan)*flesh*(1-sm(0, ext/ppl+skin_, x0-x)); ro = ro*(1-flesh)+side_(rough)*flesh          # 尾根的皮和躯干一样有银光
        q = rooted(i, x, z); w = flesh[..., None]; c = c*(1-w)+q*w; a = a+(1-a)*flesh; bl = C.get('tailBlush', 0)*sm(tr_+0.07, tr_, x0-x)*sm(1.15, 0.8, np.abs(z-cz)/(hz+0.5*np.clip(x0-x, 0, None)))*(1-flesh); c = c*(1-bl[..., None])+q*bl[..., None]; a = a+(1-a)*bl*0.55; thick = thick*(1-flesh)+(thin_(x)-(0.40*(1-K['caudal_ray'])*sm(0.0, 0.02, x0-x) if skin_ else 0))*flesh; zn = np.clip((z-cz)/(hz+0.35*np.clip(x0-x, 0, None)), -1, 1); hw_ = np.abs(P[-1, :, 1]).max(); up_ = np.clip((zn/hz)/np.hypot(zn/hz, np.sqrt(1-zn**2)/hw_), -0.8, 0.8)*gauss(flesh, 3)          # 尾柄的圆截面受光接着延续到鳍根，不在接口处突然变平
        n = unit(np.stack([n[..., 0], n[..., 1]-up_, n[..., 2]*np.sqrt(1-up_**2)], -1))                  # 裹着皮的鳍条根：不透明，往外顺着鳍条散成膜
    elif k in ('dorsal', 'dorsal2', 'anal'):                                                          # 鳍根：扫描里鳍基带着一条鳞肉，与躯干曲面之间还有空隙 → 去掉，改成从背脊 / 臀缘的肉色渐变成膜
        up = k!='anal'; e = np.interp(x, top[:, 0], top[:, 2 if up else 1]); h = z-e if up else e-z; near = ok & (h<0.035*sc_); crust = morph(near & ((gauss(th, 2)>0.0055*sc_) | (h<0.006*sc_)), 3); low = np.where(ok, h, 9).min(0); low = low[None]; xe = C['rays'][k]['x']; low = np.where((x[:1]>min(xe)-0.004*sc_) & (x[:1]<max(xe)+0.03*sc_), low, 9); span = gauss(np.repeat((low<0.030*sc_).astype(float), 9, 0), 5)[4][None]          # 鳍基到最后一根鳍条为止，后面那一截是悬空的，不许补到背上
        crust &= span>0.01; c = fill(c, ok & ~crust); zone = (h>-0.020*sc_) & (h<np.where(low<0.030*sc_, low, 0)+0.004*sc_) & (span>0.02); e_ = edge_rgb(x, up); rn = gauss(np.random.default_rng(5).standard_normal(ok.shape[1]+40)[None].repeat(25, 0), 3)[12, 20:-20][None]; rn = rn/rn.std(); rh = C.get('rootHigh', 0.014*sc_) if k!='dorsal2' else 0.007*sc_; at_ = sm(0.02, 0.6, span); root = sm(rh, -0.002*sc_, h+rn*0.0010*sc_)*at_          # 只在鳍基那几列（crust 同理）：悬空的后段离背近，原来也被当成鳍根刷成不透明的背色，成了鳍下一条硬横条
        if k=='dorsal' and C.get('dorsalTaper'):    # 珍珠马甲：背色在首尾两根鳍条附近收尖，薄膜仍取原来的覆盖率
            root *= sm(0, 0.024, np.minimum(x-min(xe), max(xe)-x))*sm(0.009, 0, h)
        film_ = gauss(np.where(ok & ~crust, a, 0), 12)/np.maximum(gauss((ok & ~crust).astype(float), 12), 1e-3); wz = gauss((crust | zone).astype(float), 3.0)*(crust | zone | (h>0)); a = a*(1-wz)+np.clip(film_, 0.0, 0.8)*wz;          # 鳍根那条带换成四周膜的透明度（再由 root 从背脊渐变上来），不留一道半透明的深色条和锯齿台阶
        a = a+(1-a)*root; r2 = root[..., None]**0.35; c = c*(1-r2)+e_*r2*C.get('rootTone', 1.0); cov = np.maximum(cov, zone*sm(0.15, 0.6, span)); c0_ = np.nonzero(low[0]<0.030*sc_)[0]; col = np.arange(ok.shape[1])[None]; cap = 0.003*sc_+np.clip(np.minimum(col-c0_[0], c0_[-1]-col), 0, None)/ppl*1.8; cov = np.where((crust | zone) & ~ok, cov*sm(cap+0.002*sc_, cap-0.002*sc_, h), cov)      # 鳍基两端收尖（只收补出来的那段；扫描里本来就有的膜不剪，不然鳍基前端剪出一个透明缺口）
        lean = root*(-0.5 if up else 0.3);                                                       # 鳍根是皮肉从背脊（臀缘）收上去的，朝向从躯干边缘慢慢转平
        n = np.where((crust | zone)[..., None], np.stack([0*lean, lean, np.sqrt(1-lean**2)], -1), n); thick = np.maximum(thick, root*(0.55 if up else 1.0))
    pr_ = C.get('pairRoot', {}).get(k[:-1])
    if pr_:                                                                                         # pairRoot {鳍: [根段占鳍长, 根口收窄到几成]}：偶鳍根裹着一截皮肉，颜色取自生根处的体色，不透明，顺着鳍条散成膜；根口两角收圆，不留一刀直边
        o_ = np.array(J['planes'][k]['o']); d2_ = (pos[..., 0]-o_[0]+0.01)**2+(pos[..., 2]-o_[2])**2+9*((pos[..., 1]>0)!=(k[-1]=='L')); r0_, c0_ = np.unravel_index(d2_.argmin(), d2_.shape); skin0 = np.median(rgb[max(r0_-30, 0):r0_+30, max(c0_-20, 0):c0_+50].reshape(-1, 3), 0)
        u_ = (np.arange(ok.shape[1])+0.5)[None]/ok.shape[1]; ray_ = gauss(K[f'{k}_ray'], 1.5); ray_ = np.clip((ray_-gauss(ray_, 12))/(2.5*ray_[ok].std()+1e-6), -0.5, 0.5); m_r = sm(pr_[0]*1.7, pr_[0]*0.3, u_-0.5*pr_[0]*ray_)
        v_ = (np.arange(ok.shape[0])+0.5)[:, None]; cw_ = np.maximum((cov>0.3).sum(0), 1); cm_ = ((cov>0.3)*v_).sum(0)/cw_; cm_, cw_ = (gauss(q[None].repeat(9, 0).astype(float), 5)[4] for q in (cm_, cw_)); cov = cov*sm(1.06, 0.94, np.abs(v_-cm_)/(cw_/2*(pr_[1]+(1-pr_[1])*np.sqrt(np.clip(u_/pr_[0], 0, 1)))+1e-6))
        det_ = np.clip(lum(c)/np.maximum(gauss(lum(c), 10), 4e-3), 0.75, 1.25)[..., None]; c = c*(1-m_r[..., None])+skin0*det_*m_r[..., None]; a = a+(1-a)*m_r*0.95; thick = np.maximum(thick, 0.85*m_r)
        if len(pr_)>2: cov = cov*sm(0, pr_[2], u_-0.5*pr_[2]*ray_)          # 根口沿鳍条淡出，不露直切口
    tc_ = C.get('finTint', {}).get(k.rstrip('LR'))
    if tc_: lc_ = lum(c)[..., None]; c = c+(np.array(tc_[:3])*(0.55+0.45*lc_/np.maximum(lc_[ok].mean(), 1e-3))-c)*tc_[3]*(1-(m_r[..., None] if pr_ else 0))          # finTint {鳍: [r, g, b, 几成]}：原片上被水色、背景冲淡的膜色
    c, a, cov, thick = finish(C, k, c, a, cov, thick, ppl, ok, z, dict(d=x0-x, flesh=flesh, src=rooted(i, x, z), ray=r_-0.5, skin=root_at[1](rgb[:, a0-60:a0].mean(1))) if k=='caudal' and skin_ else None)
    rd = C.get('rod', {}).get(k)
    if rd:                                                                                          # rod：雄鱼的生殖足是臀鳍第 3–5 根鳍条并成的一根细长棒，扫描里那块发白的宽叶（标本干了、张开）整块换掉：沿原件的主轴（或给定的 root / tip，体轴 x、z）画一根由粗到细的棒，颜色取腹缘的体色，半透明，三根并在一起的鳍条写进厚度
        ys_, xs_ = np.nonzero(ok); q_ = np.stack([x[ys_, xs_], z[ys_, xs_]], 1); g_ = q_.mean(0); ax_ = np.linalg.eigh(np.cov((q_-g_).T))[1][:, -1]; ax_ = ax_*np.sign(ax_[0]); t_ = (q_-g_)@ax_
        r0_, r1_ = np.array(rd.get('root', g_+ax_*t_.max())), np.array(rd.get('tip', g_+ax_*t_.min())); u_ = (r0_-r1_)/np.linalg.norm(r0_-r1_); ln_ = np.linalg.norm(r0_-r1_); rel = np.stack([x-r1_[0], z-r1_[1]], -1); s_ = rel@u_/ln_; pp_ = rel@np.array([-u_[1], u_[0]])
        hw_ = rd['wid']/2*(rd.get('taper', 0.35)+(1-rd.get('taper', 0.35))*np.clip(s_, 0, 1)); hw_ = hw_*np.sqrt(np.clip(s_/0.04, 0, 1)); e2_ = np.clip(np.abs(pp_)/np.maximum(hw_, 1e-6), 0, 1)          # 梢头收圆
        cov = sm(1.0, 0.75, np.where(hw_>0, np.abs(pp_)/np.maximum(hw_, 1e-6), 9))*(s_<1+rd.get('sink', 0.15)); cov = gauss(cov, 0.8)
        hgt = np.sqrt(np.clip(1-e2_**2, 0, 1))*hw_*ppl; rid = sum(np.exp(-0.5*((pp_/np.maximum(hw_, 1e-6)-o_)/0.16)**2) for o_ in (-0.55, 0, 0.55))          # 棒的圆截面，加三根并在一起的鳍条（中间一根，两侧各一根）
        seg = 1-0.25*sm(0.6, 1.0, np.abs(np.sin(np.pi*s_*ln_/rd.get('seg', 0.006))))          # 鳍条一节一节的
        det_ = np.clip(lum(c)/np.maximum(gauss(lum(c), 6), 1e-3), 0.85, 1.15); c = edge_rgb(x, False)*rd.get('tone', 0.9)*(det_*(0.92+0.08*rid*seg))[..., None]
        a = (rd.get('alpha', [0.9, 0.5])[0]*np.clip(s_, 0, 1)+rd.get('alpha', [0.9, 0.5])[1]*(1-np.clip(s_, 0, 1)))*(0.85+0.15*rid); n = ts(hgt+0.6*rid*seg, 1.0); thick = np.clip(0.25+0.5*rid*seg, 0, 1)*cov
    fins[k] = dict(cov=cov); tiles[k] = (c, np.clip(a, 0, 1)*cov*C.get('clear', {}).get(k.rstrip('LR'), 1), n, thick, ro, sil if k=='caudal' else 0*a)

# ================ 眼 ================
for s, im in iris.items():
    n = len(im); A, B_ = np.meshgrid((np.arange(n)+0.5)/n*2-1, 1-(np.arange(n)+0.5)/n*2); A, B_ = A*1.12, B_*1.12; e = eyes[s]; px_, pz_, pr, pe = e.get('pupil', C['eye'].get('pupil')); d = np.hypot(A, B_); dp = np.hypot((A-px_)/pr, (B_-pz_)/(pr*pe)); g = sm(1.0, 1.10, dp)
    ok_ = (dp>1.06) & (d<0.97); im = fill(im, ok_); im = despeck(im, 5, 1.6, 0.02); tn = C['eye'].get('tone')
    if tn:                                                                                          # 虹膜改色：标本眼泡过福尔马林发粉。按亮度重染成银底，上缘一弯红（繁殖期雄鱼）
        l0 = lum(im)[..., None]*tn.get('gain', 1.0); im = im*(1-tn['grey'])+l0*np.array(tn.get('base', [1, 1, 1]))*tn['grey']; w_ = tn.get('red', 0)*sm(tn.get('redLo', 0.2), tn.get('redHi', 0.65), B_-0.25*A**2)*sm(1.0, 0.9, d); im = im*(1-w_[..., None])+l0*np.array(tn.get('redRGB', [1.9, 0.45, 0.3]))*w_[..., None]
    if 'irisGain' in e:                                                                           # 小丑眼内缘暗、外缘透橙。留实拍纹理和瞳孔轮廓，减弱原照顶光
        inner, outer = e['irisGain']
        im *= (inner+(outer-inner)*sm(0.6, 1, d))[..., None]
    rim = sm(1.0, 0.93, d); c = im*g[..., None]*(0.25+0.75*rim[..., None])+0.010*(1-g[..., None]); l = lum(im)
    tiles[f'eye{s}'] = (c, np.ones((n, n)), ts(gauss(l/np.maximum(gauss(l, 8), 1e-3), 0.8), 0.8), g, np.where(g>0.5, 0.34, 0.08), g*rim*0.75)          # 厚度通道在眼睛上存“是不是虹膜”（0 = 瞳孔）
if C.get('barbels'):                                                                                # barbels（默认没有）：鼠鱼口角的触须，照片里只是几根细线，做成细圆管。这里给它一小块贴图：颜色 rgb（线性），沿长度一节一节地微微明暗
    bb_ = C['barbels']; bt_ = np.linspace(0, 1, 64)[:, None]*np.ones((1, 16)); bc_ = np.array(bb_[0].get('rgb', [0.35, 0.30, 0.27]), float)*(0.9+0.1*np.cos(bt_*40))[..., None]*(1-0.25*bt_)[..., None]
    tiles['barbel'] = (bc_, np.ones(bt_.shape), np.broadcast_to([0, 0, 1.], bt_.shape+(3,)), np.full(bt_.shape, 0.3), np.full(bt_.shape, 0.6), 0*bt_)          # 肉质、不反光：粗糙度 0.6，没有银色反光层

# ================ 排图集 ================
rects, x, y, row = {}, G, G, 0
for k in sorted(tiles, key=lambda k: -tiles[k][0].shape[0]):
    h, w = tiles[k][0].shape[:2]; assert w+2*G<=AW, (k, w)
    if x+w+G>AW: x, y, row = G, y+row+2*G, 0
    rects[k] = (x, y, w, h); x += w+2*G; row = max(row, h)
AH = int(np.ceil((y+row+G)/64)*64); atlas = dict(alb=np.zeros((AH, AW, 4)), nor=np.full((AH, AW, 3), [0, 0, 1.]), orm=np.full((AH, AW, 3), [1, 0.5, 0.]))
def limit(c):
    c = (np.maximum(c, 0)**4+0.0255**4)**0.25
    return np.where(c>0.6, 0.6+0.17*np.tanh((c-0.6)/0.17), c)


for k, (c, a, n, t, r, g) in tiles.items():
    x, y, w, h = rects[k]; m = 'wrap' if k=='body' else 'edge'; pad = lambda q: np.pad(np.pad(q, ((G, G), (0, 0))+((0, 0),)*(q.ndim-2), mode=m), ((0, 0), (G, G))+((0, 0),)*(q.ndim-2), mode='edge'); sl = np.s_[y-G:y+h+G, x-G:x+w+G]
    if k.rstrip('LR') in C.get('finBleed', ()):
        # 缩小采样时会读到透明区。向外延展鳍缘的颜色和厚度，覆盖率仍按原膜。
        inside = a > 0
        c, t = fill(c, inside), fill(t, inside)
    if k[:3]!='eye': c = limit(c)          # 反照率限在 0.02–0.80：真皮肤没有纯黑也没有纯白，再暗再亮都是照片里的光。瞳孔是个洞，不受这个限制
    atlas['alb'][sl] = np.dstack([enc(pad(c)), pad(a)]); atlas['nor'][sl] = pad(n); atlas['orm'][sl] = np.dstack([pad(t), pad(r), pad(g)])
dst = OUT/f'fish_{name}'; dst.mkdir(parents=True, exist_ok=True); u8 = lambda a: (np.clip(a, 0, 1)*255+0.5).astype(np.uint8)
if name=='angelfish':
    from angel_marks import pack
    names, credit, bodyHeight = pack(atlas, rects, pos, N, u8, limit)
    C['credit'] += ' '+credit
elif name=='panda':
    from panda import pack
    names, credit = pack(atlas, rects, pos, N, fins['dorsal']['cov'], K['dorsal_ray'], u8, limit)
    C['credit'] += ' '+credit
elif name=='pearl':
    from pearl import pack
    names, credit = pack(atlas, rects, pos, N, u8, limit)
    C['credit'] += ' '+credit
elif name=='bannerfish':
    from banner import pack
    names, credit = pack(atlas, rects, pos, u8)
    C['credit'] += ' '+credit
elif name=='mandarin':
    from mandarin import pack
    names, credit = pack(atlas, rects, N, u8, limit)
    C['credit'] += ' '+credit
elif C.get('coats'):
    from coats import pack
    pack(C['coats'], atlas, rects, tiles, pos, G, u8, limit, balance, polish, back, root_at if skin_ else None)
put = lambda q, f, **o: Image.fromarray(q if q.dtype==np.uint8 else u8(q)).save(dst/f, **o); jobs = [bg.submit(put, atlas['alb'], 'alb.webp', quality=C.get('webp', 93), method=4, exact=True, alpha_quality=100), bg.submit(put, atlas['nor']*0.5+0.5, 'nor.jpg', quality=94, subsampling=0), bg.submit(put, atlas['orm'], 'orm.jpg', quality=92, subsampling=0)]          # 编码放后台，同时搭网格

# ================ 网格 ================
VX, VN, VT, FN, PV, DT, EY, IX = [], [], [], [], [], [], [], []; count = 0
def add(p, n, uv, fin, piv, det, eye, idx):
    global count; m = len(p); VX.append(p); VN.append(unit(n)); VT.append(uv); FN.append(np.broadcast_to(fin, (m, 3))); PV.append(np.broadcast_to(piv, (m, 3))); DT.append(np.broadcast_to(det, (m, 4))); EY.append(np.broadcast_to(eye, (m, 3))); IX.append(np.asarray(idx)+count); count += m
def quads(h, w, keep=None):
    i = np.arange((h-1)*w).reshape(h-1, w)[:, :-1]; q = np.stack([i, i+1, i+w+1, i+w], -1); q = q.reshape(-1, 4) if keep is None else q[keep]; return np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
# 躯干：头部加密；末端按尾基厚度压扁
if C.get('snoutLift'):                                                                              # snoutLift [x0, dz, 幂]：剑尾是上位口，标本的吻端却是平着往前伸的鼻突。x0 以前的躯干网格按离吻端的远近往上抬，最多 dz（全长单位），抬成上翘的吻；只动网格，贴图跟着走，法线按这个形变换算
    x0_, dz_, *p_ = C['snoutLift']; pw_ = p_[0] if p_ else 1.5; u_ = np.clip((P[..., 0]-x0_)/(0.5-x0_), 0, 1); P = P.copy(); P[..., 2] += dz_*u_**pw_
    fd_ = dz_*pw_*u_**(pw_-1)/(0.5-x0_)*(u_>0); Ng = unit(Ng-np.stack([fd_*Ng[..., 2], 0*fd_, 0*fd_], -1))          # (x, z) → (x, z+f(x)) 的法线 = n − f′(x)·n_z·x̂
P, Ng = reshape(C, P, Ng, eyes)          # 逐种修形：钝吻、颊台阶、眼位（reshape.py），没写就不动
rim = {}                                                                                            # 眼眶平面：由眼圈一圈皮肤拟合，眼球按它摆正，前后都不会陷进头里
for s, e in eyes.items():
    sg = 1 if s=='L' else -1; d = np.hypot(P[..., 0]-e['x'], P[..., 2]-e['z'])/e['r']; on = (d>0.92) & (d<1.12) & (P[..., 1]*sg>0); q = P[on]; c_ = q.mean(0); nz = np.linalg.svd(q-c_, full_matrices=False)[2][2]; nz = nz*np.sign(nz[1]*sg)
    if e.get('rimAxis'):                                                                            # 侧照外环短轴方向 × sqrt(1−短长轴比²)，给眼轴的 x、z 分量。沿 y 求眼心与头皮拟合面的交点
        ctr = np.array([e['x'], 0., e['z']]); ctr[1] = ((c_-ctr)@nz)/nz[1]
        ax, az = e['rimAxis']; nz = np.array([ax, sg*np.sqrt(1-ax*ax-az*az), az])
        hh = (P-ctr)@nz; rr = np.linalg.norm(P-ctr-nz*hh[..., None], axis=-1)/e['r']
        P = P.copy(); P[..., 1] -= (hh+0.04*e['r'])/nz[1]*sm(1.8, 1.1, rr)*(P[..., 1]*sg>0)          # 只沿左右贴合眼窝，留住侧影，眼缘外平滑接回头皮
        rim[s] = (ctr, nz)
        continue
    hh = (P-c_)@nz; ctr = c_+np.array([e['x']-c_[0], 0, e['z']-c_[2]]); ctr = ctr-nz*((ctr-c_)@nz); rr = np.linalg.norm(P-ctr-nz*((P-ctr)@nz)[..., None], axis=-1)/e['r']; on = (rr<1.26) & (P[..., 1]*sg>0); P = np.where(on[..., None], P+nz*((np.minimum(hh, -0.04*e['r'])-hh)*sm(1.26, 1.05, rr))[..., None], P); rim[s] = (c_, nz)          # 眼眶一圈压平到拟合平面以下，眼球从平面里鼓出来 → 交线干净
P[0] = P[0].mean(0)+np.array([4e-4, 0, 0])                                                          # 吻端收成一点，不留洞
mr, mc = C.get('mesh', [112, 60]); s = np.linspace(0, 1, mr); s = (s*0.55+s**1.9*0.45); ri = np.interp(s*cs[-1], cs, np.arange(ns)); ci = np.interp(np.linspace(0, ct[-1], mc+1), ct, np.arange(nt+1)); PP = np.concatenate([P, P[:, :1]], 1); NN = np.concatenate([Ng, Ng[:, :1]], 1); II, CC = np.meshgrid(ri, ci, indexing='ij'); g = lambda A: sample(A, CC+0.5, II+0.5)
p, n = g(PP), unit(g(NN)); bx, by, bw_, bh_ = rects['body']; u = np.interp(ri, np.arange(ns), cs)/cs[-1]*bw; v = np.interp(ci, np.arange(nt+1), ct)/ct[-1]*bh; U, W = np.meshgrid(u, v, indexing='ij')
if C.get('snoutRings'):                                                                           # 嘴槽深过吻尖截面时，向首个正常截面过渡，越靠后越保留唇形
    r_ = C['snoutRings']; t_ = np.arange(1, r_)[:, None, None]/r_
    p[1:r_] += (p[0]+t_*(p[r_]-p[0])-p[1:r_])*(1-t_**2)
    v_ = p[:r_+2, :-1]; dt_ = np.roll(v_, -1, axis=1)-np.roll(v_, 1, axis=1)                        # 绕身差分跳过 UV 接缝的重复点，吻尖共用扇面法线
    n[1:r_+1, :-1] = unit(np.cross(v_[2:]-v_[:-2], dt_[1:-1])); n[1:r_+1, -1] = n[1:r_+1, 0]
    n[0] = unit(np.cross(v_[1]-v_[0], dt_[1]).sum(0))
if mouth_.get('softLip'):                  # 细嘴沟窄于一格，周向平滑掉顶点法线的锯齿，细节另有高度贴图
    lip_ = sample(K['body_lip'], U, W)
    wt_ = sm(0, 0.35, blur(lip_[:, :-1], 1.4, 1, True))
    nn_ = n[:, :-1]
    nn_ += (unit(blur(blur(nn_, 1.8, 1, True), 1.45 if mouth_.get('fade') else 0.65, 0))-nn_)*wt_[..., None]
    n[0] = unit(nn_[0].mean(0)); n[wt_[:, 0]>0, -1] = n[wt_[:, 0]>0, 0]
er = 6; ep, en, eu = [], [], []
for i in range(1, er+1):
    q = i/er; e = p[-1].copy(); e[:, 0] = x0-q*ext/ppl; e[:, 1] *= np.cos(q*np.pi/2)**0.8*(1-0.10)+0.02; e[:, 2] = flap(e[:, 2], np.interp(ci, np.arange(nt+1), np.append(slope, slope[0])), q); ep.append(e); m = n[-1].copy(); m[:, 2] *= 1-0.5*q; m[:, 0] -= 0.25*q; en.append(unit(m)); eu.append(np.full(mc+1, bw+q*(ext-2)))
p = np.concatenate([p, ep]); n = np.concatenate([n, en])
if C.get('closeBelly') or C.get('twinTail'):                   # 双线性采样末列截在 w-1.001，腹中线 UV 两边的重复点须共用坐标和法线
    p[:, -1] = p[:, 0]; n[:, -1] = n[:, 0]
if C.get('twinTail'):                                                                               # 双尾根之间用半椭球收口，原有六个尾基环和 UV 不变
    q_ = np.arange(1, er+1)[:, None, None]/er; e_ = p[-er-1, :, 1:]-[0, cz]
    p[-er:, :, 1:] = [0, cz]+e_*np.sqrt(1-q_**2)
    n[-er:, :, :1] = -q_*(0.4 if skin_ else 1); n[-er:, :, 1:] = (p[-er:, :, 1:]-[0, cz])*(ext/ppl)/np.max(np.abs(e_), axis=0)**2
U = np.concatenate([U, eu]); W = np.concatenate([W, np.repeat(W[-1:], er, 0)]); g0, g1 = C['gill']; gx = p[..., 0]; lat = sm(0.35, 0.8, np.abs(n[..., 1])); flap = sm(g0, g1+0.02, gx)*sm(-0.004, 0.006, gx-np.interp(p[..., 2], [q[1] for q in C['gillEdge']], [q[0] for q in C['gillEdge']]))*lat; slit = np.exp(-((gx-g1)/0.006)**2)*lat*C.get('slitGain', 1)
jaw = 0*flap
if slice_:
    from anatomy import mouth, opercula, pad
    for side_ in ('L','R'):
        pivot = np.array(J['planes']['pectoral'+side_]['o'])
        pivot[1] = abs(pivot[1])*(1 if side_=='L' else -1)
        pad(p,n,pivot)
    jaw = mouth(name, p, n, U, W, bx, by, AW, AH, add, quads)
    opercula(C, p, n, U, W, bx, by, AW, AH, add, quads)
    flap *= 0.15
add(p.reshape(-1, 3), n.reshape(-1, 3), np.stack([(U+bx)/AW, (W+by)/AH], -1).reshape(-1, 2), [0, 0, 0], [0, 0, 0], np.stack([flap, slit, np.ones_like(flap), jaw], -1).reshape(-1, 4), [0, 0, 0], quads(len(p), mc+1)); body_tris = len(IX[-1])
for b_ in C.get('barbels', []):                                                                      # 触须：{at:[x, z] 口角（侧面投影，左侧，右侧镜像）, dir:[dx, 向外, dz], len, r:[根, 梢], droop 往下垂多少（占长）}，全长单位。归躯干（部位 0），随头走；根埋进皮里一点
    for s_ in (1, -1):
        i_ = np.argmin(np.abs(P[:, :, 0].mean(1)-b_['at'][0])); ring_ = P[i_]; j_ = np.argmin(np.abs(ring_[:, 2]-b_['at'][1])+(np.sign(ring_[:, 1])!=s_)*9); o_ = P[i_, j_]-Ng[i_, j_]*b_['r'][0]*1.5
        d_ = unit(np.array(b_['dir'], float)*[1, s_, 1]); tb_ = np.linspace(0, 1, 13)[:, None]; c_ = o_+d_*b_['len']*tb_+np.array([0, 0, -1.])*b_.get('droop', 0.2)*b_['len']*tb_**2; tg_ = unit(np.gradient(c_, axis=0)); n1_ = unit(np.cross(tg_, [0, 0, 1.])+1e-6); n2_ = np.cross(tg_, n1_)
        ph_ = np.linspace(0, 2*np.pi, 9)[None]; rr_ = (b_['r'][0]+(b_['r'][1]-b_['r'][0])*tb_)*np.sqrt(np.clip(1.06-tb_, 0, 1)/1.06+0.15); nrm_ = np.cos(ph_)[..., None]*n1_[:, None]+np.sin(ph_)[..., None]*n2_[:, None]; pp_ = c_[:, None]+nrm_*rr_[..., None]
        x_, y_, w_, h_ = rects['barbel']; uv_ = np.stack([np.broadcast_to((x_+(ph_/(2*np.pi))*w_)/AW, pp_.shape[:2]), np.broadcast_to((y_+tb_*h_)/AH, pp_.shape[:2])], -1)
        add(pp_.reshape(-1, 3), nrm_.reshape(-1, 3), uv_.reshape(-1, 2), [0, 0, 0], [0, 0, 0], [0, 0, 0, 0], [0, 0, 0], quads(13, 9))
def rays(k, a, b, step):
    """奇鳍每个点的收拢枢轴和用于计算收角的鳍条方位角。"""
    f = C['rays'][k]
    if 'foldAxis' in f:
        # 长鳍的候选鳍条延长后相交，逐点选最近一根会撕开鳍膜。沿照片鳍条主方向（度）平行回投到背 / 臀缘，同一条线上 x - slope*z 恒定。
        slope = 1/np.tan(np.radians(f['foldAxis'])); side = -1 if k=='anal' else 1
        edge = top[top[:, 0]<=a.max()]; z = edge[:, 1 if k=='anal' else 2]
        base = np.interp(a-slope*b, edge[:, 0]-slope*z, z)
        h = side*np.maximum(side*(b-base)-step, 0)           # 鳍根留一格贴身，整片沿用前缘的收角
        return a-slope*h, b-h, np.full_like(a, np.radians(f['a'][0]))
    t = np.linspace(0, 1, 60); bx_ = f['x'][0]+(f['x'][1]-f['x'][0])*t; bz = np.interp(bx_, top[:, 0], top[:, 2 if k!='anal' else 1]) if k!='caudal' else cz+(t-0.5)*2*hz*0.8; bx_ = bx_ if k!='caudal' else np.full(60, x0+0.004); an = np.radians(f['a'][0]+(f['a'][1]-f['a'][0])*t); dx, dz = a[:, None]-bx_, b[:, None]-bz; off = np.abs(-np.sin(an)*dx+np.cos(an)*dz)+np.where(np.cos(an)*dx+np.sin(an)*dz<0, 0.02, 0); i = off.argmin(1); return bx_[i], bz[i], an[i]
def add_thread(k, pl):
    """左右腹鳍各自生根，沿实拍曲线取变径截面，收展沿用腹鳍关节。"""
    s = 1 if k.endswith('L') else -1
    f = C['pelvic']
    x0_, z0_ = pl['at']
    d, h, radius = np.array(pl['filament']).T
    i = np.argmin(np.abs(P[..., 0].mean(1)-x0_))
    anchors = P[i]-Ng[i]*f.get('sink', 0.005)
    # 腹部居中的采样会让两根丝长在一起。各侧根心离中线至少为根部半径的 1.5 倍。
    j = np.argmin(np.where(s*anchors[:, 1]>=1.5*radius[0], abs(P[i, :, 2]-z0_), np.inf))
    o = anchors[j]
    t = d/d[-1]
    reach = 0.6+0.4*t
    al = np.radians(f['droop'])
    ax = -np.cos(al)*d-np.sin(al)*h
    az = -np.sin(al)*d+np.cos(al)*h
    # 回扣 photoV 收角，计入个体体高 +5%、体宽 −6.5%：atan(tan(.16)*1.05/.935) ≈ .179。
    center = o+np.stack([ax, -s*az*np.sin(0.18*reach), az*np.cos(0.18*reach)], 1)
    tangent = unit(np.gradient(center, axis=0))
    e = unit(np.cross(tangent, [0, 1, 0]))
    phi = np.linspace(0, 1, 9)[None, :]
    angle = phi[..., None]*(2*np.pi)
    n = np.cos(angle)*np.cross(e, tangent)[:, None]+np.sin(angle)*e[:, None]
    n[:, -1] = n[:, 0]
    p = center[:, None]+radius[:, None, None]*n
    x, y, w, h = rects[k]
    uv = np.stack(np.broadcast_arrays(x+1+t[:, None]*(w-2), y+phi*h), -1).reshape(-1, 2)
    # 两端各用一纹素封口，缝两边同位，贴图在周向展开。
    ends = [0, -1]
    p = np.vstack([p.reshape(-1, 3), center[ends]])
    n = np.vstack([n.reshape(-1, 3), -tangent[0], tangent[-1]])
    uv = np.vstack([uv, [x, y+h/2], [x+w, y+h/2]])/[AW, AH]
    # 个体胖瘦会让根部偏离公共枢轴。锁住埋在鱼身里的首环，下一环再逐渐放开。
    reach[:2] *= [0, 0.5]
    w = np.r_[np.repeat(reach, 9), reach[ends]]
    r = np.arange(8)
    cap = lambda start, end: np.stack([start+r, start+r+1, end+0*r], 1)
    faces = np.vstack([quads(len(t), 9), cap(0, len(p)-2), cap(len(p)-11, len(p)-1)])
    add(p, n, uv, np.stack([0*w+5, w, 0*w], 1), o, [0,0,0,0], [0,0,0], faces)


for k, pl in J['planes'].items():
    if 'filament' in pl:
        add_thread(k,pl)
        continue
    w, h = J['rects'][k]; step = C.get('finCell', 0.015); nx, ny = max(4, int(w/ppl/step)), max(4, int(h/ppl/step)); cov = fins[k]['cov']; gx_, gy_ = np.meshgrid(np.linspace(0, w, nx+1), np.linspace(0, h, ny+1)); big = morph(cov>0.02, 3); keep = np.array([[big[int(gy_[j, i]):max(int(gy_[j+1, i])+1, 1), int(gx_[j, i]):int(gx_[j, i+1])+1].any() for i in range(nx)] for j in range(ny)])
    A = pl['lo'][0]+gx_/w*(pl['hi'][0]-pl['lo'][0]); B_ = pl['hi'][1]-gy_/h*(pl['hi'][1]-pl['lo'][1]); mid = gauss(fill(K[f'{k}_mid'], morph(K[f'{k}_hit'], 4, False)), 0.010*ppl); Z = sample(mid, gx_, gy_); fx, fy, fw_, fh_ = rects[k]; uv = np.stack([(gx_+fx)/AW, (gy_+fy)/AH], -1).reshape(-1, 2); gz = np.gradient(mid); sx_, sy_ = sample(gz[1], gx_, gy_)*1.0, -sample(gz[0], gx_, gy_)
    if k in ('dorsal', 'dorsal2', 'anal', 'caudal'):
        n0 = np.array(pl['n']); fade = C.get('ruffle', 1.0); pp = np.stack([A, 0*A, B_], -1)+n0*(Z*fade)[..., None]; a, b = A.reshape(-1), B_.reshape(-1); rx, rz, an = rays(k, a, b, step); part = dict(dorsal=1, dorsal2=1, anal=2, caudal=3)[k]
        # 收拢角：背鳍朝后放平（正转），臀鳍反向；尾鳍上下叶往中间并
        fold = np.clip(np.pi*0.97-an, 0, 1.2)*0.8 if part==1 else -np.clip(an+np.pi*0.97, 0, 1.2)*0.8 if part==2 else -(((an+2*np.pi)%(2*np.pi))-np.pi)*1.0
        if part==3 and C.get('twinTail'):
            # 琉金：左右各一整片分叉的尾鳍。尾柄内分根，越靠下叶越向外兜；保留侧影和同一张鳍条图。
            back_ = np.maximum(x0-A, 0)
            spread_ = (back_+0.48*np.maximum(cz-B_-hz*0.65, 0))/(x0+0.5)
            root_ = 0.28*np.max(np.abs(P[-1, :, 1]))*(1-0.57*np.minimum(((B_-cz)/hz)**2, 1))
            dist_ = root_+C['twinTail']*spread_*(1.47-0.55*spread_)*(1-0.23*np.tanh((B_-cz)/hz))
            # 枢轴沿尾柄连续分布。负权重为绕背腹轴的最大收角（弧度），尾根不参与收拢。
            rz = cz+0.78*hz*np.tanh((b-cz)/hz); d_ = back_.ravel()
            free_ = sm(0.01, 0.085, d_); fold = free_*np.arctan2(b-rz, d_+0.035)
            for side_ in (1, -1):
                leaf_ = np.stack([A, side_*dist_, B_], -1)
                nn = side_*np.cross(np.gradient(leaf_, axis=1), np.gradient(leaf_, axis=0))
                piv_ = np.stack([np.full_like(a, x0), side_*root_.ravel(), rz], -1)
                add(leaf_.reshape(-1, 3), nn.reshape(-1, 3), uv, np.stack([np.full_like(a, part), -0.11*free_, fold], -1), piv_, [0, 0, 0, 0], [0, 0, 0], quads(ny+1, nx+1, keep))
            continue
        nn = np.broadcast_to(n0, pp.shape)-np.stack([sx_, 0*sx_, sy_], -1)*ppl/ppl; m = n0[1]; nn = np.stack([-sx_*1.0, np.full_like(sx_, m), -sy_*1.0], -1); add(pp.reshape(-1, 3), nn.reshape(-1, 3), uv, np.stack([np.full(len(a), part), np.ones(len(a)), fold], -1), np.stack([rx, np.full(len(a), 1e-4), rz], -1), [0, 0, 0, 0], [0, 0, 0], quads(ny+1, nx+1, keep))
    else:
        s = 1 if k.endswith('L') else -1; f = C[k[:-1]]; o = np.array(pl['o']); o[1] = s*abs(o[1]); al = np.radians(f['droop']); i = np.argmin(np.abs(P[:, :, 0].mean(1)-o[0])); ring = P[i]; j = np.argmin(np.abs(ring[:, 2]-o[2])+(np.sign(ring[:, 1])!=s)*9); skin, nb = P[i, j], Ng[i, j]
        if k.startswith('pectoral'): a_ = np.array([-np.cos(al), 0, -np.sin(al)]); n_ = unit(nb*np.array([1, 1, 0.6])); a_ = unit(a_-n_*(a_@n_)); tw_ = np.radians(f.get('twist', 20)); up_ = np.cross(n_, a_); up_ = up_*np.sign(up_[2]); n_ = unit(n_*np.cos(tw_)+up_*np.sin(tw_)); o = skin-nb*0.004          # 鳍基是斜的：上缘外张，从正上方和正侧面看都不会只剩一条线
        else: a_ = np.array([-np.cos(al), 0.02*s, -np.sin(al)]); a_ = unit(a_); n_ = np.array([0, float(s), 0]); n_ = unit(n_-a_*(a_@n_)); o = skin-nb*f.get('sink', 0.005)          # sink：腹鳍根往身体里埋多深（全长单位）；腹部圆的鱼鳍基两端会翘出体外
        if 'splay' in f and not k.startswith('pectoral'): t_ = -s*np.radians(f['splay']); n_ = unit(n_*np.cos(t_)+np.cross(a_, n_)*np.sin(t_))          # splay（度，默认没有）：鳍面绕鳍轴转，下缘往外张。吸盘虾虎的左右腹鳍愈合成吸盘，两片转到接近水平，在腹面拼成一个浅杯
        b_ = np.cross(n_, a_); R0 = np.array(pl['n']); flipb = 1 if R0[1]*s>0 else -1; R_ = pl['hi'][0]; Bm = (pl['lo'][1]+pl['hi'][1])/2; fan = f.get('fan', 0.36 if k.startswith('pect') else 0.7); B_ = Bm+(B_-Bm)*(fan+(1-fan)*sm(-0.02*R_, 0.62*R_, A)); cup = f.get('cup', 0.16 if k.startswith('pect') else 0.08); bend_ = cup*(A**2/R_*0.7+(B_-(pl['lo'][1]+pl['hi'][1])/2)**2/R_*2.2)*sm(0, 0.25*R_, A); pp = o-n_*bend_[..., None]+A[..., None]*a_+(B_*flipb)[..., None]*b_+n_*(Z*f.get('ruffle', 0.6)*sm(0, 0.04, A))[..., None]; q = np.clip(A/pl['hi'][0], 0, 1).reshape(-1); nn = n_-sx_[..., None]*a_*0.6-sy_[..., None]*b_*flipb*0.6
        add(pp.reshape(-1, 3), nn.reshape(-1, 3), uv, np.stack([np.full(len(q), 4 if k.startswith('pect') else 5), 0.6+0.4*q, 0*q], -1), o, [0, 0, 0, 0], [0, 0, 0], quads(ny+1, nx+1, keep))
# 眼球：扁椭球盖，轴向取该处头侧的法线；局部坐标写进 _EYE，着色器用它算虹膜视差
for s, e in eyes.items():
    sg = 1 if s=='L' else -1; sk, nb = rim[s]; sk = sk+np.array([e['x']-sk[0], 0, e['z']-sk[2]]); sk = sk-nb*((sk-rim[s][0])@nb); zf = np.array([0, 0, 1.]); ez = nb; ex = unit(np.cross(zf, ez)*sg); ey = np.cross(ez, ex)*sg; ex = ex*np.sign(ex[0]); ey = ey*np.sign(ey[2]); r = e['r']*1.06; dp = r*C['eye'].get('depth', 0.62); c0 = sk-ez*dp*np.sqrt(1-(1.01/1.06)**2); ra, se = (18, 64) if slice_ else (11, 36); th = np.linspace(0, np.radians(88), ra+1); ph = np.linspace(0, 2*np.pi, se+1); TH, PH = np.meshgrid(th, ph, indexing='ij'); lx, ly, lz = np.sin(TH)*np.cos(PH), np.sin(TH)*np.sin(PH), np.cos(TH)
    pp = c0+(lx*r)[..., None]*ex+(ly*r)[..., None]*ey+(lz*dp)[..., None]*ez; nn = (lx/r)[..., None]*ex+(ly/r)[..., None]*ey+(lz/dp)[..., None]*ez; x, y, w, h = rects[f'eye{s}']; tx, ty = lx, ly
    if e.get('rimAxis'):                                                                            # 抵消角膜顶点相对眼心的侧投影偏移，向边缘渐退，保留球面局部坐标
        shift = (c0+ez*dp-sk)/r; tx, ty = lx+lz*shift[0], ly+lz*shift[2]
    if slice_:
        # 独立穹顶与凹陷瞳孔。穹顶只进透明索引，不重复投影。
        add((pp+ez*(0.12*r*lz[...,None])).reshape(-1,3), nn.reshape(-1,3), np.zeros((lx.size,2)), [6,1,0], c0, [0,0,0,-1], np.stack([lx,ly,lz],-1).reshape(-1,3), quads(ra+1,se+1))
        px, py, pr, pe = e['pupil']
        hole = sm(1.05,0.75,np.hypot((tx-px)/pr,(ty-py)/(pr*pe)))
        pp -= (r*lz*(0.06+0.14*hole))[...,None]*ez
    uv = np.stack([(x+(tx*1.06/1.12+1)/2*w)/AW, (y+(1-ty*1.06/1.12)/2*h)/AH], -1); add(pp.reshape(-1, 3), nn.reshape(-1, 3), uv.reshape(-1, 2), [6, 1, 0], c0, [0, 0, 0, 0], np.stack([lx, ly, lz], -1).reshape(-1, 3), quads(ra+1, se+1))

X, Nn, UVs, F3, PIV, D4, E3, idx = np.concatenate(VX), np.concatenate(VN), np.concatenate(VT), np.concatenate(FN), np.concatenate(PV), np.concatenate(DT), np.concatenate(EY), np.concatenate(IX)
gl = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1); X, Nn = gl(X), gl(Nn); t = X[idx]; fn = np.cross(t[:, 1]-t[:, 0], t[:, 2]-t[:, 0]); bad = (fn*Nn[idx].mean(1)).sum(1)<0; idx[bad] = idx[bad][:, [0, 2, 1]]; idx = idx[np.linalg.norm(fn, axis=1)>1e-12]
used = np.unique(idx); re = np.zeros(len(X), int); re[used] = np.arange(len(used)); idx = re[idx]; X, Nn, UVs, F3, PIV, D4, E3 = (a[used] for a in (X, Nn, UVs, F3, PIV, D4, E3))
if slice_:
    part = F3[idx[:,0],0]
    transparent = ((part>=1)&(part<=5))|(D4[idx[:,0],3]<0)
    opaque = int((~transparent).sum()*3)
    idx = np.concatenate([idx[~transparent],idx[transparent]])
blob, views, accs, attrs = b'', [], [], {}
for key, a, t in (('POSITION', X, 'VEC3'), ('NORMAL', Nn, 'VEC3'), ('TEXCOORD_0', UVs, 'VEC2'), ('_FIN', F3, 'VEC3'), ('_PIV', PIV, 'VEC3'), ('_DETAIL', D4, 'VEC4'), ('_EYE', E3, 'VEC3'), (None, idx.reshape(-1), 'SCALAR')):
    a = a.astype(np.float32 if key else np.uint16 if len(X)<65536 else np.uint32); b = a.tobytes(); b += b'\0'*(-len(b)%4); acc = dict(bufferView=len(views), componentType={'f':5126, 'u':5123 if a.dtype==np.uint16 else 5125}[a.dtype.kind], count=len(a), type=t); acc |= dict(min=a.min(0).tolist(), max=a.max(0).tolist()) if key=='POSITION' else {}; views.append(dict(buffer=0, byteOffset=len(blob), byteLength=len(b))); accs.append(acc); blob += b
    if key: attrs[key] = len(accs)-1
w = C['swim']; meta = dict(swim=dict(snout=0.5, length=1.0, env=w['env'], amp=w['amp'], pect_rest=w['pect_rest'], **{'lambda':w['lambda'], 'freq':w['freq']}), sl=float(0.5-x0), eye=[eyes[s]['r'] for s in 'LR'], ppl=ppl, eyeRect=list(rects['eyeL'][2:]))
if 'filament' in J['planes'].get('pelvicL', {}): meta['swim']['filament'] = True
if slice_: meta['slice'] = opaque
if name=='angelfish': meta['coatBodyHeight'] = bodyHeight
if name in ('mandarin','pearl','angelfish','panda','bannerfish'): meta['coats'] = names
elif C.get('coats'):
    meta['coats'] = [plan['name'] for plan in C['coats']]
    photos = json.loads((HERE/'sources.json').read_text('utf8'))['photos']
    for plan in C['coats']:
        src = photos[plan.get('source', name)]
        C['credit'] += f" {plan['name']}花色取自 {src['author']}（{src['license']}）{src['url']}。"
    C['credit'] += ' 实拍斑纹配准、分色并合成到鳞面，派生贴图按 CC BY-SA 4.0 发布 https://creativecommons.org/licenses/by-sa/4.0/'
doc = dict(asset=dict(version='2.0', generator='desktop/scripts/fish', copyright=C['credit']), scene=0, scenes=[dict(nodes=[0])], nodes=[dict(mesh=0, name=f'fish_{name}', extras=meta)], meshes=[dict(name=f'fish_{name}', primitives=[dict(attributes=attrs, indices=len(accs)-1)])], accessors=accs, bufferViews=views, buffers=[dict(uri=f'fish_{name}.bin', byteLength=len(blob))])
(dst/f'fish_{name}.bin').write_bytes(blob); (dst/f'fish_{name}.gltf').write_text(json.dumps(doc, ensure_ascii=False), 'utf8'); ((dst if slice_ else work)/'atlas.json').write_text(json.dumps(dict(size=[AW, AH], rects=rects)), 'utf8')
for j in jobs: j.result()
height, width = atlas['alb'].shape[:2]
print(f'颜色图集 {width}×{height}，{len(X)} 点 {len(idx)} 面（躯干 {body_tris}）', {f.name:f'{f.stat().st_size//1024} KB' for f in sorted(dst.iterdir())})
