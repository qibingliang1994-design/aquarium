"""T5.1：GPU 斜率重建法线，另取界面通道实际水面反射，逐帧二维自相关和全时延互相关。"""
import numpy as np
from driver import lum, unpack


def strongest(r, peak, dip=.3):
    """最强的周期峰。等距条带的相关会先落下去再升回来；只有一条灯带时，沿带方向一路都高、中间没有谷，不算。"""
    h,w = r.shape
    for y,x in sorted(np.argwhere(peak & (r>.5)).tolist(),key=lambda q:-r[q[0],q[1]]):
        v,u = y-h if y>h//2 else y, x-w if x>w//2 else x
        n = max(abs(u),abs(v))*2+1
        line = r[np.rint(np.linspace(0,v,n)).astype(int)%h,np.rint(np.linspace(0,u,n)).astype(int)%w]
        if r[y,x]-line.min()>=dip:
            return float(r[y,x])
    return 0.


def analyse(a):
    # t,y,x,c，去各帧各通道均值；合并法线分量的功率，不在通道间做位移。
    a = a-a.mean((1,2),keepdims=True)
    flat = a.reshape(len(a),-1)
    norm = np.linalg.norm(flat,axis=1)
    if np.any(norm<1e-8):
        return dict(passed=False)
    flat = flat/norm[:,None]
    gram = flat@flat.T
    # 补零做线性自相关（循环自相关会把窗内唯一一条灯带反射绕回来误报成周期），再逐位移按两侧重叠区的能量归一：
    # 长周期条纹不会被补零的三角窗压低。只在半个窗口以内找峰，再远重叠太少
    hh,ww = a.shape[1:3]
    pad = (2*hh,2*ww)
    spatial = np.fft.ifft2((abs(np.fft.fft2(a,s=pad,axes=(1,2)))**2).sum(-1)).real
    energy, window = np.fft.fft2((a**2).sum(-1),s=pad), np.fft.fft2(np.ones((hh,ww)),s=pad)
    spatial /= np.sqrt(np.maximum(np.fft.ifft2(np.conj(window)*energy).real*np.fft.ifft2(np.conj(energy)*window).real,1e-12))
    dy,dx = (np.minimum(np.arange(2*n),2*n-np.arange(2*n)) for n in (hh,ww))
    far = (dy>hh//2)[:,None] | (dx>ww//2)[None]
    peak = np.ones_like(spatial,bool)
    for axis in (1,2):
        for step in (1,-1):
            peak &= spatial>=np.roll(spatial,step,axis)
    peak[:,0,0] = False
    peak[:,far] = False
    maxima = np.array([strongest(r,k) for r,k in zip(spatial,peak)])
    by_lag = [float(gram.diagonal(k).mean()) for k in range(1,len(a))]
    pairs = np.triu(gram,1)
    pair = np.unravel_index(pairs.argmax(),pairs.shape)
    return dict(spatialPeaks=maxima.tolist(),temporal=by_lag,closest=pair,correlation=float(pairs[pair]),
                passed=bool(max(maxima)<.75 and max(by_lag)<.98 and pairs[pair]<.999))


def check():
    rng = np.random.default_rng(7)
    a = rng.normal(size=(180,16,64,1)).astype('f')
    repeat = a.copy()
    repeat[88] = a[5]
    stripes = np.sin(np.arange(64)*np.pi/4)[None,None,:,None]+a*.1
    yy,xx = np.mgrid[:16,:64]
    band = np.exp(-((yy-8-.08*(xx-32)+2*np.sin(np.arange(180)/9)[:,None,None])/2.5)**2)[...,None]+a*.05
    return {'随机与单条灯带':analyse(a)['passed'] and analyse(band)['passed'],'循环':analyse(np.tile(a[:30],(6,1,1,1)))['passed'],
            '单次重放':analyse(repeat)['passed'],'条纹':analyse(stripes)['passed'],'长周期条纹':analyse(np.sin(np.arange(64)*np.pi/14)[None,None,:,None]+a*.1)['passed'],'静止':analyse(a*0)['passed']}


def run(r):
    frames, highlights = [], []
    r.pose(dict(pos=[0,2.28,.02],tgt=[0,1.84,.019],fov=104))
    r.ev('__dt.isolateReflection()')
    r.still()
    # 取样窗要容得下多个波长；太小就只剩灯带的一条边；再高视线就越过底床。每 step 像素取一个
    step = 4
    w,h = min(1024,r.w),min(384,r.h)
    x,y = (r.w-w)//2,(r.h-h)//2
    code = unpack(r.ev("__dt.pixels('g',2)"),'u1')[y:y+h,x:x+w,3]
    if not (np.rint(code*64/255)//8==4).all():
        raise ValueError('反射取样窗没有全部落在水面')
    for i in range(180):
        data, face = r.ev('roi=>__dt.waveFrame(roi)',[x,y,w,h])
        frames.append(unpack(data,channels=2))
        highlights.append(lum(unpack(face))[::step,::step])
    g = np.stack(frames)
    np.save(r.out/'wave-slopes.npy',g.astype('f2'))
    n = np.concatenate([-g,np.ones_like(g[...,:1])],axis=-1)
    n /= np.linalg.norm(n,axis=-1,keepdims=True)
    spec = np.stack(highlights)
    np.save(r.out/'wave-reflection.npy',spec)
    r.image('reflection',np.sqrt(spec[0])*480)
    a,b = analyse(n),analyse(spec[...,None])
    return dict(normal=a,highlight=b,roi=[x,y,w,h],passed=a['passed'] and b['passed'])
