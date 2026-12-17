"""按清单审计，UV 以原图像素中心计，glTF 的 v=0 对应图片顶行。"""
import hashlib
import json
import sys
import subprocess
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT/'public/assets'


def raster(mask, triangles):
    # 每行左右交点之间的像素中心；分批展开扫描线，避免大网格逐像素 Python 循环。
    h, w = mask.shape
    for start in range(0, len(triangles), 8192):
        t = triangles[start:start+8192] * [w, h] - .5
        t = np.take_along_axis(t, t[:, :, 1].argsort()[:, :, None], axis=1)
        a, b, c = t.transpose(1, 0, 2)
        for p, q in ((a, b), (b, c)):
            lo = np.ceil(p[:, 1]).astype(int).clip(0, h)
            hi = np.ceil(q[:, 1]).astype(int).clip(0, h)
            count = hi-lo
            i = np.repeat(np.arange(len(t)), count)
            y = np.arange(len(i)) + (lo - (count.cumsum()-count))[i]
            def x(u, v):
                return u[i, 0]+(v[i, 0]-u[i, 0])*(y-u[i, 1])/(v[i, 1]-u[i, 1])
            l, r = x(a, c), x(p, q)
            left = np.ceil(np.minimum(l, r)).astype(int).clip(0, w)
            right = np.ceil(np.maximum(l, r)).astype(int).clip(0, w)
            for row, first, last in zip(y, left, right):
                mask[row, first:last] = True


def geometry(path, size):
    g = json.loads(path.read_text(encoding='utf8'))
    buffers = [(path.parent/b['uri']).read_bytes() for b in g['buffers']]
    def data(n):
        a = g['accessors'][n]
        v = g['bufferViews'][a['bufferView']]
        typ = np.dtype({5121:'u1', 5123:'<u2', 5125:'<u4', 5126:'<f4'}[a['componentType']])
        k = {'SCALAR':1, 'VEC2':2, 'VEC3':3}[a['type']]
        return np.ndarray((a['count'], k), typ, buffers[v['buffer']],
                          v.get('byteOffset', 0)+a.get('byteOffset', 0),
                          (v.get('byteStride', k*typ.itemsize), typ.itemsize))
    mask = np.zeros(size[::-1], bool)
    sources = set()
    for n in {node['mesh'] for node in g['nodes'] if 'mesh' in node}:
        digest = hashlib.sha256()
        for p in g['meshes'][n]['primitives']:
            attr = p['attributes']
            uv = data(attr['TEXCOORD_0'])
            if uv.dtype.kind == 'u':
                uv = uv / np.iinfo(uv.dtype).max
            idx = data(p['indices']).ravel() if 'indices' in p else np.arange(len(uv))
            raster(mask, uv[idx.reshape(-1, 3)])
            # 同一几何多次挂节点或对 x 作镜像，不产生独立扫描来源。
            pos = data(attr['POSITION']).astype(float)
            pos -= pos.mean(0)
            pos[:, 0] = abs(pos[:, 0])
            digest.update(pos[np.lexsort(pos.T)].round(6).tobytes())
        sources.add(digest.digest())
    return mask, len(sources)


def audit(name, info, model, errors, mirrored):
    role = info['role']
    leaf = role == 'leaf'
    d = ASSETS/('models' if model else 'textures')/name
    files = ['alb.webp' if leaf else 'alb.jpg', 'nor.jpg', 'orm.jpg']
    if role in ('wood', 'stone', 'rock', 'ground', 'veneer', 'wall'):
        files.append('hgt.jpg')
    if model:
        files.append(name+'.gltf')
    def need(ok, why):
        if not ok:
            errors.append(f'{name}: {why}')
    missing = [f for f in files if not (d/f).is_file()]
    need(not missing, f'缺文件 {missing}')
    if set(files[:3]) & set(missing) or name+'.gltf' in missing:
        return
    im = Image.open(d/files[0])
    size = im.size
    if info['res'] == '4k':
        need(min(size) >= 4096, f'分辨率 {size}')
    for f in files[1:]:
        if f not in missing and f.endswith('.jpg'):
            need(Image.open(d/f).size == size, f'{f} 尺寸不符')
    mask, count = geometry(d/(name+'.gltf'), size) if model else (np.ones(size[::-1], bool), 0)
    if leaf:
        need('A' in im.getbands(), '缺 Alpha')
        mask &= np.asarray(im.convert('RGBA'))[..., 3] >= 128
        need(count >= 6, f'T3.2 独立扫描 {count} < 6')
    need(mask.any(), '有效 UV 为空')
    if not mask.any():
        return
    s = np.arange(256)/255
    lut = np.where(s <= .04045, s/12.92, ((s+.055)/1.055)**2.4)
    rgb = np.asarray(im)[mask, :3]
    lum = sum(lut[rgb[:, k]]*w for k, w in enumerate((.2126, .7152, .0722)))
    out = int(((lum < .02) | (lum > .80)).sum())
    need(not out, f'线性亮度越界 {out}/{len(lum)}')
    ao, rough, third = np.asarray(Image.open(d/'orm.jpg'))[mask].T
    need(rough.var() > 0, '粗糙度恒定')
    need(ao.var() > 0 or role in ('veneer','wall'), 'AO 恒定')
    need(third.var() > 0, 'cavity / thickness 恒定')
    copies = count if name in mirrored else 0
    variants = f'{count} / +{copies} / {count+copies} | {count>=6} / {count+copies>=6}' if leaf else f'{count or "-"} | -'
    print(f'| {name} | {role} | {size} | {len(lum)} | {lum.min():.6f} / {lum.max():.6f} | {out} | '
          f'{rough.std()/255:.5f} / {ao.std()/255:.5f} / {third.std()/255:.5f} | {variants} |', flush=True)


def main():
    raw = (ROOT/'assets.manifest.json').read_bytes()
    print('manifest sha256', hashlib.sha256(raw).hexdigest())
    manifest = json.loads(raw)
    code = """import {SPECIES} from './src/library.js';
        console.log(JSON.stringify(Object.values(SPECIES).filter(s=>s.mirror).map(s=>s.a)))"""
    mirrored = set(json.loads(subprocess.check_output(['node','--input-type=module','-e',code],cwd=ROOT)))
    errors = []
    print('| 资产 | 类别 | 尺寸 | 有效像素 | min / max | 越界 | 粗糙度 / AO / B 标准差 | 独立 / 配置启用镜像 / 合计 | T3.2 独立 / 含镜像（仅参考） |')
    print('|'+'---|'*9)
    for group in ('models', 'textures'):
        for name, info in manifest[group].items():
            try:
                audit(name, info, group == 'models', errors, mirrored)
            except (KeyError, ValueError, IndexError, OSError) as e:
                errors.append(f'{name}: {e}')
    print('通过' if not errors else '未通过\n'+'\n'.join(errors))
    sys.exit(bool(errors))


if __name__ == '__main__':
    main()
