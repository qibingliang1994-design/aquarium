"""Blender -b --factory-startup --python-exit-code 1 -P scripts/fish/fincheck.py -- dynamic.npz"""
import sys
import numpy as np
from mathutils.bvhtree import BVHTree


def check(data, part):
    faces = data['index']
    triangles = faces[data['part'][faces[:,0]]==part]
    vertices,idx = np.unique(triangles,return_inverse=True)
    seq = data['pos'][:,vertices]
    # 只有整段动画轨迹相同的 UV 拆点才视为共边，不合并单帧碰撞的点。
    paths = seq.transpose(1,0,2).reshape(len(vertices),-1)
    _,first,keys = np.unique(paths,axis=0,return_index=True,return_inverse=True)
    idx = keys[idx.reshape(-1,3)]
    worst = 1
    for frame,p in enumerate(seq[:,first]):
        tree = BVHTree.FromPolygons(p,idx,all_triangles=True)
        for i,j in tree.overlap(tree):
            if i<j and set(idx[i]).isdisjoint(idx[j]):
                raise ValueError(f'鳍 {part} 第 {frame} 帧自交 {i} {j}')
        x,y,z = p[idx].transpose(1,0,2)
        norm = np.cross(y-x,z-x)
        length = np.linalg.norm(norm,axis=1)
        if not np.all(length>0): raise ValueError(f'鳍 {part} 第 {frame} 帧退化')
        norm /= length[:,None]
        if frame:
            worst = min(worst,float((norm*prev).sum(1).min()))
            if worst<=0: raise ValueError(f'鳍 {part} 第 {frame} 帧法线突变 {worst}')
        prev = norm
    print(part,len(idx),worst)


with np.load(sys.argv[-1]) as data:
    if len(data['pos'])!=30: raise ValueError('需要完整 30 帧')
    for part in (1,2,3,4,5):
        check(data,part)
