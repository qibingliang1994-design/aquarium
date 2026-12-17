"""T4.1：把木、石、苔石、器物抬到跨出水面，再升降、旋转、缩放。水面几何不动（折射常量写死在着色器里），动物件与动水线等价。
湿带遮罩 = 打开 F.wetline 前后两张 BaseColor 之差，与同一栅格下的世界坐标逐像素对照：
水面以下不得有湿带，水面以上 1 cm 内必须全湿，分界离水面 ≤ 2 mm；毛细上沿要有起伏，不能是一刀切的直线。"""
import numpy as np
from driver import unpack

MM = 260                                                   # 1 单位 = 260 mm
LIMIT = 2
CM = 1/26
# 相对基准摆位的改动：升降（单位）、水平转角、缩放倍率
MOVES = [('原位',0,0,1),('升 3 cm',3*CM,0,1),('降 3 cm',-3*CM,0,1),('转 35°',0,.61,1),('缩到 0.88',0,0,.88),('放到 1.12 再转',0,-.5,1.12)]

JS = """()=>{
  const W=window.__wet={}, d=__dt, WY=d.dims.WY;
  const span=e=>{const p=e.hi.geometry.attributes.position,m=e.hi.matrix.elements;let a=1e9,b=-1e9;for(let i=0;i<p.count;i++){const y=m[1]*p.getX(i)+m[5]*p.getY(i)+m[9]*p.getZ(i)+m[13];a=Math.min(a,y);b=Math.max(b,y)}return [a,b]};
  const kind=e=>e.kind==='rock'?(/moss/.test(e.def.a)?'苔石':'石'):e.kind==='wood'?'木':e.kind==='prop'?'器物':null;
  const best={};for(const e of d.tank.hard.list){const k=e.hi&&e.def&&kind(e);if(!k||e.def.base)continue;const s=span(e);if(!best[k]||s[1]-s[0]>best[k].h)best[k]={id:e.id,h:s[1]-s[0]}}
  W.n=0;W.span=span;
  // 基准：水面切在物件从上往下三成处。本来就跨水线、而且露出够多的不动
  W.base=Object.entries(best).map(([k,v])=>{const e=d.tank.hard.get(v.id),s=span(e),y=e.hi.matrix.elements[13],rot=[...(e.def.rot??[0,0,0])],size=e.def.s;
    return {k,id:v.id,asset:e.def.a,y:s[1]>WY+0.12?y:y+WY-(s[1]-0.3*(s[1]-s[0])),rot,s:size,raised:s[1]<=WY+0.12}});
  W.move=(b,dy,turn,k)=>{const e=d.tank.hard.get(b.id),s=Array.isArray(b.s)?b.s.map(v=>v*k):b.s*k,patch={y:b.y+dy,rot:[b.rot[0],b.rot[1]+turn,b.rot[2]],s,on:false};
    d.world.edit(b.id,patch);W.n++;const t=span(e);                                // 缩放之后可能整件没入或离水：补一次高度，仍让水面穿过它
    if(t[1]<WY+0.08||t[0]>WY-0.08){d.world.edit(b.id,{y:patch.y+WY-(t[1]-0.3*(t[1]-t[0]))});W.n++}};
  // 镜头对准水面切过的那一圈：从前上方看，水上、水下两段同时入画
  W.look=b=>{const e=d.tank.hard.get(b.id),p=e.hi.geometry.attributes.position,m=e.hi.matrix.elements;let x0=1e9,x1=-1e9,z1=-1e9,n=0;
    for(let i=0;i<p.count;i++){const X=p.getX(i),Y=p.getY(i),Z=p.getZ(i),y=m[1]*X+m[5]*Y+m[9]*Z+m[13];if(Math.abs(y-WY)>0.05)continue;const x=m[0]*X+m[4]*Y+m[8]*Z+m[12],z=m[2]*X+m[6]*Y+m[10]*Z+m[14];n++;x0=Math.min(x0,x);x1=Math.max(x1,x);z1=Math.max(z1,z)}
    const w=Math.max(0.25,x1-x0),c=(x0+x1)/2,r=w*1.5+0.35;d.pose({pos:[c,WY+0.10+r*0.12,z1+r],tgt:[c,WY,z1-0.05],fov:34});return n};
  return W.base}"""


def judge(y, mask, rows=None):
    """y：离水面高度（mm，向上为正）；mask：0..1 湿带权重。返回分界误差与上沿起伏"""
    near = abs(y)<60
    y, wet = y[near], mask[near]>.5
    low, high = y[wet & (y<0)], y[~wet & (y>0) & (y<10)]
    err = max(-low.min() if low.size else 0, high.max() if high.size else 0)
    above = int(((y>LIMIT) & (y<10)).sum())
    under = int((y<-LIMIT).sum())
    return dict(errorMm=float(err), above=above, under=under, passed=bool(above>=200 and under>=200 and err<=LIMIT))


def crest(y, mask, x):
    """毛细上沿：按水平位置分 40 段，各段湿带的最高点。返回中位高度与起伏（mm）"""
    ok = (mask>.5) & (y>0) & (y<60)
    if ok.sum()<500:
        return dict(height=0, spread=0)
    x, y = x[ok], y[ok]
    b = np.clip(((x-x.min())/(np.ptp(x)+1e-9)*40).astype(int),0,39)
    top = np.array([np.percentile(y[b==i],98) for i in range(40) if (b==i).sum()>20])
    return dict(height=float(np.median(top)), spread=float(top.std()))


def check():
    rng = np.random.default_rng(1)
    y = rng.uniform(-50,50,200000)
    top = 20+6*np.sin(rng.uniform(0,9,y.size))
    band = lambda shift: ((y>shift) & (y<top+shift)).astype(float)
    half = band(0)*(rng.random(y.size)>.5)                 # 一半材质没接上水线：木湿、石不湿
    return {k:judge(y,m)['passed'] for k,m in [('贴合',band(0)),('高 3 mm',band(3)),('低 3 mm',band(-3)),('跟着物件走没跟水面',band(30)),('一半材质不湿',half),('没有湿带',y*0)]}


def mask_of(r):
    """湿带把颜色拉向 (0.8,0.02,0.02)，反解权重。贴图存的是反照率的平方根"""
    r.ev('__dt.set({wetline:0})')
    r.still()
    a = (unpack(r.ev("__dt.pixels('g',0)"),'u1')[...,:3]/255)**2
    r.ev('__dt.set({wetline:1})')
    r.still()
    b = (unpack(r.ev("__dt.pixels('g',0)"),'u1')[...,:3]/255)**2
    r.ev('__dt.set({wetline:0})')
    goal = np.array([.8,.02,.02])
    d = goal-a
    return np.clip(((b-a)*d).sum(-1)/np.maximum((d*d).sum(-1),1e-4),0,1)


def run(r):
    wy = r.ev('__dt.dims.WY')
    base = r.ev(JS)
    if not base:
        return dict(skipped='没有木、石、器物', passed=True)
    out = {}
    try:
        for step,(name,dy,turn,k) in enumerate(MOVES):
            r.ev('([dy,t,k])=>window.__wet.base.forEach(b=>window.__wet.move(b,dy,t,k))',[dy,turn,k])
            for b in base:
                r.ev('b=>window.__wet.look(b)',b)
                m = mask_of(r)
                xyz, label, entity = None, None, None
                data = r.ev('__dt.labels()')
                raw = unpack(data)
                ids = raw[...,3].astype(int)
                label, entity = np.array(data['labels'])[ids], np.array(data['entities'])[ids]
                # 物件本身，加上长在它身上的苔簇（苔是另一个网格，没有实体号；镜头只对着这一件）
                own = entity==b['id']
                tuft = label=='moss'
                y = (raw[...,1]-wy)*MM
                one = judge(y[own],m[own])
                one['crest'] = crest(y[own],m[own],raw[...,0][own])
                if (tuft & (y>LIMIT) & (y<10)).sum()>=200 and (tuft & (y<-LIMIT) & (y>-60)).sum()>=200:
                    one['moss'] = judge(y[tuft],m[tuft])
                    one['passed'] &= one['moss']['passed']
                one['passed'] &= one['crest']['spread']>=1
                out.setdefault(b['k'],dict(asset=b['asset'],raised=b['raised'],moves={}))['moves'][name] = one
                if step in (0,3):
                    r.image(f"wetline-{b['k']}-{step}",np.where((own|tuft)[...,None],np.stack([m*255,abs(y)<.6,own*60],-1)*[1,255,1],20))
    finally:
        r.ev('()=>{__dt.set({wetline:0});__dt.world.undo(window.__wet.n);__dt.world.forget()}')
    worst = max(x['errorMm'] for v in out.values() for x in v['moves'].values())
    return dict(worstMm=worst, limitMm=LIMIT, items=out, passed=all(x['passed'] for v in out.values() for x in v['moves'].values()))
