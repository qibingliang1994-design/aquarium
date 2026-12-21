"""三种独立控制笼共用的 Blender 材质、细分、形态与导出检查。"""
import json
import subprocess
from math import sin, cos, pi, atan2
from pathlib import Path
import bpy
import bmesh
from mathutils.bvhtree import BVHTree
import numpy as np

def setup(dst, label):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.scale_length = .1
    skin = bpy.data.materials.new(label)
    skin.use_nodes = True
    nodes,links = skin.node_tree.nodes,skin.node_tree.links
    bs = nodes.get('Principled BSDF')
    for i,name in enumerate(('color.png','material.png','normal.png')):
        n = nodes.new('ShaderNodeTexImage')
        n.location = (-700,320-i*340)
        n.image = bpy.data.images.load(str(dst/name))
        if i: n.image.colorspace_settings.name = 'Non-Color'
        n.image.pack()
        color = n.outputs[0]
        if i:
            q = nodes.new('ShaderNodeSeparateColor' if i==1 else 'ShaderNodeNormalMap')
            q.location = (-330,320-i*340)
            links.new(color,q.inputs['Color'])
            color = q.outputs[1 if i==1 else 0]
        links.new(color,bs.inputs[['Base Color','Roughness','Normal'][i]])
    glass = bpy.data.materials.new('Cornea')
    glass.use_nodes = True
    g = glass.node_tree.nodes.get('Principled BSDF')
    g.inputs['Transmission Weight'].default_value = 1
    g.inputs['IOR'].default_value = 1.04
    g.inputs['Roughness'].default_value = .045
    return scene,skin,glass

def grid(scene,skin,glass,parts,outline,name,pts,faces,n,part,pivot,cap,levels,flip):
    if name.startswith(('Iris','Cornea')):
        faces.append(list(range(len(pts)-n,len(pts))))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([p[0] for p in pts],[],[f[::-1] if flip else f for f in faces])
    mesh.update()
    ob = bpy.data.objects.new(name,mesh)
    scene.collection.objects.link(ob)
    ob.data.materials.append(glass if name.startswith('Cornea') else skin)
    if cap:
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
        if any(not e.is_manifold for e in bm.edges):
            raise ValueError(f'{name} 躯干未闭合')
        bm.to_mesh(mesh)
        bm.free()
    uv = mesh.uv_layers.new()
    for face in mesh.polygons:
        face.use_smooth = True
        seam = not part and max(pts[k][1][1] for k in face.vertices)-min(pts[k][1][1] for k in face.vertices)>800
        for idx in face.loop_indices:
            u,v = pts[mesh.loops[idx].vertex_index][1]
            if seam and v>752: v -= 1440
            if name.startswith('Barbel') and len(face.vertices)==n:
                # 管口单独展开成圆盘，避免两端封面沿圆周压成一条线。
                a = 2*pi*(mesh.loops[idx].vertex_index%n)/n
                u,v = u+8*cos(a),1240+8*sin(a)
            elif cap and max(face.vertices)<n:
                k = mesh.loops[idx].vertex_index
                u,v = 4025+8*outline[k][0],1112-360*outline[k][1]
            elif cap and len(face.vertices)==n:
                k = mesh.loops[idx].vertex_index
                a = 2*pi*(k%n)/n
                u,v = 4020+30*cos(a),820+30*sin(a)
            # 图集按整像素索引绘制，采样坐标落在该像素的中心。
            uv.data[idx].uv = ((u+.5)/4096,1-(v+.5)/2048)
    for j,label in enumerate(('Jaw','Operculum','Ray','Tissue','Slit','Ex','Ey','Ez')):
        attr = mesh.attributes.new(label,'FLOAT','POINT')
        attr.data.foreach_set('value',np.array([p[2][j] for p in pts],dtype='f'))
    for j,label in enumerate(('Jaw','Operculum')):
        if not any(p[2][j]>0 for p in pts): continue
        if not ob.data.shape_keys: ob.shape_key_add(name='Basis')
        key = ob.shape_key_add(name=label)
        # 只保存可编辑的目标形态，运行时由权重驱动一次。
        key.value = 0
        for v,p in zip(key.data,pts):
            w = p[2][j]
            if j:
                v.co.y += np.sign(v.co.y)*w*.009
            else:
                x,z,t = v.co.x-.455,v.co.z,-.36*w
                v.co.x,v.co.z = .455+x*cos(t)-z*sin(t),z*cos(t)+x*sin(t)
    mod = ob.modifiers.new(name='Catmull-Clark',type='SUBSURF')
    mod.levels = levels
    mod.render_levels = levels+1
    parts.append((ob,part,pivot))


def check_parts(parts, graph, exported=None):
    """在实际导出精度上检查零位和口鳃运动极值，避免再次把满幅形态烘进基础网格。"""
    trees = {}
    for ob,kind,_ in parts:
        keys = ob.data.shape_keys
        if keys and any(k.value for k in keys.key_blocks[1:]):
            raise ValueError(f'{ob.name} 形态键未归零')
        m = ob.evaluated_get(graph).data
        m.calc_loop_triangles()
        faces = np.array([t.vertices[:] for t in m.loop_triangles])
        if exported and ob.name in exported:
            faces = exported[ob.name]
        if kind==0 and exported:
            # UV 腹缝的两份顶点还原成同一个几何点，检查实际发布三角面是否闭合。
            edges = np.concatenate([faces[:,[i,(i+1)%3]] for i in range(3)])
            pairs,count = np.unique(np.sort(edges,axis=1),axis=0,return_counts=True)
            if not np.all(count==2): raise ValueError(f'导出躯干存在开口或非流形边 {[(m.vertices[int(i)].co[:],int(c)) for (i,_),c in zip(pairs[count!=2][:3],count[count!=2][:3])]}')
        base = np.array([v.co[:] for v in m.vertices])
        jaw,gill = [np.array([v.value for v in m.attributes[name].data]) for name in ('Jaw','Operculum')]
        if kind==3:
            a,b,c = base[faces].transpose(1,0,2)
            direction = 1 if ob.name=='Caudal0' else np.sign(base[:,1].mean())
            if np.any(np.cross(b-a,c-a)[:,1]*direction<=0):
                raise ValueError('尾鳍在静息侧投影中翻折')
        # 与 photoV 相同的铰点、吸水相位幅度和吞咽角。负数是角膜标记。
        for angle,opened in ([(0,0),(.065,0),(.105,0),(.245,0),(.425,0),(0,1),(.425,1)] if keys else [(0,0)]):
            p = base.copy()
            x,z = base[:,0]-.455,base[:,2]
            t = -angle*np.maximum(jaw,0)
            p[:,0] = .455+x*np.cos(t)-z*np.sin(t)
            p[:,2] = z*np.cos(t)+x*np.sin(t)
            if opened: p[:,1] += np.sign(p[:,1])*gill*.004*(1.6+.9*1.5)
            tree = BVHTree.FromPolygons(p,faces,all_triangles=True)
            for i,j in tree.overlap(tree):
                if i<j and set(faces[i]).isdisjoint(faces[j]):
                    raise ValueError(f'{ob.name} 在 {angle} rad、鳃开度 {opened} 自穿，位置 {p[faces[i]].mean(axis=0)}')
            if not angle and not opened: trees[ob.name] = tree
    if 'Caudal0' not in trees and trees['Caudal-1'].overlap(trees['Caudal1']):
        raise ValueError('尾鳍两层相交')
    for side in (('0',) if 'Caudal0' in trees else ('-1','1')):
        if not trees['Caudal'+side].overlap(trees['Body and buccal cavity']):
            raise ValueError('尾鳍脱离尾柄')
    for side in ('-1','1'):
        for name in ('Pectoral','Pelvic'):
            if not trees[name+side].overlap(trees['Body and buccal cavity']):
                raise ValueError(f'{name} {side} 脱离肌鞘')
        if trees['Cornea'+side].overlap(trees['Iris'+side]):
            raise ValueError(f'角膜 {side} 穿入虹膜')


def export(parts,source,dst,species,meta,eye=(.381,.063,.028)):
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    check_parts(parts, graph)
    bpy.ops.wm.save_as_mainfile(filepath=str(source))


    # 使用细分后的逐角 UV，保留腹线图集接缝和顶点域权重，索引按不透明/前向分段。
    verts,indices,opaque_parts = [],[],{}
    opaque = 0
    for ob,kind,pivot in sorted(parts,key=lambda p: p[1] in range(1,6) or p[0].name.startswith('Cornea')):
        evaluated = ob.evaluated_get(graph)
        m = evaluated.to_mesh(preserve_all_data_layers=True,depsgraph=graph)
        m.calc_loop_triangles()
        lookup = {}
        first = len(verts)
        for tri in m.loop_triangles:
            for corner in tri.loops:
                k = m.loops[corner].vertex_index
                u,v = m.uv_layers.active.data[corner].uv
                key = (k,u,v)
                if key not in lookup:
                    lookup[key] = len(verts)
                    vert = m.vertices[k]
                    x,y,z = vert.co
                    if species=="clown" and kind==0 and .03<x<.226 and abs(y)>.025:
                        # 细分后按肩部真实纵向距离和椭圆弧角重新铺鳞，避免肌鞘同心环把鳞列拉成条纹。
                        def ease(t):
                            t = min(1,max(0,t))
                            return t*t*(3-2*t)
                        mix = ease((x-.03)/.07)*ease((.226-x)/.035)*ease((abs(y)-.025)/.035)
                        u += mix*((48.5+5000*(.5-x))/4096-u)
                        v += mix*(1-(752.5+720*atan2(y*2.05,z-.017)/pi)/2048-v)
                    nx,ny,nz = vert.normal
                    jaw,gill,w,tissue,slit,ex,ey,ez = [m.attributes[label].data[k].value for label in
                        ('Jaw','Operculum','Ray','Tissue','Slit','Ex','Ey','Ez')]
                    verts.append([x,z,-y,nx,nz,-ny,u,1-v,kind,w,.18*w,*pivot,gill,slit,tissue,jaw,ex,ey,ez])
                indices.append(lookup[key])
        if kind==0 or ob.name.startswith('Iris'):
            opaque = len(indices)
            opaque_parts[ob.name] = first,np.array([k for k,u,v in lookup])
        evaluated.to_mesh_clear()

    data = np.array(verts,dtype='<f4')
    assert np.isfinite(data).all() and 0<opaque<len(indices)
    # 保留所有动画权重，按简化后实际使用的顶点重新紧凑排列。
    # 简化器只处理不透明段，避免透明鳍的包围盒改变误差归一化。
    opaque_count = max(indices[:opaque])+1
    result = subprocess.run(['node',str(Path(__file__).with_name('clown_mesh.mjs')),str(opaque_count),species,*map(str,eye)],
                            input=data[:opaque_count].tobytes()+np.array(indices[:opaque],dtype='<u4').tobytes(),
                            stdout=subprocess.PIPE,check=True)
    surface = np.frombuffer(result.stdout,dtype='<u4')
    triangles = surface.reshape(-1,3)
    exported = {}
    for name,(first,ids) in opaque_parts.items():
        picked = triangles[(triangles[:,0]>=first)&(triangles[:,0]<first+len(ids))]
        if not len(picked): raise ValueError(f'{name} 导出缺面')
        exported[name] = ids[picked-first]
    check_parts(parts,graph,exported)
    # 顶点属性按索引首次访问顺序存放，避免重排三角面后跨块读取。
    used,first,indices = np.unique(np.concatenate((surface,indices[opaque:])),return_index=True,return_inverse=True)
    order = np.argsort(first)
    used = used[order]
    indices = np.argsort(order)[indices]
    opaque = len(surface)
    data = data[used]
    # 紧凑排列后全部顶点可用 16 位索引。保留 0xffff 作为图形 API 的重启标记。
    if len(data)>65535: raise ValueError('超出 16 位索引范围')
    attrs,accessors,views,blob = {},[],[],bytearray()
    start = 0
    for label,n in [('POSITION',3),('NORMAL',3),('TEXCOORD_0',2),('_FIN',3),('_PIV',3),('_DETAIL',4),('_EYE',3),(None,1)]:
        a = data[:,start:start+n] if label else np.array(indices,dtype='<u2')
        start += n
        acc = dict(bufferView=len(views),componentType=5126 if label else 5123,count=len(a),type='VEC'+str(n) if label else 'SCALAR')
        if label=='POSITION': acc.update(min=a.min(0).tolist(),max=a.max(0).tolist())
        if label: attrs[label] = len(accessors)
        accessors.append(acc)
        views.append(dict(buffer=0,byteOffset=len(blob),byteLength=a.nbytes))
        blob.extend(a.tobytes())

    meta.update(slice=opaque,studio=True)
    doc = dict(asset=dict(version='2.0',generator=species+'_studio.py'),scene=0,scenes=[dict(nodes=[0])],
               nodes=[dict(mesh=0,name=f'fish_{species}',extras=meta)],meshes=[dict(primitives=[dict(attributes=attrs,indices=len(attrs))])],
               accessors=accessors,bufferViews=views,buffers=[dict(uri=f'fish_{species}.bin',byteLength=len(blob))])
    (dst/f'fish_{species}.bin').write_bytes(blob)
    (dst/f'fish_{species}.gltf').write_text(json.dumps(doc),encoding='utf8')
    print('Studio',len(data),'vertices',len(indices)//3,'triangles',opaque//3,'opaque')
