"""离线单测覆盖参考图色差、审片拼图、局部修补和对照图生成。
不依赖浏览器与显卡：python -X utf8 -m unittest desktop/tools/test_visual_workflow.py
"""
import importlib.util
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "promo"))

has = lambda *names: all(importlib.util.find_spec(n) for n in names)


@unittest.skipUnless(has("numpy", "PIL"), "色差与宣传片工具测试需要 numpy 和 Pillow")
class ColorStatsTests(unittest.TestCase):
    def test_hue_wraparound_and_luma_delta(self):
        import numpy as np
        import colorstats

        # 构造一张偏暖红（色相 ~10°）与一张偏紫红（色相 ~350°）的纯色图，验证跨 0° 环形色相角差为 +20° 左右
        warm_red = np.full((64, 64, 3), (220, 60, 30), dtype=np.uint8)
        cool_red = np.full((64, 64, 3), (220, 30, 60), dtype=np.uint8)
        res = colorstats.compare_arrays(warm_red, cool_red)
        self.assertIsNotNone(res["delta"]["hueDeg"])
        self.assertGreater(res["delta"]["hueDeg"], 10.0)
        self.assertLess(res["delta"]["hueDeg"], 30.0)
        self.assertIn("主色相", res["summary"])

        # 灰阶图不应误报色相
        gray = np.full((32, 32, 3), 120, dtype=np.uint8)
        g_stats = colorstats.image_stats(gray)
        self.assertIsNone(g_stats["dominantHueDeg"])
        self.assertAlmostEqual(g_stats["luma"]["p50"], 120.0, delta=0.5)


@unittest.skipUnless(has("numpy", "PIL"), "宣传片审片工具测试需要 numpy 和 Pillow")
class PromoReviewKitTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def _save_solid(self, rel, rgb, size=(128, 96)):
        import numpy as np
        from PIL import Image
        p = self.root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        arr = np.full((size[1], size[0], 3), rgb, dtype=np.uint8)
        Image.fromarray(arr).save(p)
        return p

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "视频接触表测试需要 ffmpeg/ffprobe")
    def test_contact_reads_mp4_video(self):
        from PIL import Image
        import review_kit
        fdir = self.root / "vid_frames"
        for i in range(16):
            rgb = (30, 80, 200) if i < 8 else (30 + i * 10, 80, 200 - i * 6)
            self._save_solid(f"vid_frames/{i:04d}.png", rgb, size=(160, 96))
        mp4 = self.root / "sample.mp4"
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-framerate", "24", "-i", str(fdir / "%04d.png"),
             "-c:v", "libx264", "-pix_fmt", "yuv420p", str(mp4)],
            check=True,
        )
        out = self.root / "vid_contact.jpg"
        info = review_kit.make_contact(mp4, out, every=4, cols=2, cell_width=120)
        self.assertEqual(info["count"], 4)
        self.assertIn(4, info["staticRuns"])
        with Image.open(out) as im:
            self.assertEqual(im.size[0], 240)

    def test_matrix_refuses_missing_file_and_crops(self):
        from PIL import Image
        import review_kit
        f1 = self._save_solid("m/a1.png", (200, 50, 50), size=(120, 80))
        f2 = self._save_solid("m/b1.png", (50, 200, 50), size=(120, 80))
        with self.assertRaises(FileNotFoundError):
            review_kit.make_matrix([f1, self.root / "m/missing.png"], ["A", "B"], ["t0"], self.root / "bad.jpg")
        out = self.root / "mat.jpg"
        review_kit.make_matrix([f1, f2], ["方案A", "方案B"], ["01.0s"], out, crop=(10, 10, 60, 40), cell_width=120)
        with Image.open(out) as im:
            self.assertEqual(im.size, (110 + 240, 40 + 80))

    def test_patch_roi_preserves_outside_and_compensates_seam_offset(self):
        import numpy as np
        from PIL import Image
        import review_kit

        # 原图均匀中灰 100；重渲图整体偏亮 +6，但在核心区域画了一个目标亮块 200
        base = np.full((128, 128, 3), 100, dtype=np.uint8)
        rerender = np.full((128, 128, 3), 106, dtype=np.uint8)
        rerender[44:84, 44:84] = 200
        bp, rp, op = self.root / "base.png", self.root / "new.png", self.root / "out.png"
        Image.fromarray(base).save(bp)
        Image.fromarray(rerender).save(rp)

        info = review_kit.patch_roi(bp, rp, op, box=(24, 24, 80, 80), feather=12, gain_match=True)
        self.assertEqual(info["block8MaxDiff"]["outside"], 0.0)
        self.assertLess(info["block8MaxDiff"]["seam"], 2.0)
        self.assertGreater(info["block8MaxDiff"]["inside"], 50.0)
        self.assertAlmostEqual(info["gainOffset"][0], -6.0, delta=0.5)


@unittest.skipUnless(has("numpy", "PIL"), "webshot 离线测试需要 numpy 和 Pillow")
class WebShotTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_build_compare_outputs_matrices_and_colorstats(self):
        import numpy as np
        from PIL import Image
        import webshot
        base = self.root / "before"
        after = self.root / "after"
        base.mkdir()
        after.mkdir()
        Image.fromarray(np.full((96, 128, 3), (30, 60, 90), dtype=np.uint8)).save(base / "classic-day.png")
        Image.fromarray(np.full((96, 128, 3), (30, 60, 90), dtype=np.uint8)).save(after / "classic-day.png")
        res = webshot.build_compare(after, base, ["classic-day"], crop=(8, 8, 64, 48), cell_width=160)
        self.assertTrue(Path(res["compare"]).is_file())
        self.assertTrue(Path(res["compareCrop"]).is_file())
        self.assertTrue(Path(res["colorstats"]).is_file())
        data = json.loads(Path(res["colorstats"]).read_text(encoding="utf8"))
        self.assertEqual(data["classic-day"]["pixelDiff"]["maxChannelDiff"], 0)
        self.assertEqual(data["classic-day"]["pixelDiff"]["changedOver2Ratio"], 0.0)


if __name__ == "__main__":
    unittest.main()
