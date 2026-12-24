"""界面录像：python tools/promo/desk.py 镜头… [--draft] [--at 秒,秒] [--port 5195]
打开带界面的正常页面，用真的鼠标事件去点、拖、滚，一格一格走固定步长。操作写在 desk_shots.py。
输出 .tmp/promo/desk/<镜头>.mp4（画面 + 玻璃 + 界面文字，不含鼠标）和 <镜头>.json（每格鼠标在哪、按没按、什么时候做了什么），鼠标由剪辑时画上。
正片 2160×3840 60 帧；--draft 出 1080×1920 30 帧的小样；--at 只存这几个时刻的静帧。"""
import argparse
import base64
import io
import json
import math
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from driver import FLAGS, ROOT, Sink
from slot import hold

OUT, FPS, W, H = ROOT/'.tmp/promo/desk', 60, 1080, 1920
SAFE = 160                                                                 # 右边让出多少给抖音的点赞那一排，主栏往里挪这么多
BOOT = """(()=>{
  const raw={st:setTimeout.bind(window),ct:clearTimeout.bind(window),raf:requestAnimationFrame.bind(window),now:performance.now.bind(performance)};
  const V=window.__vt={on:false,t:0,q:new Map(),r:[],id:1e9,raw,start(){V.t=raw.now();V.on=true},
    step(ms){V.t+=ms;const r=V.r;V.r=[];for(const f of r)f(V.t);for(const [id,x] of [...V.q].sort((a,b)=>a[1].at-b[1].at))if(x.at<=V.t&&V.q.delete(id))x.f()}};
  performance.now=()=>V.on?V.t:raw.now();
  window.setTimeout=(f,ms=0,...a)=>{if(!V.on)return raw.st(f,ms,...a);const id=++V.id;V.q.set(id,{at:V.t+Number(ms),f:()=>f(...a)});return id};
  window.clearTimeout=id=>{if(!V.q.delete(id))raw.ct(id)};
  window.requestAnimationFrame=f=>{if(!V.on)return raw.raf(f);V.r.push(f);return ++V.id};
  let s=20261223;Math.random=()=>{s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
  const box=new Map(Object.entries(__STORE__));Storage.prototype.getItem=k=>box.get(k)??null;Storage.prototype.setItem=(k,v)=>{box.set(k,String(v))};
})()"""


class Film:
    """按序收画面和界面层，叠好喂给编码器"""
    def __init__(self, path, w, h, fps, tag):
        self.w, self.h, self.tag, self.n, self.want = w, h, tag, 0, {}
        self.ff = subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{w}x{h}','-framerate',str(fps),'-i','-',
            '-vf','scale=out_color_matrix=bt709:out_range=tv','-c:v','hevc_nvenc','-preset','p4','-rc','constqp','-qp','14','-pix_fmt','yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-tag:v','hvc1',str(path)],stdin=subprocess.PIPE)
        self.room, self.pool, self.jobs, self.end = threading.Semaphore(10), ThreadPoolExecutor(4), {}, None
        self.t = threading.Thread(target=self.pump,daemon=True)
        self.t.start()

    def add(self, ui):
        self.jobs[self.n] = self.pool.submit(self.blend,f'{self.tag}/{self.n}',ui)
        self.n += 1

    def blend(self, key, ui):
        while key not in Sink.box:
            time.sleep(.002)
        a = np.frombuffer(Sink.box.pop(key),'u1').reshape(self.h,self.w,4)[...,:3].copy()
        return over(a,ui)

    def pump(self):
        i = 0
        while self.end is None or i<self.end:
            if i in self.jobs:
                self.ff.stdin.write(self.jobs.pop(i).result())
                self.room.release()
                i += 1
            else:
                time.sleep(.002)
        self.ff.stdin.close()

    def done(self):
        self.end = self.n
        self.t.join()
        if self.ff.wait():
            raise RuntimeError('编码失败')


def over(a, ui):
    """界面层盖在画面上。ui = (png, 左, 上, 宽, 高)"""
    if ui:
        png, x, y, w, h = ui
        u = np.asarray(Image.open(io.BytesIO(png)).convert('RGBA'))
        if u.shape[:2]!=(h,w):                                               # 截图倍率和画面对不上，界面会缩小错位
            raise RuntimeError(f'界面层 {u.shape[1]}×{u.shape[0]}，应该是 {w}×{h}')
        s = np.s_[y:y+u.shape[0],x:x+u.shape[1]]
        k = u[...,3:].astype('u2')
        a[s] = ((u[...,:3]*k+a[s]*(255-k)+127)//255).astype('u1')
    return a


class Desk:
    """一场戏的台面：页面、鼠标、钟。动作都是一格一格走的"""
    def __init__(self, ctx, scene, k, port, store=None):
        self.k, self.scene = k, scene
        self.pg = pg = ctx.new_page()
        pg.set_viewport_size(dict(width=W,height=H))
        self.errors = []
        pg.on('pageerror',lambda e:self.errors.append(str(e)[:400]))
        pg.on('console',lambda m:self.errors.append(m.text[:400]) if m.type=='error' and '404' not in m.text else None)
        pg.route_web_socket('**/*',lambda ws:None)
        pg.add_init_script(BOOT.replace('__STORE__',json.dumps(store or {})))
        pg.goto(f'http://127.0.0.1:{port}/?scene={scene}')
        pg.wait_for_function('window.__dtReady===true||window.__dtError',timeout=120000)
        pg.route('**/?*scene=*',lambda r:r.fulfill(status=204))                 # 点换缸会跳页：回 204 就留在原页，下一口缸另录一条
        if e := pg.evaluate('window.__dtError'):
            raise RuntimeError(e)
        pg.add_style_tag(content=f':root{{--edge:{SAFE}px!important}}')
        self.tag = f'{id(self)}'
        pg.evaluate("async ([u,v])=>{window.__sink=u;window.__desk=await import('/tools/promo/desk.js?v='+v);__desk.hold();dispatchEvent(new Event('resize'))}",[Sink.open()+'/'+self.tag,(Path(__file__).parent/'desk.js').stat().st_mtime_ns//10**6])
        pg.evaluate('()=>{HTMLAnchorElement.prototype.click=()=>{};__dt.renderer.setPixelRatio=()=>{}}')
        self.cdp = ctx.new_cdp_session(pg)
        self.cdp.send('Emulation.setDefaultBackgroundColorOverride',dict(color=dict(r=0,g=0,b=0,a=0)))
        self.x, self.y, self.down, self.t, self.film, self.log, self.marks, self.every, self.still, self.stills = W*.5, H*.62, False, 0, None, [], [], 1, set(), {}
        self.ev = pg.evaluate
        self.rng, self.phase = np.random.default_rng(3), 0
        pg.mouse.move(self.x,self.y)

    # —— 一格 ——
    def tick(self):
        i = len(self.log)
        rec = self.film is not None and i%self.every==0
        snap = self.film is None and i in self.still
        name = str(self.film.n) if rec else f's{i}' if snap else None
        if rec:
            self.film.room.acquire()
        box = self.ev('([d,n])=>__desk.step(d,n)',[1/FPS,name])
        if name:
            ui = None
            if box:
                x,y,w,h = box
                r = self.cdp.send('Page.captureScreenshot',dict(format='png',optimizeForSpeed=True,clip=dict(x=x,y=y,width=w,height=h,scale=self.k)))
                ui = base64.b64decode(r['data']), x*self.k, y*self.k, w*self.k, h*self.k
            if rec:
                self.film.add(ui)
            else:
                self.ev('__desk.drain()')
                a = np.frombuffer(Sink.box.pop(f'{self.tag}/{name}'),'u1').reshape(H*self.k,W*self.k,4)[...,:3].copy()
                self.stills[i] = over(a,ui)
        if self.t is not None and (self.film or self.still):
            self.log.append([round(self.x,2),round(self.y,2),int(self.down)])

    def wait(self, sec):
        self.go(max(1,round(sec*FPS)))

    def go(self, n):
        for _ in range(n):
            self.tick()

    def until(self, f, div=30):
        """走到这一条的第几格（按 div 取余）为止：换场要落在拍子上"""
        while len(self.log)%div!=f:
            self.tick()

    def warm(self, n):
        """开录之前先让鱼和水走起来，不记录"""
        film, still, self.film, self.still = self.film, self.still, None, set()
        for _ in range(n):
            self.tick()
        self.film, self.still = film, still

    def mark(self, kind, text=''):
        """记一笔：剪辑时按它放字幕、水波和声音"""
        self.marks.append([len(self.log),kind,text,round(self.x,1),round(self.y,1)])

    # —— 鼠标 ——
    def at(self, target):
        p = target() if callable(target) else target
        return float(p[0]), float(p[1])

    def move(self, target, sec=None, bow=.06):
        """手移过去：起步慢、收得稳，走一点弧线。target 可以是会动的东西（函数）"""
        x0, y0 = self.x, self.y
        x1, y1 = self.at(target)
        far = math.hypot(x1-x0,y1-y0)
        sec = sec or .24+.105*math.log2(far/60+1)
        n, side = max(4,round(sec*FPS)), bow*(1 if self.rng.random()<.5 else -1)
        for i in range(1,n+1):
            u = i/n
            s = 1-(1-u)**3*(1+3*u+6*u*u)                                    # 最小急动
            s = s*.72+(1-(1-u)**4)*.28                                      # 手是先快后慢的，收尾再细调
            if callable(target):
                x1, y1 = self.at(target)
            b = math.sin(math.pi*s)*side
            self.x, self.y = x0+(x1-x0)*s-(y1-y0)*b, y0+(y1-y0)*s+(x1-x0)*b
            self.pg.mouse.move(self.x,self.y)
            self.tick()

    def follow(self, path, sec):
        """按一条路线走：path(u) 给屏幕位置，u 从 0 到 1"""
        n = round(sec*FPS)
        for i in range(1,n+1):
            self.x, self.y = map(float,path(i/n))
            self.pg.mouse.move(self.x,self.y)
            self.tick()

    def press(self, hold=.085):
        self.pg.mouse.down()
        self.down = True
        self.mark('down')
        self.wait(hold)

    def lift(self):
        self.pg.mouse.up()
        self.down = False
        self.mark('up')

    def click(self, target=None, sec=None, rest=3, div=15, off=0):
        """移过去点一下。按下的那一格落在拍子上：div=15 是八分音符（每分 120 拍），移动时间照着凑"""
        if target is not None:
            now, n = len(self.log)+self.phase+rest, round((sec or .4)*FPS)
            n = min((k for k in range(max(8,round(n*.72)),n+div+1) if (now+k-off)%div==0),key=lambda k:abs(k-n))
            self.move(target,n/FPS)
            self.go(rest)
        self.press()
        self.lift()
        self.tick()

    def photo(self, name):
        """不带界面存一张，给照片墙和片尾用"""
        self.ev('n=>__desk.clean(n)',f'p-{name}')
        a = np.frombuffer(Sink.box.pop(f'{self.tag}/p-{name}'),'u1').reshape(H*self.k,W*self.k,4)[...,:3]
        Image.fromarray(a).save(OUT/f"photo-{name}{'' if self.k==2 else '-draft'}.png",compress_level=1)

    def double(self):
        self.click()
        self.wait(.07)
        self.click()

    def drag(self, target, sec):
        self.press(.10)
        self.move(target,sec,bow=.03)
        self.wait(.06)
        self.lift()

    def notch(self, n, sec):
        """一格一格地滚：编辑时程序按滚了几下来转物件，不看幅度"""
        self.mark('wheel')
        for _ in range(abs(n)):
            self.pg.mouse.wheel(0,100 if n>0 else -100)
            self.wait(sec/abs(n))

    def wheel(self, notches, sec):
        """滚轮。摊到每一格，像带惯性的滚轮；负数往前推（拉近）"""
        n = round(sec*FPS)
        e = np.diff([(lambda u:u*u*(3-2*u))(i/n) for i in range(n+1)])
        self.mark('wheel')
        for v in e:
            self.pg.mouse.wheel(0,float(notches*100*v))
            self.tick()

    def shutter(self):
        """程序真的在拍：停住时间重画几十遍再存。等它画完接着录；不放大到 4K，也不真的下载"""
        end = time.time()+90                                                   # 不能用 wait_for_function：它靠页面的动画帧轮询，动画帧归我们管，不会自己走
        while not self.ev("[...document.querySelectorAll('.rail button')].some(b=>b.textContent==='已保存')"):
            if time.time()>end:
                raise RuntimeError('拍照没拍完')
            time.sleep(.05)
        self.ev('__dt.clock.hold=true')

    # —— 找东西 ——
    def btn(self, text, scope='.rail'):
        return self.ev('([s,t])=>__desk.button(s,t)',[scope,text])

    def look(self, pos, tgt, fov=None):
        self.ev('([p,t,f])=>{__dt.controls.minDistance=.1;__dt.controls.maxDistance=60;__dt.look(p,t,f)}',[pos,tgt,fov])


def main():
    from desk_shots import SHOTS
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('names',nargs='*')
    ap.add_argument('--draft',action='store_true')
    ap.add_argument('--at')
    ap.add_argument('--big',action='store_true',help='配合 --at：静帧也用正片的分辨率')
    ap.add_argument('--port',type=int,default=5195)
    a = ap.parse_args()
    OUT.mkdir(parents=True,exist_ok=True)
    k = 1 if a.draft or a.at and not a.big else 2
    hold()
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(str(ROOT/f'.tmp/check/profile-{hold.index}') if hold.index is not None else '',channel='chrome',headless=True,args=FLAGS,viewport=dict(width=W,height=H),device_scale_factor=k)
        for name in a.names or SHOTS:
            t0 = time.time()
            shot = SHOTS[name]
            globals().update(zip('WH',getattr(shot,'size',(1080,1920))))
            d = Desk(ctx,shot.scene,k,a.port,getattr(shot,'store',None))
            d.phase = getattr(shot,'phase',23)                                 # 换场在拍子前 7 格起步，甩到最快时正好在拍上
            shot.stage(d)
            if not hasattr(shot,'play'):
                d.pg.close()
                continue
            if a.at:
                d.still = {round(float(v)*FPS) for v in a.at.split(',')}
            else:
                d.every = 2 if a.draft else 1
                d.film = Film(OUT/f"{name}{'-draft' if a.draft else ''}.mp4",W*k,H*k,FPS//d.every,d.tag)
            try:
                shot.play(d)
            except Exception as e:
                if not a.at:
                    raise
                print('没演完：',str(e)[:300])
            if a.at:
                ims = [Image.fromarray(d.stills[i]) for i in sorted(d.stills)]
                s = Image.new('RGB',(480*len(ims),853))
                for i,im in enumerate(ims):
                    s.paste(im.resize((480,853),Image.LANCZOS),(480*i,0))
                s.save(OUT/f'{name}-at.jpg',quality=92)
                ims[0].save(OUT/f'{name}-at.png',compress_level=1)
            else:
                d.film.done()
                late = d.ev('__desk.clockNow()')-len(d.log)+1                      # 开录前也走过钟，减掉
                (OUT/f"{name}{'-draft' if a.draft else ''}.json").write_text(json.dumps(dict(fps=FPS//d.every,n=d.film.n,every=d.every,mouse=d.log,marks=d.marks,ears=[[n-late,k,round(x,2)] for n,k,x in d.ev('__desk.ears') if n>=late]),ensure_ascii=False),encoding='utf8')
            print(name,f'{len(d.log)/FPS:.1f} 秒的戏，用了 {time.time()-t0:.0f} 秒',d.errors[:3],flush=True)
            d.pg.close()
        ctx.close()


if __name__=='__main__':
    main()
