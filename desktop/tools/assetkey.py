"""场景缓存键：这口缸会加载的代码块 + 它真正依赖的资产。名单来自 scene-assets.mjs；拿不准就退回全量资产，宁可多跑不漏测。只用标准库，单测不需要显卡"""
import hashlib, json, re, subprocess
from pathlib import Path
DESK = Path(__file__).resolve().parents[1]
KINDS = ('models','textures')                             # 只有这两类按目录挑；assets/ 下其余文件（hdris、以后新加的目录）一律算全局共享
sha = lambda *parts: hashlib.sha256(b'\0'.join(p if isinstance(p,bytes) else p.encode() for p in parts)).hexdigest()[:16]


def asset_needs(scenes, node='node', script=DESK/'tools/scene-assets.mjs'):
    """→ ({场景: 目录集合 或 None=全量}, {场景: 退回原因})"""
    try:
        r = subprocess.run([node,str(script)], capture_output=True, text=True, encoding='utf8', timeout=60)
        if r.returncode: raise ValueError(r.stderr.strip()[-400:])
        d = json.loads(r.stdout); got = {s:d['scenes'].get(s) for s in scenes}
        return {s:set(v) if v else None for s,v in got.items()}, {s:d['reason'].get(s,'名单里没有这口缸') for s,v in got.items() if not v}
    except (OSError,ValueError,KeyError,AttributeError,subprocess.SubprocessError) as e: return dict.fromkeys(scenes), dict.fromkeys(scenes,f'导出资产名单失败：{e}')


def owner(path):
    """资产相对路径 → 所属目录（models/x、textures/y）；全局共享的给 None"""
    p = path.split('/')
    if p[:2]==['models','studio'] and len(p)>3: return '/'.join(p[:3])
    return '/'.join(p[:2]) if p[0] in KINDS and len(p)>2 else None


def scan(assets):
    """资产相对路径 → 大小与修改时间。九缸共用一次扫描，传给 scene_key 的 assets"""
    return {f.relative_to(assets).as_posix():(s.st_size,s.st_mtime_ns) for f in Path(assets).rglob('*') if f.is_file() for s in (f.stat(),)}


def asset_lines(files, need):
    if need is not None and need-{'hdris'}-{owner(k) for k in files}: need = None                 # 名单里有盘上没有的目录：名单不可信
    return sorted(f'{k} {size} {mtime}' for k,(size,mtime) in files.items() if need is None or owner(k) is None or owner(k) in need)


def scene_key(snap, scene, need, desk=DESK, assets=None):
    """代码只算这口缸会加载到的：入口、公共块、自己的场景与缸型，连同这些块带出的样式、工作线程和鱼模型。
    文件名里的内容哈希要抹掉（否则别的缸一改，公共块就变），所以这些附带文件必须按内容另算，只看引用会漏"""
    m = json.loads((snap/'.vite/manifest.json').read_text(encoding='utf8')); shell = re.search(r"shell:'(\w+)'", (desk/f'src/scenes/{scene}.js').read_text(encoding='utf8'))[1]
    own = {f'src/scenes/{scene}.js', f'src/shells/{shell}.js'}; todo, seen, files = ['index.html'], set(), {'index.html'}
    while todo:
        k = todo.pop()
        if k in seen: continue
        seen.add(k); files |= {m[k]['file'], *m[k].get('css',[]), *m[k].get('assets',[])}
        todo += m[k].get('imports',[]); todo += [d for d in m[k].get('dynamicImports',[]) if d in own or not re.match(r'src/(scenes|shells)/', d)]
    plain = lambda b: re.sub(rb'-[\w-]{8}\.(js|css|glb)', rb'.\1', b)
    text = [x for pair in sorted((plain(f.encode()), (snap/f).read_bytes() if f.endswith('.glb') else plain((snap/f).read_bytes())) for f in files) for x in pair]
    page = sorted(f for f in (desk/'public').iterdir() if f.is_file())                             # 直接挂在页面上的脚本（guard.js）不经构建
    return sha(*text, *(x for f in page for x in (f.name,f.read_bytes())), *asset_lines(scan(desk/'public/assets') if assets is None else assets, need))


def undeclared(loaded, need):
    """页面实际请求过、名单里却没有的目录。有就说明名单漏了，这次结果不能记缓存"""
    return [] if need is None else sorted({o for p in loaded if (o := owner(p)) and o not in need})
