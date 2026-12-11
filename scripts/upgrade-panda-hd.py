"""将 image-generator 生成的超高清躯干与鳍图集校验合成 2048x2048 RGBA 贴图并写回 species-panda.glb"""
import io
import json
import os
import struct
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
GLB_PATH = os.path.join(ROOT, 'public', 'fish-models', 'species', 'species-panda.glb')
ART = 'C:/Users/qibingliang/.gemini/antigravity/brain/99e7bed6-4ffa-4a35-8237-fd052b506b9a'
BAK_PATH = os.path.join(ART, 'scratch', 'panda_fix', 'species-panda.orig.glb')
SCRATCH = os.path.join(ART, 'scratch', 'panda_hd')
BODY_HD = os.path.join(ART, 'body_hd_1796990902124.jpg')
FINS_HD = os.path.join(ART, 'fins_hd_1796990839487.jpg')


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


def upgrade_hd():
    src = BAK_PATH if os.path.exists(BAK_PATH) else GLB_PATH
    with open(src, 'rb') as f:
        buf = f.read()

    jlen = struct.unpack_from('<I', buf, 12)[0]
    gltf = json.loads(buf[20:20 + jlen].decode('utf8'))
    bin_off = 20 + jlen + 8
    bin_data = bytearray(buf[bin_off:])
    bv = gltf['bufferViews'][gltf['images'][0]['bufferView']]
    off = bv.get('byteOffset', 0)
    blen = bv['byteLength']

    orig_im = Image.open(io.BytesIO(bytes(bin_data[off:off + blen]))).convert('RGBA')
    orig_arr = np.asarray(orig_im).astype(np.float32)

    # ---------- 1. 生成 2048x1536 高清躯干 ----------
    body_hd_im = Image.open(BODY_HD).convert('RGB').resize((2048, 1536), Image.LANCZOS)
    body_rgb = np.asarray(body_hd_im).astype(np.float32) / 255.0

    # 淡化上下腹缘残留的旧胸鳍与臀鳍印记（在 2048x1536 坐标系下等价 x2）
    fin_y0 = 1536
    yy = np.arange(fin_y0, dtype=np.float32)[:, None]
    xx = np.arange(2048, dtype=np.float32)[None, :]
    wx_pect = np.clip(np.minimum((xx - 730.0) / 70.0, (1180.0 - xx) / 70.0), 0.0, 1.0)
    wx_anal = np.clip(np.minimum((xx - 1570.0) / 70.0, (1990.0 - xx) / 70.0), 0.0, 1.0)
    wx = np.maximum(wx_pect, wx_anal)

    wy_top = np.clip((176.0 - yy) / 96.0, 0.0, 1.0)
    w_top = wx * wy_top
    ref_top = body_rgb[184:236, :].mean(axis=0, keepdims=True)
    body_rgb = body_rgb * (1.0 - w_top[..., None] * 0.90) + ref_top * (w_top[..., None] * 0.90)

    wy_bot = np.clip((yy - 1360.0) / 96.0, 0.0, 1.0)
    w_bot = wx * wy_bot
    ref_bot = body_rgb[1300:1352, :].mean(axis=0, keepdims=True)
    body_rgb = body_rgb * (1.0 - w_bot[..., None] * 0.90) + ref_bot * (w_bot[..., None] * 0.90)

    # 轻微中和鳃盖处过绿反光（保留自然浅金色泽，压掉发绿偏色）
    gill_x = np.clip(np.minimum((xx - 450.0) / 60.0, (780.0 - xx) / 60.0), 0.0, 1.0)
    gill_y = np.maximum(np.clip(1.0 - np.abs(yy - 410.0) / 140.0, 0.0, 1.0),
                        np.clip(1.0 - np.abs(yy - 1126.0) / 140.0, 0.0, 1.0))
    gw = gill_x * gill_y
    green_excess = np.clip(body_rgb[..., 1] - np.maximum(body_rgb[..., 0], body_rgb[..., 2]), 0.0, 1.0)
    body_rgb[..., 1] -= green_excess * gw * 0.75

    # 轻微压抑俯视背部中线带（y: 560..976）高光过曝，让强顶光下仍看清细腻 2K 骨板与黑眼罩
    spine_w = np.clip(1.0 - np.abs(yy - 768.0) / 210.0, 0.0, 1.0)
    lum_b = 0.299 * body_rgb[..., 0] + 0.587 * body_rgb[..., 1] + 0.114 * body_rgb[..., 2]
    over_b = np.clip((lum_b - 0.65) / 0.35, 0.0, 1.0)
    body_rgb *= (1.0 - 0.14 * spine_w * over_b)[..., None]

    # 吻下小嘴柔和阴影（贴近吻端下腹缘 x: 18..115, y: 120..260 & 1276..1416）：消除正面光秃秃的尖蛋感
    mouth_x = np.exp(-((xx - 58.0) / 34.0) ** 2)
    mouth_y = np.exp(-((yy - 185.0) / 48.0) ** 2) + np.exp(-((yy - 1351.0) / 48.0) ** 2)
    mouth_m = np.clip(mouth_x * mouth_y, 0.0, 1.0)
    body_rgb[..., 0] *= (1.0 - 0.24 * mouth_m)
    body_rgb[..., 1] *= (1.0 - 0.32 * mouth_m)
    body_rgb[..., 2] *= (1.0 - 0.30 * mouth_m)

    # 头顶黑眼罩中线柔和连贯（x: 340..540, y: 690..846）：略微加深额顶中间苍白断带，减少尖白倒 V 感
    band_x = np.exp(-((xx - 435.0) / 68.0) ** 2)
    band_y = np.exp(-((yy - 768.0) / 56.0) ** 2)
    band_m = np.clip(band_x * band_y, 0.0, 1.0)
    body_rgb *= (1.0 - 0.20 * band_m)[..., None]

    # ---------- 2. 提取并精修 1024x256 原鳍 Alpha → 上采样至 2048x512 抗锯齿掩码 ----------
    fa_orig = orig_arr[768:, :, 3] / 255.0
    solid = fa_orig > 0.14
    pad_s = np.pad(solid, ((2, 2), (2, 2)), constant_values=False)
    closed_p = np.asarray(Image.fromarray((pad_s * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(11)).filter(ImageFilter.MinFilter(11))) > 127
    closed = closed_p[2:-2, 2:-2]
    outside = flood_outside(closed)
    near_fin = np.asarray(Image.fromarray((solid * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(13))) > 127
    holes = (~outside) & (~solid) & near_fin
    holes[:3, :] = False

    fa_clean = fa_orig.copy()
    fa_clean[holes] = 1.0
    patch = (~outside) & near_fin & (fa_orig > 0.04) & (fa_orig < 0.75)
    fa_clean[patch] = np.maximum(fa_clean[patch], 0.90)

    # 触须微提保形
    barb_mask = np.zeros_like(holes)
    barb_mask[:90, 880:950] = True
    barb_solid = barb_mask & (fa_orig > 0.08)
    fa_clean[barb_solid] = np.maximum(fa_clean[barb_solid], 0.78)

    # 彻底保留胸/腹鳍紧贴 v=0.7500 (y=0) 的鳍根像素（不再全行抹零顶部）；仅清理第 0 行接缝处未与下方鳍片相连的噪点
    # 上采样 Alpha 到 2048x512 并做柔和抗锯齿平滑，然后用 8-连通域面积过滤掉所有面积 < 80px 的孤立微噪点/漂浮细黑线
    fa_hd_im = Image.fromarray((fa_clean * 255).round().clip(0, 255).astype(np.uint8), 'L').resize((2048, 512), Image.BICUBIC)
    fa_hd_im = fa_hd_im.filter(ImageFilter.GaussianBlur(0.75))
    fa_hd = np.asarray(fa_hd_im).astype(np.float32) / 255.0

    # 8-连通域面积过滤：只保留面积 >= 80px 的真实鳍片/触须/碎片，清除一切游离 1px 黑线或孤立亮点
    from collections import deque
    active = fa_hd > 0.20
    H_f, W_f = active.shape
    vis = np.zeros_like(active)
    for sy in range(H_f):
        for sx in range(W_f):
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
                    if ny < 0 or ny >= H_f:
                        continue
                    for dx in (-1, 0, 1):
                        nx = cx + dx
                        if 0 <= nx < W_f and active[ny, nx] and not vis[ny, nx]:
                            vis[ny, nx] = True
                            q.append((ny, nx))
            if len(comp) < 80:
                for cy, cx in comp:
                    fa_hd[cy, cx] = 0.0
    fa_hd[fa_hd < 0.20] = 0.0
    # 双重保险：对背鳍与尾鳍区间（x < 840）顶部 4px 清零，保留右侧胸/腹鳍鳍根（x >= 840）完整
    fa_hd[:4, :840] = 0.0

    # ---------- 3. 裁切并缩放高清鳍片 RGB (2048x512)，与 Alpha 合成 ----------
    fins_hd_full = Image.open(FINS_HD).convert('RGB')
    fw, _ = fins_hd_full.size
    fins_rgb = np.asarray(fins_hd_full.crop((0, 0, fw, int(round(fw / 4)))).resize((2048, 512), Image.LANCZOS)).astype(np.float32) / 255.0

    # 防止深灰背景颜色在鳍边缘渗入：将内部实心颜色外扩覆盖边缘与透明区
    solid_hd = fa_hd > 0.45
    fins_rgb = bleed(fins_rgb, solid_hd, todo=~solid_hd, radii=(1, 2, 4, 8, 16))

    # 背鳍黑斑内部与尾柄黑斑若在 16:9 生成图中有极细亮针孔，略微压实确保深炭黑纯正
    holes_hd = np.asarray(Image.fromarray((holes * 255).astype(np.uint8)).resize((2048, 512), Image.BILINEAR)) > 127
    black_zone_hd = holes_hd.copy()
    black_zone_hd[:, 1140:] = False
    fins_rgb[black_zone_hd] *= 0.35

    # 抑制横向白色胸鳍（x 840..1300）最亮处避免强顶光+Bloom 过曝
    pect_slice = fins_rgb[:, 840:1300]
    lum_p = 0.299 * pect_slice[..., 0] + 0.587 * pect_slice[..., 1] + 0.114 * pect_slice[..., 2]
    over = np.clip((lum_p - 0.58) / 0.42, 0.0, 1.0)
    pect_slice *= (1.0 - 0.28 * over[..., None])
    fins_rgb[:, 840:1300] = pect_slice

    # ---------- 4. 拼接 2048x2048 RGBA 并写回 GLB ----------
    full_rgb = np.vstack([body_rgb, fins_rgb])
    full_alpha = np.vstack([np.ones((1536, 2048), np.float32), fa_hd])
    out_rgba = np.concatenate([full_rgb, full_alpha[..., None]], -1)
    out_im = Image.fromarray((out_rgba * 255).round().clip(0, 255).astype(np.uint8), 'RGBA')

    # 输出检查图
    bg = Image.new('RGB', (2048, 2048), (60, 140, 240))
    bg.paste(out_im, (0, 0), out_im)
    bg.resize((1024, 1024), Image.LANCZOS).save(os.path.join(SCRATCH, 'panda_hd_tex_check.png'))

    webp_buf = io.BytesIO()
    out_im.save(webp_buf, format='WEBP', quality=95, method=6)
    new_img_bytes = webp_buf.getvalue()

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

    print(f'Upgraded {GLB_PATH} to 2048x2048 HD: {blen} -> {len(new_img_bytes)} bytes')


if __name__ == '__main__':
    upgrade_hd()
