"""日常看一张图。默认光学校准，给鱼种就隔离拍一条，--scene 切到一口真实缸。
调形和贴图加 --turn，一次拍正面、斜面、侧面、尾后、背、腹，和上次并排；--ref 把实拍图拼在最下面一行。
不构建快照，不读写正式验收缓存。运行 npm run smoke -- --help 查看用法。
"""
import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import time
from urllib.request import urlopen

import numpy as np
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
from colorstats import compare_arrays
from driver import ROOT, TOOLS, Run
from live import browser
from slot import hold


@contextmanager
def dev_server(port):
    """复用本地开发服务。没有时仅为本次命令启动，退出时只关自己开的进程。"""
    def listening():
        try:
            with socket.create_connection(('127.0.0.1',port), timeout=.1):
                return True
        except OSError:
            return False

    if listening():
        with urlopen(f'http://127.0.0.1:{port}/',timeout=2) as response:
            html = response.read(32768)
            if b'/@vite/client' not in html or b'src/main.js' not in html:
                raise RuntimeError(f'{port} 端口并非桌面开发页，请指定 --port')
        yield
        return
    with subprocess.Popen(['node','../node_modules/vite/bin/vite.js','--config','vite.config.mjs',
                           '--port',str(port),'--strictPort','--logLevel','error'], cwd=TOOLS.parent) as server:
        try:
            end = time.monotonic()+10
            while not listening():
                if server.poll() is not None or time.monotonic()>end:
                    raise RuntimeError('桌面 Vite 服务未启动')
                time.sleep(.05)
            yield
        finally:
            server.terminate()


def check_frame(pic):
    # 用整幅成片查黑屏、白屏和纯色。无需维护特定驱动的逐像素金图。
    if np.ptp(pic.astype('f').mean(axis=2))<12:
        raise ValueError('画面缺少明暗变化')


def check_chart(pic):
    # 固定 960×540 机位下的实际落点，不能用被测的折射函数重新推算。
    def row(y):
        return np.array([pic[y-6:y+7,x-6:x+7].mean(axis=(0,1)) for x in (313,380,447,513,580,647)])
    gray = row(252).mean(axis=1)
    if gray[-1]-gray[0]<60 or np.any(np.diff(gray)<2):
        raise ValueError('灰阶丢失、次序或曝光异常')
    rgb = row(185)[::2]
    if not np.array_equal(rgb.argmax(axis=1), [0,1,2]) or np.min(np.ptp(rgb,axis=1))<20:
        raise ValueError('色卡错位、失色或通道顺序异常')
    # 固定视角下，右侧标柱入水后的亮条应向右偏。只看方向和大致位置。
    def stripe(y):
        strip = pic[y-3:y+4,730:820].mean(axis=(0,2))
        lit = np.flatnonzero(strip>strip.min()+.6*np.ptp(strip))
        if np.ptp(strip)<40 or len(lit)<10:
            raise ValueError('跨水线标柱缺失')
        return lit.mean()
    if not 5<stripe(126)-stripe(94)<30:
        raise ValueError('标柱折射偏移异常')
    return gray.round().tolist()


# 正面最容易出戏也最容易漏看，排在第一格。yaw 从正对镜头起算，姿态固定，前后两次才可比。
TURN = [('front',0),('oblique',35),('side',90),('rear',155),('top',None),('belly',None)]
POSE = dict(cyc=.15,amp=.21,flap=.18,flapAmp=.55,open=.18,dorsal=.7)


def turn(r):
    """同一条鱼、同一姿态转一圈，三列两行"""
    who = dict(id=r.args.species,i=r.args.coat)
    r.ev('__dt.fish.meshes[0].visible=true')
    cells = []
    for name,angle in TURN:
        if angle is None:
            r.ev('([k,id,o])=>__dt.fishShot(k,id,o)',[name,who['id'],dict(i=who['i'],fill=.5,**POSE)])
        else:
            r.ev('p=>__dt.pin(p)',dict(**who,p=[0,1.15,.45],yaw=np.pi/2+np.radians(angle),**POSE))
        r.ev('__dt.pipe.cut()')
        r.still(10)
        cell = Image.fromarray(r.screen())
        ImageDraw.Draw(cell).text((12,10),name,fill=(255,255,255),font_size=26)
        cells.append(np.asarray(cell))
    return np.vstack([np.hstack(cells[k:k+3]) for k in (0,3)])


def with_refs(pic, files):
    """参照图等高排成一行，接在下面，太宽就整行缩小"""
    if not files:
        return pic
    row = [Image.open(f).convert('RGB') for f in files]
    row = [i.resize((round(i.width*540/i.height),540),Image.Resampling.LANCZOS) for i in row]
    strip = Image.fromarray(np.hstack([np.asarray(i) for i in row]))
    if strip.width>pic.shape[1]:
        strip = strip.resize((pic.shape[1],round(strip.height*pic.shape[1]/strip.width)),Image.Resampling.LANCZOS)
    base = Image.new('RGB',(pic.shape[1],strip.height))
    base.paste(strip)
    return np.vstack([pic,np.asarray(base)])


def compare(r, pic, name='view'):
    # 同一场景和鱼种的上一次成功帧只供人看，差异本身不阻断。--base 指定改前那次，免得多轮之后只和上一轮比。
    runs = [Path(r.args.base)/'metadata.json'] if r.args.base else sorted(r.out.parent.glob('*/metadata.json'), reverse=True)
    for path in runs:
        if not r.args.base and path.parent>=r.out:
            continue
        try:
            prev = json.loads(path.read_text(encoding='utf8'))
        except (FileNotFoundError,json.JSONDecodeError):
            continue
        if not prev.get('ok') or prev.get('camera')!=r.meta['camera'] or prev['gpu']!=r.meta['gpu'] or prev['pages'][0]['url']!=r.pg.url:
            continue
        if not (path.parent/f'{name}.png').is_file():
            continue
        old = np.asarray(Image.open(path.parent/f'{name}.png'))
        change = (np.abs(pic.astype('i2')-old).max(2)>8).mean()
        r.meta.update(previous=prev['started'], changed=float(change))
        wide = name=='turn'
        file = 'turn-compare.jpg' if wide else 'compare.jpg'
        if change:
            Image.fromarray((np.vstack if wide else np.hstack)([old,pic])).save(r.out/file,quality=93)
        print(f"{'转身图' if wide else ''}较{'改前' if r.args.base else '上次'}变化 {change:.2%}"+(f"，{'上旧下新' if wide else '左旧右新'}见 {file}" if change else ''))
        return
    if r.args.base:
        raise ValueError(f'--base 里没有同机位、同显卡的 {name}.png')


def capture(r):
    if r.args.scene.startswith('gym_'):
        r.still(4)
    else:
        r.pose('cam_hero')
        r.ev('__dt.step(32)')
    pic = r.screen()
    r.image('view',pic)
    check_frame(pic)
    r.hdr('comp')                                      # 同时检查线性合成图中的 NaN 和无穷值
    if r.args.scene=='gym_optics':
        r.meta['gray'] = check_chart(pic)
        rect = [256,384,448,80]
        lit = r.hdr('lit',rect=rect)
        r.ev('__dt.set({caustic:0})')
        r.still(1,203)
        delta = np.abs(lit[:,:,:3]-r.hdr('lit',rect=rect)[:,:,:3])
        r.meta['causticDelta'] = float(delta.mean())
        if r.meta['causticDelta']<.0001:
            raise ValueError('开关焦散时底板直射光没有响应')
    elif r.args.scene=='gym_fish':
        ids = r.ev('__dt.fishIds().map(s=>[s.id,s.n])')
        if ids!=[[r.args.species,r.args.coat+1]]:
            raise ValueError(f'鱼单错误 {ids}')
        r.ev('__dt.fish.meshes[0].visible=false; __dt.pipe.cut()')
        r.still(4)
        visible = (np.abs(pic.astype('i2')-r.screen()).max(2)>18).mean()
        r.meta['fishPixels'] = float(visible)
        if visible<.005:
            raise ValueError('与空缸几乎无差异，检查鱼模型和剔除')
    elif r.args.motion:
        frames = [pic]
        for _ in range(2):
            r.ev('__dt.step(15)')
            frames.append(r.screen())
            check_frame(frames[-1])
        r.image('motion',np.hstack(frames))
    if r.errors:
        raise RuntimeError(r.errors[0])
    r.meta['fish'] = [s['id'] for s in r.ev('__dt.fishIds()')]
    compare(r,pic)
    if r.args.turn:
        pic = turn(r)
        r.image('turn',pic)
        compare(r,pic,'turn')
        Image.fromarray(with_refs(pic,r.args.ref)).save(r.out/'turn.jpg',quality=93)
        if r.args.ref:
            ref_arr = np.asarray(Image.open(r.args.ref[0]).convert('RGB'))
            # 默认用侧面格（第 1 行第 3 列）或整张转身图与首张参考图做数值色彩对照，供快速定位偏色/明暗差
            h2, w3 = pic.shape[0]//2, pic.shape[1]//3
            side_cell = pic[:h2, w3*2:w3*3]
            stats = compare_arrays(side_cell, ref_arr)
            r.meta['refColor'] = stats
            print('相对首张参照(侧格):', stats['summary'])
        if r.errors:
            raise RuntimeError(r.errors[0])


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    group = ap.add_mutually_exclusive_group()
    group.add_argument('species', nargs='?', help='单条鱼，如 clown、cardinal 或 angelfish')
    group.add_argument('--scene', help='真实缸，如 reef；只看主机位')
    ap.add_argument('--motion',action='store_true',help='真实缸加拍相隔 0.25 秒的三帧拼图')
    ap.add_argument('--turn',action='store_true',help='单鱼加拍转身图：正面、斜面、侧面、尾后、背、腹')
    ap.add_argument('--coat',type=int,default=0,help='单鱼看第几种花色，从 0 数')
    ap.add_argument('--ref',nargs='+',default=[],help='实拍参照图，拼在转身图下面')
    ap.add_argument('--base',help='改前那次的输出目录，指定后都和它比')
    ap.add_argument('--port',type=int,default=5195)
    ap.add_argument('--fresh',action='store_true',help='新开干净页面')
    a = ap.parse_args()
    if a.motion and not a.scene:
        ap.error('--motion 需要 --scene 真实缸名')
    if a.scene and (a.scene.startswith('gym_') or not re.fullmatch(r'\w+',a.scene)):
        ap.error('--scene 只接受真实缸名')
    if a.species and not re.fullmatch(r'\w+',a.species):
        ap.error('只接受单个鱼种 ID')
    if (a.turn or a.coat) and not a.species:
        ap.error('--turn 和 --coat 需要鱼种 ID')
    if not 0<=a.coat<12:
        ap.error('--coat 从 0 数，最大 11')
    if a.ref and not a.turn:
        ap.error('--ref 要配 --turn')
    start = Path(os.environ.get('INIT_CWD','.'))        # npm --prefix 会换目录，相对路径按敲命令的地方算
    a.ref, a.base = [str(start/f) for f in a.ref], a.base and str(start/a.base)
    if missing := [f for f in a.ref if not Path(f).is_file()]:
        ap.error(f"找不到参照图 {'、'.join(missing)}")
    a.scene = a.scene or ('gym_fish' if a.species else 'gym_optics')
    a.query = {'species':a.species, **({'coat':a.coat} if a.coat else {})} if a.species else {}
    a.out, a.size = str(ROOT/'.tmp/smoke'/(a.species or a.scene)), '960x540'
    t = time.monotonic()
    hold()
    r = Run(a,['smoke'])
    r.meta['ok'] = False
    try:
        with dev_server(a.port), sync_playwright() as p:
            b = browser(p,r,hold.index,a.fresh)
            try:
                r.open(b)
                r.meta['camera'] = r.ev('({pos:__dt.camera.position.toArray(),tgt:__dt.controls.target.toArray(),fov:__dt.camera.fov})')
                capture(r)
                r.meta['ok'] = True
            finally:
                b.close(r.meta['ok'])
    except Exception as e:
        r.meta['ok'] = False
        r.errors.append(str(e)[:1200])
    finally:
        r.meta['seconds'] = round(time.monotonic()-t,2)
        r.save()
    if not r.meta['ok']:
        print('失败',r.errors[-1],file=sys.stderr)
        return 1
    outputs = 'view.png'+('、motion.png' if a.motion else '')+('、turn.jpg' if a.turn else '')
    sys.path.insert(0,str(TOOLS.parent/'scripts/fish'))
    import motion
    if stale := [i for i in r.meta.get('fish',[]) if motion.matches(i) is False]:
        print(f"注意：{'、'.join(stale)} 的实拍动作与网格对不上，现在是程序步态。运行 scripts/fish/motion.py 重做")
    print(f"{a.species or a.scene} {r.meta['pages'][0]['page']} {r.meta['seconds']} 秒，已出图 {outputs}，仅供开发预览")
    return 0


if __name__=='__main__':
    sys.exit(main())
