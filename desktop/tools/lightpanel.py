"""灯光面板（规格 L5.1、L5.2 的存档部分）：python tools/lightpanel.py [证据目录] [--scene reef] [--day]。--day 另走完 60 秒预览并隔 10 秒存一张图。在正式页面里用键盘和鼠标操作，1080p 默认机位"""
import sys
sys.dont_write_bytecode = True
from urllib.parse import urlencode
from playwright.sync_api import sync_playwright
from driver import Browser, parser, write
from slot import hold
from pathlib import Path

EDGE = """()=>{const c=__dt.camera,V=c.position.constructor,{HX,HZ}=__dt.dims;let x=-1e9;for(let i=0;i<8;i++)x=Math.max(x,(new V(i&1?HX:-HX,i&2?2:0,i&4?HZ:-HZ).project(c).x+1)/2*innerWidth);return x}"""          # 缸的右缘
SAVED = "()=>JSON.parse(localStorage.getItem('aquarium.desktop.v1')??'null')"


def main():
    ap = parser(); ap.add_argument('--day',action='store_true'); a = ap.parse_args(); hold(); out = Path(a.out); out.mkdir(parents=True,exist_ok=True); url = f'http://127.0.0.1:{a.port}/?{urlencode(dict(scene=a.scene))}'; R = {}; errors = []
    with sync_playwright() as p:
        b = Browser(p,1920,1080,None); pg = b.new_page(); pg.set_default_timeout(8000); pg.on('pageerror',lambda e: errors.append(str(e))); pg.on('console',lambda m: errors.append(m.text) if m.type=='error' else None)
        ready = lambda: pg.wait_for_function('window.__dtReady===true||window.__dtError',timeout=90000)
        pg.goto(url); ready(); pg.evaluate("()=>localStorage.setItem('aquarium.desktop.v1',JSON.stringify({light:'dusk',scenes:{}}))"); pg.reload(); ready(); R['旧存档读成黄昏'] = abs(pg.evaluate('__dt.light.state().master')-.45)<1e-6
        pg.mouse.move(900,1000); shot = lambda n: pg.screenshot(path=str(out/f'{a.scene}-{n}.png')); pg.get_by_role('button',name='灯光',exact=True).focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(700)
        box = pg.locator('.light').bounding_box(); R['面板不压缸'] = box['x']>pg.evaluate(EDGE); R['面板不出屏'] = box['y']>=0 and box['y']+box['height']<=1080
        fold = pg.get_by_role('button',name='细调',exact=True); tall = box['height']; top = box['y']; fold.click(); pg.wait_for_timeout(700); box = pg.locator('.light').bounding_box(); R['细调默认收着，展开时上缘不动'] = box['height']>tall+100 and abs(box['y']-top)<1; R['展开后不出屏'] = box['y']+box['height']<=1080; shot('fine')
        # 只用键盘走一遍：Tab 要能停到每个控件，方向键能改滑杆，空格能按按钮
        want = pg.locator('.light button:visible, .light input:visible').count(); pg.locator('.light button').first.focus(); seen = set()
        for _ in range(want*4):
            seen.add(pg.evaluate("()=>{const e=document.activeElement;return e.closest('.light')?[...document.querySelectorAll('.light button,.light input')].filter(x=>x.checkVisibility()).indexOf(e):-1}")); pg.keyboard.press('Tab')
            if len(seen-{-1})==want: break
        R['Tab 到得了全部控件'] = len(seen-{-1})==want
        pg.locator('.light .chips button').first.focus(); pg.keyboard.press('Space'); pg.wait_for_timeout(1900); s = pg.get_by_label('白',exact=True); s.focus(); [pg.keyboard.press('ArrowLeft') for _ in range(5)]; pg.wait_for_timeout(120)
        R['方向键当场见效'] = abs(pg.evaluate('__dt.light.state().ch.white')-.95)<1e-6; R['松手即存'] = abs(pg.evaluate(SAVED)['lamps'][a.scene]['ch']['white']-.95)<1e-6 and 'scenes' in pg.evaluate(SAVED)
        R['调整过有标记'] = '已调整' in pg.locator('.light .state').text_content(); pick = lambda n: pg.locator('.light').get_by_role('button',name=n,exact=True).click(); white = lambda: pg.evaluate('__dt.ui.director.saved.ch.white')
        pick('夜灯'); pick('日光'); R['换走再换回是预设原样'] = white()==1 and not pg.get_by_role('button',name='还原').is_visible(); m = pg.get_by_label('总亮度',exact=True); m.focus(); [pg.keyboard.press('ArrowLeft') for _ in range(5)]; R['调过亮度才有还原'] = pg.get_by_role('button',name='还原').is_visible(); pick('还原'); R['还原'] = pg.evaluate('__dt.ui.director.saved.master')==1 and not pg.get_by_role('button',name='还原').is_visible(); pg.wait_for_timeout(1700)
        pick('黄昏'); pg.wait_for_timeout(1700); bar = pg.get_by_label('总亮度',exact=True); g = bar.bounding_box(); h = 12*g['height']/20; at = lambda v: g['x']+h+v*(g['width']-2*h); y = g['y']+g['height']/2; master = lambda: pg.evaluate('__dt.ui.director.saved.master')
        pg.mouse.move(at(.45),y); pg.mouse.down(); pg.mouse.move(at(.7),y,steps=4); far = master(); pg.mouse.move(at(.47),y+60,steps=6); near = master(); pg.mouse.move(at(.52),y+60,steps=3); out_ = master(); pg.mouse.up(); R['拖动吸住默认值，拖远能脱开'] = abs(far-.7)<.02 and near==.45 and abs(out_-.52)<.02
        pick('黄昏'); pg.wait_for_timeout(1700); bar.focus(); pg.keyboard.press('ArrowLeft'); R['键盘微调不被吸住'] = abs(master()-.44)<1e-6; pick('日光'); pg.wait_for_timeout(1700)
        R['日光面板和工具栏不用暗室样式'] = pg.evaluate("()=>__dt.ui.director.saved.preset==='day' && !document.querySelector('.light.dim, .rail.dim')")
        back = pg.get_by_label('背光板亮度',exact=True); has = pg.evaluate("__dt.def.backdrop.kind==='screen'"); R['有背光板的缸才有这一项'] = back.is_visible()==has
        if has:                                                                                                                         # 背光板：跟随时随主灯，拖过就独立
            glow = lambda: pg.evaluate('__dt.light.backlight()'); tie = pg.get_by_role('button',name='跟随主灯',exact=True); day = glow(); pick('夜灯'); pg.wait_for_timeout(1800); R['背光板默认跟随主灯'] = abs(day-.72)<1e-3 and glow()<.1 and tie.get_attribute('aria-pressed')=='true'; shot('back-follow')
            back.focus(); pg.keyboard.press('End'); [pg.keyboard.press('ArrowLeft') for _ in range(20)]; pg.wait_for_timeout(150); R['拖动即独立，主灯不变'] = abs(glow()-.8)<1e-3 and tie.get_attribute('aria-pressed')=='false' and pg.evaluate('__dt.light.state().ch.moon')==1 and pg.evaluate('__dt.ui.env().sleep')==0; pg.wait_for_timeout(1200); shot('back-own')
            pick('日光'); pg.wait_for_timeout(1800); R['换灯不动背光板'] = abs(glow()-.8)<1e-3; m = pg.get_by_label('总亮度',exact=True); m.focus(); pg.keyboard.press('Home'); pg.wait_for_timeout(150); R['关主灯不动背光板'] = abs(glow()-.8)<1e-3 and abs(pg.evaluate(SAVED)['lamps'][a.scene]['screen']-.8)<1e-6; pg.wait_for_timeout(1200); shot('back-only')
            pick('还原'); back.focus(); pg.keyboard.press('Home'); pg.wait_for_timeout(1800); R['背光板能单独关掉'] = glow()==0 and pg.evaluate('__dt.light.state().master')==1; shot('back-off'); tie.click(); pg.wait_for_timeout(1900); R['回到跟随主灯'] = abs(glow()-day)<1e-3 and pg.evaluate('__dt.light.state().screen')is None
        pg.get_by_role('button',name='放探头').click(); spots = []
        num = lambda: float((pg.locator('.ppfd').text_content() or '0').split()[0]) if 'µmol' in (pg.locator('.ppfd').text_content() or '') else 0.
        for x in (500,700,960,1120,1300): pg.mouse.click(x,700); pg.wait_for_timeout(600); spots.append((num(),x))
        full, x = max(spots); R['探头有读数'] = full>0; pg.mouse.click(x,700); pg.wait_for_timeout(600); shot('probe')                    # 用最亮的点测调光：暗处读到的主要是室内光，关灯也降不了多少
        m = pg.get_by_label('总亮度',exact=True); m.focus(); pg.keyboard.press('Home'); pg.wait_for_timeout(1500); dark = num(); R['读数跟着调光'] = dark<.5*full
        pg.reload(); ready(); R['重开后保持'] = pg.evaluate('__dt.light.state().master')==0
        pg.mouse.move(900,1000); pg.get_by_role('button',name='灯光',exact=True).click(); pick('跟随时间'); pg.wait_for_function('__dt.light.state().master===1',timeout=8000); pg.wait_for_timeout(300); R['跟随时间只露作息'] = pg.get_by_label('开灯').is_visible() and not pg.locator('.light .chips').is_visible(); pg.get_by_label('总亮度',exact=True).focus(); [pg.keyboard.press('ArrowLeft') for _ in range(30)]; pg.wait_for_timeout(150)
        R['调总亮度不打断作息'] = pg.evaluate("()=>__dt.ui.director.saved.mode==='plan'&&Math.abs(__dt.light.state().master-.7)<1e-6"); shot('auto'); pg.get_by_role('button',name='看一天').click(); seq = []
        for i in range(12 if a.day else 0):
            pg.wait_for_timeout(5000); s = pg.evaluate('__dt.light.state()'); seq.append(dict(clock=pg.locator('.light .now').text_content(),master=s['master'],ch=s['ch'],room=s['room'])); shot(f'day-{i:02d}') if i%2 else None
        if a.day: pg.wait_for_timeout(3500)
        else: pg.wait_for_timeout(1500); R['预览会动'] = pg.evaluate('__dt.ui.director.previewing'); pg.get_by_role('button',name='停下').click()
        pick('手动'); pg.wait_for_timeout(1900)
        R['预览完回到原来的灯'] = pg.evaluate('__dt.light.state().master')==0 and not pg.evaluate('__dt.ui.director.previewing'); pg.keyboard.press('Escape'); R['Esc 收起'] = not pg.locator('.light').is_visible(); pg.wait_for_timeout(700); R['收起后取景复原'] = not pg.evaluate('!!__dt.camera.view?.enabled')
        b.close()
    R['没有报错'] = not errors; write(out/f'{a.scene}-panel.json',dict(result=R,probe=dict(full=full,dark=dark),day=seq,errors=errors)); bad = [k for k,v in R.items() if not v]; print(a.scene,'未过：'+'、'.join(bad) if bad else f'{len(R)} 项全过',errors[:2]); return bool(bad)


if __name__=='__main__': sys.exit(main())
