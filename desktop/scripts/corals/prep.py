"""Blender 无界面：扫描原件 → 摆正、切底座、减面 → 烘焙全部中间量到 .assets-src/corals/work/<名>.npz，导出中模与 lod。
用法：blender -b --factory-startup -P prep.py -- <名...>。颜色与贴图合成在 compose.py"""
import bpy, bmesh, sys, json, math, os, pathlib, time
import numpy as np, mathutils as mu
HERE = pathlib.Path(__file__).resolve().parent; sys.path.insert(0, str(HERE))
import bl_common as B, polyps
ROOT = HERE.parent.parent; SRC = ROOT/'.assets-src'/'corals'; WORK = SRC/'work'; OUT = ROOT/'public'/'assets'/'models'
MAN = json.load(open(HERE/'manifest.json', encoding='utf8'))['assets']
SIZE = int(os.environ.get('CORAL_SIZE', 4096))

def load_scan(name, a):
    """导入、烘变换、焊缝、摆正"""
    bpy.ops.import_scene.gltf(filepath=str(SRC/f'{name}.glb'), merge_vertices=True); bpy.context.view_layer.update()
    o = max((x for x in bpy.data.objects if x.type=='MESH'), key=lambda x: len(x.data.vertices))
    E = lambda r: mu.Euler([math.radians(v) for v in r]).to_matrix().to_4x4()
    M = E(a.get('rot2',[0,0,0]))@E(a['rot'])@mu.Matrix.Scale(a['unit'],4)@o.matrix_world
    o.parent = None; o.data.transform(M); o.matrix_world = mu.Matrix.Identity(4); o.name = 'hi'
    for x in [x for x in bpy.data.objects if x!=o]: bpy.data.objects.remove(x)
    return o

def clean(o, cut):
    """切底座（切口封盖，封盖面的 UV 收成一点）、丢碎块、底面落到 z = 0、按根部足迹居中"""
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)
    uv = bm.loops.layers.uv.active; z0 = min(v.co.z for v in bm.verts)
    if cut:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:]+bm.edges[:]+bm.faces[:], plane_co=(0,0,z0+cut), plane_no=(0,0,1), clear_inner=True)
        rim = [e for e in bm.edges if e.is_boundary]; f = bmesh.ops.holes_fill(bm, edges=rim, sides=0)['faces']
        f = bmesh.ops.triangulate(bm, faces=f)['faces']
        for x in f:
            q = None
            for l in x.loops:
                for k in l.vert.link_loops:
                    if k.face not in f: q = k[uv].uv.copy(); break
                if q: break
            for l in x.loops: l[uv].uv = q or mu.Vector((0.5,0.5))
    seen, parts = set(), []
    for v in bm.verts:
        if v in seen: continue
        st, c = [v], []; seen.add(v)
        while st:
            x = st.pop(); c.append(x)
            for e in x.link_edges:
                y = e.other_vert(x)
                if y not in seen: seen.add(y); st.append(y)
        parts.append(c)
    parts.sort(key=len, reverse=True); drop = [v for c in parts[1:] if len(c)<0.02*len(bm.verts) for v in c]
    bmesh.ops.delete(bm, geom=drop, context='VERTS'); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.to_mesh(o.data); bm.free(); B.smooth_shade(o.data)
    v = B.verts(o.data); v[:,2] -= v[:,2].min(); foot = v[v[:,2]<0.12*v[:,2].max()]; v[:,:2] -= (foot[:,:2].min(0)+foot[:,:2].max(0))/2; B.set_verts(o.data, v)
    return len(parts)-1, len(drop)

def radii(a): return [a['polyp']*0.6, a['polyp']*1.6, a['branch']*2.2]
def join_polyps(hi, a):
    """水螅体并入高模：同一物体，AO 才能互相遮挡"""
    p = polyps.add(hi, a); [p.data.materials.append(m) for m in hi.data.materials]; p.data.polygons.foreach_set('material_index', np.ones(len(p.data.polygons), np.int32)); B.only(hi, p, active=hi); bpy.ops.object.join()

def scan_variation(o, a):
    """原件反照率采到顶点再沿网格平滑：R = 枝粗尺度明暗、G = 数倍枝粗尺度明暗、B = 冷暖。沿网格做，所以不在 UV 接缝处断"""
    im = next(n.image for n in o.data.materials[0].node_tree.nodes if n.type=='TEX_IMAGE' and n.image and any(l.to_node.type in('BSDF_PRINCIPLED','MIX','MIX_RGB') for l in n.outputs[0].links))
    W, H = im.size; px = np.empty(W*H*4, np.float32); im.pixels.foreach_get(px); px = px.reshape(H,W,4); me = o.data; nl = len(me.loops)
    uv = np.empty(nl*2, np.float32); me.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1,2); lv = np.empty(nl, np.int32); me.loops.foreach_get('vertex_index', lv)
    c = px[np.clip((uv[:,1]*H).astype(int),0,H-1), np.clip((uv[:,0]*W).astype(int),0,W-1), :3]; N = len(me.vertices); k = np.maximum(np.bincount(lv, minlength=N),1)
    c = np.stack([np.bincount(lv, c[:,i], N)/k for i in range(3)], 1); L = np.log(c.mean(1)+0.02); T = np.log((c[:,0]+0.02)/(c[:,2]+0.02)); e = B.edges(me); v = B.verts(me)
    d = np.linalg.norm(v[e[:,0]]-v[e[:,1]], axis=1).mean(); it = lambda r: int(np.clip((r/d)**2*1.2, 2, 3000))
    out = np.concatenate([B.lap_smooth(np.stack([L],1), e, it(a['branch'])), B.lap_smooth(np.stack([L],1), e, it(a['branch']*4)), B.lap_smooth(np.stack([T],1), e, it(a['branch']*1.5))], 1)
    q = np.percentile(out, [5,50,95], axis=0); return np.clip((out-q[1])/np.maximum(q[2]-q[0],1e-4)*1.6, -1, 1)

def hi_material(o, a, dims):
    """高模材质：原反照率 + 原法线贴图；烘焙时换发光输入"""
    im = {}; soft = not o.data.materials
    for n in ([] if soft else o.data.materials[0].node_tree.nodes):
        if n.type!='TEX_IMAGE' or not n.image: continue
        to = [l.to_node.type for l in n.outputs[0].links]
        if 'NORMAL_MAP' in to: im['nor'] = n.image
        elif any(x in('BSDF_PRINCIPLED','MIX','MIX_RGB') for x in to): im['alb'] = n.image
        elif 'SEPARATE_COLOR' in to or 'GROUP' in to: im.setdefault('ao', n.image)
    if not soft and ('alb' not in im or 'nor' not in im): raise RuntimeError(f'{o.name}: 原件缺反照率或法线贴图 {im}')
    sw = []
    for kind in ('scan','polyp'):
        m, t, e, out = B.nodes_mat(kind); N, L = t.nodes, t.links; ta = N.new('ShaderNodeAttribute' if soft else 'ShaderNodeTexImage')
        if soft: ta.attribute_name = 'tag'      # 软体件没有原件贴图，这一路改传建模标记
        else: ta.image = im['alb']
        geo = N.new('ShaderNodeNewGeometry')
        if kind=='scan' and not soft:
            tn = N.new('ShaderNodeTexImage'); tn.image = im['nor']; tn.image.colorspace_settings.name = 'Non-Color'; nm = N.new('ShaderNodeNormalMap'); L.new(tn.outputs[0], nm.inputs['Color']); nrm = nm.outputs[0]
        else: nrm = geo.outputs['Normal']
        df = N.new('ShaderNodeBsdfDiffuse'); L.new(nrm, df.inputs['Normal']); at = {}
        for k in ('rel','var','pol'): at[k] = N.new('ShaderNodeAttribute'); at[k].attribute_name = k
        sc = N.new('ShaderNodeVectorMath'); sc.operation = 'DIVIDE'; sc.inputs[1].default_value = dims; off = N.new('ShaderNodeVectorMath'); off.operation = 'ADD'; off.inputs[1].default_value = (0.5,0.5,0); L.new(geo.outputs['Position'], sc.inputs[0]); L.new(sc.outputs[0], off.inputs[0])
        wn = N.new('ShaderNodeVectorMath'); wn.operation = 'MULTIPLY_ADD'; wn.inputs[1].default_value = wn.inputs[2].default_value = (0.5,)*3; L.new(nrm, wn.inputs[0]); cb = N.new('ShaderNodeCombineColor')
        for k,(d,ins) in enumerate([(max(dims)*0.45,False), (a['polyp']*2.5,False), (a['branch']*1.6,True)]):
            n = N.new('ShaderNodeAmbientOcclusion'); n.samples = 8; n.inside = ins; n.only_local = True; n.inputs['Distance'].default_value = d
            if not ins: L.new(nrm, n.inputs['Normal'])
            L.new(n.outputs['AO'], cb.inputs[k])
        if kind=='scan': o.data.materials.clear()
        o.data.materials.append(m); sw.append((L, out, e, df, dict(alb=ta.outputs[0], rel=at['rel'].outputs[0], var=at['var'].outputs[0], pol=at['pol'].outputs[0], pos=off.outputs[0], wn=wn.outputs[0], occ=cb.outputs[0])))
    def use(k):
        for L, out, e, df, S in sw:
            if k=='nor': L.new(df.outputs[0], out.inputs[0])
            else: L.new(S[k], e.inputs[0]); L.new(e.outputs[0], out.inputs[0])
    return use

def repack(o, reserve=False):
    """中模的 UV 岛重排：底座那块空出来的面积还给珊瑚，岛间留 4 像素以上。高模仍用原 UV 取原贴图"""
    B.only(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, rotate_method='ANY', scale=True, margin_method='FRACTION', margin=5/4096, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')
    if reserve: d = o.data.uv_layers.active.data; uv = np.empty(len(d)*2,np.float32); d.foreach_get('uv',uv); d.foreach_set('uv',uv*(1-polyps.TILE-0.002))

def bake_all(name, hi, low, a, use):
    me = low.data; nisl = B.islands(me); scale, auv, area = B.uv_scale(me); L = math.sqrt(area/len(me.polygons)*2.3); ext = max(L*0.6, a['polyps']['r']*1.5 if a.get('polyps') else 0)
    bk, lo = B.Baker(low, SIZE, ext, ext*3), B.Baker(low, SIZE//2, ext, ext*3, 8); d = {}; pol = bool(a.get('polyps'))      # 缓变量半分辨率烘焙，合成时双线性放大
    for k, kind, spp, w in [('nor','NORMAL',4,bk),('alb','EMIT',2,bk)]+([('pol','EMIT',3,bk)] if pol else [])+[('rel','EMIT',2,lo),('var','EMIT',1,lo),('pos','EMIT',1,lo),('wn','EMIT',2,lo),('occ','EMIT',10,lo)]:
        t = time.time(); w.target(); use(k); r = w.run(kind, [hi], spp); d[k] = r[...,:3].astype(np.float16); print('bake', k, f'{time.time()-t:.0f}s', flush=True)
        if k=='nor': d['hit'] = (r[...,3]>0.5)
    bk.target(); n = bk.t.nodes.new('ShaderNodeAttribute'); n.attribute_name = 'isl'; bk.t.links.new(n.outputs['Color'], bk.e.inputs[0]); r = bk.run('EMIT', None, 1, margin=0)
    isl = np.round(r[...,0]*255).astype(np.int32)+256*np.round(r[...,1]*255).astype(np.int32)+1; isl[r[...,2]<0.5] = 0; d['isl'] = isl
    v = B.verts(me); dims = (v.max(0)-v.min(0)).tolist()
    meta = dict(texel=scale/SIZE, uv_area=auv, area=area, islands=int(nisl), dims=dims, tris=len(me.polygons), size=SIZE, radii=radii(a))
    WORK.mkdir(parents=True, exist_ok=True)
    for k,x in d.items(): np.save(WORK/f'{name}.{k}.npy', x)
    json.dump(meta, open(WORK/f'{name}.json','w'), indent=1); return meta

def finish(name, low, fringe=None):
    """导出中模与 lod（≤ 9000 面，同一套 UV 与贴图）"""
    d = OUT/name; lod = B.decimate(low, 'lod', 8600)
    if fringe: polyps.fringe(low, fringe)
    print('中模', name, len(low.data.polygons), '面'); B.export(low, str(d), name); B.export(lod, str(d), f'{name}_lod'); return len(lod.data.polygons)

if __name__=='__main__':
    want = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    for name, a in MAN.items():
        if 'url' not in a or (want and name not in want): continue
        t = time.time(); B.reset(); hi = load_scan(name, a); parts = clean(hi, a['cut']); v = B.verts(hi.data); dims = v.max(0)-v.min(0)
        B.put_attr(hi.data, 'rel', np.clip(B.relief(hi.data, radii(a)), -1, 1)); B.put_attr(hi.data, 'var', scan_variation(hi, a)); use = hi_material(hi, a, [float(max(dims))]*3)
        low = B.decimate(hi, 'low', a['tris'], 0.30+0.50*np.clip(B.exposure(hi)/0.5,0,1))
        if a.get('polyps'): join_polyps(hi, a)
        t1 = time.time(); repack(low, bool(a.get('fringe'))); print('repack', f'{time.time()-t1:.0f}s', B.uv_scale(low.data)[1]); meta = bake_all(name, hi, low, a, use); n = finish(name, low)
        print('PREP', name, '碎块', parts, {k:(np.round(x,4) if not isinstance(x,list) else np.round(x,3).tolist()) for k,x in meta.items()}, 'lod', n, f'{time.time()-t:.0f}s', flush=True)
