"""同一浏览器的独立 WebGL 基线页。旧版由收件口的小服务器直接从本地工作树提供；不用 page.route，那样每个请求都要绕自动化框架一圈，大块回传还会失败。"""
import mimetypes
from urllib.parse import urlsplit, unquote, urlencode
from driver import ROOT, Sink


def local(url):
    path = unquote(urlsplit(url).path).lstrip('/')
    if not path:
        html = (ROOT/'index.html').read_text(encoding='utf8')
        html = html.replace('https://cdn.jsdelivr.net/npm/three@0.187.0/', '/node_modules/three/')
        html = html.replace('<script type="module" src="./src/main.js"></script>',
                            '<script type="module">import {seedRandom} from "./src/systems/random.js";'
                            'const id=new URLSearchParams(location.search).get("scene");'
                            'const {createSceneStore}=await import("./src/scenes/scene-store.js");'
                            'createSceneStore().activate(id);'
                            'seedRandom(40);await import("./src/main.js")</script>')
        return 'text/html; charset=utf-8', html.encode()
    if path=='desktop/tools/flicker-fish.js':
        return 'text/javascript', (ROOT/path).read_bytes()
    if path.startswith('desktop/public/assets/models/fish_'):
        p = (ROOT/path).resolve()
        if (p.parent.parent==ROOT/'desktop/public/assets/models' and p.parent.name.startswith('fish_')
                and p.name in ('alb.webp',p.parent.name+'.gltf',p.parent.name+'.bin') and p.is_file()):
            return mimetypes.guess_type(p.name)[0] or 'application/octet-stream',p.read_bytes()
        return None
    for base in [ROOT/'src',ROOT/'node_modules/three',ROOT/'public']:
        p = ((base if base.name=='public' else ROOT)/path).resolve()
        if p.is_relative_to(base) and p.is_file():
            return 'text/javascript' if p.suffix=='.js' else mimetypes.guess_type(p.name)[0] or 'application/octet-stream', p.read_bytes()
    return None


def baseline(r, browser):
    pg = browser.new_page(viewport=dict(width=r.w,height=r.h))
    pg.on('pageerror', lambda e:r.errors.append(str(e)))
    pg.on('console', lambda m:r.errors.append(m.text[:800]) if m.type=='error' and '404' not in m.text else None)
    pg.add_init_script("""
    localStorage['aquarium.settings']=JSON.stringify({qualityMode:'0'});
    Object.defineProperty(window,'__aqDebug',{set(d){
        d.renderer.setAnimationLoop(null);window.base=d;
    }});
    """)
    Sink.page = staticmethod(local)
    pg.goto(f'{Sink.open()}/?{urlencode(dict(scene=r.args.scene))}')
    pg.wait_for_function('window.base',timeout=60000)
    pg.add_style_tag(content='body>*:not(#app){display:none!important}')
    roster = r.ev('__dt.fish.schools.map(({spec:s,pos})=>({id:s.id,model:s.legacy?null:s.model,count:pos.length,L:s.L}))') if getattr(r.args,'match_fish',False) else None
    info = pg.evaluate("""async ([scene,roster])=>{
      const d=base;
      if(d.sceneId()!==scene) throw Error('WebGL 场景不匹配 '+d.sceneId());
      // 只在回放页接管主相机。交互缩放上限会把睡莲和小河的远景拉回 15，破坏逐帧对齐。
      const {OrbitControls}=await import('three/addons/controls/OrbitControls.js');
      const update=OrbitControls.prototype.update;
      OrbitControls.prototype.update=function(...args){
        if(this.object===d.cameraObj){
          this.maxDistance=Infinity;
          OrbitControls.prototype.update=update;
        }
        return update.apply(this,args);
      };
      d.clockAt(null);d.setNight(0);d.setWeather('sunny',0);d.seed(40);d.fixedStep(1/60);
      const {U}=await import('/src/uniforms.js');U.time.value=20+1/60;
      // 用桌面版同一帧的鱼体矩阵和步态覆盖旧版实例，旧版独有的鱼隐藏。
      for(const s of d.schools) s.update=()=>{};
      const schools=roster ? await (await import('/desktop/tools/flicker-fish.js')).matchedSchools(d.schools,roster) : d.schools;
      const obj=d.cameraObj.clone();
      // 鱼类 Phase 4 换下的鱼由旧版同缸原来那种鱼替身（宝莲灯 ← 旧版经典混养的 24 条霓虹灯），按桌面版的位置和步态摆：基线回到换鱼前的口径（T6.2 原来就是两边都有这一群）
      const STAND=roster?{}:{cardinal:'tetra'},has=id=>schools.some(s=>s.spec.id===id);
      const standins=window.standins={},lacks=window.lacks=new Set();window.replay=([c,raw,t])=>{
        const fish={...raw};
        for(const [k,v] of Object.entries(STAND)) if(fish[k]&&!has(k)&&has(v)&&!fish[v]){ fish[v]=fish[k];standins[k]=v; }
        for(const id of Object.keys(raw)) if(!has(id)&&!(STAND[id]&&fish[STAND[id]]===raw[id])) lacks.add(id);              // 其余换过的鱼旧版没有模型：记录内容差异，不能用跨渲染器的分数单独判断回归
        if(roster && (lacks.size || roster.some(s=>fish[s.id]?.length!==s.count))) throw Error('回放鱼单与桌面不符');
        for(const s of schools){
          const data=fish[s.spec.id],p=s.photo;
          s.group.visible=!!data;
          if(!data) continue;
          if(!p||p.capacity<data.length) throw Error('无法回放 '+s.spec.id);
          p.setCount(data.length);
          data.forEach((a,i)=>{
            obj.position.fromArray(a);obj.scale.setScalar(a[3]);obj.quaternion.fromArray(a,4);obj.updateMatrix();
            p.setMatrix(i,obj.matrix);p.swimAttr.array.set(a.slice(8,12),4*i);p.finAttr.array.set(a.slice(12,16),4*i);
          });p.flush();
        }
        d.look(c.pos,c.tgt);d.cameraObj.fov=c.fov;d.cameraObj.updateProjectionMatrix();
        d.loopFrame();
        const dt=Math.abs(t-d.time()),dist=d.cameraObj.position.distanceTo({x:c.pos[0],y:c.pos[1],z:c.pos[2]});
        if(dt>1e-6||dist>1e-5) throw Error(`旧版步长或机位不符，时间差 ${dt}，位置差 ${dist}`);
      };
      // 成批回放：旧版按 1.5 倍超采样画，这里缩到 1080p（与浏览器上屏的缩放只差个别像素的末位），灰度换算与 PIL 的 convert('L') 相同
      const send=async(url,L)=>{for(let k=0;;k++)try{await fetch(url,{method:'POST',body:new Blob([L])});return}catch(e){if(k===5)throw e;globalThis.gc?.();await new Promise(r=>setTimeout(r,60*(k+1)))}};
      const W=innerWidth,H=innerHeight,small=new OffscreenCanvas(W,H),x2=small.getContext('2d',{alpha:false});x2.imageSmoothingQuality='medium';
      window.replayAll=async(list,tag)=>{
        const up=[];
        for(const [c,fish,t,i] of list){
          replay([c,fish,t]);
          if(i<0) continue;
          x2.drawImage(d.renderer.domElement,0,0,W,H);
          const u=new Uint32Array(x2.getImageData(0,0,W,H).data.buffer),L=new Uint8Array(W*H);
          for(let k=0;k<L.length;k++){const v=u[k];L[k]=((v&255)*19595+(v>>>8&255)*38470+(v>>>16&255)*7471+32768)>>>16;}
          up.push(send(`${__sink}/${tag}-${i}`,L));
          if(up.length>5) await up.shift();
          if(i%40===0) globalThis.gc?.();
        }
        await Promise.all(up);
      };
      return {scene:d.sceneId(),quality:d.quality(),size:d.sceneRT(),roster};
    }""", [r.args.scene,roster])
    r.meta['baseline'] = info
    r.save()
    return pg
