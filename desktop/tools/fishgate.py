"""重做过的鱼，要渲染才能判的静态条款（鱼类规格）：python -X utf8 tools/fishgate.py <鱼种> [--scene classic] [--only light,lamps,color,eye,rim,glass,bend,vary] [--bad]
  light  F5.1  鱼换成 18% 灰，与同一处的灰球按朝向比亮度，四个位置
  lamps  F3.3  关灯后全黑（含眼睛，F2.3）；灯与室内光都减半，亮度也减半
  color  F3.3  转身 0–60°，反光层的颜色变化要明显大于别处
  eye    F2.3  镜头平移 10°，眼里高光与瞳孔相对眼球挪动
  rim    F2.2  白底、黑底各拍一次，鳍的外缘没有比膜更暗的一圈
  glass  F5.2  离前玻璃 0.5 / 2 / 5 cm，正对与 45°：轮廓没有黑线，轮廓外没有第二个影子
  bend   F4.2  模拟里出现过的最大弯曲：体积、拉伸、偶鳍穿身、眼球变形
  vary   F4.1  素色群游鱼的体长、体高比、色调逐条不同
  --bad 同一把尺子量故意做坏的情形，每条都必须抓住（阈值标定用）
结果写 .tmp/fish/<鱼种>/gate.json，图在 .tmp/fish/<鱼种>/gate/。只看数据就能判的条款在 scripts/fish/measure.py，动态的在 fishmove.py"""
import argparse, json, sys
from types import SimpleNamespace
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
from driver import ROOT, Run, lum, unpack
from live import browser
from slot import hold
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
    i = np.clip(((N[...,:2]*0.5+0.5)*n).astype(int),0,n-1); k = (i[...,1]*n+i[...,0])[ok]; c = np.bincount(k,minlength=n*n); s = np.bincount(k,L[ok],minlength=n*n); return np.where(c>0,s/np.maximum(c,1),np.nan), c


AX = {'+X 向右':(0,1), '−X 向左':(0,-1), '+Y 朝上':(1,1), '−Y 朝下':(1,-1), '+Z 朝前':(2,1)}


class Gate:
    def __init__(self, r, id, scene, bad): self.r, self.id, self.scene, self.bad, self.rows = r, id, scene, bad, []; self.out = ROOT/f'.tmp/fish/{id}/gate'; self.out.mkdir(parents=True, exist_ok=True); self.ev = r.ev
    def row(self, code, name, value, want, ok, note=''): self.rows.append(dict(code=code, name=name, value=value, want=want, ok=None if ok is None else bool(ok), note=note)); print('过 ' if ok else '——' if ok is None else '没过', code, name, value, f'（{want}）', note, flush=True)
    def save(self, name, a): Image.fromarray(np.clip(a,0,255).astype('u1')).save(self.out/f'{name}{"-bad" if self.bad else ""}.png')
    def shot(self, kind, **o): return self.ev('([k,i,o])=>__dt.fishShot(k,i,o)', [kind, self.id, {'amp':0.3, **o}])
    def hide(self): self.ev("()=>{ for(const q of __dt.fish.schools){ const B=q.view.inst; for(let o=0;o<B.length;o+=32) B[o+3]=B[o+19]=0; } __dt.fish.touch(); __dt.pipe.cut(); }")
    def comp(self, n=12):
        """合成后、色调映射前的线性图，n 个采样平均"""
        self.ev('n=>{ for(let i=0;i<6;i++) __dt.still(100+i); }', n); a = 0
        for i in range(n): self.ev('i=>__dt.still(200+i)', i); a = a+self.r.hdr('comp')[...,:3]
        return a/n
    def gbuf(self):
        g = [unpack(self.ev('i=>__dt.pixels("g",i)', i), t) for i,t in ((1,'<f2'),(2,'u1'),(0,'u1'))]; return g[0], g[1]/255, (g[2]/255)**2
    def fish(self): return self.r.labels()[1]=='fish'
    def film(self, gm): b = np.rint(gm[...,3]*255).astype(int); return ~np.isin(b, np.rint(np.arange(64)/64*255).astype(int))
    def screen(self, n=48): self.ev('async n=>{ const d=__dt; d.pipe.cut(); for(let i=0;i<n;i++){ d.pipe.render(d.clock.t); if(i%8===7) await d.renderer.backend.device.queue.onSubmittedWorkDone(); } }', n); return self.r.screen().astype('f4')

    # ---------------- 光照 ----------------
    def spots(self):
        """四处互不重复、镜头正对看得见的位置：最亮、最暗、亮度随水波变得最厉害、最靠缸角。用灰球自己去量"""
        rv = max(0.03, 0.3*self.ev("id=>__dt.fish.schools.find(s=>s.spec.id===id).spec.L", self.id))          # 查遮挡用的球：全长的 0.3（鱼转 40° 时身子在画面上大约占这么宽）
        pts = self.ev("()=>{ const f=__dt.fish.space, P=[]; for(const z of [-0.4,0,0.45]) for(const x of [-1.75,-1.2,-0.6,0,0.6,1.2,1.75]) for(const y of [0.45,0.8,1.2]) if(f.field.dist(x,y,z)>0.16 && y-f.ground(x,z)>0.12) P.push([x,y,z]); return P; }"); self.hide(); seen = []; v = []
        for p in pts:
            self.ev("p=>{ const d=__dt; d.look([p[0],p[1],2.62],p,8); d.gauge('ball',{p,r:0.03}); }", p); s = []; t0 = self.ev('__dt.clock.t')
            for k in (0,0.35,0.8): self.ev('t=>{ __dt.clock.t=t; for(let i=0;i<3;i++) __dt.still(60+i); }', t0+k); L = lum(self.r.hdr('comp')[...,:3]); x,y = (int(round(c)) for c in self.r.project(p,1)); s.append(float(L[y-30:y+30,x-30:x+30].mean()))
            self.ev('t=>{ __dt.clock.t=t; }', t0); n = self.r.labels()[1]=='gauge'; R = max(n.sum(0).max(),1)/2
            if not (n.sum()>0.97*np.pi*R*R and R>20): continue
            if rv>0.03:                                                   # 大鱼：这一处要放得下整条鱼且不被前面的草挡住。原来只用 0.03 的小球查，神仙鱼（全长 0.35）被摆进草丛里，鱼身一半在叶子后面，亮度比读成 0.5 / 2.2
                self.ev("([p,r])=>{ __dt.gauge('ball',{p,r}); }", [p, rv]); self.r.still(3); n = self.r.labels()[1]=='gauge'; R = max(n.sum(0).max(),1)/2
                if not (n.sum()>0.97*np.pi*R*R): continue
            seen.append(p); v.append(s)
        v = np.array(v); m = v.mean(1); var = v.std(1)/np.maximum(m,1e-6); score = {'强光区':m, '阴影区':-m, '光柱里':np.where(m>np.median(m),var,-1), '缸角':np.array([abs(p[0])-p[2] for p in seen])}; used = []
        for k,s in score.items(): used.append(next(int(i) for i in np.argsort(-s) if i not in used))
        print('可用位置', len(seen), {k:(seen[i],round(float(m[i]),4),f'随水波 ±{var[i]*100:.0f}%') for k,i in zip(score,used)}, flush=True); return {k:seen[i] for k,i in zip(score,used)}
    def light(self):
        spots = self.spots(); pts = list(spots.values())
        dep = self.ev("id=>{ const s=__dt.fish.schools.find(s=>s.spec.id===id), a=__dt.fishes.find(f=>f.name==='fish_'+s.spec.model), p=a.geometry.attributes.position, f=a.geometry.attributes._fin; let lo=1e9, hi=-1e9, x0=1e9, x1=-1e9; for(let i=0;i<p.count;i++){ x0=Math.min(x0,p.getX(i)); x1=Math.max(x1,p.getX(i)); if(Math.round(f.getX(i))===0){ lo=Math.min(lo,p.getY(i)); hi=Math.max(hi,p.getY(i)); } } return (hi-lo)/(x1-x0); }", self.id)
        rb = 0.5*dep                                                  # 灰球半径 = 半个体高（体长单位）：原来按全长的 0.15，长尾、带剑的细长鱼球比鱼身粗一倍多，体素 GI 里球自己挡住自己的间接光而偏暗，比值虚高（雄剑尾 −X 1.30 → 球缩到 0.07L 只剩 1.14）
        for k,(name,p) in enumerate(spots.items()):
            num, den, px = ({ax:0.0 for ax in AX} for _ in range(3)); n = 40; gy,gx = np.mgrid[0:n,0:n]; v = np.stack([(gx+.5)/n*2-1,(gy+.5)/n*2-1],-1).reshape(-1,2); V = np.column_stack([v,np.sqrt(np.clip(1-(v**2).sum(1),0,1))])
            for turn in (0, 0.7, -0.7, np.pi):                                                        # 鱼转几个方向各量一次：正侧面时鱼身几乎没有朝 ±X 的面，斜过来体侧才朝向左右
              self.ev("()=>{ __dt.gauge(null); __dt.set({plain:2}); }"); s = self.shot('side', at=p, amp=0, yaw=float(turn)); self.r.still(3); N,gm,_ = self.gbuf(); m = self.fish()&~self.film(gm); F = lum(self.comp()); m = cv2.erode(m.astype('u1'),np.ones((5,5),'u1'))>0; NF = N[...,:3].copy()
              if not turn: pic = self.r.screen()
              self.hide(); L = s['L']; X = np.arange(m.shape[1])[None]
              hx, hz = np.cos(turn), np.sin(turn)                                                       # 头的朝向（yaw = 0 头朝 +X，正值转向镜头 +Z）
              for d in (-0.3,0,0.3):                                                                    # 鱼身分三段，每段跟放在那一段位置上的灰球比：光柱里亮度沿体长变化很大，一颗球代表不了整条鱼。球放在这一段真正所在处（鱼斜着时也跟着进深走，长鱼差得多）
                  c = [p[0]+d*L*hx, p[1], p[2]+d*L*hz]; q = c; x0,x1 = sorted(self.r.project([c[0]+e*L*hx, c[1], c[2]+e*L*hz],1)[0] for e in (-0.15,0.15)); seg = m&(X>=x0)&(X<x1)
                  # 灰球大小对读数有影响（雄剑尾强光区 −X：球 0.3 / 0.5 / 0.8 个体高 → 1.08 / 1.13 / 1.24，只在直射光里），但方向随鱼和位置变：两种半径线性外推到 0 能让雄剑尾过线，虾虎强光区 +X 反而从过变成 1.10–1.17。外推不成立，没有采用，仍按 0.5 个体高（2026-12-18）
                  self.ev("([p,r])=>__dt.gauge('ball',{p,r})", [q, L*rb]); self.r.still(3); N,_,_ = self.gbuf(); bm = cv2.erode((self.r.labels()[1]=='gauge').astype('u1'),np.ones((5,5),'u1'))>0; B = lum(self.comp()); f,c0 = faces(NF,F*(1.25 if self.bad else 1),seg); g,c1 = faces(N,B,bm); ok = (c0>3)&(c1>3)
                  for ax,(i,sg) in AX.items(): w = ok&(V[:,i]*sg>0.55); num[ax] += float(np.sum(f[w]*c0[w])); den[ax] += float(np.sum(g[w]*c0[w])); px[ax] += float(np.sum(c0[w]))
            out = {ax:(round(num[ax]/den[ax],3) if den[ax]>0 and num[ax]>0 and px[ax]>=150 else None) for ax in AX}          # 样本够不够按像素数算，不按亮度：阴影区本来就暗; cnt = {ax:0 for ax in AX}
            self.save(f'light-{k}', np.concatenate([pic, self.r.screen()],1)[::2,::2]); vals = [x for x in out.values() if x is not None]; self.row('F5.1', f'灰鱼 / 灰球亮度比，{name} {[round(x,2) for x in p]}', out, '0.90–1.10', len(vals)>=4 and min(vals)>=0.90 and max(vals)<=1.10, '−Z 背对镜头，看不到')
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
        uv = lambda c: np.array([4*c[0],9*c[1]])/(c[0]+15*c[1]+3*c[2]); T = np.array([[.4124,.3576,.1805],[.2126,.7152,.0722],[.0193,.1192,.9505]]); rows = []; pics = []
        if self.bad: self.ev("()=>__dt.set({plain:1})")
        masks = None
        for yaw in (0,15,30,45,60):
            self.ev('()=>__dt.gauge(null)'); self.shot('side', yaw=np.radians(yaw), amp=0); self.r.still(3); _,gm,alb = self.gbuf(); f = self.fish()&~self.film(gm); met = gm[...,1]; xs = np.nonzero(f)[1]; a,b = np.percentile(xs,[2,98]); X = np.arange(f.shape[1])[None]; f &= (X>a+(b-a)*0.30)&(X<a+(b-a)*0.75); C = self.comp(8); hot = np.percentile(met[f],80) if not self.bad else 0
            hi, lo = f&(met>=max(hot,0.25)), f&(met<=max(np.percentile(met[f],25),0.02)); 
            if self.bad: ys = np.nonzero(f)[0]; mid = np.median(ys); Y = np.arange(f.shape[0])[:,None]; hi, lo = f&(Y<mid), f&(Y>=mid)
            rows.append([C[z].mean(0)@T.T for z in (hi,lo)]); pics.append(self.screen(24))
        R = np.array(rows); d = [max(float(np.linalg.norm(uv(R[k,j])-uv(R[0,j]))) for k in range(1,5)) for j in (0,1)]; y = R[:,0,1]/R[0,0,1]; self.save('color', np.concatenate([p[::2,::2] for p in pics],0)); self.ev("()=>__dt.set({plain:0})")
        self.row('F3.3', '转身 0–60°，反光层与其余部分的色度变化（u′v′）', [round(v,4) for v in d], '反光层 ≥ 2 倍，且 ≥ 0.01 ◇', d[0]>=2*d[1] and d[0]>=0.01, f'反光层亮度随角度 {np.round(y,2).tolist()}')
    def eye(self):
        s = self.shot('mouth', yaw=0, amp=0); g = self.ev("id=>{ const s=__dt.fish.schools.find(s=>s.spec.id===id), a=__dt.fishes.find(f=>f.name==='fish_'+s.spec.model), p=a.geometry.attributes._piv, f=a.geometry.attributes._fin; const P=[]; for(let i=0;i<p.count;i++) if(Math.round(f.getX(i))===6){ const v=[p.getX(i),p.getZ(i),-p.getY(i)]; if(!P.some(q=>q[2]*v[2]>0)) P.push(v); } return { P, r:a.meta.eye[0], k:s.view.k*s.sim.growth[0] }; }", self.id)
        c = next(p for p in g['P'] if p[2]>0); p0 = s['pin']['p']; at = [p0[0]+c[0]*g['k'], p0[1]+c[1]*g['k'], p0[2]+(c[2]+g['r']*0.5)*g['k']]; cam = np.array(s['pos']); tgt = np.array(at); D = cam-tgt; got = []; ims = []
        for a in ((-5,5) if not self.bad else (5,5)):
            t = np.radians(a); v = np.array([D[0]*np.cos(t)+D[2]*np.sin(t), D[1], -D[0]*np.sin(t)+D[2]*np.cos(t)]); self.ev('([p,t,f])=>__dt.look(p,t,f)', [(tgt+v).tolist(), tgt.tolist(), s['fov']*0.35]); L = lum(self.comp(10)); x,y = self.r.project(at,1); x2,_ = self.r.project([at[0]+g['r']*g['k'],at[1],at[2]],1); R = abs(x2-x); Y,X = np.mgrid[0:L.shape[0],0:L.shape[1]]; d = np.hypot(X-x,Y-y)/R; e = d<0.9; iris = np.median(L[(d>0.6)&(d<0.85)]); pup = e&(d<0.75)&(L<iris*0.45); sp = blur(L,max(1,R*0.03)); top = e&(sp>=np.percentile(sp[e],98)); cen = lambda z: np.array([(X[z].mean()-x)/R,(Y[z].mean()-y)/R]); got.append((cen(pup),cen(top),float(L[pup].mean()/iris),R)); im = self.screen(32); i,j,h = int(y),int(x),int(R*1.4); ims.append(cv2.resize(im[max(i-h,0):i+h,max(j-h,0):j+h].astype('u1'),(600,600)))
        self.save('eye', np.concatenate(ims,1)); dp, dh = (float(np.linalg.norm(got[1][k]-got[0][k])) for k in (0,1)); self.row('F2.3', '镜头平移 10°，瞳孔相对眼球挪动（眼半径）', round(dp,3), '≥ 0.03 ◇', dp>=0.03); self.row('F2.3', '镜头平移 10°，高光相对眼球挪动（眼半径）', round(dh,3), '≥ 0.03 ◇', dh>=0.03, f'瞳孔亮度是虹膜的 {got[0][2]*100:.0f}%')

    # ---------------- 轮廓 ----------------
    def rim(self):
        s = self.shot('side', at=[0,1.15,0.3], amp=0); L = s['L']; res = []; pics = []
        for g in (1.0, 0.002):
            self.ev("([p,w,g])=>__dt.gauge('card',{p,w:w*2.2,h:w*1.4,glow:g})", [[0,1.15,0.3-L*0.45], L, g]); im = self.screen(64); self.hide(); bg = self.screen(24); self.shot('side', at=[0,1.15,0.3], amp=0); res.append((im@np.array([.299,.587,.114],'f4'), bg@np.array([.299,.587,.114],'f4'))); pics.append(im)
        self.ev('()=>__dt.gauge(null)'); (W,W0),(B,B0) = res; a = 1-(W-B)/np.maximum(W0-B0,1); self.r.still(3); _,gm,_ = self.gbuf(); fin = self.fish()&self.film(gm); thin = (a>0.04)&(cv2.dilate(fin.astype('u1'),np.ones((7,7),'u1'))>0)&~(cv2.erode((self.fish()&~self.film(gm)).astype('u1'),np.ones((3,3),'u1'))>0);          # 只查鳍：躯干的轮廓本来就比底色暗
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
                far = cv2.distanceTransform(1-m.astype('u1'),cv2.DIST_L2,5); gh = ((np.abs(blur(im,1)-blur(bg,1)).max(-1)>10)&(far>5)).astype('u1'); n,lab,st,_ = cv2.connectedComponentsWithStats(gh); area = sum(int(st[i,4]) for i in range(1,n) if st[i,4]>=30)/max(m.sum(),1)*100; rows.append(('正对' if sq else '45°',gap,round(line_dark(g,m),2),round(area,2))); pics.append(im[::2,::2])
        self.save('glass', np.concatenate([np.concatenate(pics[:3],0),np.concatenate(pics[3:],0)],1)); self.row('F5.2', '贴玻璃：轮廓上的黑线（%）', {f'{a} {g} cm':d for a,g,d,_ in rows}, '≤ 1 ◇', max(r[2] for r in rows)<=1); self.row('F5.2', '贴玻璃：轮廓外多出来的影子（占鱼面积 %）', {f'{a} {g} cm':s for a,g,_,s in rows}, '≤ 2 ◇', max(r[3] for r in rows)<=2)

    # ---------------- 形变与个体 ----------------
    def bend(self):
        sw = self.ev("id=>{ const s=__dt.fish.schools.find(s=>s.spec.id===id); return __dt.fishes.find(f=>f.name==='fish_'+s.spec.model).meta.swim; }", self.id)
        def spoil(a, b, c):
            """反例：旧的侧向剪切弯法（中线被拉长、眼球跟着剪），再把身体吹胖 8%"""
            X = R.copy(); s = (sw['snout']-X[:,0])/sw['length']; e = sw['env']; X[:,2] += a*sw['amp']*(e[0]+e[1]*s+e[2]*s*s)*np.sin(2*np.pi*(s/sw['lambda']-c))+0.5*b*((s-0.35)*sw['length'])**2; X[:,1:] *= 1.08; return X
        top = self.ev("""async id=>{ const d=__dt, s=d.fish.schools.find(s=>s.spec.id===id), B=s.view.inst, n=s.spec.count, P=[]; d.pin(null); let mb=0, ma=0; for(let k=0;k<3600;k++){ d.clock.t+=1/60; d.fish.update(1/60,d.clock.t,{pellets:[],fear:k%900<120?1:0}); for(let i=0;i<n;i++){ const o=i*32, a=B[o+9], b=B[o+10]; mb=Math.max(mb,Math.abs(b)); ma=Math.max(ma,a); P.push([Math.abs(b)*0.65+a*0.3,a,b,B[o+8]%1,B[o+13]]); if(P.length>4000){ P.sort((x,y)=>y[0]-x[0]); P.length=12; } } } P.sort((x,y)=>y[0]-x[0]); return { mb, ma, P:P.slice(0,12) }; }""", self.id); k = 1
        get = lambda **o: (lambda q: (np.array(q['pos']).reshape(-1,3),np.array(q['index']).reshape(-1,3),np.array(q['part'])))(self.ev('([i,o])=>__dt.posed(i,o)', [self.id,o])); R,F,pt = get(); body = F[pt[F[:,0]]==0]; vol = lambda X: abs(np.einsum('ij,ij->i',X[body[:,0]],np.cross(X[body[:,1]],X[body[:,2]])).sum()/6); e = np.unique(np.sort(np.concatenate([body[:,[0,1]],body[:,[1,2]],body[:,[2,0]]]),1),axis=0); d0 = R[e[:,0]]-R[e[:,1]]; L0 = np.linalg.norm(d0,axis=1); al = (np.abs(d0[:,0])>0.9*L0)&(L0>2e-3); dv, st, ey, pen = [], [], [], []; eyes = np.flatnonzero(pt==6); E0 = [R[eyes[R[eyes,2]*s>0]] for s in (1,-1)]
        for _,a,b,c,fl in top['P']:
            X,_,_ = get(amp=a*k, bend=b*k, cyc=c)
            if self.bad: X = spoil(a, b, c)
            dv.append(abs(vol(X)/vol(R)-1)*100); q = np.linalg.norm(X[e[al,0]]-X[e[al,1]],axis=1)/L0[al]; st += [float(np.percentile(q,0.5)),float(np.percentile(q,99.5))]
            for s,z in zip((1,-1),E0): i = eyes[R[eyes,2]*s>0]; u = X[i]-X[i].mean(0); w = z-z.mean(0); ey.append(float(np.abs(np.linalg.norm(u,axis=1)/np.maximum(np.linalg.norm(w,axis=1),1e-9)-1).max()*100))
        N = np.zeros_like(R); fn = np.cross(R[body[:,1]]-R[body[:,0]],R[body[:,2]]-R[body[:,0]]); [np.add.at(N,body[:,j],fn) for j in range(3)]; bi = np.unique(body); N = N[bi]/np.maximum(np.linalg.norm(N[bi],axis=1),1e-12)[:,None]
        apart = lambda X,p: (lambda v: (lambda j: ((v-X[bi][j])*N[j]).sum(1))(((v[:,None]-X[bi][None])**2).sum(-1).argmin(1)))(X[pt==p]); rest = {p:apart(R,p) for p in (4,5)}; gap = {}
        for fl in np.linspace(0,1,9):
            X,_,_ = get(flap=float(fl), flapAmp=1.2, pelvic=float(fl), open=0.6)
            if self.bad: X = X.copy(); f_ = np.isin(pt,(4,5)); X[f_,2] *= 0.3                          # 反例：偶鳍压进身体
            for p in (4,5): gap.setdefault(p,[]).append(apart(X,p))
        for p,g in gap.items(): out = rest[p]>0.003; pen.append(float(-np.minimum(np.min(g,0)[out],0).min()*100))          # 鳍根本来就埋在皮下（不留缝），只查平时露在外面的鳍面
        self.row('F4.2', '最大弯曲与摆尾（60 秒里取最猛的 12 帧，含受惊）', dict(弯曲=round(top['mb']*k,3), 摆幅=round(top['ma']*k,2)), '只作记录', None); self.row('F4.2', '体积变化（%）', round(max(dv),2), '≤ 5', max(dv)<=5); self.row('F4.2', '沿体长的拉伸', [round(min(st),3),round(max(st),3)], '0.80–1.25', min(st)>=0.8 and max(st)<=1.25); self.row('F4.2', '眼球变形（%）', round(max(ey),2), '≤ 3 ◇', max(ey)<=3); self.row('F4.2', '偶鳍扇动与收拢时，露在外面的鳍面没入身体的深度（全长 %）', round(max(pen),2), '≤ 1 ◇', max(pen)<=1)
    def vary(self):
        g = self.ev("id=>{ const s=__dt.fish.schools.find(s=>s.spec.id===id), k=s.spec.skin; return { g:Array.from(s.sim.growth.slice(0,s.spec.count)), k:{shift:0.5,hue:0.1,deep:0.05,hen:0,henFat:0,...k} }; }", self.id); n = len(g['g']); i = np.arange(n); dr = lambda a,b: (i*a+b)%1; k = g['k']; hen = dr(.6180340,.05)<k['hen']; deep = (dr(.7548777,.13)-.5)*2*k['deep']+hen*k['henFat']; lit = (dr(.6180340,.21)-.5)*0.22; tone = (dr(.3819660,.63)-.5)*k['hue']; G = np.array(g['g'])
        if self.bad: G[:] = 1; deep[:] = 0; lit[:] = 0; tone[:] = 0
        cv = float(G.std()/G.mean()*100); uniq = [len(np.unique(np.round(v,4))) for v in (G,deep,lit+tone*3)]; self.row('F4.1', '体长变异系数（%）', round(cv,1), '≥ 5', cv>=5); self.row('F4.1', '体长、体高比、色调各有几种（共几条）', [*uniq,n], '条条不同', min(uniq)==n, f'体高比 ±{np.ptp(deep)/2*100:.1f}%，明暗 ±{np.ptp(lit)/2*100:.0f}%'+(f'，雌 {int(hen.sum())} 雄 {int((~hen).sum())}' if k['hen'] else ''))


def exempt(id, rows):
    """物种例外（规格 5.4 节登记）：species/<模型>.json 的 exempt 里写明条款、规则和边界。每次都按成品数据重新核验边界，边界不成立就照旧判不过；反例（--bad）不走这里"""
    import re; m = re.search(rf"id:'{id}'[^\n]*?model:'([^']+)'", (ROOT/'desktop/src/fish/species.js').read_text('utf8')); model = m.group(1) if m else id
    C = json.loads((ROOT/f'desktop/scripts/fish/species/{model}.json').read_text('utf8')); A = ROOT/f'desktop/public/assets/models/fish_{model}'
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
            r2 = q['value'][1] if isinstance(q['value'], list) else 0; ok = share<L['share'] and v>=L['floor'] and v>=2*r2; why = f"强反光（orm.B ≥ 0.5）占中段体侧 {share*100:.1f}%（< {L['share']*100:.0f}%），读数 {v} ≥ 下限 {L['floor']}，且 ≥ 非反光区的 2 倍"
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
    if not a.bad: exempt(a.id, g.rows)
    f = ROOT/f'.tmp/fish/{a.id}/gate{"-bad" if a.bad else ""}.json'; old = {(q['code'],q['name']):q for q in json.loads(f.read_text('utf8'))} if f.exists() and a.only!=','.join(ALL) else {}; f.write_text(json.dumps(list((old|{(q['code'],q['name']):q for q in g.rows}).values()), ensure_ascii=False, indent=1, default=float), 'utf8')
    if log := dict.fromkeys(r.errors): print('\n'.join(log)[:3000])
    if a.bad: miss = [q['name'] for q in g.rows if q['ok']]; print('反例没抓住：' if miss else '反例全部抓住', *miss); return bool(miss)
    return any(q['ok'] is False for q in g.rows)


if __name__=='__main__': sys.exit(main())
