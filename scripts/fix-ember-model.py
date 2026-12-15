"""修复喷火灯（species-ember.glb）建模拆分错误与主体贴图残留鱼鳍。

修复内容：
  1. 用 Nano Banana 3 净化后的躯干贴图，仅对双侧胸鳍印记与臀鳍/后腹暗边残留区做羽化融合，
     保留其余 2K 高清躯干细节，并清除鳍图集里胸下多余的重复平面残鳍 c7；
  2. 将 3D 躯干（part 0）后段由 x=-0.00523 平滑延展至 x=-0.00645，形成圆润收尖的 3D 尾柄，
     自然包住尾鳍根部（消除尾柄硬竖缝与 2D 扁平尾柄）；
  3. 平滑上收后腹轮廓 y_belly_clean(x)，消除错切进躯干的臀鳍鼓包，并将独立臀鳍 c5 与脂鳍 c8
     按新轮廓精确贴合嵌入；
  4. 重算 part 0 平滑法线（中线 nz=0 无硬棱），同步更新 POSITION/NORMAL 缓冲与包围盒，写回 GLB。
"""
import argparse
import io
import json
import os
import struct
from collections import deque

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

GLB_PATH = os.path.join('public', 'fish-models', 'species', 'species-ember.glb')
DEFAULT_SCRATCH = os.path.join(os.path.expanduser('~'), r'.gemini\antigravity\brain\98ad617e-a779-460d-9dc3-98dc33055137\scratch\ember_fix')


def parse_glb(path):
    with open(path, 'rb') as f:
        buf = f.read()
    jlen = struct.unpack_from('<I', buf, 12)[0]
    gltf = json.loads(buf[20:20 + jlen].decode('utf8'))
    bin_off = 20 + jlen + 8
    bin_data = bytearray(buf[bin_off:])
    return gltf, bin_data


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


def clean_texture(orig_im, clean_body_path):
    """用 AI 无鳍躯干图羽化修复胸鳍/臀鳍残留区，并清理多余胸底残鳍 c7。"""
    orig_arr = np.asarray(orig_im.convert('RGBA')).astype(np.float32) / 255.0
    body_orig = orig_arr[:1536, :, :3]
    fins_rgb = orig_arr[1536:, :, :3].copy()
    fins_a = orig_arr[1536:, :, 3].copy()

    ai_im = Image.open(clean_body_path).convert('RGB').resize((2048, 1536), Image.LANCZOS)
    body_ai = np.asarray(ai_im).astype(np.float32) / 255.0

    # 用中段未修改区域匹配全局色温/亮度（钳制在 [0.94, 1.06]）
    mid_mask = np.zeros((1536, 2048), dtype=bool)
    mid_mask[440:1096, 150:1200] = True
    for c in range(3):
        m0 = float(body_orig[..., c][mid_mask].mean())
        m1 = float(body_ai[..., c][mid_mask].mean())
        if m1 > 1e-4:
            body_ai[..., c] = np.clip(body_ai[..., c] * np.clip(m0 / m1, 0.94, 1.06), 0.0, 1.0)

    # 校验中段未改动区域相关性
    g0 = 0.299 * body_orig[..., 0] + 0.587 * body_orig[..., 1] + 0.114 * body_orig[..., 2]
    g1 = 0.299 * body_ai[..., 0] + 0.587 * body_ai[..., 1] + 0.114 * body_ai[..., 2]
    v0 = g0[mid_mask] - g0[mid_mask].mean()
    v1 = g1[mid_mask] - g1[mid_mask].mean()
    mid_ncc = float((v0 * v1).sum() / np.sqrt((v0 * v0).sum() * (v1 * v1).sum()))
    print(f'[texture] mid_body NCC = {mid_ncc:.4f}')
    if mid_ncc < 0.93:
        raise RuntimeError(f'clean_body mid-section NCC too low: {mid_ncc:.4f}')

    # 构建双侧对称羽化蒙版（仅替换胸鳍残留区与后腹臀鳍/暗边残留区）
    yy, xx = np.mgrid[0:1536, 0:2048].astype(np.float32)
    dist_edge = np.minimum(yy, 1535.0 - yy)

    # 1) 胸鳍残留区：u ≈ 0.20..0.52 (x 410..1070), 距上下缘 < 290px
    mx_pect = np.clip(np.minimum((xx - 390.0) / 70.0, (1090.0 - xx) / 70.0), 0.0, 1.0)
    my_pect = np.clip((305.0 - dist_edge) / 65.0, 0.0, 1.0)
    w_pect = mx_pect * my_pect

    # 2) 后腹臀鳍 + 深灰边缘残留区：u ≈ 0.60..1.00 (x 1220..2048), 距上下缘 < 330px
    mx_anal = np.clip((xx - 1200.0) / 80.0, 0.0, 1.0)
    my_anal = np.clip((340.0 - dist_edge) / 75.0, 0.0, 1.0)
    w_anal = mx_anal * my_anal

    w_blend = np.maximum(w_pect, w_anal)
    # 羽化平滑过渡
    w_im = Image.fromarray((w_blend * 255).round().astype(np.uint8), 'L').filter(ImageFilter.GaussianBlur(14))
    w_smooth = (np.asarray(w_im).astype(np.float32) / 255.0)[..., None]

    body_out = body_orig * (1.0 - w_smooth) + body_ai * w_smooth

    # 2.5) 尾柄最右端与尾鳍根部色泽柔和对齐（取躯干尾柄鲜红主色，消除末端发淡泛白边缘）
    ped_m = np.zeros((1536, 2048), dtype=bool)
    ped_m[520:1016, 1820:1910] = True
    ped_red = body_out[ped_m].mean(axis=0)
    mx_tail = np.clip((xx - 1900.0) / 148.0, 0.0, 1.0)
    lum_b = 0.299 * body_out[..., 0] + 0.587 * body_out[..., 1] + 0.114 * body_out[..., 2]
    # 对最右端及偏亮区域温和拉向尾柄鲜红色泽，避免尾端发白边界
    pale_w = np.clip((lum_b - 0.30) / 0.35, 0.0, 1.0)
    w_tail = (mx_tail * (0.45 + 0.45 * pale_w))[..., None]
    body_out = body_out * (1.0 - w_tail) + ped_red * w_tail

    # 3) 清除鳍区里多余的胸底平面残鳍 c7（u ∈ [0.848, 0.935] -> x ∈ [1736, 1916]）
    fins_a[:, 1736:1918] = 0.0
    # 清理尾鳍根部上下轮廓：下缘沿平滑凹弧从尾柄底缘 C1 切线过渡到尾鳍下叶（消除直角阶跃），上缘仅收进尾柄内
    fy = np.arange(512, dtype=np.float32)[:, None]
    fx = np.arange(2048, dtype=np.float32)[None, :]
    t_bot = np.clip((fx - 75.0) / 110.0, 0.0, 1.0)
    fy_bot_limit = 296.0 + 48.0 * t_bot + 64.0 * (t_bot ** 2)
    bot_clip = np.clip((fy - fy_bot_limit) / 6.0, 0.0, 1.0) * np.clip((195.0 - fx) / 12.0, 0.0, 1.0)
    t_top = np.clip((fx - 40.0) / 65.0, 0.0, 1.0)
    fy_top_limit = 166.0 - 20.0 * t_top
    top_clip = np.clip((fy_top_limit - fy) / 6.0, 0.0, 1.0) * np.clip((105.0 - fx) / 12.0, 0.0, 1.0)
    fins_a *= (1.0 - np.maximum(bot_clip, top_clip))
    # 贴图底边 v=1.0 2px 安全留白，消除尾鳍下缘 1px 细虚线
    fins_a[509, :] *= 0.5
    fins_a[510:, :] = 0.0

    # 对有效鳍像素重新外扩溢色
    fin_known = fins_a > 0.40
    fins_out = bleed(fins_rgb, fin_known, todo=~fin_known, radii=(1, 2, 4, 8, 16, 32))

    full_rgb = np.vstack([body_out, fins_out])
    full_a = np.vstack([np.ones((1536, 2048), np.float32), fins_a])
    out_rgba = np.concatenate([full_rgb, full_a[..., None]], -1)
    return Image.fromarray((out_rgba * 255).round().clip(0, 255).astype(np.uint8), 'RGBA')


def smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def clean_belly_y(x):
    """喷火灯解剖学准确的后腹平滑轮廓线（x <= +0.0008），C1 衔接前腹。"""
    # x = +0.0008 处 y = -0.00236 (斜率 0); x = -0.00645 处收敛至 -0.00048
    t = smoothstep(0.0008, -0.00645, x)
    # 轻微上凸弧度使后腹饱满自然
    return -0.00236 + 0.00188 * (t ** 1.08)


def rebuild_geometry(pos, norm, uv, fin, indices):
    """重构 part 0 3D 尾柄（刀刃收薄至 0 + 弧形尾缘 + 侧面法线融合）与后腹轮廓，贴合臀鳍 c5 与脂鳍 c8。"""
    new_pos = pos.copy()
    new_norm = norm.copy()
    parts = np.round(fin[:, 0]).astype(int)
    comps = find_components(len(pos), indices)

    # 按中心 x 与质心 y 定位各连通分量
    p0_idx = None
    c5_anal = None
    c8_adipose = None
    for c in comps:
        pt = int(np.median(parts[c]))
        if pt == 0:
            p0_idx = c
        elif pt == 1:
            xmin, xmax = pos[c, 0].min(), pos[c, 0].max()
            ymin, ymax = pos[c, 1].min(), pos[c, 1].max()
            if -0.0040 < xmin < -0.0030 and ymax < -0.0015:
                c5_anal = c
            elif xmin < -0.0045 and ymin > 0.0008:
                c8_adipose = c

    if p0_idx is None or c5_anal is None or c8_adipose is None:
        raise RuntimeError(f'Missing expected components: p0={p0_idx is not None}, anal={c5_anal is not None}, adipose={c8_adipose is not None}')

    # ---------- 1. part 0 尾柄向后延展（x <= -0.0018 从 -0.005231 延展到 -0.006450）----------
    x_join = -0.00180
    x_old_end = -0.005231
    x_new_end = -0.006450
    span_old = x_join - x_old_end   # 0.003431
    span_new = x_join - x_new_end   # 0.004650

    def map_x(xo):
        u = np.clip((x_join - xo) / span_old, 0.0, 1.0)
        stretch = u + ((span_new / span_old) - 1.0) * (u ** 2) * (3.0 - 2.0 * u)
        return x_join - span_old * stretch

    xs_p0 = np.round(pos[p0_idx, 0], 6)
    ux = np.unique(xs_p0)
    r0_x = float(ux[0])
    r1_x = float(ux[1])

    # 末 5 环沿 x 平滑延展至 -0.00672，体侧 42 顶点保持 |z|>=0.000104 避免侧面泛白，最后 r1->r0 在 0.07mm 内收尖至 0
    tail_override = {
        1: (-0.00672, 0.000110),
        2: (-0.00664, 0.000125),
        3: (-0.00654, 0.000148),
        4: (-0.00641, 0.000178),
        5: (-0.00626, 0.000215),
    }

    # 先处理除封端环 r0 外的所有环，记录 r1 的 (v, y_new) 映射以展开原本单点塌缩的 r0
    r1_ring = None
    for ri, xv in enumerate(ux[1:], start=1):
        ring = p0_idx[xs_p0 == xv]
        x_old = float(pos[ring[0], 0])
        if ri in tail_override:
            x_new = tail_override[ri][0]
        else:
            x_new = float(map_x(x_old)) if x_old < x_join else x_old
        new_pos[ring, 0] = x_new

        if x_new < 0.0008:
            y_old = pos[ring, 1]
            y_min_old = float(y_old.min())
            y_max_old = float(y_old.max())
            y_mid_old = 0.5 * (y_min_old + y_max_old)
            t_end = float(smoothstep(-0.0020, -0.00679, x_new))
            t_flare = float(smoothstep(-0.0050, -0.00679, x_new))
            y_bot_target = float(clean_belly_y(x_new)) - 0.00040 * (t_flare ** 1.4)
            y_top_target = y_max_old * (1.0 - 0.12 * t_end) + 0.00105 * (0.12 * t_end) + 0.00010 * t_flare
            y_mid = y_mid_old * (1.0 - t_end) + 0.00026 * t_end

            for vi in ring:
                yo = float(pos[vi, 1])
                if yo < y_mid_old and y_bot_target > y_min_old:
                    frac = (y_mid_old - yo) / max(y_mid_old - y_min_old, 1e-7)
                    new_pos[vi, 1] = y_mid - frac * (y_mid - y_bot_target)
                elif yo < y_mid_old:
                    frac = (y_mid_old - yo) / max(y_mid_old - y_min_old, 1e-7)
                    new_pos[vi, 1] = y_mid - frac * (y_mid - min(y_min_old, y_bot_target))
                else:
                    frac = (yo - y_mid_old) / max(y_max_old - y_mid_old, 1e-7)
                    new_pos[vi, 1] = y_mid + frac * (y_top_target - y_mid)

            # 尾柄温和收薄 + 末 5 环超椭圆截面对体侧 42 顶点保持 |z|>=0.000104，仅脊缘 7 顶点落在 |z|<1e-4
            if ri in tail_override:
                z_old = pos[ring, 2]
                zmax_old = float(np.abs(z_old).max())
                if zmax_old > 1e-7:
                    zmax_new = tail_override[ri][1]
                    w0 = np.clip(np.abs(z_old) / zmax_old, 0.0, 1.0)
                    w_round = np.where(w0 > 1e-7, np.power(w0, 0.45), 0.0)
                    z_abs_new = zmax_new * w_round
                    v_ring = uv[ring, 1]
                    is_flank = (np.abs(v_ring - 0.375) >= 0.030) & (v_ring >= 0.030) & (v_ring <= 0.720)
                    z_abs_new = np.where(is_flank, np.maximum(z_abs_new, 0.000104), z_abs_new)
                    new_pos[ring, 2] = np.sign(z_old) * z_abs_new
            elif x_new < -0.0040:
                t_thin = float(smoothstep(-0.0040, -0.00638, x_new)) ** 1.25
                z_old = pos[ring, 2]
                zmax_old = float(np.abs(z_old).max())
                if zmax_old > 1e-7:
                    zmax_new = zmax_old * (1.0 - 0.50 * t_thin)
                    w0 = np.clip(np.abs(z_old) / zmax_old, 0.0, 1.0)
                    w_round = np.where(w0 > 1e-7, np.power(w0, 1.0 - 0.45 * t_thin), 0.0)
                    new_pos[ring, 2] = np.sign(z_old) * zmax_new * w_round

            # 轻微凸弧尾缘过渡：保持柔和弧形鳞缘的同时保证 x_ridge/x_flank 均严格位于 r0 之前
            if x_new < -0.0056:
                y_cur = new_pos[ring, 1]
                half_h = max(0.5 * (float(y_cur.max()) - float(y_cur.min())), 1e-6)
                y_c = 0.5 * (float(y_cur.max()) + float(y_cur.min()))
                y_norm = np.clip((y_cur - y_c) / half_h, -1.0, 1.0)
                arc_k = float(smoothstep(-0.0056, -0.00679, x_new))
                new_pos[ring, 0] = x_new + arc_k * (0.00004 * (y_norm ** 2))

        if abs(xv - r1_x) < 1e-7:
            r1_ring = ring

    # 封端环 r0：收尖至尾柄最末梢凸尖端 x = -0.00679（z=0），从上方俯视为完整水滴收尖
    r0_ring = p0_idx[xs_p0 == r0_x]
    r1_y = new_pos[r1_ring, 1]
    y_c0 = 0.5 * (float(r1_y.max()) + float(r1_y.min()))
    half_h0 = max(0.5 * (float(r1_y.max()) - float(r1_y.min())), 1e-6)
    new_pos[r0_ring, 0] = -0.00679
    new_pos[r0_ring, 1] = y_c0
    new_pos[r0_ring, 2] = 0.0

    # ---------- 2. 上提独立臀鳍 c5，使其上缘紧贴并嵌入新腹线 clean_belly_y(x) ----------
    y_c5_top = float(pos[c5_anal, 1].max())
    for vi in c5_anal:
        vx = float(pos[vi, 0])
        target_root = float(clean_belly_y(vx)) + 0.00018   # 嵌入腹内 0.18mm 防摆动露缝
        dy = target_root - y_c5_top
        new_pos[vi, 1] = pos[vi, 1] + dy

    # ---------- 3. 微调背侧脂鳍 c8，同步后移骑坐于新尾柄背脊之上 ----------
    for vi in c8_adipose:
        vx = float(pos[vi, 0])
        new_pos[vi, 0] = float(map_x(vx)) + 0.00045
        new_pos[vi, 1] = pos[vi, 1] - 0.00004

    # ---------- 4. 重算 part 0 面积加权平滑法线 + 末梢法线向侧面 (0,0,±1) 连续融合 ----------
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

    for vi in p0_idx:
        n = acc_n[vi].copy()
        v_coord = float(uv[vi, 1])
        az = abs(float(new_pos[vi, 2]))
        vx = float(new_pos[vi, 0])
        # 严格对齐 fish-parts.js: 所有 |z| < 1e-4 的顶点必须保持 nz=0 且 (nx, ny) 长度非零
        is_midline = abs(v_coord - 0.375) < 0.002 or v_coord < 0.002 or v_coord > 0.748 or az < 1.02e-4
        if is_midline:
            n[2] = 0.0
            # 刀刃末梢段（vx < -0.0052）：仅真正背/腹脊顶设为 (0, ±1, 0)，其余体侧顶点按 y_norm 连续过渡 ny，避免白色阶梯
            if vx < -0.0052:
                y_rel = float(new_pos[vi, 1]) - y_c0
                y_norm = float(np.clip(y_rel / max(half_h0, 1e-6), -1.0, 1.0))
                is_crest = (abs(v_coord - 0.375) < 0.004 or v_coord < 0.004 or v_coord > 0.746 or abs(y_norm) > 0.94)
                if is_crest:
                    n[0] = 0.0
                    n[1] = 1.0 if y_rel >= 0.0 else -1.0
                else:
                    ny_val = float(np.sign(y_norm) * (abs(y_norm) ** 2.2) * 0.78)
                    n[1] = ny_val
                    n[0] = -float(np.sqrt(max(1.0 - ny_val * ny_val, 0.0)))
            elif np.hypot(n[0], n[1]) < 1e-5:
                y_rel = float(new_pos[vi, 1]) - y_c0
                n[0] = 0.0
                n[1] = 1.0 if y_rel >= 0.0 else -1.0
        l = np.linalg.norm(n)
        n = n / max(l, 1e-12)

        # 末梢段（x < -0.0050）仅平滑消除 -X 端面法线分量，保留自然圆柱 (ny, nz) 弧面，消除背缘高光断层
        if vx < -0.0050 and not is_midline:
            side = -1.0 if v_coord < 0.375 else 1.0
            tn = float(smoothstep(-0.0050, -0.00635, vx))
            nz_keep = n[2] if n[2] * side > 0.0 else side * abs(n[2])
            n_cyl = np.array([0.0, n[1], nz_keep], dtype=np.float64)
            cyl_l = np.linalg.norm(n_cyl)
            n_cyl = (n_cyl / cyl_l) if cyl_l > 1e-5 else np.array([0.0, 0.0, side], dtype=np.float64)
            n = n * (1.0 - 0.95 * tn) + n_cyl * (0.95 * tn)
            n = n / max(np.linalg.norm(n), 1e-12)

        new_norm[vi] = n.astype(np.float32)

    return new_pos, new_norm


def draw_mesh_compare(pos_old, pos_new, fin, indices, out_path):
    W, H = 1200, 1200
    im = Image.new('RGB', (W, H), (18, 22, 28))
    dr = ImageDraw.Draw(im)
    parts = np.round(fin[:, 0]).astype(int)
    colors = {0: (255, 140, 80), 1: (80, 220, 255), 3: (120, 255, 120), 4: (255, 240, 80), 6: (255, 255, 255)}

    def draw_view(pos_arr, y_off, label):
        dr.text((20, y_off + 10), label, fill=(240, 248, 255))
        for a, b, c in indices:
            pt = int(parts[a])
            col = colors.get(pt, (200, 200, 200))
            pts = []
            for k in (a, b, c):
                px = int((pos_arr[k, 0] + 0.012) / 0.024 * (W - 80) + 40)
                py = int(y_off + 300 - pos_arr[k, 1] / 0.0065 * 260)
                pts.append((px, py))
            dr.polygon(pts, outline=col)

    draw_view(pos_old, 0, 'BEFORE: blunt peduncle cap at -5.2mm & anal bulge in part 0')
    draw_view(pos_new, 600, 'AFTER: sculpted 3D peduncle to -6.45mm & clean belly + lifted anal fin')
    im.save(out_path)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--work', default=DEFAULT_SCRATCH)
    ap.add_argument('--base-glb', default=None, help='未变形原始 GLB 基线（默认 <work>/base_geom.glb，若无则读仓库文件）')
    ap.add_argument('--base-tex', default=None, help='2K 躯干+鳍基线 RGBA 贴图（默认 <work>/full_before.png）')
    ap.add_argument('--ai', default=None)
    ap.add_argument('--dry-run', action='store_true')
    args = ap.parse_args()

    src_glb = args.base_glb or (os.path.join(args.work, 'base_geom.glb') if os.path.exists(os.path.join(args.work, 'base_geom.glb')) else GLB_PATH)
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
        raise RuntimeError('Image bufferView is not at end of BIN chunk')
    tex_path = args.base_tex or os.path.join(args.work, 'full_before.png')
    if os.path.exists(tex_path):
        orig_im = Image.open(tex_path).convert('RGBA')
    else:
        orig_im = Image.open(io.BytesIO(bytes(bin_data[off:off + blen]))).convert('RGBA')

    ai_path = args.ai or os.path.join(args.work, 'body_clean_ai.png')
    clean_im = clean_texture(orig_im, ai_path)

    new_pos, new_norm = rebuild_geometry(pos, norm, uv, fin, indices)
    parts = np.round(fin[:, 0]).astype(int)
    p0 = np.where(parts == 0)[0]
    xs_out = np.unique(np.round(pos[p0, 0], 6))
    print('Last 10 rings after rebuild:')
    for xv in xs_out[:10]:
        m = p0[np.round(pos[p0, 0], 6) == xv]
        print(f'  x=[{new_pos[m,0].min():+.6f},{new_pos[m,0].max():+.6f}] y=[{new_pos[m,1].min():+.6f},{new_pos[m,1].max():+.6f}] zmax={np.abs(new_pos[m,2]).max():.6f} nx_min={new_norm[m,0].min():+.2f}')
    draw_mesh_compare(pos, new_pos, fin, indices, os.path.join(args.work, 'mesh_compare.png'))

    # 贴图前后对比图
    bg1 = Image.new('RGB', (2048, 2048), (36, 56, 74))
    bg1.paste(orig_im, (0, 0), orig_im)
    bg2 = Image.new('RGB', (2048, 2048), (36, 56, 74))
    bg2.paste(clean_im, (0, 0), clean_im)
    tex_cmp = Image.new('RGB', (2060, 1060), (20, 24, 28))
    tex_cmp.paste(bg1.resize((1024, 1024), Image.LANCZOS), (0, 36))
    tex_cmp.paste(bg2.resize((1024, 1024), Image.LANCZOS), (1036, 36))
    ImageDraw.Draw(tex_cmp).text((10, 10), 'Ember Texture: BEFORE -> AFTER (pectoral/anal imprints & c7 removed)', fill=(240, 248, 255))
    tex_cmp.save(os.path.join(args.work, 'tex_compare.png'))

    if not args.dry_run:
        write_accessor(gltf, bin_data, attrs['POSITION'], new_pos)
        write_accessor(gltf, bin_data, attrs['NORMAL'], new_norm)

        webp_buf = io.BytesIO()
        clean_im.save(webp_buf, format='WEBP', quality=88, method=6)
        new_img_bytes = webp_buf.getvalue()
        bin_data = bytearray(bin_data[:off]) + new_img_bytes
        img_bv['byteLength'] = len(new_img_bytes)
        gltf['images'][0]['mimeType'] = 'image/webp'
        pack_glb(GLB_PATH, gltf, bin_data)
        print(f'updated {GLB_PATH}: img {blen // 1024}KB -> {len(new_img_bytes) // 1024}KB')


if __name__ == '__main__':
    main()
