"""把琉金或兰寿的 46 帧顶点轨迹转成本机研究用动作，保持原模型的顶点顺序与分裂法线。"""
import argparse
import json
from pathlib import Path

import numpy as np


def unit(x):
    return x / np.maximum(np.linalg.norm(x, axis=-1, keepdims=True), 1e-15)


def basis(points, triangles):
    a, b, c = points[triangles].transpose(1, 0, 2)
    u = unit(b - a)
    cross = np.cross(b - a, c - a)
    z = unit(cross)
    return np.stack([u, np.cross(z, u), z], 1), np.linalg.norm(cross, axis=1)


def bake(source, species='gold'):
    desktop = Path(__file__).resolve().parents[2]
    model = desktop / 'public/assets/models/studio' / f'fish_{species}'
    gltf = json.loads((model / f'fish_{species}.gltf').read_text(encoding='utf8'))
    prim = gltf['meshes'][0]['primitives'][0]

    def read(index):
        a = gltf['accessors'][index]
        view = gltf['bufferViews'][a['bufferView']]
        dtype = {5126: '<f4', 5123: '<u2', 5125: '<u4'}[a['componentType']]
        offset = view.get('byteOffset', 0) + a.get('byteOffset', 0)
        count = a['count'] * (3 if a['type'] == 'VEC3' else 1)
        return np.fromfile(model / f'fish_{species}.bin', dtype, count, offset=offset).reshape(-1, 3)

    rest, normals, fin = (read(prim['attributes'][key]) for key in ('POSITION', 'NORMAL', '_FIN'))
    triangles = read(prim['indices'])
    poses = np.load(source).astype('f4')
    poses[:, :, [0, 2]] *= -1
    if poses.shape != (46, *rest.shape) or not np.allclose(poses[0], rest, atol=1e-5):
        raise ValueError(f'动作首帧与 {species} 模型不匹配')
    body = fin[:, 0] == 0
    origin = rest[body].mean(0)
    axes, area = basis(rest, triangles)
    local = np.einsum('fij,fkj->fki', axes, normals[triangles])
    result = np.zeros((*poses.shape[:2], 8), dtype='<f4')
    for frame, pose in zip(result, poses):
        # 用躯干拟合刚体变换，剥掉录像里的位移和朝向，巡游路线由鱼群模拟控制。
        center = pose[body].mean(0)
        u, _, vt = np.linalg.svd((pose[body] - center).T @ (rest[body] - origin))
        if np.linalg.det(u @ vt) < 0:
            u[:, -1] *= -1
        frame[:, :3] = (pose - center) @ (u @ vt) + origin
        axes, _ = basis(frame[:, :3], triangles)
        smooth = np.zeros_like(normals)
        np.add.at(smooth, triangles, np.einsum('fij,fki->fkj', axes, local) * area[:, None, None])
        frame[:, 4:7] = np.where(np.linalg.norm(smooth, axis=1, keepdims=True) < 1e-14, normals, unit(smooth))
    if not np.isfinite(result).all() or np.linalg.norm(result[:, :, :3], axis=2).max() > 0.62:
        raise ValueError(f'{species} 动作超出预留范围')
    target = desktop / '.assets-src' / ('ryukin-motion.bin' if species == 'gold' else f'{species}-motion.bin')
    target.parent.mkdir(exist_ok=True)
    result.tofile(target)
    print(target, result.shape)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--species', choices=['gold', 'ranchu'], default='gold')
    args = parser.parse_args()
    bake(args.source, args.species)
