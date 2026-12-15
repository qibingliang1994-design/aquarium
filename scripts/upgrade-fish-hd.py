"""通用照片皮鱼贴图 2K 高清升级与对齐检验管线（供 Nano Banana 3 美术优化使用）。

子命令：
  extract --work <dir>                  导出 17 种目标 GLB 原始贴图并生成无拉伸 AI 参考图
  apply   --id <id> --work <dir>        对 AI 输出做对齐检验、Alpha 补洞去噪、溢色并写回 GLB
  sheet   --work <dir> --group <grp>    生成整组前后对比拼图供目检
"""
import argparse
import io
import json
import os
import struct
import sys
from collections import deque

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SPECIES_DIR = os.path.join('public', 'fish-models', 'species')

# 17 种目标照片皮鱼配置（排除已 2K 化的 panda 与骨骼模型 koi，以及 3 个退役 Quaternius）
TARGETS = {
    # 6 种海水珊瑚鱼（整图含侧视 + 左下角独立鳍片）
    'clown':     {'glb': 'species-clown-photo.glb',     'kind': 'marine', 'aspect': '1:1',  'pad_bg': (36, 56, 74)},
    'ytang':     {'glb': 'species-ytang-photo.glb',     'kind': 'marine', 'aspect': '1:1',  'pad_bg': (36, 56, 74)},
    'idol':      {'glb': 'species-idol-photo.glb',      'kind': 'marine', 'aspect': '1:1',  'pad_bg': (36, 56, 74)},
    'btang':     {'glb': 'species-btang-photo.glb',     'kind': 'marine', 'aspect': '4:3',  'pad_bg': (36, 56, 74)},
    'mandarin':  {'glb': 'species-mandarin-photo.glb',  'kind': 'marine', 'aspect': '4:3',  'pad_bg': (36, 56, 74)},
    'butterfly': {'glb': 'species-butterfly-photo.glb', 'kind': 'marine', 'aspect': '3:2',  'pad_bg': (36, 56, 74)},
    # 4 种双面展开淡水鱼（1024x1024，躯干 y=0..768，鳍区 y=768..1024）
    'neon':      {'glb': 'species-neon.glb',      'kind': 'fresh-1024', 'body_h': 768, 'fin_bg': (40, 52, 64)},
    'rummy':     {'glb': 'species-rummy.glb',     'kind': 'fresh-1024', 'body_h': 768, 'fin_bg': (40, 52, 64)},
    'ember':     {'glb': 'species-ember.glb',     'kind': 'fresh-1024', 'body_h': 768, 'fin_bg': (40, 52, 64)},
    'harlequin': {'glb': 'species-harlequin.glb', 'kind': 'fresh-1024', 'body_h': 768, 'fin_bg': (40, 52, 64)},
    # 7 种单面展开淡水鱼（1024x640，躯干 y=0..400，鳍区 y=400..640）
    'ryukin':    {'glb': 'species-ryukin.glb',    'kind': 'fresh-640', 'body_h': 400, 'fin_bg': (40, 52, 64)},
    'betta':     {'glb': 'species-betta.glb',     'kind': 'fresh-640', 'body_h': 400, 'fin_bg': (40, 52, 64)},
    'scalare':   {'glb': 'species-scalare.glb',   'kind': 'fresh-640', 'body_h': 400, 'fin_bg': (56, 72, 88)},
    'guppy':     {'glb': 'species-guppy.glb',     'kind': 'fresh-640', 'body_h': 400, 'fin_bg': (40, 52, 64)},
    'gourami':   {'glb': 'species-gourami.glb',   'kind': 'fresh-640', 'body_h': 400, 'fin_bg': (40, 52, 64)},
    'ram':       {'glb': 'species-ram.glb',       'kind': 'fresh-640', 'body_h': 400, 'fin_bg': (56, 72, 88)},
    'oto':       {'glb': 'species-oto.glb',       'kind': 'fresh-640', 'body_h': 400, 'fin_bg': (40, 52, 64)},
}

# 6 种海水鱼 3D 眼球 UV 标定坐标（与 src/fish/fish-parts.js 一致）
MARINE_EYES = {
    'clown':     (0.142, 0.280, 0.024),
    'ytang':     (0.180, 0.328, 0.030),
    'btang':     (0.145, 0.240, 0.026),
    'butterfly': (0.138, 0.455, 0.033),
    'idol':      (0.188, 0.320, 0.022),
    'mandarin':  (0.112, 0.328, 0.024),
}

ASPECT_RATIO_VAL = {
    '1:1': 1.0,
    '4:3': 4.0 / 3.0,
    '3:2': 3.0 / 2.0,
    '21:9': 21.0 / 9.0,
}


def read_glb_image(glb_path):
    """读取 GLB 第 0 张嵌入式贴图及结构信息。"""
    with open(glb_path, 'rb') as f:
        buf = f.read()
    jlen = struct.unpack_from('<I', buf, 12)[0]
    gltf = json.loads(buf[20:20 + jlen].decode('utf8'))
    bin_off = 20 + jlen + 8
    bin_data = bytearray(buf[bin_off:])
    bv = gltf['bufferViews'][gltf['images'][0]['bufferView']]
    off = bv.get('byteOffset', 0)
    blen = bv['byteLength']
    if off + blen + 4 < len(bin_data):
        raise RuntimeError(f'{glb_path}: image bufferView not at end (off={off}, blen={blen}, bin={len(bin_data)})')
    im = Image.open(io.BytesIO(bytes(bin_data[off:off + blen]))).convert('RGBA')
    return im, gltf, bin_data, bv, off, blen


def write_glb_image(glb_path, out_im, quality):
    """将 RGBA PIL Image 编码为 WebP 并原位写回 GLB 末尾 bufferView。"""
    _, gltf, bin_data, bv, off, blen = read_glb_image(glb_path)
    webp_buf = io.BytesIO()
    out_im.save(webp_buf, format='WEBP', quality=quality, method=6)
    new_bytes = webp_buf.getvalue()

    new_bin = bytearray(bin_data[:off]) + new_bytes
    while len(new_bin) % 4 != 0:
        new_bin.append(0)
    bv['byteLength'] = len(new_bytes)
    gltf['images'][0]['mimeType'] = 'image/webp'
    gltf['buffers'][0]['byteLength'] = len(new_bin)

    new_json = json.dumps(gltf, separators=(',', ':'), ensure_ascii=False).encode('utf8')
    while len(new_json) % 4 != 0:
        new_json += b' '

    total_len = 12 + 8 + len(new_json) + 8 + len(new_bin)
    header = struct.pack('<III', 0x46546C67, 2, total_len)
    json_chunk = struct.pack('<II', len(new_json), 0x4E4F534A) + new_json
    bin_chunk = struct.pack('<II', len(new_bin), 0x004E4942) + bytes(new_bin)

    with open(glb_path, 'wb') as f:
        f.write(header + json_chunk + bin_chunk)
    return blen, len(new_bytes)


def pad_to_aspect(im, aspect_str, mode='constant', fill=(36, 56, 74)):
    """对称补边到指定目标宽高比（只扩高或扩宽，不裁切不拉伸）。"""
    w, h = im.size
    target_r = ASPECT_RATIO_VAL[aspect_str]
    cur_r = w / h
    if abs(cur_r - target_r) < 1e-3:
        return im.copy(), {'src_w': w, 'src_h': h, 'canvas_w': w, 'canvas_h': h, 'pad_l': 0, 'pad_t': 0}

    if cur_r > target_r:
        canvas_w = w
        canvas_h = int(round(w / target_r))
    else:
        canvas_h = h
        canvas_w = int(round(h * target_r))

    pad_l = (canvas_w - w) // 2
    pad_r = canvas_w - w - pad_l
    pad_t = (canvas_h - h) // 2
    pad_b = canvas_h - h - pad_t

    arr = np.asarray(im)
    if mode == 'edge':
        padded = np.pad(arr, ((pad_t, pad_b), (pad_l, pad_r), (0, 0)), mode='edge')
    else:
        padded = np.pad(arr, ((pad_t, pad_b), (pad_l, pad_r), (0, 0)), mode='constant', constant_values=0)
        for c in range(3):
            if pad_t > 0:
                padded[:pad_t, :, c] = fill[c]
            if pad_b > 0:
                padded[canvas_h - pad_b:, :, c] = fill[c]
            if pad_l > 0:
                padded[:, :pad_l, c] = fill[c]
            if pad_r > 0:
                padded[:, canvas_w - pad_r:, c] = fill[c]

    meta = {'src_w': w, 'src_h': h, 'canvas_w': canvas_w, 'canvas_h': canvas_h, 'pad_l': pad_l, 'pad_t': pad_t}
    return Image.fromarray(padded), meta


def composite_on_bg(rgba_im, bg_rgb):
    """将 RGBA 图像叠加到纯色背景上输出 RGB。"""
    bg = Image.new('RGB', rgba_im.size, bg_rgb)
    bg.paste(rgba_im, (0, 0), rgba_im)
    return bg


def unpad_ai_output(ai_im, meta, target_w, target_h):
    """按 manifest 记录的补边比例从 AI 输出中精确裁回有效区域并缩放到目标分辨率。"""
    aw, ah = ai_im.size
    cw, ch = meta['canvas_w'], meta['canvas_h']
    x0 = aw * (meta['pad_l'] / cw)
    y0 = ah * (meta['pad_t'] / ch)
    x1 = aw * ((meta['pad_l'] + meta['src_w']) / cw)
    y1 = ah * ((meta['pad_t'] + meta['src_h']) / ch)
    cropped = ai_im.crop((x0, y0, x1, y1))
    return cropped.resize((target_w, target_h), Image.LANCZOS)


def flood_outside(solid_bool):
    h, w = solid_bool.shape
    padded = Image.new('L', (w + 2, h + 2), 0)
    padded.paste(Image.fromarray((solid_bool * 255).astype(np.uint8)), (1, 1))
    ImageDraw.floodfill(padded, (0, 0), 128)
    return np.asarray(padded)[1:-1, 1:-1] == 128


def boxf(a, r):
    for ax in (0, 1):
        pad = [(r + 1, r) if i == ax else (0, 0) for i in range(a.ndim)]
        c = np.cumsum(np.pad(a, pad, mode='edge'), axis=ax)
        n = c.shape[ax]
        a = (np.take(c, range(2 * r + 1, n), axis=ax) - np.take(c, range(0, n - 2 * r - 1), axis=ax)) / (2 * r + 1)
    return a


def bleed(rgb, known, todo=None, radii=(1, 2, 4, 8, 16, 32)):
    """将实心像素颜色逐步向外扩散覆盖边缘与透明区，防止采样黑边。"""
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


def filter_connected_components(alpha, thresh=0.20, min_area=64):
    """8-连通域面积过滤：去除面积小于 min_area 的孤立噪点，保留鳍根相连结构。"""
    active = alpha > thresh
    h, w = active.shape
    vis = np.zeros_like(active)
    out = alpha.copy()
    for sy in range(h):
        for sx in range(w):
            if not active[sy, sx] or vis[sy, sx]:
                continue
            q = deque([(sy, sx)])
            vis[sy, sx] = True
            comp = []
            while q:
                cy, cx = q.popleft()
                comp.append((cy, cx))
                for dy in (-1, 0, 1):
                    ny = cy + dy
                    if ny < 0 or ny >= h:
                        continue
                    for dx in (-1, 0, 1):
                        nx = cx + dx
                        if 0 <= nx < w and active[ny, nx] and not vis[ny, nx]:
                            vis[ny, nx] = True
                            q.append((ny, nx))
            if len(comp) < min_area:
                for cy, cx in comp:
                    out[cy, cx] = 0.0
    out[out < thresh] = 0.0
    return out


def refine_fresh_fin_alpha(fa_orig, target_w, target_h):
    """修补淡水鱼鳍区低 Alpha 孔洞、保留第 0 行鳍根像素并 2x 超采抗锯齿。"""
    solid = fa_orig > 0.14
    pad_s = np.pad(solid, ((2, 2), (2, 2)), constant_values=False)
    closed_p = np.asarray(
        Image.fromarray((pad_s * 255).astype(np.uint8))
        .filter(ImageFilter.MaxFilter(9))
        .filter(ImageFilter.MinFilter(9))
    ) > 127
    closed = closed_p[2:-2, 2:-2]
    outside = flood_outside(closed)
    near_fin = np.asarray(Image.fromarray((solid * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(11))) > 127
    holes = (~outside) & (~solid) & near_fin
    holes[:2, :] = False

    fa_clean = fa_orig.copy()
    fa_clean[holes] = 1.0
    patch = (~outside) & near_fin & (fa_orig > 0.04) & (fa_orig < 0.75)
    fa_clean[patch] = np.maximum(fa_clean[patch], 0.88)

    fa_hd_im = Image.fromarray((fa_clean * 255).round().clip(0, 255).astype(np.uint8), 'L')
    fa_hd_im = fa_hd_im.resize((target_w, target_h), Image.BICUBIC).filter(ImageFilter.GaussianBlur(0.7))
    fa_hd = np.asarray(fa_hd_im).astype(np.float32) / 255.0
    return filter_connected_components(fa_hd, thresh=0.20, min_area=64)


def refine_marine_alpha(a_orig, target_w, target_h):
    """海水鱼原 Alpha 2x 超采平滑并清除孤立碎屑，略微收敛 1px 外轮廓去除抠图毛边。"""
    a_im = Image.fromarray((a_orig * 255).round().clip(0, 255).astype(np.uint8), 'L')
    a_hd_im = a_im.resize((target_w, target_h), Image.BICUBIC).filter(ImageFilter.GaussianBlur(0.6))
    a_hd = np.asarray(a_hd_im).astype(np.float32) / 255.0
    a_hd = filter_connected_components(a_hd, thresh=0.22, min_area=64)
    # 对偏暗/半透边缘轻度提阈收敛，消掉源照片抠图白边/黑边
    a_hd = np.where(a_hd > 0.30, np.clip((a_hd - 0.15) / 0.85, 0.0, 1.0), 0.0).astype(np.float32)
    return a_hd


def ncc(a, b, mask):
    """在 mask 区域内计算归一化互相关。"""
    if mask.sum() < 16:
        return 0.0
    va = a[mask] - a[mask].mean()
    vb = b[mask] - b[mask].mean()
    denom = np.sqrt((va * va).sum() * (vb * vb).sum())
    return float((va * vb).sum() / denom) if denom > 1e-8 else 0.0


def grad_mag(gray):
    gx = np.abs(gray[:, 2:] - gray[:, :-2])
    gy = np.abs(gray[2:, :] - gray[:-2, :])
    out = np.zeros_like(gray)
    out[1:-1, 1:-1] = gx[1:-1, :] + gy[:, 1:-1]
    return out


def align_to_reference(ai_rgb, ref_rgb, mask_bool, allow_scale=True):
    """粗到精平移+微缩放对齐，返回对齐后的 AI RGB 与对齐指标。"""
    h, w, _ = ref_rgb.shape
    ref_lum = 0.299 * ref_rgb[..., 0] + 0.587 * ref_rgb[..., 1] + 0.114 * ref_rgb[..., 2]
    ai_lum = 0.299 * ai_rgb[..., 0] + 0.587 * ai_rgb[..., 1] + 0.114 * ai_rgb[..., 2]

    # 降采 4 倍加速粗搜
    sw, sh = max(64, w // 4), max(64, h // 4)
    ref_s = np.asarray(Image.fromarray((ref_lum * 255).astype(np.uint8)).resize((sw, sh), Image.BILINEAR)).astype(np.float32) / 255.0
    ai_s_base = Image.fromarray((ai_lum * 255).astype(np.uint8)).resize((sw, sh), Image.BILINEAR)
    mask_s = np.asarray(Image.fromarray((mask_bool * 255).astype(np.uint8)).resize((sw, sh), Image.NEAREST)) > 127
    ref_g = grad_mag(ref_s)

    best_score = -1.0
    best_sc, best_dx, best_dy = 1.0, 0, 0
    scales = (0.97, 0.985, 1.0, 1.015, 1.03) if allow_scale else (1.0,)
    for sc in scales:
        if abs(sc - 1.0) < 1e-6:
            ai_sc = np.asarray(ai_s_base).astype(np.float32) / 255.0
        else:
            nw, nh = int(round(sw * sc)), int(round(sh * sc))
            resized = ai_s_base.resize((nw, nh), Image.BILINEAR)
            canvas = Image.new('L', (sw, sh), int(np.median(ai_lum) * 255))
            canvas.paste(resized, ((sw - nw) // 2, (sh - nh) // 2))
            ai_sc = np.asarray(canvas).astype(np.float32) / 255.0
        ai_g = grad_mag(ai_sc)
        for dy in range(-6, 7):
            for dx in range(-6, 7):
                shifted_l = np.roll(ai_sc, (dy, dx), axis=(0, 1))
                shifted_g = np.roll(ai_g, (dy, dx), axis=(0, 1))
                score = 0.65 * ncc(ref_s, shifted_l, mask_s) + 0.35 * ncc(ref_g, shifted_g, mask_s)
                if score > best_score:
                    best_score = score
                    best_sc, best_dx, best_dy = sc, dx * 4, dy * 4

    # 全分辨率细搜 [-6, 6]
    ai_im = Image.fromarray((ai_rgb * 255).round().clip(0, 255).astype(np.uint8))
    if abs(best_sc - 1.0) >= 1e-4:
        nw, nh = int(round(w * best_sc)), int(round(h * best_sc))
        resized = ai_im.resize((nw, nh), Image.LANCZOS)
        canvas = Image.new('RGB', (w, h), tuple(int(c * 255) for c in np.median(ai_rgb, axis=(0, 1))))
        canvas.paste(resized, ((w - nw) // 2, (h - nh) // 2))
        ai_sc_full = np.asarray(canvas).astype(np.float32) / 255.0
    else:
        ai_sc_full = ai_rgb

    ai_l_full = 0.299 * ai_sc_full[..., 0] + 0.587 * ai_sc_full[..., 1] + 0.114 * ai_sc_full[..., 2]
    best_fine = -1.0
    fx, fy = best_dx, best_dy
    for dy in range(best_dy - 5, best_dy + 6):
        for dx in range(best_dx - 5, best_dx + 6):
            shifted = np.roll(ai_l_full, (dy, dx), axis=(0, 1))
            s = ncc(ref_lum, shifted, mask_bool)
            if s > best_fine:
                best_fine = s
                fx, fy = dx, dy

    aligned = np.roll(ai_sc_full, (fy, fx), axis=(0, 1))
    return aligned, {'scale': best_sc, 'dx': fx, 'dy': fy, 'ncc': best_fine}


def match_exposure(ai_rgb, ref_rgb, mask):
    """温和匹配各通道均值（钳制在 [0.92, 1.08]）并压限极高光。"""
    out = ai_rgb.copy()
    if mask.sum() > 32:
        for c in range(3):
            m_ref = float(ref_rgb[..., c][mask].mean())
            m_ai = float(out[..., c][mask].mean())
            if m_ai > 1e-4:
                gain = float(np.clip(m_ref / m_ai, 0.92, 1.08))
                out[..., c] = np.clip(out[..., c] * gain, 0.0, 1.0)
    lum = 0.299 * out[..., 0] + 0.587 * out[..., 1] + 0.114 * out[..., 2]
    over = np.clip((lum - 0.88) / 0.12, 0.0, 1.0)
    out *= (1.0 - 0.12 * over)[..., None]
    return np.clip(out, 0.0, 1.0)


def lap_sharpness(rgb, mask):
    gray = (0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2])[1:-1, 1:-1]
    lap = np.abs(
        4 * gray - (0.299 * rgb[:-2, 1:-1, 0] + 0.587 * rgb[:-2, 1:-1, 1] + 0.114 * rgb[:-2, 1:-1, 2])
        - (0.299 * rgb[2:, 1:-1, 0] + 0.587 * rgb[2:, 1:-1, 1] + 0.114 * rgb[2:, 1:-1, 2])
        - (0.299 * rgb[1:-1, :-2, 0] + 0.587 * rgb[1:-1, :-2, 1] + 0.114 * rgb[1:-1, :-2, 2])
        - (0.299 * rgb[1:-1, 2:, 0] + 0.587 * rgb[1:-1, 2:, 1] + 0.114 * rgb[1:-1, 2:, 2])
    )
    m = mask[1:-1, 1:-1]
    return float(lap[m].mean()) if m.any() else 0.0


def cmd_extract(args):
    work = args.work
    for sub in ('orig', 'inputs', 'ai', 'check'):
        os.makedirs(os.path.join(work, sub), exist_ok=True)
    manifest = {}
    for fid, cfg in TARGETS.items():
        glb_path = os.path.join(SPECIES_DIR, cfg['glb'])
        im, _, _, _, _, _ = read_glb_image(glb_path)
        w, h = im.size
        orig_path = os.path.join(work, 'orig', f'{fid}.png')
        im.save(orig_path)

        entry = {'kind': cfg['kind'], 'orig_w': w, 'orig_h': h, 'glb': cfg['glb']}
        if cfg['kind'] == 'marine':
            comp = composite_on_bg(im, cfg['pad_bg'])
            padded, meta = pad_to_aspect(comp, cfg['aspect'], mode='constant', fill=cfg['pad_bg'])
            in_path = os.path.join(work, 'inputs', f'{fid}.png')
            padded.save(in_path)
            entry['aspect'] = cfg['aspect']
            entry['meta'] = meta
            entry['input'] = in_path
        else:
            bh = cfg['body_h']
            body_rgb = im.crop((0, 0, w, bh)).convert('RGB')
            fins_rgba = im.crop((0, bh, w, h))
            fins_comp = composite_on_bg(fins_rgba, cfg['fin_bg'])

            body_aspect = '4:3' if cfg['kind'] == 'fresh-1024' else '21:9'
            body_mode = 'constant' if cfg['kind'] == 'fresh-1024' else 'edge'
            body_pad, body_meta = pad_to_aspect(body_rgb, body_aspect, mode=body_mode)
            fins_pad, fins_meta = pad_to_aspect(fins_comp, '21:9', mode='constant', fill=cfg['fin_bg'])

            body_in = os.path.join(work, 'inputs', f'{fid}_body.png')
            fins_in = os.path.join(work, 'inputs', f'{fid}_fins.png')
            body_pad.save(body_in)
            fins_pad.save(fins_in)

            entry['body_h'] = bh
            entry['body_aspect'] = body_aspect
            entry['fins_aspect'] = '21:9'
            entry['body_meta'] = body_meta
            entry['fins_meta'] = fins_meta
            entry['body_input'] = body_in
            entry['fins_input'] = fins_in

        manifest[fid] = entry
        print(f'extracted {fid:10s} ({w}x{h}, {cfg["kind"]})')

    with open(os.path.join(work, 'manifest.json'), 'w', encoding='utf8') as f:
        json.dump(manifest, f, indent=2)
    print(f'manifest saved to {os.path.join(work, "manifest.json")}')


def save_compare(fid, orig_im, out_im, work, info_str):
    """生成原图(2x) vs 新图(2x) 对比审阅图（带蓝色网格背景）。"""
    tw, th = out_im.size
    orig_2x = orig_im.resize((tw, th), Image.LANCZOS)
    bg1 = composite_on_bg(orig_2x, (40, 80, 120))
    bg2 = composite_on_bg(out_im, (40, 80, 120))
    if fid in MARINE_EYES:
        draw = ImageDraw.Draw(bg2)
        u, v, ru = MARINE_EYES[fid]
        cx, cy, r = u * tw, v * th, ru * tw
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(0, 255, 180), width=2)

    panel_w = 1024
    panel_h = int(round(panel_w * th / tw))
    p1 = bg1.resize((panel_w, panel_h), Image.LANCZOS)
    p2 = bg2.resize((panel_w, panel_h), Image.LANCZOS)
    canvas = Image.new('RGB', (panel_w * 2 + 12, panel_h + 36), (22, 26, 32))
    canvas.paste(p1, (0, 36))
    canvas.paste(p2, (panel_w + 12, 36))
    d = ImageDraw.Draw(canvas)
    d.text((10, 10), f'{fid} ORIG -> 2K | {info_str}', fill=(235, 245, 255))
    cmp_path = os.path.join(work, 'check', f'{fid}_compare.png')
    canvas.save(cmp_path)
    return cmp_path


def cmd_apply(args):
    fid = args.id
    work = args.work
    with open(os.path.join(work, 'manifest.json'), 'r', encoding='utf8') as f:
        manifest = json.load(f)
    if fid not in manifest:
        raise SystemExit(f'Unknown id: {fid}')

    entry = manifest[fid]
    orig_im = Image.open(os.path.join(work, 'orig', f'{fid}.png')).convert('RGBA')
    orig_arr = np.asarray(orig_im).astype(np.float32) / 255.0
    tw, th = entry['orig_w'] * 2, entry['orig_h'] * 2

    if entry['kind'] == 'marine':
        ai_path = args.ai or os.path.join(work, 'ai', f'{fid}.png')
        ai_raw = Image.open(ai_path).convert('RGB')
        ai_unpad = unpad_ai_output(ai_raw, entry['meta'], tw, th)
        ai_rgb = np.asarray(ai_unpad).astype(np.float32) / 255.0

        ref_2x = np.asarray(orig_im.resize((tw, th), Image.LANCZOS)).astype(np.float32) / 255.0
        a_hd = refine_marine_alpha(orig_arr[..., 3], tw, th)
        mask = a_hd > 0.35

        aligned, info = align_to_reference(ai_rgb, ref_2x[..., :3], mask)
        # 检测 AI 图像背景色（原透明角区域的中位色），剥离外部粘连的背景杂色并在边缘溢色
        outside_bg = ~mask
        bg_col = np.median(aligned[outside_bg], axis=0) if outside_bg.sum() > 100 else np.array([36/255, 56/255, 74/255], dtype=np.float32)
        bg_dist = np.sqrt(((aligned - bg_col) ** 2).sum(axis=-1))
        ai_fg = bg_dist > 0.085
        # 仅清除与外部连通的纯背景像素（保留鱼体内部暗部）
        ext_ai = flood_outside(ai_fg)
        a_hd = np.where(ext_ai, 0.0, a_hd).astype(np.float32)
        a_hd = filter_connected_components(a_hd, thresh=0.22, min_area=64)
        mask = a_hd > 0.35
        fg_known = mask & ai_fg

        eye_ncc = 1.0
        l_ref = 0.299 * ref_2x[..., 0] + 0.587 * ref_2x[..., 1] + 0.114 * ref_2x[..., 2]
        l_ai = 0.299 * aligned[..., 0] + 0.587 * aligned[..., 1] + 0.114 * aligned[..., 2]
        # 低频亮度 NCC（屏蔽超分新增微纹理及原图边缘色偏带来的方差影响）
        l_ref_lf = np.asarray(Image.fromarray((l_ref * 255).round().clip(0, 255).astype(np.uint8), 'L').filter(ImageFilter.GaussianBlur(3))).astype(np.float32) / 255.0
        l_ai_lf = np.asarray(Image.fromarray((l_ai * 255).round().clip(0, 255).astype(np.uint8), 'L').filter(ImageFilter.GaussianBlur(3))).astype(np.float32) / 255.0
        lf_ncc = ncc(l_ref_lf, l_ai_lf, mask)
        if fid in MARINE_EYES:
            eu, ev, eru = MARINE_EYES[fid]
            yy, xx = np.mgrid[0:th, 0:tw]
            eye_m = ((xx / tw - eu) ** 2 + (yy / th - ev) ** 2) <= (eru * 1.8) ** 2
            eye_m &= mask
            eye_ncc = ncc(l_ref, l_ai, eye_m)

        s_ref = lap_sharpness(ref_2x[..., :3], mask)
        s_ai = lap_sharpness(aligned, mask)
        ratio = s_ai / max(s_ref, 1e-5)
        info_str = f'ncc={lf_ncc:.3f}(raw={info["ncc"]:.3f}) eye_ncc={eye_ncc:.3f} dx={info["dx"]} dy={info["dy"]} sc={info["scale"]:.3f} sharp={ratio:.2f}x'
        print(f'[{fid}] {info_str}')
        if lf_ncc < 0.85 or eye_ncc < 0.80:
            save_compare(fid, orig_im, Image.fromarray((np.concatenate([aligned, a_hd[..., None]], -1) * 255).round().clip(0, 255).astype(np.uint8)), work, 'FAIL ' + info_str)
            print(f'ALIGN_FAIL [{fid}]: {info_str}', file=sys.stderr)
            sys.exit(2)

        final_rgb = match_exposure(aligned, ref_2x[..., :3], mask)
        final_rgb = bleed(final_rgb, fg_known, todo=~fg_known)
        out_rgba = np.concatenate([final_rgb, a_hd[..., None]], -1)
        out_im = Image.fromarray((out_rgba * 255).round().clip(0, 255).astype(np.uint8), 'RGBA')
        quality = 90
    else:
        bh = entry['body_h']
        bh_2x = bh * 2
        fh_2x = th - bh_2x
        ai_body_path = args.body or os.path.join(work, 'ai', f'{fid}_body.png')
        ai_fins_path = args.fins or os.path.join(work, 'ai', f'{fid}_fins.png')

        body_raw = Image.open(ai_body_path).convert('RGB')
        fins_raw = Image.open(ai_fins_path).convert('RGB')
        body_unpad = unpad_ai_output(body_raw, entry['body_meta'], tw, bh_2x)
        fins_unpad = unpad_ai_output(fins_raw, entry['fins_meta'], tw, fh_2x)

        body_ai = np.asarray(body_unpad).astype(np.float32) / 255.0
        fins_ai = np.asarray(fins_unpad).astype(np.float32) / 255.0

        orig_body_2x = np.asarray(orig_im.crop((0, 0, entry['orig_w'], bh)).convert('RGB').resize((tw, bh_2x), Image.LANCZOS)).astype(np.float32) / 255.0
        orig_fins_2x = np.asarray(orig_im.crop((0, bh, entry['orig_w'], entry['orig_h'])).convert('RGBA').resize((tw, fh_2x), Image.LANCZOS)).astype(np.float32) / 255.0

        fa_hd = refine_fresh_fin_alpha(orig_arr[bh:, :, 3], tw, fh_2x)
        body_mask = np.ones((bh_2x, tw), dtype=bool)
        fin_mask = fa_hd > 0.35

        body_aligned, b_info = align_to_reference(body_ai, orig_body_2x, body_mask)
        fins_aligned, f_info = align_to_reference(fins_ai, orig_fins_2x[..., :3], fin_mask)

        def lf_gray(rgb):
            g = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
            return np.asarray(Image.fromarray((g * 255).round().clip(0, 255).astype(np.uint8), 'L').filter(ImageFilter.GaussianBlur(3))).astype(np.float32) / 255.0

        b_lf = ncc(lf_gray(orig_body_2x), lf_gray(body_aligned), body_mask)
        f_lf = ncc(lf_gray(orig_fins_2x[..., :3]), lf_gray(fins_aligned), fin_mask)

        s_ref = lap_sharpness(orig_body_2x, body_mask)
        s_ai = lap_sharpness(body_aligned, body_mask)
        ratio = s_ai / max(s_ref, 1e-5)
        info_str = f'body_ncc={b_lf:.3f}(raw={b_info["ncc"]:.3f},{b_info["dx"]},{b_info["dy"]}) fin_ncc={f_lf:.3f}(raw={f_info["ncc"]:.3f},{f_info["dx"]},{f_info["dy"]}) sharp={ratio:.2f}x'
        print(f'[{fid}] {info_str}')
        if b_lf < 0.85 or f_lf < 0.80:
            fail_rgb = np.vstack([body_aligned, fins_aligned])
            fail_a = np.vstack([np.ones((bh_2x, tw), np.float32), fa_hd])
            save_compare(fid, orig_im, Image.fromarray((np.concatenate([fail_rgb, fail_a[..., None]], -1) * 255).round().clip(0, 255).astype(np.uint8)), work, 'FAIL ' + info_str)
            print(f'ALIGN_FAIL [{fid}]: {info_str}', file=sys.stderr)
            sys.exit(2)

        body_final = match_exposure(body_aligned, orig_body_2x, body_mask)
        # 温和抑制双面淡水鱼背脊中线过曝（y 在 bh_2x/2 附近）
        if entry['kind'] == 'fresh-1024':
            yy = np.arange(bh_2x, dtype=np.float32)[:, None]
            spine_w = np.clip(1.0 - np.abs(yy - bh_2x * 0.5) / (bh_2x * 0.14), 0.0, 1.0)
            lum_b = 0.299 * body_final[..., 0] + 0.587 * body_final[..., 1] + 0.114 * body_final[..., 2]
            over_b = np.clip((lum_b - 0.68) / 0.32, 0.0, 1.0)
            body_final *= (1.0 - 0.10 * spine_w * over_b)[..., None]

        # 剥离鳍区粘连的纯背景色点，再从真实鳍像素向外溢色
        fin_bg_col = np.median(fins_aligned[~(fa_hd > 0.10)], axis=0) if (~(fa_hd > 0.10)).sum() > 100 else np.array(TARGETS[fid]['fin_bg'], dtype=np.float32) / 255.0
        fin_bg_dist = np.sqrt(((fins_aligned - fin_bg_col) ** 2).sum(axis=-1))
        fin_known = (fa_hd > 0.40) & (fin_bg_dist > 0.065)
        if fin_known.sum() < 64:
            fin_known = fa_hd > 0.40
        fins_final = match_exposure(fins_aligned, orig_fins_2x[..., :3], fin_known)
        fins_final = bleed(fins_final, fin_known, todo=~fin_known, radii=(1, 2, 4, 8, 16, 32))

        full_rgb = np.vstack([body_final, fins_final])
        full_a = np.vstack([np.ones((bh_2x, tw), np.float32), fa_hd])
        out_rgba = np.concatenate([full_rgb, full_a[..., None]], -1)
        out_im = Image.fromarray((out_rgba * 255).round().clip(0, 255).astype(np.uint8), 'RGBA')
        quality = 88

    save_compare(fid, orig_im, out_im, work, info_str)
    if not args.dry_run:
        glb_path = os.path.join(SPECIES_DIR, entry['glb'])
        old_b, new_b = write_glb_image(glb_path, out_im, quality=quality)
        print(f'updated {glb_path}: {old_b // 1024}KB -> {new_b // 1024}KB')


def cmd_sheet(args):
    work = args.work
    groups = {
        'marine': ['clown', 'ytang', 'idol', 'btang', 'mandarin', 'butterfly'],
        'fresh1024': ['neon', 'rummy', 'ember', 'harlequin'],
        'fresh640': ['ryukin', 'betta', 'scalare', 'guppy', 'gourami', 'ram', 'oto'],
    }
    ids = groups[args.group]
    panels = []
    for fid in ids:
        p = os.path.join(work, 'check', f'{fid}_compare.png')
        if os.path.exists(p):
            panels.append(Image.open(p))
    if not panels:
        raise SystemExit(f'No compare panels found for group {args.group}')

    max_w = max(im.size[0] for im in panels)
    total_h = sum(im.size[1] for im in panels) + 8 * (len(panels) - 1)
    sheet = Image.new('RGB', (max_w, total_h), (16, 18, 22))
    y = 0
    for im in panels:
        sheet.paste(im, (0, y))
        y += im.size[1] + 8
    out_p = os.path.join(work, 'check', f'sheet_{args.group}.png')
    sheet.save(out_p)
    print(f'saved sheet: {out_p} ({sheet.size[0]}x{sheet.size[1]})')


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(dest='cmd', required=True)

    p_ext = sub.add_parser('extract')
    p_ext.add_argument('--work', required=True)
    p_ext.set_defaults(func=cmd_extract)

    p_app = sub.add_parser('apply')
    p_app.add_argument('--id', required=True)
    p_app.add_argument('--work', required=True)
    p_app.add_argument('--ai', default=None)
    p_app.add_argument('--body', default=None)
    p_app.add_argument('--fins', default=None)
    p_app.add_argument('--dry-run', action='store_true')
    p_app.set_defaults(func=cmd_apply)

    p_sh = sub.add_parser('sheet')
    p_sh.add_argument('--work', required=True)
    p_sh.add_argument('--group', required=True, choices=['marine', 'fresh1024', 'fresh640'])
    p_sh.set_defaults(func=cmd_sheet)

    args = ap.parse_args()
    args.func(args)


if __name__ == '__main__':
    main()
