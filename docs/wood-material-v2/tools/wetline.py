"""wetline.py <输出.jpg>：只在测试页里把湿痕染红，看它是否落在水线上、挪动倒木后是否跟着走（左原位，右挪动后）。
并读回湿痕像素对应的世界高度范围"""
import sys,io
from playwright.sync_api import sync_playwright
from PIL import Image
with sync_playwright() as p:
    b=p.chromium.launch(channel='msedge',headless=True,args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'])
    pg=b.new_context(viewport={'width':1000,'height':562},service_workers='block').new_page(); pg.set_default_timeout(60000)
    def tint(r):
        x=r.fetch(); t=x.text(); assert 'vec3(0.5,0.47,0.45)' in t; r.fulfill(response=x,body=t.replace('vec3(0.5,0.47,0.45)','vec3(9.,0.,0.)'))
    pg.route('**/surface-tex.js*',tint)
    pg.goto('http://127.0.0.1:5190/'); pg.wait_for_function('window.__aqReady===true'); pg.evaluate("()=>__aqDebug.switchScene('river')"); pg.wait_for_timeout(1500)
    pg.add_style_tag(content='body>*:not(canvas):not(:has(canvas)){visibility:hidden!important}'); im=[]
    pg.evaluate("()=>{const d=__aqDebug;d.clockAt(null);d.setNight(0);d.setWeather('sunny',0)}")
    for k in (0,1):
        if k:
            pg.evaluate("()=>{const d=__aqDebug,E=d.editor();E.enter();const e=E.debug;e.select('river-0');for(let i=0;i<4;i++)e.nudge(0.1,0.1)}"); pg.wait_for_timeout(600)
            pg.evaluate("()=>{const e=__aqDebug.editor();(e.exit??e.debug.exit)(true)}"); pg.wait_for_timeout(1200)
        print(pg.evaluate("()=>__aqDebug.itemRoot('river-0').position.toArray().map(v=>+v.toFixed(3))"))
        pg.evaluate("()=>{const d=__aqDebug,r=d.itemRoot('river-0').position;d.look([r.x-.1,3.1,r.z+1.9],[r.x-.55,1.75,r.z-.35]);d.dof(false)}"); pg.wait_for_timeout(1400); im.append(Image.open(io.BytesIO(pg.screenshot())).convert('RGB'))
    c=Image.new('RGB',(2008,562),'white'); [c.paste(x,(i*1008,0)) for i,x in enumerate(im)]; c.save(sys.argv[1],quality=88); b.close()
