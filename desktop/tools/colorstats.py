"""参考图与渲染图的数值色彩/亮度对照工具（复刻“先把参考图数字化再调参”的闭环方法）。
用法：
  python -X utf8 desktop/tools/colorstats.py <渲染图> <参考图> [--size 160] [--crop x,y,w,h] [--ref-crop x,y,w,h] [--json]
输出：
  - 亮度分位（Rec.709 L 在 5/25/50/75/95% 处，0–255）
  - RGB 均值
  - 饱和度加权主色相角（0–360°，环形均值）与平均饱和度、高彩度像素占比
  - 两图逐项差值（ΔL、ΔRGB、最短色相角差 ΔH ∈ (-180°, 180°]、ΔS）与单行中文摘要
"""
import argparse
import json
import math
from pathlib import Path
import numpy as np
from PIL import Image

PCTS = (5, 25, 50, 75, 95)


def _crop(arr, box):
    if not box:
        return arr
    x, y, w, h = box
    H, W = arr.shape[:2]
    x0, y0 = max(0, min(W - 1, int(x))), max(0, min(H - 1, int(y)))
    x1, y1 = max(x0 + 1, min(W, x0 + int(w))), max(y0 + 1, min(H, y0 + int(h)))
    return arr[y0:y1, x0:x1]


def _shrink(arr, max_side=160):
    h, w = arr.shape[:2]
    if max_side and max(h, w) > max_side:
        scale = max_side / max(h, w)
        nh, nw = max(1, round(h * scale)), max(1, round(w * scale))
        arr = np.asarray(Image.fromarray(arr).resize((nw, nh), Image.Resampling.BILINEAR))
    return arr


def _rgb_to_hsv(rgb01):
    r, g, b = rgb01[..., 0], rgb01[..., 1], rgb01[..., 2]
    cmax = np.maximum(np.maximum(r, g), b)
    cmin = np.minimum(np.minimum(r, g), b)
    delta = cmax - cmin
    s = np.where(cmax > 1e-6, delta / np.maximum(cmax, 1e-6), 0.0)
    h = np.zeros_like(cmax)
    nz = delta > 1e-6
    rm = nz & (cmax == r)
    gm = nz & (cmax == g) & ~rm
    bm = nz & ~rm & ~gm
    h[rm] = ((g[rm] - b[rm]) / delta[rm]) % 6.0
    h[gm] = ((b[gm] - r[gm]) / delta[gm]) + 2.0
    h[bm] = ((r[bm] - g[bm]) / delta[bm]) + 4.0
    return (h * 60.0) % 360.0, s, cmax


def image_stats(arr, max_side=160, crop=None, sat_floor=0.15, val_floor=0.10):
    """计算单张 RGB uint8 图像的亮度分位、RGB 均值、主色相角与饱和度统计。"""
    arr = np.asarray(arr)
    if arr.ndim == 2:
        arr = np.repeat(arr[..., None], 3, axis=2)
    arr = _shrink(_crop(arr[..., :3], crop), max_side=max_side)
    f = arr.astype(np.float32)
    luma = f[..., 0] * 0.2126 + f[..., 1] * 0.7152 + f[..., 2] * 0.0722
    pct = {f"p{p:02d}": round(float(np.percentile(luma, p)), 2) for p in PCTS}
    rgb_mean = [round(float(f[..., c].mean()), 2) for c in range(3)]

    h_deg, s, v = _rgb_to_hsv(f / 255.0)
    chroma = (s >= sat_floor) & (v >= val_floor)
    chroma_share = float(chroma.mean())
    mean_sat = float(s.mean())
    if np.any(chroma):
        w = s[chroma] * v[chroma]
        rad = np.deg2rad(h_deg[chroma])
        sin_m = float((w * np.sin(rad)).sum())
        cos_m = float((w * np.cos(rad)).sum())
        if math.hypot(sin_m, cos_m) > 1e-6:
            dom_hue = round(math.degrees(math.atan2(sin_m, cos_m)) % 360.0, 1)
            hue_concentration = round(float(math.hypot(sin_m, cos_m) / max(float(w.sum()), 1e-6)), 3)
        else:
            dom_hue, hue_concentration = None, 0.0
        chroma_sat = round(float(s[chroma].mean()), 3)
    else:
        dom_hue, hue_concentration, chroma_sat = None, 0.0, 0.0

    return dict(
        luma=pct,
        rgbMean=rgb_mean,
        meanSat=round(mean_sat, 3),
        chromaSat=chroma_sat,
        chromaShare=round(chroma_share, 3),
        dominantHueDeg=dom_hue,
        hueConcentration=hue_concentration,
    )


def hue_delta(deg_a, deg_b):
    """两色相角的最短有符号差值（deg_a - deg_b），落在 (-180, 180]。"""
    if deg_a is None or deg_b is None:
        return None
    d = (deg_a - deg_b + 180.0) % 360.0 - 180.0
    return round(180.0 if d == -180.0 else d, 1)


def compare_arrays(render_arr, ref_arr, max_side=160, crop=None, ref_crop=None):
    """比较渲染图与参考图的数值色彩分布，返回两图指标、差值与中文诊断摘要。"""
    a = image_stats(render_arr, max_side=max_side, crop=crop)
    b = image_stats(ref_arr, max_side=max_side, crop=ref_crop)
    dluma = {k: round(a["luma"][k] - b["luma"][k], 2) for k in a["luma"]}
    drgb = [round(a["rgbMean"][i] - b["rgbMean"][i], 2) for i in range(3)]
    dhue = hue_delta(a["dominantHueDeg"], b["dominantHueDeg"])
    dsat = round(a["meanSat"] - b["meanSat"], 3)
    dchroma = round(a["chromaShare"] - b["chromaShare"], 3)

    hue_part = (
        f"主色相 {a['dominantHueDeg']:.1f}° vs {b['dominantHueDeg']:.1f}° (Δ{dhue:+.1f}°)"
        if dhue is not None else "主色相 灰阶/低彩度"
    )
    summary = (
        f"亮度 P05/P50/P95 Δ({dluma['p05']:+.1f}, {dluma['p50']:+.1f}, {dluma['p95']:+.1f})｜"
        f"RGB Δ({drgb[0]:+.1f}, {drgb[1]:+.1f}, {drgb[2]:+.1f})｜"
        f"{hue_part}｜饱和度 {a['meanSat']:.2f} vs {b['meanSat']:.2f} (Δ{dsat:+.2f})"
    )
    return dict(
        render=a,
        ref=b,
        delta=dict(luma=dluma, rgbMean=drgb, hueDeg=dhue, meanSat=dsat, chromaShare=dchroma),
        summary=summary,
    )


def compare_images(render_path, ref_path, max_side=160, crop=None, ref_crop=None):
    with Image.open(render_path) as im_a:
        render_arr = np.asarray(im_a.convert("RGB"))
    with Image.open(ref_path) as im_b:
        ref_arr = np.asarray(im_b.convert("RGB"))
    res = compare_arrays(render_arr, ref_arr, max_side=max_side, crop=crop, ref_crop=ref_crop)
    res["renderFile"] = str(render_path)
    res["refFile"] = str(ref_path)
    return res


def _parse_box(text):
    if not text:
        return None
    parts = [int(v.strip()) for v in text.split(",")]
    if len(parts) != 4:
        raise argparse.ArgumentTypeError("裁切框须为 x,y,w,h 四个整数")
    return tuple(parts)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("render", help="渲染图路径")
    ap.add_argument("ref", help="实拍或目标参考图路径")
    ap.add_argument("--size", type=int, default=160, help="统一缩放最大边像素（默认 160）")
    ap.add_argument("--crop", type=_parse_box, help="渲染图裁切框 x,y,w,h")
    ap.add_argument("--ref-crop", type=_parse_box, help="参考图裁切框 x,y,w,h")
    ap.add_argument("--json", action="store_true", help="输出完整 JSON")
    args = ap.parse_args(argv)
    for p in (args.render, args.ref):
        if not Path(p).is_file():
            ap.error(f"找不到图片：{p}")
    result = compare_images(args.render, args.ref, max_side=args.size, crop=args.crop, ref_crop=args.ref_crop)
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(result["summary"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
