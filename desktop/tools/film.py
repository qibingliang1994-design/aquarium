"""环绕视频：python tools/film.py <输出.mp4> <场景> [--cam cam_hero] [--sec 10] [--amp 28] [--zoom 1.6] [--feed 60] [--port 5195]
固定步长 60 帧模拟，1080p 成片从显存直读喂给 ffmpeg（H.264 CRF 21），不逐帧截图。一段约半分钟
看鱼用 --amp 0 --zoom 1.6：机位不动，缸占满画面。--feed 是第几秒往缸面撒一撮食（10 粒，有熊猫鼠的缸加沉底片）"""
import argparse
import subprocess
import sys
import threading
import time
from types import SimpleNamespace
import numpy as np
from playwright.sync_api import sync_playwright
from driver import Browser, ROOT, Run, Sink
from flicker import pose
from slot import hold

RENDER = """async ([list,tag,feed])=>{const d=__dt;for(const [c,i] of list){
  d.camera.position.set(...c.pos);d.controls.target.set(...c.tgt);d.camera.lookAt(...c.tgt);d.camera.fov=c.fov;d.camera.updateProjectionMatrix();
  if(i>=0&&i===feed)d.feed.drop(0,0.1,{n:10,seed:40,wafers:d.fish.schools.some(s=>s.spec.id==='panda')?4:0});
  d.frame(1/60);if(i>=0)await d.frameTo(`${tag}-${i}`)}}"""


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('out')
    ap.add_argument('scene')
    ap.add_argument('--cam',default='cam_hero')
    ap.add_argument('--sec',type=float,default=10)
    ap.add_argument('--amp',type=float,default=28)
    ap.add_argument('--zoom',type=float,default=1,help='放大倍数，只收视角不挪机位')
    ap.add_argument('--feed',type=float,default=-1,help='第几秒撒食，缺省不撒')
    ap.add_argument('--port',type=int,default=5195)
    ap.add_argument('--fish',default='',help='换掉鱼单，如 bitterling:14')
    a = ap.parse_args()
    hold()
    w,h,n = 1920,1080,int(a.sec*60)
    r = Run(SimpleNamespace(out=str(ROOT/'.tmp/check/film'),scene=a.scene,port=a.port,size=f'{w}x{h}',query={'fish':a.fish} if a.fish else {}),['film'])
    ff = subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgba','-s',f'{w}x{h}','-framerate','60','-i','-',
                           '-c:v','libx264','-crf','21','-preset','medium','-pix_fmt','yuv420p','-movflags','+faststart',a.out],stdin=subprocess.PIPE)
    room = threading.Semaphore(40)                               # 编码跟不上时让渲染等一等，别把内存堆满

    def pump(page):
        for i in range(n):
            while f'{page}/v-{i}' not in Sink.box:
                time.sleep(.003)
            ff.stdin.write(Sink.box.pop(f'{page}/v-{i}'))
            room.release()
        ff.stdin.close()
    with sync_playwright() as p:
        b = Browser(p,w,h,hold.index)
        r.open(b)
        r.ev('__dt.step(80)')
        c = dict(r.cams[a.cam])
        if a.zoom!=1:                                            # 放大后缸心对准画面中央
            c['fov'] = float(np.degrees(2*np.arctan(np.tan(np.radians(c['fov']/2))/a.zoom)))
            c['tgt'] = [c['tgt'][0],0.98,c['tgt'][2]]
        r.pose(a.cam)
        t = threading.Thread(target=pump,args=(r.ev('window.__page'),))
        t.start()
        frames = [(pose(c,a.amp*np.sin(2*np.pi*max(i,0)/n)),i) for i in range(-60,n)]
        for k in range(0,len(frames),20):
            for _,i in frames[k:k+20]:
                if i>=0:
                    room.acquire()
            r.ev(RENDER,[frames[k:k+20],'v',round(a.feed*60)])
        t.join()
        b.close()
    print(a.out,'完成' if ff.wait()==0 else '编码失败')
    return ff.returncode


if __name__=='__main__':
    sys.exit(main())
