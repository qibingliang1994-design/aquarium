"""orbit.py <输出.txt>：慢速绕拍的闪烁。每帧转 0.05°，木材像素（藏起 / 显示沉木之差）上统计相邻三帧的二阶差 |a-2b+c|：
平移带来的变化是一阶的，跳线、噪点才会在二阶差里冒出来。base=5191 改前，work=5190 当前；L0 / L4 / L6"""
import sys,io,base64,math; import numpy as np; from PIL import Image
from playwright.sync_api import sync_playwright
CAM={'classic':([0.5,1.3,2],[-0.7,0.55,0]),'ashy':([0.3,1.25,1.65],[.7,.65,-.04]),'yururi':([-1,1.12,1.25],[-1.2,.73,0]),'river':([-1,3,1.1],[-1.5,1.55,-1.12])}
L=[]
with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',headless=True,args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'])
    for w,port in (('base',5191),('work',5190)):
        pg=b.new_context(viewport={'width':1200,'height':675}).new_page(); pg.set_default_timeout(60000); pg.goto(f'http://127.0.0.1:{port}/'); pg.wait_for_function('window.__aqReady===true')
        pg.evaluate("()=>{const s=JSON.parse(localStorage['aquarium.settings']||'{}');s.qualityMode='0';s.snow=false;s.bubbles=false;localStorage['aquarium.settings']=JSON.stringify(s)}"); pg.reload(); pg.wait_for_function('window.__aqReady===true')
        for s,(c,t) in CAM.items():
            pg.evaluate("async s=>{const d=__aqDebug;d.clockAt(null);d.setNight(0);d.setWeather('sunny',0);d.seed(40);d.fixedStep(1/60);d.paused(false);d.restartLoop();if(d.sceneId()!==s)await d.switchScene(s)}",s); pg.wait_for_timeout(2500)
            for q in (0,4,6):
                r=pg.evaluate("""([c,t,q])=>{const d=__aqDebug;d.renderer.setAnimationLoop(null);d.qualityForce(q);d.paused(true);d.setBatching(false);for(const s of d.schools)s.group.visible=false;
                  const k=document.createElement('canvas');k.width=1200;k.height=675;const x=k.getContext('2d'),snap=()=>{x.drawImage(d.renderer.domElement,0,0,1200,675);return k.toDataURL().split(',')[1]};
                  const at=i=>{const a=i*0.05*Math.PI/180,dx=c[0]-t[0],dz=c[2]-t[2];d.look([t[0]+dx*Math.cos(a)-dz*Math.sin(a),c[1],t[2]+dx*Math.sin(a)+dz*Math.cos(a)],t);d.loopFrame(performance.now())};
                  d.dof(false);d.fixedStep(1e-8);for(let i=0;i<8;i++)at(0);const o=[];for(let i=0;i<14;i++){at(i);o.push(snap())}
                  const ws=d.docOf().items.filter(i=>/Wood$/.test(i.type)).map(i=>d.itemRoot(i.id));for(const w of ws)w.visible=false;at(13);at(13);o.push(snap());for(const w of ws)w.visible=true;for(const s of d.schools)s.group.visible=true;d.dof(true);d.setBatching(true);return o}""",[c,t,q])
                im=[np.asarray(Image.open(io.BytesIO(base64.b64decode(x))).convert('L'),float) for x in r]
                m=np.abs(im[13]-im[14])>12; dd=np.concatenate([np.abs(im[i]-2*im[i+1]+im[i+2])[m] for i in range(12)])
                l=f"{s:8s} {w} L{q} 木材像素 {m.sum():7d}  二阶差 均值 {dd.mean():.2f}  P99 {np.percentile(dd,99):.1f}  >40 的比例 {(dd>40).mean()*100:.2f}%"; print(l,flush=True); L.append(l)
    b.close()
open(sys.argv[1],'w',encoding='utf8').write('\n'.join(L)+'\n')
