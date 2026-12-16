"""13 景功能验证：切景往返、编辑（真实鼠标拖动 + 撤销 + 取消）、渲染审计、60 s 模拟观察"""
import json,sys
from playwright.sync_api import sync_playwright
out=sys.argv[1]; ALL='classic reef pond planted lotus stream river garden iwagumi donha yururi ashy outdoor'.split(); res=[]
with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',headless=True,args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'])
    pg=b.new_page(viewport={'width':1200,'height':675}); errs=[]
    pg.on('console',lambda m: errs.append(m.text) if m.type=='error' else None); pg.on('pageerror',lambda e: errs.append('PAGEERR '+str(e)))
    pg.goto('http://127.0.0.1:5190/'); pg.wait_for_function('window.__aqReady===true',timeout=90000)
    pg.evaluate("()=>{const d=__aqDebug;d.clockAt(null);d.setNight(0);d.fixedStep(1/60);d.seed(40)}")
    for s in ALL:
        r={'scene':s}
        r['switch']=pg.evaluate("async id=>{const d=__aqDebug;d.qualityForce(0);const o=id==='classic'?'reef':'classic';const a=[];for(const k of [id,o,id]) a.push(d.sceneId()===k?'same':await d.switchScene(k));return a}",s)
        pg.wait_for_timeout(2600)
        a=pg.evaluate("()=>{const x=__aqDebug.renderAudit();return {hits:x.hits,bad:x.badPrograms,draws:x.draws,programs:x.programs}}"); r['audit']=a
        # 编辑：挑一件主景，鼠标拖动
        ids=pg.evaluate("""()=>{const d=__aqDebug;d.editor().enter();const it=d.docOf().items;const pick=t=>it.find(i=>i.type===t);
          return [pick('fallenWood')||pick('rockLow')||pick('slate')||pick('reefArch')||pick('mossRock')||pick('rock')||pick('bush')].concat([pick('pine')]).filter(Boolean).map(i=>i.id)}""")
        pg.wait_for_timeout(1500); r['edit']=[]
        if s in('river','outdoor'): pg.screenshot(path=f'{out}/{s}-editor-after.jpg',type='jpeg',quality=88)
        for i in ids:
            q=pg.evaluate("""id=>{const d=__aqDebug,e=d.editor().debug??d.editor();e.select(id);const T=d.cameraObj.position.constructor,r=d.itemRoot(id);const p=new T(r.position.x,r.position.y+0.06,r.position.z).project(d.cameraObj);
              return {xy:[(p.x+1)/2*innerWidth,(1-p.y)/2*innerHeight],pos:r.position.toArray()}}""",i)
            before=q['pos']; x,y=q['xy']
            pg.mouse.move(x,y); pg.mouse.down(); pg.mouse.move(x+18,y+6,steps=4); pg.mouse.move(x+36,y+12,steps=4); pg.mouse.up(); pg.wait_for_timeout(120)
            g=lambda: pg.evaluate("id=>__aqDebug.itemRoot(id).position.toArray()",i)
            drag=g(); way='drag'
            if abs(drag[0]-before[0])+abs(drag[2]-before[2])<1e-3:
                way='nudge'; pg.evaluate("id=>{const e=__aqDebug.editor().debug;e.select(id);e.nudge(0.1,0.05)}",i); drag=g()
            moved=abs(drag[0]-before[0])+abs(drag[2]-before[2])
            pg.evaluate("()=>__aqDebug.editor().debug.undo()"); back=g()
            r['edit'].append({'id':i,'way':way,'moved':round(moved,3),'undoErr':round(max(abs(a-b) for a,b in zip(before,back)),5)})
        pg.evaluate("()=>{const e=__aqDebug.editor();(e.exit??e.debug.exit)(false)}"); pg.wait_for_timeout(300)
        # 60 s 模拟（固定步长直接推帧）
        r['sim']=pg.evaluate("""async()=>{const d=__aqDebug,g=await import('/src/scene/ground.js');d.qualityForce(6);let nan=0,sunk=0,out=0,n=0,minGap=9,th=0;const st=d.schools.map(()=>[]);const tb=await import('/src/scenes/tank-bounds.js');const B=tb.boundsFor(d.docOf().tank).swim;
          for(const s of d.schools) if(s.sim?.thread) for(const t of s.sim.thread) if(t) t.t=Math.min(t.t,8);
          for(let k=0;k<3600;k++){d.loopFrame(performance.now());for(let a=0;a<d.schools.length;a++){const s=d.schools[a];for(let i=0;i<s.spec.count;i++){const p=s.pos[i];n++;if(!Number.isFinite(p.x+p.y+p.z)){nan++;continue}
            const h=p.y-g.groundY(p.x,p.z);if(h<minGap)minGap=h;if(h<0)sunk++;if(Math.abs(p.x)>B.x+.2||Math.abs(p.z)>B.z+.2)out++;const m=s.sim?.thread?.[i]?.mode??0;if(st[a][i]===2&&m===0)th++;st[a][i]=m}}
            if(k%60===0)await new Promise(r=>setTimeout(r,0))}d.qualityForce(0);return {samples:n,nan,sunk,out,minGap:+minGap.toFixed(3),threads:th,obstacles:d.obstacleCount()}}""")
        r['errors']=errs[:]; errs.clear(); res.append(r); print(json.dumps(r,ensure_ascii=False))
    b.close()
json.dump(res,open(f'{out}/verify.json','w',encoding='utf8'),ensure_ascii=False,indent=1)
