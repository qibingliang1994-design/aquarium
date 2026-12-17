"""读本目录产出的 glTF：返回 [(名字, 位置, 法线, uv, 三角形)]"""
import pathlib
import numpy as np
from common import jload
def read(p):
    p = pathlib.Path(p); g = jload(p); b = (p.parent/g['buffers'][0]['uri']).read_bytes()
    def acc(i): a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]; k = {'SCALAR':1,'VEC2':2,'VEC3':3}[a['type']]; return np.frombuffer(b, {5126:'<f4',5125:'<u4',5123:'<u2'}[a['componentType']], a['count']*k, v.get('byteOffset',0)+a.get('byteOffset',0)).reshape(-1,k)
    out = []
    for m in g['meshes']: q = m['primitives'][0]; a = q['attributes']; out.append((m['name'], acc(a['POSITION']).astype(float), acc(a['NORMAL']).astype(float), acc(a['TEXCOORD_0']), acc(q['indices']).reshape(-1,3).astype(int)))
    return out
