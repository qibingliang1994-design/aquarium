"""下载本目录要用的 Poly Haven（CC0）原件到 desktop/.assets-src/models/，按 md5 校验，已有的跳过。
目录结构与 scripts/fetch-assets.mjs 一致，两边可以共用同一份原件。用法：python fetch.py"""
import concurrent.futures as cf, hashlib, json, pathlib, time, urllib.request
HERE = pathlib.Path(__file__).resolve().parent
SRC = HERE.parents[1]/'.assets-src'/'models'

def get(url):
    for i in range(8):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent':'asset-fetch'}), timeout=90) as r: return r.read()
        except OSError as e: err = e; time.sleep(1+i)
    raise SystemExit(f'下载失败 {url}：{err}')
def md5(p): return hashlib.md5(p.read_bytes()).hexdigest() if p.is_file() else None

def job(a):
    f, out = a
    if md5(out)!=f['md5']:
        out.parent.mkdir(parents=True, exist_ok=True); out.write_bytes(get(f['url']))
        if md5(out)!=f['md5']: raise SystemExit(f'md5 不符：{out}')
    return f['size']

def main():
    jobs = []
    for name, info in json.loads((HERE/'sources.json').read_text(encoding='utf8'))['models'].items():
        res, d = info['res'], json.loads(get(f'https://api.polyhaven.com/files/{name}')); g = d['gltf'][res]['gltf']
        jobs.append((g, SRC/name/f'{name}.gltf')); jobs += [(f, SRC/name/rel) for rel, f in g['include'].items()]
        for k, tag in (('Alpha','alpha'), ('Displacement','disp')):
            f = d.get(k, {}).get(res, {}); f = f.get('png') or f.get('jpg')
            if f: jobs.append((f, SRC/name/'textures'/f"{name}_{tag}_{res}{pathlib.Path(f['url']).suffix}"))
    with cf.ThreadPoolExecutor(4) as ex: n = sum(ex.map(job, jobs))
    print(f'原件齐备：{len(jobs)} 个文件，{n/1e6:.0f} MB')

if __name__=='__main__': main()
