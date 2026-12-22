"""实拍动作一条命令重做：导出当前网格 → WSL 里跟踪前景、生成 46 帧动作 → 烘焙到 .assets-src。
  python -X utf8 scripts/fish/motion.py ranchu           网格改过就要重跑，约两分钟，占一个显卡槽
  python -X utf8 scripts/fish/motion.py ranchu --check   只看现有动作和网格对不对得上，不跑模型
片段登记在 motion.json：video、start、stride；给了 box（首帧里鱼的 x0,y0,x1,y1）就先用 SAM 2 分离前景。
动作逐顶点对应网格，换片段或换鱼都不能套用旧轨迹。ActionMeshV2 的输出仅限非商业研究，产物不入 Git。
环境在本机 .tmp/amv2（setenv.sh、src、SAM 2 权重）与 WSL 的 ~/amv2（模型权重），可用 AQ_AMV2、AQ_WSL 改位置和发行版"""
import argparse
import json
import os
import shutil
import struct
import subprocess
import sys
import time
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
DESK, ROOT = HERE.parents[1], HERE.parents[2]
STUDIO, CLIPS = DESK/'public/assets/models/studio', json.loads((HERE/'motion.json').read_text('utf8'))
AMV2 = Path(os.environ.get('AQ_AMV2', ROOT/'.tmp/amv2'))
FRAMES = 46


def target(name):
    return DESK/'.assets-src'/('ryukin-motion.bin' if name=='gold' else f'{name}-motion.bin')


def mesh(name):
    """→ (glTF 描述, 二进制, 顶点视图)。改顶点视图就是改二进制"""
    d = STUDIO/f'fish_{name}'
    doc, data = json.loads((d/f'fish_{name}.gltf').read_text('utf8')), bytearray((d/f'fish_{name}.bin').read_bytes())
    def view(key):
        a = doc['accessors'][doc['meshes'][0]['primitives'][0]['attributes'][key]]
        offset = doc['bufferViews'][a['bufferView']].get('byteOffset',0)+a.get('byteOffset',0)
        return a, np.frombuffer(data,'<f4',a['count']*3,offset).reshape(-1,3)
    return doc, data, view


def matches(name):
    """现有动作的首帧是不是当前网格。没有动作文件或没有这种鱼的片段返回 None"""
    f = target(name)
    if name not in CLIPS or not f.exists() or not (STUDIO/f'fish_{name}').exists(): return None
    rest = mesh(name)[2]('POSITION')[1]
    if f.stat().st_size!=FRAMES*len(rest)*8*4: return False
    return bool(np.allclose(np.fromfile(f,'<f4',len(rest)*8).reshape(-1,8)[:,:3],rest,atol=1e-5))


def export(name, out):
    """项目鱼头朝 +X，模型要求首帧姿态与视频一致，绕竖轴转半圈再存成 GLB"""
    doc, data, view = mesh(name)
    for key in ('POSITION','NORMAL'):
        a, points = view(key)
        points[:,[0,2]] *= -1
        if key=='POSITION': a.update(min=points.min(0).tolist(),max=points.max(0).tolist())
    doc['buffers'] = [dict(byteLength=len(data))]
    pad = lambda b,x: bytes(b)+x*(-len(b)%4)
    chunk = lambda b,kind: struct.pack('<I4s',len(b),kind)+b
    body = chunk(pad(json.dumps(doc).encode(),b' '),b'JSON')+chunk(pad(data,b'\0'),b'BIN\0')
    out.write_bytes(struct.pack('<4sII',b'glTF',2,len(body)+12)+body)


def linux(path):
    p = Path(path).resolve()
    return f"/mnt/{p.drive[0].lower()}{p.as_posix()[2:]}"


def generate(name, work):
    clip = CLIPS[name]; video = ROOT/clip['video']
    for f in (video, AMV2/'setenv.sh'):
        if not f.exists(): sys.exit(f'缺少 {f}')
    export(name, work/'input.glb')
    job = {**clip, 'frames':FRAMES, 'video':linux(video), 'asset':linux(work/'input.glb'), 'out':linux(work), 'sam':linux(AMV2/'ranchu-set/rev/sam')}
    (work/'job.json').write_text(json.dumps(job,ensure_ascii=False,indent=1),'utf8')
    distro = ['-d',os.environ['AQ_WSL']] if 'AQ_WSL' in os.environ else []
    # 路径走参数传进去，不拼进命令文本
    cmd = ['wsl.exe',*distro,'--exec','bash','-lc','cd "$1" && source setenv.sh && python "$2" "$3"','motion',linux(AMV2),linux(HERE/'motion_wsl.py'),linux(work/'job.json')]
    sys.path.insert(0,str(DESK/'tools'))
    import slot
    slot.hold()
    with (work/'run.log').open('w',encoding='utf8') as log:
        if subprocess.run(cmd,stdout=log,stderr=subprocess.STDOUT).returncode:
            log.flush(); sys.exit(f"生成动作失败，见 {work/'run.log'}\n{(work/'run.log').read_text('utf8',errors='replace')[-1500:]}")


def main():
    ap = argparse.ArgumentParser(description=__doc__,formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('name',choices=sorted(CLIPS)); ap.add_argument('--check',action='store_true')
    a = ap.parse_args()
    if a.check:
        ok = matches(a.name)
        print(f"{a.name} "+{None:'还没有动作文件',True:'动作与网格一致',False:'动作与网格对不上，页面会退回程序步态'}[ok])
        return 0 if ok else 1
    from ryukin_motion import bake
    t = time.time(); work = ROOT/'.tmp/fish/motion'/a.name; work.mkdir(parents=True,exist_ok=True)
    generate(a.name,work)
    if target(a.name).exists(): shutil.copy2(target(a.name),work/'previous.bin')        # 新动作不如旧的，复制回去就行
    bake(work/'vertices.npy',a.name)
    print(f"{a.name} 动作已更新，{time.time()-t:.0f} 秒。先看 {work/'track.jpg'} 里的跟踪轮廓，再用 smoke --scene garden --motion 看实缸")
    return 0


if __name__=='__main__': sys.exit(main())
