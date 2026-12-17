"""contact.py <输出.txt> <截图目录>：① 60 s 里鱼心离沉木表面顶点小于 3.5 cm（世界 0.035）的比例，改前 / 当前；② 倒木挪动后湿痕是否跟着水线；③ 夜景与 L6"""
import sys,pathlib
from playwright.sync_api import sync_playwright
out=pathlib.Path(sys.argv[2]); L=[]
with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',headless=True,args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'])
    for w,port in (('base',5191),('work',5190)):
        pg=b.new_context(viewport={'width':1200,'height':675}).new_page(); pg.set_default_timeout(90000); pg.goto(f'http://127.0.0.1:{port}/'); pg.wait_for_function('window.__aqReady===true')
        for s in ('classic','river','yururi','ashy'):
            r=pg.evaluate("""async s=>{const d=__aqDebug;d.clockAt(null);d.setNight(0);d.fixedStep(1/60);d.seed(40);if(d.sceneId()!==s)await d.switchScene(s);d.seed(40);d.qualityForce(6);
              const C=.07,g=new Map(),T=d.cameraObj.position.constructor,v=new T(),key=(a,b,c)=>a*73856093^b*19349663^c*83492791;
              for(const i of d.docOf().items){if(!/Wood$/.test(i.type))continue;const r=d.itemRoot(i.id);r.updateMatrixWorld(true);r.traverse(o=>{if(!o.isMesh||o.isInstancedMesh)return;const q=o.geometry.attributes.position;for(let k=0;k<q.count;k++){v.fromBufferAttribute(q,k).applyMatrix4(o.matrixWorld);const h=key(Math.floor(v.x/C),Math.floor(v.y/C),Math.floor(v.z/C));(g.get(h)??g.set(h,[]).get(h)).push(v.x,v.y,v.z)}})}
              let n=0,hit=0;for(let k=0;k<3600;k++){d.loopFrame(performance.now());if(k%3===0)for(const sc of d.schools)for(let i=0;i<sc.spec.count;i++){const p=sc.pos[i];n++;const X=Math.floor(p.x/C),Y=Math.floor(p.y/C),Z=Math.floor(p.z/C);let m=9;for(let a=-1;a<2;a++)for(let b=-1;b<2;b++)for(let c=-1;c<2;c++){const l=g.get(key(X+a,Y+b,Z+c));if(l)for(let t=0;t<l.length;t+=3)m=Math.min(m,(l[t]-p.x)**2+(l[t+1]-p.y)**2+(l[t+2]-p.z)**2)}if(m<.035**2)hit++}if(k%90===0)await new Promise(r=>setTimeout(r,0))}
              d.qualityForce(0);return [n,hit]}""",s)
            l=f"{s:8s} {w} 样本 {r[0]} 贴近木面 {r[1]}（{r[1]/r[0]*100:.2f}%）"; print(l,flush=True); L.append(l)
    open(sys.argv[1],'w',encoding='utf8').write('\n'.join(L)+'\n')
    HIDE='#hud,#dock,#care,#hint,#toast{display:none!important}'
    pg.add_style_tag(content=HIDE)
    shot=lambda n:(pg.wait_for_timeout(1500),pg.screenshot(path=str(out/n),type='jpeg',quality=90))
    look="([p,t])=>{const d=__aqDebug;d.look(p,t);d.cameraObj.fov=45;d.cameraObj.updateProjectionMatrix();d.dof(false)}"
    pg.evaluate("()=>__aqDebug.restartLoop()"); pg.evaluate("()=>__aqDebug.switchScene('river')"); pg.wait_for_timeout(1500)
    pg.evaluate(look,[[-1,3,1.1],[-1.5,1.55,-1.12]]); shot('wet-原位.jpg')
    print(pg.evaluate("()=>{const d=__aqDebug,E=d.editor();E.enter();const e=E.debug;e.select('river-0');const a=d.itemRoot('river-0').position.toArray();for(let i=0;i<4;i++)e.nudge(0.1,0.1);return [a,d.itemRoot('river-0').position.toArray()]}")); pg.evaluate(look,[[-0.6,3,1.5],[-1.1,1.55,-0.72]]); shot('wet-移动后.jpg')
    pg.evaluate("()=>{const e=__aqDebug.editor();(e.exit??e.debug.exit)(false)}")
    for s,v in (('classic',[[0.5,1.3,2],[-0.7,0.55,0]]),('ashy',[[0.3,1.25,1.65],[.7,.65,-.04]])):
        pg.evaluate("s=>__aqDebug.switchScene(s)",s); pg.wait_for_timeout(1500)
        pg.evaluate("()=>__aqDebug.setNight(1)"); pg.evaluate(look,v); shot(f'{s}-夜.jpg'); pg.evaluate("()=>{__aqDebug.setNight(0);__aqDebug.qualityForce(6)}"); shot(f'{s}-L6.jpg'); pg.evaluate("()=>__aqDebug.qualityForce(0)")
    b.close()
