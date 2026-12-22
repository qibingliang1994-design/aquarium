"""把桌面版装到这台电脑上：python -X utf8 shell/install.py [安装目录] [--no-build] [--no-icon]
构建网页、连同 Electron 和两种金鱼的实拍动作一起放进安装目录，再在桌面放图标。更新就是再跑一次，只复制变了的文件。
存档、上次的缸和窗口在 %APPDATA%\\aquarium-desktop，不在安装目录里，更新和删除程序都不影响它们。卸载：删掉安装目录和桌面图标。
只给本机用：实拍动作的原许可限非商业研究，装好的目录不要外传。"""
import argparse, json, os, shutil, subprocess, sys, time
from pathlib import Path
from PIL import Image

DESK = Path(__file__).resolve().parents[1]; ROOT = DESK.parent
HOME = Path(os.environ.get('AQ_INSTALL', 'D:/Program Files/Aquarium')); EXE = 'Aquarium.exe'
SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]


def run(cmd, **kw): return subprocess.run(cmd, check=True, text=True, encoding='utf8', errors='replace', **kw)


def mirror(src, dst, *skip):
    """整目录同步，目标里多出来的删掉。不带权限标签：项目目录的低完整性标签会让 Electron 一启动就崩"""
    r = subprocess.run(['robocopy', str(src), str(dst), '/MIR', '/COPY:DAT', '/DCOPY:DAT', '/MT:16', '/R:1', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', *(['/XF', *skip] if skip else [])], capture_output=True, text=True, errors='replace')
    if r.returncode>=8: raise SystemExit(f'复制 {src} 失败（robocopy {r.returncode}）\n{r.stdout[-800:]}')


def ours(home):
    """目录是空的，或者确实是上次装的，才许往里写：同步会删掉多出来的文件"""
    if not home.exists() or not any(home.iterdir()): return True
    try: return json.loads((home/'resources/app/package.json').read_text('utf8')).get('name')=='aquarium-desktop'
    except (OSError, ValueError): return False


def busy(exe):
    if not exe.exists(): return False
    try:
        with open(exe, 'r+b'): return False
    except OSError: return True


def shortcut(home):
    script = """$d=[Environment]::GetFolderPath('Desktop'); $s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d '水族箱.lnk'))
$s.TargetPath=$env:AQ_EXE; $s.WorkingDirectory=$env:AQ_DIR; $s.IconLocation=$env:AQ_ICO; $s.Description='水族箱'; $s.Save(); [Console]::OutputEncoding=[Text.Encoding]::UTF8; $s.FullName"""
    env = {**os.environ, 'AQ_EXE':str(home/EXE), 'AQ_DIR':str(home), 'AQ_ICO':str(home/'aquarium.ico')}
    return run(['powershell', '-NoProfile', '-NonInteractive', '-Command', script], capture_output=True, env=env).stdout.strip()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('home', nargs='?', type=Path, default=HOME); ap.add_argument('--no-build', action='store_true', help='沿用现有 dist'); ap.add_argument('--no-icon', action='store_true', help='不放桌面图标')
    a = ap.parse_args(); home = a.home.resolve(); t = time.monotonic(); app = home/'resources/app'
    if ROOT==home or ROOT in home.parents: ap.error('别装进项目目录：那里的低完整性标签会让 Electron 起不来')
    if not ours(home): ap.error(f'{home} 里有别的东西，换个目录')
    if busy(home/EXE): ap.error('水族箱还开着，先关掉再更新')
    electron = DESK/'node_modules/electron/dist'
    if not (electron/'electron.exe').exists(): ap.error('没有 Electron，先在 desktop 里运行 npm install')
    if not a.no_build: run(['node', str(ROOT/'node_modules/vite/bin/vite.js'), 'build', '--config', 'vite.config.mjs', '--logLevel', 'warn'], cwd=DESK)
    if not (DESK/'dist/index.html').exists(): ap.error('没有构建产物，去掉 --no-build')
    lost = [f'{k}（{n}）' for k, n in (('ryukin', '琉金'), ('ranchu', '兰寿')) if not (DESK/f'.assets-src/{k}-motion.bin').exists()]
    if lost: print(f"注意：缺少实拍动作 {'、'.join(lost)}，装好后用程序步态", file=sys.stderr)
    home.mkdir(parents=True, exist_ok=True)
    mirror(electron/'locales', home/'locales', *[f.name for f in (electron/'locales').glob('*.pak') if f.stem not in ('zh-CN', 'en-US')])
    for f in electron.iterdir():
        if not f.is_file(): continue
        to = home/(EXE if f.name=='electron.exe' else f.name)
        if not to.exists() or to.stat().st_size!=f.stat().st_size or abs(to.stat().st_mtime-f.stat().st_mtime)>2: shutil.copy2(f, to)
    mirror(DESK/'dist', app/'dist', 'selftest.png'); mirror(DESK/'shell', app/'shell', 'install.py', 'start.cjs', 'icon.png')
    (app/'.assets-src').mkdir(exist_ok=True)
    for f in (DESK/'.assets-src').glob('*-motion.bin'):
        if f.name in ('ryukin-motion.bin', 'ranchu-motion.bin'): shutil.copy2(f, app/'.assets-src'/f.name)
    commit = run(['git', 'describe', '--always', '--dirty'], cwd=ROOT, capture_output=True).stdout.strip()
    (app/'package.json').write_text(json.dumps(dict(name='aquarium-desktop', version=json.loads((DESK/'package.json').read_text('utf8'))['version'], main='shell/main.cjs', commit=commit), indent=1), 'utf8')
    icon = Image.open(ROOT/'public/icons/icon-512.png').convert('RGBA'); icon.save(home/'aquarium.ico', sizes=[(s, s) for s in SIZES]); icon.resize((256, 256), Image.Resampling.LANCZOS).save(app/'shell/icon.png')
    link = '' if a.no_icon else shortcut(home)
    size = sum(f.stat().st_size for f in home.rglob('*') if f.is_file())/2**30
    print(f'已装到 {home}，{size:.2f} GB，版本 {commit}，{time.monotonic()-t:.0f} 秒'+(f'\n图标 {link}' if link else ''))


if __name__=='__main__': main()
