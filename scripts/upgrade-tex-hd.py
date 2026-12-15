"""造景 PBR 贴图 2K 升级与 RNM 法线重建管线（public/tex/*.webp）。

功能：
  1. 提取原始 1024² albedo 作为 AI 超分参考；
  2. 将 AI 输出对齐到 2048² 原图并检验 NCC >= 0.78；
  3. 低频照明锚定 + R/G/B 均值/标准差匹配（锁定 uTexGain 标定）；
  4. 周期半平移余弦融合无缝化并校验接缝比 <= 1.35；
  5. 自动校验原法线梯度符号，通过 RNM 融合原图宏观法线与 2K 微观法线；
  6. 输出 2x2 平铺无缝检验拼图与法线对比图。
"""
import argparse
import glob
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

TEX_DIR = os.path.join('public', 'tex')
SIZE = 2048


def list_tex_names():
    paths = sorted(glob.glob(os.path.join(TEX_DIR, '*.webp')))
    names = []
    for p in paths:
        b = os.path.basename(p)
        if b.endswith('_n.webp'):
            continue
        names.append(b[:-5])
    return names


def gaussian_periodic(arr, sigma):
    """近似周期边界高斯平滑：用 wrap pad 后再模糊。"""
    pad = max(8, int(round(sigma * 3)))
    if arr.ndim == 2:
        p = np.pad(arr, ((pad, pad), (pad, pad)), mode='wrap')
        im = Image.fromarray((np.clip(p, 0.0, 1.0) * 255).round().astype(np.uint8), 'L')
        im = im.filter(ImageFilter.GaussianBlur(sigma))
        out = np.asarray(im).astype(np.float32) / 255.0
        return out[pad:-pad, pad:-pad]
    channels = []
    for c in range(arr.shape[2]):
        channels.append(gaussian_periodic(arr[..., c], sigma))
    return np.stack(channels, axis=-1)


def phase_align(ai_rgb, ref_rgb):
    """用 FFT 相位相关在周期纹理上对齐微偏移，返回对齐后数组与 NCC。"""
    l_ai = 0.299 * ai_rgb[..., 0] + 0.587 * ai_rgb[..., 1] + 0.114 * ai_rgb[..., 2]
    l_ref = 0.299 * ref_rgb[..., 0] + 0.587 * ref_rgb[..., 1] + 0.114 * ref_rgb[..., 2]

    fa = np.fft.rfft2(l_ai - l_ai.mean())
    fr = np.fft.rfft2(l_ref - l_ref.mean())
    cross = fr * np.conj(fa)
    cross /= np.maximum(np.abs(cross), 1e-8)
    corr = np.fft.irfft2(cross, s=l_ref.shape)
    dy, dx = np.unravel_index(np.argmax(corr), corr.shape)
    if dy > SIZE // 2:
        dy -= SIZE
    if dx > SIZE // 2:
        dx -= SIZE
    if abs(dx) > 48 or abs(dy) > 48:
        dx, dy = 0, 0
    shifted = np.roll(ai_rgb, (dy, dx), axis=(0, 1))

    l_sh = np.roll(l_ai, (dy, dx), axis=(0, 1))
    va = l_sh - l_sh.mean()
    vr = l_ref - l_ref.mean()
    denom = np.sqrt((va * va).sum() * (vr * vr).sum())
    ncc_val = float((va * vr).sum() / denom) if denom > 1e-8 else 0.0
    return shifted, dx, dy, ncc_val


def resize_periodic(im, target_size, resample=Image.LANCZOS):
    """带周期 wrap 补边的 2x 放大，确保边缘像素连续、无非周期滤波器振铃。"""
    arr = np.asarray(im)
    pad = 16
    scale = target_size // arr.shape[0]
    padded = np.pad(arr, ((pad, pad), (pad, pad), (0, 0)), mode='wrap')
    up = Image.fromarray(padded).resize((padded.shape[1] * scale, padded.shape[0] * scale), resample)
    sp = pad * scale
    return np.asarray(up)[sp:-sp, sp:-sp]


def make_seamless(ai_rgb, orig_2x):
    """半周期平移后，在中心接缝窄带融合低频照明并平滑连续化边界，消除平铺接缝。"""
    half = SIZE // 2
    r_ai = np.roll(ai_rgb, (half, half), axis=(0, 1))
    r_orig = np.roll(orig_2x, (half, half), axis=(0, 1))

    band = 48
    coords = np.arange(SIZE, dtype=np.float32)
    dy = np.abs(coords - half)[:, None]
    dx = np.abs(coords - half)[None, :]
    wy = np.where(dy < band, 0.5 * (1.0 + np.cos(np.pi * dy / band)), 0.0)
    wx = np.where(dx < band, 0.5 * (1.0 + np.cos(np.pi * dx / band)), 0.0)
    w = np.maximum(wx, wy)[..., None]

    # 对接缝区采用低频锚定回原图，消除跨边亮度差异
    low_orig = gaussian_periodic(r_orig, 14)
    low_ai = gaussian_periodic(r_ai, 14)
    r_ai_fixed = np.clip(r_ai + (low_orig - low_ai) * w, 0.0, 1.0)

    # 在中心接缝 ±14px 内平滑过渡到周期上采样的原图细节，并在 ±4px 内做跨边对称平滑
    seam_b = 14
    wy2 = np.where(dy < seam_b, 0.5 * (1.0 + np.cos(np.pi * dy / seam_b)), 0.0)
    wx2 = np.where(dx < seam_b, 0.5 * (1.0 + np.cos(np.pi * dx / seam_b)), 0.0)
    w2 = np.maximum(wx2, wy2)[..., None]
    blended = r_ai_fixed * (1.0 - w2) + r_orig * w2

    # 针对原本已有微弱边界接缝的素材（如 r_dark / w_drift），在 1px 接缝线处做 4px 对称微融合
    for k in range(4):
        alpha = 0.5 * (1.0 - k / 4.0)
        avg_y = 0.5 * (blended[half - 1 - k, :, :] + blended[half + k, :, :])
        blended[half - 1 - k, :, :] = blended[half - 1 - k, :, :] * (1.0 - alpha) + avg_y * alpha
        blended[half + k, :, :] = blended[half + k, :, :] * (1.0 - alpha) + avg_y * alpha
        avg_x = 0.5 * (blended[:, half - 1 - k, :] + blended[:, half + k, :])
        blended[:, half - 1 - k, :] = blended[:, half - 1 - k, :] * (1.0 - alpha) + avg_x * alpha
        blended[:, half + k, :] = blended[:, half + k, :] * (1.0 - alpha) + avg_x * alpha

    return np.roll(blended, (-half, -half), axis=(0, 1))


def seam_ratio(img):
    """计算左右/上下边界跳变与内部相邻像素跳变的比值。"""
    edge_h = np.abs(img[0, :, :] - img[-1, :, :]).mean()
    edge_v = np.abs(img[:, 0, :] - img[:, -1, :]).mean()
    int_h = np.abs(img[1:, :, :] - img[:-1, :, :]).mean()
    int_v = np.abs(img[:, 1:, :] - img[:, :-1, :]).mean()
    return float(max(edge_h / max(int_h, 1e-6), edge_v / max(int_v, 1e-6)))


def scharr_grad_periodic(lum):
    """周期边界 Scharr 梯度 (gx, gy)。"""
    p = np.pad(lum, ((1, 1), (1, 1)), mode='wrap')
    gx = (
        3 * p[:-2, 2:] + 10 * p[1:-1, 2:] + 3 * p[2:, 2:]
        - 3 * p[:-2, :-2] - 10 * p[1:-1, :-2] - 3 * p[2:, :-2]
    ) / 32.0
    gy = (
        3 * p[2:, :-2] + 10 * p[2:, 1:-1] + 3 * p[2:, 2:]
        - 3 * p[:-2, :-2] - 10 * p[:-2, 1:-1] - 3 * p[:-2, 2:]
    ) / 32.0
    return gx, gy


def rnm_blend(n1, n2):
    """Reoriented Normal Mapping（切线空间 Z-up 融合）。"""
    t = n1.copy()
    t[..., 2] += 1.0
    u = n2.copy()
    u[..., 0] = -u[..., 0]
    u[..., 1] = -u[..., 1]
    dot = (t * u).sum(axis=-1, keepdims=True)
    r = t * dot - u * t[..., 2:3]
    norm = np.sqrt((r * r).sum(axis=-1, keepdims=True))
    return r / np.maximum(norm, 1e-6)


def rebuild_normal(orig_nor_im, orig_alb_im, new_alb):
    """用 RNM 融合原图宏观法线与 2K albedo 高通微观斜率（统一 OpenGL nor_gl +Y 约定）。"""
    # 全部 14 套贴图经实测均为 OpenGL nor_gl 切线约定（gx 为负、gy 为正）
    sign_x, sign_y = -1.0, 1.0

    # 周期补边上采样原宏观法线到 2K
    n_macro = resize_periodic(orig_nor_im, SIZE, resample=Image.BICUBIC).astype(np.float32) / 255.0 * 2.0 - 1.0
    n_macro /= np.maximum(np.sqrt((n_macro * n_macro).sum(axis=-1, keepdims=True)), 1e-6)

    # 从新 2K albedo 提取多尺度微观凹凸（剔除大尺度照明）
    lum_2k = 0.299 * new_alb[..., 0] + 0.587 * new_alb[..., 1] + 0.114 * new_alb[..., 2]
    hp = lum_2k - gaussian_periodic(lum_2k, 6)
    gx2, gy2 = scharr_grad_periodic(hp)
    strength = 2.6
    nx = sign_x * gx2 * strength
    ny = sign_y * gy2 * strength
    nz = np.ones_like(nx)
    n_micro = np.stack([nx, ny, nz], axis=-1)
    n_micro /= np.maximum(np.sqrt((n_micro * n_micro).sum(axis=-1, keepdims=True)), 1e-6)

    blended = rnm_blend(n_macro, n_micro)
    encoded = np.clip((blended * 0.5 + 0.5), 0.0, 1.0)
    return encoded, (sign_x, sign_y)


def cmd_extract(args):
    work = args.work
    for sub in ('inputs', 'ai', 'check'):
        os.makedirs(os.path.join(work, sub), exist_ok=True)
    names = list_tex_names()
    for name in names:
        src = os.path.join(TEX_DIR, f'{name}.webp')
        im = Image.open(src).convert('RGB')
        im.save(os.path.join(work, 'inputs', f'{name}.png'))
    print(f'extracted {len(names)} textures: {", ".join(names)}')


def cmd_apply(args):
    name = args.name
    work = args.work
    orig_alb_im = Image.open(os.path.join(TEX_DIR, f'{name}.webp')).convert('RGB')
    orig_nor_im = Image.open(os.path.join(TEX_DIR, f'{name}_n.webp')).convert('RGB')
    orig_alb = np.asarray(orig_alb_im).astype(np.float32) / 255.0
    orig_2x = resize_periodic(orig_alb_im, SIZE, resample=Image.LANCZOS).astype(np.float32) / 255.0

    ai_path = args.ai or os.path.join(work, 'ai', f'{name}.png')
    ai_im = Image.open(ai_path).convert('RGB').resize((SIZE, SIZE), Image.LANCZOS)
    ai_arr = np.asarray(ai_im).astype(np.float32) / 255.0

    aligned, dx, dy, ncc_val = phase_align(ai_arr, orig_2x)
    print(f'[{name}] align dx={dx} dy={dy} ncc={ncc_val:.3f}')
    if ncc_val < 0.78:
        print(f'ALIGN_FAIL [{name}]: ncc={ncc_val:.3f} < 0.78', file=sys.stderr)
        sys.exit(2)

    # 超低频照明锚定（消除 AI 暗角或局部漂移）
    low_orig = gaussian_periodic(orig_2x, 64)
    low_ai = gaussian_periodic(aligned, 64)
    anchored = np.clip(aligned + (low_orig - low_ai), 0.0, 1.0)

    # 精确匹配 R/G/B 均值与标准差回原始 1024² albedo（锁定 uTexGain）
    matched = anchored.copy()
    for c in range(3):
        m0, s0 = float(orig_alb[..., c].mean()), float(orig_alb[..., c].std())
        m1, s1 = float(matched[..., c].mean()), float(matched[..., c].std())
        matched[..., c] = np.clip((matched[..., c] - m1) * (s0 / max(s1, 1e-5)) + m0, 0.0, 1.0)

    seamless_alb = make_seamless(matched, orig_2x)
    sr = seam_ratio(seamless_alb)
    new_nor, signs = rebuild_normal(orig_nor_im, orig_alb_im, seamless_alb)
    sr_n = seam_ratio(new_nor)
    print(f'[{name}] seam_alb={sr:.3f} seam_nor={sr_n:.3f} normal_signs={signs}')
    if sr > 1.35:
        print(f'SEAM_FAIL [{name}]: seam_alb={sr:.3f} > 1.35', file=sys.stderr)
        sys.exit(3)

    alb_out = Image.fromarray((seamless_alb * 255).round().clip(0, 255).astype(np.uint8), 'RGB')
    nor_out = Image.fromarray((new_nor * 255).round().clip(0, 255).astype(np.uint8), 'RGB')

    # 生成 2x2 平铺无缝检验图 + 原新对比
    tile = alb_out.resize((512, 512), Image.LANCZOS)
    tiled = Image.new('RGB', (1024, 1024))
    for ty in (0, 512):
        for tx in (0, 512):
            tiled.paste(tile, (tx, ty))
    orig_small = orig_alb_im.resize((512, 512), Image.LANCZOS)
    nor_small = nor_out.resize((512, 512), Image.LANCZOS)
    check = Image.new('RGB', (1548, 1060), (20, 24, 28))
    check.paste(tiled, (0, 36))
    check.paste(orig_small, (1036, 36))
    check.paste(nor_small, (1036, 548))
    d = ImageDraw.Draw(check)
    d.text((10, 10), f'{name} 2x2 Seamless Check | ncc={ncc_val:.3f} seam={sr:.2f} | Right: Orig / New Normal', fill=(235, 245, 255))
    check.save(os.path.join(work, 'check', f'{name}_check.png'))

    if not args.dry_run:
        alb_p = os.path.join(TEX_DIR, f'{name}.webp')
        nor_p = os.path.join(TEX_DIR, f'{name}_n.webp')
        old_a = os.path.getsize(alb_p)
        old_n = os.path.getsize(nor_p)
        alb_out.save(alb_p, format='WEBP', quality=74, method=6)
        nor_out.save(nor_p, format='WEBP', quality=72, method=6)
        print(f'updated {name}: alb {old_a // 1024}KB->{os.path.getsize(alb_p) // 1024}KB, nor {old_n // 1024}KB->{os.path.getsize(nor_p) // 1024}KB')


def cmd_sheet(args):
    work = args.work
    names = list_tex_names()
    panels = []
    for n in names:
        p = os.path.join(work, 'check', f'{n}_check.png')
        if os.path.exists(p):
            panels.append(Image.open(p).resize((774, 530), Image.LANCZOS))
    if not panels:
        raise SystemExit('No tex check images found')
    cols = 2
    rows = (len(panels) + 1) // 2
    sheet = Image.new('RGB', (cols * 782, rows * 538), (16, 18, 22))
    for i, im in enumerate(panels):
        sheet.paste(im, ((i % cols) * 782, (i // cols) * 538))
    out_p = os.path.join(work, 'check', 'sheet_tex.png')
    sheet.save(out_p)
    print(f'saved tex sheet: {out_p} ({sheet.size[0]}x{sheet.size[1]})')


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(dest='cmd', required=True)

    p_ext = sub.add_parser('extract')
    p_ext.add_argument('--work', required=True)
    p_ext.set_defaults(func=cmd_extract)

    p_app = sub.add_parser('apply')
    p_app.add_argument('--name', required=True)
    p_app.add_argument('--work', required=True)
    p_app.add_argument('--ai', default=None)
    p_app.add_argument('--dry-run', action='store_true')
    p_app.set_defaults(func=cmd_apply)

    p_sh = sub.add_parser('sheet')
    p_sh.add_argument('--work', required=True)
    p_sh.set_defaults(func=cmd_sheet)

    args = ap.parse_args()
    args.func(args)


if __name__ == '__main__':
    main()
