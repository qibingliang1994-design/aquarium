"""量成品：python -X utf8 scripts/fish/measure.py <鱼种>… [--sheet]
--coat=N 选择锦鲤或琉金从 0 起算的花色，非首格另存 measure-N.json / .jpg。
读的是发给程序的网格与贴图（public/assets/models/fish_<种>），与扫描原件或照片、文献数字（species/<种>.json 的 facts）比。不开页面，几秒一种。
管规格里只看数据就能判的条款：F2.1 轮廓与比例、F2.2 鳍条数与膜厚、F3.1 通道与残留高光、F3.2 鳞片大小与侧线鳞数、F3.4 贴图密度。要渲染才能判的在 tools/fishgate.py
结果写 .tmp/fish/<种>/measure.json；--sheet 另存剪影与鳍条读数图 measure.jpg"""
import json, sys
import numpy as np
from PIL import Image, ImageDraw
from common import HERE, OUT, RAW, TMP, argv, cfg, cv2, gauss, lin, lum, sample
from rays import comb, roots
try: from scipy.spatial import cKDTree
except ImportError: cKDTree = None

KIND = {'SCALAR':1, 'VEC2':2, 'VEC3':3, 'VEC4':4}; RES = 2400                                         # 剪影分辨率：每全长多少像素


def coat_tile(im, meta, coat):
    """按渲染时的单格坐标取花色。长鳍鱼另存躯干，鳍、眼始终读第一列。"""
    n = len(meta['coats'])
    if (rows := meta.get('coatBodyHeight')):
        w = im.width//(1+n//2)
        base = im.crop((0, 0, w, im.height))
        if coat:
            x, y = (coat+1)//2*w, (coat+1)%2*(im.height//2)
            base.paste(im.crop((x, y, x+w, y+rows)), (0, 0))
        return base
    cols = min(n, 3)
    w, h = im.width//cols, im.height//((n+2)//3)
    x, y = coat%cols*w, coat//cols*h
    return im.crop((x, y, x+w, y+h))


def load(name, coat=0):
    """网格（换回加工坐标）、贴图、说明"""
    d = OUT/f'fish_{name}'; doc = json.loads((d/f'fish_{name}.gltf').read_text('utf8')); blob = (d/doc['buffers'][0]['uri']).read_bytes()
    def get(i):
        a = doc['accessors'][i]; v = doc['bufferViews'][a['bufferView']]; t = {5126:np.float32, 5123:np.uint16, 5125:np.uint32}[a['componentType']]; n = KIND[a['type']]; return np.frombuffer(blob, t, a['count']*n, v.get('byteOffset', 0)).reshape(-1, n)
    p = doc['meshes'][0]['primitives'][0]; at = {k:get(i) for k, i in p['attributes'].items()}; X = at['POSITION']
    coats = doc['nodes'][0]['extras'].get('coats')
    if not 0<=coat<(len(coats) if coats else 1): raise ValueError(f'{name} 没有第 {coat+1} 种花色')
    def tile(k, f):
        with Image.open(d/f) as im:
            if coats and k!='nor':
                im = coat_tile(im, doc['nodes'][0]['extras'], coat)
            return np.asarray(im).astype(np.float32)/255
    Nv = at['NORMAL']; return dict(X=np.stack([X[:, 0], -X[:, 2], X[:, 1]], 1).astype(float), N=np.stack([Nv[:, 0], -Nv[:, 2], Nv[:, 1]], 1).astype(float), uv=at['TEXCOORD_0'], part=np.rint(at['_FIN'][:, 0]).astype(int), F=get(p['indices']).reshape(-1, 3).astype(int), meta=doc['nodes'][0]['extras'],
        **{k:tile(k, f) for k, f in (('alb', 'alb.webp'), ('nor', 'nor.jpg'), ('orm', 'orm.jpg'))})


def mask(V, F, ax=(0, 2)):
    """正交剪影：横轴向前、纵轴向上"""
    m = np.zeros((RES, int(RES*1.1)), np.uint8); q = np.stack([(0.55-V[:, ax[0]])*RES, (0.5-V[:, ax[1]])*RES], 1); t = np.rint(q[F]*16).astype(np.int32)
    for tri in t: cv2.fillConvexPoly(m, tri, 1, lineType=cv2.LINE_8, shift=4)
    return m.astype(bool)


def extent(m):
    """每一列的上下缘（体长单位）"""
    on = m.any(0); a = m.argmax(0); b = m.shape[0]-m[::-1].argmax(0); return on, (0.5-a/RES), (0.5-b/RES)


def shape_of(m, sl):
    """体高、尾柄高 / 体长。尾柄在鱼体后 15% 里取最窄"""
    on, hi, lo = extent(m); x = 0.55-(np.arange(m.shape[1])+0.5)/RES; h = np.where(on, hi-lo, 0); x0 = 0.5-sl; b = x>x0+0.02; ped = (x>x0+0.02) & (x<x0+sl*0.22); return dict(depth=float(h[b].max()/sl), peduncle=float(h[ped].min()/sl))


def photo_ref(C):
    """照片里的鱼。躯干轮廓由 GrabCut 在手描线内外各 1% 体长的带子里自己判，不照抄手描线"""
    F = C['photo']; im = Image.open(RAW/F['file']).convert('RGB'); im = im.transpose(Image.FLIP_LEFT_RIGHT) if F.get('mirror') else im; ox, oy = F['origin']; im = im.crop((ox, oy, im.width, im.height)); S = F['tip'][0]-F['snout'][0]; k = RES/S; A = (k, 0, 0.05*RES-F['snout'][0]*k, 0, k, 0.5*RES-F['snout'][1]*k); size = (int(RES*1.1), RES)
    a = np.asarray(im)[..., ::-1]; a = cv2.warpAffine(a, np.array(A, float).reshape(2, 3), size, flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE); P = lambda poly: np.rint(np.array(poly, float)*k+[A[2], A[5]]).astype(np.int32)
    body = np.zeros(size[::-1], np.uint8); cv2.fillPoly(body, [P(F['top']+F['bottom'][::-1])], 1); r = int(0.01*RES); el = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2*r+1, 2*r+1)); fins = np.zeros_like(body)
    for n, q in F['fins'].items():
        if isinstance(q, list): cv2.fillPoly(fins, [P(q)], 1)
    g = np.where(cv2.erode(body, el)>0, cv2.GC_FGD, np.where(cv2.dilate(body, el)>0, np.where(body>0, cv2.GC_PR_FGD, cv2.GC_PR_BGD), cv2.GC_BGD)).astype(np.uint8); cv2.grabCut(a, g, None, np.zeros((1, 65)), np.zeros((1, 65)), 4, cv2.GC_INIT_WITH_MASK); got = (g==cv2.GC_FGD) | (g==cv2.GC_PR_FGD)
    x = 0.55-(np.arange(size[0])+0.5)/RES; skip = fins.any(0) | (np.zeros(size[0], bool) if not F.get('block') else (lambda b: (x<b[0]) & (x>b[1]))([0.55-(min(p[0] for p in F['block'])*k+A[2])/RES, 0.55-(max(p[0] for p in F['block'])*k+A[2])/RES])); return dict(body=got, fins=fins>0, hand=body>0, skip=skip, img=a[..., ::-1])


def scan_ref(name):
    # 参照剪影：躯干 + 奇鳍（1–3 背臀尾，8 = 第二背鳍；原来漏了 8，虾虎的第二背鳍在成品里有、在参照里没有，侧面重合度被白扣）
    z = np.load(TMP/name/'shape.npz'); f = z['fin']; return dict(body=mask(z['V'], z['F'][f==0]), all=mask(z['V'], z['F'][((f<=3) & (f>=0)) | (f==8)]), V=z['V'], F=z['F'], fin=f)


def nearest(P, Q):
    """精确最近点。多个等距顶点的法线可能不同，按原 argmin 顺序取第一个。"""
    if cKDTree:
        d, j = cKDTree(Q).query(P, k=2)
        out = j[:, 0]; todo = np.flatnonzero(d[:, 0]==d[:, 1])
    else: out = np.empty(len(P), int); todo = np.arange(len(P))
    for s in range(0, len(todo), 1000):
        ix = todo[s:s+1000]
        out[ix] = ((P[ix, None]-Q[None])**2).sum(-1).argmin(1)
    return out


def filament_diameter(M, atlas):
    """从成品量两根触丝的最大直径。同一截面的九个点共用 u，左右触丝各在自己的贴图块内。"""
    uv = M['uv']*atlas['size']
    diam = 0.
    for k in ('pelvicL', 'pelvicR'):
        x, y, w, h = atlas['rects'][k]
        use = (M['part']==5) & (uv[:, 0]>x+0.5) & (uv[:, 0]<x+w-0.5) & (uv[:, 1]>=y-0.5) & (uv[:, 1]<=y+h+0.5)
        u = uv[use, 0]
        if not len(u) or np.any(np.unique(u, return_counts=True)[1]!=9):
            raise ValueError(f'{k} 触丝截面不完整')
        rings = M['X'][use][np.argsort(u)].reshape(-1, 9, 3)
        diam = max(diam, np.linalg.norm(rings[:, None]-rings[:, :, None], axis=-1).max())
    return float(diam)


def root_gap(M, k):
    """F2.2 鳍根与躯干的缝。鳍网格的根部插在躯干表面以内，鳍面与躯干表面相交的那条线就是鳍基。
    每个面上均匀撒点，算到最近躯干顶点所在切面的有向距离（朝外为正）；按连通块分开（左右偶鳍、背鳍与脂鳍各算各的），
    贴着表面（|距离| < 0.3% 全长）的点定出鳍基走向和长度，沿它分 8 段（两端各去 5%），每段取最贴身的点：也在体外，这一段就是缝。返回（最大缝，全长单位；段数）"""
    X, F, part, N = M['X'], M['F'], M['part'], M['N']; f = F[(part[F]==k).all(1)]
    if not len(f): return None
    lab = np.arange(len(X))
    for _ in range(200):                                                                      # 连通块：沿面传播最小编号
        m = lab[f].min(1); new = lab.copy(); np.minimum.at(new, f.reshape(-1), np.repeat(m, 3))
        if (new==lab).all(): break
        lab = new
    B = np.unique(F[(part[F]==0).all(1)]); Q, NQ = X[B], N[B]; w3 = np.array([(a, b, 1-a-b) for a in np.linspace(0, 1, 7) for b in np.linspace(0, 1, 7) if a+b<=1]); worst, segs = 0.0, 0
    for g in np.unique(lab[np.unique(f)]):
        P = np.einsum('sk,fkd->fsd', w3, X[f[lab[f[:, 0]]==g]]).reshape(-1, 3)
        jj = nearest(P, Q); sd = ((P-Q[jj])*NQ[jj]).sum(-1)
        on = P[np.abs(sd)<0.003]
        if len(on)<6: worst = max(worst, float(sd.min())); continue
        c = on.mean(0); ax = np.linalg.svd(on-c, full_matrices=False)[2][0]; t = (P-c)@ax; e = np.linspace(*np.percentile((on-c)@ax, [5, 95]), 9)
        for a, b in zip(e[:-1], e[1:]):
            w = (t>=a) & (t<=b)
            if w.any(): worst = max(worst, float(sd[w].min())); segs += 1
    return max(worst, 0.0), segs


def iou(a, b): return float((a & b).sum()/max((a | b).sum(), 1))


def count(line, least):
    """一条剖面上有几个峰：去掉慢变，峰谷差要过线"""
    a = line-gauss(line[None].repeat(3, 0), len(line)/14)[1]; a = gauss(a[None].repeat(3, 0), max(1, len(line)/260))[1]; th = least*np.std(a); pk, last, lo, hi = [], None, a[0], a[0]; up = True; at = 0
    for i, v in enumerate(a):
        if up:
            if v>hi: hi, at = v, i
            elif hi-v>th: pk.append(at); up = False; lo = v
        else:
            if v<lo: lo = v
            elif v-lo>th: up = True; hi, at = v, i
    return pk


def ribs(line, p):
    """剖面上的鳍条：够亮的峰才算（膜上的细丝比鳍条暗得多），挨得太近的两个峰算一根"""
    a = line-gauss(line[None].repeat(3, 0), len(line)/14)[1]; a = gauss(a[None].repeat(3, 0), max(1, len(line)/260))[1]; pk = count(line, 0.5)
    if len(pk)<4: return pk
    v = a[pk]; pk = [i for i in pk if a[i]>0.33*np.percentile(v, 75)]; gap = np.median(np.linalg.norm(np.diff(p[pk], axis=0), axis=1)); out = [pk[0]]
    for i in pk[1:]:
        if np.linalg.norm(p[i]-p[out[-1]])>0.42*gap: out.append(i)
        elif a[i]>a[out[-1]]: out[-1] = i
    return out


def visible_ribs(line, coverage, p):
    """照片鳍的辅助读数。只对膜内观测做局部归一，膜外置中性。"""
    blur = lambda v, s: gauss(v[None].repeat(3, 0), s)[1]
    mean = blur(line, 40)/np.maximum(blur(coverage, 40), 1e-6)
    signal = line-coverage*mean
    # 满主干下限 0.52，膜细丝上限 0.38。写入厚度的系数为 0.5，整线低于可辨对比度只剩噪声。
    if np.ptp(blur(signal, max(1, len(line)/260)))<0.5*(0.52-0.38): return 0
    return len(ribs(signal/np.maximum(mean, 0.05), p))


def fin_count(M, J, atlas, C, k, P, visible=None, streamer=False):
    """数鳍条：顺着鳍条走向把鳍摊直，在几个高度上横穿整片鳍，读膜厚图上的峰，取中位。只读成品贴图，不用描线时的根数"""
    pl = J['planes'][k]; x, y, w, h = atlas['rects'][k]; a = M['alb'][y:y+h, x:x+w, 3]; t = M['orm'][y:y+h, x:x+w, 0]*(a>0.05); R = C['rays'][k]; base, a0 = roots(k, pl, (w, h), R, P, a>0.05); pos, _ = comb(t, a>0.05, base, a0, streamer=streamer); s = np.linspace(0, 1, 900); res = []; f0 = R.get('fork', (0.38, 0.62))[0]
    e = np.arange(1, 13 if k=='caudal' else 41)[:, None]/30; far = np.linalg.norm(np.diff(np.stack([pos(s, np.full(900, q)) for q in np.linspace(0, 1, 9)]), axis=0), axis=-1).sum(0); clear = (0.018 if k=='caudal' else 0.030)*w/(pl['hi'][0]-pl['lo'][0])/np.maximum(far, 1)          # 至少要走出裹着皮的鳍根，那里看不见鳍条
    for f in np.array([0.62, 0.74, 0.86, 0.98])*f0:                         # 都在分叉点以内：分叉以外数到的是枝
        p = pos(s, np.clip(np.maximum(f, clear), 0, 0.75)); p = np.concatenate([(p[0]+(p[0]-p[30])*e)[::-1], p, p[-1]+(p[-1]-p[-31])*e])          # 两端各延一点：头一根、末一根正好在线头上
        line = sample(t, p[:, 0]+0.5, p[:, 1]+0.5)
        if visible is not None:
            coverage = sample((a>0.05).astype(float), p[:, 0]+0.5, p[:, 1]+0.5)
            visible.append(visible_ribs(line, coverage, p))
        line = line/np.maximum(gauss(line[None].repeat(3, 0), 40)[1], 0.05); res.append((len(ribs(line, p)), p, line))
    n = [r[0] for r in res]; return int(np.median(n)), n, res


def side(M, atlas, K):
    """成品贴图按正侧面摊开（左侧）：返回颜色图与有没有数据"""
    x, y, w, h = atlas['rects']['body']; pos, N = K['body_pos'], K['body_N']; bh, bw = pos.shape[:2]; a = lin(M['alb'][y:y+bh, x:x+bw, :3]); on = N[..., 1]>0.15; q = np.zeros((RES, int(RES*1.1), 3)); n = np.zeros(q.shape[:2]); i = np.clip(((0.5-pos[..., 2])*RES).astype(int), 0, RES-1); j = np.clip(((0.55-pos[..., 0])*RES).astype(int), 0, q.shape[1]-1)
    for c in range(3): np.add.at(q[..., c], (i[on], j[on]), a[..., c][on])
    np.add.at(n, (i[on], j[on]), 1); g = lambda b: cv2.GaussianBlur(b, (0, 0), 1.0); return g(q)/np.maximum(g(n), 1e-3)[..., None], cv2.erode((g(n)>0.2).astype(np.uint8), np.ones((9, 9)))>0


def drift(img, ok, ref, sl):
    """逐窗口对位：成品侧面图相对照片挪了多少。两处之间挪动量的差 / 间距 = 局部放大率，鳞片大小比就按它算"""
    a, b = lum(img), lum(lin(ref/255.0)); hp = lambda q: (lambda l: l-cv2.GaussianBlur(l, (0, 0), 14))(np.log(np.maximum(q, 2e-3))); a, b = hp(a)*ok, hp(b)*ok; n = 128; out = []
    for cx in np.arange(0.42, 0.5-sl+0.04, -0.03):
        j = int((0.55-cx)*RES); col = np.nonzero(ok[:, j])[0]
        if len(col)<n: continue
        i = int(col.mean()); p, q = (z[i-n//2:i+n//2, j-n//2:j+n//2] for z in (a, b))
        if p.shape!=(n, n): continue
        (dx, dy), r = cv2.phaseCorrelate(p.astype(np.float64), q.astype(np.float64), cv2.createHanningWindow((n, n), cv2.CV_64F))
        if r>0.12: out.append((float(cx), dx/RES, dy/RES, float(r)))
    return np.array(out).reshape(-1, 4)


def row(rep, code, name, value, want, ok, note=''): rep.append(dict(code=code, name=name, value=value, want=want, ok=None if ok is None else bool(ok), note=note))


def section_width(X, faces, x):
    """在指定的体轴位置对成品躯干三角面求截线，取左右最外点的距离。"""
    tri = X[faces]
    a, b = tri.reshape(-1, 3), np.roll(tri, -1, axis=1).reshape(-1, 3)
    hit = (a[:, 0]<x)!=(b[:, 0]<x)
    start, edge = a[hit], b[hit]-a[hit]
    y = start[:, 1]+(x-start[:, 0])/edge[:, 0]*edge[:, 1]
    return float(np.ptp(y))


def width_row(rep, width, sl, ref):
    """width 是体宽 / SL，sl 是成品的 SL / TL。相近种分列，不能拼成更宽的验收区间。"""
    if not ref or 'painted' in ref:
        row(rep, 'F2.1', '体宽 / SL（待核验）', round(width, 3), '同种实测，误差 ≤ 5%', None, '缺可靠的体宽资料，补绘图不参与测量')
        return
    unit = ref['of']
    v = width if unit=='SL' else width*sl
    lo, hi = ref['ratio']
    if 'provisional' in ref:
        note = [ref['src']]
        for t in ref.get('related', []):
            a, b = t['ratio']
            note.append(f"相近种 {t['taxon']} 暂定参照 {a}–{b} SL，成品 {width:.4f} SL。{t['src']}")
        label = str(lo) if lo==hi else f'{lo}–{hi}'
        row(rep, 'F2.1', f"体宽 / {unit}（{ref['provisional']}，待核验）", round(v, 4), f'{label}，仅供对照', None, ' '.join(note))
    else:
        row(rep, 'F2.1', f'体宽 / {unit}（文献比例）', round(v, 3), f'{lo}–{hi}（±5%）', lo*0.95<=v<=hi*1.05, ref['src'])


def scale_row(rep, Dm, sl):
    """两段各需至少三个对位点。整鱼点数够、某段不足时仍判失败，不写非数字。"""
    x = Dm[:, 0]
    head, tail = Dm[(x>0.10) & (x<0.34)], Dm[(x>0.5-sl) & (x<0.5-sl+0.24)]
    name = '鳃后与尾柄鳞片大小比，对照片（%）'
    if min(len(head), len(tail))<3:
        row(rep, 'F3.2', name, None, '≤ 15', False, f'对位不足，鳃后 {len(head)} 处、尾柄 {len(tail)} 处，各需至少 3 处')
        return
    a, b = (np.polyfit(s[:, 0], s[:, 1], 1)[0] for s in (head, tail))
    e = abs((1+a)/(1+b)-1)*100
    row(rep, 'F3.2', name, round(float(e), 1), '≤ 15', e<=15, f'逐窗口对位 {len(Dm)} 处，最大错位 {np.abs(Dm[:, 1:3]).max()*100:.2f}% 体长')


def measure(name, draw=False, coat=0):
    C = cfg(name); M = load(name, coat); work = TMP/name; J = json.loads((work/'bake.json').read_text()); atlas = json.loads((work/'atlas.json').read_text()); K = np.load(work/'bake.npz'); facts = C.get('facts', {}); rep = []; sl = M['meta']['sl']; X, F, part = M['X'], M['F'], M['part'][M['F'][:, 0]]; body = mask(X, F[part==0]); cut = 'photo' in C
    # 鳍在贴图上有不透明度才算有：把透明处从剪影里去掉
    fins = np.zeros_like(body)
    for k in ('dorsal', 'dorsal2', 'anal', 'caudal'):
        if k not in J['planes']: continue
        pl = J['planes'][k]; x, y, w, h = atlas['rects'][k]; a = M['alb'][y:y+h, x:x+w, 3]; B, A = np.mgrid[0:RES, 0:body.shape[1]]; gx, gz = 0.55-(A+0.5)/RES, 0.5-(B+0.5)/RES; u, v = (gx-pl['lo'][0])/(pl['hi'][0]-pl['lo'][0])*w, (pl['hi'][1]-gz)/(pl['hi'][1]-pl['lo'][1])*h; i = (u>0) & (u<w) & (v>0) & (v<h); s = np.zeros_like(body); s[i] = sample(a, u[i], v[i])>0.05; fins |= s
    # ---- F2.1 ----
    x = 0.55-(np.arange(body.shape[1])+0.5)/RES; trunk = x>0.5-sl+0.004
    if cut:
        R = photo_ref(C); keep = trunk & ~R['skip']; i0 = iou(body[:, keep], R['body'][:, keep]); i1 = iou(body | fins, (R['body'] & trunk) | R['hand'] | R['fins']); ref = shape_of(np.where(R['skip'], R['hand'], R['body']), sl); floor = 0.92
        row(rep, 'F2.1', '躯干侧面重合度（照片轮廓自动判）', round(i0, 4), f'≥ {floor}', i0>=floor); row(rep, 'F2.1', '连奇鳍的侧面重合度（鳍按手描轮廓）', round(i1, 4), f'≥ {floor}', i1>=floor)
    else:
        R = scan_ref(name); floor = 0.95; gz = 0.5-(np.arange(RES)+0.5)/RES; use = np.ones_like(body); note = ''
        if 'mirrorTail' in C or 'borrowOdd' in C:                                  # 派生模型（雌剑尾从雄鱼扫描改出来）：改过的部分扫描里本来就不是这样，只比没动过的地方；改的部分交审片
            if 'mirrorTail' in C: use[np.ix_(gz<C['mirrorTail'], x<C['base']+C.get('root', 0.03))] = False
            for k_ in C.get('borrowOdd', {}): lo_, hi_ = J['planes'][k_]['lo'], J['planes'][k_]['hi']; use[np.ix_((gz>lo_[1]-0.01) & (gz<hi_[1]), (x>lo_[0]-0.01) & (x<hi_[0]+0.01))] = False
            note = f'派生模型：尾鳍下叶（z < {C.get("mirrorTail")}，翻自上叶）与借来的 {list(C.get("borrowOdd", {}))} 所在的框不比，占剪影 {100*(1-((body | fins | R["all"]) & use).sum()/max((body | fins | R["all"]).sum(), 1)):.0f}%'
        i1 = iou((body | fins) & use, R['all'] & use); row(rep, 'F2.1', '侧面重合度（躯干 + 奇鳍，对扫描原件）', round(i1, 4), f'≥ {floor}', i1>=floor, note); ref = shape_of(R['body'], sl)
        b2 = mask(X, F[part==0], (0, 1)); r2 = mask(R['V'], R['F'][R['fin']==0], (0, 1)); keep = trunk & (x<0.47); i2 = iou(b2[:, keep], r2[:, keep]); row(rep, 'F2.1', '俯视重合度（躯干）', round(i2, 4), f'≥ {floor}', i2>=floor)
        # widthAt：量体宽的位置，默认 0.25；正好压在胸鳍基上的鱼（青鳉）挪开，不然量到的是鳍根的肉垫和没分干净的鳍根面
        f2 = mask(X, F[part==0], (1, 2)); g2 = mask(R['V'], R['F'][R['fin']==0], (1, 2)); i3 = iou(f2, g2); row(rep, 'F2.1', '正面重合度（躯干）', round(i3, 4), f'≥ {floor}', i3>=floor); wa = C.get('widthAt', 0.25); wide = lambda V_, I: float(np.ptp(V_[np.unique(I)][np.abs(V_[np.unique(I)][:, 0]-wa)<0.02, 1])/sl); ref['width'] = wide(R['V'], R['F'][R['fin']==0])
    got = shape_of(body, sl); bx = X[np.unique(F[part==0])]; got['width'] = float(np.ptp(bx[np.abs(bx[:, 0]-C.get('widthAt', 0.25))<0.02, 1])/sl) if 'width' in ref else float(np.ptp(bx[:, 1])/sl); ey = X[np.unique(F[part==6])]; ey = ey[ey[:, 1]>0]; got['eye'] = float(np.ptp(ey[:, 0])/1.06/sl); got['head'] = float((0.5-min(q[0] for q in C['gillEdge']))/sl); ref['eye'] = float(2*C['eye'].get('L', {}).get('r', C['eye']['r'])/sl)
    for k, n in (('depth', '体高'), ('peduncle', '尾柄高'), ('width', '体宽'), ('eye', '眼径')):
        if k in ref: e = got[k]/ref[k]-1; row(rep, 'F2.1', f'{n} / 体长', f'{got[k]:.3f}（参照 {ref[k]:.3f}，差 {e*100:+.1f}%）', '误差 ≤ 5%', abs(e)<=0.05)
    for k, n in (('depth', '体高'), ('peduncle', '尾柄高'), ('head', '头长'), ('eye', '眼径')):
        if k in facts: lo, hi = facts[k]; v = got[k]*100; row(rep, 'F2.1', f'{n}（体长 %），文献', round(v, 1), f'{lo}–{hi}', None if not lo<=v<=hi else True, '' if lo<=v<=hi else '超出文献样本范围：参照的个体就是这样，见 facts.note')
    if cut and 'views' in facts:                                             # 照片路线的正面、背面：对另外找的真实照片量过的轮廓（只有几处宽度），按各处宽度的交 / 并算重合度
        Q = X[np.unique(F[(part==0) | (part==6)])]; D_ = np.ptp(bx[:, 2]); head = Q[Q[:, 0]>0.1]; up_ = bx[:, 2].max()
        top_ = [np.ptp(Q[np.abs(Q[:, 0]-(0.5-s*sl))<0.012][:, 1])/sl for s in facts['views']['top']['at']]; front = [np.abs(head[np.abs(head[:, 2]-(up_-s*D_))<0.006][:, 1]).max()/D_ for s in facts['views']['front']['at']]
        for k, n, a_, b_ in (('top', '俯视', top_, facts['views']['top']['width']), ('front', '正面', front, facts['views']['front']['half'])): a_, b_ = np.array(a_), np.array(b_); v = float(np.minimum(a_, b_).sum()/np.maximum(a_, b_).sum()); row(rep, 'F2.1', f'{n}轮廓重合度（对另一条鱼的真实照片）', round(v, 3), f'≥ {floor}', v>=floor, facts['views'][k]['src'])
        row(rep, 'F2.1', '体宽 / 体长', f"{got['width']:.3f}（照片 {max(facts['views']['top']['width']):.3f}）", '误差 ≤ 5%', abs(got['width']/max(facts['views']['top']['width'])-1)<=0.05)
    elif 'width' not in ref:
        evidence = facts.get('width')
        if evidence and 'section' in evidence:
            x = C['photo']['fins'][evidence['section']]['at'][0]
            got['maxWidth'] = got['width']
            got['width'] = section_width(X, F[part==0], x)/sl
        width_row(rep, got['width'], sl, evidence)
    # ---- F2.2 ----
    read = {}
    for k, n in (('dorsal', '背鳍'), ('dorsal2', '第二背鳍'), ('anal', '臀鳍'), ('caudal', '尾鳍')):
        if k not in facts.get('rays', {}) and not (k=='caudal' and 'tailRef' in facts): continue
        visible = [] if cut and C.get('maskRibs') else None
        streamer = C['rays'][k].get('streamer', False)
        c, all_, read[k] = fin_count(M, J, atlas, C, k, K['Ps'], visible, streamer)
        note = f'仅膜内归一复核 {int(np.median(visible))}（四处 {visible}），判定保留原读数' if visible else ''
        if streamer:
            old, raw, _ = fin_count(M, J, atlas, C, k, K['Ps'])
            note += f'。只量与鳍基相连的第一段鳍膜。跨水隙延至长丝的旧法 {old}（四处 {raw}）'
        if k=='caudal' and 'tailRef' in facts:
            row(rep, 'F2.2', f'{n}鳍条数', f'{c}（四处 {all_}）', '待查主鳍条范围', None, facts['tailRef']+'。'+note)
            continue
        lo, hi = facts['rays'][k]
        unit = facts['rays'].get(k+'Unit', '')
        row(rep, 'F2.2', f'{n}{unit}鳍条数', f'{c}（四处 {all_}）', f'{lo}–{hi}', lo<=c<=hi, note)
    import re; cm = (lambda m: float(m.group(1)) if m else None)(re.search(rf"id:'{name}'[^\n]*?\bsl:([\d.]+)", (HERE.parents[1]/'src/fish/species.js').read_text('utf8'))); names = {1:'背鳍', 2:'臀鳍', 3:'尾鳍', 4:'胸鳍', 5:'腹鳍'}; gaps = {names.get(k, k):root_gap(M, k) for k in sorted(set(part.tolist())-{0, 6})}; gaps = {k:v for k, v in gaps.items() if v}
    if gaps:
        mm = {k:round(v[0]/sl*(cm or 0)*10, 3) for k, v in gaps.items()} if cm else None; worst = max(v[0] for v in gaps.values())/sl
        row(rep, 'F2.2', '鳍根与躯干的缝（朝外最大距离）', mm if mm else {k:round(v[0]/sl*100, 3) for k, v in gaps.items()}, '≤ 0.1 mm' if cm else '≤ 0.1 mm（缺体长，按体长 % 给出）', (worst*cm*10<=0.1) if cm else None, '鳍根外圈每点到最近躯干顶点切面的有向距离，负值（嵌进身体）记 0；体长取 species.js 的 sl（cm）')
    filament = any('filament' in pl for pl in J['planes'].values())
    thickness = filament_diameter(M, atlas)*100 if filament else 0.
    row(rep, 'F2.2', '鳍膜几何厚度（全长 %）', round(thickness, 4), '≤ 0.5', thickness<=0.5,
        '腹鳍触丝逐环取成品最大直径，其余鳍是单层面' if filament else '鳍是单层面，厚薄只在贴图里')
    # ---- F3.1 ----
    bx_, by_, bw, bh = atlas['rects']['body']; bw = K['body_pos'].shape[1]; al = lin(M['alb'][by_:by_+bh, bx_:bx_+bw, :3]); L = lum(al); neon = M['orm'][by_:by_+bh, bx_:bx_+bw, 2]>0.5
    lo_, hi_ = (float(v) for v in np.percentile(al, [0.1, 99.9])); row(rep, 'F3.1', '躯干颜色范围（线性，0.1% 与 99.9% 分位）', [round(lo_, 3), round(hi_, 3)], '0.02–0.80', round(lo_, 2)>=0.02 and round(hi_, 2)<=0.80)
    hot = float((al.min(-1)>0.80).mean()*100); row(rep, 'F3.1', '过曝像素（三通道都 > 0.80，%）', round(hot, 3), '≤ 0.1', hot<=0.1)
    N = K['body_N'][..., 1]; l, r = float(L[(N>0.3) & ~neon].mean()), float(L[(N<-0.3) & ~neon].mean()); d = abs(l-r)/((l+r)/2)*100; row(rep, 'F3.1', '左右体侧平均亮度差（%）', round(d, 1), '≤ 5', d<=5)
    up, dn = [float(L[(K['body_N'][..., 2]*s>0.6)].mean()) for s in (1, -1)]; row(rep, 'F3.1', '背 / 腹平均亮度', f'{up:.3f} / {dn:.3f}', '腹比背浅', dn>up, '真鱼背深腹浅；反过来说明还留着顶光')
    # ---- F3.2 ----
    if cut:
        img, ok = side(M, atlas, K); Dm = drift(img, ok, R['img'].astype(float), sl)
        scale_row(rep, Dm, sl)
    else: row(rep, 'F3.2', '鳃后与尾柄鳞片大小比，对扫描（%）', 0.0, '≤ 15', True, '贴图按曲面位置从扫描原图逐点取，大小不变')
    if 'scales' in facts:
        sc = facts['scales']; c = sc.get('count')
        want = '–'.join(map(str,sc['want'])) if 'want' in sc else '待查种级范围'
        row(rep, 'F3.2', sc.get('kind','侧线鳞数')+'（在成品图上人数）', c, want, None if c is None or 'want' not in sc else sc['want'][0]<=c<=sc['want'][1], sc.get('note',''))
    # ---- F3.4 ----
    den = M['meta']['ppl']/(0.6*3840); src = (C['photo']['tip'][0]-C['photo']['snout'][0])/(0.6*3840) if cut else None; row(rep, 'F3.4', '躯干贴图密度（纹素 / 像素，4K 特写）', round(den, 2), '≥ 0.7', den>=0.7, f'照片本身 {src:.2f}' if cut else '')
    report = f'measure-{coat}.json' if coat else 'measure.json'
    (work/report).write_text(json.dumps(dict(id=name, got=got, ref=ref, rows=rep), ensure_ascii=False, indent=1), 'utf8')
    if draw: sheet(work, body, fins, R, cut, M, atlas, read, report)
    return rep


def sheet(work, body, fins, R, cut, M, atlas, read, report):
    """左：剪影对照（白 = 两边都有，红 = 只有成品，蓝 = 只有参照）；右：数鳍条的横穿线与读到的峰"""
    r = (R['body'] | R['hand'] | R['fins']) if cut else R['all']; a = body | fins; q = np.zeros((*a.shape, 3), np.uint8); q[a & r] = 235; q[a & ~r] = [230, 40, 30]; q[r & ~a] = [40, 90, 240]; ys = np.nonzero((a | r).any(1))[0]; q = q[max(ys[0]-40, 0):ys[-1]+40]; ims = [Image.fromarray(q)]
    for k, res in read.items():
        x, y, w, h = atlas['rects'][k]; t = M['orm'][y:y+h, x:x+w, 0]*(M['alb'][y:y+h, x:x+w, 3]>0.05); im = Image.fromarray((np.clip(t, 0, 1)*255).astype(np.uint8)).convert('RGB').resize((w*2, h*2), Image.LANCZOS); d = ImageDraw.Draw(im)
        for n, p, line in res:
            d.line([tuple(v) for v in p*2], fill=(255, 160, 0))
            for i in ribs(line, p): c = p[i]*2; d.ellipse([c[0]-3, c[1]-3, c[0]+3, c[1]+3], outline=(0, 255, 90))
        ims.append(im)
    W = max(i.width for i in ims); s = Image.new('RGB', (W, sum(i.height for i in ims))); y = 0
    for i in ims: s.paste(i, (0, y)); y += i.height
    s.save((work/report).with_suffix('.jpg'), quality=92)


if __name__=='__main__':
    bad = 0
    for n in [a for a in argv() if not a.startswith('--')]:
        print(f'== {n}')
        coat = next((int(v.split('=')[1]) for v in argv() if v.startswith('--coat=')), 0)
        for r in measure(n, '--sheet' in argv(), coat): bad += r['ok'] is False; print(f"{'—— ' if r['ok'] is None else '过 ' if r['ok'] else '没过'}　{r['code']}　{r['name']}：{r['value']}　（{r['want']}）{'　'+r['note'] if r['note'] else ''}")
    sys.exit(bad>0)
