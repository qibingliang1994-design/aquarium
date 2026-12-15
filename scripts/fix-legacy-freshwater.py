"""第三批（P1/P2）旧管线淡水鱼精修：oto / guppy / ryukin / betta / gourami。

修复内容：
  1. 对贴图底边 v=1.0 存在有效像素渗线的物种（oto/guppy/ryukin/betta/gourami），
     在最底 3 行做平滑 Alpha 淡出至 0 并重做外扩溢色 bleed，消除尾鳍外缘 1px 细虚线；
  2. species-oto.glb（小精灵）：
     - 清零腹底正中 z=0 多余竖直纸片胸鳍 c6（u ∈ [0.550, 0.670], v ∈ [0.625, 0.795]）；
     - 将过粗钝平尾柄（rearZ=0.00080, nx=-0.72）沿 -X 平滑延展至 -0.01143，zmax 单调收至
       0.00013（体侧保持 |z|>=0.000104），并平滑消除 -X 端面法线；
  3. species-guppy.glb（孔雀鱼）：
     - 平滑收窄尾柄末 5 环（zmax 由 0.00035 收至 0.000125，体侧保持 |z|>=0.000104 消除背缘
       |z|<1e-4 阶梯），并将 r0 置于凸尖端 -0.00458，消除 -X 端面法线；
  4. species-ryukin.glb（琉金金鱼）：
     - 柔和消除尾柄末段 -X 端面法线（保留自然圆柱弧面），同步清理 410px 底边触边渗线。
"""
import argparse
import io
import json
import os
import struct

import numpy as np
from PIL import Image, ImageDraw

SPECIES_DIR = os.path.join('public', 'fish-models', 'species')
DEFAULT_WORK = os.path.join(os.path.expanduser('~'), r'.gemini\antigravity\brain\98ad617e-a779-460d-9dc3-98dc33055137\scratch\fish_batch_fix')


def parse_glb(path):
    with open(path, 'rb') as f:
        buf = f.read()
    jlen = struct.unpack_from('<I', buf, 12)[0]
    gltf = json.loads(buf[20:20 + jlen].decode('utf8'))
    bin_off = 20 + jlen + 8
    return gltf, bytearray(buf[bin_off:])


def pack_glb(path, gltf, bin_data):
    while len(bin_data) % 4 != 0:
        bin_data.append(0)
    gltf['buffers'][0]['byteLength'] = len(bin_data)
    new_json = json.dumps(gltf, separators=(',', ':'), ensure_ascii=False).encode('utf8')
    while len(new_json) % 4 != 0:
        new_json += b' '
    total = 12 + 8 + len(new_json) + 8 + len(bin_data)
    header = struct.pack('<III', 0x46546C67, 2, total)
    j_chunk = struct.pack('<II', len(new_json), 0x4E4F534A) + new_json
    b_chunk = struct.pack('<II', len(bin_data), 0x004E4942) + bytes(bin_data)
    with open(path, 'wb') as f:
        f.write(header + j_chunk + b_chunk)


def read_accessor(gltf, bin_data, acc_idx):
    acc = gltf['accessors'][acc_idx]
    bv = gltf['bufferViews'][acc['bufferView']]
    off = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    cnt = acc['count']
    tmap = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
    dtmap = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
    ncomp = tmap[acc['type']]
    dt = dtmap[acc['componentType']]
    arr = np.frombuffer(bin_data, dtype=dt, count=cnt * ncomp, offset=off).copy()
    return arr.reshape(cnt, ncomp) if ncomp > 1 else arr


def write_accessor(gltf, bin_data, acc_idx, arr):
    acc = gltf['accessors'][acc_idx]
    bv = gltf['bufferViews'][acc['bufferView']]
    off = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    raw = arr.astype(np.float32).tobytes()
    if len(raw) != arr.size * 4:
        raise RuntimeError('Unexpected accessor byte length')
    bin_data[off:off + len(raw)] = raw
    if 'min' in acc and arr.ndim == 2:
        acc['min'] = [float(x) for x in arr.min(axis=0)]
    if 'max' in acc and arr.ndim == 2:
        acc['max'] = [float(x) for x in arr.max(axis=0)]


def boxf(a, r):
    for ax in (0, 1):
        pad = [(r + 1, r) if i == ax else (0, 0) for i in range(a.ndim)]
        c = np.cumsum(np.pad(a, pad, mode='edge'), axis=ax)
        n = c.shape[ax]
        a = (np.take(c, range(2 * r + 1, n), axis=ax) - np.take(c, range(0, n - 2 * r - 1), axis=ax)) / (2 * r + 1)
    return a


def bleed(rgb, known, todo=None, radii=(1, 2, 4, 8, 16, 32)):
    rgb = rgb.copy()
    filled = known.copy()
    todo = ~known if todo is None else todo
    acc_c = rgb * filled[..., None]
    acc_w = filled.astype(np.float32)
    for rad in radii:
        bc = boxf(acc_c, rad)
        bw = boxf(acc_w, rad)
        take = todo & ~filled & (bw > 0.02)
        rgb[take] = bc[take] / bw[take][..., None]
        acc_c[take] = rgb[take]
        acc_w[take] = 1.0
        filled |= take
    return rgb


def smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def recompute_part0_normals(pos, indices, p0_idx, x_fade_start, x_tip):
    """重算 part 0 平滑法线 + 消除末梢 -X 端面分量并保持中线 nz=0。"""
    p0_set = set(p0_idx.tolist())
    acc_n = np.zeros_like(pos, dtype=np.float64)
    for a, b, c in indices:
        if a not in p0_set:
            continue
        e1 = pos[b].astype(np.float64) - pos[a].astype(np.float64)
        e2 = pos[c].astype(np.float64) - pos[a].astype(np.float64)
        fn = np.cross(e1, e2)
        acc_n[a] += fn
        acc_n[b] += fn
        acc_n[c] += fn

    r0_m = p0_idx[np.abs(pos[p0_idx, 0] - x_tip) < 1e-5]
    y_c0 = float(pos[r0_m, 1].mean()) if len(r0_m) else float(pos[p0_idx, 1].mean())

    out_norm = np.zeros_like(pos, dtype=np.float32)
    for vi in p0_idx:
        n = acc_n[vi].copy()
        az = abs(float(pos[vi, 2]))
        vx = float(pos[vi, 0])
        is_midline = az < 1.0e-4
        if is_midline:
            n[2] = 0.0
            if abs(vx - x_tip) < 1e-5:
                n[0], n[1] = -1.0, 0.0
            elif vx < x_fade_start or np.hypot(n[0], n[1]) < 1e-5:
                y_rel = float(pos[vi, 1]) - y_c0
                n[0] = 0.0
                n[1] = 1.0 if y_rel >= 0.0 else -1.0
        l = np.linalg.norm(n)
        n = n / max(l, 1e-12)

        if vx < x_fade_start and not is_midline:
            side = 1.0 if pos[vi, 2] >= 0.0 else -1.0
            tn = float(smoothstep(x_fade_start, x_tip + 0.00005, vx))
            nz_keep = n[2] if n[2] * side > 0.0 else side * abs(n[2])
            n_cyl = np.array([0.0, n[1], nz_keep], dtype=np.float64)
            cyl_l = np.linalg.norm(n_cyl)
            n_cyl = (n_cyl / cyl_l) if cyl_l > 1e-5 else np.array([0.0, 0.0, side], dtype=np.float64)
            n = n * (1.0 - 0.95 * tn) + n_cyl * (0.95 * tn)
            n = n / max(np.linalg.norm(n), 1e-12)
        out_norm[vi] = n.astype(np.float32)
    return out_norm


LEGACY_CFG = {
    'oto': {
        'glb': 'species-oto.glb',
        'drop_boxes_px': [(1126, 1372, 796, 1020)],   # 腹底 z=0 重复纸片胸鳍 c6
        'mode': 'extend_taper',
        'x_join': -0.0065,
        'x_old_end': -0.01069,
        'x_tip': -0.01143,
        'z1_target': 0.000130,
        'z6_target': 0.000480,
    },
    'guppy': {
        'glb': 'species-guppy.glb',
        'drop_boxes_px': [],
        'mode': 'taper_only',
        'x_join': -0.0022,
        'x_old_end': -0.00451,
        'x_tip': -0.00458,
        'z1_target': 0.000125,
        'z6_target': 0.000320,
    },
    'ryukin': {
        'glb': 'species-ryukin.glb',
        'drop_boxes_px': [],
        'mode': 'normals_only',
        'x_fade_start': -0.0122,
        'x_tip': -0.01416,
    },
    'betta': {
        'glb': 'species-betta.glb',
        'drop_boxes_px': [],
        'mode': 'edge_only',
    },
    'gourami': {
        'glb': 'species-gourami.glb',
        'drop_boxes_px': [],
        'mode': 'edge_only',
    },
}


def process_one(sid, work_root, dry_run=False):
    cfg = LEGACY_CFG[sid]
    sdir = os.path.join(work_root, sid)
    glb_out = os.path.join(SPECIES_DIR, cfg['glb'])
    base_glb = os.path.join(sdir, 'base_geom.glb')
    src_glb = base_glb if os.path.exists(base_glb) else glb_out

    gltf, bin_data = parse_glb(src_glb)
    prim = gltf['meshes'][0]['primitives'][0]
    attrs = prim['attributes']
    pos = read_accessor(gltf, bin_data, attrs['POSITION'])
    norm = read_accessor(gltf, bin_data, attrs['NORMAL'])
    fin = read_accessor(gltf, bin_data, attrs['_FIN'])
    indices = read_accessor(gltf, bin_data, prim['indices']).reshape(-1, 3)

    img_bv = gltf['bufferViews'][gltf['images'][0]['bufferView']]
    off, blen = img_bv['byteOffset'], img_bv['byteLength']
    if off + blen + 4 < len(bin_data):
        raise RuntimeError(f'{sid}: image bufferView not at end of BIN chunk')

    im = Image.open(os.path.join(sdir, 'full_before.png')).convert('RGBA')
    arr = np.asarray(im).astype(np.float32) / 255.0
    W, H = im.size

    # 1. 清除多余 z=0 纸片鳍（仅 oto c6）并修复底边 v=1.0 渗线
    for bx0, bx1, by0, by1 in cfg['drop_boxes_px']:
        arr[by0:by1, bx0:bx1, 3] = 0.0
    arr[H - 3, :, 3] *= 0.5
    arr[H - 2:, :, 3] = 0.0
    # 只在 fin 区（下 37.5%）对零 Alpha 区域外扩溢色
    h_body = int(H * 0.625)
    fin_a = arr[h_body:, :, 3]
    known_f = fin_a > 0.40
    arr[h_body:, :, :3] = bleed(arr[h_body:, :, :3], known_f, todo=~known_f, radii=(1, 2, 4, 8, 16))
    out_im = Image.fromarray((arr * 255).round().clip(0, 255).astype(np.uint8), 'RGBA')

    # 2. 按模式更新尾柄几何与法线
    parts = np.round(fin[:, 0]).astype(int)
    p0_idx = np.where(parts == 0)[0]
    new_pos = pos.copy()
    new_norm = norm.copy()

    mode = cfg['mode']
    if mode in ('extend_taper', 'taper_only'):
        xs_p0 = np.round(pos[p0_idx, 0], 5)
        ux = np.unique(xs_p0)
        r0_x = float(ux[0])
        r6_idx = p0_idx[xs_p0 == ux[6]]
        x_join = cfg['x_join']
        x_old_end = cfg['x_old_end']
        x_tip = cfg['x_tip']

        if mode == 'extend_taper':
            span_old = x_join - x_old_end
            span_new = x_join - x_tip

            def map_x(xo):
                u = np.clip((x_join - xo) / span_old, 0.0, 1.0)
                stretch = u + ((span_new / span_old) - 1.0) * (u ** 2) * (3.0 - 2.0 * u)
                return x_join - span_old * stretch

            x6_mapped = float(map_x(float(pos[r6_idx[0], 0])))
        else:
            def map_x(xo):
                return xo
            x6_mapped = float(pos[r6_idx[0], 0])

        tip_span = max(0.00025, abs(x_tip - x6_mapped))
        if mode == 'extend_taper':
            tip_span = max(0.00075, abs(x_tip - x6_mapped) + 0.00025)
        x_tip_actual = x6_mapped - tip_span
        fracs_x = {5: 0.20, 4: 0.40, 3: 0.60, 2: 0.78, 1: 0.92}
        fracs_z = {5: 0.20, 4: 0.40, 3: 0.60, 2: 0.80, 1: 1.00}
        z1_t, z6_t = cfg['z1_target'], cfg['z6_target']
        tail_rings = {
            ri: (x6_mapped - tip_span * fracs_x[ri], z6_t + (z1_t - z6_t) * fracs_z[ri])
            for ri in (5, 4, 3, 2, 1)
        }

        for ri, xv in enumerate(ux[1:], start=1):
            ring = p0_idx[xs_p0 == xv]
            x_old = float(pos[ring[0], 0])
            x_new = tail_rings[ri][0] if ri in tail_rings else (float(map_x(x_old)) if x_old < x_join else x_old)
            new_pos[ring, 0] = x_new
            if ri in tail_rings:
                z_old = pos[ring, 2]
                zmax_old = float(np.abs(z_old).max())
                if zmax_old > 1e-7:
                    zmax_new = tail_rings[ri][1]
                    w0 = np.clip(np.abs(z_old) / zmax_old, 0.0, 1.0)
                    w_round = np.where(w0 > 1e-7, np.power(w0, 0.45), 0.0)
                    z_abs_new = zmax_new * w_round
                    # 按几何横截面比例识别体侧（避开背/腹脊极 4 顶点 w0 < 0.08），保持体侧 |z| >= 0.000104
                    is_flank = w0 >= 0.10
                    z_abs_new = np.where(is_flank, np.maximum(z_abs_new, 0.000104), z_abs_new)
                    new_pos[ring, 2] = np.sign(z_old) * z_abs_new
            elif x_new < x_join:
                t_thin = float(smoothstep(x_join, x6_mapped, x_new)) ** 1.15
                z_old = pos[ring, 2]
                zmax_old = float(np.abs(z_old).max())
                if zmax_old > 1e-7:
                    z_scale = 1.0 - max(0.0, 1.0 - z6_t / zmax_old) * t_thin
                    new_pos[ring, 2] = z_old * z_scale

        r0_ring = p0_idx[xs_p0 == r0_x]
        r1_ring = p0_idx[xs_p0 == ux[1]]
        y_c0 = 0.5 * (float(new_pos[r1_ring, 1].max()) + float(new_pos[r1_ring, 1].min()))
        new_pos[r0_ring, 0] = x_tip_actual
        new_pos[r0_ring, 1] = y_c0
        new_pos[r0_ring, 2] = 0.0

        p0_norms = recompute_part0_normals(new_pos, indices, p0_idx, x6_mapped + 0.0004, x_tip_actual)
        new_norm[p0_idx] = p0_norms[p0_idx]
    elif mode == 'normals_only':
        p0_norms = recompute_part0_normals(new_pos, indices, p0_idx, cfg['x_fade_start'], cfg['x_tip'])
        new_norm[p0_idx] = p0_norms[p0_idx]

    if mode != 'edge_only':
        xs_out = np.unique(np.round(new_pos[p0_idx, 0], 5))
        print(f'[{sid}] Last 7 rings:')
        for xv in xs_out[:7]:
            m = p0_idx[np.round(new_pos[p0_idx, 0], 5) == xv]
            print(f'  x={xv:+.5f} zmax={np.abs(new_pos[m,2]).max():.5f} |z|<1e-4={(np.abs(new_pos[m,2])<1e-4).sum():2d} nxMin={new_norm[m,0].min():+.2f}')

    # 生成对比图
    bg1 = Image.new('RGB', (W, H), (36, 56, 74))
    bg1.paste(im, (0, 0), im)
    bg2 = Image.new('RGB', (W, H), (36, 56, 74))
    bg2.paste(out_im, (0, 0), out_im)
    cmp = Image.new('RGB', (2060, 720), (20, 24, 28))
    th = int(1024 * H / W)
    cmp.paste(bg1.resize((1024, th), Image.LANCZOS), (0, 36))
    cmp.paste(bg2.resize((1024, th), Image.LANCZOS), (1036, 36))
    ImageDraw.Draw(cmp).text((10, 10), f'{sid}: BEFORE -> AFTER', fill=(240, 248, 255))
    cmp.save(os.path.join(sdir, 'tex_compare.png'))

    if not dry_run:
        if mode != 'edge_only':
            write_accessor(gltf, bin_data, attrs['POSITION'], new_pos)
            write_accessor(gltf, bin_data, attrs['NORMAL'], new_norm)
        webp_buf = io.BytesIO()
        out_im.save(webp_buf, format='WEBP', quality=88, method=6)
        new_bytes = webp_buf.getvalue()
        bin_data = bytearray(bin_data[:off]) + new_bytes
        img_bv['byteLength'] = len(new_bytes)
        gltf['images'][0]['mimeType'] = 'image/webp'
        pack_glb(glb_out, gltf, bin_data)
        print(f'[{sid}] updated {glb_out}: img {blen // 1024}KB -> {len(new_bytes) // 1024}KB')


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--species', default='all', choices=['all', *LEGACY_CFG.keys()])
    ap.add_argument('--work', default=DEFAULT_WORK)
    ap.add_argument('--dry-run', action='store_true')
    args = ap.parse_args()
    targets = list(LEGACY_CFG.keys()) if args.species == 'all' else [args.species]
    for sid in targets:
        process_one(sid, args.work, dry_run=args.dry_run)


if __name__ == '__main__':
    main()
