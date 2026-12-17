"""网格 → glTF（每个变体一个节点，变换为单位阵，POSITION / NORMAL / TEXCOORD_0）"""
import json
import numpy as np

def write(path, meshes, mat):
    """meshes: [(名, pos, nor, uv, tri)]"""
    buf, views, accs, ms, nodes = bytearray(), [], [], [], []
    def put(a, comp, typ, target, **k):
        while len(buf)%4: buf.append(0)
        views.append(dict(buffer=0, byteOffset=len(buf), byteLength=a.nbytes, target=target)); buf.extend(a.tobytes())
        accs.append(dict(bufferView=len(views)-1, componentType=comp, count=len(a) if typ!='SCALAR' else a.size, type=typ, **k)); return len(accs)-1
    for i, (name, p, n, uv, t) in enumerate(meshes):
        p, n, uv = (np.asarray(a, '<f4') for a in (p, n, uv)); t = np.asarray(t, '<u4').ravel(); small = len(p)<65536
        at = dict(POSITION=put(p, 5126, 'VEC3', 34962, min=p.min(0).tolist(), max=p.max(0).tolist()), NORMAL=put(n, 5126, 'VEC3', 34962), TEXCOORD_0=put(uv, 5126, 'VEC2', 34962))
        ms.append(dict(name=name, primitives=[dict(attributes=at, indices=put(t.astype('<u2') if small else t, 5123 if small else 5125, 'SCALAR', 34963), material=0)])); nodes.append(dict(name=name, mesh=i))
    b = path.with_suffix('.bin'); b.write_bytes(buf)
    g = dict(asset=dict(version='2.0', generator='aquarium desktop/scripts/plants'), scene=0, scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=ms,
        materials=[dict(name=mat, doubleSided=True, alphaMode='MASK', alphaCutoff=0.5, pbrMetallicRoughness=dict(metallicFactor=0))], accessors=accs, bufferViews=views, buffers=[dict(uri=b.name, byteLength=len(buf))])
    path.write_text(json.dumps(g, separators=(',',':')), encoding='utf8')
