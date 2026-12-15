"""thread.py base|work scene secs : 让每条鱼轮流去钻洞，记录穿行时鱼体上下缘到石面/砂面的最小净空"""
import sys,json
from playwright.sync_api import sync_playwright
w,scene,secs=sys.argv[1],sys.argv[2],int(sys.argv[3]); P={'base':5191,'work':5190}[w]
with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',headless=True,args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'])
    pg=b.new_page(viewport={'width':800,'height':450}); pg.goto(f'http://127.0.0.1:{P}/'); pg.wait_for_function('window.__aqReady===true',timeout=90000)
    r=pg.evaluate("""async ([id,secs])=>{const d=__aqDebug; d.clockAt(null); d.setNight(0); d.fixedStep(1/60); d.seed(40); if(d.sceneId()!==id) await d.switchScene(id); d.seed(40); d.qualityForce(6);
      const T=await import(performance.getEntriesByType('resource').map(e=>e.name).find(n=>/deps\\/three\\.js/.test(n)));
      const g=await import('/src/scene/ground.js');
      const doc=d.docOf(), roots=doc.items.filter(i=>/reefArch|bridge|liveRock/.test(i.type)).map(i=>d.itemRoot(i.id));
      const ray=new T.Raycaster(), up=new T.Vector3(0,1,0), o=new T.Vector3(), out={};
      const n=secs*60; let t=0;
      for(let k=0;k<n;k++){
        d.loopFrame(performance.now());
        for(const s of d.schools){ for(let i=0;i<s.spec.count;i++){
          const th=s.sim? s.sim.thread : s.thread; if(!th) continue; let q=th[i]; const e=out[s.spec.id]??={enter:0,pass:0,minTop:9,minBot:9,H:s.spec.H,hit:0};
          if(q && q.mode===0 && q.t>1.5 && k%600===i*60) q.t=0.01;
          if(!q) continue; const pm=q._pm??0; if(pm!==q.mode){ if(q.mode===2) e.enter++; if(pm===2&&q.mode===0) e.pass++; q._pm=q.mode; }
          if(q.mode===2 && q.at){ const p=s.pos[i], c=q.at; const along=Math.abs((p.x-c.c.x)*c.n.x+(p.z-c.c.z)*c.n.z);
            if(along<c.len){ o.copy(p); ray.set(o,up); const h=ray.intersectObjects(roots,true).filter(h=>!h.object.userData.mossShell)[0];
              const top=(h? h.distance:9)-s.spec.H/2, bot=p.y-g.groundY(p.x,p.z)-s.spec.H/2; e.minTop=Math.min(e.minTop,top); e.minBot=Math.min(e.minBot,bot); if(top<0||bot<0) e.hit++; } } } }
        if(k%30===0) await new Promise(r=>setTimeout(r,0));
      }
      return out}""",[scene,secs])
    for k,v in r.items(): print(w,scene,k,{a:(round(x,3) if isinstance(x,float) else x) for a,x in v.items()})
    b.close()
