"""鱼的动态片段（鱼类规格 4.2 第 4 项）：python -X utf8 tools/fishclip.py <输出目录> --scene classic --id cardinal [--sec 3] [--fish cardinal:24]
跟拍同一条鱼，录巡航、急转、抢食三段，每段 --sec 秒，1080p 60 帧，H.264。
固定步长模拟；可用 --index 选个体、--start 选起拍帧，避开遮挡。相机在前玻璃外平滑跟随，固定视角，侧身体长约占画面宽的 --fill。
急转：段首给全缸 0.5 秒的惊吓（同 fishgate 的 F4.2 取样）；抢食：段首往这条鱼头顶撒一撮食（撒食种子 40），记录实际反应。
只量数不录像：--measure 先巡游 5 秒，再往缸中央撒 24 粒观察 15 秒，报身轴仰俯角（度）和逐秒剩余粒数，存 <种>-measure.json。
只用来取证据，不改鱼的行为：惊吓和撒食走的都是正式模拟的接口"""
import argparse
import json
import pathlib
import subprocess
import sys
import threading
import time
from types import SimpleNamespace
from playwright.sync_api import sync_playwright
from driver import Browser, ROOT, Run, Sink
from slot import hold

SETUP = """([id,index])=>{ const d=__dt, s=d.fish.schools.find(s=>s.spec.id===id); if(!d.fish.__env){ const u=d.fish.update; d.fish.update=(dt,t,env)=>u.call(d.fish,dt,t,{...env,fear:window.__fear||0}); d.fish.__env=true; }
  let i=0, best=-1e9; const B=s.view.inst; for(let k=0;k<s.spec.count;k++){ const o=k*32, sc=Math.abs(B[o]), z=B[o+2]-Math.abs(B[o+1]-d.dims.WY*0.55)*0.5; if(z>best && sc<d.dims.HX*0.6){ best=z; i=k; } }
  if(index!=null){ if(index<0 || index>=s.spec.count) throw Error(id+' 个体编号越界'); i=index; }
  window.__clip={ id, i, c:null }; return i; }"""
# 每帧：按上一帧鱼的位置平滑移相机，再走一帧模拟与渲染；fear 只在段首的 30 帧给
RUN = """async ([list,tag,o])=>{ const d=__dt, C=window.__clip, s=d.fish.schools.find(s=>s.spec.id===C.id), B=s.view.inst, L=s.spec.L*s.sim.growth[C.i], asp=d.camera.aspect;
  for(const [i,k] of list){ const p=[B[C.i*32],B[C.i*32+1],B[C.i*32+2]]; C.c = C.c ? C.c.map((v,j)=>v+(p[j]-v)*o.follow) : p.slice();
    window.__fear = o.fear && k<30 ? 1 : 0; if(o.feed && k===0) d.feed.drop(p[0], p[2], { n:12, seed:40 });
    // 正看前玻璃，按折射后的视深跟随，鱼游到后排也保持同一放大率（同 optics.warpPoint）
    const dist=2.5, {HD,IOR}=d.dims, cz=HD+dist-(HD-C.c[2])/IOR;
    C.fov ??= 2*Math.atan(L/o.fill/asp/2/dist)*180/Math.PI;
    // 直接摆相机，不走 __dt.look：look 会清掉时域历史（pipe.cut），每帧都成了单次采样，鳍膜和叶片的抖动透明会露成网点
    d.camera.position.set(C.c[0], C.c[1], cz); d.controls.target.set(...C.c); d.camera.lookAt(...C.c); d.pipe.aim.value = dist;
    if(d.camera.fov!==C.fov){ d.camera.fov=C.fov; d.camera.updateProjectionMatrix(); }
    d.frame(1/60); if(i>=0) await d.frameTo(`${tag}-${i}`); }
  window.__fear=0; }"""

MEASURE = """async ([id,n,feed])=>{ const d=__dt, s=d.fish.schools.find(s=>s.spec.id===id), B=s.view.inst, last=Array.from(s.sim.biteT), rows=[], left=[]; let bites=0;
  if(feed) d.feed.drop(0,0,{ n:24, seed:40 });
  for(let f=0;f<n;f++){ await d.step(1);
    for(let i=0;i<s.spec.count;i++){ const b=s.sim.biteT[i]; if(b>last[i]+1e-6) bites++; last[i]=b; }
    if(f%60===59) left.push(d.feed.pellets.length); if(f%3) continue;
    rows.push(Array.from({ length:s.spec.count },(_,i)=>{ const o=i*32+4; return Math.asin(Math.max(-1,Math.min(1,2*(B[o]*B[o+1]+B[o+2]*B[o+3]))))*180/Math.PI; })); }
  return { rows, left, bites }; }"""


def tilt(rows):
    """逐条逐帧的仰俯角统计；together = 同一时刻超过 20° 的个体占比，取全程最大"""
    v = sorted(abs(a) for r in rows for a in r)
    return dict(median=round(v[len(v)//2],1), p95=round(v[int(len(v)*.95)],1), max=round(v[-1],1), together=round(max(sum(abs(a)>20 for a in r)/len(r) for r in rows),2))


def measure(a, out):
    r = Run(SimpleNamespace(out=str(ROOT/'.tmp/check/fishclip'), scene=a.scene, port=a.port, size='960x540', query={'fish':a.fish} if a.fish else {}), ['fishclip'])
    with sync_playwright() as p:
        b = Browser(p, 960, 540, hold.index); r.open(b); r.ev('n=>__dt.step(n)', 120)
        cruise, feed = r.ev(MEASURE, [a.id,300,False]), r.ev(MEASURE, [a.id,900,True]); b.close(not r.errors)
    res = dict(scene=a.scene, id=a.id, cruise=tilt(cruise['rows']), feed=tilt(feed['rows'][:200]), left=feed['left'], bites=feed['bites'], errors=list(dict.fromkeys(r.errors)))
    (out/f'{a.id}-measure.json').write_text(json.dumps(res, ensure_ascii=False, indent=1), 'utf8'); print(json.dumps(res, ensure_ascii=False))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('out'); ap.add_argument('--scene', default='classic'); ap.add_argument('--id', default='cardinal'); ap.add_argument('--fish', default='')
    ap.add_argument('--sec', type=float, default=3); ap.add_argument('--fill', type=float, default=0.3); ap.add_argument('--port', type=int, default=5195)
    ap.add_argument('--breath',nargs='?',const='mouth',choices=['mouth','front','belly'],help='单独拍定姿呼吸微距，默认侧面，躯干固定，口鳃按正式时间推进')
    ap.add_argument('--index', type=int, help='同种鱼的个体编号，从 0 开始')
    ap.add_argument('--start', type=int, default=180, help='开场后经过多少帧开始录制，含 60 帧跟拍预热')
    ap.add_argument('--measure', action='store_true', help='只量身轴仰俯角和吃食效率，不录像')
    a = ap.parse_args()
    if a.start<60: ap.error('--start 至少为 60 帧')
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True); hold()
    if a.measure: return measure(a, out)
    w, h, n = 1920, 1080, int(a.sec*60)
    r = Run(SimpleNamespace(out=str(ROOT/'.tmp/check/fishclip'), scene=a.scene, port=a.port, size=f'{w}x{h}', query={'fish':a.fish} if a.fish else {}), ['fishclip'])
    with sync_playwright() as p:
        b = Browser(p, w, h, hold.index); r.open(b); r.ev('n=>__dt.step(n)', a.start-60); i = r.ev(SETUP, [a.id,a.index]); page = r.ev('window.__page')
        clips = [('cruise', {}, 60), ('turn', {'fear':1}, 0), ('feed', {'feed':1}, 0)]
        if a.breath:
            r.ev("([view,id,i])=>__dt.fishShot(view,id,{i,amp:0})",[a.breath,a.id,i])
            clips = [('breath' if a.breath=='mouth' else 'breath-'+a.breath, {}, 60)]
        for name, o, lead in clips:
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
                if a.breath:
                    r.ev("""async ([list,tag])=>{ for(const [i] of list){
                      __dt.frame(1/60); if(i>=0) await __dt.frameTo(tag+'-'+i);
                    } }""", [frames[k:k+20], tag])
                else:
                    r.ev(RUN, [frames[k:k+20], tag, {'follow':0.25, 'fill':a.fill, **o}])
            t.join(); print(f, '完成' if ff.wait()==0 else '编码失败', flush=True)
        b.close(not r.errors)
    print('跟拍第', i, '条')
    if log := dict.fromkeys(r.errors): print('\n'.join(log)[:3000])


if __name__=='__main__':
    sys.exit(main())
