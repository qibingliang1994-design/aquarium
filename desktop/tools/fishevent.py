"""规格 T5.2、T6.3 要的动态特写：鱼贴近前玻璃、鱼穿过明暗交界。python -X utf8 tools/fishevent.py <输出目录> glass|light --scene classic [--id cardinal] [--sec 4]
先空跑一遍正式模拟，记下每条鱼离前玻璃多远、朝主灯的方向有没有被造景挡住，挑出最合适的一条和时刻，再退回开场跟拍录像。
glass：相机斜 45° 贴着前玻璃看；--feed 在第 5 秒往前玻璃边撒一撮食，把鱼引到玻璃跟前。light：正看前玻璃。都不改鱼的行为。
录完退回去重走一遍，每隔 --gap 帧把画面定住，量三样东西（存 <段>.json，附放大的边缘图）：
  black  鱼身轮廓上比两侧都暗一半以上的单像素细线占轮廓的比例，对照是同一帧里别的物件的轮廓
  ghost  运动帧与原地收敛后的同一帧相比，轮廓外 3–14 像素里亮度差超过 12 级的比例：双影、拖影都会落在这里
  light  鱼身与身边背景在受光、背阴两种状态下的亮度，两者应当同步变化
只报数和出图，不设门槛，结论由人看"""
import argparse
import json
from pathlib import Path
import subprocess
import sys
import threading
import time
from types import SimpleNamespace
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
from driver import Browser, ROOT, Run, Sink, lum
from flicker import cv2
from slot import hold

# 逐帧记录：[离前玻璃, 受光 0/1, 画面里的朝向 |cos|, 横向位置]。遮挡只看主灯那一盏，沿光线在硬景占位场里走
SCOUT = """async ([id,n,feed])=>{ window.__ev={ n:0, feed }; const d=__dt, s=d.fish.schools.find(s=>s.spec.id===id), F=d.fish.space.field, lamp=[0.15,2.88,0.02], out=[];             // 主灯在水里看到的虚像位置，同 lamps.js 的 SEG[0]、EFF_Y
  const lit=p=>{ const v=lamp.map((a,k)=>a-[p.x,p.y,p.z][k]), l=Math.hypot(...v); for(let t=0.10;p.y+v[1]/l*t<d.dims.WY;){ const g=F.count ? F.dist(p.x+v[0]/l*t,p.y+v[1]/l*t,p.z+v[2]/l*t) : 1; if(g<0.004) return 0; t+=Math.max(0.02,g*0.8); } return 1; };
  for(let f=0;f<n;f++){ __tick(); await d.step(1); const row=[]; for(let i=0;i<s.spec.count;i++){ const p=s.sim.pos[i], h=s.sim.smv[i]; row.push(d.dims.HZ-p.z, lit(p), Math.abs(h.x)/Math.max(1e-6,h.length()), p.x); } out.push(row.map(v=>+v.toFixed(3))); }
  return { rows:out, n:s.spec.count, L:s.spec.L }; }"""
# 相机：glass 斜 45°，light 正看；都按折射后的视位置瞄准，慢半拍跟随
AIM = """window.__tick=()=>{ const S=window.__ev; if(S.feed && ++S.n===300) __dt.feed.drop(0, __dt.dims.HZ-0.05, { n:24, seed:40 }); };
  window.__aim=([id,i,kind,fill,follow])=>{ const d=__dt, s=d.fish.schools.find(s=>s.spec.id===id), p=s.sim.pos[i], L=s.spec.L*s.sim.growth[i], S=window.__ev; S.c = S.c ? S.c.map((v,k)=>v+([p.x,p.y,p.z][k]-v)*follow) : [p.x,p.y,p.z];
  const a=kind==='glass' ? 0.7854*(S.c[0]>0 ? -1 : 1) : 0, D=2.4, cam=[S.c[0]+Math.sin(a)*D, S.c[1]+0.12, d.dims.HD+Math.cos(a)*D], t=d.warpPoint(S.c,cam,1), dist=Math.hypot(...t.map((v,k)=>v-cam[k]));
  S.fov ??= 2*Math.atan(L/fill/d.camera.aspect/2/dist)*180/Math.PI; d.camera.position.set(...cam); d.controls.target.set(...t); d.camera.lookAt(...t); d.pipe.aim.value=dist; if(d.camera.fov!==S.fov){ d.camera.fov=S.fov; d.camera.updateProjectionMatrix(); } }"""
WALK = "async ([list,tag,o])=>{ for(const k of list){ __tick(); __aim(o); __dt.frame(1/60); if(tag && k>=0) await __dt.frameTo(tag+'-'+k); } await __dt.renderer.backend.device.queue.onSubmittedWorkDone(); }"


def pick(kind, scout, span):
    """→ (鱼, 起拍帧, 说明)。glass 要离玻璃最近那一刻居中且侧着身；light 要段内受光、背阴都够长"""
    A = np.array(scout['rows']).reshape(-1,scout['n'],4)
    best = None
    for i in range(scout['n']):
        near, lit, side, x = A[:,i].T
        for f in range(90,len(A)-span,10):
            w = slice(f,f+span)
            if np.abs(x[w]).max()>1.75: continue
            if kind=='glass':
                m = slice(f+span//4,f+span*3//4); score = -near[m].min()-0.3*near[m].mean()-0.03*(1-side[m].mean())      # 最近的一刻落在片子中段
                note = dict(nearest=float(near[w].min()),mean=float(near[w].mean()))
            else:
                share, flips = lit[w].mean(), int(np.abs(np.diff(lit[w])).sum())
                score = min(share,1-share)*2+0.4*side[w].mean()-0.08*max(0,flips-3)-0.5*near[w].mean()
                note = dict(lit=float(share),flips=flips)
            if best is None or score>best[0]: best = (score,i,f,note)
    return best[1:]


def rim(mask):
    """轮廓像素与朝外的方向"""
    soft = cv2.GaussianBlur(mask.astype('f4'),(0,0),2.0)
    gy, gx = np.gradient(soft)
    edge = mask & ~cv2.erode(mask.astype('u1'),np.ones((3,3),'u1')).astype(bool)
    y, x = np.nonzero(edge)
    n = np.stack([-gx[y,x],-gy[y,x]],1)
    return x, y, n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-6)


def thin_dark(Y, mask):
    """轮廓上比内外两侧都暗一半以上的比例。太暗的地方看不出线，不算"""
    x, y, n = rim(mask)
    h, w = Y.shape
    at = lambda t: Y[np.clip(np.rint(y+n[:,1]*t).astype(int),0,h-1),np.clip(np.rint(x+n[:,0]*t).astype(int),0,w-1)]
    inside, outside = np.minimum(at(-3),at(-4)), np.minimum(at(3),at(4))
    line, side = np.minimum.reduce([at(-1),at(0),at(1)]), np.minimum(inside,outside)
    use = side>24
    hit = use&(line<side*0.5)
    return float(hit.sum()/max(1,use.sum())), np.stack([x[hit],y[hit]],1)


def crop(a, mask, size=(480,270)):
    y, x = np.nonzero(mask)
    cx, cy = int(x.mean()), int(y.mean())
    w, h = size
    l, t = min(max(cx-w//2,0),a.shape[1]-w), min(max(cy-h//2,0),a.shape[0]-h)
    return a[t:t+h,l:l+w]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('out'); ap.add_argument('kind',choices=['glass','light']); ap.add_argument('--scene',default='classic'); ap.add_argument('--id',default='cardinal')
    ap.add_argument('--sec',type=float,default=4); ap.add_argument('--hunt',type=float,default=60,help='空跑多少秒去找时机'); ap.add_argument('--gap',type=int,default=24)
    ap.add_argument('--feed',action='store_true'); ap.add_argument('--fill',type=float,default=0.32,help='鱼身占画面宽'); ap.add_argument('--port',type=int,default=5195)
    a = ap.parse_args()
    out = Path(a.out); out.mkdir(parents=True,exist_ok=True); hold(); name = f'{a.scene}-{a.id}-{a.kind}'+('-feed' if a.feed else ''); n = int(a.sec*60); w, h = 1920, 1080
    r = Run(SimpleNamespace(out=str(ROOT/'.tmp/check/fishevent'),scene=a.scene,port=a.port,size=f'{w}x{h}',query={}),['fishevent'])
    with sync_playwright() as p:
        b = Browser(p,w,h,hold.index); r.open(b); r.ev('()=>{'+AIM+'}'); r.ev("__dt.mark()")
        scout = r.ev(SCOUT,[a.id,int(a.hunt*60),a.feed]); i, f0, note = pick(a.kind,scout,n); lit = np.array(scout['rows']).reshape(-1,scout['n'],4)[f0:f0+n,i,1]
        print(f'第 {i} 条，第 {f0} 帧起，{note}',flush=True); o = [a.id,i,a.kind,a.fill,0.2]; page = r.ev('window.__page')

        def rewind():
            r.ev('__dt.reset()'); r.ev('async ([n,feed])=>{ window.__ev={ n:0, feed }; for(let k=0;k<n;k++){ __tick(); await __dt.step(1); } }',[f0-60,a.feed]); r.ev(WALK,[[-1]*60,'',o])
        rewind(); ff = subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgba','-s',f'{w}x{h}','-framerate','60','-i','-','-c:v','libx264','-crf','19','-preset','medium','-pix_fmt','yuv420p','-movflags','+faststart',str(out/f'{name}.mp4')],stdin=subprocess.PIPE)
        room = threading.Semaphore(40)

        def pump():
            for k in range(n):
                while f'{page}/ev-{k}' not in Sink.box: time.sleep(.003)
                ff.stdin.write(Sink.box.pop(f'{page}/ev-{k}')); room.release()
            ff.stdin.close()
        t = threading.Thread(target=pump); t.start()
        for k in range(0,n,20):
            part = list(range(k,min(n,k+20)))
            for _ in part: room.acquire()
            r.ev(WALK,[part,'ev',o])
        t.join(); print(name,'录像','完成' if ff.wait()==0 else '编码失败',flush=True)
        rewind(); rows, strips = [], []
        for k in range(0,n-a.gap+1,a.gap):
            r.ev(WALK,[[-1]*a.gap,'',o]); moving = r.screen(); _, names = r.labels(); r.still(48); still = r.screen()
            cy, cx = h//2, w//2; fishy = names=='fish'; blobs = cv2.connectedComponents(fishy.astype('u1'))[1]; mid = blobs[cy-90:cy+90,cx-160:cx+160]        # 标注只分得出“是鱼”，画面正中那一块就是跟拍的这条
            if not fishy.any(): raise SystemExit(f'标注里没有鱼：{sorted(set(names.ravel()))}')
            if not mid.any(): rows.append(dict(frame=k,missing=True)); continue
            mask = blobs==np.bincount(mid[mid>0]).argmax(); Y, S = lum(moving), lum(still); near = lambda m,q: cv2.dilate(m.astype('u1'),cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(2*q+1,2*q+1))).astype(bool)
            ring = near(mask,14)&~near(mask,3)&~fishy; dark, spots = thin_dark(Y,mask); other = (names=='rockHi')|(names=='wood')|(names=='plant'); other &= near(mask,260)&~near(mask,8)
            ref = thin_dark(Y,other)[0] if other.sum()>2000 else None; view = cv2.resize(crop(moving,mask),None,fx=2,fy=2,interpolation=cv2.INTER_NEAREST)
            rows.append(dict(frame=k,pixels=int(mask.sum()),black=round(dark,4),blackElsewhere=None if ref is None else round(ref,4),ghost=round(float((np.abs(Y-S)[ring]>12).mean()),4),lit=int(lit[min(n-1,k+a.gap-1)]),fish=round(float(Y[mask].mean()),1),bright=round(float(np.percentile(Y[mask],99.5)),1),around=round(float(Y[near(mask,60)&~near(mask,6)&~fishy].mean()),1)))
            strips.append(view)
        b.close(not r.errors)
    good = [q for q in rows if 'black' in q]; mean = lambda k,s=good: round(float(np.mean([q[k] for q in s])),4) if s else None; near = np.array(scout['rows']).reshape(-1,scout['n'],4)[f0:f0+n,i,0]; on, off = [q for q in good if q['lit']], [q for q in good if not q['lit']]
    res = dict(scene=a.scene,id=a.id,kind=a.kind,index=int(i),start=int(f0),note=note,nearestCm=round(float(near.min())*26,1),black=mean('black'),blackElsewhere=mean('blackElsewhere',[q for q in good if q['blackElsewhere'] is not None]),ghost=mean('ghost'),lit=dict(frames=len(on),fish=mean('fish',on),bright=mean('bright',on),around=mean('around',on)),shade=dict(frames=len(off),fish=mean('fish',off),bright=mean('bright',off),around=mean('around',off)),rows=rows,errors=list(dict.fromkeys(r.errors)))
    (out/f'{name}.json').write_text(json.dumps(res,ensure_ascii=False,indent=1),'utf8'); cols = 3; strips = strips[:9]
    if strips: H,W = strips[0].shape[:2]; page_ = Image.new('RGB',(W*cols,H*-(-len(strips)//cols))); [page_.paste(Image.fromarray(s),(q%cols*W,q//cols*H)) for q,s in enumerate(strips)]; page_.save(out/f'{name}.jpg',quality=93)
    print(json.dumps({k:v for k,v in res.items() if k!='rows'},ensure_ascii=False))
    return 0


if __name__=='__main__':
    sys.exit(main())
