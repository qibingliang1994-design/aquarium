"""对照两个入口的生产构建。每次使用全新 Chrome 配置。截图、交互、诊断与性能分开运行。
python -X utf8 desktop/tools/experience.py <含 web、desktop 两份构建的目录> shots|perf|exercise|faults|profile|covers|context --app web|desktop
"""
import argparse
import base64
from datetime import datetime, timezone
import hashlib
from pathlib import Path
import statistics
import sys
import threading

import psutil
from playwright.sync_api import sync_playwright
from check import serve
from driver import Browser, FLAGS, fingerprint, write
from perf import metrics
import quiet
from slot import hold

UNLOCK = ['--disable-gpu-vsync', '--disable-frame-rate-limit']
# 两个入口都等到 GPU 完成第一帧。只在首帧插入一次栅栏，帧率测量期不读回。
INIT = """desktop=>{
  performance.setResourceTimingBufferSize(2000);
  if(!desktop) localStorage.setItem('aquarium.settings',JSON.stringify({qualityMode:'0'}));
  let ready;
  Object.defineProperty(window, desktop?'__dtReady':'__aqReady',{configurable:true,get:()=>ready,set:v=>{
    ready=v; window.readyMs=performance.now();
    const done=()=>{window.firstMs=performance.now()};
    if(desktop){
      const d=__dt, draw=d.pipe.render;
      d.pipe.render=function(...a){d.pipe.render=draw; draw.apply(this,a);d.renderer.backend.device.queue.onSubmittedWorkDone().then(done)};
    }else{
      const g=__aqDebug.renderer.getContext(), f=g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE,0);
      g.flush();
      function check(){const s=g.clientWaitSync(f,0,0);
        if(s===g.TIMEOUT_EXPIRED) return setTimeout(check,0);
        if(s===g.WAIT_FAILED) throw Error('首帧同步失败');
        g.deleteSync(f); done();
      }
      check();
    }
  }});
}"""

SAMPLE = """n=>new Promise(resolve=>{
  const pipe=window.__dt?.pipe ?? __aqDebug.composer, draw=pipe.render, t=[];
  pipe.render=function(...a){
    draw.apply(this,a); t.push(performance.now());
    if(t.length===n+1){pipe.render=draw; resolve(t.slice(1).map((v,i)=>v-t[i]));}
  };
})"""

def private_bytes():
    """仅本次 Playwright 子进程里的 Chrome，Windows 私有提交量，不含独立显存。"""
    sizes = {}
    for p in psutil.Process().children(recursive=True):
        try:
            if p.name().lower()=='chrome.exe':
                sizes[p.pid] = p.memory_info().private
        except psutil.NoSuchProcess:
            pass
    if not sizes:
        raise RuntimeError('没有找到本次测试的 Chrome')
    return sizes


def sample(pg, row):
    pg.wait_for_timeout(5500)  # 开场运镜、缩略图及自动收起完成
    times = pg.evaluate(SAMPLE, 360)
    row.update(frame=metrics(times), fps=1000/statistics.mean(times))
    row['processes'] = [private_bytes() for _ in range(3)]
    row['privateBytes'] = statistics.median(sum(p.values()) for p in row['processes'])
    cdp = pg.context.new_cdp_session(pg)
    cdp.send('HeapProfiler.collectGarbage')
    row['heap'] = cdp.send('Runtime.getHeapUsage')
    row['resources'] = pg.evaluate("""()=>performance.getEntriesByType('resource').map(r=>({
      url:new URL(r.name).pathname, bytes:r.encodedBodySize, start:r.startTime, end:r.responseEnd
    }))""")


def shots(pg, desktop, out):
    pg.wait_for_load_state('networkidle')
    def snap(name):
        if desktop:
            pg.evaluate('__dt.step(48)')
        pg.wait_for_timeout(650)
        pg.screenshot(path=out/f'{name}.png')
    pg.mouse.move(32,100)
    if desktop:
        snap('home')
        pg.get_by_role('button', name='换缸', exact=True).click()
        snap('scenes')
        pg.keyboard.press('Escape')
        pg.get_by_role('button', name='灯光', exact=True).click()
        snap('light')
        pg.keyboard.press('Escape')
        pg.get_by_role('button', name='编辑', exact=True).click()
        snap('edit')
    else:
        pg.wait_for_function('window.snapReady')
        pg.mouse.move(42,100)
        snap('home')
        pg.locator('#bSettings').click()
        snap('settings')
        pg.keyboard.press('Escape')
        pg.locator('#bScenes').click()
        snap('scenes')
        pg.keyboard.press('Escape')
        pg.locator('#bGuide').click()
        pg.wait_for_function('__aqDebug.modelStatus().every(s=>s.loaded||s.error)')
        snap('guide')
        pg.keyboard.press('Escape')
        pg.locator('#bEdit').click()
        pg.evaluate('()=>{for(let i=0;i<48;i++) __aqDebug.loopFrame(performance.now())}')
        snap('edit')


def covers(pg, out):
    """在空白存档中逐个打开原始预设，导出程序自己拍下的 320×180 封面。"""
    pg.evaluate('__aqDebug.drift(false)')
    for scene in pg.evaluate('__aqDebug.scenes().map(s=>s.id)'):
        if scene != pg.evaluate('__aqDebug.sceneId()'):
            if pg.evaluate('id=>__aqDebug.switchScene(id)', scene) != 'switched':
                raise RuntimeError(f'换景失败 {scene}')
        pg.wait_for_function("id=>JSON.parse(localStorage.getItem('aquarium.thumbs'))?.[id]", arg=scene)
        url = pg.evaluate("id=>JSON.parse(localStorage.getItem('aquarium.thumbs'))[id]", scene)
        (out/f'{scene}.jpg').write_bytes(base64.b64decode(url.split(',')[1], validate=True))
        print(scene, flush=True)


def exercise(pg, desktop, row, out, offline):
    """用真实页面验交互、短屏和反复开合。与计时、定步长取图相互独立。"""
    checks = row['checks'] = {}
    def check(label, ok):
        checks[label] = bool(ok)
        if not ok:
            row['errors'].append(label)
    def click(sel):
        pg.locator(sel).click()
    def escape():
        pg.keyboard.press('Escape')
    def bounds(sel):
        return pg.eval_on_selector_all(sel, """els=>els.filter(e=>e.getClientRects().length).flatMap(e=>{
          const r=e.getBoundingClientRect();
          return r.left<-.5||r.top<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5||
              r.width<1||r.height<1?[e.textContent]:[];
        })""")
    def state():
        cdp.send('HeapProfiler.collectGarbage')
        return dict(heap=cdp.send('Runtime.getHeapUsage'), dom=cdp.send('Memory.getDOMCounters'),
                    gpu=pg.evaluate("""()=>window.__dt ? {...__dt.renderer.info.memory} : __aqDebug.perf()"""))
    cdp = pg.context.new_cdp_session(pg)
    if not desktop:
        # 全新配置里只打开一次默认缸。先断网验证，避免访问其他水景补齐缓存后再测。
        pg.wait_for_function('!!navigator.serviceWorker.controller', timeout=60000)
        row['cache'] = pg.evaluate("""async()=>{const c=await caches.open((await caches.keys()).find(n=>n.startsWith('aquarium:')));
          return (await c.keys()).map(r=>new URL(r.url).pathname)}""")
        offline.set()
        resources = row['offline'] = []
        def track(response):
            resources.append(dict(url=response.url, sw=response.from_service_worker, status=response.status))
        pg.on('response', track)
        try:
            pg.reload(wait_until='commit')
            pg.wait_for_function('window.firstMs&&__aqDebug.glbLoaded().length===19', timeout=60000)
            check('首次安装断网重载', pg.evaluate("!!navigator.serviceWorker.controller") and
                  all(any(r['sw'] and r['status']==200 and r['url'].endswith(ext) for r in resources)
                      for ext in ('.js','.css','.glb')))
            pg.wait_for_timeout(600)
            pg.screenshot(path=out/'offline.png')
            click('#bScenes')
            pg.wait_for_function("[...document.querySelectorAll('.scene-thumb img')].every(i=>i.complete)")
            check('断网可看全部预设封面', pg.evaluate("""()=>{
              const imgs=[...document.querySelectorAll('.scene-thumb img')];
              return imgs.length===__aqDebug.scenes().length && imgs.every(i=>i.naturalWidth===320&&i.naturalHeight===180);
            }"""))
            click('#scenesClose')  # 鼠标收起后观察静置，键盘关闭会保留可见焦点
        finally:
            pg.remove_listener('response', track)
            offline.clear()
    pg.wait_for_load_state('networkidle')
    pg.mouse.move(5,10)
    pg.wait_for_timeout(5500)
    check('静置收起', pg.evaluate("!__dt.ui.stage.shown" if desktop else "getComputedStyle(document.querySelector('#dock')).opacity==='0'"))
    pg.mouse.move(23,105)
    pg.wait_for_timeout(600)
    sizes = [(480,320),(640,360),(800,450),(1280,720),(1920,1080)] if desktop else [(320,480),(390,844),(667,375),(800,450),(1280,720)]
    for w,h in sizes:
        pg.set_viewport_size(dict(width=w,height=h))
        pg.mouse.move(w//4,h//4)
        pg.wait_for_timeout(400)
        sel = '.rail button' if desktop else '#dock button, #bScenes, #care'
        check(f'{w}×{h} 工具栏完整', not bounds(sel))
        if desktop:
            more = pg.get_by_role('button', name='灯光', exact=True)
            more.focus()
            pg.keyboard.press('Enter')
            pg.wait_for_timeout(500)
            check(f'{w}×{h} 灯光焦点', pg.evaluate("document.activeElement.closest('.light')!=null"))
            check(f'{w}×{h} 灯光未裁切', not bounds('.light'))
            escape()
            check(f'{w}×{h} 关闭还焦', more.evaluate('el=>document.activeElement===el'))
        else:
            pg.locator('#bSettings').focus()
            pg.keyboard.press('Enter')
            pg.wait_for_timeout(250)
            check(f'{w}×{h} 设置焦点', pg.evaluate("document.activeElement.getAttribute('role')==='tab'"))
            check(f'{w}×{h} 设置未裁切', not bounds('#settingsPop'))
            escape()
            check(f'{w}×{h} 关闭还焦', pg.evaluate("document.activeElement.id==='bSettings'"))
            if w==320:
                click('#bEdit')
                click('.pal-item[data-type=rock]')
                click('#edCancel')
                check('二次确认可见', not bounds('#edBar button') and pg.locator('#edCancel').is_visible())
                click('#edCancel')
    if desktop:
        check('空闲距离场线程已释放', len(pg.workers)==0)
        def press(name):
            pg.get_by_role('button', name=name, exact=True).click()
        press('换缸')
        check('13 个水景可选', pg.locator('button[data-scene]').count()==13)
        escape()
        press('逗鱼')
        check('逗鱼', pg.evaluate('__dt.lure.on'))
        escape()
        check('结束逗鱼', pg.evaluate('!__dt.lure.on'))
        press('喂食')
        check('喂食', pg.evaluate('__dt.feed.pellets.length>0'))
        for name in ['黄昏','夜灯','日光']:
            press(name)
            check(name, pg.get_by_role('button',name=name,exact=True).get_attribute('aria-pressed')=='true')
        press('编辑')
        check('进入编辑', pg.evaluate('__dt.ui.editor.on'))
        press('放弃')
        check('退出编辑', pg.evaluate('!__dt.ui.editor.on'))
    else:
        pg.wait_for_function('__aqDebug.glbLoaded().length===19')
        before = pg.evaluate("performance.getEntriesByType('resource').filter(r=>r.name.endsWith('.glb')).length")
        click('#bGuide')
        pg.wait_for_function('__aqDebug.modelStatus().every(s=>s.loaded||s.error)')
        row['models'] = pg.evaluate('__aqDebug.modelStatus()')
        check('19 张模型预览', len(row['models'])==19 and all(m['loaded'] for m in row['models']))
        check('预览未重复请求模型', pg.evaluate("performance.getEntriesByType('resource').filter(r=>r.name.endsWith('.glb')).length")==before)
        check('预览分辨率匹配卡片', pg.evaluate("Array.from(document.querySelectorAll('.species-preview')).every(c=>c.width===c.clientWidth&&c.height===c.clientHeight)"))
        row['previewBounds'] = pg.eval_on_selector_all('.species-preview', """els=>els.map(c=>{
          const w=c.width,h=c.height,a=c.getContext('2d').getImageData(0,0,w,h).data;
          let left=w,top=h,right=-1,bottom=-1;
          for(let y=0;y<h;y++)for(let x=0;x<w;x++) if(a[4*(y*w+x)+3]>128){
            left=Math.min(left,x); top=Math.min(top,y); right=Math.max(right,x); bottom=Math.max(bottom,y);
          }
          return {id:c.dataset.species,padding:[left,top,w-1-right,h-1-bottom],visible:right>=0};
        })""")
        check('每种鱼都有可见预览，四边无裁切', all(t['visible'] and min(t['padding'])>0 for t in row['previewBounds']))
        escape()
        click('#bPause')
        check('暂停', pg.evaluate('__aqDebug.paused()'))
        click('#bPause')
        click('#bFeed')
        check('恢复并喂食', pg.evaluate('!__aqDebug.paused()&&__aqDebug.pelletCount()>0'))
        click('#bPlay')
        check('逗鱼', pg.evaluate('__aqDebug.playState().on'))
        click('#bPlay')
        click('#bPhoto')
        check('拍照模式', pg.locator('#photoTip').is_visible() and not pg.locator('#dock').is_visible())
        escape()
        saved = pg.evaluate('JSON.stringify(__aqDebug.docOf())')
        click('#bEdit')
        click('.pal-item[data-type=rock]')
        click('#edUndo')
        click('#edRedo')
        click('#edCancel')
        click('#edCancel')
        check('撤销重做后放弃，文档完整', pg.evaluate('JSON.stringify(__aqDebug.docOf())')==saved)
        click('#bSettings')
        for mode in ['rain','snow','fog','sunny']:
            click(f'#setWeather [data-v="{mode}"]')
            check('天气 '+mode, pg.evaluate('__aqDebug.weather().weatherMode')==mode)
        escape()
    # 打开过的面板都预热一次，再看连续操作后存活的对象数。
    row['memory'] = [state()]
    for _ in range(2):
        pg.evaluate("""desktop=>{
          const click=el=>el.click(), esc=()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
          const rail=document.querySelector('.rail');
          for(let i=0;i<50;i++){
            if(desktop){
              click(rail.querySelector('[aria-label="换缸"]'));esc();
              click(Array.from(rail.querySelectorAll('button')).find(b=>b.textContent==='灯光'));esc();
            }else{
              click(document.getElementById('bSettings'));esc();
              click(document.getElementById('bGuide'));esc();
            }
          }
        }""", desktop)
        pg.wait_for_timeout(1200)
        row['memory'].append(state())
    check('200 次面板开合后全部收起', pg.evaluate("!__dt.ui.panel.open && document.querySelector('.tanks').hidden" if desktop else
        "document.getElementById('settingsPop').hidden && document.getElementById('encyclopedia').hidden"))
    # 独立于上面的事件连击，真正等到面板在不同尺寸完成绘制。
    row['resizes'] = []
    for i,(w,h) in enumerate(([(800,450),(1920,1080)] if desktop else [(390,844),(1280,720)])*2):
        if desktop:
            press('灯光')
            start = pg.evaluate('__dt.clock.t')
        else:
            click('#bGuide')
        pg.set_viewport_size(dict(width=w,height=h))
        if desktop:
            pg.wait_for_timeout(500)
            visible = pg.evaluate('t=>__dt.ui.panel.open && __dt.clock.t>t', start) and not bounds('.light')
        else:
            pg.wait_for_function("""[...document.querySelectorAll('.species-preview')].every(
                c=>c.clientWidth>0&&c.width===c.clientWidth&&c.height===c.clientHeight)""")
            visible = pg.evaluate("""[...document.querySelectorAll('.species-preview')].filter(c=>
              c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v>0)).length===19""")
        check(f'开关并重绘面板 {i+1} {w}×{h}', visible)
        escape()
        pg.wait_for_timeout(400)
        row['resizes'].append(state())
    if desktop:
        check('开合后没有后台线程', not pg.workers)
        return
    ids = pg.evaluate('__aqDebug.scenes().map(s=>s.id)')
    check('拒绝不存在的水景', pg.evaluate("__aqDebug.switchScene('missing-scene')")== 'missing')
    row['switches'] = []
    for _ in range(2):
        for scene in ids[1:]+ids[:1]:
            result = pg.evaluate("""id=>Promise.all([__aqDebug.switchScene(id),__aqDebug.switchScene(id)])""",scene)
            pg.wait_for_timeout(180)
            audit = pg.evaluate('__aqDebug.renderAudit()')
            check('切缸 '+scene+' '+str(len(row['switches'])), result==['switched','busy'] and not audit['hits'] and not audit['badPrograms'])
            row['switches'].append(dict(scene=scene,result=result,audit=audit,**pg.evaluate('__aqDebug.perf()')))
        row['memory'].append(state())
    # 列表最后还有一张新建卡，按场景 ID 核对增删和持久化。
    pg.reload(wait_until='commit')
    pg.wait_for_function('!!window.firstMs',timeout=60000)
    click('#bScenes')
    def menu(index, label):
        pg.locator('.scene-card:not(.scene-new) .more').nth(index).click()
        pg.get_by_role('menuitem', name=label, exact=True).click()
    def saved_ids():
        return pg.evaluate("JSON.parse(localStorage['aquarium.scenes']).scenes.map(o=>o.id)")
    # 焦点先滚动，scroll 事件后到，菜单应保留。菜单已打开后真正滚动仍须关闭。
    pg.evaluate("""()=>{
      document.getElementById('scenesCard').scrollTop=16;
      document.querySelector('.scene-card.active .more').click();
    }""")
    pg.wait_for_timeout(300)
    check('焦点滚动不误关菜单',pg.locator('.scene-menu').is_visible())
    pg.locator('#scenesCard').evaluate('e=>e.scrollTop=0')
    pg.wait_for_timeout(300)
    check('打开后滚动仍关闭菜单',pg.locator('.scene-menu').count()==0)
    menu(0,'复制')
    copied = saved_ids()
    check('独立副本', len(copied)==len(ids)+1 and copied[1] not in ids and copied[:1]+copied[2:]==ids)
    menu(1,'改名')
    field = pg.locator('.scene-name input')
    field.fill('新水景副本')
    field.press('Enter')
    check('只改副本名称', saved_ids()==copied and pg.evaluate("__aqDebug.scenes()[1].name==='新水景副本'"))
    menu(1,'删除')
    click('.scene-confirm .danger')
    check('确认后只删副本',saved_ids()==ids)
    original = pg.evaluate('__aqDebug.docOf().items.length')
    pg.locator('.scene-new button').first.click()
    pg.wait_for_function('__aqDebug.editor().active')
    check('新缸只有气石且没有鱼',pg.evaluate("""()=>{
      const {items,fish}=__aqDebug.docOf();
      return items.length===1&&items[0].type==='airstone'&&Object.values(fish).every(n=>n===0);
    }"""))
    click('#edCancel')
    pg.wait_for_function("__aqDebug.sceneId()==='classic'&&!__aqDebug.editor().active")
    check('放弃新建后原缸列表不变',saved_ids()==ids)
    click('#bEdit')
    click('.pal-item[data-type=rock]')
    click('#edSave')
    pg.wait_for_function("!__aqDebug.editor().active && !!JSON.parse(localStorage['aquarium.thumbs']).classic")
    click('#bScenes')
    pg.locator('#scenesCard').evaluate('e=>e.scrollTo(0,0)')
    pg.wait_for_timeout(500)
    img = pg.locator('.scene-card.active .scene-thumb img')
    check('编辑保留新物件和实拍图', pg.evaluate('__aqDebug.docOf().items.length')==original+1 and
          img.get_attribute('src').startswith('data:image/jpeg'))
    menu(0,'恢复预设')
    pg.wait_for_function('n=>__aqDebug.docOf().items.length===n',arg=original)
    check('恢复预设立即去掉旧图',img.get_attribute('src').endswith('/scenes/classic.jpg') and
          not pg.evaluate("JSON.parse(localStorage['aquarium.thumbs']).classic"))
    pg.wait_for_function("!!JSON.parse(localStorage['aquarium.thumbs']).classic",timeout=45000)
    check('自动补拍且列表未变',saved_ids()==ids and pg.evaluate(
          "JSON.parse(localStorage['aquarium.thumbs']).classic.startsWith('data:image/jpeg')"))


def context_loss(pg, row, out):
    """冻结机位和模拟，检查室内外环境光在 WebGL 上下文恢复后仍有真实像素。"""
    row['maps'] = {}
    pg.evaluate('__aqDebug.drift(false)')
    for i,scene in enumerate(['classic','river','classic','classic']):
        if i==3:
            pg.mouse.move(32,100)
            pg.locator('#bEdit').click()
            pg.locator('.pal-item[data-type=rock]').click()
            edited = pg.evaluate('__aqDebug.docOf()')
        elif i:
            pg.evaluate('s=>__aqDebug.switchScene(s)',scene)
        pg.wait_for_timeout(3200)
        pg.evaluate('__aqDebug.paused(true)')
        def capture(phase):
            pg.wait_for_timeout(900)
            key = f'{i}-{scene}-{phase}'
            pg.screenshot(path=out/f'{key}.png')
            info = pg.evaluate("""()=>{
              const d=__aqDebug,r=d.renderer,g=r.getContext(),t=d.scene().environment;
              const tex=r.properties.get(t).__webglTexture, {width,height}=t.image[0];
              let lit=0;
              if(tex && g.isTexture(tex)){
                const v=new Float32Array(width*height*4), prev=g.getParameter(g.READ_FRAMEBUFFER_BINDING), f=g.createFramebuffer();
                g.bindFramebuffer(g.READ_FRAMEBUFFER,f);
                g.framebufferTexture2D(g.READ_FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_CUBE_MAP_POSITIVE_Y,tex,0);
                g.readPixels(0,0,width,height,g.RGBA,g.FLOAT,v);
                g.bindFramebuffer(g.READ_FRAMEBUFFER,prev); g.deleteFramebuffer(f);
                for(let j=0;j<v.length;j+=4) if(v[j]+v[j+1]+v[j+2]>0) lit++;
              }
              const textures=new Set(), add=t=>{ if(t?.isTexture) textures.add(t) };
              d.scene().traverse(o=>{
                for(const m of [].concat(o.material??[])){
                  Object.values(m).forEach(add);
                  Object.values(m.uniforms??{}).forEach(u=>add(u.value));
                }
              });
              const listeners=Array.from(textures,t=>t._listeners?.dispose?.length??0);
              return {lit,scene:d.sceneId(),cam:d.cameraObj.position.toArray(),width,height,
                textures:textures.size,disposeListeners:listeners.reduce((a,b)=>a+b,0)};
            }""")
            row['maps'][key] = info
            if not info['lit'] or info['scene']!=scene:
                row['errors'].append(key+' 环境光丢失或切换失败')
            return info
        before = capture('before')
        pg.evaluate("""()=>new Promise(resolve=>{
          const r=__aqDebug.renderer;
          r.domElement.addEventListener('webglcontextlost',()=>setTimeout(()=>r.forceContextRestore(),250),{once:true});
          r.domElement.addEventListener('webglcontextrestored',()=>resolve(true),{once:true});
          r.forceContextLoss();
        })""")
        after = capture('after')
        if before['cam']!=after['cam']:
            row['errors'].append(scene+' 机位改变')
        if after['disposeListeners']>before['disposeListeners']:
            row['errors'].append(scene+' 贴图释放监听累积')
        if i==3 and (not pg.evaluate('__aqDebug.editor().active') or pg.evaluate('__aqDebug.docOf()')!=edited):
            row['errors'].append('恢复时丢失未保存的造景')
        pg.evaluate('__aqDebug.paused(false)')
    if any('INVALID_' in s for s in row['warnings']):
        row['errors'].append('上下文恢复后 WebGL 操作无效')


def faults(pg, url, desktop, row, out):
    """仅向本次测试标签页注入异常，不改磁盘资产或用户配置。"""
    checks = row['checks'] = {}
    if desktop:
        pg.add_init_script("""const fault=new URLSearchParams(location.search).get('fault');
          if(fault==='gpu') Object.defineProperty(navigator,'gpu',{value:null});
          if(fault==='first') addEventListener('DOMContentLoaded',()=>{
            const ready=Object.getOwnPropertyDescriptor(window,'__dtReady');
            Object.defineProperty(window,'__dtReady',{...ready,set:v=>{
              ready.set(v);
              if(!v) return;
              const p=__dt.pipe, draw=p.render;
              p.render=()=>{p.render=draw;window.thrown=true;throw Error('首帧绘制失败')};
            }});
          });
          if(fault==='texture' && !sessionStorage.injected){
            sessionStorage.injected='1';
            const get=window.fetch;
            window.fetch=(url,...args)=>String(url).endsWith('/nor.jpg') ?
              Promise.resolve(new Response(null,{status:404})) : get(url,...args);
          }""")
        row['expectedErrors'] = []
        for key, message in [('gpu','不支持 WebGPU'), ('texture','资产缺失')]:
            pg.goto(url+'&fault='+key, wait_until='commit')
            pg.wait_for_function('window.__dtError || window.__dtReady')
            pg.wait_for_timeout(300)
            msg = pg.locator('#msg')
            checks[message] = msg.is_visible() and message in msg.inner_text() and not pg.evaluate('!!window.__dtReady')
            checks[key+' 失败后停止加载提示'] = msg.get_attribute('role')=='alert' and msg.evaluate(
                "el=>getComputedStyle(el,'::before').display==='none'")
            pg.screenshot(path=out/f'{key}.png')
        pg.wait_for_load_state('networkidle')
        with pg.expect_navigation(wait_until='commit'):
            pg.get_by_role('button',name='重新加载').click()
        pg.wait_for_function('window.firstMs || window.__dtError', timeout=120000)
        checks['恢复资产后重试成功'] = pg.evaluate('!!window.__dtReady && !window.__dtError')
        checks.update(pg.evaluate("""async()=>{
          const {renderer:r,pipe,clock,scene,tank,step}=__dt, draw=r.render, result={};
          clock.hold=true;
          for(const [stage,match] of [['阴影',()=>scene.overrideMaterial],['几何',()=>r.getRenderTarget()===pipe.targets.g],
                                     ['光照',()=>r.getRenderTarget()===pipe.targets.lit]]){
            const bg=scene.background, err=Error(stage);
            r.render=function(...a){if(match()) throw err; return draw.apply(this,a)};
            try { pipe.render(clock.t); throw Error('未触发 '+stage); }
            catch(e){ if(e!==err) throw e; }
            finally { r.render=draw; }
            const ok=!r.getMRT()&&!r.getRenderTarget()&&!scene.overrideMaterial&&scene.background===bg&&tank.group.visible&&r.autoClear;
            result[stage+'中断后恢复渲染状态']=ok;
            if(!ok){ // 隔离下一项故障，不让前一次失败污染后续诊断
              r.setMRT(null);r.setRenderTarget(null);scene.overrideMaterial=null;scene.background=bg;tank.group.visible=r.autoClear=true;
            }
          }
          await step(2);
          return result;
        }"""))
        pg.goto(url+'&fault=first', wait_until='commit')
        pg.wait_for_function('window.thrown', timeout=60000)
        pg.wait_for_timeout(600)
        checks['首帧失败显示重试'] = msg.get_attribute('role')=='alert' and '首帧绘制失败' in msg.inner_text() and not pg.evaluate('!!window.__dtReady')
        checks['首帧失败释放设备'] = pg.evaluate("""async()=>Promise.race([
          __dt.renderer.backend.device.lost.then(()=>true),new Promise(r=>setTimeout(()=>r(false),1500))])""")
        pg.screenshot(path=out/'first.png')
    else:
        pg.add_init_script("""localStorage.setItem('aquarium.scenes','{坏档');
          localStorage.setItem('aquarium.settings','{损坏');
          const get=window.fetch;
          window.fetch=(req,...args)=>String(req.url??req).endsWith('species-koi.glb')?
            new Promise(resolve=>window.resumeKoi=()=>resolve(get(req,...args))):get(req,...args)""")
        pg.route('**/species-neon.glb', lambda route:route.fulfill(status=200,body='broken',content_type='model/gltf-binary'))
        pg.goto(url,wait_until='commit')
        pg.wait_for_function("window.firstMs && typeof window.resumeKoi==='function'", timeout=60000)
        pg.locator('#bGuide').click()
        pg.wait_for_timeout(3500)
        row['beforeKoi'] = pg.evaluate('__aqDebug.modelStatus()')
        checks['锦鲤请求挂起不阻塞其余 17 个可用物种'] = sum(s['loaded'] for s in row['beforeKoi'])==17
        pg.evaluate('window.resumeKoi()')
        pg.wait_for_function('__aqDebug.glbLoaded().length===18', timeout=60000)
        checks['坏档原样保留'] = pg.evaluate("localStorage.getItem('aquarium.scenes.bak')==='{坏档'")
        checks['预设恢复，模型损坏仍有 24 条灯鱼'] = pg.evaluate(
            "__aqDebug.sceneId()==='classic' && !__aqDebug.glbLoaded().includes('tetra') && __aqDebug.schoolIds().includes('tetra:24')")
        pg.wait_for_function('__aqDebug.modelStatus().every(s=>s.loaded||s.error)')
        checks['迟到的锦鲤原位刷新'] = pg.evaluate("__aqDebug.modelStatus().some(s=>s.id==='koi'&&s.loaded)")
        checks['图鉴示意模型回退'] = pg.locator('canvas[data-species=tetra]').evaluate("""c=>
          c.getAttribute('aria-label').includes('示意模型') && c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v>0)""")
        pg.screenshot(path=out/'fallback.png')
    row['errors'].extend(label for label,ok in checks.items() if not ok)


def run(p, a, port, out, size, offline):
    desk = a.app=='desktop'
    w,h = size
    bench = a.mode=='perf'
    b = Browser(p,w,h,None,UNLOCK if bench else [])
    row = dict(browser=b.version, errors=[], warnings=[], size=size)
    try:
        pg = b.new_page()
        pg.on('pageerror', lambda e:row['errors'].append(str(e)[:500]))
        def console(m):
            if m.type not in ('error','warning'):
                return
            expected = 'expectedErrors' in row and m.text.startswith(('Error: 当前设备不支持 WebGPU','Error: 资产缺失','Error: 首帧绘制失败'))
            row['expectedErrors' if expected else m.type+'s'].append(m.text[:500])
        pg.on('console', console)
        pg.add_init_script(f"({INIT})({str(desk).lower()})")
        if a.mode=='profile':
            cdp = pg.context.new_cdp_session(pg)
            cdp.send('Profiler.enable')
            cdp.send('Profiler.start')
            if not desk:
                pg.add_init_script("""window.usedPrograms=new WeakSet();
                  const glp=WebGL2RenderingContext.prototype, use=glp.useProgram;
                  glp.useProgram=function(p){ if(p) window.usedPrograms.add(p); return use.call(this,p) };""")
        if a.mode=='shots':
            pg.add_init_script("""let seed=48, uiSeed=48;
              Math.random=()=>document.currentScript?
                ((uiSeed=Math.imul(1664525,uiSeed)+1013904223>>>0)/4294967296):
                ((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
              for(const key of ['__dt','__aqDebug']){
                let obj;Object.defineProperty(window,key,{configurable:true,get:()=>obj,set:v=>{
                  obj=v;if(key==='__dt'){v.clock.hold=true;queueMicrotask(()=>v.step(1))}
                  else{v.seed(48);v.fixedStep(1/60);v.drift(false);
                    v.renderer.setAnimationLoop(null);
                    let count=0;
                    requestAnimationFrame(function tick(t){
                      v.loopFrame(t);
                      if(++count<160) requestAnimationFrame(tick); else window.snapReady=true;
                    });
                  }
                }});
              }""")
        url = f'http://127.0.0.1:{port}/'+(f'?scene={a.scene}' if desk else '')
        if a.mode=='faults':
            faults(pg,url,desk,row,out)
            return row
        pg.goto(url,wait_until='commit')
        pg.wait_for_function('window.firstMs||window.__dtError', timeout=120000)
        if error := pg.evaluate('window.__dtError'):
            raise RuntimeError(error)
        row.update(pg.evaluate("""()=>({readyMs, firstMs, phases:window.__dt?.load,
          gpu:window.__dt ? __dt.renderer.backend.device.adapterInfo.vendor :
            ((g)=>g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL))(__aqDebug.renderer.getContext())
        })"""))
        if bench:
            sample(pg,row)
        elif a.mode=='profile':
            write(out/'startup.cpuprofile',cdp.send('Profiler.stop')['profile'])
            pg.wait_for_timeout(5500)
            cdp.send('Profiler.start')
            pg.wait_for_timeout(3000)
            write(out/'running.cpuprofile',cdp.send('Profiler.stop')['profile'])
            row['processes'] = private_bytes()
            row['processTypes'] = {pid:next((s[7:] for s in psutil.Process(pid).cmdline() if s.startswith('--type=')), 'browser')
                                   for pid in row['processes'] if psutil.pid_exists(pid)}
            row['resources'] = pg.evaluate("performance.getEntriesByType('resource').map(r=>r.toJSON())")
            if not desk:
                row['programs'] = pg.evaluate("""__aqDebug.renderer.info.programs.map(p=>({
                  name:p.name,key:p.cacheKey,refs:p.usedTimes,used:window.usedPrograms.has(p.program)}))""")
        elif a.mode=='exercise':
            exercise(pg,desk,row,out,offline)
        elif a.mode=='context':
            context_loss(pg,row,out)
        elif a.mode=='covers':
            covers(pg,out)
        else:
            shots(pg,desk,out)
        row['state'] = pg.evaluate("""()=>window.__dt ? {scene:__dt.def.id, camera:__dt.camera.position.toArray(),
          fish:__dt.fish.schools.map(s=>s.spec.id), size:[__dt.renderer.domElement.width,__dt.renderer.domElement.height]} :
          {scene:__aqDebug.sceneId(), camera:__aqDebug.cameraObj.position.toArray(), quality:__aqDebug.quality(), rt:__aqDebug.sceneRT(),
          fish:__aqDebug.schoolIds(), models:__aqDebug.glbLoaded(), ...__aqDebug.perf()}""")
        return row
    except Exception as exc:
        row['errors'].append(str(exc)[:500])
        if a.mode in ('exercise','faults') and 'pg' in locals() and not pg.is_closed():
            pg.screenshot(path=out/'failure.png')
        raise
    finally:
        write(out/'sample.json',row)
        b.close()


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('build',type=Path)
    ap.add_argument('mode',choices=['perf','shots','exercise','faults','profile','covers','context'])
    ap.add_argument('--app',choices=['web','desktop'],required=True)
    ap.add_argument('--scene',default='classic')
    ap.add_argument('--size')
    ap.add_argument('--runs',type=int,default=1)
    a = ap.parse_args()
    if a.mode in ('covers','context') and a.app!='web':
        ap.error('预设封面及 WebGL 恢复检查只供 web 使用')
    if a.app=='web' and a.scene!='classic':
        ap.error('网页入口始终从新存档的 classic 启动')
    bench = a.mode in ('perf','profile')
    size = list(map(int,(a.size or ('3840x2160' if bench and a.app=='desktop' else '1920x1080')).split('x')))
    root = (a.build/a.app).resolve()
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S.%fZ')
    home = a.build/f'{a.mode}-{a.app}-{stamp}'
    meta = dict(**fingerprint(), indexSha256=hashlib.sha256((root/'index.html').read_bytes()).hexdigest(),
                flags=FLAGS+(UNLOCK if bench else []), scene=a.scene, size=size, started=stamp, eligible=False)
    home.mkdir()
    print(home,flush=True)
    hold(every=bench)
    if bench:
        meta['before'] = quiet.guard()
        if not meta['before']['quiet']:
            write(home/'run.json',meta)
            print(meta['before']['reasons'])
            return quiet.DIRTY
    offline = threading.Event() if a.mode=='exercise' else None
    port,_ = serve(root,offline=offline)
    errors = []
    try:
        with sync_playwright() as p:
            for i in range(a.runs):
                out = home/str(i+1)
                out.mkdir()
                row = run(p,a,port,out,size,offline)
                errors.extend(row['errors'])
                print(i+1, {k:row[k] for k in ('firstMs','privateBytes','fps','errors','state') if k in row},flush=True)
        if bench:
            meta['after'] = quiet.guard()
            meta['eligible'] = meta['after']['quiet'] and not errors
            if not meta['eligible']:
                print(meta['after']['reasons'])
                return quiet.DIRTY
        return int(bool(errors))
    finally:
        write(home/'run.json',meta)


if __name__=='__main__':
    sys.exit(main())
