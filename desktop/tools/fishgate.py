"""重做过的鱼，要渲染才能判的静态条款（鱼类规格）：python -X utf8 tools/fishgate.py <鱼种> [--scene classic] [--only light,lamps,color,eye,rim,glass,bend,vary] [--bad]
  light  F5.1  鱼换成 18% 灰，与同一处的灰球按六个朝向比亮度，四个位置。light_original 单独复现原先正面五组读数
  lamps  F3.3  关灯后全黑（含眼睛，F2.3）；灯与室内光都减半，亮度也减半
  color  F3.3  转身 0–60°，反光层的颜色变化要明显大于别处
  eye    F2.3  镜头平移 10°，眼里高光与瞳孔相对眼球挪动
  rim    F2.2  白底、黑底各拍一次，鳍的外缘没有比膜更暗的一圈
  glass  F5.2  离前玻璃 0.5 / 2 / 5 cm，正对与 45°：轮廓没有黑线，轮廓外没有第二个影子
  bend   F4.2  模拟里出现过的最大弯曲：体积、拉伸、偶鳍穿身、眼球变形
  vary   F4.1  体长、体高比、色调逐条不同，花纹型另查展开贴图两两相关性
  --bad 同一把尺子量故意做坏的情形，每条都必须抓住（阈值标定用）
结果写 .tmp/fish/<鱼种>/gate.json，图在 .tmp/fish/<鱼种>/gate/。只看数据就能判的条款在 scripts/fish/measure.py，动态的在 fishmove.py"""
import argparse, json, os, sys
from types import SimpleNamespace
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
from driver import ROOT, Run, lum, unpack
from live import browser
from slot import hold
from waivers import same_surface, species
try: import cv2
except ImportError: sys.path.append(str(ROOT/'.tmp/stones/lib')); import cv2
EPS = 1e-6
blur = lambda a, s: cv2.GaussianBlur(a.astype('f4'), (0,0), s)


def rim_dark(img, bg, mask, tol=12, near=2.5, far=(4,10)):
    """鳍缘一圈有多少像素比里侧的膜和底色都暗 tol 级以上（%）。半透明的边只会落在膜与底色之间，比两者都暗 = 抠图留下的黑边。img、bg = 灰度图，mask = 要查的鳍。另返回这些像素的位置"""
    sil = (np.abs(img-bg)>6).astype('u1'); sil = cv2.morphologyEx(sil, cv2.MORPH_CLOSE, np.ones((3,3),'u1')); d = cv2.distanceTransform(sil, cv2.DIST_L2, 5); rim = (d>0)&(d<=near)&mask; inner = ((d>far[0])&(d<=far[1])&mask).astype('f4'); m = blur(img*inner,5)/np.maximum(blur(inner,5),1e-3); use = rim&(blur(inner,5)>0.05)
    bad = use&(img<np.minimum(m,bg)-tol); return (float(bad.sum()/use.sum()*100) if use.sum()>50 else float('nan')), bad


def line_dark(img, mask, tol=0.30):
    """轮廓线上有多少处是黑线：比里外两侧都暗 tol 以上（%）"""
    m = mask.astype('u1'); din, dout = cv2.distanceTransform(m, cv2.DIST_L2, 5), cv2.distanceTransform(1-m, cv2.DIST_L2, 5); ring = ((din>0)&(din<=1.5))|((dout>0)&(dout<=1.5))
    side = lambda z: blur(img*z,2.5)/np.maximum(blur(z,2.5),1e-3); a, b = side(((din>3)&(din<=7)).astype('f4')), side(((dout>3)&(dout<=7)).astype('f4')); return float((img[ring]<(1-tol)*np.minimum(a,b)[ring]-3).mean()*100)


def faces(N, L, ok, n=40):
    """按法线分格，每格平均亮度"""
    i = np.clip(((N[...,:2][ok]*0.5+0.5)*n).astype(int),0,n-1); k = i[:,1]*n+i[:,0]; c = np.bincount(k,minlength=n*n); s = np.bincount(k,L[ok],minlength=n*n); return np.where(c>0,s/np.maximum(c,1),np.nan), c


AX = {'+X 向右':(0,1), '−X 向左':(0,-1), '+Y 朝上':(1,1), '−Y 朝下':(1,-1), '+Z 朝前':(2,1)}


def light_surfaces(P, N, mask, radius):
    """匹配受光点。法线 N 对应的球心是 P−rN，分三组最小化同法线的球面到鱼体的距离。"""
    y,x = np.nonzero(mask)
    if not len(x): return
    centers = (P[mask]-radius*N[mask]).astype('f4')
    # 初值沿鱼身分三段。迭代抽样只用坐标和法线，最终分组与求均值使用全部像素。
    q = [a.mean(0) for a in np.array_split(centers[x.argsort()[::8]],3) if len(a)]
    for step in range(7):
        a = centers[::16] if step<6 else centers
        k = ((a[:,None]-q)**2).sum(2).argmin(1)
        q = [a[k==j].mean(0) if (k==j).any() else c for j,c in enumerate(q)]
    for j,c in enumerate(q):
        use = k==j
        if use.any():
            m = np.zeros_like(mask)
            m[y[use],x[use]] = True
            yield c.tolist(),m


XYZ = np.array([[.4124,.3576,.1805],[.2126,.7152,.0722],[.0193,.1192,.9505]])


def color_changes(xyz):
    """每组都要有五档可测色度。任一角度没有反光像素时，保留另一组的测值。"""
    out = []
    for c in xyz.transpose(1,0,2):
        d = c[:,0]+15*c[:,1]+3*c[:,2]
        if (d>0).all():
            uv = c[:,:2]*[4,9]/d[:,None]
            out.append(float(np.linalg.norm(uv[1:]-uv[0],axis=1).max()))
        else: out.append(None)
    return out


def surface_colors(samples, hi, lo):
    """F3.3 同一体表对照。只对比所有角度都看得到的躯干，各格色度按正侧面的权重聚合。"""
    colors, counts = [], []
    for uv, rgb in samples:
        u,v = np.clip((uv*512).astype(int),0,511).T
        ix = v*512+u
        n = np.bincount(ix,minlength=512**2)
        colors.append(np.stack([np.bincount(ix,w,minlength=len(n)) for w in rgb.T],1)/np.maximum(n[:,None],1))
        if not counts:
            a,b = (np.bincount(ix[m],minlength=len(n))>0 for m in (hi,lo))
            masks = [a&~b,b&~a]
            counts = [int(m.sum()) for m in masks]
        for m in masks: m &= n>0
    # u′v′ 是以 D=X+15Y+3Z 为分母的比值。整组先求颜色均值会引入各处明暗重排的影响。
    # 每格乘 D0/D 不改变其色度，也不会把黑色当成可测颜色。
    d = XYZ.T@[1.,15.,3.]
    result,coverage = [],[]
    for m,k in zip(masks,counts):
        c = np.array([a[m] for a in colors])
        w = c@d
        valid = (w>0).all(0)
        coverage.append((int(valid.sum()),k))
        if valid.any(): result.append((c[:,valid]*(w[0,valid]/w[:,valid])[...,None]).mean(1))
    return (np.stack(result,1) if len(result)==2 else None),coverage


def pattern_scores(maps,valid=None):
    """展开图从腹中线绕一周，后半幅反转后与前半幅同向。常量图按无差别处理。"""
    def corr(a,b):
        x,y = a.ravel()-a.mean(),b.ravel()-b.mean()
        scale = np.linalg.norm(x)*np.linalg.norm(y)
        return float(x@y/scale) if scale>0 else 1.
    if valid is None: valid = np.ones_like(maps[0],bool)
    # 吻端和尾柄的 UV 有收尖的三角形，图集矩形里并非每个纹素都在鱼身上。
    side = valid & valid[::-1]
    side[len(side)//2:] = False
    across = max((corr(a[valid],b[valid]) for i,a in enumerate(maps) for b in maps[:i]), default=None)
    sides = max(corr(a[side],a[::-1][side]) for a in maps)
    return across,sides


def nearest_body(body, points):
    """逐鳍点找最近体表顶点。等距时保持原 argmin 顺序，避免完整的鳍点×体表距离矩阵。"""
    try:
        from scipy.spatial import cKDTree
    except ImportError:
        return np.array([((body-p)**2).sum(1).argmin() for p in points])
    dist, idx = cKDTree(body).query(points,k=2)
    result = idx[:,0].copy()
    for i in np.flatnonzero(dist[:,0]==dist[:,1]):
        result[i] = ((body-points[i])**2).sum(1).argmin()
    return result


class Gate:
    def __init__(self, r, id, scene, bad):
        self.r, self.id, self.scene, self.bad, self.rows = r, id, scene, bad, []
        self.slice = os.environ.get('AQ_FISH_V2')=='1'
        self.out = r.out/id if self.slice else ROOT/f'.tmp/fish/{id}/gate'
        self.out.mkdir(parents=True, exist_ok=True)
        self.ev = r.ev
    def row(self, code, name, value, want, ok, note='', **data): self.rows.append(dict(code=code, name=name, value=value, want=want, ok=None if ok is None else bool(ok), note=note, **data)); print('过 ' if ok else '——' if ok is None else '没过', code, name, value, f'（{want}）', note, flush=True)
    def save(self, name, a): Image.fromarray(np.clip(a,0,255).astype('u1')).save(self.out/f'{name}{"-bad" if self.bad else ""}.png')
    def shot(self, kind, **o): return self.ev('([k,i,o])=>__dt.fishShot(k,i,o)', [kind, self.id, {'amp':0.3, **o}])
    def hide(self): self.ev("()=>{ for(const q of __dt.fish.schools){ const B=q.view.inst; for(let o=0;o<B.length;o+=32) B[o+3]=B[o+19]=0; } __dt.fish.touch(); __dt.pipe.cut(); }")
    def comp(self, n=12, mask=None, target='comp'):
        """合成后、色调映射前的线性图。只取灰球或灰鱼的包围矩形，保持采样数与像素位置不变。"""
        rect = None
        if mask is not None and mask.any():
            y,x = np.nonzero(mask)
            rect = [int(x.min()),int(y.min()),int(np.ptp(x))+1,int(np.ptp(y))+1]
        self.r.still(6,100); a = 0
        for i in range(n):
            self.ev('i=>__dt.still(200+i)', i)
            a = a+self.r.hdr(target,rect=rect)[...,:3]
        if rect is None: return a/n
        x,y,w,h = rect
        out = np.zeros((*mask.shape,3),'f4')
        out[y:y+h,x:x+w] = a/n
        return out
    def gbuf(self):
        g = [unpack(self.ev('i=>__dt.pixels("g",i)', i), t) for i,t in ((1,'<f2'),(2,'u1'),(0,'u1'))]; return g[0], g[1]/255, (g[2]/255)**2
    def mask(self,name):
        d = self.ev("__dt.labels(false,false,'silhouette')" if self.slice and name=='fish' else '__dt.labels()')
        return (np.array(d['labels'])==name)[unpack(d)[...,3].astype(int)]
    def fish(self): return self.mask('fish')
    @staticmethod
    def film(gm):
        """鳍膜 = 标识位余数 +1，与 passes.wgsl.js 同一判式。余数 −1 是鱼皮，不是鳍膜"""
        b = np.rint(gm[...,3]*255); return b-np.rint(b*64/255)*255/64>0.507
    def screen(self, n=48): self.ev('async n=>{ const d=__dt; d.pipe.cut(); for(let i=0;i<n;i++){ d.pipe.render(d.clock.t); if(i%8===7) await d.renderer.backend.device.queue.onSubmittedWorkDone(); } }', n); return self.r.screen().astype('f4')

    # ---------------- 光照 ----------------
    def spots(self):
        """四处互不重复、镜头正对看得见的位置：最亮、最暗、亮度随水波变得最厉害、最靠缸角。用灰球自己去量"""
        rv = max(0.03, 0.3*self.ev("id=>__dt.fish.schools.find(s=>s.spec.id===id).spec.L", self.id))          # 查遮挡用的球：全长的 0.3（鱼转 40° 时身子在画面上大约占这么宽）
        pts = self.ev("()=>{ const f=__dt.fish.space, P=[]; for(const z of [-0.4,0,0.45]) for(const x of [-1.75,-1.2,-0.6,0,0.6,1.2,1.75]) for(const y of [0.45,0.8,1.2]) if(f.field.dist(x,y,z)>0.16 && y-f.ground(x,z)>0.12) P.push([x,y,z]); return P; }"); self.hide(); seen = []; v = []
        for p in pts:
            self.ev("p=>{ const d=__dt; d.look([p[0],p[1],2.62],p,8); d.gauge('ball',{p,r:0.03}); }", p); s = []; t0 = self.ev('__dt.clock.t')
            for k in (0,0.35,0.8): self.ev('t=>{ __dt.clock.t=t; for(let i=0;i<3;i++) __dt.still(60+i); }', t0+k); x,y = (int(round(c)) for c in self.r.project(p,1)); s.append(float(lum(self.r.hdr(rect=[x-30,y-30,60,60])[...,:3]).mean()))
            self.ev('t=>{ __dt.clock.t=t; }', t0); n = self.mask('gauge'); R = max(n.sum(0).max(),1)/2
            if not (n.sum()>0.97*np.pi*R*R and R>20): continue
            if rv>0.03:                                                   # 大鱼：这一处要放得下整条鱼且不被前面的草挡住。原来只用 0.03 的小球查，神仙鱼（全长 0.35）被摆进草丛里，鱼身一半在叶子后面，亮度比读成 0.5 / 2.2
                self.ev("([p,r])=>{ __dt.gauge('ball',{p,r}); }", [p, rv]); self.r.still(3); n = self.mask('gauge'); R = max(n.sum(0).max(),1)/2
                if not (n.sum()>0.97*np.pi*R*R): continue
            seen.append(p); v.append(s)
        v = np.array(v); m = v.mean(1); var = v.std(1)/np.maximum(m,1e-6); score = {'强光区':m, '阴影区':-m, '光柱里':np.where(m>np.median(m),var,-1), '缸角':np.array([abs(p[0])-p[2] for p in seen])}; used = []
        for k,s in score.items(): used.append(next(int(i) for i in np.argsort(-s) if i not in used))
        print('可用位置', len(seen), {k:(seen[i],round(float(m[i]),4),f'随水波 ±{var[i]*100:.0f}%') for k,i in zip(score,used)}, flush=True); return {k:seen[i] for k,i in zip(score,used)}
    def light_original(self):
        self.light(legacy=True)

    def light(self, legacy=False):
        spots = self.spots()
        axes = AX if legacy else {**AX,'−Z 朝后':(2,-1)}
        dep = self.ev("id=>{ const s=__dt.fish.schools.find(s=>s.spec.id===id), a=__dt.fishes.find(f=>f.name==='fish_'+s.spec.model), p=a.geometry.attributes.position, f=a.geometry.attributes._fin; let lo=1e9, hi=-1e9, x0=1e9, x1=-1e9; for(let i=0;i<p.count;i++){ x0=Math.min(x0,p.getX(i)); x1=Math.max(x1,p.getX(i)); if(Math.round(f.getX(i))===0){ lo=Math.min(lo,p.getY(i)); hi=Math.max(hi,p.getY(i)); } } return (hi-lo)/(x1-x0); }", self.id)
        rb = 0.5*dep                                                  # 灰球半径 = 半个体高（体长单位）：原来按全长的 0.15，长尾、带剑的细长鱼球比鱼身粗一倍多，体素 GI 里球自己挡住自己的间接光而偏暗，比值虚高（雄剑尾 −X 1.30 → 球缩到 0.07L 只剩 1.14）
        n = 40; gy,gx = np.mgrid[0:n,0:n]
        v = np.stack([(gx+.5)/n*2-1,(gy+.5)/n*2-1],-1).reshape(-1,2)
        z = np.sqrt(np.clip(1-(v**2).sum(1),0,1))
        for k,(name,p) in enumerate(spots.items()):
            num, den, px = (dict.fromkeys(axes,0) for _ in range(3))
            # 正视与左右斜视覆盖五组，缸内朝前玻璃再量背向。两次拍摄的可见半球相反。
            for rear,turn in [(False,a) for a in (0,0.7,-0.7,np.pi)]+([] if legacy else [(True,0),(True,np.pi)]):
                self.ev("()=>{ __dt.gauge(null); __dt.set({plain:2}); }")
                L = self.shot('side',at=p,amp=0,yaw=float(turn))['L']
                if rear:
                    self.ev("""([p,L])=>{
                      const d=__dt, l=Math.min(Math.max(1.3*L,.18),p[2]+d.dims.HZ-.04);
                      d.look([p[0],p[1],p[2]-l],p,2*Math.atan(L/0.6/d.camera.aspect/2/l)*180/Math.PI);
                      d.pipe.aim.value=l;
                    }""",[p,L])
                self.r.still(3)
                NF = self.r.hdr('g',1)[...,:3]
                gm = unpack(self.ev('__dt.pixels("g",2)'),'u1')/255
                labels = self.ev('__dt.labels()'); P = unpack(labels)
                m = (np.array(labels['labels'])=='fish')[P[...,3].astype(int)]&~self.film(gm)
                F = lum(self.comp(mask=m))*(1.25 if self.bad else 1)
                m = cv2.erode(m.astype('u1'),np.ones((5,5),'u1'))>0
                if not turn and not rear: pic,ball = self.r.screen(),None
                self.hide()
                V = np.column_stack([v,-z if rear else z])
                X = np.arange(m.shape[1])[None]; hx,hz = np.cos(turn),np.sin(turn)
                def point(d): return [p[0]+d*L*hx,p[1],p[2]+d*L*hz]
                def span(d,half):
                    x0,x1 = sorted(self.r.project(point(d+e),5 if rear else 1)[0] for e in (-half,half))
                    return m&(X>=x0)&(X<x1)
                if legacy: groups = ((point(d),span(d,.15)) for d in (-.3,0,.3))
                else: groups = light_surfaces(P[...,:3],NF,span(0,.45),L*rb)
                for j,(q,seg) in enumerate(groups):
                    self.ev("([p,r])=>__dt.gauge('ball',{p,r})",[q,L*rb])
                    self.r.still(3); N = self.r.hdr('g',1)
                    if not turn and not rear and j<=1: ball = self.r.screen()
                    bm = cv2.erode(self.mask('gauge').astype('u1'),np.ones((5,5),'u1'))>0
                    if not bm.any(): continue
                    B = lum(self.comp(mask=bm))
                    f,c0 = faces(NF,F,seg); g,c1 = faces(N,B,bm); ok = (c0>3)&(c1>3)
                    for ax,(i,sg) in axes.items():
                        w = ok&(V[:,i]*sg>0.55)
                        num[ax] += float(np.sum(f[w]*c0[w]))
                        den[ax] += float(np.sum(g[w]*c0[w]))
                        px[ax] += int(np.sum(c0[w]))
            ratios = {ax:num[ax]/den[ax] if den[ax]>0 and num[ax]>0 and px[ax]>=150 else None for ax in axes}
            out = {ax:round(x,3) if x is not None else None for ax,x in ratios.items()}
            if ball is not None: self.save(f'light-{"original-" if legacy else ""}{k}', np.concatenate([pic,ball],1)[::2,::2])
            vals = [x for x in (out if legacy else ratios).values() if x is not None]
            ok = len(vals)>=(4 if legacy else 6) and min(vals)>=0.90 and max(vals)<=1.10
            label = '原正面灰鱼' if legacy else '灰鱼'
            self.row('F5.1', f'{label} / 灰球亮度比，{name} {[round(x,2) for x in p]}', out, '0.90–1.10', ok, f'各向有效像素 {px}')
        self.ev("()=>{ __dt.gauge(null); __dt.set({plain:0}); }")
    def lamps(self):
        self.shot('mouth', amp=0); self.r.still(3); m = self.fish(); keep = self.ev("()=>{ const d=__dt; return { lamp:d.F.lamp.value, room:d.F.room.value, blue:d.F.blue.value, t:d.clock.t }; }")
        # 调的是缸灯总开关 F.lamp（灯光 = lampCol × F.lamp）：岩组的背光屏也挂在它上面，原来只调 lampCol，关灯后背光屏还亮着照鱼（青鳉 4.6 倍）
        def at(k, room=None): self.ev("async ([o,k,r])=>{ const d=__dt; d.F.lamp.value=o.lamp*k; d.F.room.value=o.room*r; d.F.blue.value=o.blue*k; d.clearGI(); await d.step(150); d.clock.t=o.t+2.5; }", [keep,k,k if room is None else room]); return self.comp(8)
        full = at(1); self.save('lamps', self.r.screen()); half = at(0.5, 1 if self.bad else None); off = at(0); at(1); Lf, Lh = lum(full), lum(half)
        if self.bad: off = off+0.02*np.median(Lf[m])*m[...,None]                                     # 反例：鱼身带一点自发光
        use = m&(Lf>np.percentile(Lf[m],10)); q = Lh[use]/np.maximum(Lf[use],EPS); worst = float(np.percentile(np.abs(q/0.5-1),95)*100)
        self.row('F3.3', '灯与室内光减半，鱼身亮度的误差（%，95% 分位）', round(worst,2), '≤ 5', worst<=5, f'中位比值 {np.median(q):.4f}'); top = float(off[m].max()/np.median(Lf[m])); self.row('F3.3', '关灯后鱼身与眼睛的最亮点（占平时中位亮度）', round(top,5), '= 0（≤ 0.001）', top<=1e-3)
    def color(self):
        T = XYZ; rows = []; pics = []; sizes = []
        if self.bad: self.ev("()=>__dt.set({plain:1})")
        samples = []
        for yaw in (0,15,30,45,60):
            self.ev('()=>__dt.gauge(null)'); self.shot('side', yaw=np.radians(yaw), amp=0); self.r.still(3); _,gm,_ = self.gbuf()
            labels = self.ev('__dt.labels(false,false,"silver")'); pos = unpack(labels)
            fish = (np.array(labels['labels'])=='fish')[pos[...,3].astype(int)]
            body = fish&(pos[...,2]<=0)
            f = fish&~self.film(gm); met = gm[...,1]; xs = np.nonzero(f)[1]; a,b = np.percentile(xs,[2,98]); X = np.arange(f.shape[1])[None]; f &= (X>a+(b-a)*0.30)&(X<a+(b-a)*0.75); C = self.comp(8); hot = np.percentile(met[f],80) if not self.bad else 0
            hi, lo = f&(met>=max(hot,0.25)), f&(met<=max(np.percentile(met[f],25),0.02));
            if self.bad: ys = np.nonzero(f)[0]; mid = np.median(ys); Y = np.arange(f.shape[0])[:,None]; hi, lo = f&(Y<mid), f&(Y>=mid)
            if not samples:
                # 固定正侧面躯干分区。实测 ORM.B，不让深色斑块、鳍或眼球改变银层分位。
                silver = -pos[body,2]; window = f[body]
                cold,warm = np.percentile(silver[window],[25,80])
                masks = window&(silver>=warm),window&(silver<=cold)
            samples.append((pos[body,:2],C[body]))
            sizes.append([int(hi.sum()),int(lo.sum())])
            rows.append([C[z].mean(0)@T.T if n else np.zeros(3) for z,n in zip((hi,lo),sizes[-1])]); pics.append(self.screen(24))
        show = lambda values: [round(v,4) if v is not None else None for v in values]
        paired,coverage = surface_colors(samples,*masks)
        note = show(color_changes(paired@T.T)) if paired is not None else '无共同样本'
        R = np.array(rows); d = color_changes(R)
        y = np.round(R[:,0,1]/R[0,0,1],2).tolist() if d[0] is not None else '样本不足'
        self.save('color', np.concatenate([p[::2,::2] for p in pics],0)); self.ev("()=>__dt.set({plain:0})")
        self.row('F3.3', '转身 0–60°，反光层与其余部分的色度变化（u′v′）', show(d), '反光层 ≥ 2 倍，且 ≥ 0.01 ◇', None not in d and d[0]>=2*d[1] and d[0]>=0.01, f'反光层亮度随角度 {y}，各角度两组像素数 {sizes}。同一体表辅助读数（反光图、固定色度权重）{note}，共同格数与原格数 {coverage}', data=dict(paired=color_changes(paired@T.T) if paired is not None else None, coverage=coverage))
    def eye(self):
        s = self.shot('mouth', yaw=0, amp=0); g = self.ev("id=>{ const s=__dt.fish.schools.find(s=>s.spec.id===id), a=__dt.fishes.find(f=>f.name==='fish_'+s.spec.model), p=a.geometry.attributes._piv, f=a.geometry.attributes._fin; const P=[]; for(let i=0;i<p.count;i++) if(Math.round(f.getX(i))===6){ const v=[p.getX(i),p.getZ(i),-p.getY(i)]; if(!P.some(q=>q[2]*v[2]>0)) P.push(v); } return { P, r:a.meta.eye[0], k:s.view.k*s.sim.growth[0] }; }", self.id)
        c = next(p for p in g['P'] if p[2]>0); p0 = s['pin']['p']; at = [p0[0]+c[0]*g['k'], p0[1]+c[1]*g['k'], p0[2]+(c[2]+g['r']*0.5)*g['k']]; cam = np.array(s['pos']); tgt = np.array(at); D = cam-tgt; got = []; ims = []
        # 同机位只剥离正面玻璃反射，保留透过率、水体、角膜与成片对照。
        readings, dry, reflectance = [], [], []
        angle = 15 if self.slice else 5
        for a in ((-angle,angle) if not self.bad else (angle,angle)):
            t = np.radians(a); v = np.array([D[0]*np.cos(t)+D[2]*np.sin(t), D[1], -D[0]*np.sin(t)+D[2]*np.cos(t)])
            self.ev('([p,t,f,warp])=>__dt.look(p,warp?__dt.warpPoint(t,p,1):t,f)', [(tgt+v).tolist(), tgt.tolist(), s['fov']*0.35,self.slice])
            full = L = lum(self.comp(10,target='dof' if self.slice else 'comp'))
            if self.slice:
                try:
                    self.ev('()=>{__dt.pipe.glassReflection.value=0;__dt.pipe.cut()}')
                    L = lum(self.comp(10,target='dof'))
                    density = self.ev('()=>__dt.pipe.dens.value')
                    try:
                        self.ev('()=>{__dt.pipe.dens.value=0;__dt.pipe.cut()}')
                        isolated = lum(self.comp(10,target='dof'))
                    finally:
                        self.ev('v=>{__dt.pipe.dens.value=v}',density)
                finally:
                    self.ev('()=>{__dt.pipe.glassReflection.value=1;__dt.pipe.cut()}')
            x,y = self.r.project(at,1); x2,_ = self.r.project([at[0]+g['r']*g['k'],at[1],at[2]],1); R = abs(x2-x); Y,X = np.mgrid[0:L.shape[0],0:L.shape[1]]; d = np.hypot(X-x,Y-y)/R; e = d<0.9; iris = np.median(L[(d>0.6)&(d<0.85)]); pup = e&(d<0.75)&(L<iris*0.45); sp = blur(L,max(1,R*0.03)); top = e&(sp>=np.percentile(sp[e],98)); cen = lambda z: np.array([(X[z].mean()-x)/R,(Y[z].mean()-y)/R])
            # 固定取眼心 0.2 半径，避免只选暗像素导致越亮的瞳孔越容易被漏掉。
            core = d<0.2 if self.slice else pup
            if self.slice:
                # 输入反照率按 gAlb 的平方编码解码，沿用亮度比同一虹膜环带。
                alb = unpack(self.ev('__dt.pixels("g",0)'),'u1')[...,:3]
                ring = alb[(d>0.6)&(d<0.85)]
                reflectance.append(float(lum((ring/255)**2).max()))
                dry.append([float(isolated[core].mean()),float(np.median(isolated[(d>0.6)&(d<0.85)]))])
                readings.append([float(full[core].mean()),float(np.median(full[(d>0.6)&(d<0.85)])),float(L[core].mean()),float(iris)])
            center = cen(pup) if pup.any() else np.full(2,np.nan)
            got.append((center,cen(top),float(L[core].mean()/iris),R))
            im = self.screen(32); i,j,h = int(y),int(x),int(R*1.4); ims.append(cv2.resize(im[max(i-h,0):i+h,max(j-h,0):j+h].astype('u1'),(600,600)))
        self.save('eye', np.concatenate(ims,1)); dp, dh = (float(np.linalg.norm(got[1][k]-got[0][k])) for k in (0,1))
        if self.slice:
            self.row('V3.2','成片瞳孔、虹膜，去反射瞳孔、虹膜',readings,'只作记录',None)
            self.row('V3.2','另关体积散射的瞳孔、虹膜',dry,'仅归因，不参与门禁',None)
            self.row('V3.2','±15° 虹膜环带最大线性反照率',reflectance,'≤ 0.80',all(0<=v<=.80 for v in reflectance))
            ratios = [v[2] for v in got]
            if not np.isfinite([*ratios,dh]).all():
                self.row('V3.2','±15° 眼部掩膜',None,'瞳孔与虹膜均有样本',False)
                return
            self.row('V3.2','±15° 去前玻璃反射后瞳孔 / 虹膜线性亮度',ratios,'≤ 0.08 ◇',all(0<=v<=.08 for v in ratios))
            if np.isfinite(dp):
                self.row('V3.2','瞳孔与高光位移（眼半径）',[dp,dh],'只作记录',None)
            else:
                self.row('V3.2','瞳孔位移缺样',None,'两侧均能分离瞳孔',False)
            return
        self.row('F2.3', '镜头平移 10°，瞳孔相对眼球挪动（眼半径）', round(dp,3), '≥ 0.03 ◇', dp>=0.03); self.row('F2.3', '镜头平移 10°，高光相对眼球挪动（眼半径）', round(dh,3), '≥ 0.03 ◇', dh>=0.03, f'瞳孔亮度是虹膜的 {got[0][2]*100:.0f}%')

    # ---------------- 轮廓 ----------------
    def rim(self):
        s = self.shot('side', at=[0,1.15,0.3], amp=0); L = s['L']; res = []; pics = []
        for g in (1.0, 0.002):
            self.ev("([p,w,g])=>__dt.gauge('card',{p,w:w*2.2,h:w*1.4,glow:g})", [[0,1.15,0.3-L*0.45], L, g]); im = self.screen(64); self.hide(); bg = self.screen(24); self.shot('side', at=[0,1.15,0.3], amp=0); res.append((im@np.array([.299,.587,.114],'f4'), bg@np.array([.299,.587,.114],'f4'))); pics.append(im)
        self.ev('()=>__dt.gauge(null)'); (W,W0),(B,B0) = res; a = 1-(W-B)/np.maximum(W0-B0,1); self.r.still(3)
        if self.slice:
            # 前向鳍不写延迟材质位。重画全网格的部位标签，排除角膜和躯干。
            labels = self.ev("__dt.labels(false,false,'parts')")
            pos = unpack(labels)
            fish = (np.array(labels['labels'])=='fish')[pos[...,3].astype(int)]
            fin = fish&(pos[...,2]>=1)&(pos[...,2]<=5)
            if not fin.any(): raise ValueError('缺少前向鳍标签')
        else:
            _,gm,_ = self.gbuf()
            fish = self.fish()
            fin = fish&self.film(gm)
        thin = (a>0.04)&(cv2.dilate(fin.astype('u1'),np.ones((7,7),'u1'))>0)&~(cv2.erode((fish&~fin).astype('u1'),np.ones((3,3),'u1'))>0);          # 只查鳍：躯干的轮廓本来就比底色暗
        self.save('rim', np.concatenate(pics,0)); out = []
        if self.bad: d = cv2.distanceTransform((a>0.04).astype('u1'),cv2.DIST_L2,5); W = np.where((d>0)&(d<2)&thin, W*0.6, W); B = np.where((d>0)&(d<2)&thin, B*0.6, B)
        for n,(im,bg,pic) in enumerate(((W,W0,pics[0]),(B,B0,pics[1]))): v,bad = rim_dark(im,bg,thin); out.append(round(v,2)); pics[n] = np.where(cv2.dilate(bad.astype('u1'),np.ones((3,3),'u1'))[...,None]>0, [255,0,255], pic)
        self.save('rim-mark', np.concatenate(pics,0)[::2,::2])
        self.row('F2.2', '鳍外缘 2 像素比膜和底色都暗 12 级以上的长度占比（%），白底 / 黑底', out, '≤ 5 ◇', max(out)<=5, '标出的像素见 gate/rim-mark.png')
    def glass(self):
        rows = []; pics = []
        for sq in (True,False):
            for gap in (0.5,2,5):
                self.shot('glass', gap=gap, square=sq, amp=0); self.r.still(3); m = self.fish(); im = self.screen(); self.hide(); bg = self.screen(); g = im@np.array([.299,.587,.114],'f4')
                if self.bad: e = cv2.morphologyEx(m.astype('u1'),cv2.MORPH_GRADIENT,np.ones((3,3),'u1'))>0; g = np.where(e,g*0.4,g); gm_ = (np.roll(m,40,1)&~m)[...,None]; im = np.where(gm_, np.roll(im,40,1)*0.5+bg*0.5, im)          # 反例：黑边 + 错开 40 像素的半透明第二个影子
                far = cv2.distanceTransform(1-m.astype('u1'),cv2.DIST_L2,5); gh = ((np.abs(blur(im,1)-blur(bg,1)).max(-1)>10)&(far>5)).astype('u1'); n,lab,st,_ = cv2.connectedComponentsWithStats(gh); area = sum(int(st[i,4]) for i in range(1,n) if st[i,4]>=30)/max(m.sum(),1)*100; rows.append(('正对' if sq else '45°',gap,line_dark(g,m),float(area))); pics.append(im[::2,::2])
        self.save('glass', np.concatenate([np.concatenate(pics[:3],0),np.concatenate(pics[3:],0)],1)); self.row('F5.2', '贴玻璃：轮廓上的黑线（%）', {f'{a} {g} cm':round(d,5) for a,g,d,_ in rows}, '≤ 1 ◇', max(r[2] for r in rows)<=1); self.row('F5.2', '贴玻璃：轮廓外多出来的影子（占鱼面积 %）', {f'{a} {g} cm':round(s,5) for a,g,_,s in rows}, '≤ 2 ◇', max(r[3] for r in rows)<=2)

    # ---------------- 形变与个体 ----------------
    def bend(self):
        sw = self.ev("id=>{ const s=__dt.fish.schools.find(s=>s.spec.id===id); return __dt.fishes.find(f=>f.name==='fish_'+s.spec.model).meta.swim; }", self.id)
        def spoil(a, b, c):
            """反例：旧的侧向剪切弯法（中线被拉长、眼球跟着剪），再把身体吹胖 8%"""
            X = R.copy(); s = (sw['snout']-X[:,0])/sw['length']; e = sw['env']; X[:,2] += a*sw['amp']*(e[0]+e[1]*s+e[2]*s*s)*np.sin(2*np.pi*(s/sw['lambda']-c))+0.5*b*((s-0.35)*sw['length'])**2; X[:,1:] *= 1.08; return X
        top = self.ev("""async id=>{ const d=__dt, s=d.fish.schools.find(s=>s.spec.id===id), B=s.view.inst, n=s.spec.count, P=[]; d.pin(null); let mb=0, ma=0; for(let k=0;k<3600;k++){ d.clock.t+=1/60; d.fish.update(1/60,d.clock.t,{pellets:[],fear:k%900<120?1:0}); for(let i=0;i<n;i++){ const o=i*32, a=B[o+9], b=B[o+10]; mb=Math.max(mb,Math.abs(b)); ma=Math.max(ma,a); P.push([Math.abs(b)*0.65+a*0.3,a,b,B[o+8]%1,B[o+13]]); if(P.length>4000){ P.sort((x,y)=>y[0]-x[0]); P.length=12; } } } P.sort((x,y)=>y[0]-x[0]); return { mb, ma, P:P.slice(0,12) }; }""", self.id); k = 1
        # 拓扑不随姿态变化。细分鱼有数十万索引，逐帧经 Playwright 拆成对象会淹没 GPU 计算时间。
        def get(**o):
            data = self.ev('async ([i,o])=>JSON.stringify((await __dt.posed(i,o)).pos)', [self.id,o])
            return np.asarray(json.loads(data)).reshape(-1,3)
        rest_mesh = json.loads(self.ev('async i=>JSON.stringify(await __dt.posed(i))',self.id))
        R = np.asarray(rest_mesh['pos']).reshape(-1,3)
        F = np.asarray(rest_mesh['index']).reshape(-1,3)
        pt = np.asarray(rest_mesh['part'])
        body = F[pt[F[:,0]]==0]; vol = lambda X: abs(np.einsum('ij,ij->i',X[body[:,0]],np.cross(X[body[:,1]],X[body[:,2]])).sum()/6); e = np.unique(np.sort(np.concatenate([body[:,[0,1]],body[:,[1,2]],body[:,[2,0]]]),1),axis=0); d0 = R[e[:,0]]-R[e[:,1]]; L0 = np.linalg.norm(d0,axis=1); al = (np.abs(d0[:,0])>0.9*L0)&(L0>2e-3); dv, st, ey, pen = [], [], [], []; eyes = np.flatnonzero(pt==6); E0 = [R[eyes[R[eyes,2]*s>0]] for s in (1,-1)]
        for _,a,b,c,fl in top['P']:
            X = get(amp=a*k, bend=b*k, cyc=c)
            if self.bad: X = spoil(a, b, c)
            dv.append(abs(vol(X)/vol(R)-1)*100)
            # 盘形鱼只剪切未必超出拉伸上限。拉伸反例另沿体长放大 30%，其他反例不变。
            skin = X*[1.30,1,1] if self.bad else X
            q = np.linalg.norm(skin[e[al,0]]-skin[e[al,1]],axis=1)/L0[al]; st += [float(np.percentile(q,0.5)),float(np.percentile(q,99.5))]
            for s,z in zip((1,-1),E0): i = eyes[R[eyes,2]*s>0]; u = X[i]-X[i].mean(0); w = z-z.mean(0); ey.append(float(np.abs(np.linalg.norm(u,axis=1)/np.maximum(np.linalg.norm(w,axis=1),1e-9)-1).max()*100))
        N = np.zeros_like(R); fn = np.cross(R[body[:,1]]-R[body[:,0]],R[body[:,2]]-R[body[:,0]]); [np.add.at(N,body[:,j],fn) for j in range(3)]; bi = np.unique(body); N = N[bi]/np.maximum(np.linalg.norm(N[bi],axis=1),1e-12)[:,None]
        def apart(X,p):
            v = X[pt==p]
            j = nearest_body(X[bi],v)
            return ((v-X[bi[j]])*N[j]).sum(1)
        rest = {p:apart(R,p) for p in (4,5)}; gap = {}
        for fl in np.linspace(0,1,9):
            X = get(flap=float(fl), flapAmp=1.2, pelvic=float(fl), open=0.6)
            if self.bad: X = X.copy(); f_ = np.isin(pt,(4,5)); X[f_,2] *= 0.3                          # 反例：偶鳍压进身体
            for p in (4,5): gap.setdefault(p,[]).append(apart(X,p))
        for p,g in gap.items(): out = rest[p]>0.003; pen.append(float(-np.minimum(np.min(g,0)[out],0).min()*100))          # 鳍根本来就埋在皮下（不留缝），只查平时露在外面的鳍面
        self.row('F4.2', '最大弯曲与摆尾（60 秒里取最猛的 12 帧，含受惊）', dict(弯曲=round(top['mb']*k,3), 摆幅=round(top['ma']*k,2)), '只作记录', None); self.row('F4.2', '体积变化（%）', round(max(dv),2), '≤ 5', max(dv)<=5); self.row('F4.2', '沿体长的拉伸', [round(min(st),3),round(max(st),3)], '0.80–1.25', min(st)>=0.8 and max(st)<=1.25, '反例含沿体长拉伸 30%' if self.bad else ''); self.row('F4.2', '眼球变形（%）', round(max(ey),2), '≤ 3 ◇', max(ey)<=3); self.row('F4.2', '偶鳍扇动与收拢时，露在外面的鳍面没入身体的深度（全长 %）', round(max(pen),2), '≤ 1 ◇', max(pen)<=1)
    def vary(self):
        g = self.ev("id=>{ const s=__dt.fish.schools.find(s=>s.spec.id===id), k=s.spec.skin; return { g:Array.from(s.sim.growth.slice(0,s.spec.count)), k:{shift:0.5,hue:0.1,deep:0.05,hen:0,henFat:0,...k} }; }", self.id); n = len(g['g']); i = np.arange(n); dr = lambda a,b: (i*a+b)%1; k = g['k']; hen = dr(.6180340,.05)<k['hen']; deep = (dr(.7548777,.13)-.5)*2*k['deep']+hen*k['henFat']; lit = (dr(.6180340,.21)-.5)*0.22; tone = (dr(.3819660,.63)-.5)*k['hue']; G = np.array(g['g'])
        if self.bad: G[:] = 1; deep[:] = 0; lit[:] = 0; tone[:] = 0
        cv = float(G.std()/G.mean()*100); uniq = [len(np.unique(np.round(v,4))) for v in (G,deep,lit+tone*3)]; self.row('F4.1', '体长变异系数（%）', round(cv,1), '≥ 5', cv>=5); self.row('F4.1', '体长、体高比、色调各有几种（共几条）', [*uniq,n], '条条不同', min(uniq)==n, f'体高比 ±{np.ptp(deep)/2*100:.1f}%，明暗 ±{np.ptp(lit)/2*100:.0f}%'+(f'，雌 {int(hen.sum())} 雄 {int((~hen).sum())}' if k['hen'] else ''))

        if self.id in ('koi','gold','angelfish','panda','mandarin','idol','bannerfish','clown','pearl'):
            maps = []
            for i in range(n):
                img = unpack(self.ev('a=>__dt.pattern(...a)',[self.id,i]))
                if not i: valid = img[...,3]>0
                if not np.isfinite(img).all() or not np.array_equal(valid,img[...,3]>0) or not valid.any():
                    raise ValueError('躯干展开图不完整')
                maps.append(img[...,0].copy())
            if self.bad:
                a = maps[0][:len(maps[0])//2]
                maps = [np.concatenate([a,a[::-1]])]*n
            across,sides = pattern_scores(maps,valid)
            self.save('pattern',np.concatenate([cv2.resize(np.sqrt(a),(480,200),interpolation=cv2.INTER_AREA) for a in maps])*255)
            if across is not None: self.row('F4.1','任意两条鱼的展开贴图最大相关系数',round(across,4),'≤ 0.90',across<=0.90)
            self.row('F4.1','同一条鱼左右体侧最大相关系数',round(sides,4),'≤ 0.95',sides<=0.95)


def lamps_ok(rows):
    """关灯、减半两项照旧硬卡，缺了也不算"""
    r = [q for q in rows if q['code']=='F3.3' and not q['name'].startswith('转身')]
    return len(r)>=2 and all(q['ok'] for q in r)


def exempt(id, rows):
    """物种例外（规格 5.4 节登记）：species/<模型>.json 的 exempt 里写明条款、规则和边界。每次都按成品数据重新核验边界，边界不成立就照旧判不过；反例（--bad）不走这里"""
    model, C = species(id); A = ROOT/f'desktop/public/assets/models/fish_{model}'
    for e in C.get('exempt', []):
        hit = [q for q in rows if q['code']==e['code'] and q['name'].startswith(e['name']) and q['ok'] is False]
        if not hit: continue
        q = hit[0]; v = q['value'][0] if isinstance(q['value'], list) else q['value']; L = e['limits']
        if e['rule']=='eyeUp':                                                                      # 眼长在头顶：眼轴朝上倾得多，从缸前方看是擦着眼球看，瞳孔视差天然小
            g = json.loads((A/f'fish_{model}.gltf').read_text('utf8')); b = (A/f'fish_{model}.bin').read_bytes(); pr = g['meshes'][0]['primitives'][0]['attributes']
            def acc(k):
                a = g['accessors'][pr[k]]; w = g['bufferViews'][a['bufferView']]; n = {'VEC2':2,'VEC3':3,'VEC4':4}[a['type']]; return np.frombuffer(b, np.float32, a['count']*n, w.get('byteOffset',0)+a.get('byteOffset',0)).reshape(-1, n)
            P, F, V, E = acc('POSITION'), acc('_FIN'), acc('_PIV'), acc('_EYE'); eye = np.round(F[:,0])==6; tilt = []
            for s_ in (1,-1):
                k_ = eye & (np.sign(V[:,1])==s_); i = np.argmax(np.where(k_, E[:,2], -9)); c = V[k_][0]; ax = P[i]-np.array([c[0], c[2], -c[1]]); tilt.append(float(np.degrees(np.arcsin(ax[1]/np.linalg.norm(ax)))))
            other = [r for r in rows if r['code']==q['code'] and r is not q]; ok = min(tilt)>=L['tilt'] and v>=L['floor'] and all(r['ok'] for r in other); why = f"眼轴上倾 {min(tilt):.0f}°（≥ {L['tilt']}°），读数 {v} ≥ 下限 {L['floor']}，同条其余项{'都过' if all(r['ok'] for r in other) else '有不过'}"
        elif e['rule']=='matte':                                                                    # 哑光的鱼：强反光层面积小，转身时色度本来变化就小
            at = json.loads((ROOT/f'.tmp/fish/{model}/atlas.json').read_text('utf8')); x, y, w, h = at['rects']['body']; B = np.asarray(Image.open(A/'orm.jpg'))[y:y+h, x:x+w, 2][:, int(w*0.25):int(w*0.7)]/255; share = float((B>=0.5).mean())
            r2 = q['value'][1] if isinstance(q['value'], list) else 0; ok = v is not None and r2 is not None and share<L['share'] and v>=L['floor'] and v>=2*r2; why = f"强反光（orm.B ≥ 0.5）占中段体侧 {share*100:.1f}%（< {L['share']*100:.0f}%），读数 {v} ≥ 下限 {L['floor']}，且 ≥ 非反光区的 2 倍"
        elif e['rule']=='sameSurface': ok, why = same_surface(q, L); ok = ok and lamps_ok(rows)
        elif e['rule']=='noSilver':                                                                 # 没有强反光层：转身时反光组取不到像素，没有可比的样本
            at = json.loads((ROOT/f'.tmp/fish/{model}/atlas.json').read_text('utf8')); x, y, w, h = at['rects']['body']; B = np.asarray(Image.open(A/'orm.jpg'))[y:y+h, x:x+w, 2][:, int(w*0.25):int(w*0.7)]/255; share = float((B>=0.5).mean())
            ok = v is None and share<=L['share'] and lamps_ok(rows); why = f"强反光（orm.B ≥ 0.5）占中段体侧 {share*100:.1f}%（≤ {L['share']*100:.0f}%），反光组{'取不到像素' if v is None else f'读数 {v}'}"
        else: continue
        if ok: q['ok'] = True; q['note'] = (q['note']+'；' if q['note'] else '')+'物种例外：'+why+'。'+e['reason']; q['exempt'] = True; print('例外', q['code'], q['name'], '：', why)
        else: print('例外边界不成立，照旧判不过：', q['code'], q['name'], why)

ALL = ('light','lamps','color','eye','rim','glass','bend','vary')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument('id'); ap.add_argument('--scene', default='classic'); ap.add_argument('--only', default=','.join(ALL)); ap.add_argument('--bad', action='store_true'); ap.add_argument('--size', default='1920x1080'); ap.add_argument('--port', type=int, default=5195); ap.add_argument('--fish', default=''); ap.add_argument('--fresh', action='store_true'); a = ap.parse_args()
    hold(); r = Run(SimpleNamespace(out=str(ROOT/'.tmp/check/fishgate'), scene=a.scene, port=a.port, size=a.size, query={'fish':a.fish} if a.fish else {}), ['fishgate'])
    with sync_playwright() as p:
        b = browser(p, r, hold.index, a.fresh); r.open(b); g = Gate(r, a.id, a.scene, a.bad); r.ev("()=>{ for(const o of __dt.tank.group.children) if(/^(bubble|mote)$/.test(o.name)) o.visible=false; }"); r.ev('__dt.step(90)')
        for k in a.only.split(','): getattr(g,k)()
        r.ev("()=>{ for(const o of __dt.tank.group.children) if(/^(bubble|mote)$/.test(o.name)) o.visible=true; __dt.pin(null); }"); b.close(not r.errors)
    if g.slice:
        (g.out/'gate.json').write_text(json.dumps(g.rows,ensure_ascii=False,indent=1,default=float),'utf8')
        if r.errors: print(r.errors[:3])
        return bool(r.errors) or any(q['ok'] is a.bad for q in g.rows)
    if not a.bad: exempt(a.id, g.rows)
    f = ROOT/f'.tmp/fish/{a.id}/gate{"-bad" if a.bad else ""}.json'; old = {(q['code'],q['name']):q for q in json.loads(f.read_text('utf8'))} if f.exists() and a.only!=','.join(ALL) else {}; f.write_text(json.dumps(list((old|{(q['code'],q['name']):q for q in g.rows}).values()), ensure_ascii=False, indent=1, default=float), 'utf8')
    if log := dict.fromkeys(r.errors): print('\n'.join(log)[:3000])
    if a.bad: miss = [q['name'] for q in g.rows if q['ok']]; print('反例没抓住：' if miss else '反例全部抓住', *miss); return bool(miss)
    return any(q['ok'] is False for q in g.rows)


if __name__=='__main__': sys.exit(main())
