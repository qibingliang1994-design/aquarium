"""seq.py base|work out : 四景连续 30 帧（步长 1/60）。flicker = 二阶差分 |f0-2f1+f2| 的 99 分位：平滑运动小，闪烁大"""
import sys,io,json
from PIL import Image; import numpy as np
from playwright.sync_api import sync_playwright
w,out=sys.argv[1:3]; V={'stream':([0.2,5.7,2.5],[0,0.6,-0.12],45),'stream@low':([1.6,2.35,1.2],[0.7,1.8,-1.2],45),'stream@rocks':([0.9,3.0,0.9],[0.8,1.75,-1.1],45),'classic':([0.3,1.35,2.9],[-0.3,0.95,0],45),'planted':([3.1,1.5,2.6],[1.7,0.4,0.45],45),'garden':([-1.0,1.05,2.4],[-1.35,0.55,-0.1],45)}; r={}
with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',headless=True,args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'])
    pg=b.new_page(viewport={'width':1200,'height':675}); pg.goto(f"http://127.0.0.1:{dict(base=5191,work=5190)[w]}/"); pg.wait_for_function('window.__aqReady===true',timeout=90000)
    pg.evaluate("()=>{const s=JSON.parse(localStorage['aquarium.settings']||'{}');s.qualityMode='0';localStorage['aquarium.settings']=JSON.stringify(s)}"); pg.reload(); pg.wait_for_function('window.__aqReady===true',timeout=90000)
    pg.evaluate("()=>{const d=__aqDebug;d.clockAt(null);d.setNight(0);d.setWeather('sunny',0);d.fixedStep(1/60)}")
    for s,(pos,tgt,f) in V.items():
        pg.evaluate("s=>{return (async()=>{const d=__aqDebug;if(d.sceneId()===s)await d.switchScene(s==='reef'?'classic':'reef');d.seed(40);await d.switchScene(s)})()}",s.split('@')[0]); pg.wait_for_function("()=>__aqDebug.turbidity()===0",timeout=60000); pg.wait_for_timeout(5000)
        pg.evaluate("([p,t,f])=>{const d=__aqDebug;d.look(p,t);d.cameraObj.fov=f;d.cameraObj.updateProjectionMatrix();}",[pos,tgt,f]); pg.wait_for_timeout(1500)
        fr=pg.evaluate("""async()=>{const d=__aqDebug,c=d.renderer.domElement,o=[];d.renderer.setAnimationLoop(null);for(let i=0;i<30;i++){d.loopFrame(performance.now());const k=document.createElement('canvas');k.width=600;k.height=338;k.getContext('2d').drawImage(c,0,0,600,338);o.push(k.toDataURL('image/png').split(',')[1])}d.restartLoop();return o}""")
        import base64
        ims=[Image.open(io.BytesIO(base64.b64decode(x))).convert('RGB') for x in fr]; a=np.stack([np.asarray(i.convert('L'),float) for i in ims])
        d2=np.abs(a[:-2]-2*a[1:-1]+a[2:]); r[s]={'flicker_p99':round(float(np.percentile(d2,99)),2),'flicker_mean':round(float(d2.mean()),3)}
        S=Image.new('RGB',(1800,676)); [S.paste(ims[k*5],((k%3)*600,(k//3)*338)) for k in range(6)]; S.save(f'{out}/seq-{s.replace("@","-")}-{w}.jpg',quality=86)
        print(f'{w} {len(r)}/{len(V)} {s} p99={r[s]["flicker_p99"]}',file=sys.stderr,flush=True)
    b.close()
print(w,json.dumps(r))
