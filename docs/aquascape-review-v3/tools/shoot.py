"""shoot.py base|work out_dir suffix scenes views [--night] [--q N] [--size WxH] [--log file]
views: main side top low extra… 见 VIEWS；default=该景当前默认机位运镜终点"""
import sys, json, time, argparse, os, pathlib
from playwright.sync_api import sync_playwright
ap=argparse.ArgumentParser()
ap.add_argument('which'); ap.add_argument('out'); ap.add_argument('suffix'); ap.add_argument('scenes'); ap.add_argument('views')
ap.add_argument('--night',action='store_true'); ap.add_argument('--q',type=int,default=0); ap.add_argument('--size',default='1200x675'); ap.add_argument('--log'); ap.add_argument('--js',default=''); ap.add_argument('--settle',type=float,default=1.2); ap.add_argument('--png',action='store_true')
a=ap.parse_args()
ALL='classic reef pond planted lotus stream river garden iwagumi donha yururi ashy outdoor'.split()
PORT={'base':5191,'work':5190}[a.which]
VIEWS=json.load(open(pathlib.Path(__file__).parent/'cams.json'))
NAT={'lotus','stream','river','outdoor'}
def view(s,v):
    for k in (s,'ada' if s in('iwagumi','donha','yururi','ashy') else '','natural' if s in NAT else 'glass'):
        if k in VIEWS and v in VIEWS[k]: return VIEWS[k][v]
scenes=ALL if a.scenes=='all' else a.scenes.split(',')
views=a.views.split(',')
W,H=map(int,a.size.split('x'))
out=pathlib.Path(a.out); out.mkdir(parents=True,exist_ok=True)
log=[]
with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',headless=True,args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'])
    ctx=b.new_context(viewport={'width':W,'height':H},device_scale_factor=1)
    pg=ctx.new_page(); errs=[]
    pg.on('console',lambda m: errs.append(m.text) if m.type=='error' else None)
    pg.on('pageerror',lambda e: errs.append('PAGEERR '+str(e)))
    pg.goto(f'http://127.0.0.1:{PORT}/'); pg.wait_for_function('window.__aqReady===true',timeout=90000)
    pg.add_style_tag(content='#hud,#dock,#care,#hint,#toast{display:none!important}')
    pg.evaluate("q=>{const d=__aqDebug;d.clockAt(null);d.settings;document.title;d.setWeather('sunny',0);d.fixedStep(1/60);}",a.q)
    # 走设置面板锁档
    pg.evaluate("""q=>{const s=JSON.parse(localStorage['aquarium.settings']||'{}');s.qualityMode=String(q);localStorage['aquarium.settings']=JSON.stringify(s)}""",a.q)
    pg.reload(); pg.wait_for_function('window.__aqReady===true',timeout=90000)
    pg.add_style_tag(content='#hud,#dock,#care,#hint,#toast{display:none!important}')
    pg.evaluate("n=>{const d=__aqDebug;d.clockAt(null);d.setNight(n);d.setWeather('sunny',0);d.fixedStep(1/60)}",1 if a.night else 0)
    for s in scenes:
        r=pg.evaluate("""async ([id,n])=>{const d=__aqDebug;
          if(d.sceneId()===id){await d.switchScene(id==='classic'?'reef':'classic')}
          d.seed(40); const r=await d.switchScene(id); d.setNight(n); return [r,d.sceneId()]}""",[s,1 if a.night else 0])
        assert r==['switched',s],r
        pg.wait_for_function("()=>{const d=__aqDebug;return d.turbidity()===0}",timeout=60000)
        pg.wait_for_timeout(2300)
        if a.js: log.append({'scene':s,'js':pg.evaluate(a.js)})
        for v in views:
            if v!='default':
                c=view(s,v)
                if not c: continue
                pg.evaluate("c=>{const d=__aqDebug;d.look(c.pos,c.tgt);d.cameraObj.fov=c.fov??45;d.cameraObj.updateProjectionMatrix()}",c)
            pg.wait_for_timeout(int(a.settle*1000))
            f=out/f"{s}-{v}-{a.suffix}.{'png' if a.png else 'jpg'}"
            if a.png: pg.screenshot(path=str(f))
            else: pg.screenshot(path=str(f),type='jpeg',quality=90)
            info=pg.evaluate("()=>{const d=__aqDebug,c=d.cameraObj,r=x=>+x.toFixed(4);return {pos:c.position.toArray().map(r),fov:r(c.fov),time:r(d.time()),quality:d.quality(),rt:d.sceneRT(),perf:d.perf(),reflect:d.reflectOn()}}")
            log.append({'scene':s,'view':v,'tgt':None if v=='default' else c['tgt'],'file':f.name,**info})
    b.close()
if a.log: json.dump(log,open(a.log,'w',encoding='utf8'),ensure_ascii=False,indent=1)
print('errors',errs[:8]); print(len(log),'shots');
for l in log:
    if 'js' in l: print(l['scene'],json.dumps(l['js'],ensure_ascii=False)[:3000])
