"""T6.2：固定 60 / 180 段，独立 30°/60 与 30°/180 环绕段。
固定段量原始二阶差分。环绕段另做运动补偿：对新旧两版用同一种稠密光流（OpenCV DIS，只看画面，不用本项目的速度缓冲）
把前两帧对齐到当前帧再求二阶差分；镜头带来的正常平移被消掉，剩下的才是闪烁。遮挡处（前后向光流不一致）不计。
环绕段的原始值照旧记录在 raw，不参与判定。
两个页面同时成批渲染，成片灰度从显存直读；光流在显卡上算，每 STRIDE 组连续三帧抽一组（一组就有两百万像素）。"""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
import sys
import threading
import time
import numpy as np
from PIL import Image
from driver import write, ROOT, TOOLS, Sink
from flicker_base import baseline
try:
    import cv2
except ImportError:
    sys.path.append(str(ROOT/'.tmp/stones/lib'))
    import cv2

CAMERAS = ('cam_hero','cam_wood_root','cam_oblique_45')
WARM = 60
BATCH = 20
STRIDE = int(os.environ.get('AQ_FLOW_STRIDE',5))          # 环绕段光流的抽样间隔，1 = 每组都算。取 5：侧灯阴影 3 帧一轮、GI 2 帧一轮，互质才不会总抽到同一相位


def pose(c, angle):
    t = np.array(c['tgt'])
    x,y,z = np.array(c['pos'])-t
    a = np.deg2rad(angle)
    return dict(c, pos=(t+[x*np.cos(a)+z*np.sin(a),y,z*np.cos(a)-x*np.sin(a)]).tolist())


def stats(hist):
    return dict(p99=int(np.searchsorted(hist.cumsum(),hist.sum()*.99)),
                jump=float(hist[41:].sum()/hist.sum()), pixels=int(hist.sum()))


_own = threading.local()                                 # 光流对象带内部缓存，不能两条线程共用；坐标网格也各用各的


def warp(img, flow, size):
    """按光流取样。UMat 走 OpenCL，在显卡上算；没有 OpenCL 时 OpenCV 自动退回 CPU"""
    w,h = size
    if getattr(_own,'size',None)!=size:
        _own.size, _own.grid = size, cv2.UMat(np.stack(np.meshgrid(np.arange(w,dtype='f4'),np.arange(h,dtype='f4')),-1))
    return cv2.remap(img,cv2.add(flow,_own.grid),None,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)


def compensated(a, b, c):
    """a、b、c 为相邻三帧。返回对齐到 c 的二阶差分与有效像素。"""
    size = c.shape[::-1]
    a,b,c = (cv2.UMat(v.astype('u1')) for v in (a,b,c))
    if not hasattr(_own,'dis'):
        _own.dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    cb, bc, ca, ac = (_own.dis.calc(*v,None) for v in ((c,b),(b,c),(c,a),(a,c)))
    good = np.ones(size[::-1],bool)
    for f,g in ((cb,bc),(ca,ac)):
        good &= cv2.magnitude(*cv2.split(cv2.add(f,warp(g,f,size)))).get()<1.0
    fa,fb,fc = (cv2.UMat(v.get().astype('f4')) for v in (a,b,c))
    return np.abs(cv2.addWeighted(cv2.add(warp(fa,ca,size),fc),1,warp(fb,cb,size),-2,0).get()), good


def judge(new, old):
    return new['jump'] < .01 and new['p99'] <= old['p99']


def check():
    h = np.zeros(511,int)
    h[[0,7,41]] = [9800,101,99]
    z = stats(h)
    rng = np.random.default_rng(3)
    t = cv2.GaussianBlur(rng.normal(128,90,(300,460)).astype('f4'),(0,0),1.6).clip(0,255)
    pan = [t[20:270,20+6*i:400+6*i] for i in range(3)]
    jump = lambda seq: float((lambda d,g:(d[g]>40).mean())(*compensated(*seq)))
    spark = [v.copy() for v in pan]
    spark[1][rng.random(spark[1].shape)<.05] = 255
    return {'相等且纯平移':judge(z,z) and jump(pan)<.01,'平移加闪点':jump(spark)<.01,
            '基线超出':judge(z,dict(z,p99=6)),
            '跳变等于1%':judge(dict(z,jump=.01),z)}


def take(name):
    """等某一帧的灰度图到齐（页面边画边传，可能比这里先到或后到）"""
    for _ in range(6000):
        if name in Sink.box:
            return np.frombuffer(Sink.box.pop(name),'u1')
        time.sleep(.005)
    raise TimeoutError(f'等不到画面 {name}')


def raw_diff(a, b, c):
    """|a−2b+c| 的直方图。a+c 与 2b 都是 0–510 的整数，用 16 位算不会溢出"""
    d = cv2.absdiff(cv2.add(a,c,dtype=cv2.CV_16U),cv2.add(b,b,dtype=cv2.CV_16U))
    return cv2.calcHist([d],[0],None,[511],[0,511]).ravel().astype('i8')


def residual(a, b, c):
    d,good = compensated(a,b,c)
    return np.bincount(np.minimum(d[good],510).astype(int),minlength=511)


NEW = """async ([frames,tag])=>{
  const d=__dt,out=[],up=[];
  for(const {c,cut,i} of frames){
    if(cut) d.pipe.cut();
    d.camera.position.set(...c.pos);d.controls.target.set(...c.tgt);d.camera.lookAt(...c.tgt);
    d.camera.fov=c.fov;d.camera.updateProjectionMatrix();
    d.frame(1/60);
    if(i>=0) up.push(d.luma(`${tag}-${i}`));
    if(up.length>5) await up.shift();
    out.push([c,Object.fromEntries(d.fish.schools.map(s=>{
      const v=s.view,stride=v.inst.length/v.cap;
      return [s.spec.id,s.pos.map((_,i)=>Array.from(v.inst.subarray(i*stride,i*stride+16)))];
    })),d.clock.t,i]);
  }
  await Promise.all(up);await d.renderer.backend.device.queue.onSubmittedWorkDone();
  return out;
}"""


def legacy_code():
    """旧版画面由哪些文件决定：源码、页面、回放脚本、本工具。资产只记大小与时间"""
    h = hashlib.sha256((ROOT/'package-lock.json').read_bytes()+f'{STRIDE} {WARM}'.encode())
    for p in [ROOT/'index.html',*sorted((ROOT/'src').rglob('*')),TOOLS/'flicker_base.py',TOOLS/'flicker.py']:
        if p.is_file():
            h.update(p.relative_to(ROOT).as_posix().encode()+p.read_bytes())
    for p in sorted((ROOT/'public').rglob('*')):
        if p.is_file():
            h.update(f'{p.relative_to(ROOT)} {p.stat().st_size} {p.stat().st_mtime_ns}'.encode())
    return h.hexdigest()


def run(r, browser):
    """先画新版并记下每帧的鱼与机位。旧版代码没动、回放内容也相同，画出来必然相同，直接用存下的统计；否则开旧版页面照着回放一遍"""
    code, store = legacy_code(), ROOT/'.tmp/check/legacy'
    store.mkdir(parents=True,exist_ok=True)
    summary, finish = {}, []
    cpu, gpu, lane = ThreadPoolExecutor(4), ThreadPoolExecutor(2), ThreadPoolExecutor(2)
    r.meta['temporal'] = dict(step=1/60, warmup=WARM, start=20+1/60, fish='WebGPU 同帧实例回放', flowStride=STRIDE)

    def measure(src, tag, length, moving, side):
        """收齐一段画面并统计 → ([帧号, 直方图]…, 运动补偿直方图)"""
        seq, jobs = {}, []
        for i in range(length):
            img = seq[i] = take(f'{src}/{tag}-{i}').reshape(r.h,r.w)
            if i in (0,length-1):
                Image.fromarray(img).save(r.out/f'{tag}-{i}-{side}.png',compress_level=1)
            if i>=2:
                t = seq.pop(i-2),seq[i-1],img
                jobs.append((i,cpu.submit(raw_diff,*t),gpu.submit(residual,*t) if moving and (i-2)%STRIDE==0 else None))
        return {i:h.result() for i,h,_ in jobs}, sum((f.result() for _,_,f in jobs if f),np.zeros(511,'i8'))

    def conclude(key, names, moving, sides, end):
        hist, flow = zip(*sides)
        for n in names:
            name = f'{key}-{n}'
            raw = [sum((h for i,h in q.items() if i<n),np.zeros(511,'i8')) for q in hist]
            new, ref = map(stats,raw)
            summary[name] = dict(current=new,baseline=ref,passed=judge(new,ref))
            if moving:
                cn, cr = map(stats,flow)
                summary[name] = dict(current=cn,baseline=cr,passed=judge(cn,cr),raw=summary[name])
            print(name,summary[name],flush=True)
            series = [[dict(frame=i,**stats(h)) for i,h in sorted(q.items()) if i<n] for q in hist]
            write(r.out/(name+'.json'),dict(current=series[0],baseline=series[1],hist=[h.tolist() for h in raw],timeEnd=end))

    segments = [('fixed',180,[60,180]),('orbit',60,[60]),('orbit',180,[180])]
    for n,cam in enumerate(CAMERAS):
        if n:                                                    # 每个机位都从头加载：鱼群、气泡从开场算起。加载的空当正好让后台算光流
            r.open(browser)
        page, record, new = r.ev('window.__page'), [], []
        for kind,length,_ in segments:
            moving, tag = kind=='orbit', f'{cam}-{kind}-{length}'
            angles = np.linspace(-15,15,length) if moving else np.zeros(length)
            frames = [dict(c=pose(r.cams[cam],angles[max(i,0)]),cut=i==-WARM,i=i) for i in range(-WARM,length)]
            new.append(lane.submit(measure,page,tag,length,moving,0))
            record.append((tag,[r.ev(NEW,[frames[k:k+BATCH],tag]) for k in range(0,len(frames),BATCH)]))
        saved = store/(hashlib.sha256((code+f'{r.args.scene} {r.w}x{r.h}'+json.dumps(record)).encode()).hexdigest()[:24]+'.npz')
        if saved.exists():
            z = np.load(saved)
            ref = [({i+2:h for i,h in enumerate(z[f'h{k}'])},z[f'f{k}']) for k in range(len(segments))]
        else:
            old = baseline(r,browser)
            old.evaluate('u=>{window.__sink=u}',Sink.open()+'/old')
            ref = []
            for (tag,batches),(kind,length,_) in zip(record,segments):
                job = lane.submit(measure,'old',tag,length,kind=='orbit',1)
                for data in batches:
                    old.evaluate('([a,t])=>replayAll(a,t)',[data,tag])
                ref.append(job)
            r.meta['temporal']['lacks'] = old.evaluate('[...lacks]')      # 旧版没有的鱼种，基线画面里没画它们
            old.close()
        r.meta['temporal'].setdefault('legacy',{})[cam] = dict(reused=saved.exists(),key=saved.stem)

        def done(cam=cam, new=new, ref=ref, record=record, saved=saved):
            got = [x if isinstance(x,tuple) else x.result() for x in ref]
            if not saved.exists():
                tmp = saved.with_suffix(f'.{os.getpid()}.npz')
                np.savez_compressed(tmp,**{f'h{k}':np.stack([h for _,h in sorted(q.items())]).astype('i4') for k,(q,_) in enumerate(got)},**{f'f{k}':f for k,(_,f) in enumerate(got)})
                os.replace(tmp,saved)
            for (kind,length,names),a,b,(_,batches) in zip(segments,new,got,record):
                conclude(f'{cam}-{kind}',names,kind=='orbit',[a.result(),b],batches[-1][-1][2])
        finish.append(done)
    for f in finish:
        f()
    for x in (cpu,gpu,lane):
        x.shutdown()
    return dict(segments=summary,passed=all(v['passed'] for v in summary.values()))
