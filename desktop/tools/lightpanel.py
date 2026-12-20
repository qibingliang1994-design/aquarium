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
        # 只用键盘走一遍：Tab 要能停到每个控件，方向键能改滑杆，空格能按按钮
        want = pg.locator('.light button, .light input').count(); pg.locator('.light button').first.focus(); seen = set()
        for _ in range(want*4):
            seen.add(pg.evaluate("()=>{const e=document.activeElement;return e.closest('.light')?[...document.querySelectorAll('.light button,.light input')].indexOf(e):-1}")); pg.keyboard.press('Tab')
            if len(seen-{-1})==want: break
        R['Tab 到得了全部控件'] = len(seen-{-1})==want
        pg.locator('.light .chips button').first.focus(); pg.keyboard.press('Space'); pg.wait_for_timeout(1900); s = pg.locator('.light input[type=range]').first; s.focus(); [pg.keyboard.press('ArrowLeft') for _ in range(5)]; pg.wait_for_timeout(120)
        R['方向键当场见效'] = abs(pg.evaluate('__dt.light.state().ch.white')-.95)<1e-6; R['松手即存'] = abs(pg.evaluate(SAVED)['lamps'][a.scene]['ch']['white']-.95)<1e-6 and 'scenes' in pg.evaluate(SAVED)
        pg.get_by_role('button',name='放探头').click(); spots = []
        num = lambda: float((pg.locator('.ppfd').text_content() or '0').split()[0]) if 'µmol' in (pg.locator('.ppfd').text_content() or '') else 0.
        for x in (500,700,960,1120,1300): pg.mouse.click(x,700); pg.wait_for_timeout(600); spots.append((num(),x))
        full, x = max(spots); R['探头有读数'] = full>0; pg.mouse.click(x,700); pg.wait_for_timeout(600); shot('probe')                    # 用最亮的点测调光：暗处读到的主要是室内光，关灯也降不了多少
        m = pg.locator('.light input[type=range]').nth(pg.evaluate('__dt.light.channels.length')); m.focus(); pg.keyboard.press('Home'); pg.wait_for_timeout(1500); dark = num(); R['读数跟着调光'] = dark<.5*full
        pg.reload(); ready(); R['重开后保持'] = pg.evaluate('__dt.light.state().master')==0
        pg.mouse.move(900,1000); pg.get_by_role('button',name='灯光',exact=True).click(); pg.get_by_role('button',name='看一天').click(); seq = []
        for i in range(12 if a.day else 0):
            pg.wait_for_timeout(5000); s = pg.evaluate('__dt.light.state()'); seq.append(dict(clock=pg.locator('.light .now').text_content(),master=s['master'],ch=s['ch'],room=s['room'])); shot(f'day-{i:02d}') if i%2 else None
        if a.day: pg.wait_for_timeout(3500)
        else: pg.wait_for_timeout(1500); R['预览会动'] = pg.evaluate('__dt.ui.director.previewing'); pg.get_by_role('button',name='停下').click(); pg.wait_for_timeout(1900)
        R['预览完回到原来的灯'] = pg.evaluate('__dt.light.state().master')==0 and not pg.evaluate('__dt.ui.director.previewing'); pg.keyboard.press('Escape'); R['Esc 收起'] = not pg.locator('.light').is_visible(); pg.wait_for_timeout(700); R['收起后取景复原'] = not pg.evaluate('!!__dt.camera.view?.enabled')
        b.close()
    R['没有报错'] = not errors; write(out/f'{a.scene}-panel.json',dict(result=R,probe=dict(full=full,dark=dark),day=seq,errors=errors)); bad = [k for k,v in R.items() if not v]; print(a.scene,'未过：'+'、'.join(bad) if bad else f'{len(R)} 项全过',errors[:2]); return bool(bad)


if __name__=='__main__': sys.exit(main())
