"""宣传片素材：python tools/promo/clips.py [镜头名...] [--size 3840x2160] [--still] [--port 5195]
镜头表在 shots.json。固定步长 60 帧逐帧画，成片从显存直读，所以画面不受机器快慢影响。
带 old 的镜头再开旧版 WebGL 页面，用同一机位、同一帧的鱼体矩阵回放一遍，前后对比才是真正的同一时刻。"""
import argparse
import json
import subprocess
import sys
import threading
import time
from pathlib import Path
from types import SimpleNamespace
import numpy as np
from playwright.sync_api import sync_playwright
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from driver import Browser, ROOT, Run, Sink
from flicker_base import baseline
from slot import hold

HERE, OUT = Path(__file__).resolve().parent, ROOT/'.tmp/promo'
NEW = """async ([list,tag,keep])=>{const d=__dt,out=[];for(const [c,i] of list){
  d.camera.position.set(...c.pos);d.controls.target.set(...c.tgt);d.camera.lookAt(...c.tgt);d.camera.fov=c.fov;d.camera.updateProjectionMatrix();
  d.frame(1/60);if(i>=0)await d.frameTo(`${tag}-${i}`);
  if(keep)out.push([c,Object.fromEntries(d.fish.schools.map(s=>{const v=s.view,k=v.inst.length/v.cap;
    return [s.spec.id,s.pos.map((_,j)=>Array.from(v.inst.subarray(j*k,j*k+16)))]})),d.clock.t,i]);
}return out}"""
OLD = """async ([list,tag,W,H])=>{const cv=window.__cv??=new OffscreenCanvas(W,H),x=cv.getContext('2d',{alpha:false});x.imageSmoothingQuality='high';
  for(const [c,fish,t,i] of list){replay([c,fish,t]);if(i<0)continue;
    x.drawImage(base.renderer.domElement,0,0,W,H);const L=x.getImageData(0,0,W,H).data;
    for(let k=0;;k++)try{await fetch(`${__sink}/${tag}-${i}`,{method:'POST',body:new Blob([L])});break}catch(e){if(k===5)throw e;globalThis.gc?.();await new Promise(r=>setTimeout(r,80*(k+1)))}
    if(i%8===0)globalThis.gc?.()}}"""


def lens(c, s, u):
    """机位 c 上的运镜：绕目标转 yaw 度、拉近拉远 dist 倍、升降 lift、目标平移 pan，都是 [起, 止]"""
    at = lambda k,d: (lambda v: v[0]+(v[1]-v[0])*u)(s.get(k,[d,d]))
    t = np.array(c['tgt'],float)
    x,y,z = (np.array(c['pos'],float)-t)*at('dist',1)
    a = np.deg2rad(at('yaw',0))
    move = np.array([at('panx',0),at('pany',0),0])
    return dict(pos=(t+move+[x*np.cos(a)+z*np.sin(a),y+at('lift',0),z*np.cos(a)-x*np.sin(a)]).tolist(),tgt=(t+move).tolist(),fov=c['fov']*at('zoom',1))


class Encoder:
    """按序收帧喂给 ffmpeg；素材要再剪一遍，用近无损"""
    def __init__(self, path, w, h, tag, n, still, fps=60):
        args = ['-frames:v','1',str(path.with_suffix('.png'))] if still else ['-c:v','libx264','-crf','11','-preset','veryfast','-pix_fmt','yuv420p',
            '-vf','scale=out_color_matrix=bt709:out_range=tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',str(path)]
        self.ff = subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgba','-s',f'{w}x{h}','-framerate',str(fps),'-i','-',*args],stdin=subprocess.PIPE)
        self.room, self.tag, self.n = threading.Semaphore(12), tag, n
        self.t = threading.Thread(target=self.pump,daemon=True)
        self.t.start()

    def pump(self):
        for i in range(self.n):
            while f'{self.tag}-{i}' not in Sink.box:
                time.sleep(.003)
            self.ff.stdin.write(Sink.box.pop(f'{self.tag}-{i}'))
            self.room.release()
        self.ff.stdin.close()

    def done(self):
        self.t.join()
        if self.ff.wait():
            raise RuntimeError('编码失败')


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('names',nargs='*')
    ap.add_argument('--size',default='3840x2160')
    ap.add_argument('--still',action='store_true')
    ap.add_argument('--port',type=int,default=5195)
    a = ap.parse_args()
    shots = [s for s in json.loads((HERE/'shots.json').read_text(encoding='utf8'))['shots'] if not a.names or s['name'] in a.names]
    w,h = map(int,a.size.split('x'))
    out = OUT/('still' if a.still else 'clips')
    out.mkdir(parents=True,exist_ok=True)
    hold()
    with sync_playwright() as p:
        b = Browser(p,w,h,hold.index)
        for s in shots:
            t0 = time.time()
            r = Run(SimpleNamespace(out=str(ROOT/'.tmp/check/film'),scene=s['scene'],port=a.port,size=a.size),['promo'])
            r.open(b)
            r.ev(f"__dt.step({s.get('settle',80)})")
            c = r.cams[s['cam']]
            r.pose(c|{k:s[k] for k in ('light',) if k in s})
            n = 1 if a.still else s['n']
            warm = s.get('warm',60)
            # 静帧取镜头正中那一刻
            frames = [(lens(c,s,.5 if a.still else max(i,0)/max(n-1,1)),i) for i in range(-warm,n)]
            tag, rec = r.ev('window.__page')+'/v', []
            enc, step = Encoder(out/f"{s['name']}-new.mp4",w,h,tag,n,a.still), 10
            for k in range(0,len(frames),step):
                for _,i in frames[k:k+step]:
                    if i>=0:
                        enc.room.acquire()
                rec += r.ev(NEW,[frames[k:k+step],'v',bool(s.get('old'))])
            enc.done()
            if s.get('old'):
                pg = baseline(r,b)
                pg.evaluate("async ([u,t])=>{window.__sink=u;(await import('/src/uniforms.js')).U.time.value=t-1/60}",[Sink.open()+'/old',rec[0][2]])
                m = min(n,s.get('oldn',n))
                rec = rec[:warm+m]
                enc = Encoder(out/f"{s['name']}-old.mp4",w,h,'old/v',m,a.still)
                for k in range(0,len(rec),step):
                    for x in rec[k:k+step]:
                        if x[3]>=0:
                            enc.room.acquire()
                    pg.evaluate(OLD,[rec[k:k+step],'v',w,h])
                enc.done()
                print('旧版',r.meta['baseline'],flush=True)
                pg.close()
            r.pg.close()
            print(s['name'],f'{time.time()-t0:.0f} 秒',r.errors[:2],flush=True)
        b.close()


if __name__=='__main__':
    main()
