"""透明鳍成像（鱼类规格 v2.1 的 V2.1）：同机位、竖纹背板、关 TAA 与景深的单帧 4K 图，对照玻璃、旧网点鳍、无鳍条糊膜。
  python -X utf8 desktop/tools/finoptics.py sample <输出目录> --id clown    开页采样（占显卡槽），采完接着判
  python -X utf8 desktop/tools/finoptics.py judge <输出目录>                只复核已有采样，不开浏览器
  python -X utf8 desktop/tools/finoptics.py offline <fishslice 目录> <输出目录>   旧取证图离线对照，反例为合成，不能放行
量法：背板竖纹的每条边 × 16 行为一格，格内两侧平台全在鳍膜里才算数。
  透过率  膜后条纹台阶 / 背板条纹台阶      噪声  平台内沿竖纹方向的二阶差分均方根（竖纹与横向明暗自动消掉）
  周期    逐段频谱峰与背板比对              鳍条  相邻亮纹上鳍条明暗的互协方差开方，互不相关的噪点不计入
退出码 0 全过，1 有真实图证实的不达标，2 缺真实采样或反例失效，不能判。LIMITS 全是待标定的 ◇ 值"""
import argparse, hashlib, json, sys
from pathlib import Path
from types import SimpleNamespace
import numpy as np
from PIL import Image
from driver import ROOT, lum, write
try: import cv2
except ImportError: sys.path.append(str(ROOT/'.tmp/stones/lib')); import cv2

ROWS = 16                                   # 一格的行数
SIZE = [3840,2160]
SCENES = dict(cardinal='classic', clown='reef', angelfish='planted')
MEDIAN, CAUDAL = (1,2,3), 3                 # 背、臀、尾鳍。偶鳍压在身上，后面不是背板
NEEDS = ('target','glass','old','blank')
# 规格写明的只有 reduction。其余是本工具暂定的 ◇，冻结前不能当签收线
LIMITS = dict(reduction=.70, glassExcess=1.0, detected=.95, periodHit=.95, periodError=.02, edgeShift=1.0, edgeWiden=1.0,
              rayRatio=3.0, rayCells=3, minCells=40, minStep=8.0, transmits=.10, oldNoise=3.0, glassClear=.95)


class Missing(ValueError):
    """样本不足以量，不等于不达标"""


# ---------------- 量 ----------------
def stripes(backdrop, where):
    """背板竖纹的边所在列与方向（+1 暗转亮）。列剖面取 where 内的中值"""
    a = np.where(where, backdrop, np.nan)
    use = where.sum(0)>=ROWS
    if use.sum()<32: raise Missing('背板可见列太少')
    line = np.full(a.shape[1], np.nan)
    line[use] = np.nanmedian(a[:,use], axis=0)
    lo, hi = np.nanpercentile(line, [10,90])
    if hi-lo<40: raise Missing('背板没有高反差竖纹')
    up = line>(lo+hi)/2
    cols = np.flatnonzero((up[1:]!=up[:-1]) & use[1:] & use[:-1])+1
    if len(cols)<4: raise Missing('背板竖纹不足两个周期')
    return cols, np.where(up[cols],1,-1)


def pigment(film, backdrop, mask):
    """深色素边：本该最亮的地方仍接近黑。只看亮纹列，暗纹列取两侧亮纹的判断。灰白雾不会落进来，照常参加检查"""
    bright = backdrop>(np.percentile(backdrop[mask],10)+np.percentile(backdrop[mask],90))/2
    soft = cv2.blur((film*bright).astype('f4'),(1,9))/np.maximum(cv2.blur(bright.astype('f4'),(1,9)),1e-3)
    dark = (mask&bright&(soft<90)).astype('u1')
    wide = cv2.morphologyEx(dark, cv2.MORPH_CLOSE, np.ones((5,41),'u1'))
    return cv2.dilate(wide, np.ones((9,9),'u1'))>0


def cells(film, backdrop, mask, cols, sign):
    """逐格读数。返回等长数组的字典，行列号可用来跨图取同一批格子"""
    half = int(min(12, np.median(np.diff(cols))//2-1))
    if half<5: raise Missing('竖纹太密，平台不足 5 像素')
    out = {k:[] for k in ('row','col','step','through','noise','shift','widen')}
    x = np.arange(-half,half)+.5
    def edge(profile, s):
        lo, hi = profile[:half-3].mean(), profile[half+3:].mean()
        q = (profile-lo)/(hi-lo) if abs(hi-lo)>1e-6 else np.zeros(2*half)
        at = []
        for level in (.1,.5,.9):
            k = np.flatnonzero((q[:-1]<level)&(q[1:]>=level))
            if not len(k): return (hi-lo)*s, np.nan, np.nan
            k = k[np.abs(x[k]).argmin()]
            at.append(x[k]+(level-q[k])/(q[k+1]-q[k]))
        return (hi-lo)*s, at[1], at[2]-at[0]
    flat = np.r_[0:half-3, half+3:2*half]
    for c, s in zip(cols, sign):
        if c<half or c+half>film.shape[1]: continue
        ok = mask[:,c-half:c+half].all(1)
        for y in range(0, film.shape[0]-ROWS+1, ROWS):
            if not ok[y:y+ROWS].all(): continue
            a, b = (m[y:y+ROWS,c-half:c+half] for m in (film,backdrop))
            step, at, wide = edge(a.mean(0), s)
            base, at0, wide0 = edge(b.mean(0), s)
            p = a[:,flat]
            rough = p[2:]-2*p[1:-1]+p[:-2]
            for k, v in zip(out, (y, c, step, step/base, np.sqrt((rough**2).mean()/6), at-at0, wide-wide0)): out[k].append(v)
    return {k:np.array(v) for k,v in out.items()}


def periods(film, backdrop, mask, cols):
    """每 16 行一段，连续四个周期以上才量。膜和背板各自找谱峰，同一窗口同一偏差，返回相对误差"""
    P = 2*np.median(np.diff(cols))
    def peak(v):
        n = len(v)
        x = np.linspace(-1,1,n)
        v = (v-np.polyval(np.polyfit(x,v,2),x))*np.hanning(n)
        f = np.abs(np.fft.rfft(v, 16384))
        q = np.fft.rfftfreq(16384)
        f[(q<3/n)|(q>1/6)] = 0
        return 1/q[f.argmax()] if f.max()>1e-3 else np.inf
    err = []
    for y in range(0, film.shape[0]-ROWS+1, ROWS):
        ok = np.r_[False, mask[y:y+ROWS].all(0), False]
        for a, b in zip(np.flatnonzero(ok[1:]&~ok[:-1]), np.flatnonzero(~ok[1:]&ok[:-1])):
            if b-a<4*P: continue
            ref = peak(backdrop[y:y+ROWS,a:b].mean(0))
            got = peak(film[y:y+ROWS,a:b].mean(0))
            err.append(min(abs(got/ref-1), 1.))
    return np.array(err)


def ray_contrast(film, mask, cols, sign):
    """尾鳍近于横走的鳍条。每条亮纹取一条竖剖面，除以缓变底色，再与下一条亮纹错位求协方差。返回对比度与有效的对数"""
    lines = []
    for c, d, s in zip(cols[:-1], cols[1:], sign[:-1]):
        if s<0: continue
        box = slice(c+3, d-3)
        ok = mask[:,box].all(1)
        p = np.where(ok, film[:,box].mean(1), 0).astype('f4')
        w = cv2.GaussianBlur(ok.astype('f4')[:,None],(1,0),sigmaX=1,sigmaY=12)[:,0]
        base = cv2.GaussianBlur(p[:,None],(1,0),sigmaX=1,sigmaY=12)[:,0]/np.maximum(w,1e-3)
        # 离边不足两个 σ 的底色只有单侧样本，膜的缓变会冒充鳍条
        ok = cv2.erode(ok.astype('u1')[:,None],np.ones((49,1),'u1'),borderValue=0)[:,0]>0
        lines.append((np.where(ok, p/np.maximum(base,1)-1, np.nan), ok))
    power = []
    for (a,m), (b,n) in zip(lines[:-1], lines[1:]):
        best = []
        for k in range(-15,16):
            u, v = np.roll(b,k), np.roll(n,k)
            use = m&v
            if use.sum()<64: continue
            best.append(np.mean((a[use]-a[use].mean())*(u[use]-u[use].mean())))
        if best: power.append(max(max(best),0.))
    if not power: return 0., 0
    return float(np.sqrt(np.median(power))), len(power)


def quiet(noise):
    """均匀区 = 每张图里高频最弱的一半格子。各图同一比例，不靠人工挑框"""
    v = np.sort(noise)[:max(1,len(noise)//2)]
    return float(np.sqrt(np.mean(v**2)))


def measure(film, backdrop, parts, valid=None, dark=None):
    """一张鳍图的全部读数。parts = 背 1 / 臀 2 / 尾 3，0 为其他；valid、dark 由别的图给定时直接沿用"""
    if film.shape!=backdrop.shape or film.shape[:2]!=parts.shape: raise ValueError('尺寸不符')
    a, b = lum(film.astype('f4')), lum(backdrop.astype('f4'))
    if not np.isfinite(a).all() or not np.isfinite(b).all(): raise ValueError('有非有限值')
    mask = np.isin(parts, MEDIAN)
    if not mask.any(): raise Missing('没有鳍膜像素')
    cols, sign = stripes(b, mask)
    if dark is None: dark = pigment(a, b, mask)
    use = mask&~dark
    q = cells(a, b, use, cols, sign)
    if valid is not None:
        keep = np.array([(y,x) in valid for y,x in zip(q['row'],q['col'])], bool)
        q = {k:v[keep] for k,v in q.items()}
    n = len(q['row'])
    if not n: raise Missing('鳍膜里没有完整的格子')
    hit = q['step']>np.maximum(LIMITS['minStep'], 5*q['noise']/np.sqrt(ROWS*4))
    film_cells = q['through']>=LIMITS['transmits']
    error = periods(a, b, use, cols)
    ray, pairs = ray_contrast(a, use&(parts==CAUDAL), cols, sign)
    mid = lambda v: float(np.nanmedian(v)) if np.isfinite(v).any() else None
    return dict(cells=n, pigment=float(dark[mask].mean()), detected=float(hit.mean()), through=mid(q['through']),
                transmitting=int(film_cells.sum()), uniformNoise=quiet(q['noise'][film_cells]) if film_cells.any() else None,
                allNoise=float(np.sqrt(np.mean(q['noise'][film_cells]**2))) if film_cells.any() else None,
                edgeShift=mid(np.abs(q['shift'][hit])) if hit.any() else None, edgeWiden=mid(q['widen'][hit]) if hit.any() else None,
                periodRuns=len(error), periodHit=float((error<=LIMITS['periodError']).mean()) if len(error) else None,
                rayContrast=ray, rayPairs=pairs), q, dark


# ---------------- 判 ----------------
def judge(shots):
    """shots[名] = dict(film, backdrop, parts, real)。glass、blank 与 target 同形同姿态，沿用它的蒙版；old 用自己的。
    每项只有所需的图全是真实渲染时才给出 ok，否则 ok 为 None，读数仍列出供参考"""
    if 'target' not in shots: raise Missing('缺被测鳍图')
    shots = dict(shots)
    T = shots['target']
    data, notes = {}, []
    valid = None
    rows, _, dark = measure(T['film'], T['backdrop'], T['parts'])
    if 'glass' in shots:
        g = shots['glass']
        data['glass'], q, _ = measure(g['film'], g['backdrop'], T['parts'], dark=dark)
        # 鳍根裹着肌肉，着色器不许它变成玻璃。这些格子不是鳍膜，两张图都不算
        clear = q['through']>=LIMITS['glassClear']
        data['glass']['rejected'] = int((~clear).sum())
        if not clear.any(): raise Missing('玻璃参照没有透明的格子')
        valid = set(zip(q['row'][clear].tolist(), q['col'][clear].tolist()))
        data['glass'].update(measure(g['film'], g['backdrop'], T['parts'], valid, dark)[0])
        if clear.mean()<.5:
            notes.append('玻璃参照过半不透明，参照无效')
            g = shots['glass'] = {**g, 'real':False}
    data['target'] = measure(T['film'], T['backdrop'], T['parts'], valid, dark)[0] if valid else rows
    if 'blank' in shots:
        b = shots['blank']
        try: data['blank'] = measure(b['film'], b['backdrop'], T['parts'], valid, dark)[0]
        except Missing as e: notes.append(f'糊膜反例：{e}')
    if 'old' in shots:
        o = shots['old']
        try: data['old'] = measure(o['film'], o['backdrop'], o['parts'])[0]
        except Missing as e: notes.append(f'旧反例：{e}')
    checks = []

    def check(name, need, value, limit, ok):
        lacking = [k for k in need if not shots.get(k,{}).get('real')]
        state = None if lacking or value is None else bool(ok(value))
        checks.append(dict(name=name, value=value, limit=limit, ok=state, notReal=lacking,
                           indicative=None if value is None else bool(ok(value))))
    t, g, o, b = (data.get(k) for k in NEEDS)
    L = LIMITS
    enough = t['cells']>=L['minCells']                     # 整片不透光照样要判条纹，只有噪声项才要求透光
    thin = t['transmitting']>=L['minCells']//2
    if not enough: notes.append('鳍膜格子太少')
    pair = lambda p, k: thin and p and p[k] is not None and t[k] is not None
    # 旧反例自己得先有网点。旧鳍有的已近实心，拿它算降幅没有意义
    sound = bool(pair(o,'uniformNoise') and pair(g,'uniformNoise') and o['transmitting']>=L['minCells']//2
                 and o['uniformNoise']>=max(L['oldNoise'], 3*g['uniformNoise']))
    if o and not sound: notes.append('旧反例的透光格子太少或没有网点噪声，降幅不能判')
    for k, name in (('uniformNoise','均匀区噪声降幅'),('allNoise','全部透光区噪声降幅')):
        check(name, ('target','glass','old'), 1-t[k]/o[k] if sound and pair(o,k) else None, f"≥ {L['reduction']} ◇", lambda v: v>=L['reduction'])
    check('均匀区噪声高出玻璃（级）', ('target','glass'), t['uniformNoise']-g['uniformNoise'] if pair(g,'uniformNoise') else None,
          f"≤ {L['glassExcess']} ◇", lambda v: v<=L['glassExcess'])
    for k, name, up in (('detected','条纹边缘检出率',True),('periodHit','条纹周期检出率',True),('edgeShift','条纹边缘偏移 px',False),('edgeWiden','条纹边缘展宽 px',False)):
        check(name, ('target',), t[k] if enough else None, f"{'≥' if up else '≤'} {L[k]} ◇", (lambda v,m=L[k]: v>=m) if up else (lambda v,m=L[k]: v<=m))
    ray = None
    if b and t['rayPairs']>=L['rayCells'] and b['rayPairs']>=L['rayCells']:
        ray = t['rayContrast']/max(b['rayContrast'], 1e-3)
    check('尾鳍条对比度 / 糊膜反例', ('target','blank'), ray, f"≥ {L['rayRatio']} ◇", lambda v: v>=L['rayRatio'])
    states = [c['ok'] for c in checks]
    verdict = 'fail' if False in states else 'insufficient' if None in states else 'pass'
    return dict(verdict=verdict, calibrated=False, limits=L, checks=checks, notes=notes, data=data)


CODE = dict(fail=1, insufficient=2)
CODE['pass'] = 0


def show(result):
    for k, v in result['data'].items():
        print(k, {a:round(b,4) if isinstance(b,float) else b for a,b in v.items()})
    for c in result['checks']:
        state = {True:'过',False:'不过',None:'不能判'}[c['ok']]
        value = '—' if c['value'] is None else f"{c['value']:.4g}"
        print(f"{state}  {c['name']} = {value}（{c['limit']}）"+(f"  缺真实图 {c['notReal']}，仅供参考" if c['notReal'] else ''))
    for n in result['notes']: print('注意：', n)
    print('结论', result['verdict'], '（阈值未冻结，不作签收）', flush=True)
    return CODE[result['verdict']]


# ---------------- 采样（要显卡） ----------------
# 只改 __dt 已公开的压缩纹理，不动源文件。画完即弃页，不必复原。
RETOUCH = """async ([id,kind,blur])=>{
  const d=__dt, a=d.fishes.find(f=>f.name==='fish_'+id), g=a.geometry, {uv,_fin:fin}=g.attributes, ix=g.index.array;
  if(!d.bc) throw Error('没有贴图压缩，换不了鳍膜');
  const dir=`/assets/models/${a.meta.studio ? 'studio/' : a.meta.slice ? 'slice/' : ''}fish_${id}/`;
  const load=async f=>{ const r=await fetch(dir+f); if(!r.ok) throw Error('资产缺失 '+f); return createImageBitmap(await r.blob(),{colorSpaceConversion:'none',premultiplyAlpha:'none'}); };
  const put=async(file,key,paint)=>{
    const src=await load(file), w=src.width, h=src.height;
    if(w!==a[key].image.width || h!==a[key].image.height) throw Error('图集尺寸不符 '+file);
    const mk=()=>{const c=new OffscreenCanvas(w,h);return [c,c.getContext('2d')];};
    const [mask,m]=mk(), [layer,l]=mk(), [out,o]=mk();
    // 试制小丑的颜色和材质分两列三行，法线共用一格。固定拍摄第一尾。
    const tw=a.meta.studio && key!=='nor' ? w/2 : w, th=a.meta.studio && key!=='nor' ? h/3 : h;
    m.beginPath(); let n=0;
    for(let i=0;i<ix.length;i+=3){
      const p=fin.getX(ix[i]); if(p<1 || p>5) continue;
      let q=[0,1,2].map(k=>[uv.getX(ix[i+k])*tw,uv.getY(ix[i+k])*th]);
      // 正反两层共用图块，绕向统一后才不会互相抵消成洞
      if((q[1][0]-q[0][0])*(q[2][1]-q[0][1])<(q[1][1]-q[0][1])*(q[2][0]-q[0][0])) q=[q[0],q[2],q[1]];
      m.moveTo(...q[0]); m.lineTo(...q[1]); m.lineTo(...q[2]); m.closePath(); n++;
    }
    if(!n) throw Error('没有鳍三角形');
    m.fill(); m.lineWidth=8; m.stroke();
    paint(l,src,w,h); l.filter='none'; l.globalCompositeOperation='destination-in'; l.drawImage(mask,0,0);
    o.drawImage(src,0,0); o.globalCompositeOperation='destination-out'; o.drawImage(mask,0,0);
    o.globalCompositeOperation='lighter'; o.drawImage(layer,0,0); src.close();
    const image=await createImageBitmap(out,{premultiplyAlpha:'none',colorSpaceConversion:'none'});
    d.bc({image,colorSpace:a[key].colorSpace,flipY:false,userData:{film:key==='alb'},dispose(){}},key==='nor' ? 'normal' : 'color',a[key]);
  };
  const fill=c=>(x,s,w,h)=>{x.fillStyle=c;x.fillRect(0,0,w,h)}, soft=(x,s)=>{x.filter=`blur(${blur}px)`;x.drawImage(s,0,0)};
  // 近实心的旧鳍没有足够均匀透光区。保留旧几何、色素、IGN 与 alphaTest，只对鳍膜再乘半透明覆盖率。
  if(kind==='old'){
    await put('alb.webp','alb',(x,s)=>{x.globalAlpha=.5;x.drawImage(s,0,0);x.globalAlpha=1});
    await d.renderer.backend.device.queue.onSubmittedWorkDone();
    return;
  }
  // 玻璃：1/255 ≈ 水与玻璃界面正入射的反射率 0.44%，走同一条前向通道、同一张鳍面
  await put('alb.webp','alb',kind==='glass' ? fill('rgba(255,255,255,0.00392157)') : soft);
  await put('nor.jpg','nor',fill('rgb(128,128,255)'));
  await put('orm.jpg','orm',kind==='glass' ? fill('rgb(0,128,0)') : soft);
  await d.renderer.backend.device.queue.onSubmittedWorkDone();
}"""
SETUP = """([id,cam])=>{
  const d=__dt, s=d.fishShot('side',id), c=cam ?? {pos:s.pos,tgt:s.tgt,fov:s.fov,L:s.L};
  d.look(c.pos,c.tgt,c.fov);
  for(const o of d.tank.group.children) if(/^(bubble|mote)$/.test(o.name)) o.visible=false;
  d.gauge('card',{p:[0,1.15,.14],w:c.L*1.55,h:1.3,glow:2,stripes:true});
  d.pipe.skip.add('taa'); d.pipe.dof.value=0; d.view('final');
  return {cam:{pos:c.pos,tgt:c.tgt,fov:c.fov,L:c.L},pin:s.pin};
}"""
HIDE = """()=>{for(const q of __dt.fish.schools){const B=q.view.inst;for(let o=0;o<B.length;o+=32)B[o+3]=B[o+19]=0}__dt.fish.touch();__dt.pipe.cut()}"""


def fin_parts(xyz, names):
    """部位标签转成鳍号。旧鳍的标签也带网点，先补洞；压着躯干的一圈去掉，那里后面不是背板"""
    fish = (np.asarray(names)=='fish')[xyz[...,3].astype(int)]
    part = np.where(fish, np.rint(xyz[...,2]), -1)
    out = np.zeros(part.shape,'u1')
    for k in MEDIAN:
        out[cv2.morphologyEx((part==k).astype('u1'), cv2.MORPH_CLOSE, np.ones((7,7),'u1'))>0] = k
    # 小于 1 的是躯干，4、5 是偶鳍，6 是眼
    other = (fish&~np.isin(part,MEDIAN)).astype('u1')
    solid = cv2.morphologyEx(other, cv2.MORPH_OPEN, np.ones((5,5),'u1'))
    out[cv2.dilate(solid, np.ones((9,9),'u1'))>0] = 0
    return out


def sample(r, id, name, folder, cam=None, blur=48):
    """在已打开的 bare 页采一组：有鳍单帧、异相位单帧、去鱼背板、鳍号。r 是 driver.Run；name 取 NEEDS 之一。
    old 须用 fishV2=0 打开的页并传入 target 的 cam。glass、blank 会改页内贴图，采完须弃页"""
    from driver import unpack
    if name not in NEEDS: raise ValueError(name)
    sliced = bool(r.ev('id=>__dt.fishes.find(f=>f.name==="fish_"+id)?.meta.slice ?? 0', id))
    if sliced==(name=='old'): raise RuntimeError('页面分支与样本不符')
    if name in ('glass','blank'): r.ev(RETOUCH, [id,name,blur])
    pose = r.ev(SETUP, [id,cam])
    r.still()                                              # 标签沿用这一帧的投影与可见清单
    got = r.ev("__dt.labels(false,false,'parts')")
    parts = fin_parts(unpack(got), got['labels'])
    r.still(32, 100)
    files = {}
    def snap(key, frame):
        r.ev('f=>__dt.still(f)', frame)
        files[key] = f'{name}-{key}.png'
        Image.fromarray(r.screen()).save(folder/files[key], compress_level=1)
    snap('film', 8)
    snap('phase', 31)
    state = r.ev("()=>({taa:!__dt.pipe.skip.has('taa'),dof:__dt.pipe.dof.value,size:[__dt.F.res.value.x,__dt.F.res.value.y]})")
    r.ev(HIDE)
    snap('backdrop', 8)
    files['parts'] = f'{name}-parts.png'
    Image.fromarray(parts).save(folder/files['parts'])
    digest = {k:hashlib.sha256((folder/f).read_bytes()).hexdigest() for k,f in files.items()}
    return dict(kind='render', files=files, sha256=digest, url=r.pg.url, **state, **pose)


def collect(out, id, port=5195, size='3840x2160', old_half=False):
    """四种样本各开一页。一次写齐 samples.json，中途失败也留下已采的"""
    from playwright.sync_api import sync_playwright
    from driver import Browser, Run, fingerprint
    from slot import hold
    hold()
    r = Run(SimpleNamespace(out=str(out), scene=SCENES[id], size=size, port=port, query={}), list(NEEDS))
    book = dict(id=id, samples={})
    with sync_playwright() as p:
        b = Browser(p, r.w, r.h, hold.index)
        try:
            for name in NEEDS:
                new = int(name!='old')
                r.args.query = dict(fishV2=new, sculpt=int(new))
                before = fingerprint()
                r.open(b)
                cam = book['samples'].get('target',{}).get('cam')
                if name=='old' and old_half:
                    r.ev(RETOUCH,[id,'old',0])
                s = sample(r, id, name, r.out, cam)
                if name=='old': s['alphaScale'] = .5 if old_half else 1
                if r.errors: raise RuntimeError(r.errors[:3])
                after = fingerprint()
                book['samples'][name] = dict(s, source=before, stable=before==after)
        finally:
            write(r.out/'samples.json', book)
            r.save()
            b.close(not r.errors)
    return r.out


def load(folder):
    """读回采样并核对来历。条件不齐的图降为非真实，不参与放行"""
    folder = Path(folder)
    book = json.loads((folder/'samples.json').read_text(encoding='utf8'))['samples']
    head = book.get('target') or {}
    shots, notes = {}, []
    for name, s in book.items():
        if name not in NEEDS: raise ValueError(f'未知样本 {name}')
        why = []
        if name=='old' and s.get('alphaScale')==.5:
            notes.append('网点反例采用旧管线与原图集鳍膜半覆盖率实渲，区别于原版近实心成片')
        if s.get('kind')!='render': why.append('不是渲染图')
        if s.get('taa') is not False or s.get('dof')!=0: why.append('TAA 或景深没关')
        if s.get('size')!=SIZE: why.append('不是 4K')
        if not s.get('cam') or s['cam']!=head.get('cam'): why.append('机位不同')
        if not s.get('source') or s['source']!=head.get('source') or not s.get('stable'): why.append('采样期间源码变过')
        read = {}
        for k in ('film','backdrop','parts'):
            f = folder/s['files'][k]
            if hashlib.sha256(f.read_bytes()).hexdigest()!=s.get('sha256',{}).get(k): why.append(f'{k} 哈希不符')
            with Image.open(f) as im: read[k] = np.asarray(im if k=='parts' else im.convert('RGB'))
            if list(read[k].shape[1::-1])!=s.get('size'): why.append(f'{k} 实际尺寸不符')
        if why: notes.append(f"{name}：{'、'.join(dict.fromkeys(why))}")
        shots[name] = dict(read, real=not why)
    return shots, notes


# ---------------- 离线合成反例 ----------------
def ign(h, w):
    y, x = np.mgrid[:h,:w]+.5
    return np.modf(52.9829189*np.modf(.06711056*x+.00583715*y)[0])[0]


def synthetic(film, backdrop, parts):
    """从真实前向图反推每处的透过率和膜色，再按旧做法逐像素镂空；另做无鳍条糊膜与磨砂膜。都在显示值上算，只能证明量具分得开"""
    mask = np.isin(parts,MEDIAN)
    F, B, m = film.astype('f4'), backdrop.astype('f4'), mask.astype('f4')
    soft = lambda a, s: cv2.GaussianBlur(a*(m if a.ndim==2 else m[...,None]),s[0],sigmaX=s[1],sigmaY=s[2])/np.maximum(cv2.GaussianBlur(m,s[0],sigmaX=s[1],sigmaY=s[2]),1e-3)[(...,) if a.ndim==2 else (...,None)]
    f, b = lum(F), lum(B)
    def clear(tall):                                      # 一个窗口内 F = T·B + S，最小二乘求 T
        box = ((0,0),24,tall)
        mf, mb = soft(f,box), soft(b,box)
        return np.clip((soft(f*b,box)-mf*mb)/np.maximum(soft(b*b,box)-mb*mb,1),0,1)[...,None]
    T, even = clear(4), clear(24)                         # even 抹掉鳍条，只留膜的缓变
    cover = 1-T
    color = np.clip((F-T*B)/np.maximum(cover,.05),0,255)
    solid = np.maximum(cover[...,0],.16)>ign(*mask.shape)
    def lay(x): return np.where(mask[...,None],np.clip(np.rint(x),0,255),B).astype('u1')
    paste = lay(even*B+soft(F-even*B,((0,0),24,24)))
    haze = lay(soft(F,((0,0),24,24)))
    return dict(old=lay(np.where(solid[...,None],color,B)), blank=paste, glass=backdrop.copy(), haze=haze)


def offline(source, out):
    """fishslice 的 raw-stripes 与 no-forward。鳍号由两图之差和所在位置推出，背板用鱼上方同列的竖纹补齐"""
    source, out = Path(source), Path(out)
    out.mkdir(parents=True, exist_ok=True)
    film, bare = (np.asarray(Image.open(source/f'{k}.png').convert('RGB')) for k in ('raw-stripes','no-forward'))
    if film.shape!=bare.shape or film.shape[1::-1]!=tuple(SIZE): raise ValueError('不是同尺寸的 4K 图')
    line = np.median(bare[:film.shape[0]//6].astype('f4'),axis=0)
    back = np.broadcast_to(line,bare.shape)
    seen = np.abs(bare-back).max(-1)<=25                  # 鱼旁的暗纹会染上一点反光； 去掉前向层后真的露出背板
    mask = (seen&(np.abs(film.astype('f4')-bare).max(-1)>6)).astype('u1')
    mask = cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((3,3),'u1'))&cv2.erode(seen.astype('u1'),np.ones((3,3),'u1'))
    n, ids, stats, _ = cv2.connectedComponentsWithStats(mask)
    big = sorted((k for k in range(1,n) if stats[k,4]>=20000), key=lambda k: stats[k,0])
    if not big: raise Missing('没有鳍膜')
    parts = np.zeros(mask.shape,'u1')
    middle = stats[big[0],1]+stats[big[0],3]/2
    for j, k in enumerate(big): parts[ids==k] = CAUDAL if j==0 else 1 if stats[k,1]+stats[k,3]/2<middle else 2
    fake = synthetic(film, bare, parts)
    shots = dict(target=dict(film=film,backdrop=bare,parts=parts,real=True))
    for k in ('glass','old','blank'): shots[k] = dict(film=fake[k],backdrop=bare,parts=parts,real=False)
    result = judge(shots)
    result['haze'] = measure(fake['haze'],bare,parts)[0]
    result['source'] = dict(folder=str(source), sha256={k:hashlib.sha256((source/f'{k}.png').read_bytes()).hexdigest() for k in ('raw-stripes','no-forward')},
                            synthetic=['glass','old','blank','haze'], note='glass 只是去掉前向层的真实背板，不是渲染的玻璃')
    for k, a in fake.items(): Image.fromarray(a).save(out/f'synthetic-{k}.png',compress_level=1)
    Image.fromarray(parts*80).save(out/'parts.png')
    x,y,w,h = stats[big[0],:4]
    crop = lambda a: np.asarray(Image.fromarray(a[y+h//2-120:y+h//2+120,x+w//2-200:x+w//2+200]).resize((1200,720),0))
    sheet = [film,fake['glass'],fake['old'],fake['blank'],fake['haze'],np.repeat(parts[...,None]*80,3,-1)]
    Image.fromarray(np.vstack([np.hstack([crop(a) for a in sheet[i:i+2]]) for i in (0,2,4)])).save(out/'compare.png')
    return result


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='mode', required=True)
    s = sub.add_parser('sample')
    s.add_argument('out',type=Path)
    s.add_argument('--id',choices=SCENES,default='clown')
    s.add_argument('--port',type=int,default=5195)
    s.add_argument('--old-half',action='store_true',help='旧鳍近实心时另拍半覆盖率 IGN 实渲反例')
    j = sub.add_parser('judge')
    j.add_argument('out',type=Path)
    o = sub.add_parser('offline')
    o.add_argument('source',type=Path)
    o.add_argument('out',type=Path)
    a = ap.parse_args()
    try:
        if a.mode=='offline': result = offline(a.source,a.out)
        else:
            if a.mode=='sample': a.out = collect(a.out,a.id,a.port,old_half=a.old_half)
            shots, notes = load(a.out)
            result = judge(shots)
            result['notes'] += notes
    except Missing as e:
        print('不能判：',e)
        return CODE['insufficient']
    write(a.out/'finoptics.json',result)
    if 'haze' in result: print('haze', result['haze'])
    return show(result)


if __name__=='__main__': sys.exit(main())
