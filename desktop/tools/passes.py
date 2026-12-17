"""逐 pass 计时（跳过法）：python tools/passes.py [机位] [WxH]。每项 = 全开 − 跳过该 pass"""
from driver import parser, cameras
from urllib.parse import urlencode
from playwright.sync_api import sync_playwright
ap = parser('3840x2160')
ap.add_argument('resolution',nargs='?')
a = ap.parse_args()
cam = a.out if a.out in cameras(a.scene) else 'cam_hero'
W,H = map(int,(a.resolution or a.size).split('x'))
C = cameras(a.scene)[cam]
JS = """async ([s,n])=>{__dt.pipe.skip.clear();if(s)__dt.pipe.skip.add(s);const q=__dt.renderer.backend.device.queue,t=[],fl=[];let l=performance.now();for(let i=0;i<n;i++){__dt.frame(1/60);fl.push(q.onSubmittedWorkDone());if(fl.length>2)await fl.shift();const b=performance.now();t.push(b-l);l=b}await Promise.all(fl);__dt.pipe.skip.clear();t.sort((a,b)=>a-b);return t[t.length>>1]}"""
with sync_playwright() as p:
    b = p.chromium.launch(channel='chrome', headless=True, args=['--enable-unsafe-webgpu','--disable-gpu-vsync','--disable-frame-rate-limit','--enable-gpu','--ignore-gpu-blocklist'])
    pg = b.new_page(); pg.goto(f'http://127.0.0.1:{a.port}/?{urlencode(dict(scene=a.scene))}&manual&w={W}&h={H}'); pg.wait_for_function('window.__dtReady===true||window.__dtError', timeout=120000); pg.evaluate('__dt.step(40)'); pg.evaluate('c=>__dt.pose(c)', C); pg.evaluate(JS,['',30])
    full = pg.evaluate(JS,['',90]); print('full %.2f ms'%full)
    for s in 'shadow water gi gbuffer light ssgi volume composite interface taa dof bloom output'.split(): print('%-10s %.2f'%(s, full-pg.evaluate(JS,[s,60])), flush=True)
    b.close()
