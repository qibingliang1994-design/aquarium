"""共用页面、相机、线性渲染目标和每次运行的证据目录。"""
import argparse
import atexit
import base64
from datetime import datetime, timezone
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import threading
from urllib.parse import urlencode
import numpy as np
from PIL import Image

TOOLS = Path(__file__).resolve().parent
ROOT = TOOLS.parents[1]
FLAGS = ['--enable-unsafe-webgpu', '--enable-dawn-features=allow_unsafe_apis',
         '--enable-gpu', '--ignore-gpu-blocklist', '--js-flags=--expose-gc']


class Browser:
    """带固定配置目录的浏览器：着色器编译结果留在盘上，下次开页省约 5 秒。每个显卡槽一份目录，互不抢占；没占槽就用一次性的"""
    def __init__(self, p, w, h, slot, extra=()):
        home = ROOT/f'.tmp/check/profile-{slot}' if slot is not None else ''
        self.ctx = p.chromium.launch_persistent_context(str(home), channel='chrome', headless=True, args=[*FLAGS,*extra], viewport=dict(width=w,height=h))
        self.version = self.ctx.pages[0].evaluate('navigator.userAgent.match(/Chrome\\/([\\d.]+)/)[1]')

    def new_page(self, viewport=None):
        pg = self.ctx.new_page()
        if viewport:
            pg.set_viewport_size(viewport)
        return pg

    def close(self, ok=True):
        self.ctx.close()


def cameras(scene):
    table = json.loads((TOOLS/'cams.json').read_text(encoding='utf8'))
    table.pop('scenes',None)
    own = TOOLS/'cams'/f'{scene}.json'                # 各场景自己的机位，同名的盖掉公共机位
    return table | (json.loads(own.read_text(encoding='utf8')) if own.exists() else {})


def parser(size='1920x1080'):
    ap = argparse.ArgumentParser()
    ap.add_argument('out', nargs='?', default=str(ROOT/'.tmp/desktop-tools'))
    ap.add_argument('--size', default=size)
    ap.add_argument('--port', type=int, default=5196)
    ap.add_argument('--scene', default='classic')
    return ap


def fingerprint():
    def git(*args):
        return subprocess.check_output(['git', *args], cwd=ROOT, stderr=subprocess.DEVNULL)
    digest = hashlib.sha256(git('diff', 'HEAD', '--binary', '--no-ext-diff'))
    for name in sorted(git('ls-files', '--others', '--exclude-standard', '-z').split(b'\0')):
        if not name or b'__pycache__' in name:
            continue
        p = ROOT/name.decode()
        if p.is_file():
            digest.update(name+b'\0'+hashlib.sha256(p.read_bytes()).digest())
    return dict(head=git('rev-parse','HEAD').decode().strip(), diffSha256=digest.hexdigest(),
                manifestSha256=hashlib.sha256((TOOLS.parent/'assets.manifest.json').read_bytes()).hexdigest())


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=1, allow_nan=False,
                               default=lambda x: x.item()), encoding='utf8')


def lum(a):
    return a[..., :3].astype('f') @ np.array([.2126,.7152,.0722], 'f')


class Sink:
    """收件口：页面把显存里读出的二进制直接 POST 过来。走 evaluate 的返回值要先转 base64 再过 JSON，1080p 半浮点一张半秒"""
    box = {}
    url = None
    page = None                                               # 设了就顺带供页面：函数，路径 → (类型, 内容) 或 None

    @classmethod
    def open(cls):
        if cls.url:
            return cls.url

        class H(BaseHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'

            def do_POST(self):
                data = self.rfile.read(int(self.headers['Content-Length']))
                cls.box[self.path[1:]] = data                     # 路径 = 页面号/序号
                self.send_response(204)
                self.send_header('Access-Control-Allow-Origin', '*')
                self.end_headers()

            def do_GET(self):
                kind, data = (cls.page and cls.page(self.path)) or (None,b'')
                self.send_response(200 if kind else 404)
                if kind:
                    self.send_header('Content-Type', kind)
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def log_message(self, *a):
                pass

        class S(ThreadingHTTPServer):
            request_queue_size, daemon_threads = 256, True        # 默认只排 5 个，两页同时传会被拒
        s = S(('127.0.0.1',0), H)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        atexit.register(s.shutdown)
        cls.url = f'http://127.0.0.1:{s.server_port}'
        return cls.url


def raw(r):
    return Sink.box.pop(f"{r['page']}/{r['id']}") if 'id' in r else base64.b64decode(r['data'])


def unpack(r, dtype='<f2', channels=4):
    h, w = r['h'], r['w']
    a = np.frombuffer(raw(r), dtype).reshape(h,-1)
    return a[:, :w*channels].reshape(h,w,channels).astype('f')


def fish_v2(id):
    """鱼类量具与桌面默认模型一致，显式设置仍可复测旧版。"""
    if id in ('guppy','ranchu'): return True
    return os.getenv('AQ_FISH_V2', '1' if id in ('cardinal','clown','angelfish','koi','gold') else '0')=='1'


class Run:
    def __init__(self, args, order):
        self.args = args
        self.cams = cameras(args.scene)
        self.w, self.h = map(int, args.size.split('x'))
        stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S.%fZ')
        self.out = Path(args.out)/stamp
        self.out.mkdir(parents=True)
        self.errors = []
        self.warnings = []
        self.meta = dict(**fingerprint(), started=stamp, scene=args.scene, order=order,
                         args=vars(args), cameras=self.cams, errors=self.errors,
                         seeds=dict(fish=40, layout=5, waves=7, rings=99), pages=[])
        self.pg = None
        self.opened = 0
        self.save()
        print(self.out, flush=True)

    def save(self):
        write(self.out/'metadata.json', self.meta)

    def open(self, browser, mode='manual'):
        live = hasattr(browser,'take')                         # 常驻页面（live.py），只有调试工具用
        if self.pg and not live:
            self.pg.close()
        query = dict(scene=self.args.scene, w=self.w, h=self.h, **getattr(self.args,'query',{}))
        if os.environ.get('AQ_FISH_V2')=='0':
            query.setdefault('fishV2',0)
        elif os.environ.get('AQ_FISH_V2')=='1':
            query.setdefault('fishV2',1)
            if os.environ.get('AQ_SCULPT')=='1': query.setdefault('sculpt',1)
        if mode != 'official':
            query['manual'] = 1
        if mode == 'gpu':
            query['perf'] = 1
        url = f'http://127.0.0.1:{self.args.port}/?'+urlencode(query)

        def hook(pg):
            pg.on('pageerror', lambda e: self.errors.append(str(e)[:800]))
            pg.on('console', lambda m: self.errors.append(m.text[:800]) if m.type=='error' and '404' not in m.text else self.warnings.append(m.text[:800]) if m.type=='warning' else None)
        if live:
            pg, load, how = browser.take(url,self.w,self.h,hook)
        else:
            pg, load, how = browser.new_page(viewport=dict(width=self.w,height=self.h)), True, '新开'
            hook(pg)
        if load:
            pg.route_web_socket('**/*', lambda ws: None)      # 不接 Vite 的长连接：取证期间不热重载；临时服务关掉再开时，常驻页面也不会自己刷新
        self.pg, self.ev = pg, pg.evaluate
        if load:
            pg.goto(url)
        try:
            pg.wait_for_function('window.__dtReady===true||window.__dtError', timeout=120000)
        except Exception:
            self.save()
            print(self.errors[:3])
            raise
        if error := self.ev('window.__dtError'):
            raise RuntimeError(error)
        gpu = self.ev("""()=>{const a=__dt.renderer.backend.device.adapterInfo;
            return a && [a.vendor,a.architecture,a.device,a.description]}""")
        actual = self.ev('__dt.sceneId ?? __dt.def?.id ?? __dt.tank.sceneId ?? "classic"')
        if actual != self.args.scene:
            raise RuntimeError(f'实际场景 {actual}，请求 {self.args.scene}')
        self.meta.update(gpu=gpu, browser=browser.version)
        self.meta['seeds']['layout'] = self.ev('__dt.def.seed')
        self.meta['actualSize'] = self.ev('[__dt.renderer.domElement.width,__dt.renderer.domElement.height]')
        if self.meta['actualSize'] != [self.w,self.h]:
            raise ValueError('实际渲染尺寸与请求不符')
        self.meta['pages'].append(dict(mode=mode, url=pg.url, scene=actual, page=how))
        self.opened += 1
        if mode=='manual':
            self.ev('([u,p])=>{window.__sink=u+"/"+p;window.__page=p}', [Sink.open(),f'{id(self)}-{self.opened}'])
            if load:
                self.ev('__dt.mark()')
        if live and load:
            browser.keep(pg)
        self.save()

    def again(self, browser):
        """接着跑下一条：同一页退回开场状态。没开过页，或上一条出过错，就新开一页"""
        if self.pg is None or self.errors:
            return self.open(browser)
        self.ev('__dt.reset()')
        self.meta['pages'].append(dict(mode='manual', url=self.pg.url, reused=True))

    def pose(self, cam):
        c = self.cams[cam] if isinstance(cam,str) else cam
        self.ev('c=>__dt.pose(c)', c)
        self.meta['pages'][-1].setdefault('poses', []).append(c)

    def project(self, p, pane=0):
        return self.ev('a=>__dt.project(...a)', [p,pane])

    def still(self, n=1, start=200):
        self.ev('([n,s])=>{for(let i=0;i<n;i++)__dt.still(s+i)}', [n,start])

    def hdr(self, target='comp', idx=0, rect=None):
        a = unpack(self.ev('a=>__dt.pixels(...a)', [target, idx, rect]))
        if not np.isfinite(a).all():
            raise ValueError(f'{target} 有非有限值')
        return a

    def labels(self, entities=False):
        data = self.ev('__dt.labels()')
        xyz = unpack(data)
        ids = xyz[..., 3].astype(int)
        names = np.array(data['labels'])[ids]
        if entities:
            return names, np.array(data['entities'])[ids]
        return xyz[..., :3], names

    def image(self, name, a):
        Image.fromarray(np.clip(a,0,255).astype('uint8')).save(self.out/(name+'.png'),compress_level=1)

    def screen(self):
        return unpack(self.ev('__dt.shot()'),'u1')[...,:3].astype('u1')
