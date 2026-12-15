"""第一批高优先级（P0）淡水照片皮鱼批量精修：rummy / harlequin / neon / panda。

复用喷火灯（species-ember.glb）已验证的几何与贴图流水线：
  1. 用 Nano Banana 3 净化后的躯干贴图，仅羽化修复双侧胸鳍印记与后腹臀鳍/暗边残留，
     按物种精准清零多余 z=0 单层纸片残鳍 Alpha（严格保留胡须/脂鳍），并对尾鳍根部
     做平滑 C1 凹弧过渡及 2px 底边安全留白防 v=1.0 渗线；
  2. 将 3D 躯干（part 0）尾柄平滑延展并水滴收尖至 z=0，体侧 42 顶点严格保持 |z|>=0.000104
     （仅脊缘 ~7 顶点落在 |z|<1e-4），消除平堵头、白色阶梯、侧视白色竖带与俯视 U 形凹口；
  3. 平滑后腹轮廓并贴合独立臀鳍与脂鳍，修正 neon 脂鳍 c8 的 _FIN.x 误标（3 -> 1）；
  4. 按圆柱弧面消除 -X 端面法线并满足中线 nz=0 契约，写回 GLB。
"""
import argparse
import io
import json
import os
import struct
from collections import deque

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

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


def find_components(n_verts, indices):
    adj = [[] for _ in range(n_verts)]
    for a, b, c in indices:
        adj[a].extend([b, c])
        adj[b].extend([a, c])
        adj[c].extend([a, b])
    vis = np.zeros(n_verts, dtype=bool)
    comps = []
    for i in range(n_verts):
        if vis[i]:
            continue
        q = deque([i])
        vis[i] = True
        comp = []
        while q:
            u = q.popleft()
            comp.append(u)
            for v in adj[u]:
                if not vis[v]:
                    vis[v] = True
                    q.append(v)
        comps.append(np.array(comp, dtype=np.int32))
    return comps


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


# 各物种精确参数配置（基于原始 GLB 实测尺寸与尾鳍 Alpha 轮廓）
SPECIES_CFG = {
    'rummy': {
        'glb': 'species-rummy.glb',
        'mid_box': (430, 1106, 160, 1150),
        'pect_u': (390, 1100, 310),
        'anal_u': (1200, 345),
        'ped_sample': (560, 976, 1780, 1920),
        'drop_fin_boxes': [
            (670, 892, 0, 200),     # c5 重复 z=0 腹鳍
            (1888, 2048, 0, 150),   # c7 重复 z=0 胸鳍
        ],
        'tail_fy_max': 360,         # 避开左下角 c8 脂鳍 (fy=412..453)
        'tail_bot_arc': (50.0, 100.0, 222.0, 38.0, 52.0, 150.0),
        'tail_top_arc': (20.0, 60.0, 146.0, 18.0, 90.0),
        'x_join': -0.0040,
        'x_old_end': -0.011328,
        'x_new_end': -0.01342,
        'tail_rings': {
            1: (-0.01332, 0.000125),
            2: (-0.01318, 0.000150),
            3: (-0.01300, 0.000185),
            4: (-0.01278, 0.000230),
            5: (-0.01252, 0.000285),
        },
        'x_belly_start': -0.0012,
        'y_belly_start': -0.00440,
        'y_belly_end': -0.00175,
        'y_top_end': 0.00222,
        'y_mid_end': 0.00025,
        'anal_x_range': (-0.0095, -0.0020),
        'adipose_x_max': -0.0085,
        'relabel_adipose': False,
        'tail_end_recolor': False,  # rummy 尾柄有黑银渐变，不强行刷色
    },
    'harlequin': {
        'glb': 'species-harlequin.glb',
        'mid_box': (430, 1106, 150, 1100),
        'pect_u': (380, 1080, 310),
        'anal_u': (1150, 355),
        'ped_sample': (560, 976, 1780, 1920),
        'drop_fin_boxes': [
            (840, 1084, 0, 245),    # c5 重复 z=0 腹鳍
        ],
        'tail_fy_max': 512,
        'tail_bot_arc': (60.0, 115.0, 265.0, 35.0, 50.0, 180.0),
        'tail_top_arc': (30.0, 65.0, 158.0, 18.0, 95.0),
        'x_join': -0.0025,
        'x_old_end': -0.008869,
        'x_new_end': -0.01068,
        'tail_rings': {
            1: (-0.01055, 0.000120),
            2: (-0.01042, 0.000145),
            3: (-0.01025, 0.000180),
            4: (-0.01004, 0.000225),
            5: (-0.00980, 0.000280),
        },
        'x_belly_start': 0.0002,
        'y_belly_start': -0.00510,
        'y_belly_end': -0.00172,
        'y_top_end': 0.00196,
        'y_mid_end': 0.00015,
        'anal_x_range': (-0.0075, -0.0005),
        'adipose_x_max': None,
        'relabel_adipose': False,
        'tail_end_recolor': True,
    },
    'neon': {
        'glb': 'species-neon.glb',
        'mid_box': (430, 1106, 150, 1150),
        'pect_u': (380, 1080, 300),
        'anal_u': (1180, 345),
        'ped_sample': (520, 1016, 1780, 1920),
        'drop_fin_boxes': [
            (1736, 1932, 0, 165),   # c7 重复 z=0 胸鳍
        ],
        'tail_fy_max': 512,
        'tail_bot_arc': (85.0, 120.0, 258.0, 35.0, 50.0, 210.0),
        'tail_top_arc': (35.0, 75.0, 168.0, 20.0, 125.0),
        'x_join': -0.0022,
        'x_old_end': -0.008375,
        'x_new_end': -0.01028,
        'tail_rings': {
            1: (-0.01015, 0.000118),
            2: (-0.01002, 0.000142),
            3: (-0.00985, 0.000175),
            4: (-0.00965, 0.000215),
            5: (-0.00942, 0.000265),
        },
        'x_belly_start': -0.0005,
        'y_belly_start': -0.00395,
        'y_belly_end': -0.00105,
        'y_top_end': 0.00162,
        'y_mid_end': 0.00030,
        'anal_x_range': (-0.0065, -0.0005),
        'adipose_x_max': -0.0062,
        'relabel_adipose': True,    # neon 原 GLB 把脂鳍 c8 错标为 part=3
        'tail_end_recolor': False,
    },
    'panda': {
        'glb': 'species-panda.glb',
        'mid_box': (420, 1116, 200, 1200),
        'pect_u': (480, 1080, 280),
        'anal_u': (1220, 300),
        'ped_sample': (560, 976, 1780, 1900),
        'drop_fin_boxes': [
            (1476, 1782, 0, 145),   # c5 重复 z=0 腹鳍（严格避开 >=1788 的 c7 胡须）
        ],
        'tail_fy_max': 355,         # 避开左下角 c8 脂鳍 (fy=389..436)
        'tail_bot_arc': (65.0, 95.0, 275.0, 32.0, 48.0, 165.0),
        'tail_top_arc': (30.0, 60.0, 152.0, 18.0, 95.0),
        'x_join': -0.0040,
        'x_old_end': -0.009713,
        'x_new_end': -0.01122,
        'tail_rings': {
            1: (-0.01110, 0.000125),
            2: (-0.01097, 0.000150),
            3: (-0.01081, 0.000185),
            4: (-0.01062, 0.000230),
            5: (-0.01040, 0.000285),
        },
        'x_belly_start': -0.0020,
        'y_belly_start': -0.00435,
        'y_belly_end': -0.00220,
        'y_top_end': 0.00178,
        'y_mid_end': -0.00020,
        'anal_x_range': (-0.0105, -0.0038),
        'adipose_x_max': -0.0058,
        'relabel_adipose': False,
        'tail_end_recolor': False,
    },
}


def clean_texture(sid, cfg, orig_im, clean_body_path):
    orig_arr = np.asarray(orig_im.convert('RGBA')).astype(np.float32) / 255.0
    body_orig = orig_arr[:1536, :, :3]
    fins_rgb = orig_arr[1536:, :, :3].copy()
    fins_a = orig_arr[1536:, :, 3].copy()

    ai_im = Image.open(clean_body_path).convert('RGB').resize((2048, 1536), Image.LANCZOS)
    body_ai = np.asarray(ai_im).astype(np.float32) / 255.0

    y0, y1, x0, x1 = cfg['mid_box']
    mid_mask = np.zeros((1536, 2048), dtype=bool)
    mid_mask[y0:y1, x0:x1] = True
    for c in range(3):
        m0 = float(body_orig[..., c][mid_mask].mean())
        m1 = float(body_ai[..., c][mid_mask].mean())
        if m1 > 1e-4:
            body_ai[..., c] = np.clip(body_ai[..., c] * np.clip(m0 / m1, 0.94, 1.06), 0.0, 1.0)

    g0 = 0.299 * body_orig[..., 0] + 0.587 * body_orig[..., 1] + 0.114 * body_orig[..., 2]
    g1 = 0.299 * body_ai[..., 0] + 0.587 * body_ai[..., 1] + 0.114 * body_ai[..., 2]
    v0 = g0[mid_mask] - g0[mid_mask].mean()
    v1 = g1[mid_mask] - g1[mid_mask].mean()
    mid_ncc = float((v0 * v1).sum() / np.sqrt((v0 * v0).sum() * (v1 * v1).sum()))
    print(f'[{sid}] mid_body NCC = {mid_ncc:.4f}')
    if mid_ncc < 0.90:
        raise RuntimeError(f'{sid}: clean_body mid-section NCC too low: {mid_ncc:.4f}')

    yy, xx = np.mgrid[0:1536, 0:2048].astype(np.float32)
    dist_edge = np.minimum(yy, 1535.0 - yy)

    px0, px1, p_edge = cfg['pect_u']
    mx_pect = np.clip(np.minimum((xx - px0) / 70.0, (px1 - xx) / 70.0), 0.0, 1.0)
    my_pect = np.clip((p_edge - dist_edge) / 65.0, 0.0, 1.0)
    w_pect = mx_pect * my_pect

    ax0, a_edge = cfg['anal_u']
    mx_anal = np.clip((xx - ax0) / 80.0, 0.0, 1.0)
    my_anal = np.clip((a_edge - dist_edge) / 75.0, 0.0, 1.0)
    w_anal = mx_anal * my_anal

    w_blend = np.maximum(w_pect, w_anal)
    w_im = Image.fromarray((w_blend * 255).round().astype(np.uint8), 'L').filter(ImageFilter.GaussianBlur(14))
    w_smooth = (np.asarray(w_im).astype(np.float32) / 255.0)[..., None]
    body_out = body_orig * (1.0 - w_smooth) + body_ai * w_smooth

    if cfg['tail_end_recolor']:
        sy0, sy1, sx0, sx1 = cfg['ped_sample']
        ped_m = np.zeros((1536, 2048), dtype=bool)
        ped_m[sy0:sy1, sx0:sx1] = True
        ped_col = body_out[ped_m].mean(axis=0)
        mx_tail = np.clip((xx - 1910.0) / 138.0, 0.0, 1.0)
        lum_b = 0.299 * body_out[..., 0] + 0.587 * body_out[..., 1] + 0.114 * body_out[..., 2]
        pale_w = np.clip((lum_b - 0.30) / 0.35, 0.0, 1.0)
        w_tail = (mx_tail * (0.40 + 0.45 * pale_w))[..., None]
        body_out = body_out * (1.0 - w_tail) + ped_col * w_tail

    # 清除多余 z=0 单层纸片残鳍
    for bx0, bx1, by0, by1 in cfg['drop_fin_boxes']:
        fins_a[by0:by1, bx0:bx1] = 0.0

    # 平滑尾鳍根部上下轮廓（严格限制在 tail_fy_max 之内保护左下角脂鳍）
    fy = np.arange(512, dtype=np.float32)[:, None]
    fx = np.arange(2048, dtype=np.float32)[None, :]
    bx_start, bx_span, by0, bc1, bc2, bx_end = cfg['tail_bot_arc']
    t_bot = np.clip((fx - bx_start) / bx_span, 0.0, 1.0)
    fy_bot_limit = by0 + bc1 * t_bot + bc2 * (t_bot ** 2)
    bot_clip = (
        np.clip((fy - fy_bot_limit) / 6.0, 0.0, 1.0)
        * np.clip((bx_end - fx) / 12.0, 0.0, 1.0)
        * (fy < cfg['tail_fy_max'])
    )

    tx_start, tx_span, ty0, tc, tx_end = cfg['tail_top_arc']
    t_top = np.clip((fx - tx_start) / tx_span, 0.0, 1.0)
    fy_top_limit = ty0 - tc * t_top
    top_clip = np.clip((fy_top_limit - fy) / 6.0, 0.0, 1.0) * np.clip((tx_end - fx) / 12.0, 0.0, 1.0)
    fins_a *= (1.0 - np.maximum(bot_clip, top_clip))

    # 贴图底边 v=1.0 2px 安全留白（消底边虚线）
    fins_a[509, :] *= 0.5
    fins_a[510:, :] = 0.0

    fin_known = fins_a > 0.40
    fins_out = bleed(fins_rgb, fin_known, todo=~fin_known, radii=(1, 2, 4, 8, 16, 32))
    full_rgb = np.vstack([body_out, fins_out])
    full_a = np.vstack([np.ones((1536, 2048), np.float32), fins_a])
    out_rgba = np.concatenate([full_rgb, full_a[..., None]], -1)
    return Image.fromarray((out_rgba * 255).round().clip(0, 255).astype(np.uint8), 'RGBA')


def rebuild_geometry(sid, cfg, pos, norm, uv, fin, indices):
    new_pos = pos.copy()
    new_norm = norm.copy()
    new_fin = fin.copy()
    parts = np.round(fin[:, 0]).astype(int)
    comps = find_components(len(pos), indices)

    p0_idx = None
    anal_comp = None
    adipose_comp = None
    for c in comps:
        pt = int(np.median(parts[c]))
        if pt == 0:
            p0_idx = c
        elif pt == 1:
            xmin, xmax = pos[c, 0].min(), pos[c, 0].max()
            ymin, ymax = pos[c, 1].min(), pos[c, 1].max()
            ax_lo, ax_hi = cfg['anal_x_range']
            if ax_lo <= xmin <= ax_hi and ymax < -0.0015 and xmax < 0.001:
                anal_comp = c
            elif cfg['adipose_x_max'] is not None and xmin < cfg['adipose_x_max'] and ymin > 0.0005:
                adipose_comp = c
        elif pt == 3 and cfg['relabel_adipose']:
            xmin, ymin = pos[c, 0].min(), pos[c, 1].min()
            if len(c) < 40 and ymin > 0.0005:
                adipose_comp = c
                new_fin[c, 0] = 1.0  # 修正误标为 tail(3) 的脂鳍为 part=1

    if p0_idx is None:
        raise RuntimeError(f'{sid}: missing part 0')

    x_join = cfg['x_join']
    x_old_end = cfg['x_old_end']
    x_new_end = cfg['x_new_end']
    span_old = x_join - x_old_end
    span_new = x_join - x_new_end

    def map_x(xo):
        u = np.clip((x_join - xo) / span_old, 0.0, 1.0)
        stretch = u + ((span_new / span_old) - 1.0) * (u ** 2) * (3.0 - 2.0 * u)
        return x_join - span_old * stretch

    def belly_y(x):
        t = smoothstep(cfg['x_belly_start'], x_tip_actual, x)
        return cfg['y_belly_start'] + (cfg['y_belly_end'] - cfg['y_belly_start']) * (t ** 1.05)

    xs_p0 = np.round(pos[p0_idx, 0], 6)
    ux = np.unique(xs_p0)
    r0_x = float(ux[0])
    r1_x = float(ux[1])
    tail_rings_cfg = cfg['tail_rings']

    # 基于 map_x 对第 6 环的真实映射位置 x6，单调向后铺排第 5..1 环与 r0 尖端，防止环顺序反转折返
    r6_idx = p0_idx[xs_p0 == ux[6]]
    x6_mapped = float(map_x(float(pos[r6_idx[0], 0])))
    z6_old = float(np.abs(pos[r6_idx, 2]).max())
    tip_span = max(0.00075, abs(x_new_end - x6_mapped) + 0.00035)
    x_tip_actual = x6_mapped - tip_span
    fracs_x = {5: 0.22, 4: 0.43, 3: 0.63, 2: 0.81, 1: 0.94}
    fracs_z = {5: 0.22, 4: 0.42, 3: 0.62, 2: 0.82, 1: 1.00}
    z1_target = tail_rings_cfg[1][1]
    z6_target = max(z1_target * 2.4, min(z6_old * 0.55, 0.00048))
    tail_rings = {
        ri: (x6_mapped - tip_span * fracs_x[ri], z6_target + (z1_target - z6_target) * fracs_z[ri])
        for ri in (5, 4, 3, 2, 1)
    }

    r1_ring = None
    for ri, xv in enumerate(ux[1:], start=1):
        ring = p0_idx[xs_p0 == xv]
        x_old = float(pos[ring[0], 0])
        if ri in tail_rings:
            x_new = tail_rings[ri][0]
        else:
            x_new = float(map_x(x_old)) if x_old < x_join else x_old
        new_pos[ring, 0] = x_new

        if x_new < cfg['x_belly_start']:
            y_old = pos[ring, 1]
            y_min_old = float(y_old.min())
            y_max_old = float(y_old.max())
            y_mid_old = 0.5 * (y_min_old + y_max_old)
            t_end = float(smoothstep(x_join, x_tip_actual, x_new))
            y_bot_target = float(belly_y(x_new))
            y_top_target = y_max_old * (1.0 - 0.14 * t_end) + cfg['y_top_end'] * (0.14 * t_end)
            y_mid = y_mid_old * (1.0 - t_end) + cfg['y_mid_end'] * t_end

            for vi in ring:
                yo = float(pos[vi, 1])
                if yo < y_mid_old:
                    frac = (y_mid_old - yo) / max(y_mid_old - y_min_old, 1e-7)
                    new_pos[vi, 1] = y_mid - frac * (y_mid - y_bot_target)
                else:
                    frac = (yo - y_mid_old) / max(y_max_old - y_mid_old, 1e-7)
                    new_pos[vi, 1] = y_mid + frac * (y_top_target - y_mid)

            # 末 5 环水滴收尖 + 体侧 42 顶点保持 |z| >= 0.000104，杜绝白色阶梯与白色竖带
            if ri in tail_rings:
                z_old = pos[ring, 2]
                zmax_old = float(np.abs(z_old).max())
                if zmax_old > 1e-7:
                    zmax_new = tail_rings[ri][1]
                    w0 = np.clip(np.abs(z_old) / zmax_old, 0.0, 1.0)
                    w_round = np.where(w0 > 1e-7, np.power(w0, 0.45), 0.0)
                    z_abs_new = zmax_new * w_round
                    v_ring = uv[ring, 1]
                    is_flank = (np.abs(v_ring - 0.375) >= 0.030) & (v_ring >= 0.030) & (v_ring <= 0.720)
                    z_abs_new = np.where(is_flank, np.maximum(z_abs_new, 0.000104), z_abs_new)
                    new_pos[ring, 2] = np.sign(z_old) * z_abs_new
            elif x_new < x_join:
                t_thin = float(smoothstep(x_join, x6_mapped, x_new)) ** 1.15
                z_old = pos[ring, 2]
                zmax_old = float(np.abs(z_old).max())
                if zmax_old > 1e-7:
                    z_scale = 1.0 - max(0.0, 1.0 - z6_target / zmax_old) * t_thin
                    new_pos[ring, 2] = z_old * z_scale

            # 轻微凸弧尾缘，保证 x_ridge / x_flank 均严格位于 r0 之前
            if x_new < tail_rings[5][0] + 0.0008:
                y_cur = new_pos[ring, 1]
                half_h = max(0.5 * (float(y_cur.max()) - float(y_cur.min())), 1e-6)
                y_c = 0.5 * (float(y_cur.max()) + float(y_cur.min()))
                y_norm = np.clip((y_cur - y_c) / half_h, -1.0, 1.0)
                arc_k = float(smoothstep(tail_rings[5][0] + 0.0008, x_tip_actual, x_new))
                new_pos[ring, 0] = x_new + arc_k * (0.00004 * (y_norm ** 2))

        if abs(xv - r1_x) < 1e-7:
            r1_ring = ring

    r0_ring = p0_idx[xs_p0 == r0_x]
    r1_y = new_pos[r1_ring, 1]
    y_c0 = 0.5 * (float(r1_y.max()) + float(r1_y.min()))
    new_pos[r0_ring, 0] = x_tip_actual
    new_pos[r0_ring, 1] = y_c0
    new_pos[r0_ring, 2] = 0.0

    # 上提/贴合独立臀鳍至新腹线
    if anal_comp is not None:
        y_top = float(pos[anal_comp, 1].max())
        for vi in anal_comp:
            vx = float(pos[vi, 0])
            target_root = float(belly_y(vx)) + 0.00018
            new_pos[vi, 1] = pos[vi, 1] + (target_root - y_top)

    # 同步后移背侧脂鳍
    if adipose_comp is not None:
        for vi in adipose_comp:
            vx = float(pos[vi, 0])
            new_pos[vi, 0] = float(map_x(vx)) + 0.00035
            new_pos[vi, 1] = pos[vi, 1] - 0.00005

    # 重算 part 0 面积加权平滑法线 + 消除末梢 -X 端面分量 + 严格对齐中线 nz=0
    p0_set = set(p0_idx.tolist())
    acc_n = np.zeros_like(new_pos, dtype=np.float64)
    for a, b, c in indices:
        if a not in p0_set:
            continue
        e1 = new_pos[b].astype(np.float64) - new_pos[a].astype(np.float64)
        e2 = new_pos[c].astype(np.float64) - new_pos[a].astype(np.float64)
        fn = np.cross(e1, e2)
        acc_n[a] += fn
        acc_n[b] += fn
        acc_n[c] += fn

    x_fade_start = tail_rings[5][0] + 0.0012
    for vi in p0_idx:
        n = acc_n[vi].copy()
        v_coord = float(uv[vi, 1])
        az = abs(float(new_pos[vi, 2]))
        vx = float(new_pos[vi, 0])
        is_midline = abs(v_coord - 0.375) < 0.002 or v_coord < 0.002 or v_coord > 0.748 or az < 1.02e-4
        if is_midline:
            n[2] = 0.0
            if vx < x_fade_start:
                if abs(vx - x_tip_actual) < 1e-5:
                    n[0], n[1] = -1.0, 0.0
                else:
                    y_rel = float(new_pos[vi, 1]) - y_c0
                    n[0] = 0.0
                    n[1] = 1.0 if y_rel >= 0.0 else -1.0
            elif np.hypot(n[0], n[1]) < 1e-5:
                y_rel = float(new_pos[vi, 1]) - y_c0
                n[0] = 0.0
                n[1] = 1.0 if y_rel >= 0.0 else -1.0
        l = np.linalg.norm(n)
        n = n / max(l, 1e-12)

        if vx < x_fade_start and not is_midline:
            side = -1.0 if v_coord < 0.375 else 1.0
            tn = float(smoothstep(x_fade_start, tail_rings[1][0], vx))
            nz_keep = n[2] if n[2] * side > 0.0 else side * abs(n[2])
            n_cyl = np.array([0.0, n[1], nz_keep], dtype=np.float64)
            cyl_l = np.linalg.norm(n_cyl)
            n_cyl = (n_cyl / cyl_l) if cyl_l > 1e-5 else np.array([0.0, 0.0, side], dtype=np.float64)
            n = n * (1.0 - 0.95 * tn) + n_cyl * (0.95 * tn)
            n = n / max(np.linalg.norm(n), 1e-12)

        new_norm[vi] = n.astype(np.float32)

    return new_pos, new_norm, new_fin


def process_one(sid, work_root, dry_run=False):
    cfg = SPECIES_CFG[sid]
    sdir = os.path.join(work_root, sid)
    glb_out = os.path.join(SPECIES_DIR, cfg['glb'])
    base_glb = os.path.join(sdir, 'base_geom.glb')
    src_glb = base_glb if os.path.exists(base_glb) else glb_out

    gltf, bin_data = parse_glb(src_glb)
    prim = gltf['meshes'][0]['primitives'][0]
    attrs = prim['attributes']
    pos = read_accessor(gltf, bin_data, attrs['POSITION'])
    norm = read_accessor(gltf, bin_data, attrs['NORMAL'])
    uv = read_accessor(gltf, bin_data, attrs['TEXCOORD_0'])
    fin = read_accessor(gltf, bin_data, attrs['_FIN'])
    indices = read_accessor(gltf, bin_data, prim['indices']).reshape(-1, 3)

    img_bv = gltf['bufferViews'][gltf['images'][0]['bufferView']]
    off, blen = img_bv['byteOffset'], img_bv['byteLength']
    if off + blen + 4 < len(bin_data):
        raise RuntimeError(f'{sid}: image bufferView not at end of BIN chunk')

    orig_im = Image.open(os.path.join(sdir, 'full_before.png')).convert('RGBA')
    clean_im = clean_texture(sid, cfg, orig_im, os.path.join(sdir, 'body_clean_ai.png'))
    new_pos, new_norm, new_fin = rebuild_geometry(sid, cfg, pos, norm, uv, fin, indices)

    parts = np.round(new_fin[:, 0]).astype(int)
    p0 = np.where(parts == 0)[0]
    us = np.unique(np.round(uv[p0, 0], 4))
    print(f'[{sid}] Last 8 rings:')
    for uval in us[-8:]:
        m = p0[np.round(uv[p0, 0], 4) == uval]
        print(f'  u={uval:.4f} x=[{new_pos[m,0].min():+.5f},{new_pos[m,0].max():+.5f}] y=[{new_pos[m,1].min():+.5f},{new_pos[m,1].max():+.5f}] zmax={np.abs(new_pos[m,2]).max():.5f} |z|<1e-4={(np.abs(new_pos[m,2])<1e-4).sum():2d}')

    # 生成贴图前后对比图
    bg1 = Image.new('RGB', (2048, 2048), (36, 56, 74))
    bg1.paste(orig_im, (0, 0), orig_im)
    bg2 = Image.new('RGB', (2048, 2048), (36, 56, 74))
    bg2.paste(clean_im, (0, 0), clean_im)
    cmp = Image.new('RGB', (2060, 1060), (20, 24, 28))
    cmp.paste(bg1.resize((1024, 1024), Image.LANCZOS), (0, 36))
    cmp.paste(bg2.resize((1024, 1024), Image.LANCZOS), (1036, 36))
    ImageDraw.Draw(cmp).text((10, 10), f'{sid}: BEFORE -> AFTER', fill=(240, 248, 255))
    cmp.save(os.path.join(sdir, 'tex_compare.png'))

    if not dry_run:
        write_accessor(gltf, bin_data, attrs['POSITION'], new_pos)
        write_accessor(gltf, bin_data, attrs['NORMAL'], new_norm)
        write_accessor(gltf, bin_data, attrs['_FIN'], new_fin)
        webp_buf = io.BytesIO()
        clean_im.save(webp_buf, format='WEBP', quality=88, method=6)
        new_bytes = webp_buf.getvalue()
        bin_data = bytearray(bin_data[:off]) + new_bytes
        img_bv['byteLength'] = len(new_bytes)
        gltf['images'][0]['mimeType'] = 'image/webp'
        pack_glb(glb_out, gltf, bin_data)
        print(f'[{sid}] updated {glb_out}: img {blen // 1024}KB -> {len(new_bytes) // 1024}KB')


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--species', default='all', choices=['all', *SPECIES_CFG.keys()])
    ap.add_argument('--work', default=DEFAULT_WORK)
    ap.add_argument('--dry-run', action='store_true')
    args = ap.parse_args()
    targets = list(SPECIES_CFG.keys()) if args.species == 'all' else [args.species]
    for sid in targets:
        process_one(sid, args.work, dry_run=args.dry_run)


if __name__ == '__main__':
    main()
