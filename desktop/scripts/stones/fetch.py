"""CC0 扫描原件。按固定的原件摘要校验，本地缓存可离线重建。"""
import hashlib, json, time, urllib.request
from http.client import IncompleteRead
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SRC = ROOT/'.assets-src/stones'
OUT = ROOT/'public/assets'
TMP = ROOT.parent/'.tmp/stones'
DOC = ROOT.parent/'docs/desktop-phase1/stones'
MODELS = {}
for group, names in {
    'seiryu': ['dark_rock','dark_rock_02','marble_cliff_04','dark_rock','dark_rock_02'],
    'moss': ['rock_boulder_cracked','marble_cliff_04','rock_06','rock_boulder_cracked'],
    'slate': ['dark_rock_02','dark_rock','dark_rock_02'],
    'taihu': ['rock_08','rock_08']
}.items():
    for i, name in enumerate(names,1):
        MODELS[f'stone_{group}_{i}'] = name
MODELS.update(stone_rubble='rock_boulder_cracked',stone_river='rock_01',
              prop_bridge='rock_01',prop_porcelain=None)
SURFACES = dict(wood_oak='oak_veneer_01',wood_walnut='american_walnut_veneer',
                wood_ash='ash_veneer',wood_rosewood='rosewood_veneer_02',
                metal_brushed_dark='Metal009',metal_brushed_silver='Metal011',
                lacquer_white='Metal027',lacquer_dark='Metal029')

def request(url):
    for i in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'asset-fetch'}),timeout=45) as f:
                return f.read()
        except (OSError,IncompleteRead):
            if i==4: raise
            time.sleep(i+1)

def download(item):
    path,f=item
    p=SRC/path
    if p.exists() and hashlib.md5(p.read_bytes()).hexdigest()==f['md5']: return
    b=request(f['url'])
    if hashlib.md5(b).hexdigest()!=f['md5']: raise ValueError('原件校验失败 '+path)
    p.write_bytes(b)
    print(path,len(b),flush=True)

def fetch(names):
    SRC.mkdir(exist_ok=True,parents=True)
    lock=json.loads((HERE/'sources.json').read_text(encoding='utf8'))
    jobs=[item for name in names if name for item in lock[name].items()]
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(download,jobs))

if __name__=='__main__':
    fetch(set(MODELS.values())|set(SURFACES.values()))
