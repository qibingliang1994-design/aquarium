"""一条命令从原件重建十种水草：python desktop/scripts/plants/build.py [名...] [--no-fetch] [--mesh] [--render]
  取件 → 摆正（缓存 .tmp/plants/rect）→ 图集 → 生长与建网 → gltf / lod / json → 自检；--mesh 只重做网格（沿用上次图集），--render 追加审片图"""
import json, math, pathlib, pickle, subprocess, sys, zlib
import numpy as np
HERE = pathlib.Path(__file__).resolve().parent; sys.path.insert(0, str(HERE))
import atlas, check, gltf
from grow import DETAIL, GROW
from mesher import mesh
from rectify import TMP, strips
from species import SPECIES
from notes import NOTES
LIMIT = {'plant_rotala','plant_ludwigia','plant_stemgreen','plant_stellata'}                     # 按单枝算；珍珠草一件是 4–5 枝的一簇，不在此列
OUT = HERE.parents[1]/'public'/'assets'/'models'; NV = 8
BLENDER = r'D:\Blender\blender-5.3.0-windows-x64\blender.exe'

def main():
    bad = []; flags = {a for a in sys.argv[1:] if a.startswith('--')}; want = [a if a.startswith('plant_') else 'plant_'+a for a in sys.argv[1:] if not a.startswith('--')] or list(SPECIES); S = None
    if not flags&{'--no-fetch','--mesh'}: import fetch; sys.argv = sys.argv[:1]; fetch.main()
    for name in want:
        sp, d, seed = SPECIES[name], OUT/name, zlib.crc32(name.encode()); d.mkdir(parents=True, exist_ok=True); print(name, sp['zh'], flush=True); pk = TMP/f'{name}.atlas.pkl'
        if '--mesh' in flags and pk.is_file(): at = pickle.loads(pk.read_bytes())
        else:
            S = S or strips(); at = atlas.build(S, sp, d, np.random.default_rng(seed)); pk.write_bytes(pickle.dumps(at))
        hi, lo, rows = [], [], []
        for i in range(NV):
            pl = GROW[name](at, np.random.default_rng([seed, i]), i, NV); A, B = (mesh(pl, at, q) for q in DETAIL[name])
            for k in (.5,.65,.8,.9,1.1) if name in LIMIT else ():                # 有茎草单枝上限 1500 面：从藏在下部的老叶起改用单格宽
                if len(A[3])>1500: A = mesh(pl, at, {**DETAIL[name][0], 'flat':k, 'step':2 if k>.8 else 1})
            if len(A[3])>1500 and name in LIMIT: r = DETAIL[name][0]['rows']; A = mesh(pl, at, {**DETAIL[name][0], 'flat':1.1, 'step':2, 'rows':r[:1]+r[2:]})
            hi.append((f'{name}_{i}', *A)); lo.append((f'{name}_{i}', *B)); V = A[0]; e = np.ptp(V, axis=0)
            rows.append(dict(name=f'{name}_{i}', height=round(float(e[1]),4), width=round(float(max(e[0],e[2])),4), tris=len(A[3]), lod_tris=len(B[3]), leaves=len(pl.leaves)))
        gltf.write(d/f'{name}.gltf', hi, name); gltf.write(d/f'{name}_lod.gltf', lo, name); h = [r['height'] for r in rows]
        info = dict(name=name, zh=sp['zh'], variants=NV, height_m=dict(min=min(h), max=max(h), mean=round(float(np.mean(h)),4)), **NOTES[name], atlas=dict(size=sp['size'], leaves=len(at['cells'])), meshes=rows, source='ambientCG / Poly Haven，CC0，清单见 desktop/scripts/plants/sources.json')
        (d/f'{name}.json').write_text(json.dumps(info, ensure_ascii=False, indent=1)+'\n', encoding='utf8', newline='\n'); bad += check.report(d, name, at)
    if '--render' in flags: subprocess.run([sys.executable, '-X', 'utf8', str(HERE/'review.py'), *want], check=True)
    if bad: raise SystemExit('自检未通过：\n'+'\n'.join(bad))
if __name__=='__main__': main()
