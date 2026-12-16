"""checks.py：溪流水纹与实际石位、编辑与画质档联动；荷兰草缸新草根贴地 / 不越玻璃；主木轮廓在缸内"""
from playwright.sync_api import sync_playwright
import json
with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',headless=True,args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']); pg=b.new_page(viewport={'width':1200,'height':675}); pg.set_default_timeout(40000); pg.goto('http://127.0.0.1:5190/'); pg.wait_for_function('window.__aqReady===true')
    rip="()=>{let r;__aqDebug.scene().traverse(o=>{const u=o.material?.uniforms;if(u?.uRipN)r=u.uRip.value.slice(0,u.uRipN.value).map(v=>v.toArray().map(x=>+x.toFixed(2)))});return r}"
    for s in ('classic','river','lotus','outdoor','stream'):
        pg.evaluate("s=>__aqDebug.sceneId()===s||__aqDebug.switchScene(s)",s); pg.wait_for_timeout(1200); r=pg.evaluate(rip)
        print(s,'绕流石堆',len(r),*([r] if s=='stream' else []))
    print('各档石堆数',[ (pg.evaluate("q=>__aqDebug.qualityForce(q)",q),len(pg.evaluate(rip)))[1] for q in (0,2,4,6)]); pg.evaluate("()=>__aqDebug.qualityForce(0)")
    pg.evaluate("()=>{const e=__aqDebug.editor();e.enter()}"); pg.wait_for_timeout(800); n0=len(pg.evaluate(rip))
    print('编辑：原',n0); put="([x,seed])=>{const e=__aqDebug.editor().debug;e.session.commit(d=>{d.items=d.items.filter(i=>i.id!=='t-rock');d.items.push({id:'t-rock',type:'mossRock',x,z:0.1,rot:0,s:3,seed})});return __aqDebug.itemRoot('t-rock').position.toArray().map(v=>+v.toFixed(2))}"
    for seed in range(1,60):
        q=pg.evaluate(put,[0.2,seed]); a=pg.evaluate(rip)
        if len(a)>n0: break
    q2=pg.evaluate(put,[0.9,seed]); c=pg.evaluate(rip); print(' 放入高苔石 seed',seed,'位置',q,'→ 石堆',len(a),a[0],'| 移到',q2,'→',c[0]); pg.evaluate("()=>{const e=__aqDebug.editor();(e.exit??e.debug.exit)(false)}"); pg.wait_for_timeout(300); print('放弃后',len(pg.evaluate(rip)))
    for s,t in (('planted','carpet|hairgrass'),('classic','crownWood')):
        pg.evaluate("s=>__aqDebug.switchScene(s)",s); pg.wait_for_timeout(1200)
        print(s,pg.evaluate("""async t=>{const d=__aqDebug,g=await import('/src/scene/ground.js'),R=new RegExp(t);let mx=0,mz=0,gap=-9,sunk=9,n=0,top=-9;const T=d.cameraObj.position.constructor,v=new T(),M=d.cameraObj.matrixWorld.constructor,m=new M();
          for(const i of d.docOf().items){if(!R.test(i.type))continue;const r=d.itemRoot(i.id);r.updateMatrixWorld(true);r.traverse(o=>{if(!o.isMesh)return;if(o.isInstancedMesh){if(!o.userData.plant)return;for(let k=0;k<o.count;k++){o.getMatrixAt(k,m);m.premultiply(o.matrixWorld);v.setFromMatrixPosition(m);if(i.x>1.5){n++;const h=v.y-g.groundY(v.x,v.z);gap=Math.max(gap,h);sunk=Math.min(sunk,h)}mx=Math.max(mx,Math.abs(v.x));mz=Math.max(mz,Math.abs(v.z))}}else{const q=o.geometry.attributes.position;for(let k=0;k<q.count;k++){v.fromBufferAttribute(q,k).applyMatrix4(o.matrixWorld);mx=Math.max(mx,Math.abs(v.x));mz=Math.max(mz,Math.abs(v.z));top=Math.max(top,v.y)}}})}
          return {最大x:+mx.toFixed(3),最大z:+mz.toFixed(3),玻璃内壁:[2.265,0.865],右侧草株:n,根离地最高:+gap.toFixed(3),根入土最深:+sunk.toFixed(3),硬景最高:+top.toFixed(3)}}""",t))
    # 经典混养：板岩与主木各移动一步再撤销，位置应逐值复原
    print('撤销误差',pg.evaluate("""()=>{const d=__aqDebug,E=d.editor();E.enter();const e=E.debug,o={};for(const id of ['classic-1','classic-0']){const p=()=>d.itemRoot(id).position.toArray(),a=p();e.select(id);e.nudge(0.1,0.05);const m=p();e.undo();const b=p();o[id]={移动:+Math.hypot(m[0]-a[0],m[2]-a[2]).toFixed(3),误差:Math.max(...a.map((v,i)=>Math.abs(v-b[i])))}}(E.exit??e.exit)(false);return o}"""))
    b.close()
