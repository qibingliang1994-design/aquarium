"""下载鱼类素材到 desktop/.assets-src/fish/<名字>/，按 md5 校验，已有的跳过：扫描原件（Sketchfab，CC0，要令牌）与照片（Wikimedia Commons，不要令牌）。
  python -X utf8 scripts/fish/fetch.py [名字 ...] [--token-file 文件]
令牌也可以放环境变量 SKETCHFAB_TOKEN。令牌只发给 api.sketchfab.com，不落盘、不打印；许可不是 CC0 的一律拒绝。"""
import hashlib, http.client, io, json, os, sys, time, urllib.error, urllib.request, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent; ROOT = HERE.parents[1]; OUT = ROOT/'.assets-src'/'fish'; LIST = HERE/'sources.json'
API = 'https://api.sketchfab.com/v3/models/'

def get(url, token=None, timeout=60, renew=None):
    """断线时从已收到的位置续传（对象存储支持 Range）。下载地址几分钟就过期：过期了用 renew() 换新地址接着下"""
    h = {'User-Agent':'asset-fetch', **({'Authorization':f'Token {token}'} if token else {})}; got = bytearray(); t0 = time.time()
    while time.time()-t0<5400:
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={**h, **({'Range':f'bytes={len(got)}-'} if got else {})}), timeout=timeout) as r:
                if got and r.status!=206: got.clear()
                total = len(got)+int(r.headers.get('Content-Length') or -len(got))
                while b := r.read(1<<18): got += b
                if len(got)>=total: return bytes(got)
        except urllib.error.HTTPError as e:
            if e.code in (401, 403) and not renew: raise SystemExit(f'Sketchfab 拒绝访问（{e.code}）：令牌不对或没有下载权限')
            if e.code in (401, 403): url = renew()
            elif e.code!=429 and e.code<500: raise
        except (OSError, http.client.HTTPException): pass
        time.sleep(2)
    raise SystemExit('下载太慢或反复中断，稍后再试')

def unpack(blob, to, missing_only=False):
    """压缩包里的路径不可信：只取普通文件，拒绝跳出目录的名字"""
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        for i in z.infolist():
            p = (to/i.filename).resolve()
            if i.is_dir(): continue
            if to.resolve() not in p.parents: raise SystemExit(f'压缩包里有越界路径：{i.filename}')
            if missing_only and p.is_file(): continue
            p.parent.mkdir(parents=True, exist_ok=True); p.write_bytes(z.read(i))

def main(args):
    token = os.environ.get('SKETCHFAB_TOKEN')
    if '--token-file' in args: k = args.index('--token-file'); token = Path(args[k+1]).read_text('utf8').strip(); del args[k:k+2]
    doc = json.loads(LIST.read_text('utf8')); scans, photos = doc['scans'], doc.get('photos', {}); bad = [n for n in args if n not in scans and n not in photos]
    if bad: raise SystemExit(f'清单里没有：{bad}')
    for name in args or [*scans, *photos]:
        if name in photos:
            s = photos[name]; f = OUT/name/'raw'/s['as']
            if f.is_file() and s['md5']==hashlib.md5(f.read_bytes()).hexdigest():
                print(f'{name}：已有')
            else:
                b = get(s['file']); f.parent.mkdir(parents=True, exist_ok=True)
                if hashlib.md5(b).hexdigest()!=s['md5']: raise SystemExit(f'{name}：md5 不符，原图可能被换过')
                f.write_bytes(b); print(f"{name}：照片 {len(b)/1e6:.1f} MB，{s['license']}，{s['author']}", flush=True)
            if 'sideMd5' in s or 'trunkMd5' in s:
                from side import prepare
                if 'sideMd5' in s: prepare(name, f, s['sideMd5'])
                if 'trunkMd5' in s: prepare(name, f, s['trunkMd5'], trunk=True)
            continue
        s = scans[name]; to = OUT/name; pack = to/f"{s['uid']}.zip"
        if pack.is_file() and s.get('md5')==hashlib.md5(b:=pack.read_bytes()).hexdigest():
            unpack(b, to/'raw', missing_only=True)
            print(f'{name}：已有'); continue
        if not token: raise SystemExit('缺少 Sketchfab 令牌：--token-file 或环境变量 SKETCHFAB_TOKEN')
        info = json.loads(get(API+s['uid'])); lic = (info.get('license') or {}).get('slug')
        if lic!='cc0': raise SystemExit(f'{name} 的许可是 {lic}，不是 CC0')
        link = lambda: json.loads(get(API+s['uid']+'/download', token)); d = link(); f = 'source' if 'source' in d else 'gltf'
        b = get(d[f]['url'], renew=lambda: link()[f]['url']); md5 = hashlib.md5(b).hexdigest()
        if s.get('md5') and s['format']==f and s['md5']!=md5: raise SystemExit(f'{name}：md5 不符')
        to.mkdir(parents=True, exist_ok=True); pack.write_bytes(b); unpack(b, to/'raw')
        s.update(title=info['name'], url=info['viewerUrl'], faces=info['faceCount'], format=f, md5=md5, bytes=len(b)); LIST.write_text(json.dumps(doc, ensure_ascii=False, indent=2)+'\n', 'utf8')
        print(f"{name}：{f} {len(b)/1e6:.1f} MB，可选 {sorted(d)}", flush=True)

if __name__=='__main__': main(sys.argv[1:])
