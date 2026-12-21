"""重做的鱼：原始素材 → public/assets/models/fish_<鱼种>/。 python -X utf8 scripts/fish/build.py [鱼种 …] [--force]
扫描路线：fetch.py（Sketchfab，需令牌，已下载的跳过）→ shape.py、bake.py（Blender）→ compose.py。照片路线：photo.py → compose.py
需要 Blender 5.3（环境变量 BLENDER 可改路径）、Python 3.11+、numpy、Pillow。中间产物在 .tmp/fish/<鱼种>，每种约 1 分钟"""
import argparse, hashlib, importlib, io, json, os, shutil, subprocess, sys
from pathlib import Path
from common import HERE, OUT, RAW, TMP, cfg
from tempfile import mkdtemp
from ornamental import COATS, material_keys

BLENDER = os.environ.get('BLENDER', r'D:\Blender\blender-5.3.0-windows-x64\blender.exe')

# 有的发行版（如 LibreOffice 自带 Python）sys.executable 指到目录，子进程会起不来
PY = sys.executable if os.path.isfile(sys.executable) else shutil.which('python') or shutil.which('python3')


def run(cmd, what):
    r = subprocess.run(list(map(str, cmd)), capture_output=True, text=True, encoding='utf8', errors='replace')
    if r.returncode: sys.exit(f'{what} 失败\n{(r.stdout+r.stderr)[-3000:]}')
    print(what, (r.stdout.strip().splitlines() or [''])[-1][:200], flush=True)


# 各个体的实拍花纹模块同时列出它需要的原片，下载和时效检查用同一份登记。
MARKS = {'pearl':'pearl', 'mandarin':'mandarin', 'angelfish':'angel_marks', 'panda':'panda', 'bannerfish':'banner'}


def stale(name):
    """产物比脚本和参数旧就重做"""
    d = OUT/f'fish_{name}'; need = [d/f for f in (f'fish_{name}.gltf', f'fish_{name}.bin', 'alb.webp', 'nor.jpg', 'orm.jpg')]
    scripts = ['common.py', 'shape.py', 'bake.py', 'side.py', 'photo.py', 'rays.py', 'compose.py']
    if name in ('koi','gold'): scripts += ['coats.py', 'sources.json']
    if name in MARKS: scripts += [MARKS[name]+'.py', 'coats.py', 'sources.json']
    if name=='koi': scripts += ['koi_side.py']
    scripts += [v['file'] for v in cfg(name).get('photo', {}).get('views', {}).values()]
    return not all(f.exists() for f in need) or min(f.stat().st_mtime for f in need)<max(f.stat().st_mtime for f in [*(HERE/f for f in scripts), HERE/'species'/f'{name}.json'])


def build_studio(name, force):
    """默认的独立鱼不入 Git，新工作区也要随 assets:fish 生成。"""
    d = OUT/'studio'/f'fish_{name}'
    files = [d/f for f in (f'fish_{name}.gltf', f'fish_{name}.bin', 'alb.webp', 'nor.jpg', 'orm.jpg')]
    mesh = 'clown_studio.py' if name=='clown' else 'tropical_studio.py'
    maps = 'ornamental_maps.py' if name in COATS else f'{name}_maps.py'
    scripts = [HERE/f for f in (mesh, maps, 'studio_mesh.py', 'clown_mesh.mjs', 'eyemap.py', 'orbit.py', 'objnoise.py')]
    if name in COATS:
        scripts.append(HERE/'ornamental.py')
        scripts.extend(HERE/'refs'/f'studio-{key}.jpg' for key in material_keys(name))
    if not force and all(f.exists() for f in files) and min(f.stat().st_mtime for f in files)>=max(f.stat().st_mtime for f in scripts):
        return
    run([PY, '-X', 'utf8', HERE/maps, *([name] if name in COATS else [])], f'{name} 独立图集')
    TMP.mkdir(parents=True, exist_ok=True)
    source = Path(mkdtemp(prefix=f'{name}-', dir=TMP))/f'{name}.blend'
    args = [] if name=='clown' else [name]
    run([BLENDER, '-b', '--factory-startup', '--python-exit-code', '1', '-P', HERE/mesh, '--', *args, source], f'{name} 独立模型')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument('names', nargs='*'); ap.add_argument('--force', action='store_true')
    ap.add_argument('--legacy',action='store_true',help='构建旧版对照（仅有 Phase 4 配置的鱼种）')
    a = ap.parse_args()
    legacy = {p.stem for p in (HERE/'species').glob('*.json')}
    for n in a.names or sorted(legacy if a.legacy else legacy.union(COATS)):
        if not a.legacy and (n in COATS or n in ('cardinal','clown','angelfish')):
            build_studio(n,a.force)
            if n in COATS: continue
        if n not in legacy: ap.error(f'没有旧版配置：{n}')
        if not a.force and not stale(n): print(n, '已是最新'); continue
        C = cfg(n)
        raw = RAW/C['photo']['file'] if 'photo' in C else RAW/C['scan']/'raw'
        if n=='koi':
            # 鲤扫描做侧图，五张锦鲤照片只定花色。
            from koi_side import koi_side
            expected = json.loads((HERE/'sources.json').read_text('utf8'))['scans']['carp']['koiSideMd5']
            if not raw.exists() or hashlib.md5(raw.read_bytes()).hexdigest()!=expected:
                run([PY, '-X','utf8', HERE/'fetch.py', 'carp'], '鲤标本')
                buf = io.BytesIO(); koi_side(RAW).save(buf, 'PNG')
                if hashlib.md5(buf.getvalue()).hexdigest()!=expected: sys.exit('锦鲤侧图散列不符')
                raw.parent.mkdir(exist_ok=True, parents=True); raw.write_bytes(buf.getvalue())
        if n in MARKS:
            sources = importlib.import_module(MARKS[n]).SOURCES
            run([PY, '-X', 'utf8', HERE/'fetch.py', *sources], f'{n} 花纹')
        if C.get('coats'):
            run([PY, '-X','utf8', HERE/'fetch.py', *(c['source'] for c in C['coats'] if 'source' in c)], f'{n} 花色')
        # 正侧图和去遮挡躯干图分别校验，缺任一张时从本地原片恢复。
        if not raw.exists() or C.get('photo',{}).get('trunk'):
            run([PY, '-X', 'utf8', HERE/'fetch.py', raw.relative_to(RAW).parts[0]], f'{n} 下载')          # 照片直接下；扫描没有令牌时会报错说明
        if 'photo' in C: run([PY, '-X', 'utf8', HERE/'photo.py', n], f'{n} 照片')
        else:
            for s in ('shape.py', 'bake.py'): run([BLENDER, '-b', '--factory-startup', '--python-exit-code', '1', '-P', HERE/s, '--', n], f'{n} {s}')
        run([PY, '-X', 'utf8', HERE/'compose.py', n], f'{n} 合成')


if __name__=='__main__': main()
