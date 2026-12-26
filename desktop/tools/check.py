"""一条命令验收。自动打快照、起服务、并行排队，没改到的缸直接用上次结果。
  日常改动先用 npm run smoke 取一帧。这里仅做真实缸专项复核和定稿验收。
  python tools/check.py quick [场景...]          多机位复核：四机位拼图 + 与上次的差异 + T6.1（公共代码改动只跑三口代表缸）
  python tools/check.py full [场景...]           定稿：全部条款 + 鱼群穿模，哪条过期跑哪条
  python tools/check.py perf [场景...]           4K 正式循环，独占显卡；也只跑过期的
  python tools/check.py perf --top 3             改完先摸底：每缸只测上次最慢的 3 个机位；不记缓存，不能当定稿结论
  python tools/check.py flicker [场景...]        T6.2 抗闪烁，默认动态最密的三缸；动过 TAA、鱼、水草或颗粒，定稿时才跑
  python tools/check.py flicker --fast [场景...] 抗闪烁快查：桌面版改前对改后，自动挑受影响的缸，最多三口；只作提示，不记缓存，不能当定稿结论
  结论分三类：通过；已知豁免（waivers.json 登记，且每次用原始数据核验过前提）；新增未过 / 出错。默认只有第三类返回 1，--strict 按原始条款全绿才返回 0
  附加：--tag 任务名（多个任务同时跑时各自的拼图与对比互不覆盖）　--only T5.3,3.4 只跑这些条款　--force 不用缓存　--jobs 3　--plan 只列要跑什么和沿用的结论　--allow-dirty-env 性能测试不管环境是否安静（只供参考，不记缓存）
缓存键 = 该缸实际会加载的代码（构建产物，去掉注释与文件名哈希）+ 它依赖的资产（assetkey.py）+ 机位表 + 该条款的工具代码。结果在 .tmp/check/"""
import argparse, io, json, os, re, shutil, subprocess, sys, tarfile, threading, time
from concurrent.futures import ThreadPoolExecutor
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
import numpy as np
from PIL import Image
sys.dont_write_bytecode = True
import live, waivers
from assetkey import asset_needs, scan, scene_key, sha, undeclared
from driver import TOOLS, ROOT, cameras
from quiet import DIRTY

DESK, OUT, PY = TOOLS.parent, ROOT/'.tmp/check', shutil.which('python')
SCENES = re.findall(r"^  (\w+):\(\) => import", (DESK/'src/scenes/index.js').read_text(encoding='utf8'), re.M)
LEAD = ['classic','reef','iwagumi']                       # 公共代码改动时的代表缸：有框淡水、海水珊瑚、无框超白
VIEWS = ['cam_hero','cam_wood_root','cam_oblique_45','cam_plant_macro']
TOOL = {'T1.2':'spill','T1.3①':'bounce','T1.3②':'emission','T1.3③':'penumbra','T2.2':'tiling','T3.1':'vein','T4.1':'wetline','T5.1':'waves','T5.3':'caustic','T6.1':'clip','T6.2':'flicker','3.4':'fish'}
FLICK = ['classic','planted','reef']
# 自然水域没有缸、柜、灯架和墙：漏光、反弹、灯带半影、水线、缸面波纹这些条款没有被测对象，只跑出图、动态和零穿模
OPEN_WATER = set(re.findall(r"(\w+):\{ W:", (DESK/'src/dims.js').read_text(encoding='utf8')))


def has_sand(scene):
    from tiling import SAND
    return scene in SAND


def has_leaf(scene):
    from vein import LEAF
    return scene in LEAF


def clauses(scene):
    if scene in OPEN_WATER: return ['T6.1','3.4']
    return [k for k in TOOL if k!='T6.2' and not (k=='T3.1' and not has_leaf(scene)) and not (k=='T2.2' and not has_sand(scene))]


def snapshot(desk=DESK):
    """构建到临时目录再按内容改名：同样的代码只有一份快照，测试期间随便改源码"""
    tmp = OUT/f'build-{os.getpid()}'; conf = OUT/f'build-{os.getpid()}.mjs'; OUT.mkdir(parents=True, exist_ok=True)
    conf.write_text(f"import base from {json.dumps((desk/'vite.config.mjs').as_uri())};\nexport default {{ ...base, publicDir:false, build:{{ ...base.build, outDir:{json.dumps(tmp.as_posix())}, assetsDir:'js', manifest:true, rollupOptions:{{ input:{{ index:'index.html', capsule:'tools/capsule.js' }}, preserveEntrySignatures:'exports-only', output:{{ entryFileNames:c=>c.name==='capsule' ? 'tools/capsule.js' : 'js/[name]-[hash].js' }} }} }} }};\n", encoding='utf8')
    r = subprocess.run(['node',str(ROOT/'node_modules/vite/bin/vite.js'),'build','--config',str(conf),'--logLevel','error'], cwd=desk, capture_output=True, text=True, encoding='utf8'); conf.unlink()
    if r.returncode: sys.exit('构建失败\n'+r.stderr[-3000:])
    files = {f.relative_to(tmp).as_posix():f.read_bytes() for f in sorted(tmp.rglob('*')) if f.is_file()}
    snap = OUT/('snap-'+sha(*[x for kv in files.items() for x in kv]))
    try: tmp.rename(snap)
    except OSError: shutil.rmtree(tmp)                     # 已有同样的快照，或别的任务刚好抢先建好
    os.utime(snap)
    for old in sorted(OUT.glob('snap-*'), key=lambda p:p.stat().st_mtime)[:-4]:                  # 快照里没有目录联接，可以直接删；3 小时内的可能还有别的任务在用
        if time.time()-old.stat().st_mtime>10800: shutil.rmtree(old, ignore_errors=True)
    return snap


def serve(snap, *, offline=None):
    """快照里的代码 + 仓库里的资产。顺便按场景记下页面真正请求了哪些资产，用来核对名单"""
    loaded = {}
    class H(SimpleHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'
        extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js':'text/javascript', '.mjs':'text/javascript', '.json':'application/json', '.glb':'model/gltf-binary'}
        def do_GET(self):
            if offline is not None and offline.is_set():
                self.close_connection = True   # 离线回归：浏览器及其 Service Worker 均不能再从源站取到文件
                return
            p = urlparse(self.path).path.lstrip('/')
            if p.startswith('assets/'): loaded.setdefault(parse_qs(urlparse(self.headers.get('Referer','')).query).get('scene',['?'])[0], set()).add(p[7:])
            super().do_GET()
        def end_headers(self): self.send_header('Cache-Control','no-cache'); super().end_headers()      # 每次都来问一声（没变就 304），否则浏览器缓存会让上面的记录漏项
        def translate_path(self, path):
            p = path.split('?')[0].split('#')[0].lstrip('/') or 'index.html'; base = snap if (snap/p).exists() else DESK/'public'; f = (base/p).resolve()
            return str(f if f.is_relative_to(base.resolve()) else base/'404')
        def log_message(self, *a): pass
    class S(ThreadingHTTPServer): request_queue_size, daemon_threads = 256, True            # 默认只排 5 个，三路页面同时加载会被拒连，误判成条款未过
    s = S(('127.0.0.1', 0), H); threading.Thread(target=s.serve_forever, daemon=True).start(); return s.server_port, loaded


def changed():
    """桌面页面的源码相对 HEAD 有没有改动"""
    return bool(subprocess.run(['git','status','--porcelain','--','desktop/src','desktop/index.html','desktop/public','src','public/fish-models'], cwd=ROOT, capture_output=True, text=True).stdout.strip())


def old_snapshot(rev):
    """把某个提交的源码取到 .tmp 里构建。素材不在 Git 里，两边都用现在的；只改素材的对照用 fishshot.py --sway"""
    r = subprocess.run(['git','rev-parse','--verify','--short=12',rev+'^{commit}'], cwd=ROOT, capture_output=True, text=True)
    if r.returncode: sys.exit(f'没有这个提交：{rev}')
    home = OUT/f'rev-{os.getpid()}'; shutil.rmtree(home, ignore_errors=True)
    data = subprocess.run(['git','archive',r.stdout.strip(),'desktop','src','public/fish-models','package.json'], cwd=ROOT, capture_output=True, check=True).stdout
    try:
        with tarfile.open(fileobj=io.BytesIO(data)) as t: t.extractall(home, filter='data')
        return snapshot(home/'desktop'), r.stdout.strip()
    finally: shutil.rmtree(home, ignore_errors=True)


def pick_fast(hit):
    """受影响的缸不超过三口就全跑；再多说明动了公共代码，先跑抗闪烁的三口代表缸，不够再按顺序补"""
    if len(hit)<=3: return list(hit), []
    go = ([s for s in FLICK if s in hit]+[s for s in hit if s not in FLICK])[:3]
    return go, [s for s in hit if s not in go]


def fast(a, snap, keys, need, assets):
    """抗闪烁快查。基准默认取 HEAD；源码没有未提交的改动时取上一个提交"""
    t0 = time.time(); base, rev = old_snapshot(a.base or ('HEAD' if changed() else 'HEAD~1'))
    was = {s:scene_key(base, s, need[s], assets=assets) for s in SCENES}; hit = [s for s in SCENES if was[s]!=keys[s]]
    go, held = (a.scenes, []) if a.scenes else pick_fast(hit)
    print(f"基准 {rev}　受影响 {len(hit)} 缸，跑 {'、'.join(go) or '无'}"+(f"　其余留到定稿：{'、'.join(held)}" if held else ''), flush=True)
    if a.plan or not go: return 0
    live.stop(); port, _ = serve(snap); old, _ = serve(base); lock = threading.Lock()

    def one(s):
        t = time.time(); root = OUT/'runs'/s/'fast'; r = tool('tools/flicker_fast.py', root, '--scene', s, '--port', port, '--base-port', old); p = newest(root, 'fast.json')
        d = json.loads(p.read_text(encoding='utf8')) if p and p.stat().st_mtime>=t and not r.returncode else None
        with lock:
            print(f"{'出错' if d is None else '没看到新闪烁' if d['passed'] else '可疑'}　{s}　{time.time()-t:.0f}s"+('　'+(r.stdout+r.stderr)[-1200:] if d is None else ''), flush=True)
            for k,v in (d or {}).get('segments',{}).items():
                if not v['comparable']: print(f'  {k}　鱼的动作或数量变了，只比了全屏统计', flush=True)
                if not v['passed']: print(f"  {k}　全屏 P99 {v['baseline']['p99']} → {v['current']['p99']}"+(f"　{v['tiles']} 块变闪，最重在 ({v['worst']['x']},{v['worst']['y']})：{v['worst']['before']} → {v['worst']['after']}　连续帧 {v['worst']['strip']}" if v['tiles'] else ''), flush=True)
        return bool(d and d['passed'])
    with ThreadPoolExecutor(a.jobs) as ex: ok = all(list(ex.map(one, go)))
    print(f'用时 {time.time()-t0:.0f} 秒　快查只作提示，定稿仍要跑完整 flicker'); return 0 if ok else 1


def missing_legacy(scene):
    """完整 flicker 要拿网页版配桌面旧鱼模型对照。缺模型的缸跑到一半才报 404，开跑前先查"""
    names = re.findall(r"model:'(\w+)'", (DESK/'src/fish/species.js').read_text(encoding='utf8'))
    fish = re.search(r"\bfish:\s*\{([^}]*)\}", (DESK/f'src/scenes/{scene}.js').read_text(encoding='utf8'))
    return sorted(n for n in re.findall(r"['\"]?(\w+)['\"]?\s*:", fish[1] if fish else '') if n in names and not (DESK/f'public/assets/models/fish_{n}/fish_{n}.gltf').is_file())


def tool(*args): return subprocess.run([PY,'-X','utf8',*map(str,args)], cwd=DESK, capture_output=True, text=True, encoding='utf8')


def newest(root, name): return max(Path(root).glob(f'*/{name}'), key=lambda p:p.stat().st_mtime, default=None)


def remember(entries):
    """合并写入缓存：别的任务可能同时在写，先加锁再读最新的"""
    import msvcrt
    with open(OUT/'cache.lock','a+') as f:
        while True:
            try: f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1); break
            except OSError: time.sleep(0.1)
        book = OUT/'cache.json'; old = json.loads(book.read_text(encoding='utf8')) if book.exists() else {}; tmp = OUT/'cache.tmp'
        tmp.write_text(json.dumps(old|entries, ensure_ascii=False, indent=1), encoding='utf8'); os.replace(tmp, book); f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)


def stage(scene, home):
    """上次的图挪到 -prev，给出这次的目录与机位"""
    new, old = home/'shots'/scene, home/'shots'/(scene+'-prev')
    if new.exists(): shutil.rmtree(old, ignore_errors=True); new.rename(old)
    return new, [c for c in VIEWS if c in cameras(scene)]


def sheet(scene, home, cams):
    """四机位拼成一张；与上次的图逐像素比（固定步长，同样的代码两次取图完全相同）"""
    new, old = home/'shots'/scene, home/'shots'/(scene+'-prev'); lines = []
    ims = [Image.open(new/f'{c}.png').convert('RGB') for c in cams]; w,h = 960,540; page = Image.new('RGB', (2*w, 2*h))
    for i,(c,im) in enumerate(zip(cams, ims)):
        page.paste(im.resize((w,h), Image.LANCZOS), (i%2*w, i//2*h)); p = old/f'{c}.png'
        if p.exists(): lines.append(f'{c} {(np.abs(np.asarray(im,"i2")-np.asarray(Image.open(p).convert("RGB"),"i2")).max(2)>8).mean():.1%}')
    page.save(home/f'{scene}.jpg', quality=90); return home/f'{scene}.jpg', '变化像素 '+'，'.join(lines) if lines else '首次取图，没有可比的'


def sort_out(every, cache, broken, table):
    """每一项归类：过 / 豁免 / 未过 / 出错 / 未测。豁免前提每次现查原始数据，不信缓存里的结论"""
    out = {}
    for s,k in every:
        e = cache.get(f'{s}/{k}')
        if (s,k) in broken: out[s,k] = '出错', broken[s,k]
        elif not e: out[s,k] = '未测', ''
        elif e.get('passed'): out[s,k] = '过', ''
        else:
            p = Path(e.get('path') or ''); d = json.loads(p.read_text(encoding='utf8')).get(k) if k!='perf' and p.is_file() else None
            kind, why = waivers.classify(s, k, d, table) if d else ('new','' if k=='perf' else '原始结果已不在，无法核验'); out[s,k] = ('豁免' if kind=='waived' else '未过'), why
    return out


def summary(state):
    groups = [('通过',('过',)), ('已知豁免（已核验边界）',('豁免',)), ('新增未过 / 出错（阻断）',('未过','出错'))]; lines = []
    for name,kinds in groups:
        hit = [(s,k,v) for (s,k),v in state.items() if v[0] in kinds]; lines.append(f'{name} {len(hit)} 项')
        if kinds!=('过',): lines += [f'  {s} {k}'+(f'　{v[1][:300]}' if v[1] else '') for s,k,v in hit]
    return '\n'.join(lines)


def exit_code(state, strict): return int(any(v[0]!='过' if strict else v[0] not in ('过','豁免') for v in state.values()))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument('mode', choices=['quick','full','perf','flicker']); ap.add_argument('scenes', nargs='*')
    ap.add_argument('--only'); ap.add_argument('--top', type=int, default=0); ap.add_argument('--tag', default=''); ap.add_argument('--force', action='store_true'); ap.add_argument('--strict', action='store_true'); ap.add_argument('--allow-dirty-env', action='store_true'); ap.add_argument('--plan', action='store_true'); ap.add_argument('--jobs', type=int, default=3); ap.add_argument('--fast', action='store_true'); ap.add_argument('--base', default=''); a = ap.parse_args()
    if bad := set(a.scenes)-set(SCENES): ap.error(f'没有这口缸 {bad}，可选 {SCENES}')
    if a.only and (bad := set(a.only.split(','))-set(TOOL)): ap.error(f'没有这条 {bad}，可选 {list(TOOL)}')
    if (a.top or a.allow_dirty_env) and a.mode!='perf': ap.error('--top 和 --allow-dirty-env 只用于 perf')
    if (a.fast or a.base) and a.mode!='flicker' or a.base and not a.fast: ap.error('--fast 只用于 flicker，--base 只配 --fast')
    t0 = time.time(); home = OUT/a.tag; home.mkdir(parents=True, exist_ok=True); snap = snapshot(); need, wide = asset_needs(SCENES); assets = scan(DESK/'public/assets'); keys = {s:scene_key(snap, s, need[s], assets=assets) for s in SCENES}; table = waivers.load(); book = OUT/'cache.json'; cache = json.loads(book.read_text(encoding='utf8')) if book.exists() else {}; lock = threading.Lock()
    if a.fast: return fast(a, snap, keys, need, assets)
    src = lambda *n: [(TOOLS/f'{x}.py').read_bytes() for x in n]; cams = {s:json.dumps(cameras(s), sort_keys=True) for s in SCENES}
    temporal = ''
    if a.mode=='flicker' or 'T6.2' in (a.only or '').split(','):
        from flicker import legacy_code, STRIDE
        temporal = legacy_code()
        if STRIDE!=1: print(f'光流抽样间隔 {STRIDE}，仅供诊断，不写正式验收缓存')
    key = lambda s,k: sha(s, k, keys[s], cams[s], *([temporal] if k=='T6.2' else []), *(src('driver','perf') if k=='perf' else [a.tag,*src('driver','shoot')] if k=='shots' else src('driver',TOOL[k],*(['flicker_base'] if k=='T6.2' else []))+([b'match-fish',(TOOLS/'flicker-fish.js').read_bytes()] if k=='T6.2' else [])+([(TOOLS/'capsule.js').read_bytes()] if k=='3.4' else [])))
    fresh = lambda s,k: not a.force and cache.get(f'{s}/{k}',{}).get('key')==key(s,k)
    todo_scenes = a.scenes or (FLICK if a.mode=='flicker' else SCENES); held = []
    if a.mode=='quick':
        todo_scenes = a.scenes or [s for s in SCENES if not fresh(s,'shots')]
        if not a.scenes and len(todo_scenes)>3: held = [s for s in todo_scenes if s not in LEAD]; todo_scenes = [s for s in todo_scenes if s in LEAD]
    kinds = lambda s: ['perf'] if a.mode=='perf' else ['T6.2'] if a.mode=='flicker' else a.only.split(',') if a.only else ['shots','T6.1'] if a.mode=='quick' else clauses(s)
    every = [(s,k) for s in todo_scenes for k in kinds(s) if k in ('shots','perf') or k=='T6.2' or k in clauses(s)]
    jobs = [j for j in every if a.top or not fresh(*j)]
    print(f'快照 {snap.name}　要跑 {len(jobs)} 项，沿用 {len(every)-len(jobs)} 项'+(f'　公共代码有改动，其余 {len(held)} 缸留到 full 再测' if held else ''), flush=True)
    for why in dict.fromkeys(wide.values()): print(f"资产名单用不了，按全部资产算缓存（{'、'.join(s for s in wide if wide[s]==why)}）：{why}", flush=True)
    if a.plan: print('\n'.join(f'  {s} {k}' for s,k in jobs)); print('沿用的结论：\n'+summary(sort_out([j for j in every if j not in jobs], cache, {}, table))); return 0
    if jobs: live.stop()                                  # 调试用的常驻页面占着几 GB 显存，也不参与验收
    port, loaded = serve(snap); broken, noisy = {}, threading.Event()

    def heavy(s):
        """上次正式结果里中位或 P95 最高的几个机位；没测过就全测"""
        p = cache.get(f'{s}/perf',{}).get('path')
        if not a.top or not p or not Path(p).exists(): return []
        v = {c:x['official'] for c,x in json.loads(Path(p).read_text(encoding='utf8'))['data'].items() if c in cameras(s)}; n = (a.top+1)//2
        pick = sorted(v, key=lambda c:-v[c]['median'])[:n]; pick += [c for c in sorted(v, key=lambda c:-v[c]['p95']) if c not in pick][:a.top-n]
        return ['--cams', ','.join(pick)] if pick else []

    def settle(s, k, stamp, ok, note, path, sec):
        with lock:
            if ok is None: broken[s,k] = note or '没有输出'
            elif miss := undeclared({*loaded.get(s,()), *loaded.get('?',())}, need[s]): print(f"资产名单漏了 {'、'.join(miss)}：{s} {k} 这次不记缓存，请查 scene-assets.mjs", flush=True); cache[f'{s}/{k}'] = dict(passed=ok, path=str(path))
            elif not a.top:
                cache[f'{s}/{k}'] = dict(key=stamp, passed=ok, note=note, path=str(path))
                if k!='T6.2' or STRIDE==1: remember({f'{s}/{k}':cache[f'{s}/{k}']})
            word = '出错' if ok is None else '过' if ok else '未过' if a.top else sort_out([(s,k)], cache, {}, table)[s,k][0]
            print(f"{word}　{s} {k}　{sec:.0f}s　{note}", flush=True)
        return ok

    def perf(s, root):
        """→ (通过与否, 说明, 原始数据)。环境不安静时结论作废：给 None"""
        close = not a.top and s not in OPEN_WATER                               # 自然水域的镜头不许下水，拍不了鱼特写；同种鱼在玻璃缸里测
        t = time.time(); r = tool('tools/perf.py', root, '--scene', s, '--port', port, '--modes', 'official', *heavy(s), *(['--fish'] if close else []), *(['--allow-dirty-env'] if a.allow_dirty_env else []))
        if r.returncode==DIRTY: noisy.set(); return None, r.stderr.strip()[-600:], None
        path = newest(root, 'perf.json'); d = json.loads(path.read_text(encoding='utf8')) if path and path.stat().st_mtime>=t else None
        if d is None or r.returncode: return None, (r.stdout+r.stderr)[-1500:], path
        v = {c:x['official'] for c,x in d['data'].items()}; ok = all(x['gate34'] for x in v.values()); w = max(v, key=lambda c:v[c]['median']); q = max(v, key=lambda c:v[c]['p95'])
        note = f"中位最高 {v[w]['median']:.1f}（{w}）P95 最高 {v[q]['p95']:.1f}（{q}）"; e = d['envCheck']
        if close:
            fish = d.get('fish')
            if not fish: return None, '缺少鱼特写或贴图记录', path
            views = fish['views']
            a1 = max(views, key=lambda c:views[c]['median'])
            a2 = max(views, key=lambda c:views[c]['p95'])
            note += f"　鱼特写 {len(views)} 个，中位最高 {views[a1]['median']:.1f}（{a1}），P95 最高 {views[a2]['p95']:.1f}（{a2}），贴图 {fish['bytes']/1e6:.2f} MB"
            ok = ok and fish['passed']
        if e['bypassed'] or not e['quiet']: return None, f"环境不干净，只供参考：{note}　"+'；'.join(dict.fromkeys(e['before']['reasons']+e['after']['reasons'])), path
        return (None, '页面报错或机位不全，不能用于门禁：'+note, path) if not a.top and not d['eligible'] else (ok, note, path)

    def work(job):
        """一口缸要跑的全在同一个进程、同一张页面里接着跑；quick 先取图再跑条款，只开一次页"""
        s, ks = job; t = time.time(); stamps = {k:key(s,k) for k in ks}; done = []
        if ks==['perf']:
            if noisy.is_set(): return [settle(s, 'perf', None, None, '环境不安静，没有开测', None, 0)]
            ok, note, path = perf(s, OUT/'runs'/s/'perf'); return [settle(s, 'perf', stamps['perf'], ok, note, path, time.time()-t)]
        if 'T6.2' in ks and (lack := missing_legacy(s)):
            done.append(settle(s, 'T6.2', None, None, f"缺网页版旧模型 {'、'.join(lack)}，没有对照可比；改动前后用 flicker --fast 看", None, 0)); ks = [k for k in ks if k!='T6.2']
            if not ks: return done
        rest = [k for k in ks if k!='shots']; new, cams = stage(s, home) if 'shots' in ks else (None, [])
        if not rest: r, path, d = tool('tools/shoot.py', new, ','.join(cams), '--scene', s, '--port', port, '--fmt', 'png', '--fresh'), None, None
        else:
            root = OUT/'runs'/s/'verify'; r = tool('tools/verify.py', root, ','.join(rest), '--scene', s, '--port', port, *(['--match-fish'] if 'T6.2' in rest else []), *(['--shots', new, '--shot-cams', ','.join(cams)] if new else []))
            path = newest(root, 'verify.json'); d = json.loads(path.read_text(encoding='utf8')) if path and path.stat().st_mtime>=t else None
        if new:
            bad = (d or {}).get('shots',{}); fail = bad.get('error') or '；'.join(bad.get('errors',[])) or ((r.stdout+r.stderr)[-1500:] if not all((new/f'{c}.png').exists() for c in cams) or not rest and r.returncode else '')
            f, note = (None, fail[:1500]) if fail else sheet(s, home, cams); done.append(settle(s, 'shots', stamps['shots'], None if fail else True, note, f, bad.get('seconds', time.time()-t)))
        for k in rest:
            note = ''; sec = time.time()-t
            if d is None or k not in d: ok, note = None, (r.stdout+r.stderr)[-1500:]
            elif 'error' in d[k]: ok, note = None, d[k]['error']
            elif d[k].get('errors'): ok, note = None, '页面报错，不算结论也不记缓存：'+'；'.join(d[k]['errors'])[:800]
            else: ok, sec = d[k]['passed'], d[k]['seconds']
            done.append(settle(s, k, stamps[k], ok, note, path, sec))
        return done
    groups = [(s,[k for x,k in jobs if x==s]) for s in dict.fromkeys(s for s,_ in sorted(jobs, key=lambda j:-len(cameras(j[0]))))]        # 机位多的缸先派
    with ThreadPoolExecutor(1 if a.mode=='perf' else a.jobs) as ex: done = [x for g in ex.map(work, groups) for x in g]
    if a.top: print(f'用时 {time.time()-t0:.0f} 秒　每缸只测了最慢的几个机位，'+('都在门槛内' if all(done) else '有超标或出错')+'；定稿仍要跑完整 perf'); return 0 if all(done) else 1
    state = sort_out(every, cache, broken, table); print(summary(state)); code = exit_code(state, a.strict)
    print(f'用时 {time.time()-t0:.0f} 秒　'+('全过' if not exit_code(state, True) else '有阻断项' if exit_code(state, False) else '没有新增未过'+('；--strict 要求全绿，返回 1' if a.strict else '')))
    if a.mode=='quick': print('拼图：'+'　'.join(str(home/f'{s}.jpg') for s in todo_scenes))
    return code


if __name__=='__main__': sys.exit(main())
