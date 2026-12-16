"""wood_visible.py base|work out.txt : 经典混养默认机位，60 s 里每 3 s 取一帧；同一帧关 / 开鱼各渲一次，主木像素里被鱼改掉的比例 = 遮挡率。
主木掩码 = 藏起 / 显示主木两帧之差（关鱼时）。另报主木最高点（世界坐标）与水面、右伸最远点"""
import sys,io,base64,json; import numpy as np; from PIL import Image
from playwright.sync_api import sync_playwright
w,out=sys.argv[1:3]
with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',headless=True,args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']); pg=b.new_page(viewport={'width':1200,'height':675}); pg.set_default_timeout(40000)
    pg.goto(f"http://127.0.0.1:{dict(base=5191,work=5190)[w]}/"); pg.wait_for_function('window.__aqReady===true'); pg.evaluate("()=>{const s=JSON.parse(localStorage['aquarium.settings']||'{}');s.qualityMode='2';s.snow=false;s.bubbles=false;localStorage['aquarium.settings']=JSON.stringify(s)}"); pg.reload(); pg.wait_for_function('window.__aqReady===true')
    pg.wait_for_timeout(3000)
    r=pg.evaluate("""async()=>{const d=__aqDebug;d.clockAt(null);d.setNight(0);d.setWeather('sunny',0);d.seed(40);await d.switchScene('reef');d.seed(40);await d.switchScene('classic');await new Promise(r=>setTimeout(r,2500));d.look([0,1.34,4.246],[0,1.05,0]);d.setBatching(false);
      d.renderer.setAnimationLoop(null);const c=d.renderer.domElement,snap=()=>{d.paused(true);d.loopFrame(performance.now());d.loopFrame(performance.now());const k=document.createElement('canvas');k.width=1200;k.height=675;k.getContext('2d').drawImage(c,0,0,1200,675);return k.toDataURL().split(',')[1]};
      const id=d.docOf().items.find(i=>/rootWood|crownWood/.test(i.type)).id,root=d.itemRoot(id),fish=v=>{for(const s of d.schools)s.group.visible=v};let top=-9,right=-9;const T=root.position.constructor,v=new T();root.traverse(o=>{if(o.isMesh&&!o.isInstancedMesh){const q=o.geometry.attributes.position;for(let i=0;i<q.count;i++){v.fromBufferAttribute(q,i).applyMatrix4(o.matrixWorld);top=Math.max(top,v.y);right=Math.max(right,v.x)}}});
      const o=[];d.fixedStep(1/60);for(let n=0;n<20;n++){d.paused(false);for(let k=0;k<180;k++)d.loopFrame(performance.now());fish(true);const a=snap();fish(false);const f=snap();root.visible=false;const g=snap();root.visible=true;fish(true);o.push([a,f,g])}return {o,top,right}}""")
    im=lambda x:np.asarray(Image.open(io.BytesIO(base64.b64decode(x))).convert('RGB'),float); occ=[]; px=0
    for a,f,g in r['o']:
        A,F,G=map(im,(a,f,g)); m=np.abs(F-G).sum(2)>36; m[560:]=False; hid=(np.abs(A-F).sum(2)>45)&m; occ.append(hid.sum()/m.sum()); px+=m.sum()/20
        if len(occ)==1: ys,xs=np.where(m); con=np.abs(F-G).sum(2)[m].mean()
    L=f"{w} 主木可见像素 {px:.0f}  鱼遮挡率 均值 {np.mean(occ):.3f} 最大 {max(occ):.3f}  与背景色差 {con:.0f}  最高点 y={r['top']:.3f}（水面 1.84） 右伸至 x={r['right']:.2f}"; print(L); open(out,'a',encoding='utf8').write(L+'\n'); b.close()
