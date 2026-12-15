"""第二批（P0/P1）海水珊瑚鱼精修：mandarin / ytang / clown。

修复内容：
  1. 用 Nano Banana 3 净化后的躯干图（对头+尾未改动区域做精细平移/微缩放对齐与色彩锁），
     仅在原躯干 Alpha 轮廓内部与实测独立胸鳍（part 4）对应的体表印记区做高斯羽化融合，
     消除“独立 3D 胸鳍 + 身体残留胸鳍”双影重叠，100% 保持原 Alpha 轮廓与其余高清细节；
  2. 对 mandarin-photo.glb 清除下巴外下方漂浮的 4 顶点孤立残片 c1（归并至零面积并清零其 UV Alpha）；
  3. 同步对底边 2px 做安全检查与边缘溢色 bleed，写回 GLB 并输出前后对比图。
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


def ncc(a, b, mask):
    va = a[mask] - a[mask].mean()
    vb = b[mask] - b[mask].mean()
    denom = np.sqrt((va * va).sum() * (vb * vb).sum())
    return float((va * vb).sum() / max(denom, 1e-12))


def align_ai_to_ref(ref_rgb, ai_im, fg_mask, pect_box):
    """按非胸鳍体表区域搜索最佳仿射缩放+平移（允许 Gemini 生图轻微比例/居中差异）。"""
    W, H = ref_rgb.shape[1], ref_rgb.shape[0]
    px0, px1, py0, py1 = pect_box
    yy, xx = np.mgrid[0:H, 0:W]
    static_mask = fg_mask & ~((xx >= px0 - 60) & (xx <= px1 + 60) & (yy >= py0 - 60) & (yy <= py1 + 60))
    # 降采样 4x 做快速全局对齐搜索，再精调
    s = 4
    ref_g = (0.299 * ref_rgb[..., 0] + 0.587 * ref_rgb[..., 1] + 0.114 * ref_rgb[..., 2])[::s, ::s]
    mask_s = static_mask[::s, ::s]
    h_s, w_s = ref_g.shape
    ai_base = ai_im.convert('RGB')

    best = (-1.0, 1.0, 1.0, 0.0, 0.0)
    # 先测试等比缩放 / 原画幅比缩放
    for sx in np.linspace(0.92, 1.08, 9):
        for sy in np.linspace(0.92, 1.08, 9):
            rw, rh = max(1, int(round(w_s * sx))), max(1, int(round(h_s * sy)))
            sub = np.asarray(ai_base.resize((rw, rh), Image.BILINEAR)).astype(np.float32) / 255.0
            sub_g = 0.299 * sub[..., 0] + 0.587 * sub[..., 1] + 0.114 * sub[..., 2]
            cx0 = (rw - w_s) // 2
            cy0 = (rh - h_s) // 2
            for tx in range(-12, 13, 4):
                for ty in range(-12, 13, 4):
                    canvas = np.zeros((h_s, w_s), np.float32)
                    ox = -cx0 + tx
                    oy = -cy0 + ty
                    x_dst0, x_dst1 = max(0, ox), min(w_s, ox + rw)
                    y_dst0, y_dst1 = max(0, oy), min(h_s, oy + rh)
                    if x_dst1 <= x_dst0 or y_dst1 <= y_dst0:
                        continue
                    canvas[y_dst0:y_dst1, x_dst0:x_dst1] = sub_g[y_dst0 - oy:y_dst1 - oy, x_dst0 - ox:x_dst1 - ox]
                    score = ncc(ref_g, canvas, mask_s)
                    if score > best[0]:
                        best = (score, sx, sy, tx * s, ty * s)

    # 在全分辨率上做微调 (±8px, ±0.02 缩放)
    _, bsx, bsy, btx, bty = best
    ref_gf = 0.299 * ref_rgb[..., 0] + 0.587 * ref_rgb[..., 1] + 0.114 * ref_rgb[..., 2]
    best_hi = (-1.0, bsx, bsy, btx, bty)
    for sx in (bsx - 0.015, bsx, bsx + 0.015):
        for sy in (bsy - 0.015, bsy, bsy + 0.015):
            rw, rh = max(1, int(round(W * sx))), max(1, int(round(H * sy)))
            sub = np.asarray(ai_base.resize((rw, rh), Image.LANCZOS)).astype(np.float32) / 255.0
            sub_g = 0.299 * sub[..., 0] + 0.587 * sub[..., 1] + 0.114 * sub[..., 2]
            cx0, cy0 = (rw - W) // 2, (rh - H) // 2
            for tx in range(btx - 8, btx + 9, 4):
                for ty in range(bty - 8, bty + 9, 4):
                    canvas = np.zeros((H, W), np.float32)
                    ox, oy = -cx0 + tx, -cy0 + ty
                    xd0, xd1 = max(0, ox), min(W, ox + rw)
                    yd0, yd1 = max(0, oy), min(H, oy + rh)
                    canvas[yd0:yd1, xd0:xd1] = sub_g[yd0 - oy:yd1 - oy, xd0 - ox:xd1 - ox]
                    score = ncc(ref_gf, canvas, static_mask)
                    if score > best_hi[0]:
                        best_hi = (score, sx, sy, tx, ty)

    score, sx, sy, tx, ty = best_hi
    rw, rh = max(1, int(round(W * sx))), max(1, int(round(H * sy)))
    sub_rgb = np.asarray(ai_base.resize((rw, rh), Image.LANCZOS)).astype(np.float32) / 255.0
    out = np.zeros((H, W, 3), np.float32)
    cx0, cy0 = (rw - W) // 2, (rh - H) // 2
    ox, oy = -cx0 + tx, -cy0 + ty
    xd0, xd1 = max(0, ox), min(W, ox + rw)
    yd0, yd1 = max(0, oy), min(H, oy + rh)
    out[yd0:yd1, xd0:xd1] = sub_rgb[yd0 - oy:yd1 - oy, xd0 - ox:xd1 - ox]
    return out, static_mask, score, (sx, sy, tx, ty)


MARINE_CFG = {
    'mandarin': {
        'glb': 'species-mandarin-photo.glb',
        'ai_file': 'body_clean_ai.png',
        'body_h_frac': 0.635,
        # 覆盖体侧蓝纹胸鳍印记（避开头眼与背/腹鳍）
        'pect_box': (615, 1020, 220, 745),
        'feather': 24,
        'drop_floating_c1': True,
    },
    'ytang': {
        'glb': 'species-ytang-photo.glb',
        'ai_file': 'body_clean_ai.png',
        'body_h_frac': 0.720,
        # 覆盖鳃后扇形黄胸鳍条纹
        'pect_box': (515, 815, 560, 965),
        'feather': 24,
        'drop_floating_c1': False,
    },
    'clown': {
        'glb': 'species-clown-photo.glb',
        'ai_file': 'body_clean_ai_v2.png',
        'body_h_frac': 0.685,
        # 覆盖一白条后缘与二白条前缘之间的橙黑胸鳍印记（扩大范围完整包含黑边圆弧）
        'pect_box': (560, 1110, 380, 1080),
        'feather': 26,
        'drop_floating_c1': False,
    },
}


def process_one(sid, work_root, dry_run=False):
    cfg = MARINE_CFG[sid]
    sdir = os.path.join(work_root, sid)
    glb_out = os.path.join(SPECIES_DIR, cfg['glb'])
    base_glb = os.path.join(sdir, 'base_geom.glb')
    src_glb = base_glb if os.path.exists(base_glb) else glb_out

    gltf, bin_data = parse_glb(src_glb)
    prim = gltf['meshes'][0]['primitives'][0]
    attrs = prim['attributes']
    pos = read_accessor(gltf, bin_data, attrs['POSITION'])
    uv = read_accessor(gltf, bin_data, attrs['TEXCOORD_0'])
    fin = read_accessor(gltf, bin_data, attrs['_FIN'])
    indices = read_accessor(gltf, bin_data, prim['indices']).reshape(-1, 3)

    img_bv = gltf['bufferViews'][gltf['images'][0]['bufferView']]
    off, blen = img_bv['byteOffset'], img_bv['byteLength']
    if off + blen + 4 < len(bin_data):
        raise RuntimeError(f'{sid}: image bufferView not at end of BIN chunk')

    full_im = Image.open(os.path.join(sdir, 'full_before.png')).convert('RGBA')
    full_arr = np.asarray(full_im).astype(np.float32) / 255.0
    W, H = full_im.size
    h_body = int(H * cfg['body_h_frac'])

    body_orig_rgb = full_arr[:h_body, :, :3]
    body_orig_a = full_arr[:h_body, :, 3]
    fg_mask = body_orig_a > 0.65

    ai_im = Image.open(os.path.join(sdir, cfg['ai_file']))
    ai_aligned, static_mask, ncc_score, xform = align_ai_to_ref(body_orig_rgb, ai_im, fg_mask, cfg['pect_box'])
    print(f'[{sid}] align={xform}, static_body NCC = {ncc_score:.4f}')
    if ncc_score < 0.88:
        raise RuntimeError(f'{sid}: aligned NCC too low: {ncc_score:.4f}')

    # 锁定非胸鳍体表区的色温与亮度
    for c in range(3):
        m0 = float(body_orig_rgb[..., c][static_mask].mean())
        m1 = float(ai_aligned[..., c][static_mask].mean())
        if m1 > 1e-4:
            ai_aligned[..., c] = np.clip(ai_aligned[..., c] * np.clip(m0 / m1, 0.94, 1.06), 0.0, 1.0)

    # 严格限制在胸鳍印记矩形内（仅前景内部替换，外部保持原边缘）
    px0, px1, py0, py1 = cfg['pect_box']
    w_box = np.zeros((h_body, W), np.float32)
    w_box[py0:py1, px0:px1] = 1.0
    w_im = Image.fromarray((w_box * 255).round().astype(np.uint8), 'L').filter(ImageFilter.GaussianBlur(cfg['feather']))
    w_blend = (np.asarray(w_im).astype(np.float32) / 255.0) * (body_orig_a > 0.35)
    body_clean_rgb = body_orig_rgb * (1.0 - w_blend[..., None]) + ai_aligned * w_blend[..., None]

    out_arr = full_arr.copy()
    out_arr[:h_body, :, :3] = body_clean_rgb

    # 清除 mandarin 下巴外下方漂浮 4 顶点孤立残片 c1
    if cfg['drop_floating_c1']:
        parts = np.round(fin[:, 0]).astype(int)
        comps = find_components(len(pos), indices)
        dropped = 0
        for c in comps:
            if int(np.median(parts[c])) == 1 and len(c) <= 8 and pos[c, 1].min() < -0.011:
                # 将孤立微小残片归并至躯干中心内，并清零其 UV 周围像素 Alpha
                u_min, u_max = float(uv[c, 0].min()), float(uv[c, 0].max())
                v_min, v_max = float(uv[c, 1].min()), float(uv[c, 1].max())
                ux0 = max(0, int(np.floor(u_min * W)) - 6)
                ux1 = min(W, int(np.ceil(u_max * W)) + 6)
                vy0 = max(0, int(np.floor(v_min * H)) - 6)
                vy1 = min(H, int(np.ceil(v_max * H)) + 6)
                out_arr[vy0:vy1, ux0:ux1, 3] = 0.0
                pos[c] = 0.0
                dropped += len(c)
        print(f'[{sid}] collapsed floating c1 vertices: {dropped}')

    # 底边 2px 安全留白与外扩溢色
    out_arr[H - 3, :, 3] *= 0.5
    out_arr[H - 2:, :, 3] = 0.0
    known = out_arr[..., 3] > 0.40
    out_arr[..., :3] = bleed(out_arr[..., :3], known, todo=~known, radii=(1, 2, 4, 8, 16))
    out_im = Image.fromarray((out_arr * 255).round().clip(0, 255).astype(np.uint8), 'RGBA')

    # 生成对比图
    bg1 = Image.new('RGB', (W, H), (36, 56, 74))
    bg1.paste(full_im, (0, 0), full_im)
    bg2 = Image.new('RGB', (W, H), (36, 56, 74))
    bg2.paste(out_im, (0, 0), out_im)
    cmp = Image.new('RGB', (2060, 920), (20, 24, 28))
    th = int(1024 * H / W)
    cmp.paste(bg1.resize((1024, th), Image.LANCZOS), (0, 36))
    cmp.paste(bg2.resize((1024, th), Image.LANCZOS), (1036, 36))
    ImageDraw.Draw(cmp).text((10, 10), f'{sid}: BEFORE -> AFTER (pectoral imprint removed)', fill=(240, 248, 255))
    cmp.save(os.path.join(sdir, 'tex_compare.png'))

    if not dry_run:
        if cfg['drop_floating_c1']:
            write_accessor(gltf, bin_data, attrs['POSITION'], pos)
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
    ap.add_argument('--species', default='all', choices=['all', *MARINE_CFG.keys()])
    ap.add_argument('--work', default=DEFAULT_WORK)
    ap.add_argument('--dry-run', action='store_true')
    args = ap.parse_args()
    targets = list(MARINE_CFG.keys()) if args.species == 'all' else [args.species]
    for sid in targets:
        process_one(sid, args.work, dry_run=args.dry_run)


if __name__ == '__main__':
    main()
