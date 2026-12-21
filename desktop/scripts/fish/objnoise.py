"""体表坐标里的三维值噪声。吻端周长收窄时，图集空间的各向同性噪声贴到体表会被拉成朝口裂汇聚的细丝，
头部的皮肤颗粒、毛孔和色素点改在体长归一的三维坐标里取样，贴回去仍是各向同性。"""
import numpy as np


def _lattice(ix, iy, iz, seed):
    h = (ix.astype(np.uint32)*np.uint32(73856093))^(iy.astype(np.uint32)*np.uint32(19349663))
    h ^= iz.astype(np.uint32)*np.uint32(83492791)
    h ^= np.uint32(seed*2654435761%2**32)
    h ^= h>>np.uint32(15); h *= np.uint32(2246822519)
    h ^= h>>np.uint32(13); h *= np.uint32(3266489917)
    h ^= h>>np.uint32(16)
    return h.astype('f')/np.float32(2**31)-1


def noise3(x, y, z, cell, seed):
    """单位方差的平滑随机场，cell 为格距（与坐标同单位）。"""
    p = [np.asarray(v,'f')/cell+1000 for v in np.broadcast_arrays(x,y,z)]
    i = [np.floor(v).astype(np.int64) for v in p]
    f = [v-k for v,k in zip(p,i)]
    f = [t*t*(3-2*t) for t in f]
    out = 0
    for dx in (0,1):
        for dy in (0,1):
            for dz in (0,1):
                w = (f[0] if dx else 1-f[0])*(f[1] if dy else 1-f[1])*(f[2] if dz else 1-f[2])
                out = out+w*_lattice(i[0]+dx,i[1]+dy,i[2]+dz,seed)
    return (out/max(float(out.std()),1e-6)).astype('f')


def blend(field, x, y, z, cell, seed, weight):
    """把图集空间的随机场在 weight 区域换成体表三维取样，过渡区按方差守恒混合。"""
    cols = np.flatnonzero(weight.max(axis=0)>0)
    if not len(cols): return field
    s = np.s_[:,cols[0]:cols[-1]+1]
    w = weight[s]
    n = noise3(x[s],y[s],z[s],cell,seed)
    out = field.copy()
    out[s] = (field[s]*(1-w)+n*w)/np.sqrt((1-w)**2+w*w)
    return out
