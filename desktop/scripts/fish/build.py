"""重做的鱼：原始素材 → public/assets/models/fish_<鱼种>/。 python -X utf8 scripts/fish/build.py [鱼种 …] [--force]
扫描路线：fetch.py（Sketchfab，需令牌，已下载的跳过）→ shape.py、bake.py（Blender）→ compose.py。照片路线：photo.py → compose.py
需要 Blender 5.3（环境变量 BLENDER 可改路径）、Python 3.11+、numpy、Pillow。中间产物在 .tmp/fish/<鱼种>，每种约 1 分钟"""
import argparse, os, shutil, subprocess, sys
from pathlib import Path
from common import HERE, OUT, RAW, cfg

BLENDER = os.environ.get('BLENDER', r'D:\Blender\blender-5.3.0-windows-x64\blender.exe')

# 有的发行版（如 LibreOffice 自带 Python）sys.executable 指到目录，子进程会起不来
PY = sys.executable if os.path.isfile(sys.executable) else shutil.which('python') or shutil.which('python3')


def run(cmd, what):
    r = subprocess.run(list(map(str, cmd)), capture_output=True, text=True, encoding='utf8', errors='replace')
    if r.returncode: sys.exit(f'{what} 失败\n{(r.stdout+r.stderr)[-3000:]}')
    print(what, (r.stdout.strip().splitlines() or [''])[-1][:200], flush=True)


def stale(name):
    """产物比脚本和参数旧就重做"""
    d = OUT/f'fish_{name}'; need = [d/f for f in (f'fish_{name}.gltf', f'fish_{name}.bin', 'alb.webp', 'nor.jpg', 'orm.jpg')]
    return not all(f.exists() for f in need) or min(f.stat().st_mtime for f in need)<max(f.stat().st_mtime for f in [*(HERE/f for f in ('common.py', 'shape.py', 'bake.py', 'photo.py', 'compose.py') if (HERE/f).exists()), HERE/'species'/f'{name}.json'])


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument('names', nargs='*'); ap.add_argument('--force', action='store_true'); a = ap.parse_args()
    for n in a.names or sorted(p.stem for p in (HERE/'species').glob('*.json')):
        if not a.force and not stale(n): print(n, '已是最新'); continue
        C = cfg(n)
        raw = RAW/C['photo']['file'] if 'photo' in C else RAW/C['scan']/'raw'
        if not raw.exists(): run([PY, '-X', 'utf8', HERE/'fetch.py', raw.relative_to(RAW).parts[0]], f'{n} 下载')          # 照片直接下；扫描没有令牌时会报错说明
        if 'photo' in C: run([PY, '-X', 'utf8', HERE/'photo.py', n], f'{n} 照片')
        else:
            for s in ('shape.py', 'bake.py'): run([BLENDER, '-b', '--factory-startup', '--python-exit-code', '1', '-P', HERE/s, '--', n], f'{n} {s}')
        run([PY, '-X', 'utf8', HERE/'compose.py', n], f'{n} 合成')


if __name__=='__main__': main()
