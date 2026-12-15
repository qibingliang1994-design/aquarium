"""perf.py out.json : 同机位锁 L0，改前 / 改后轮流跑，真实帧间隔（rAF 10 s）+ 逐帧同步提交耗时（readPixels 强制完成，180 帧）"""
import json,sys,statistics as st
from playwright.sync_api import sync_playwright
import pathlib
ALL='classic reef pond planted lotus stream river garden iwagumi donha yururi ashy outdoor'.split(); C=json.load(open(pathlib.Path(__file__).parent/'cams.json')); out={}
NAT={'lotus','stream','river','outdoor'}; ADA={'iwagumi','donha','yururi','ashy'}
JS="""async ()=>{const d=__aqDebug,gl=d.renderer.getContext(),px=new Uint8Array(4);d.fixedStep(null);d.seed(null);await new Promise(r=>setTimeout(r,2500));
 const iv=[];let last=0;await new Promise(r=>{const t0=performance.now();const f=t=>{if(last)iv.push(t-last);last=t;performance.now()-t0<10000?requestAnimationFrame(f):r()};requestAnimationFrame(f)});
 const co=[];for(let i=0;i<200;i++){const a=performance.now();d.loopFrame(a);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);if(i>=20)co.push(performance.now()-a)}
 const q=(a,k)=>{a=[...a].sort((x,y)=>x-y);return +a[Math.floor((a.length-1)*k)].toFixed(2)};const p=d.perf(),rt=d.sceneRT();
 return {interval:[q(iv,.5),q(iv,.95)],frames:iv.length,cost:[q(co,.5),q(co,.95)],calls:p.calls,tris:p.triangles,draw:p.drawSize,rt:rt.size,samples:rt.samples,level:d.quality().level,programs:p.programs}}"""
with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',headless=True,args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'])
    P={}
    for w,port in (('base',5191),('work',5190)):
        pg=b.new_context(viewport={'width':1200,'height':675}).new_page(); pg.goto(f'http://127.0.0.1:{port}/'); pg.wait_for_function('window.__aqReady===true',timeout=90000)
        pg.evaluate("()=>{const s=JSON.parse(localStorage['aquarium.settings']||'{}');s.qualityMode='0';localStorage['aquarium.settings']=JSON.stringify(s)}"); pg.reload(); pg.wait_for_function('window.__aqReady===true',timeout=90000)
        pg.evaluate("()=>{const d=__aqDebug;d.clockAt(null);d.setNight(0);d.setWeather('sunny',0)}"); P[w]=pg
    for s in ALL:
        c=(C.get(s,{}).get('main') or C['ada' if s in ADA else 'natural' if s in NAT else 'glass']['main']); out[s]={}
        for w in ('base','work'):
            pg=P[w]; pg.bring_to_front(); other=P['work' if w=='base' else 'base']; other.evaluate("()=>__aqDebug.renderer.setAnimationLoop(null)")
            pg.evaluate("()=>__aqDebug.restartLoop()")
            pg.evaluate("async id=>{const d=__aqDebug;if(d.sceneId()!==id)await d.switchScene(id)}",s); pg.wait_for_timeout(2300)
            pg.evaluate("c=>{const d=__aqDebug;d.look(c.pos,c.tgt);d.cameraObj.fov=c.fov??45;d.cameraObj.updateProjectionMatrix()}",c)
            out[s][w]=pg.evaluate(JS)
        x=out[s]; print(s,'cost',x['base']['cost'],x['work']['cost'],'iv',x['base']['interval'],x['work']['interval'],'calls',x['base']['calls'],x['work']['calls'],'tris',x['base']['tris'],x['work']['tris'],'prog',x['base']['programs'],x['work']['programs'],flush=True)
    b.close()
json.dump(out,open(sys.argv[1],'w'),indent=1)
