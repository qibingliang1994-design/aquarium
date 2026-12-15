"""倒木在小河岸域里的真实鼠标拖动：拖动 → 拖到很远处看钳制 → 保存 → 刷新后位置一致（清洗 / 运行 / 编辑三处边界一致）"""
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',headless=True,args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'])
    pg=b.new_page(viewport={'width':1200,'height':675}); pg.goto('http://127.0.0.1:5190/'); W=lambda: pg.wait_for_function('window.__aqReady===true',timeout=90000); W()
    pg.evaluate("()=>__aqDebug.switchScene('river')"); pg.wait_for_timeout(2500)
    pos=lambda: pg.evaluate("()=>__aqDebug.itemRoot('river-0').position.toArray().map(v=>+v.toFixed(3))")
    pg.evaluate("()=>__aqDebug.editor().enter()"); pg.wait_for_timeout(1500)
    # 在主干上找一个能拾取到的像素：取主干世界坐标 (局部 -0.5, 0.2, 0)
    grab=lambda: pg.evaluate("()=>{const d=__aqDebug,r=d.itemRoot('river-0'),T=d.cameraObj.position.constructor;const q=new T(-0.45,0.2,0).applyMatrix4(r.matrixWorld).project(d.cameraObj);return [(q.x+1)/2*innerWidth,(1-q.y)/2*innerHeight]}")
    a=pos(); x,y=grab(); pg.mouse.move(x,y); pg.mouse.down(); pg.mouse.move(x+20,y-6,steps=5); pg.mouse.move(x+40,y-12,steps=5); pg.mouse.up(); pg.wait_for_timeout(200); c=pos()
    x,y=grab(); pg.mouse.move(x,y); pg.mouse.down(); pg.mouse.move(x-500,y-250,steps=12); pg.mouse.up(); pg.wait_for_timeout(200); far=pos(); lim=pg.evaluate("()=>__aqDebug.itemRoot('river-0') && __aqDebug.editor().debug.doc.items.find(i=>i.id==='river-0')")
    s=pg.evaluate("()=>{const e=__aqDebug.editor();const r=(e.exit??e.debug.exit)(true);return String(r)}"); pg.wait_for_timeout(500); saved=pos(); pg.reload(); W(); pg.wait_for_timeout(500)
    print('起点',a,'拖动后',c,'拖到极限',far,'文档',[round(lim['x'],3),round(lim['z'],3)],'保存后',saved,'刷新后',pos(),pg.evaluate("()=>__aqDebug.sceneId()"))
    b.close()
