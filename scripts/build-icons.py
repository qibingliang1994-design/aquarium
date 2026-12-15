"""从高清主图生成 PWA 应用图标（public/icons/icon-*.png 与 maskable-icon-*.png）。"""
import argparse
import os
import numpy as np
from PIL import Image

OUT_DIR = os.path.join('public', 'icons')


def rounded_rect_mask(size, radius_ratio=0.18, ss=4):
    """4x 超采样生成平滑圆角矩形 Alpha 蒙版（与原 gen-icons.mjs 圆角比例一致）。"""
    hi = size * ss
    coords = (np.arange(hi, dtype=np.float32) + 0.5) / hi
    xx = coords[None, :]
    yy = coords[:, None]
    half = 0.5 - radius_ratio
    dx = np.maximum(np.abs(xx - 0.5) - half, 0.0)
    dy = np.maximum(np.abs(yy - 0.5) - half, 0.0)
    dist = np.hypot(dx, dy) - radius_ratio
    mask_hi = (dist <= 0.0).astype(np.float32)
    mask_lo = mask_hi.reshape(size, ss, size, ss).mean(axis=(1, 3))
    return Image.fromarray((mask_lo * 255).round().clip(0, 255).astype(np.uint8), 'L')


def build_icons(src_path):
    os.makedirs(OUT_DIR, exist_ok=True)
    src = Image.open(src_path).convert('RGBA')
    w, h = src.size
    if w != h:
        s = min(w, h)
        src = src.crop(((w - s) // 2, (h - s) // 2, (w + s) // 2, (h + s) // 2))

    for size in (192, 512):
        # maskable 版本满幅填充
        m_im = src.resize((size, size), Image.LANCZOS).convert('RGB')
        m_path = os.path.join(OUT_DIR, f'maskable-icon-{size}.png')
        m_im.save(m_path, format='PNG', optimize=True)

        # 标准图标应用圆角透明遮罩
        i_im = src.resize((size, size), Image.LANCZOS)
        mask = rounded_rect_mask(size, radius_ratio=0.18, ss=4)
        i_im.putalpha(mask)
        i_path = os.path.join(OUT_DIR, f'icon-{size}.png')
        i_im.save(i_path, format='PNG', optimize=True)
        print(f'written icon-{size}.png ({os.path.getsize(i_path)}B) & maskable-icon-{size}.png ({os.path.getsize(m_path)}B)')


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--src', required=True, help='Nano Banana 3 生成的高清主图标路径')
    args = ap.parse_args()
    build_icons(args.src)


if __name__ == '__main__':
    main()
