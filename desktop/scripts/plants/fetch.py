"""取实拍叶片原件到 desktop/.assets-src/（不入 Git），已有且校验一致的跳过。
  leafsets：ambientCG 叶片图集（CC0），整包 sha256 钉在 sources.json；官方单连接很慢，分段并行下
  models：  Poly Haven 扫描植物（CC0），按接口给的 md5 校验，目录与 scripts/fetch-assets.mjs 一致，可共用
用法：python fetch.py [--pin]   （--pin：把新增图集的 sha256 写回 sources.json）"""
import concurrent.futures as cf, hashlib, io, json, pathlib, sys, time, urllib.request, zipfile
HERE = pathlib.Path(__file__).resolve().parent
SRC = HERE.parents[1]/'.assets-src'
KEEP = ('Color', 'Displacement', 'NormalGL', 'Opacity', 'Roughness')
CHUNK = 1 << 20

def get(url, rng=None):
    err = None
    for i in range(8):
        try:
            h = {'User-Agent':'asset-fetch', **({'Range':f'bytes={rng[0]}-{rng[1]}'} if rng else {})}
            with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=60) as r: return r.read(), r
        except OSError as e: err = e; time.sleep(1+i)
    raise SystemExit(f'下载失败 {url}：{err}')

def segmented(url):
    _, r = get(url, (0, 0)); url = r.url; size = int(r.headers['Content-Range'].split('/')[1])
    with cf.ThreadPoolExecutor(12) as ex: parts = ex.map(lambda a: get(url, (a, min(a+CHUNK, size)-1))[0], range(0, size, CHUNK))
    b = b''.join(parts)
    if len(b)!=size: raise SystemExit(f'长度不符 {url}')
    return b

def leafset(name, info, pin):
    d, stamp = SRC/'leafsets'/name, SRC/'leafsets'/name/'.sha256'
    if info.get('sha256') and stamp.is_file() and stamp.read_text()==info['sha256']: return
    b = segmented(f"https://ambientcg.com/get?file={name}_{info['res']}-JPG.zip"); sha = hashlib.sha256(b).hexdigest()
    if pin: info['sha256'] = sha
    elif sha!=info.get('sha256'): raise SystemExit(f'{name} sha256 不符：{sha}')
    d.mkdir(parents=True, exist_ok=True); z = zipfile.ZipFile(io.BytesIO(b))
    for k in KEEP:
        f = f"{name}_{info['res']}-JPG_{k}.jpg"
        if f in z.namelist(): (d/f).write_bytes(z.read(f))
    stamp.write_text(sha); print(name, f'{len(b)/1e6:.1f} MB', flush=True)

def scan(name, res):
    d = json.loads(get(f'https://api.polyhaven.com/files/{name}')[0]); g = d['gltf'][res]['gltf']
    jobs = [(g, f'{name}.gltf')]+[(f, rel) for rel, f in g['include'].items()]
    for k, tag in (('Alpha','alpha'), ('Displacement','disp')):
        f = d.get(k, {}).get(res, {}); f = f.get('png') or f.get('jpg')
        if f: jobs.append((f, f"textures/{name}_{tag}_{res}{pathlib.Path(f['url']).suffix}"))
    for f, rel in jobs:
        p = SRC/'models'/name/rel
        if p.is_file() and hashlib.md5(p.read_bytes()).hexdigest()==f['md5']: continue
        b, _ = get(f['url'])
        if hashlib.md5(b).hexdigest()!=f['md5']: raise SystemExit(f'md5 不符：{p}')
        p.parent.mkdir(parents=True, exist_ok=True); p.write_bytes(b); print(p.name, flush=True)

def main():
    p = HERE/'sources.json'; s = json.loads(p.read_text(encoding='utf8')); pin = '--pin' in sys.argv
    for n, i in s['leafsets'].items(): leafset(n, i, pin)
    for n, i in s['models'].items(): scan(n, i['res'])
    if pin: p.write_text(json.dumps(s, ensure_ascii=False, indent=1)+'\n', encoding='utf8', newline='\n')
    print('原件齐备')
if __name__=='__main__': main()
