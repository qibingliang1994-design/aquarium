"""宣传片 / 短片审片与拆解工具集（接触表、多方案矩阵、局部无痕补丁、像素级滑屏拆解）。
不占用显卡、不依赖浏览器，纯离线处理已导出的帧目录或视频。
子命令：
  contact   每 N 帧抽帧拼全片接触表，输出相邻抽帧变化统计（快速审节奏、构图与遮挡）
  matrix    按显式文件清单拼“列=方案、行=关键时刻”的 Look 决策矩阵（支持统一 ROI 裁切）
  patch     在无颗粒母版上做带羽化与边缘亮度补偿的局部 ROI 替换，并做 8×8 分块接缝校验
  breakdown 把像素级对齐的多层画面（成片 / plain:1 素模 / albedo / normal / indirect 等）拼成斜线滑屏拆解
"""
import argparse
from functools import lru_cache
import json
import math
import subprocess
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

IMG_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}
FONT_CANDIDATES = (
    "C:/Windows/Fonts/msyh.ttc",
    "C:/Windows/Fonts/msyhbd.ttc",
    "C:/Windows/Fonts/simhei.ttf",
    "C:/Windows/Fonts/NotoSansSC-VF.ttf",
    "C:/Windows/Fonts/NotoSerifSC-VF.ttf",
    "C:/Windows/Fonts/simsun.ttc",
    "C:/Windows/Fonts/arial.ttf",
    "/System/Library/Fonts/PingFang.ttc",
    "/System/Library/Fonts/STHeiti Light.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
)


@lru_cache(maxsize=32)
def _load_font(size):
    """按系统优先级加载支持中文的 TrueType 字体，均缺失时回退 Pillow 默认字体。"""
    for path in FONT_CANDIDATES:
        if Path(path).is_file():
            try:
                return ImageFont.truetype(path, size=int(size))
            except OSError:
                continue
    return ImageFont.load_default(size=int(size))


def _parse_box(text):
    if not text:
        return None
    parts = [int(v.strip()) for v in text.split(",")]
    if len(parts) != 4:
        raise argparse.ArgumentTypeError("框坐标须为 x,y,w,h 四个整数")
    return tuple(parts)


def _load_rgb(path):
    with Image.open(path) as im:
        return np.asarray(im.convert("RGB"))


def _draw_tag(im, text, xy=(8, 6), size=20):
    d = ImageDraw.Draw(im)
    d.text(xy, text, font=_load_font(size), fill=(255, 255, 255), stroke_width=2, stroke_fill=(0, 0, 0))


def _iter_source_frames(src, every=8, fps=30.0):
    """从帧目录或视频中每 every 帧读取一张，返回 [(原帧号, 秒数, PIL.Image)]。"""
    src = Path(src)
    if src.is_dir():
        files = sorted(p for p in src.iterdir() if p.suffix.lower() in IMG_EXTS)
        if not files:
            raise ValueError(f"帧目录中没有可用图片：{src}")
        out = []
        for idx in range(0, len(files), max(1, every)):
            with Image.open(files[idx]) as im:
                out.append((idx, idx / fps, im.convert("RGB")))
        return out
    if not src.is_file():
        raise FileNotFoundError(f"找不到输入文件或目录：{src}")
    probe = subprocess.run(
        [
            "ffprobe", "-v", "error", "-select_streams", "v:0",
            "-show_entries", "stream=width,height,r_frame_rate",
            "-of", "json", str(src),
        ],
        capture_output=True, text=True, check=True,
    )
    st = json.loads(probe.stdout)["streams"][0]
    w, h = int(st["width"]), int(st["height"])
    num, den = (int(x) for x in st.get("r_frame_rate", f"{int(fps)}/1").split("/"))
    real_fps = num / den if den else fps
    step = max(1, every)
    proc = subprocess.Popen(
        [
            "ffmpeg", "-v", "error", "-i", str(src),
            "-vf", f"select=not(mod(n\\,{step}))", "-fps_mode", "vfr",
            "-pix_fmt", "rgb24", "-f", "rawvideo", "-",
        ],
        stdout=subprocess.PIPE,
    )
    out = []
    frame_bytes = w * h * 3
    k = 0
    try:
        while True:
            buf = proc.stdout.read(frame_bytes)
            if len(buf) != frame_bytes:
                break
            im = Image.frombytes("RGB", (w, h), buf)
            orig_i = k * step
            out.append((orig_i, orig_i / real_fps, im))
            k += 1
    finally:
        proc.stdout.close()
        proc.wait()
    if not out:
        raise ValueError(f"未能从视频读取任何帧：{src}")
    return out


def make_contact(src, out_path, every=8, cols=8, cell_width=320, fps=30.0):
    """生成全片接触表并计算相邻抽帧的变化比例（帮助发现停滞段或过快糊屏）。"""
    items = _iter_source_frames(src, every=every, fps=fps)
    w0, h0 = items[0][2].size
    cell_h = max(1, round(h0 * cell_width / w0))
    cols = max(1, min(cols, len(items)))
    rows = math.ceil(len(items) / cols)
    canvas = Image.new("RGB", (cell_width * cols, cell_h * rows), (12, 12, 14))
    deltas = []
    prev_arr = None
    for idx, (frame_no, sec, im) in enumerate(items):
        tile = im.resize((cell_width, cell_h), Image.Resampling.LANCZOS)
        arr = np.asarray(tile, dtype=np.int16)
        if prev_arr is not None:
            diff_ratio = float((np.abs(arr - prev_arr).max(axis=2) > 8).mean())
            deltas.append(dict(frame=frame_no, sec=round(sec, 2), changeRatio=round(diff_ratio, 4)))
        prev_arr = arr
        _draw_tag(tile, f"f{frame_no:04d} {sec:.2f}s", xy=(6, 4), size=max(14, cell_width // 18))
        canvas.paste(tile, ((idx % cols) * cell_width, (idx // cols) * cell_h))
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path, quality=92)
    static_frames = [d["frame"] for d in deltas if d["changeRatio"] < 0.01]
    return dict(
        source=str(src),
        output=str(out_path),
        every=every,
        count=len(items),
        grid=[cols, rows],
        staticRuns=static_frames,
        deltas=deltas,
    )


def make_matrix(files, cols_labels, rows_labels, out_path, crop=None, cell_width=480):
    """严格按显式清单拼“列=方案、行=时刻”的 Look 决策矩阵，缺任一文件直接报错。"""
    n_cols, n_rows = len(cols_labels), len(rows_labels)
    if len(files) != n_cols * n_rows:
        raise ValueError(f"文件数({len(files)})与行列数({n_rows}×{n_cols}={n_cols*n_rows})不匹配")
    missing = [str(p) for p in files if not Path(p).is_file()]
    if missing:
        raise FileNotFoundError("矩阵缺少文件，拒绝拼接：" + "、".join(missing))

    tiles = []
    for p in files:
        with Image.open(p) as raw:
            im = raw.convert("RGB")
            if crop:
                x, y, w, h = crop
                im = im.crop((x, y, x + w, y + h))
            tiles.append(im)
    w0, h0 = tiles[0].size
    cell_h = max(1, round(h0 * cell_width / w0))
    col_font = _load_font(22)
    row_font = _load_font(20)
    probe = ImageDraw.Draw(Image.new("RGB", (1, 1)))
    max_row_w = max((probe.textlength(label, font=row_font) for label in rows_labels), default=0)
    head_h, side_w = 40, max(110, int(math.ceil(max_row_w)) + 24)
    canvas = Image.new("RGB", (side_w + cell_width * n_cols, head_h + cell_h * n_rows), (18, 18, 22))
    draw = ImageDraw.Draw(canvas)
    for c, label in enumerate(cols_labels):
        draw.text((side_w + c * cell_width + 12, 8), label, font=col_font, fill=(240, 240, 240))
    for r, label in enumerate(rows_labels):
        draw.text((10, head_h + r * cell_h + cell_h // 2 - 12), label, font=row_font, fill=(220, 220, 220))
        for c in range(n_cols):
            tile = tiles[r * n_cols + c].resize((cell_width, cell_h), Image.Resampling.LANCZOS)
            canvas.paste(tile, (side_w + c * cell_width, head_h + r * cell_h))
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path, quality=93)
    return dict(output=str(out_path), cols=cols_labels, rows=rows_labels, crop=list(crop) if crop else None)


def _block8_max_diff(a, b, mask):
    """按 8×8 像素块计算 mask 覆盖区域的最大均值绝对差（复刻 repair.md 无缝校验）。"""
    h, w = mask.shape
    hb, wb = h // 8, w // 8
    if hb == 0 or wb == 0:
        return 0.0
    da = a[:hb * 8, :wb * 8].reshape(hb, 8, wb, 8, 3).mean(axis=(1, 3))
    db = b[:hb * 8, :wb * 8].reshape(hb, 8, wb, 8, 3).mean(axis=(1, 3))
    dm = mask[:hb * 8, :wb * 8].reshape(hb, 8, wb, 8).mean(axis=(1, 3)) > 0.5
    if not np.any(dm):
        return 0.0
    return round(float(np.abs(da[dm] - db[dm]).max()), 3)


def patch_roi(base_path, rerender_path, out_path, box, feather=16, gain_match=True):
    """局部 ROI 无痕替换：在羽化带平滑过渡，可选边缘均值补偿，并返回 8×8 分块误差报告。"""
    base = _load_rgb(base_path).astype(np.float32)
    new = _load_rgb(rerender_path).astype(np.float32)
    if base.shape != new.shape:
        raise ValueError(f"原图与重渲图尺寸不一致：{base.shape} vs {new.shape}")
    H, W = base.shape[:2]
    x, y, w, h = box
    x0, y0 = max(0, min(W - 1, int(x))), max(0, min(H - 1, int(y)))
    x1, y1 = max(x0 + 1, min(W, x0 + int(w))), max(y0 + 1, min(H, y0 + int(h)))
    f = max(0, int(feather))

    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    if f > 0:
        dx = np.minimum(xx - x0, (x1 - 1) - xx)
        dy = np.minimum(yy - y0, (y1 - 1) - yy)
        dist = np.minimum(dx, dy)
        t = np.clip((dist + 1.0) / f, 0.0, 1.0)
        alpha = 0.5 - 0.5 * np.cos(math.pi * t)
        alpha[(xx < x0) | (xx >= x1) | (yy < y0) | (yy >= y1)] = 0.0
    else:
        alpha = np.zeros((H, W), dtype=np.float32)
        alpha[y0:y1, x0:x1] = 1.0

    seam_mask = (alpha > 0.02) & (alpha < 0.98)
    inside_mask = alpha >= 0.98
    outside_mask = alpha <= 0.02

    offset = np.zeros(3, dtype=np.float32)
    patched_src = new
    if gain_match and np.any(seam_mask):
        offset = (base[seam_mask] - new[seam_mask]).mean(axis=0)
        patched_src = np.clip(new + offset[None, None, :], 0.0, 255.0)

    blended = base * (1.0 - alpha[..., None]) + patched_src * alpha[..., None]
    out_u8 = np.clip(blended + 0.5, 0.0, 255.0).astype(np.uint8)
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(out_u8).save(out_path, compress_level=1)

    out_f = out_u8.astype(np.float32)
    return dict(
        base=str(base_path),
        rerender=str(rerender_path),
        output=str(out_path),
        box=[x0, y0, x1 - x0, y1 - y0],
        feather=f,
        gainOffset=[round(float(v), 3) for v in offset],
        block8MaxDiff=dict(
            outside=_block8_max_diff(base, out_f, outside_mask),
            seam=_block8_max_diff(base, out_f, seam_mask),
            inside=_block8_max_diff(base, out_f, inside_mask),
        ),
    )


def make_breakdown_frame(layer_arrays, labels=None, angle_deg=12.0, splits=None, line_px=2):
    """把多张同尺寸图层按斜线切片合成像素级对齐的拆解帧。
    splits 为归一化分界位置（长度 = len(layer_arrays) - 1），默认均匀分割。
    """
    n = len(layer_arrays)
    if n < 2:
        raise ValueError("拆解至少需要 2 个图层")
    h, w = layer_arrays[0].shape[:2]
    for a in layer_arrays[1:]:
        if a.shape[:2] != (h, w):
            raise ValueError("拆解图层的像素尺寸必须完全一致")
    if splits is None:
        splits = [(i + 1) / n for i in range(n - 1)]
    if len(splits) != n - 1:
        raise ValueError(f"splits 数量({len(splits)})应为图层数减一({n - 1})")

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    slope = math.tan(math.radians(angle_deg))
    # 沿倾斜坐标 u ∈ [0, 1] 切分，斜率绕画面垂直中线对称，保证各层占比稳定
    u = (xx + (yy - h * 0.5) * slope) / float(w)
    out = layer_arrays[0].copy()
    line_mask = np.zeros((h, w), dtype=bool)
    half_line = max(0.5, line_px * 0.5) / float(w)
    for idx, s in enumerate(splits):
        out[u >= s] = layer_arrays[idx + 1][u >= s]
        if line_px > 0:
            line_mask |= np.abs(u - s) <= half_line
    if line_px > 0:
        out[line_mask] = np.array([245, 245, 248], dtype=np.uint8)

    im = Image.fromarray(out)
    if labels:
        edges = [0.0, *splits, 1.0]
        for idx, text in enumerate(labels[:n]):
            mid = 0.5 * (edges[idx] + edges[idx + 1])
            if 0.03 <= mid <= 0.97 and (edges[idx + 1] - edges[idx]) >= 0.08:
                _draw_tag(im, text, xy=(max(8, int(mid * w) - 36), h - 38), size=22)
    return im


def make_breakdown_sweep(layer_dirs, out_dir, labels=None, angle_deg=12.0, frames=None, line_px=2):
    """对多组同机位帧目录做动态滑屏拆解（每帧自动把分隔线从右向左扫过）。"""
    dirs = [Path(d) for d in layer_dirs]
    seqs = [sorted(p for p in d.iterdir() if p.suffix.lower() in IMG_EXTS) for d in dirs]
    if any(not s for s in seqs):
        raise ValueError("拆解目录中存在空目录")
    total = min(len(s) for s in seqs)
    if frames is not None:
        total = min(total, int(frames))
    n = len(dirs)
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    for i in range(total):
        t = i / max(1, total - 1)
        # 在整段时间内依次把各个图层滑过画面，保持相邻分界间隔至少 0.28
        span = 0.28
        base_pos = 1.08 - t * (1.16 + span * (n - 2))
        splits = [base_pos + k * span for k in range(n - 1)]
        arrs = [_load_rgb(seq[i]) for seq in seqs]
        im = make_breakdown_frame(arrs, labels=labels, angle_deg=angle_deg, splits=splits, line_px=line_px)
        im.save(out_dir / f"{i:04d}.png", compress_level=1)
    return dict(outputDir=str(out_dir), frames=total, layers=len(dirs))


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_con = sub.add_parser("contact", help="每 N 帧抽帧生成全片接触表")
    p_con.add_argument("src", help="视频文件或帧目录")
    p_con.add_argument("out", help="输出接触表图片路径")
    p_con.add_argument("--every", type=int, default=8, help="抽帧步长（默认每 8 帧）")
    p_con.add_argument("--cols", type=int, default=8, help="每行列数（默认 8）")
    p_con.add_argument("--width", type=int, default=320, help="单格宽度像素（默认 320）")
    p_con.add_argument("--fps", type=float, default=30.0, help="输入为目录时的帧率（默认 30）")
    p_con.add_argument("--json-out", default="", help="可选：把统计写入 JSON")

    p_mat = sub.add_parser("matrix", help="拼出多方案×多时刻对比矩阵")
    p_mat.add_argument("out", help="输出矩阵图片路径")
    p_mat.add_argument("--cols", required=True, help="列标题（方案名，逗号分隔）")
    p_mat.add_argument("--rows", required=True, help="行标题（时刻名，逗号分隔）")
    p_mat.add_argument("--files", nargs="+", required=True, help="按行优先排列的显式文件清单")
    p_mat.add_argument("--crop", type=_parse_box, help="可选统一 ROI 裁切框 x,y,w,h")
    p_mat.add_argument("--cell-width", type=int, default=480, help="单格宽度像素（默认 480）")

    p_pat = sub.add_parser("patch", help="局部 ROI 羽化替换与 8×8 分块无缝校验")
    p_pat.add_argument("base", help="原图（建议无颗粒母版）")
    p_pat.add_argument("rerender", help="局部重渲图（同尺寸）")
    p_pat.add_argument("out", help="输出融合图")
    p_pat.add_argument("--box", type=_parse_box, required=True, help="替换区域 x,y,w,h")
    p_pat.add_argument("--feather", type=int, default=16, help="羽化像素宽度（默认 16）")
    p_pat.add_argument("--no-gain-match", action="store_true", help="关闭羽化带亮度偏移补偿")
    p_pat.add_argument("--verify-json", default="", help="可选：输出 8×8 分块检验结果")

    p_brk = sub.add_parser("breakdown", help="像素级对齐的多层斜线滑屏拆解")
    p_brk.add_argument("out", help="输出单帧图路径（单帧模式）或输出目录（--sweep 序列模式）")
    p_brk.add_argument("--files", nargs="+", required=True, help="按从左到右排列的图层图片或帧目录")
    p_brk.add_argument("--layers", default="", help="可选层名标签，逗号分隔，如 成片,素模,法线")
    p_brk.add_argument("--angle", type=float, default=12.0, help="斜线倾角（度，默认 12）")
    p_brk.add_argument("--splits", default="", help="单帧模式下自定义归一化分界（逗号分隔），如 0.33,0.66")
    p_brk.add_argument("--line-px", type=int, default=2, help="分界引导线像素宽（0 关闭）")
    p_brk.add_argument("--sweep", action="store_true", help="序列滑屏模式（--files 为等长帧目录）")
    p_brk.add_argument("--frames", type=int, default=None, help="序列模式下最多输出的帧数")

    a = ap.parse_args(argv)
    if a.cmd == "contact":
        res = make_contact(a.src, a.out, every=a.every, cols=a.cols, cell_width=a.width, fps=a.fps)
        if a.json_out:
            Path(a.json_out).write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf8")
        print(f"接触表完成：{res['output']}（{res['count']} 帧，{res['grid'][0]}×{res['grid'][1]}，静态段 {len(res['staticRuns'])} 处）")
    elif a.cmd == "matrix":
        res = make_matrix(
            a.files,
            [x.strip() for x in a.cols.split(",") if x.strip()],
            [x.strip() for x in a.rows.split(",") if x.strip()],
            a.out,
            crop=a.crop,
            cell_width=a.cell_width,
        )
        print(f"矩阵完成：{res['output']}")
    elif a.cmd == "patch":
        res = patch_roi(a.base, a.rerender, a.out, a.box, feather=a.feather, gain_match=not a.no_gain_match)
        if a.verify_json:
            Path(a.verify_json).write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf8")
        b8 = res["block8MaxDiff"]
        print(f"局部修补完成：{res['output']}｜8×8 最大块差 外部={b8['outside']} 接缝={b8['seam']} 内部={b8['inside']}")
    elif a.cmd == "breakdown":
        labels = [x.strip() for x in a.layers.split(",") if x.strip()] if a.layers else None
        if a.sweep:
            res = make_breakdown_sweep(a.files, a.out, labels=labels, angle_deg=a.angle, frames=a.frames, line_px=a.line_px)
            print(f"滑屏拆解序列完成：{res['outputDir']}（{res['frames']} 帧，{res['layers']} 层）")
        else:
            splits = [float(x) for x in a.splits.split(",") if x.strip()] if a.splits else None
            arrs = [_load_rgb(f) for f in a.files]
            im = make_breakdown_frame(arrs, labels=labels, angle_deg=a.angle, splits=splits, line_px=a.line_px)
            out_p = Path(a.out)
            out_p.parent.mkdir(parents=True, exist_ok=True)
            im.save(out_p, quality=93)
            print(f"拆解静帧完成：{out_p}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
