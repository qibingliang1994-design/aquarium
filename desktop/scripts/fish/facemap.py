"""量头部体表的真实位置：python -X utf8 scripts/fish/facemap.py ranchu gold
吻端的网格绕着嘴收拢，按纵站推算的半宽和背腹高在唇前是错的，贴图噪声会被拉成朝嘴汇聚的褶子。
从成品网格读出每个贴图坐标对应的体表点，打印成 ornamental.FACE 的一段。只给皮肤颗粒和头瘤定位，形体小改不必重量。"""
import json
import sys
from pathlib import Path
import numpy as np
from ornamental import FORM

STUDIO = Path(__file__).resolve().parents[2]/'public/assets/models/studio'

ROWS = (0,.004,.0075,.0115,.018,.024,.038,.052,.070,.090,.120,.152,.190,.224,.280,.340)


def read(name):
    folder = STUDIO/('fish_'+name)
    doc = json.loads((folder/f'fish_{name}.gltf').read_text('utf8'))
    blob = (folder/f'fish_{name}.bin').read_bytes()
    keys = doc['meshes'][0]['primitives'][0]['attributes']
    def get(key,n):
        a = doc['accessors'][keys[key]]
        return np.frombuffer(blob,'<f4',a['count']*n,doc['bufferViews'][a['bufferView']].get('byteOffset',0)+a.get('byteOffset',0)).reshape(-1,n)
    return get('POSITION',3),get('TEXCOORD_0',2)


def face(name):
    P,U = read(name)
    sl = 1/FORM[name][0]
    s,v = (U[:,0]*2048-24)/1950,U[:,1]*1024
    ok = (v<752)&(s>-.0035)&(s<.42)
    s,a = s[ok],abs(v[ok]-376)*np.pi/360
    X = np.stack([(.5-P[ok,0])/sl,P[ok,1]/sl,abs(P[ok,2])/sl],1)
    rows = []
    for at in ROWS:
        wide,cells = max(.002,min(.0035,.4*at),.14*at),[]
        for t in np.linspace(0,np.pi,10):
            # 附近顶点按距离加权拟合一个小平面，取其在目标处的值。
            w = np.exp(-((s-at)/wide)**2-((a-t)/.17)**2)**.5
            fit = np.stack([w,w*(s-at)/wide,w*(a-t)/.17],1)
            cells.append(np.linalg.lstsq(fit,X*w[:,None],rcond=None)[0][0])
        rows.append((at,*np.rint(1000*np.array(cells).T).astype(int).tolist()))
    return rows


if __name__=='__main__':
    for name in sys.argv[1:]:
        print(f"    '{name}':["+',\n        '.join('('+','.join(str(v).replace(' ','') for v in row)+')' for row in face(name))+'],')
