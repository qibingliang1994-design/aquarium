"""river 连续帧诊断：焦散开 / 关 × 改前 / 改后，同机位 30 帧；给出亮度均值、二阶差分 p99 与按亮度归一值，并存相邻 4 帧的原尺寸局部"""
import sys,io,json,base64
from PIL import Image; import numpy as np
from playwright.sync_api import sync_playwright
out=sys.argv[1]
with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',headless=True,args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'])
    for w,port in (('base',5191),('work',5190)):
        pg=b.new_context(viewport={'width':1200,'height':675}).new_page(); pg.set_default_timeout(30000); pg.goto(f'http://127.0.0.1:{port}/'); pg.wait_for_function('window.__aqReady===true')
        for cau in (True,False):
            pg.evaluate("c=>{const s=JSON.parse(localStorage['aquarium.settings']||'{}');s.qualityMode='0';s.caustics=c;localStorage['aquarium.settings']=JSON.stringify(s)}",cau); pg.reload(); pg.wait_for_function('window.__aqReady===true')
            pg.evaluate("async()=>{const d=__aqDebug;d.clockAt(null);d.setNight(0);d.setWeather('sunny',0);d.fixedStep(1/60);d.seed(40);if(d.sceneId()==='river')await d.switchScene('classic');await d.switchScene('river')}"); pg.wait_for_function("()=>__aqDebug.turbidity()===0"); pg.wait_for_timeout(4000)
            pg.evaluate("()=>{const d=__aqDebug;d.look([0.35,4.35,3.1],[-0.2,0.85,-0.5])}"); pg.wait_for_timeout(1000)
            fr=pg.evaluate("""()=>{const d=__aqDebug,c=d.renderer.domElement,o=[];d.renderer.setAnimationLoop(null);for(let i=0;i<30;i++){d.loopFrame(performance.now());const k=document.createElement('canvas');k.width=600;k.height=338;k.getContext('2d').drawImage(c,0,0,600,338);const r=[k.toDataURL().split(',')[1]];if(i<4){const q=document.createElement('canvas');q.width=450;q.height=340;q.getContext('2d').drawImage(c,c.width*.28,c.height*.42,450,340,0,0,450,340);r.push(q.toDataURL().split(',')[1])}o.push(r)}d.restartLoop();return o}""")
            im=lambda x:Image.open(io.BytesIO(base64.b64decode(x))).convert('RGB'); a=np.stack([np.asarray(im(f[0]).convert('L'),float) for f in fr]); p99=float(np.percentile(np.abs(a[:-2]-2*a[1:-1]+a[2:]),99)); m=float(a.mean())
            print(w,'焦散开' if cau else '焦散关','亮度均值',round(m,1),'p99',p99,'p99/亮度',round(p99/m,3),flush=True)
            if cau:
                S=Image.new('RGB',(1800,340)); [S.paste(im(fr[i][1]),(i*450,0)) for i in range(4)]; S.save(f'{out}/river-crop-{w}.jpg',quality=90)
    b.close()
