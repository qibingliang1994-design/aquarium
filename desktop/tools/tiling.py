"""T2.2：正射底床。保留全部非直流频率，同时看同频环尖峰、低频能量份额和重复位移。
三块区域：纯泥、纯砂、整幅。整幅先扣掉砂路本身（哪里铺砂是场景数据，不是平铺重复），未扣的数记在 raw，只供对照。"""
import base64
import numpy as np
from driver import lum, unpack


def measure(a):
    h,w = a.shape
    a = a-a.mean()
    power = abs(np.fft.fft2(a))**2
    power[0,0] = 0
    if power.sum()==0:
        return dict(passed=False)
    bins = np.rint(np.hypot(np.fft.fftfreq(h)[:,None],np.fft.fftfreq(w))*min(h,w)).astype(int)
    ring = np.bincount(bins.ravel(),power.ravel())/np.bincount(bins.ravel()).clip(1)
    peak = np.sqrt((power/np.maximum(ring[bins],1e-20)).max())
    share = power.max()/power.sum()
    corr = np.fft.ifft2(power).real
    corr /= corr[0,0]
    # 同一位移在反向也构成极大值。排除中心主瓣，平铺噪声也应能识别。
    local = np.ones_like(corr,bool)
    for axis in (0,1):
        for step in (1,-1):
            local &= corr>=np.roll(corr,step,axis)
    local[0,0] = False
    repeat = float(corr[local].max(initial=0))
    return dict(peak=peak,share=share,repeat=repeat,passed=bool(peak<6 and share<.10 and repeat<.50))


def flatten(y, path):
    """扣掉砂路轮廓：只拟合「泥色 → 砂色」这一条过渡（权重与它的 smoothstep 两项），沿砂路边缘的环纹扣不掉；
    再按泥、砂各自的起伏幅度归一，否则亮砂的起伏会盖住暗泥里的平铺。两步都只看权重、不看位置，贴图的重复抹不掉"""
    p = path.ravel().astype(float)
    base = np.stack([np.ones_like(p),p,p*p*(3-2*p)],1)
    d = y.ravel().astype(float)
    d = d-base@np.linalg.lstsq(base,d,rcond=None)[0]
    soil, sand = (d[m].std() if m.sum()>d.size*.02 else None for m in (p<.05,p>.95))
    soil, sand = soil or sand or 1, sand or soil or 1
    return (d/(soil*(1-p)+sand*p)).reshape(y.shape)


def zone(d, mask):
    """只看一种材料铺到的全部范围（形状不规则）：重复位移的相关按两侧重叠的面积归一，重叠不足四成的位移不看"""
    if mask.mean()<.05:
        return dict(repeat=None,passed=True)
    h,w = d.shape
    d = np.where(mask,d-d[mask].mean(),0)
    pad = (2*h,2*w)
    auto = lambda a: np.fft.irfft2(abs(np.fft.rfft2(a,s=pad))**2,s=pad)
    corr, area = auto(d), auto(mask.astype(float))
    corr = corr/np.maximum(area,1)/(corr[0,0]/area[0,0])
    ok = area>.4*area[0,0]
    for axis in (0,1):
        for step in (1,-1):
            ok &= corr>=np.roll(corr,step,axis)
    ok[0,0] = False
    repeat = float(corr[ok].max(initial=0))
    return dict(repeat=repeat,passed=bool(repeat<.50))


def check():
    rng = np.random.default_rng(4)
    a = rng.normal(size=(512,960))
    out = {'非周期':measure(a)['passed']}
    for k in (8,32,160,320,480):
        out[str(k)] = measure(a*.05+np.sin(np.arange(960)*2*np.pi/k))['passed']
        out['tile'+str(k)] = measure(np.tile(a[:k,:k],(512//k+1,960//k+1))[:512,:960])['passed']
    # 半缸白砂半缸泥：扣掉砂路后，非周期的要能过，平铺的、带条纹的照样要抓住
    v,u = np.mgrid[:512,:960]
    path = np.clip((v-300+60*np.sin(u/90))/20+.5,0,1)
    bed = lambda t: (.04+.02*t)*(1-path)+(.45+.05*t)*path
    out['把砂路当成重复'] = not measure(flatten(bed(a),path))['passed']
    for k in (32,160,320,480):
        out['砂路+tile'+str(k)] = measure(flatten(bed(np.tile(a[:k,:k],(512//k+1,960//k+1))[:512,:960]),path))['passed']
        out['砂路+条纹'+str(k)] = measure(flatten(bed(a*.05+np.sin(np.arange(960)*2*np.pi/k)),path))['passed']
    # 沿砂路边缘的等高环纹；只有暗泥平铺、亮砂不平铺
    slope = np.clip((v-300+60*np.sin(u/90))/240+.5,0,1)
    ring = (.04+.02*a)*(1-slope)+(.45+.05*a)*slope+.12*np.sin(slope*8*np.pi)
    out['砂路边环纹'] = measure(flatten(ring,slope))['passed']
    for k in (128,256):
        tile = np.tile(a[:k,:k],(512//k+1,960//k+1))[:512,:960]
        y = (.04+.02*tile)*(1-path)+(.45+.05*a)*path
        out['只有泥平铺'+str(k)] = measure(flatten(y,path))['passed'] and zone(flatten(y,path),path<.05)['passed']
    return out


# 取样框（左、右、上、下，占正射俯视图的比例；左 = 缸左，下 = 前玻璃），按各缸 bed.path 的最大内接矩形取，run 里再对着场景核一遍。
# None = 这口缸没有这种材料，不测，结果里写明。check.py 用 SAND 的键决定哪些缸跑本条
SAND = dict(classic=(.44,.576,.69,1),planted=(.515,.568,.51,.95),reef=(.46,.59,.72,1),iwagumi=(.546,.600,.28,1),donha=(.494,.580,.31,1),
            yururi=None,ashy=(.06,.925,.755,1),pond=(.40,.742,0,1),garden=(.492,.675,0,1))
SOIL = dict(reef=None,ashy=(.613,1,0,.53),pond=(.013,.31,.135,.605),garden=(0,.428,.29,.71))
LEFT = (0,.34,0,1)                                                              # 其余缸的左岸整片是泥


def part(a, box):
    h,w = a.shape[:2]
    return a[int(h*box[2]):int(h*box[3]),int(w*box[0]):int(w*box[1])]


def run(r):
    r.ev("__dt.only(['bed','grain'])")
    r.still()
    a = unpack(r.ev('__dt.labels(true)'),'u1')[...,:3]
    r.image('substrate',a)
    y = lum((a/255)**2)
    path = np.frombuffer(base64.b64decode(r.ev("""([w,h])=>{const p=__dt.def.bed.path,{HX,HZ}=__dt.dims,o=new Uint8Array(w*h);let s='';
        for(let j=0;j<h;j++)for(let i=0;i<w;i++)o[j*w+i]=Math.round(p(((i+.5)/w*2-1)*HX,((j+.5)/h*2-1)*HZ)*250);
        for(let i=0;i<o.length;i+=32768)s+=String.fromCharCode(...o.subarray(i,i+32768));return btoa(s)}""",[r.w,r.h])),'u1').reshape(r.h,r.w).astype('f')/250
    data, missing = {}, []
    for name,box,sand in (('soil',SOIL.get(r.args.scene,LEFT),False),('sand',SAND[r.args.scene],True)):
        if box is None:
            missing.append({'soil':'水草泥','sand':'化妆砂'}[name])
            continue
        p = part(path,box)                                                      # 着色按权重 0.4–0.6 混合，贴图高差与噪声最多再推 0.3
        if p.min()<.95 if sand else p.max()>.05:
            raise ValueError(f'{name} 取样框 {box} 混进了别的材料（权重 {p.min():.2f}–{p.max():.2f}），要按新的砂路重取')
        r.image('substrate-'+name,part(a,box))
        data[name] = measure(part(y,box))
    flat = flatten(y,path)
    data['full'] = measure(flat)
    data['soilAll'], data['sandAll'] = zone(flat,path<.05), zone(flat,path>.95)
    return dict(**data,raw=measure(y),absent=missing,passed=all(v['passed'] for v in data.values()))
