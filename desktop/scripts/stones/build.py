"""在仓库根运行 python -X utf8 desktop/scripts/stones/build.py，按交付组依次构建。"""
import os,sys,subprocess
from pathlib import Path
sys.dont_write_bytecode=True
os.environ['OPENBLAS_NUM_THREADS']='1'
sys.path.insert(0,str(Path(__file__).resolve().parents[3]/'.tmp/stones/lib'))
from fetch import HERE,TMP,DOC,MODELS,SURFACES,fetch
from mesh import bake_geometry
from bake import paint
from place import placement,write
from surfaces import finish
from porcelain import porcelain
from bridge import passage
from review import render,sheets
from check import check

def manifest():
    entries={'models':{},'textures':{}}
    for name,src in {**MODELS,**SURFACES}.items():
        model=name in MODELS
        role='stone' if name.startswith('stone') else 'prop' if model else 'veneer' if name.startswith('wood') else 'finish'
        ambient=src and src.startswith('Metal')
        link=('https://ambientcg.com/a/' if ambient else 'https://polyhaven.com/a/')+src if src else '原创器型、缠枝莲与釉面'
        entries['models' if model else 'textures'][name]=dict(role=role,res='2k' if ambient else '4k',
            source=link,license='CC0-1.0' if src else '项目原创',build='scripts/stones/build.py')
    write(HERE/'assets.manifest.json',entries)

def main():
    TMP.mkdir(parents=True,exist_ok=True)
    verify='--verify' in sys.argv
    names=[n for n in sys.argv[1:] if n!='--verify']
    order=list(MODELS)
    selected=names or [*order[:5],*SURFACES,*order[5:12],*order[14:16],*order[12:14],*order[16:]]
    catalog={**MODELS,**SURFACES}
    fetch({catalog[n] for n in selected})
    rows=[]
    for n in selected:
        print(n,flush=True)
        if not verify:
            if n in SURFACES: finish(n)
            elif n=='prop_porcelain': porcelain()
            else:
                bake_geometry(n)
                paint(n)
                if n=='prop_bridge': passage()
                else: placement(n)
        rows.append(check(n))
        render(n)
    models=[n for n in selected if n in MODELS]
    if models: subprocess.run(['node',HERE/'validate.mjs',*models],check=True)
    if not names:
        sheets()
        manifest()
        assert sum(p.stat().st_size for p in DOC.glob('*.jpg'))<=8_000_000
        header='| 资产 | 边长 px | 线性亮度 | 粗糙度标准差 | 宽 × 高 × 深 m | 中模 / LOD 面数 |\n|---|---:|---|---:|---|---|\n'
        table=''.join('| '+' | '.join(row+['—']*(6-len(row)))+' |\n' for row in rows)
        (HERE/'measurements.md').write_text(header+table,encoding='utf8',newline='\n')

if __name__=='__main__': main()
