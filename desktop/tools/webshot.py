"""网页版鱼缸确定性拍图与对照工具（复刻“固定种子 + 冻结时钟 + 全贴图就绪 + 自动拼图与色差”闭环）。
避免每次临时拼写 Playwright 脚本，并消除异步模型/贴图加载耗时差异导致的鱼群错位。

用法：
  python -X utf8 desktop/tools/webshot.py .tmp/web-before --scenes classic,classic:1,reef,planted
  python -X utf8 desktop/tools/webshot.py .tmp/web-after --scenes classic,classic:1,reef,planted --base .tmp/web-before --crop 0,80,1920,300 --seq 8
"""
import argparse
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import socket
import subprocess
import sys
import threading
import time
from urllib.request import urlopen

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "promo"))

import colorstats  # noqa: E402
import review_kit  # noqa: E402

FIXED_NOW_MS = 1766620800000


def parse_box(text):
    """解析 x,y,w,h 整数裁切框。"""
    if not text:
        return None
    parts = [int(v.strip()) for v in text.split(",")]
    if len(parts) != 4:
        raise ValueError("裁切框须为 x,y,w,h 四个整数")
    return tuple(parts)


def parse_size(text):
    """解析 WxH 分辨率字符串。"""
    parts = text.lower().split("x")
    if len(parts) != 2:
        raise ValueError("分辨率须为 WxH，例如 1920x1080")
    w, h = int(parts[0]), int(parts[1])
    if w <= 0 or h <= 0:
        raise ValueError("分辨率宽高必须为正整数")
    return w, h


def parse_targets(scenes_text, default_night=0.0):
    """解析场景列表，如 'classic,classic:1,reef:0' → [(文件名, scene_id, night)]。"""
    targets = []
    seen = {}
    for raw in scenes_text.split(","):
        item = raw.strip()
        if not item:
            continue
        if ":" in item:
            scene_id, night_str = item.split(":", 1)
            scene_id = scene_id.strip()
            night = float(night_str.strip())
        else:
            scene_id = item
            night = float(default_night)
        if not scene_id:
            raise ValueError(f"无效场景项：{item}")
        if not 0.0 <= night <= 1.0:
            raise ValueError(f"night 值须在 0..1 之间：{item}")
        suffix = "night" if night >= 0.5 else "day"
        if night not in (0.0, 1.0):
            suffix = f"n{int(round(night * 100)):03d}"
        base_name = f"{scene_id}-{suffix}"
        count = seen.get(base_name, 0) + 1
        seen[base_name] = count
        file_stem = base_name if count == 1 else f"{base_name}-{count}"
        targets.append((file_stem, scene_id, night))
    if not targets:
        raise ValueError("至少需要指定一个场景")
    return targets


def build_init_script(scene_id, seed=42, quality="0", fixed_now_ms=FIXED_NOW_MS):
    """生成注入页面的初始化脚本：固定存储、Math.random、Date.now，并在首帧后暂停自动 rAF。"""
    settings_json = json.dumps(json.dumps({"qualityMode": str(quality)}))
    scenes_json = json.dumps(json.dumps({"version": 1, "active": scene_id, "custom": []}))
    return f"""
localStorage.setItem('aquarium.settings', {settings_json});
localStorage.setItem('aquarium.scenes', {scenes_json});
(() => {{
  let a = ({int(seed)} >>> 0) || 0x9e3779b9;
  Math.random = () => {{
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }};
  Date.now = () => {int(fixed_now_ms)};
  const origRAF = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (fn) => {{
    if (!window.__aqReady) return origRAF(fn);
    return 0;
  }};
}})();
"""


class _StaticHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript",
        ".mjs": "application/javascript",
        ".css": "text/css",
        ".glb": "model/gltf-binary",
        ".webp": "image/webp",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".svg": "image/svg+xml",
        ".json": "application/json",
        ".webmanifest": "application/manifest+json",
    }

    def log_message(self, format, *args):
        pass


@contextmanager
def web_server(port, dev=False):
    """复用已有网页版服务；未监听时默认先构建 dist/ 并以线程静态服务托管，传 dev=True 则起 Vite dev。"""
    def listening():
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                return True
        except OSError:
            return False

    if listening():
        with urlopen(f"http://127.0.0.1:{port}/", timeout=2) as resp:
            html = resp.read(32768)
            if b"src/main.js" not in html and b"\xe6\xb0\xb4\xe6\x97\x8f\xe7\xae\xb1" not in html:
                raise RuntimeError(f"{port} 端口并非网页版页面，请指定其他 --port")
        yield
        return

    if not dev:
        subprocess.run(
            ["node", "node_modules/vite/bin/vite.js", "build", "--logLevel", "error"],
            cwd=str(ROOT),
            check=True,
        )
        dist_dir = ROOT / "dist"
        handler = partial(_StaticHandler, directory=str(dist_dir))
        httpd = ThreadingHTTPServer(("127.0.0.1", port), handler)
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        try:
            yield
        finally:
            httpd.shutdown()
            httpd.server_close()
            thread.join(timeout=5)
        return

    proc = subprocess.Popen(
        [
            "node", "node_modules/vite/bin/vite.js",
            "--host", "127.0.0.1", "--port", str(port), "--strictPort", "--logLevel", "error",
        ],
        cwd=str(ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        end = time.monotonic() + 15.0
        while not listening():
            if proc.poll() is not None or time.monotonic() > end:
                raise RuntimeError("网页版 Vite 服务未能启动")
            time.sleep(0.1)
        yield
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


def _pixel_diff_stats(after_path, before_path):
    """计算两张同尺寸 PNG 的最大单通道绝对差与变化像素占比（任一通道差 > 2）。"""
    with Image.open(after_path) as im_a:
        a = np.asarray(im_a.convert("RGB"), dtype=np.int16)
    with Image.open(before_path) as im_b:
        b = np.asarray(im_b.convert("RGB"), dtype=np.int16)
    if a.shape != b.shape:
        return {"sizeMismatch": True, "afterShape": list(a.shape), "beforeShape": list(b.shape)}
    diff = np.abs(a - b)
    max_ch = diff.max(axis=2)
    return {
        "maxChannelDiff": int(max_ch.max()),
        "meanAbsDiff": round(float(diff.mean()), 4),
        "changedOver2Ratio": round(float((max_ch > 2).mean()), 6),
    }


def build_compare(out_dir, base_dir, stems, crop=None, cell_width=960):
    """根据同名 PNG 与 --base 目录生成对照矩阵、可选裁切矩阵及 colorstats.json。"""
    out_dir, base_dir = Path(out_dir), Path(base_dir)
    paired = [s for s in stems if (out_dir / f"{s}.png").is_file() and (base_dir / f"{s}.png").is_file()]
    if not paired:
        raise FileNotFoundError(f"{base_dir} 中未找到与本次拍摄同名的 PNG 文件")

    files = [str(p) for s in paired for p in (base_dir / f"{s}.png", out_dir / f"{s}.png")]
    compare_path = out_dir / "compare.jpg"
    review_kit.make_matrix(files, ["改前", "改后"], paired, compare_path, cell_width=cell_width)

    crop_path = None
    if crop:
        crop_path = out_dir / "compare-crop.jpg"
        review_kit.make_matrix(files, ["改前", "改后"], paired, crop_path, crop=crop, cell_width=cell_width)

    stats = {}
    for s in paired:
        after_p, before_p = out_dir / f"{s}.png", base_dir / f"{s}.png"
        entry = colorstats.compare_images(after_p, before_p)
        entry["pixelDiff"] = _pixel_diff_stats(after_p, before_p)
        stats[s] = entry
    stats_path = out_dir / "colorstats.json"
    stats_path.write_text(json.dumps(stats, ensure_ascii=False, indent=2), encoding="utf8")
    return {
        "compare": str(compare_path),
        "compareCrop": str(crop_path) if crop_path else None,
        "colorstats": str(stats_path),
        "stats": stats,
    }


def capture_all(args):
    from playwright.sync_api import sync_playwright

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    w, h = parse_size(args.size)
    targets = parse_targets(args.scenes, args.night)
    crop = parse_box(args.crop)
    stems = []

    with web_server(args.port, dev=args.dev), sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=["--use-gl=angle", "--use-angle=d3d11", "--enable-webgl", "--ignore-gpu-blocklist"],
        )
        try:
            for idx, (stem, scene_id, night) in enumerate(targets):
                ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=args.dpr)
                pg = ctx.new_page()
                errors = []
                pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.add_init_script(build_init_script(scene_id, seed=args.seed, quality=args.quality))
                pg.goto(f"http://127.0.0.1:{args.port}/", wait_until="domcontentloaded", timeout=30000)
                pg.wait_for_function("() => window.__aqReady === true && window.__aqDebug", timeout=30000)
                info = pg.evaluate(
                    """async ({ night, sceneId, seed, frames }) => {
                        const d = window.__aqDebug;
                        d.renderer.setAnimationLoop(null);
                        if (d.sceneId() !== sceneId) await d.switchScene(sceneId);
                        d.drift(false);
                        d.setNight(night);
                        d.fixedStep(1 / 60);
                        const deadline = performance.now() + 20000;
                        const texturesReady = () => {
                            let ready = true;
                            d.scene().traverse((o) => {
                                const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
                                for (const m of mats) {
                                    for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'alphaMap']) {
                                        const img = m[k]?.image;
                                        if (img && typeof img.complete === 'boolean' && !img.complete) ready = false;
                                    }
                                }
                            });
                            return ready;
                        };
                        while ((!d.modelStatus().every(s => s.loaded || s.error) || !texturesReady()) && performance.now() < deadline) {
                            await new Promise(r => setTimeout(r, 100));
                        }
                        await d.mediaIdle?.();                      // 首访先画小样，原件全部下完再拍
                        if (document.fonts?.ready) await document.fonts.ready;
                        for (const sel of ['#hud', '#dock', '#settingsPopover', '#stats', '.toast', '#loading']) {
                            const el = document.querySelector(sel);
                            if (el) el.style.display = 'none';
                        }
                        d.seed(seed);
                        for (let i = 0; i < frames; i++) d.loopFrame(1000 + i * (1000 / 60));
                        d.stopCamTween();
                        const audit = d.renderAudit();
                        return {
                            scene: d.sceneId(),
                            night: d.night(),
                            quality: d.quality(),
                            rt: d.sceneRT(),
                            time: d.time(),
                            audit,
                            models: d.modelStatus().length,
                            modelsFailed: d.modelStatus().filter(s => s.error).map(s => s.id),
                            texturesReady: texturesReady(),
                        };
                    }""",
                    {"night": night, "sceneId": scene_id, "seed": args.seed, "frames": args.frames},
                )
                png_path = out_dir / f"{stem}.png"
                pg.screenshot(path=str(png_path), scale="css")
                meta = {**info, "seed": args.seed, "frames": args.frames, "errors": errors, "size": [w, h], "dpr": args.dpr}
                (out_dir / f"{stem}.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf8")
                stems.append(stem)
                print(
                    f"{stem}: scene={info['scene']} rt={info['rt']['size']} "
                    f"hits={len(info['audit']['hits'])} bad={len(info['audit']['badPrograms'])} "
                    f"texReady={info['texturesReady']} errs={len(errors)}",
                    flush=True,
                )
                if info["audit"]["hits"] or info["audit"]["badPrograms"] or errors:
                    raise RuntimeError(f"{stem} 审计或页面异常：{json.dumps(meta, ensure_ascii=False)}")

                if args.seq > 0 and idx == 0:
                    seq_dir = out_dir / "seq"
                    seq_dir.mkdir(parents=True, exist_ok=True)
                    for k in range(args.seq):
                        t_ms = 1000 + (args.frames + k + 1) * (1000.0 / 60.0)
                        pg.evaluate("t => window.__aqDebug.loopFrame(t)", t_ms)
                        pg.screenshot(path=str(seq_dir / f"{k:04d}.png"), scale="css")
                    mc = review_kit.make_contact(seq_dir, out_dir / "motion-contact.jpg", every=1, cols=4, cell_width=480, fps=60.0)
                    print(f"连续帧接触表：{mc['output']}（{mc['count']} 帧，静态段 {len(mc['staticRuns'])} 处）", flush=True)
                ctx.close()
        finally:
            browser.close()

    if args.base:
        cmp_res = build_compare(out_dir, Path(args.base), stems, crop=crop)
        print(f"对照矩阵：{cmp_res['compare']}", flush=True)
        if cmp_res["compareCrop"]:
            print(f"裁切矩阵：{cmp_res['compareCrop']}", flush=True)
        for s, entry in cmp_res["stats"].items():
            pd = entry["pixelDiff"]
            diff_txt = (
                f"maxΔ={pd['maxChannelDiff']} meanΔ={pd['meanAbsDiff']} >2占比={pd['changedOver2Ratio']:.4%}"
                if "maxChannelDiff" in pd else "尺寸不匹配"
            )
            print(f"[{s}] {entry['summary']}｜像素 {diff_txt}", flush=True)
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("out", help="输出目录")
    ap.add_argument("--scenes", default="classic,reef,planted", help="逗号分隔场景，支持 scene:night，如 classic:0,classic:1,reef:0")
    ap.add_argument("--night", type=float, default=0.0, help="默认昼夜值（0=白天，1=夜景）")
    ap.add_argument("--frames", type=int, default=180, help="固定步长推进帧数（默认 180）")
    ap.add_argument("--seed", type=int, default=42, help="确定性随机种子（默认 42）")
    ap.add_argument("--size", default="1920x1080", help="视口分辨率（默认 1920x1080）")
    ap.add_argument("--dpr", type=float, default=1.5, help="设备像素比（默认 1.5）")
    ap.add_argument("--quality", default="0", help="画质档（默认 0 极致）")
    ap.add_argument("--port", type=int, default=5196, help="网页版服务端口（默认 5196，未启动则自动起停）")
    ap.add_argument("--dev", action="store_true", help="使用 Vite dev server（默认构建并用线程静态托管 dist/）")
    ap.add_argument("--seq", type=int, default=0, help="对首个场景额外连拍 N 帧并生成 motion-contact.jpg")
    ap.add_argument("--base", default="", help="改前输出目录；指定后自动拼图并计算 colorstats")
    ap.add_argument("--crop", default="", help="供 --base 使用的 1:1 裁切框 x,y,w,h")
    args = ap.parse_args(argv)
    return capture_all(args)


if __name__ == "__main__":
    raise SystemExit(main())
