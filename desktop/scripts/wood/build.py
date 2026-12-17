"""一条命令从原件重建全部沉木与苔藓产物：
    python scripts/wood/build.py                 # 全部
    python scripts/wood/build.py --only wood_root_spider moss   # 只重做某几件（表皮卷已缓存时）
    python scripts/wood/build.py --no-shots      # 不渲染审片图
步骤：下载原件 → 表皮卷 → 体素融合 → 网格 / UV → 4K 烘焙 → 苔藓 → 撒布点 → 骨架 → 测量 → 审片图。
需要 Blender 5.3（环境变量 BLENDER 可改路径）、Python 3.11+、numpy、Pillow。中间产物在 .tmp/wood/cache。"""
import argparse, os, pathlib, re, subprocess, sys, time
import common
from common import BLENDER, HERE, TMP, jload
PIECE = {'wood_classic_main':(.9, 86000), 'wood_root_spider':(.8, 84000), 'wood_branch_set':(.8, 80000)}     # 体素 mm、中模面数
LOD = 8400; MOSS = {'wood_classic_main':460, 'wood_root_spider':300, 'wood_branch_set':150, 'wood_fallen':260}
T0 = time.time()

def py(script, *a): run([sys.executable, str(HERE/script), *map(str, a)], script, a)
def bl(script, *a): run([os.environ.get('BLENDER', BLENDER), '-b', '--factory-startup', '--python-exit-code', '1', '-P', str(HERE/script), '--', *map(str, a)], script, a)
def run(cmd, script, a):
    r = subprocess.run(cmd, cwd=HERE, capture_output=True, text=True, encoding='utf8', errors='replace', env={**os.environ, 'PYTHONIOENCODING':'utf-8'}); log = r.stdout+r.stderr
    for l in log.splitlines():
        if re.match(r'(CAST|MESH|FALLEN|MOSS|MOSSBASE)\b', l) or (script.endswith('.py') and not script.endswith('_bl.py') and script!='rolls_cast.py' and 'Warning' not in l and l.strip()): print('   ', l)
    print(f'[{time.time()-T0:5.0f} s] {script} {" ".join(map(str, a))[:60]}', flush=True)
    if r.returncode: sys.exit(log[-3000:]+f'\n失败：{script}')

def main():
    p = argparse.ArgumentParser(); p.add_argument('--only', nargs='*'); p.add_argument('--no-shots', action='store_true'); o = p.parse_args(); want = lambda n: not o.only or n in o.only
    common.pool(1).shutdown(); TMP.mkdir(parents=True, exist_ok=True)                           # 顺带修正 sys.executable
    if not o.only: py('fetch.py')
    if not o.only or not (TMP/'long_trunk_5.npy').is_file():
        for n in jload(HERE/'rolls.json'):
            if n!='long': bl('rolls_cast.py', n)
        py('rolls.py')
    if want('moss'): py('moss.py'); bl('moss_base_bl.py'); py('moss_base.py')
    for n, (vx, f) in PIECE.items():
        if want(n): py('solid.py', n, vx); bl('mesh_bl.py', n, f, LOD); py('bake.py', n)
    if want('wood_fallen'): bl('fallen_bl.py'); py('fallen.py')
    for n, k in MOSS.items():
        if want(n) or want('moss'): bl('scatter_bl.py', n, k); py('skeleton.py', n)
    py('measure.py')
    if not o.no_shots: py('review.py')
    print(f'完成，用时 {(time.time()-T0)/60:.1f} 分钟')
if __name__=='__main__': main()
