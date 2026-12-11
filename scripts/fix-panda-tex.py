"""修复 public/fish-models/species/species-panda.glb 贴图的 Alpha 破洞、触须毛刺与躯干残影"""
import io
import json
import os
import struct
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
GLB_PATH = os.path.join(ROOT, 'public', 'fish-models', 'species', 'species-panda.glb')
SCRATCH = 'C:/Users/qibingliang/.gemini/antigravity/brain/99e7bed6-4ffa-4a35-8237-fd052b506b9a/scratch/panda_fix'
BAK_PATH = os.path.join(SCRATCH, 'species-panda.orig.glb')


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


def fix_panda():
    src = BAK_PATH if os.path.exists(BAK_PATH) else GLB_PATH
    with open(src, 'rb') as f:
        buf = f.read()

    jlen = struct.unpack_from('<I', buf, 12)[0]
    gltf = json.loads(buf[20:20 + jlen].decode('utf8'))
    bin_off = 20 + jlen + 8
    bin_data = bytearray(buf[bin_off:])

    img_meta = gltf['images'][0]
    bv_idx = img_meta['bufferView']
    bv = gltf['bufferViews'][bv_idx]
    off = bv.get('byteOffset', 0)
    blen = bv['byteLength']

    im = Image.open(io.BytesIO(bytes(bin_data[off:off + blen]))).convert('RGBA')
    arr = np.asarray(im).astype(np.float32)
    rgb = arr[..., :3] / 255.0
    alpha = arr[..., 3] / 255.0

    # ---------- 1. 修复下半区鳍图集（y >= 768）的 Alpha 内部破洞与黑斑误扣 ----------
    fin_y0 = 768
    fa = alpha[fin_y0:].copy()
    frgb = rgb[fin_y0:].copy()

    # 用闭运算连接断口（比如背鳍黑斑内部碎孔、尾柄基部黑斑开口），再从外背景漫水，把内部所有空洞填实
    # 先对图像右/上/下外框补 2px 透明边再做闭运算，防止触碰 y=0 / x=0 边界的鳍被闭运算连成外框矩形
    solid = fa > 0.14
    pad_s = np.pad(solid, ((2, 2), (2, 2)), constant_values=False)
    closed_p = np.asarray(Image.fromarray((pad_s * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(11)).filter(ImageFilter.MinFilter(11))) > 127
    closed = closed_p[2:-2, 2:-2]
    outside = flood_outside(closed)
    # 仅保留内部空洞，且在 y < 8 且未直接被原有实心包裹的边缘不强行拉黑（例如背鳍最上角）
    near_fin = np.asarray(Image.fromarray((solid * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(13))) > 127
    holes = (~outside) & (~solid) & near_fin
    holes[:2, :] = False

    # 填充内部破洞的像素（先对黑斑已知暗色像素做内填）
    frgb_fixed = bleed(frgb, solid & (fa > 0.45), todo=holes | (fa <= 0.05))
    black_zone = holes.copy()
    black_zone[:, 570:] = False
    frgb_fixed[black_zone] *= 0.45

    fa_fixed = fa.copy()
    fa_fixed[holes] = 1.0
    patch = (~outside) & near_fin & (fa > 0.04) & (fa < 0.75)
    fa_fixed[patch] = np.maximum(fa_fixed[patch], 0.88)

    # 触须区（x: 880..950, y相对fin_y0: 0..90）：对触须轮廓外扩色防止黑边锯齿，并微提半透明尖端保形
    barb_mask = np.zeros_like(holes)
    barb_mask[:90, 880:950] = True
    barb_solid = barb_mask & (fa > 0.08)
    frgb_fixed[barb_mask] = bleed(frgb_fixed, barb_solid, todo=barb_mask & ~barb_solid, radii=(1, 2, 4))[barb_mask]
    fa_fixed[barb_solid] = np.maximum(fa_fixed[barb_solid], 0.72)

    # 整体鳍图集透明边缘再次外扩，消除 mipmap 黑边
    frgb_fixed = bleed(frgb_fixed, fa_fixed > 0.35, todo=fa_fixed <= 0.35, radii=(1, 2, 4, 8))

    rgb[fin_y0:] = frgb_fixed
    alpha[fin_y0:] = fa_fixed

    # ---------- 2. 清理躯干贴图（y < 768）残留的旧胸鳍与臀鳍印记 ----------
    # 注意原图 y=0..42 (x 375..580) 与 y=725..768 (x 375..580) 是贴在腹缘的旧胸鳍，
    # 原图右侧 y=0..65 (x 800..990) 与 y=703..768 (x 800..990) 是旧臀鳍。
    # 用腹侧紧邻皮肤（y=85..110 / y=658..683）按列均值平滑覆盖这片旧鳍影，保留中央全部骨板与鳃盖金属色！
    body_rgb = rgb[:fin_y0].copy()
    yy = np.arange(fin_y0, dtype=np.float32)[:, None]
    xx = np.arange(rgb.shape[1], dtype=np.float32)[None, :]
    # 胸鳍印区 x: 370..585
    wx_pect = np.clip(np.minimum((xx - 365.0) / 35.0, (590.0 - xx) / 35.0), 0.0, 1.0)
    # 臀鳍印区 x: 790..995
    wx_anal = np.clip(np.minimum((xx - 785.0) / 35.0, (1000.0 - xx) / 35.0), 0.0, 1.0)
    wx = np.maximum(wx_pect, wx_anal)

    wy_top = np.clip((88.0 - yy) / 48.0, 0.0, 1.0)
    w_top = wx * wy_top
    ref_top = body_rgb[92:118, :].mean(axis=0, keepdims=True)
    body_rgb = body_rgb * (1.0 - w_top[..., None] * 0.88) + ref_top * (w_top[..., None] * 0.88)

    wy_bot = np.clip((yy - 680.0) / 48.0, 0.0, 1.0)
    w_bot = wx * wy_bot
    ref_bot = body_rgb[650:676, :].mean(axis=0, keepdims=True)
    body_rgb = body_rgb * (1.0 - w_bot[..., None] * 0.88) + ref_bot * (w_bot[..., None] * 0.88)

    # 3. 轻度局部锐化（增强眼环虹膜与体侧骨板层次）
    body_u8 = Image.fromarray((body_rgb * 255).round().clip(0, 255).astype(np.uint8), 'RGB')
    sharp_u8 = body_u8.filter(ImageFilter.UnsharpMask(radius=1.6, percent=45, threshold=4))
    rgb[:fin_y0] = np.asarray(sharp_u8).astype(np.float32) / 255.0

    # 4. 降低白色胸鳍（图集 x 430..640）最亮处，避免强顶光+Bloom把横向胸鳍冲成过曝白块
    pect_slice = rgb[fin_y0:, 420:650]
    lum_p = 0.299 * pect_slice[..., 0] + 0.587 * pect_slice[..., 1] + 0.114 * pect_slice[..., 2]
    over = np.clip((lum_p - 0.55) / 0.45, 0.0, 1.0)
    pect_slice *= (1.0 - 0.30 * over[..., None])
    rgb[fin_y0:, 420:650] = pect_slice

    # 合成输出图片并保存对比检查图
    out_rgba = np.concatenate([rgb, alpha[..., None]], -1)
    out_im = Image.fromarray((out_rgba * 255).round().clip(0, 255).astype(np.uint8), 'RGBA')

    # 保存纹理对比图
    bg_before = Image.new('RGB', im.size, (60, 140, 240))
    bg_before.paste(im, (0, 0), im)
    bg_after = Image.new('RGB', out_im.size, (60, 140, 240))
    bg_after.paste(out_im, (0, 0), out_im)
    cmp_tex = Image.new('RGB', (im.width * 2, im.height))
    cmp_tex.paste(bg_before, (0, 0))
    cmp_tex.paste(bg_after, (im.width, 0))
    cmp_tex.save(os.path.join(SCRATCH, 'panda_tex_compare.png'))

    # ---------- 4. 重新打包写回 GLB 2.0 ----------
    webp_buf = io.BytesIO()
    out_im.save(webp_buf, format='WEBP', quality=95, method=6)
    new_img_bytes = webp_buf.getvalue()

    # 若 image bufferView 在末尾，直接替换并按 4 字节对齐；否则重建 BIN 块以防偏移错乱
    if off + blen == len(bin_data) or off + blen + 4 >= len(bin_data):
        new_bin = bytearray(bin_data[:off]) + new_img_bytes
        while len(new_bin) % 4 != 0:
            new_bin.append(0)
        bv['byteLength'] = len(new_img_bytes)
        gltf['buffers'][0]['byteLength'] = len(new_bin)
    else:
        raise RuntimeError(f'Unexpected bufferView layout: off={off}, blen={blen}, total={len(bin_data)}')

    new_json_bytes = json.dumps(gltf, separators=(',', ':'), ensure_ascii=False).encode('utf8')
    while len(new_json_bytes) % 4 != 0:
        new_json_bytes += b' '

    total_len = 12 + 8 + len(new_json_bytes) + 8 + len(new_bin)
    header = struct.pack('<III', 0x46546C67, 2, total_len)
    json_chunk = struct.pack('<II', len(new_json_bytes), 0x4E4F534A) + new_json_bytes
    bin_chunk = struct.pack('<II', len(new_bin), 0x004E4942) + bytes(new_bin)

    with open(GLB_PATH, 'wb') as f:
        f.write(header + json_chunk + bin_chunk)

    print(f'Fixed {GLB_PATH}: img {blen} -> {len(new_img_bytes)} bytes, holes filled: {int(holes.sum())}')


if __name__ == '__main__':
    fix_panda()
