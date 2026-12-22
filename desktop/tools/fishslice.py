"""桌面鱼 Phase 0 取证。独立新页，保存原帧和诊断值。未标定的量不代签。"""
import argparse
import colorsys
import json
import os
import sys
from pathlib import Path
from types import SimpleNamespace
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
from driver import Browser, ROOT, Run, lum, unpack
from fishmove import cv2, slice_failures
from fishshot import sheet, shoot
from slot import hold

SCENES = dict(cardinal='classic', clown='reef', angelfish='planted')


def profiles(color, thick):
    """同一侧尾柄取十行，找最强梯度的位置。保留原列号，平图不算通过。"""
    if color.shape[:2] != thick.shape or len(thick)<10 or not np.isfinite(color).all() or not np.isfinite(thick).all():
        raise ValueError('剖面尺寸不符')
    rows = np.linspace(0,len(thick)-1,10).astype(int)
    def peaks(a):
        d = np.abs(np.diff(a[rows].astype(float),axis=1))
        if d.ndim==3: d = d.max(-1)
        if not np.all(d.max(1)>0): raise ValueError('缺少梯度')
        return d.argmax(1)
    x,y = peaks(color),peaks(thick)
    return dict(color=x.tolist(), thickness=y.tolist(), straight=bool(np.ptp(np.r_[x,y])==0))


def topology(image):
    """同网格 UV 已配准。统计大斑块和孔洞数，过滤孤立鳞片。"""
    if not np.isfinite(image).all(): raise ValueError('非有限纹样')
    a = cv2.resize(image.astype('f4'),(512,256),interpolation=cv2.INTER_AREA)
    a = cv2.GaussianBlur(a,(0,0),3)
    if np.ptp(a)<1e-5: raise ValueError('缺少纹样')
    _,mask = cv2.threshold(np.clip(a*255,0,255).astype('u1'),0,255,cv2.THRESH_OTSU)
    def count(m, holes):
        _,_,stats,_ = cv2.connectedComponentsWithStats(m)
        return sum(1 for x,y,w,h,area in stats[1:] if area>=200 and
                   (not holes or (x>0 and y>0 and x+w<512 and y+h<256)))
    return count(mask,False),count(255-mask,True)


def color_patch(rgb):
    """取同一解剖区的 CIELAB 色度。保留低饱和像素，避免洗灰时样本被筛掉。"""
    lab = cv2.cvtColor(rgb.astype('f4')/255,cv2.COLOR_RGB2Lab)
    return dict(chroma=float(np.median(np.hypot(lab[...,1],lab[...,2]))),
                lightness=float(np.median(lab[...,0])))


def chroma_deviation(value,reference):
    if not np.isfinite([value,reference]).all() or reference<=0:
        raise ValueError('缺可测色度参照')
    return abs(value-reference)/reference


def fidelity(linear, rgb, rough):
    """输入为线性反照率，输出为 sRGB。统一在 sRGB 计算主色 HSV，色相取圆周短弧。"""
    if linear.ndim!=3 or linear.shape[-1]!=3 or linear.shape!=rgb.shape or linear.shape[:2]!=rough.shape or not rough.size:
        raise ValueError('色彩样本未配准')
    for field in (linear,rgb,rough):
        if not np.isfinite(field).all() or field.min()<0 or field.max()>1:
            raise ValueError('色彩样本越界')
    source = np.where(linear<=.0031308,linear*12.92,1.055*linear**(1/2.4)-.055)
    def hs(a):
        color = np.median(a.reshape(-1,3),axis=0).astype('f4')
        hue,sat,_ = colorsys.rgb_to_hsv(*color.tolist())
        return [hue*360,sat]
    h,s = hs(source)
    u,v = hs(rgb)
    if s<1e-5: raise ValueError('输入主色无可测色相')
    angle = abs((u-h+180)%360-180)
    loss = max(0.,1-v/s)
    sigma = float(rough.astype('f8').std())
    return dict(inputHS=[h,s],outputHS=[u,v],hueShift=angle,saturationLoss=loss,
                roughStd=sigma,colorOK=angle<=15 and loss<=.25,roughOK=sigma>1/255)


def audit_color(r, bad_case):
    r.ev("""async ()=>{const d=__dt;
        d.pose({...d.fishShot('side','clown'),light:'white'});
        d.clearGI(); await d.step(150); d.fishShot('side','clown');
        d.pipe.skip.add('taa'); d.pipe.dof.value=0; d.view('final'); d.still(8);
    }""")
    rgb = r.screen()[...,:3]
    Image.fromarray(rgb).save(r.out/'final.png',compress_level=1)
    alb = unpack(r.ev('__dt.pixels("g",0)'),'u1')[...,:3].astype('u1')
    Image.fromarray(alb).save(r.out/'sqrt-albedo.png',compress_level=1)
    r.ev("()=>{__dt.view('roughness');__dt.still(8)}")
    rough_map = Image.fromarray(r.screen()).convert('L')
    rough_map.save(r.out/'roughness.png',compress_level=1)
    rows = clown_patches(r.out)
    for name,row in rows.items():
        x,y,X,Y = row['rect']
        box = np.s_[y:Y,x:X]
        source = (alb[box].astype('f4')/255)**2
        output = rgb[box].astype('f4')/255
        rough = np.array(rough_map.crop(row['rect']),dtype='f4')/255
        row.update(fidelity(source,output,rough))
        if bad_case:
            # 保持 HSV 色相与明度，仅将饱和度乘 0.7。
            washed = .7*output+.3*output.max(axis=2,keepdims=True)
            row['washed'] = fidelity(source,washed,rough)
            row['flat'] = fidelity(source,output,np.full_like(rough,.5))
        print(name,row,flush=True)
    return rows


def clown_patches(folder):
    # 固定侧面机位的中带后方与眼下橙区。保留全部像素，供侧面与白光审计共用。
    report = {}
    with Image.open(folder/'final.png') as final, Image.open(folder/'roughness.png') as rough:
        for name,box in [('flank',(246,161,294,200)),('cheek',(448,178,478,198))]:
            rect = tuple(round(v*s) for v,s in zip(box,(final.width/640,final.height/360)*2))
            region = np.asarray(rough.crop(rect).convert('L'),dtype='f4')/255
            report[name] = dict(rect=rect,roughViewStd=float(region.std()),
                                **color_patch(np.asarray(final.crop(rect).convert('RGB'))))
    return report


def midlines(a):
    """体表展开图的背、腹中线。逐行比较同一段躯干，保留梯度和镜像差的原始读数。"""
    h,w = a.shape
    if h<32 or h%2 or not np.isfinite(a).all(): raise ValueError('中线样本不完整')
    result = {}
    for name,y in [('dorsal',h//2),('ventral',0)]:
        strip = a[np.arange(y-16,y+16)%h,w//3:4*w//5].astype('f4')
        grad = np.abs(np.diff(strip,axis=0)).mean(axis=1)
        neighbors = np.delete(grad,15)
        result[name] = dict(gradient=float(grad[15]),adjacentMax=float(neighbors.max()),
                            peak=bool(grad[15]>neighbors.max()),
                            mirrorError=float(np.abs(strip[:16]-strip[:15:-1]).mean()))
    return result


def bad():
    x = np.arange(128)[None,:]
    y = np.arange(64)[:,None]
    arc = (x>40+(y-32)**2//24).astype(float)
    cut = (x+0*y>40).astype(float)
    twin = ((x-88)**2+(y-32)**2<12**2).astype(float)
    checks = [profiles(cut,cut)['straight'],not profiles(arc,arc)['straight'],
              topology(twin)==topology(np.roll(twin,9,axis=1)),
              topology(twin)!=topology(twin+np.roll(twin,-48,axis=1))]
    seam = np.repeat(y>=32,128,axis=1)
    checks.extend([midlines(seam)['dorsal']['peak'],midlines(seam)['ventral']['peak'],
                   midlines(np.vstack([arc,arc[::-1]]))['dorsal']['mirrorError']==0])
    good = [dict(speed=i/10,noise=3,fishTrail=2.5,missed=0,slowMissed=0) for i in range(1,11)]
    checks.append(not slice_failures(good))
    for field,value in [('noise',3.0001),('fishTrail',2.5001),('missed',1),('slowMissed',1)]:
        checks.append(slice_failures([{**good[0],field:value},*good[1:]])==[.1])
    orange = np.full((12,12,3),[212,76,17],dtype=np.uint8)
    washed = (orange.astype('f4')*.5+64).astype('u1')
    checks.append(chroma_deviation(color_patch(washed)['chroma'],color_patch(orange)['chroma'])>.15)
    # 独立构造失去散射、刚性摆鳍、闭嘴吞食，避免只测正例能否跑通。
    opaque = {k:dict(on=1,gain=0) for k in ('dorsal','ventral','tail')}
    rigid = np.zeros((30,3,4,2))
    rigid[:] = np.sin(np.arange(30)*2*np.pi/30)[:,None,None,None]
    for test,sample in ((check_gain,[opaque,opaque]),(wave_phase,rigid),
                        (check_contact,[dict(gapTL=.01,atContact=0)])):
        try:
            test(sample)
        except ValueError:
            checks.append(True)
        else:
            raise RuntimeError(f'{test.__name__} 放过反例')
    if not all(checks): raise RuntimeError(checks)
    print('尾柄直切、弧形过渡、平移克隆、独立双斑、十速临界、四种越界、主色洗灰、无透光、刚性鳍和闭嘴吞食',checks)


def bands(image):
    # 只取体侧中后段，排除眼、吻和图集边界。保留配准后成片重合的弯曲带缘。
    small = cv2.resize(image.astype('f4'),(512,256),interpolation=cv2.INTER_AREA)
    a = cv2.GaussianBlur(np.sqrt(np.clip(small,0,1)),(0,0),1)
    return cv2.Canny((255*a).astype('u1'),45,95)[:,180:490]


def overlap(a,b):
    _,_,stats,_ = cv2.connectedComponentsWithStats(a&b)
    return max((int(n) for x,y,w,h,n in stats[1:] if w>=12 and h>=12),default=0)


def patterns(r,id):
    """全局连通数抓不到局部复用，另找 UV 上精确重合超过图宽四分之一的连续曲线。"""
    count = r.ev('id=>__dt.fishIds().find(s=>s.id===id).n',id)
    if count<2: raise ValueError('缺同种对照')
    sig,edges,lines = [],[],[]
    for i in range(count):
        a = unpack(r.ev('a=>__dt.pattern(...a)',[id,i]))[...,0]
        lines.append(midlines(a))
        sig.append(topology(a))
        edges.append(bands(a))
    shared = [(i,j,overlap(edges[i],edges[j])) for i in range(count) for j in range(i)]
    return dict(signatures=sig,midlines=lines,duplicates=len(sig)-len(set(sig)),shared=[p for p in shared if p[2]>128])


def atlas(id):
    folder = ROOT/'desktop/public/assets/models'/('studio' if os.getenv('AQ_SCULPT')=='1' else 'slice')/f'fish_{id}'
    x,y,w,h = json.loads((folder/'atlas.json').read_text())['rects']['body']
    box = (x+w-120,y+h//10,x+w-2,y+4*h//10)
    color,orm = [np.array(Image.open(folder/f).crop(box)) for f in ('alb.webp','orm.jpg')]
    return profiles(color[...,:3],orm[...,0])


ECO = """([flow,minutes])=>{
  const d=__dt, {schools,space}=d.fish, out={};
  for(const s of schools) out[s.spec.id]={frames:0,up:0,near:0,spacing:null};
  if(out.angelfish) out.angelfish.nearest=[];
  const fish=schools.find(s=>s.spec.id==='mandarin');
  if(fish) out.mandarin.individuals=fish.pos.map((p,i)=>({
    startH:(p.y-space.ground(p.x,p.z))/(fish.spec.H*fish.sim.growth[i]),
    near:Array(minutes).fill(0),sand:Array(minutes).fill(0)
  }));
  for(let j=0;j<3600*minutes;j++){
    d.fish.update(1/60,d.clock.t+j/60,flow ? {} : {current:0});
    for(const s of schools) for(let i=0;i<s.spec.count;i++){
      const p=s.pos[i], o=out[s.spec.id], h=s.spec.H*s.sim.growth[i];
      o.frames++; o.up -= s.sim.smv[i].x;
      const gap=Math.min(p.y-space.ground(p.x,p.z),space.half.x-Math.abs(p.x),
        space.half.z-Math.abs(p.z),space.field.dist(p.x,p.y,p.z));
      if(gap<=1.5*h) o.near++;
      if(s===fish){
        const k=Math.floor(j/3600), q=o.individuals[i];
        if(gap<=1.5*h) q.near[k]++;
        if(p.y-space.ground(p.x,p.z)<=1.5*h) q.sand[k]++;
      }
      if(s.spec.id==='angelfish'){
        let nearest=Infinity;
        for(let k=0;k<s.spec.count;k++) if(i!==k) nearest=Math.min(nearest,p.distanceTo(s.pos[k])/s.spec.L);
        o.nearest.push(nearest);
        o.spacing=Math.min(o.spacing??Infinity,nearest);
      }
    }
  }
  for(const o of Object.values(out)){o.up/=o.frames;o.near/=o.frames;}
  return out;
}"""

# 在显卡上取动态顶点，回传代表点，避免把全网格每帧送到 Python。
POSE = """async id=>{
  const d=__dt, g=d.fishes.find(a=>a.name==='fish_'+id).geometry.attributes;
  const pick=score=>{
    let best=0,index=-1;
    for(let i=0;i<g.position.count;i++){const w=score(i);if(w>best){best=w;index=i}}
    if(index<0) throw Error('缺部位 '+id);
    return index;
  };
  const jaw=pick(i=>g._detail.getW(i)), gill=pick(i=>g._detail.getX(i));
  const pec=side=>pick(i=>g._fin.getX(i)===4 && Math.sign(g.position.getZ(i))===side ? g._fin.getY(i):0);
  const l=pec(-1),r=pec(1), tip=pick(i=>g._fin.getX(i)===1 ? g.position.getY(i):0);
  const rows=[];
  for(let k=0;k<32;k++){
    const t=k*2*Math.PI/(30*4.2), bite=k===31?1:0;
    const {pos:p}=await d.posed(id,{t,bite,cyc:k/30,flap:k/15,flapAmp:0.46,bend:0.8,open:k===30?1:0.25});
    rows.push([p[jaw*3+1],Math.abs(p[gill*3+2]),p[l*3+2],p[r*3+2],p[tip*3+2],p[l*3+1]]);
  }
  return rows;
}"""


# 同一鳍条在图集的横坐标恒定，三片鳍各占图集的一段，取各自那段正中的一条。刚性对照复用同一网格、体轴和转弯，只去掉鳍膜的二次波。
RAYS = """async id=>{
  const d=__dt, g=d.fishes.find(a=>a.name==='fish_'+id).geometry.attributes;
  const ids=[];
  for(const part of [1,2,3]){
    const ray=[]; let u0=Infinity, u1=-Infinity;
    for(let i=0;i<g.position.count;i++) if(g._fin.getX(i)===part){ u0=Math.min(u0,g.uv.getX(i)); u1=Math.max(u1,g.uv.getX(i)); }
    for(const span of [0,.35,.65,1]){
      let best=Infinity,index=-1;
      for(let i=0;i<g.position.count;i++){
        if(g._fin.getX(i)!==part) continue;
        const score=Math.abs(g.uv.getX(i)-(u0+u1)/2)+Math.abs(g._fin.getY(i)-span);
        if(score<best){best=score;index=i}
      }
      if(index<0 || best>.04) throw Error('同一鳍条缺样 '+part);
      ray.push(index);
    }
    ids.push(ray);
  }
  const frames=[], mesh=[];
  let index, parts;
  for(let k=0;k<30;k++){
    const pose={cyc:k/30,amp:.85,bend:1.2,dorsal:1};
    const live=await d.posed(id,pose), control=await d.posed(id,{...pose,rigid:true});
    mesh.push(live.pos);
    if(!k){index=live.index; parts=live.part}
    frames.push(ids.map(ray=>ray.map(i=>[live.pos[i*3+2],control.pos[i*3+2]])));
  }
  return {ids,frames,mesh,index,parts};
}"""


def wave_phase(frames):
    """相对同位置的刚性体轴求二次波，再比较近根、中部和梢部的一阶相位。"""
    a = np.asarray(frames)
    if a.shape!=(30,3,4,2) or not np.isfinite(a).all():
        raise ValueError('鳍条轨迹不完整')
    residual = a[...,0]-a[...,1]
    harmonic = np.fft.rfft(residual,axis=0)[1]/15
    if np.any(np.abs(harmonic[:,1:])<1e-6):
        raise ValueError('缺二次波')
    delay = -np.angle(harmonic[:,2:]/harmonic[:,1:-1],deg=True)
    if np.any(delay<=0):
        raise ValueError(f'鳍梢没有依序滞后 {delay}')
    return dict(degrees=delay.tolist(),amplitude=np.abs(harmonic).tolist())


# 吻端取这一帧实际画出来的位置：实例数据里的朝向，加上当时的弯体。模拟的平滑速度方向和画面里的头差一截，不能当吻端
FEED = """async id=>{
  const d=__dt, s=d.fish.schools.find(q=>q.spec.id===id), events=[], {spineAt}=await import('/src/fish/body.js');
  const snout=i=>{
    const a=s.view.inst, o=i*a.length/s.view.yaw.length, G=s.view.shape.gait, l=spineAt(G,G.snout,a[o+8],a[o+9],a[o+10]), v=s.pos[i].clone();
    v.set(l.x,0,l.z).multiplyScalar(a[o+3]);
    const [x,y,z,w]=a.slice(o+4,o+8), tx=2*(y*v.z-z*v.y), ty=2*(z*v.x-x*v.z), tz=2*(x*v.y-y*v.x);
    return v.set(v.x+w*tx+y*tz-z*ty+a[o], v.y+w*ty+z*tx-x*tz+a[o+1], v.z+w*tz+x*ty-y*tx+a[o+2]);
  };
  const feeder={consume(p){this.last=p.p;this.radius=p.r;return d.feed.consume(p)}};
  for(let frame=0;frame<900;frame++){
    if(frame%240===0){
      const p=s.pos[(frame/240)%s.spec.count];
      d.feed.drop(p.x,p.z,{n:12,seed:40+frame});
    }
    const t=d.clock.t+frame/60;
    d.feed.update(1/60,t);
    d.fish.update(1/60,t,{pellets:d.feed.pellets,feeder,onEat(q,i){
      if(q!==s) return;
      const nose=snout(i);
      events.push({frame,i,distanceTL:nose.distanceTo(feeder.last)/(s.spec.L*s.sim.growth[i]),gapTL:(nose.distanceTo(feeder.last)-feeder.radius)/(s.spec.L*s.sim.growth[i]),atContact:s.view.jaw[4*i],peak:0});
    }});
    for(const e of events) if(frame-e.frame<20) e.peak=Math.max(e.peak,s.view.jaw[4*e.i]);
  }
  return events;
}"""


LEVEL = 1/255/12.92                                                    # 8 位显示最暗一级对应的线性亮度


def thin_gain(on,off,skin):
    """纯背光下按躯干局部高度划分取样区，避免用亮度选点。
    关掉透光后，背着光的体侧本来就该全黑，有时是 0，有时剩 1e-8 量级的残值。基线低于显示最暗一级时按一级算：
    读数只会偏小，不会因为除以近零值虚高，也不会因为正好是 0 就没有结论。"""
    if not skin.any() or on.shape!=off.shape or on.shape[:2]!=skin.shape:
        raise ValueError('背光配准缺样')
    y,x = np.nonzero(skin)
    u = (x-x.min())/max(1,np.ptp(x))
    h = len(skin)
    top = skin.argmax(0)[x]
    bottom = h-1-skin[::-1].argmax(0)[x]
    v = (y-top)/np.maximum(1,bottom-top)
    flank = (u>.25)&(u<.75)
    zones = dict(dorsal=flank&(v>.02)&(v<.17),ventral=flank&(v>.83)&(v<.98),
                 tail=(u>.06)&(u<.22)&(v>.15)&(v<.85),core=(u>.55)&(u<.76)&(v>.52)&(v<.75))
    result = {}
    for key,take in zones.items():
        if not take.any(): raise ValueError('缺少薄肉剖面 '+key)
        a,b = [q[y[take],x[take],:3].astype('f4').mean(0) for q in (on,off)]
        if not np.isfinite([a,b]).all(): raise ValueError('背光非有限值')
        light,dark = float(lum(a)),float(lum(b))
        result[key] = dict(pixels=int(take.sum()),on=light,off=dark,deltaRGB=(a-b).tolist(),
                           gain=light/max(dark,LEVEL)-1)
    return result


def check_gain(pair):
    """正放、倒置各量一次，每区的增益都要够。"""
    for zone in ('dorsal','ventral','tail'):
        samples = [q[zone] for q in pair]
        if len(samples)!=2 or any(not q['gain']>=.15 for q in samples):
            raise ValueError('薄肉区增益不足 '+zone)


def check_tissue(gm):
    """仅用于单鱼着色镜头。厚组织也必须写入样板标记，防止贴图量化导致 BRDF 分块。"""
    code = gm[...,3].astype('f4')
    mask = code-np.rint(code*64/255)*255/64 < -.507
    count = int(mask.sum())
    lost = int((gm[...,0][mask]==0).sum())
    if not count or lost:
        raise ValueError(f'鱼皮标记缺失 {lost}/{count}')
    return count


def check_contact(events):
    """校验吞咽触发契约，角度和盲审仍需独立标定。"""
    if not events: raise ValueError('投喂窗口内没有吞咽样本')
    for e in events:
        if not (np.isfinite(e['gapTL']) and e['gapTL']<=.02 and e['atContact']==1):
            raise ValueError(f'未张口或吻端未接触 {e}')


def movement(r,id):
    trace = np.asarray(r.ev(POSE,id))
    if trace.shape!=(32,6) or not np.isfinite(trace).all(): raise ValueError('姿态缺样')
    jaw,gill,left,right,tip,_ = trace[:30].T
    corr = [np.corrcoef(-jaw,np.roll(gill,-k))[0,1] for k in range(30)]
    if not np.isfinite(corr).all(): raise ValueError('颌鳃无运动')
    return dict(trace=trace.tolist(),lagDegrees=int(np.argmax(corr))*12,
                biteDrop=float(trace[1,0]-trace[31,0]),brakeY=float(trace[30,5]-trace[0,5]),
                pectoralRanges=[float(np.ptp(a)) for a in (left,right)],tipRange=float(np.ptp(tip)))


def detached_outline(rgb):
    """固定逆光机位的头背对蓝水裁区。鱼体连续，水面双线性取色泄漏会额外画出悬空碎线。"""
    skin = rgb[...,0].astype('f')-rgb[...,2] > -40
    _,_,stats,_ = cv2.connectedComponentsWithStats(skin.astype('u1'))
    areas = stats[1:,cv2.CC_STAT_AREA]
    if not len(areas) or skin.all():
        raise ValueError('逆光裁区缺少头背或水体')
    return int(areas.sum()-areas.max())


def capture(r,id):
    ev,folder = r.ev,r.out
    shot = lambda kind: ev('([id,k])=>__dt.fishShot(k,id)',[id,kind])
    def snap(name,view='final'):
        ev("v=>{__dt.view(v);__dt.still(8)}",view)
        frame = r.screen()
        path = folder/f'{name}.png'
        Image.fromarray(frame).save(path,compress_level=1)
        return path
    cams = shoot(r,folder,[id],['side','mouth','backlit','glass','tail','top','belly','front'],fmt='png')
    (folder/'cameras.json').write_text(json.dumps(cams,indent=1))
    ev("()=>{__dt.pipe.skip.add('taa');__dt.pipe.dof.value=0}")
    pose = shot('side')
    ev("o=>__dt.gauge('ball',o)",dict(p=[0,1.15+.21*pose['L'],.45],r=.052*pose['L']))
    files = [snap(k,k) for k in ('final','specular','scatter','roughness')]
    sheet(files,folder/'optics.jpg')
    tissue = check_tissue(unpack(ev('__dt.pixels("g",2)'),'u1'))
    ev('__dt.gauge(null)')
    for k in ('mouth','front','top','tail','belly'):
        shot(k)
        ev('__dt.set({plain:1})')
        snap('clay-'+k)
    ev('__dt.set({plain:0})')
    shot('backlit')
    backlit = snap('raw-backlit')
    if id=='clown' and os.getenv('AQ_SCULPT')=='1' and (r.w,r.h)==(3840,2160):
        with Image.open(backlit) as frame:
            stray = detached_outline(np.asarray(frame.crop((3240,540,3840,695))))
        if stray: raise ValueError(f'头背轮廓外有 {stray} 个脱离像素')
    shot('side')
    ev("o=>__dt.gauge('card',o)",dict(p=[0,1.15,.14],w=pose['L']*1.55,h=1.3,glow=2,stripes=True))
    stripes = np.asarray(Image.open(snap('raw-stripes'))).astype('f4')
    ev('__dt.still(31)')
    phase = r.screen().astype('f4')
    ev("__dt.pipe.skip.add('forward')")
    background = np.asarray(Image.open(snap('no-forward'))).astype('f4')
    ev('__dt.still(31)')
    other = r.screen().astype('f4')
    # 两次不同帧的前向贡献相减，剥掉板后动景，拒绝没有实际膜样本的截帧。
    mask = np.abs(stripes-background).max(-1)>12
    if not mask.any(): raise ValueError('前向无样本')
    residual = lum((stripes-background)-(phase-other))
    noise = float(np.sqrt(np.mean(residual[mask]**2)))
    print('透明层差分像素',mask.sum(),'跨帧残差',noise,flush=True)
    ev("__dt.pipe.skip.delete('forward')")
    ev('__dt.gauge(null)')
    # 只保留后上方的一盏灯，投影矩阵与灯位同步。单独记录透射层和同位置灰球。
    ev("""()=>{
      const d=__dt,l=d.lamps.lamps[0];
      d.set({room:0,gi:0,ssgi:0,caustic:0,blue:0});
      d.lamps.K.value.set(1.22,0,0); d.F.screen.value.set(0,0,0,0);
      l.pos.value.set(0,2.1,-.85);
      for(const cam of [l.cam,l.dyn]){
        cam.position.copy(l.pos.value);cam.lookAt(0,1.15,.45);cam.updateMatrixWorld();
      }
      l.mat.value.multiplyMatrices(l.cam.projectionMatrix,l.cam.matrixWorldInverse);
      d.lamps.invalidate();d.clearGI();
    }""")
    # 保留含造景遮挡的原图。标定时只让鱼参与投影，防止缸背挡住临时后灯。
    snap('back-scene','direct')
    ev("__dt.only(['fish'])")
    snap('back-direct','direct')
    gain = None
    if id=='cardinal': lit = unpack(ev('__dt.pixels("lit",0)'))
    snap('back-scatter','scatter')
    # 固定投影和灯光，关掉鱼皮透射和包裹漫射。仍使用同一材质、法线、阴影与镜面。
    try:
        ev('__dt.pipe.fishSSS.value=0')
        snap('back-opaque','direct')
        if id=='cardinal': opaque = unpack(ev('__dt.pixels("lit",0)'))
        snap('back-scatter-off','scatter')
        off_rgb = unpack(ev('__dt.pixels("lit",0)'))[...,:3]
        code = unpack(ev('__dt.pixels("g",2)'),'u1')[...,3]
        skin = code-np.rint(code*64/255)*255/64 < -.507
        if id=='cardinal':
            gain = thin_gain(lit,opaque,skin)
            print('线性背光',gain,flush=True)
        if not skin.any() or np.any(off_rgb[skin]):
            raise ValueError('关闭鱼体 SSS 后透射通道仍有能量')
    finally:
        ev('__dt.pipe.fishSSS.value=1')
    inverted = None
    if id=='cardinal':
        # 沿观察轴转 180°，同一侧的腹缘转向后灯。每对仅切换 SSS，读回后旋回解剖方向。
        ev("()=>__dt.fishShot('side','cardinal',{pitch:Math.PI})")
        snap('inverted-on','direct')
        a = unpack(ev('__dt.pixels("lit",0)'))
        try:
            ev('__dt.pipe.fishSSS.value=0')
            snap('inverted-off','direct')
            b = unpack(ev('__dt.pixels("lit",0)'))
            code = unpack(ev('__dt.pixels("g",2)'),'u1')[...,3]
            mask = code-np.rint(code*64/255)*255/64 < -.507
            inverted = thin_gain(a[::-1,::-1],b[::-1,::-1],mask[::-1,::-1])
        finally:
            ev('__dt.pipe.fishSSS.value=1')
            shot('side')
    ev("o=>{__dt.only(['gauge']);__dt.gauge('ball',o)}",dict(p=[0,1.15,.45],r=.1*pose['L']))
    snap('ball-direct','direct')
    ev("__dt.only(['fish']);__dt.gauge(null);__dt.set({lamp:0})")
    off = {}
    for k in ('scatter','specular'):
        snap('off-'+k,k)
        roi = [r.w//2-160,r.h//2-64,320,128]
        layer = unpack(ev("rect=>__dt.pixels('lit',0,rect)",roi))[...,:3]
        off[k] = float(np.abs(layer).max())
    return dict(thinGain=gain,invertedGain=inverted,tissuePixels=tissue,offMax=off,forwardPixels=int(mask.sum()),forwardRMS=noise)


def sweep(r,id):
    """固定主灯，角度逐 5° 取线性镜面高频方差。鱼皮按 G-buffer 标志腐蚀三像素。"""
    r.ev("""()=>{
      const d=__dt;
      d.set({gi:0,room:0,ssgi:0,caustic:0,blue:0});
      d.lamps.K.value.set(1.22,0,0); d.pipe.skip.add('taa');
      d.pipe.dof.value=0; d.view('specular');
    }""")
    rows = []
    for deg in range(0,61,5):
        r.ev("([id,yaw])=>{__dt.fishShot('side',id,{yaw,amp:0});__dt.still(8)}",[id,np.radians(deg)])
        b = unpack(r.ev("__dt.pixels('g',2)"),'u1')[...,3]
        mask = cv2.erode((b-np.rint(b*64/255)*255/64 < -.507).astype('u1'),np.ones((9,9),'u1'))>0
        spec = lum(unpack(r.ev("__dt.pixels('lit',0)")))
        if not mask.any() or not np.isfinite(spec[mask]).all(): raise ValueError('镜面层缺样')
        hi = spec-cv2.GaussianBlur(spec,(0,0),2)
        rows.append(dict(deg=deg, pixels=int(mask.sum()), variance=float(hi[mask].var())))
        Image.fromarray(np.clip(np.sqrt(np.maximum(spec,0))*255,0,255).astype('u1')).save(r.out/f'spec-{deg}.png')
    return rows


def check_front_film(before, after):
    """镜面前的鳍不能随背景水波挪动，光学深度也要原样传到景深通道。"""
    front = (before>0)&(before<1)
    if not front.any() or not np.array_equal(before[front]*256,after[front]):
        raise ValueError('镜面前的鳍膜缺样或被水波移走')
    return int(front.sum())


def interfaces(r,id):
    """关 TAA，分别查焦外、俯视水波和水面×右壁双镜像。只报告实际读回的前向覆盖。"""
    ev = r.ev
    ev("id=>{const d=__dt;d.fishShot('side',id);d.pipe.skip.add('taa');d.pipe.dof.value=0;d.still(8)}",id)
    def snap(name):
        frame = r.screen()
        Image.fromarray(frame).save(r.out/(name+'.png'),compress_level=1)
        return lum(frame.astype('f4'))
    base = snap('sharp')
    mask = r.hdr('face')[...,3]>=3
    ev("()=>{const d=__dt;d.pipe.aim.value=.35;d.pipe.dof.value=1;d.still(8)}")
    focus = snap('defocus')
    def hf(a):
        return float(np.sqrt(np.mean((a-cv2.GaussianBlur(a,(0,0),1.5))[mask]**2)))
    if not mask.any(): raise ValueError('景深无前向样本')
    result = dict(pixels=int(mask.sum()),sharp=hf(base),defocused=hf(focus))
    if id=='clown':
        ev("id=>{const d=__dt;d.fishShot('backlit',id);d.pipe.dof.value=0;d.still(8)}",id)
        snap('front-film')
        # 逆光侧下方腹鳍与水面倒影交叠的区域。上一次只检查倒影本身是否移动。
        roi = [r.w*2//3,r.h*16//27,r.w//6,r.h*2//9]
        result['frontFilm'] = check_front_film(r.hdr('comp',rect=roi)[...,3],r.hdr('face',rect=roi)[...,3])
    for kind in ('surface','double'):
        ev("""([id,kind])=>{
          const d=__dt,{HX,WY}=d.dims, top=kind==='surface';
          const p=top?[0,WY-.32,.08]:[HX-.18,WY-.16,.05];
          const cam=top?[0,3.6,.52]:[.5,.8,2.5];
          const target=top?p:[2*HX-p[0],2*WY-p[1],p[2]];
          d.pin({id,p,amp:0});d.pipe.dof.value=0;
          d.look(cam,d.warpPoint(target,cam,top?4:1),11);
          d.still(8);
        }""",[id,kind])
        samples = result[kind] = []
        for i in range(3):
            if i: ev('()=>{__dt.clock.t+=1/60;__dt.still(8)}')
            snap(f'{kind}-{i}')
            # 只取瞄准的中心像，排除同一画幅中的原件和另外两张单镜像。
            roi = [r.w*3//8,r.h*3//8,r.w//4,r.h//4]
            before = r.hdr('comp',rect=roi)[...,3]>=3
            after = r.hdr('face',rect=roi)[...,3]>=3
            samples.append(dict(raw=int(before.sum()),warped=int(after.sum()),changed=int((before!=after).sum())))
    return result


def check_spacing(school):
    """60 秒非喂食巡游，每帧每尾取最近同类，避免远距离配对稀释挤靠。"""
    values = np.asarray(school.pop('nearest'),dtype=float)
    if values.size!=school['frames'] or not values.size or not np.isfinite(values).all():
        raise ValueError('神仙鱼间距缺样')
    school['spacingP05'] = float(np.percentile(values,5))
    if school['spacingP05']<.85:
        raise ValueError(f"神仙鱼最近邻 P05 {school['spacingP05']} 低于 0.85 标称体长")


def check_steady(fish):
    """逐条逐分钟检查，不允许用同缸平均或稳态均值掩盖失败窗口。"""
    if not fish or any(not np.isfinite(f['startH']) or f['startH']<=1.5 or len(f['near'])!=5
                       or any(not .70*3600<=n<=3600 for n in f['near']) for f in fish):
        raise ValueError('起点太近或存在不达标的分钟窗口')


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('out',type=Path,nargs='?')
    ap.add_argument('--id',choices=SCENES,default='cardinal')
    ap.add_argument('--color',action='store_true',help='公子小丑标准白光管线审计，配 --bad 另测 Phase 4 与洗灰反例')
    ap.add_argument('--interfaces',action='store_true',help='同相位焦外、俯视水面与双镜像三帧')
    ap.add_argument('--steady',action='store_true',help='青麒麟自然出生，连续五分钟逐鱼逐分钟检查')
    ap.add_argument('--sweep',choices=['base','slice'])
    ap.add_argument('--bad',action='store_true',help='离线反例，指定输出目录时追加同缸青麒麟实机反例')
    ap.add_argument('--port',type=int,default=5195)
    ap.add_argument('--size',default='3840x2160')
    a = ap.parse_args()
    if a.color and (a.interfaces or a.steady or a.sweep): ap.error("白光审计需单独运行")
    if a.color: a.id="clown"
    if a.interfaces and (a.bad or a.sweep or a.steady): ap.error('界面检查需单独运行')
    if a.steady and (a.bad or a.sweep): ap.error('长时生态需单独运行')
    if a.steady: a.id='clown'
    if a.bad:
        bad()
        if not a.out: return
        if a.sweep: ap.error('反例和转体扫描须分别运行')
        a.id='clown'
    if not a.out: ap.error('缺输出目录')
    hold()
    id = a.id
    r = Run(SimpleNamespace(out=str(a.out/id),scene=SCENES[id],size=a.size,port=a.port,query=({'fishV2':int(not a.bad),'sculpt':int(not a.bad)} if a.color else {'fishV2':int(a.sweep!='base')})),['slice'])
    results = dict(sweep=a.sweep)
    with sync_playwright() as p:
        b = Browser(p,r.w,r.h,hold.index)
        try:
            r.open(b)
            if a.color:
                studio = r.ev('__dt.fishes.find(f=>f.name==="fish_clown").meta.studio===true')
                if studio==a.bad: raise RuntimeError('模型分支错误')
                rows = results['color'] = audit_color(r,a.bad)
                if r.errors: raise RuntimeError(r.errors[:3])
                if a.bad and all(row['colorOK'] and row['roughOK'] for row in rows.values()):
                    raise ValueError('Phase 4 反例未检出')
                for row in rows.values():
                    if a.bad:
                        if row['washed']['colorOK'] or row['flat']['roughOK']: raise ValueError('反例未检出')
                    elif not row['colorOK'] or not row['roughOK']: raise ValueError('V1.3 未通过')
                return
            if a.interfaces:
                q = results['interfaces'] = interfaces(r,id)
                print(q,flush=True)
                if r.errors or not q['defocused']<q['sharp'] or any(not s['warped'] or not s['changed']
                        for kind in ('surface','double') for s in q[kind]):
                    raise ValueError('焦外衰减或波面覆盖缺样，查阅逐帧记录')
                return
            if a.steady:
                for flow in (False,True):
                    r.ev('__dt.reset()')
                    q = results['flow' if flow else 'still'] = r.ev(ECO,[flow,5])['mandarin']
                    print(flow,q,flush=True)
                for mode in ('still','flow'):
                    check_steady(results[mode]['individuals'])
                if r.errors: raise RuntimeError(r.errors[:3])
                return
            if a.bad:
                q = results['mandarin'] = patterns(r,'mandarin')
                print('青麒麟',q)
                if len(q['signatures'])!=2 or not q['shared'] or r.errors:
                    raise RuntimeError('未抓住同缸两条青麒麟的拓扑重复，或页面异常')
                return
            active = r.ev('id=>__dt.fishes.find(a=>a.name==="fish_"+id)?.meta.slice??0',id)
            if bool(active)!=(a.sweep!='base'): raise RuntimeError('样板开关与实际资产不一致')
            if a.sweep:
                results['angles'] = sweep(r,id)
                if r.errors: raise RuntimeError(r.errors[:3])
                return
            results['tail'] = atlas(id)
            results['pose'] = movement(r,id)
            if id=='angelfish' and os.getenv('AQ_SCULPT')=='1':
                rays = results['rays'] = r.ev(RAYS,id)
                # 保存这一轮实际的 GPU 顶点供 Blender 做逐帧自交和翻面检查。
                np.savez(r.out/'dynamic.npz',pos=np.asarray(rays.pop('mesh'),dtype='f').reshape(30,-1,3),
                         index=np.asarray(rays.pop('index')).reshape(-1,3),part=rays.pop('parts'))
                rays.update(wave_phase(rays['frames']))
            if id!='cardinal':
                results['topology'] = patterns(r,id)
            for flow in (False,True):
                r.ev('__dt.reset()')
                results['flow' if flow else 'still'] = r.ev(ECO,[flow,1])
            r.ev('__dt.reset()')
            results.update(capture(r,id))
            if id=='cardinal':
                check_gain([results['thinGain'],results['invertedGain']])
            if id=='clown': results['colorPatches'] = clown_patches(r.out)
            r.ev('__dt.reset()')
            results['feed'] = r.ev(FEED,id)
            check_contact(results['feed'])
            if id=='angelfish':
                for mode in ('still','flow'):
                    check_spacing(results[mode][id])
            if r.errors: raise RuntimeError(r.errors[:3])
        finally:
            (r.out/'slice.json').write_text(json.dumps(results,indent=1,allow_nan=False))
            r.save()
            b.close(not r.errors)


if __name__=='__main__': sys.exit(main())
