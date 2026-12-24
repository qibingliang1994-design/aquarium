"""把装好的桌面版做成一个双击就开的 exe：python -X utf8 tools/portable/build.py [输出.exe] [--home 安装目录] [--no-motion] [--small]
内容取自安装目录，先跑 npm run install:local 才是最新的。第一次打开解到 %LOCALAPPDATA%\\AquariumPortable\\<摘要>（约 2.2 GB，可用 AQ_PORTABLE_DIR 改），以后直接启动。
存档和安装版共用 %APPDATA%\\aquarium-desktop。两种金鱼的实拍动作原许可限非商业研究，要发给别人时加 --no-motion。
--small 压到 1 GB 以内：分辨率不变，JPG 换成 AVIF，PNG 换成无损 WebP，文件名照旧（页面按内容认格式）。首次约 6 分钟，结果存 .tmp/portable，之后只转变了的。"""
import argparse, hashlib, io, json, os, subprocess, sys, tempfile, time, zipfile, zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageChops

HERE = Path(__file__).resolve().parent; ROOT = HERE.parents[2]
HOME = Path(os.environ.get('AQ_INSTALL', 'D:/Program Files/Aquarium'))
CSC = Path(os.environ.get('WINDIR', 'C:/Windows'))/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
PACKED = {'.jpg', '.png', '.webp', '.ktx2'}                                        # 本来就压过，再压只费时间
CACHE = ROOT/'.tmp/portable'; Image.MAX_IMAGE_PIXELS = None
LIMIT = 4*2**30-2**26                                                              # Windows 不运行 4 GB 以上的 exe


def crc(f):
    c = 0
    with open(f, 'rb') as s:
        while b := s.read(1<<20): c = zlib.crc32(b, c)
    return c


def squeeze(f):
    """贴图转成更小的格式，返回要打包的文件。转完反而大的用原件"""
    kind = f.suffix.lower()
    if kind not in ('.jpg', '.png'): return f
    # 鱼身最容易看出差别，给最高档；颜色图次之；法线、粗糙度这些加载时还要压成显卡格式
    q = 85 if f.parent.name.startswith('fish_') else 80 if f.stem=='alb' else 67
    to = CACHE/f'{crc(f):08x}-{f.stat().st_size}-{q if kind==".jpg" else "exact"}'
    if not to.exists():
        with Image.open(f) as im:
            im.load(); b = io.BytesIO()
            if kind=='.jpg': im.save(b, 'AVIF', quality=q, subsampling='4:4:4', speed=7, max_threads=1)
            else:
                im.save(b, 'WEBP', lossless=True, exact=True, quality=60, method=4)
                with Image.open(b) as back:
                    if ImageChops.difference(back.convert('RGBA'), im.convert('RGBA')).getextrema()!=((0, 0),)*4: raise SystemExit(f'{f} 转无损 WebP 后像素变了')
        part = to.with_suffix('.part'); part.write_bytes(b.getvalue()); part.replace(to)
    return to if to.stat().st_size<f.stat().st_size else f


def shrink(files):
    CACHE.mkdir(parents=True, exist_ok=True); out, n, t = {}, 0, time.monotonic()
    with ThreadPoolExecutor(max(2, (os.cpu_count() or 4)*3//5)) as pool:           # 编码时不占全局锁；留几个核给别的程序
        for f, to in zip(files, pool.map(squeeze, files)):
            out[f] = to; n += 1
            if n%100==0: print(f'{n}/{len(files)}，{time.monotonic()-t:.0f} 秒', flush=True)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('out', nargs='?', type=Path, default=Path.home()/'Desktop/水族箱-单文件版.exe'); ap.add_argument('--home', type=Path, default=HOME); ap.add_argument('--no-motion', action='store_true', help='不带两种金鱼的实拍动作，改用程序步态'); ap.add_argument('--small', action='store_true', help='压到 1 GB 以内')
    a = ap.parse_args(); out = a.out.resolve(); t = time.monotonic()
    if ROOT in out.parents: ap.error('别放进项目目录：那里的低完整性标签会让 Electron 起不来')
    if out.suffix.lower()!='.exe': ap.error('输出要以 .exe 结尾')
    if not (a.home/'Aquarium.exe').exists(): ap.error(f'{a.home} 里没有装好的桌面版，先运行 npm run install:local')
    files = sorted(f for f in a.home.rglob('*') if f.is_file() and f.name!='selftest.png' and not (a.no_motion and f.name.endswith('-motion.bin')))
    names = [f.relative_to(a.home).as_posix() for f in files]
    if a.small:
        keep = [i for i, n in enumerate(names) if not (n.endswith('/hgt.jpg') and '/models/' in n and '/moss_base/' not in n)]     # 模型的高度图只在加工时用，页面不读（见 src/assets.js）
        files = [files[i] for i in keep]; names = [names[i] for i in keep]; to = shrink(files); files = [to[f] for f in files]
    with ThreadPoolExecutor(8) as pool: sums = list(pool.map(crc, files))
    build = hashlib.sha256('\n'.join(f'{n} {c:08x}' for n, c in zip(names, sums)).encode()).hexdigest()[:12]
    part = out.with_name(out.name+'.part')
    try:
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp)/'launcher.cs'; src.write_text((HERE/'launcher.cs').read_text('utf8').replace('@BUILD@', build), 'utf8'); stub = Path(tmp)/'stub.exe'
            r = subprocess.run([str(CSC), '/nologo', '/utf8output', '/codepage:65001', '/target:winexe', '/platform:x64', '/optimize+', f'/win32icon:{a.home/"aquarium.ico"}', f'/win32manifest:{HERE/"app.manifest"}',
                '/r:System.IO.Compression.dll', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', f'/out:{stub}', str(src)], capture_output=True, text=True, encoding='utf8', errors='replace')
            if r.returncode: raise SystemExit(f'启动器编译失败\n{r.stdout}{r.stderr}')
            part.write_bytes(stub.read_bytes())
        # 接在 exe 后面写，条目偏移从 exe 开头算，启动器直接把自己当 zip 打开
        with zipfile.ZipFile(part, 'a', zipfile.ZIP_DEFLATED, compresslevel=6) as z:
            for f, n in zip(files, names): z.write(f, n, zipfile.ZIP_STORED if Path(n).suffix.lower() in PACKED else None)
        with zipfile.ZipFile(part) as z:
            if {i.filename:i.CRC for i in z.infolist()}!=dict(zip(names, sums)): raise SystemExit('打包时文件有变动，重跑一次')
        if part.stat().st_size>LIMIT: raise SystemExit('超过 4 GB，Windows 打不开这么大的 exe')
        part.replace(out)
    finally: part.unlink(missing_ok=True)
    commit = json.loads((a.home/'resources/app/package.json').read_text('utf8')).get('commit')
    print(f'{out}\n{out.stat().st_size/2**30:.2f} GB，{len(files)} 个文件，版本 {commit}，摘要 {build}，{time.monotonic()-t:.0f} 秒')


if __name__=='__main__': sys.exit(main())
