"""after.py <源码根> <输出目录> [场景,…] [机位,…] [模式,…]：审查同款条件（L0、日间晴、FOV45、关合批藏鱼、68 帧对焦）"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import base64,io,mimetypes,sys
from urllib.parse import urlparse,unquote
from PIL import Image
repo=Path.cwd(); root=Path(sys.argv[1]).resolve(); out=Path(sys.argv[2]); out.mkdir(parents=True,exist_ok=True)
only=sys.argv[3].split(',') if len(sys.argv)>3 else None; cams=sys.argv[4].split(',') if len(sys.argv)>4 else None
modes=sys.argv[5].split(',') if len(sys.argv)>5 else ['full','noDof']
def handler(route):
    u=urlparse(route.request.url)
    if u.hostname!='wood.test': return route.abort()
    f=unquote(u.path[1:]) or 'index.html'
    src=root/f if (f.startswith('src/') and (root/f).is_file()) else repo/f
    if not src.is_file(): src=repo/'public'/f
    if not src.is_file(): return route.fulfill(status=404,body='missing')
    b=src.read_bytes()
    if f=='index.html': b=b.replace(b'https://cdn.jsdelivr.net/npm/three@0.180.0/',b'/node_modules/three/')
    if f=='src/scenes/items/surface-tex.js': b=b.replace(b'  if(bark) onTexPair(bp,',b'  globalThis.woodUni=uni; if(bark) onTexPair(bp,')
    route.fulfill(body=b,content_type='text/javascript' if f.endswith('.js') else mimetypes.guess_type(f)[0] or 'application/octet-stream')
V={'classic':{'front':([0,1.34,4.2437],[0,1.05,0]),'root':([0.5,1.3,2],[-0.7,0.55,0]),'fork':([-0.6,1.04,1.05],[-.98,.85,-.12]),'foot':([-0.75,0.95,1.35],[-1.1,0.55,0])},
'ashy':{'front':([0,1.4,4.5455],[0,1.02,0]),'root':([0.3,1.25,1.65],[.7,.65,-.04])},
'river':{'front':([.35,4.35,3.1],[-.2,.85,-.5]),'root':([-1,3,1.1],[-1.5,1.55,-1.12]),'butt':([-2.9,2.75,0.1],[-2.1,1.95,-1.3]),'wet':([-0.9,2.5,0.5],[-1.35,1.8,-1.0])},
'yururi':{'front':([0,1.4,4.5455],[0,1.02,0]),'root':([-1,1.12,1.25],[-1.2,.73,0])}}
READY='window.__aqReady===true && window.woodUni?.uUvOn.value===1 && woodUni.uBkOn.value===1'
with sync_playwright() as p:
 b=p.chromium.launch(channel='msedge',headless=True,args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'])
 pg=b.new_page(viewport={'width':1200,'height':675},service_workers='block')
 pg.route('**/*',handler); pg.on('pageerror',lambda e:print('PAGEERR',str(e)[:400],flush=True)); pg.on('console',lambda m:print(m.text[:900],flush=True) if m.type=='error' and 'ERR_FAILED' not in m.text else None)
 pg.goto("http://wood.test/"); pg.wait_for_function(READY,timeout=40000)
 pg.evaluate("()=>{const s=JSON.parse(localStorage['aquarium.settings']||'{}');s.qualityMode='0';localStorage['aquarium.settings']=JSON.stringify(s)}")
 pg.reload(); pg.wait_for_function(READY,timeout=40000)
 pg.evaluate("()=>{let d=__aqDebug; d.fixedStep(1/60); d.clockAt(null);d.setNight(0);d.setWeather('sunny',0);d.seed(40)}")
 for s,vs in V.items():
    if only and s not in only: continue
    pg.evaluate("async s=>{let d=__aqDebug;d.paused(false);d.seed(40);if(d.sceneId()!=s)await d.switchScene(s)}",s);pg.wait_for_function("__aqDebug.turbidity()===0",timeout=45000);pg.wait_for_timeout(1600)
    pg.evaluate("()=>{const d=__aqDebug;d.setBatching(false); d.paused(true);d.renderer.setAnimationLoop(null);for(const school of d.schools)school.group.visible=false}")
    for n,(pos,tgt) in vs.items():
        if cams and n not in cams: continue
        pg.evaluate("([x,y])=>{let d=__aqDebug;d.look(x,y);d.cameraObj.fov=45;d.cameraObj.updateProjectionMatrix();d.dof(true);d.fixedStep(.05);for(let i=0;i<68;i++)d.loopFrame(performance.now());d.fixedStep(.00000001)}",[pos,tgt])
        for m in modes:
            data=pg.evaluate("m=>{const d=__aqDebug;d.dof(m!=='noDof');for(let i=0;i<3;i++)d.loopFrame(performance.now());return d.renderer.domElement.toDataURL('image/png').split(',')[1]}",m)
            Image.open(io.BytesIO(base64.b64decode(data))).convert('RGB').save(out/f'{s}-{n}-{m}.jpg',quality=92)
    pg.evaluate("()=>{const d=__aqDebug;d.dof(true);d.fixedStep(1/60);d.restartLoop()}")
 b.close()
