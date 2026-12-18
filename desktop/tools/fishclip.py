"""鱼的动态片段（鱼类规格 4.2 第 4 项）：python -X utf8 tools/fishclip.py <输出目录> --scene classic --id cardinal [--sec 3] [--fish cardinal:24]
跟拍同一条鱼，录巡航、急转、抢食三段，每段 --sec 秒，1080p 60 帧，H.264。
固定步长模拟；相机在前玻璃外平滑跟随，视角在第一帧按体长约占画面宽的 --fill 定下，之后不变（不推拉）。
急转：段首给全缸 0.5 秒的惊吓（同 fishgate 的 F4.2 取样）；抢食：段首往这条鱼头顶撒一撮食，录的是它上去吃的过程。
只用来取证据，不改鱼的行为：惊吓和撒食走的都是正式模拟的接口"""
import argparse
import pathlib
import subprocess
import sys
import threading
import time
from types import SimpleNamespace
from playwright.sync_api import sync_playwright
from driver import Browser, ROOT, Run, Sink
from slot import hold

SETUP = """([id])=>{ const d=__dt, s=d.fish.schools.find(s=>s.spec.id===id); if(!d.fish.__env){ const u=d.fish.update; d.fish.update=(dt,t,env)=>u.call(d.fish,dt,t,{...env,fear:window.__fear||0}); d.fish.__env=true; }
  let i=0, best=-1e9; const B=s.view.inst; for(let k=0;k<s.spec.count;k++){ const o=k*32, sc=Math.abs(B[o]), z=B[o+2]-Math.abs(B[o+1]-d.dims.WY*0.55)*0.5; if(z>best && sc<d.dims.HX*0.6){ best=z; i=k; } }
  window.__clip={ id, i, c:null }; return i; }"""
# 每帧：按上一帧鱼的位置平滑移相机，再走一帧模拟与渲染；fear 只在段首的 30 帧给
RUN = """async ([list,tag,o])=>{ const d=__dt, C=window.__clip, s=d.fish.schools.find(s=>s.spec.id===C.id), B=s.view.inst, L=s.spec.L*s.sim.growth[C.i], asp=d.camera.aspect;
  for(const [i,k] of list){ const p=[B[C.i*32],B[C.i*32+1],B[C.i*32+2]]; C.c = C.c ? C.c.map((v,j)=>v+(p[j]-v)*o.follow) : p.slice();
    window.__fear = o.fear && k<30 ? 1 : 0; if(o.feed && k===0) d.feed.drop(p[0], p[2], { n:12 });
    const cz=d.dims.HZ+1.75, dist=cz-C.c[2]; C.fov ??= Math.max(3, 2*Math.atan(L/o.fill/asp/2/dist)*180/Math.PI);
    // 直接摆相机，不走 __dt.look：look 会清掉时域历史（pipe.cut），每帧都成了单次采样，鳍膜和叶片的抖动透明会露成网点
    d.camera.position.set(C.c[0], C.c[1]+0.04*dist, cz); d.controls.target.set(...C.c); d.camera.lookAt(...C.c); d.pipe.aim.value = Math.hypot(0.04*dist, dist);          // 对焦在这条鱼上（同 fishShot），否则自动对焦会落到背后的景上
    if(d.camera.fov!==C.fov){ d.camera.fov=C.fov; d.camera.updateProjectionMatrix(); }
    d.frame(1/60); if(i>=0) await d.frameTo(`${tag}-${i}`); }
  window.__fear=0; }"""


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('out'); ap.add_argument('--scene', default='classic'); ap.add_argument('--id', default='cardinal'); ap.add_argument('--fish', default='')
    ap.add_argument('--sec', type=float, default=3); ap.add_argument('--fill', type=float, default=0.3); ap.add_argument('--port', type=int, default=5195)
    a = ap.parse_args(); out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True); hold()
    w, h, n = 1920, 1080, int(a.sec*60)
    r = Run(SimpleNamespace(out=str(ROOT/'.tmp/check/fishclip'), scene=a.scene, port=a.port, size=f'{w}x{h}', query={'fish':a.fish} if a.fish else {}), ['fishclip'])
    with sync_playwright() as p:
        b = Browser(p, w, h, hold.index); r.open(b); r.ev('__dt.step(120)'); i = r.ev(SETUP, [a.id]); page = r.ev('window.__page')
        for name, o, lead in (('cruise', {}, 60), ('turn', {'fear':1}, 0), ('feed', {'feed':1}, 0)):
            f = out/f'{a.id}-{name}.mp4'
            ff = subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgba','-s',f'{w}x{h}','-framerate','60','-i','-',
                                   '-c:v','libx264','-crf','20','-preset','medium','-pix_fmt','yuv420p','-movflags','+faststart',str(f)], stdin=subprocess.PIPE)
            room = threading.Semaphore(40); tag = f'c{name}'

            def pump():
                for k in range(n):
                    while f'{page}/{tag}-{k}' not in Sink.box: time.sleep(.003)
                    ff.stdin.write(Sink.box.pop(f'{page}/{tag}-{k}')); room.release()
                ff.stdin.close()
            t = threading.Thread(target=pump); t.start()
            frames = [(k-lead if k>=lead else -1, k-lead) for k in range(n+lead)]          # 巡航段先空跑 1 秒让相机跟稳；急转与抢食紧接上一段，相机不断
            for k in range(0, len(frames), 20):
                for fi, _ in frames[k:k+20]:
                    if fi>=0: room.acquire()
                r.ev(RUN, [frames[k:k+20], tag, {'follow':0.12, 'fill':a.fill, **o}])
            t.join(); print(f, '完成' if ff.wait()==0 else '编码失败', flush=True)
        b.close(not r.errors)
    print('跟拍第', i, '条')
    if log := dict.fromkeys(r.errors): print('\n'.join(log)[:3000])


if __name__=='__main__':
    sys.exit(main())
