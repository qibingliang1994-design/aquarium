"""日常看一张图。默认光学校准，给鱼种就隔离拍一条，--scene 切到一口真实缸。
不构建快照，不读写正式验收缓存。运行 npm run smoke -- --help 查看用法。
"""
import argparse
from contextlib import contextmanager
import json
import re
import socket
import subprocess
import sys
import time
from urllib.request import urlopen

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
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


def compare(r, pic):
    # 同一场景和鱼种的上一次成功帧只供人看，差异本身不阻断。
    for path in sorted(r.out.parent.glob('*/metadata.json'), reverse=True):
        if path.parent>=r.out:
            continue
        try:
            prev = json.loads(path.read_text(encoding='utf8'))
        except (FileNotFoundError,json.JSONDecodeError):
            continue
        if not prev.get('ok') or prev.get('camera')!=r.meta['camera'] or prev['gpu']!=r.meta['gpu'] or prev['pages'][0]['url']!=r.pg.url:
            continue
        if not (path.parent/'view.png').is_file():
            continue
        old = np.asarray(Image.open(path.parent/'view.png'))
        change = (np.abs(pic.astype('i2')-old).max(2)>8).mean()
        r.meta.update(previous=prev['started'], changed=float(change))
        if change:
            Image.fromarray(np.hstack([old,pic])).save(r.out/'compare.jpg',quality=93)
        print(f'较上次变化 {change:.2%}'+('，左旧右新见 compare.jpg' if change else ''))
        break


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
        if ids!=[[r.args.species,1]]:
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
    compare(r,pic)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    group = ap.add_mutually_exclusive_group()
    group.add_argument('species', nargs='?', help='单条鱼，如 clown、cardinal 或 angelfish')
    group.add_argument('--scene', help='真实缸，如 reef；只看主机位')
    ap.add_argument('--motion',action='store_true',help='真实缸加拍相隔 0.25 秒的三帧拼图')
    ap.add_argument('--port',type=int,default=5195)
    ap.add_argument('--fresh',action='store_true',help='新开干净页面')
    a = ap.parse_args()
    if a.motion and not a.scene:
        ap.error('--motion 需要 --scene 真实缸名')
    if a.scene and (a.scene.startswith('gym_') or not re.fullmatch(r'\w+',a.scene)):
        ap.error('--scene 只接受真实缸名')
    if a.species and not re.fullmatch(r'\w+',a.species):
        ap.error('只接受单个鱼种 ID')
    a.scene = a.scene or ('gym_fish' if a.species else 'gym_optics')
    a.query = {'species':a.species} if a.species else {}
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
    outputs = 'view.png、motion.png' if a.motion else 'view.png'
    print(f"{a.species or a.scene} {r.meta['pages'][0]['page']} {r.meta['seconds']} 秒，已出图 {outputs}，仅供开发预览")
    return 0


if __name__=='__main__':
    sys.exit(main())
