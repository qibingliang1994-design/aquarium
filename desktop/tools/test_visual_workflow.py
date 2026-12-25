"""离线单测：千份着色器检索、参考图数值色差、宣传片审片与拆解工具。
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

import shader_lookup  # noqa: E402

has = lambda *names: all(importlib.util.find_spec(n) for n in names)


class ShaderLookupTests(unittest.TestCase):
    def test_index_has_1000_unique_entries_and_groups(self):
        rev, rows = shader_lookup.records()
        self.assertEqual(len(rev), 40)
        self.assertEqual(len(rows), 1000)
        groups = dict(shader_lookup.list_groups())
        self.assertIn("showcases/water", groups)
        self.assertGreater(groups["showcases/water"], 5)

    def test_aquarium_keywords_and_chinese_aliases(self):
        caustic = list(shader_lookup.lookup("焦散", limit=5))
        self.assertTrue(any("caustic" in h["path"].lower() for h in caustic))
        scales = list(shader_lookup.lookup("鱼鳞", limit=5))
        self.assertTrue(any("fish_scales" in h["path"] for h in scales))
        foam = list(shader_lookup.lookup("白沫", group="foams", limit=5))
        self.assertTrue(foam and all(h["path"].startswith("foams/") for h in foam))
        self.assertTrue(all(h["sources"][0].startswith("https://github.com/gokayfem/glsl-studies/blob/") for h in foam))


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

    def test_hue_delta_shortest_arc(self):
        import colorstats
        self.assertAlmostEqual(colorstats.hue_delta(10.0, 350.0), 20.0)
        self.assertAlmostEqual(colorstats.hue_delta(350.0, 10.0), -20.0)
        self.assertIsNone(colorstats.hue_delta(None, 30.0))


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

    def test_contact_detects_static_frames(self):
        import review_kit
        fdir = self.root / "frames"
        for i in range(12):
            # 第 0~5 帧静止，第 6~11 帧亮起
            rgb = (40, 60, 80) if i < 6 else (180, 160, 120)
            self._save_solid(f"frames/{i:04d}.png", rgb)
        out = self.root / "contact.jpg"
        info = review_kit.make_contact(fdir, out, every=3, cols=2, cell_width=100, fps=30.0)
        self.assertTrue(out.is_file())
        self.assertEqual(info["count"], 4)
        self.assertIn(3, info["staticRuns"])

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

    def test_load_font_and_matrix_chinese_labels(self):
        import numpy as np
        from PIL import Image
        import review_kit
        font = review_kit._load_font(22)
        self.assertIsNotNone(font)
        f1 = self._save_solid("zh/a.png", (20, 30, 40), size=(120, 80))
        f2 = self._save_solid("zh/b.png", (40, 60, 80), size=(120, 80))
        out = self.root / "zh_mat.jpg"
        review_kit.make_matrix([f1, f2], ["改前", "盲审修后(r2)"], ["经典混养白天"], out, cell_width=240)
        with Image.open(out) as im:
            arr = np.asarray(im)
            # 顶部列头区与左侧行头区应有明显亮色文字像素，而非纯底色 (18,18,22)
            self.assertGreater(int((arr[:40, 110:].max(axis=2) > 120).sum()), 30)
            self.assertGreater(int((arr[40:, :110].max(axis=2) > 120).sum()), 30)

    def test_breakdown_static_and_sweep(self):
        import numpy as np
        from PIL import Image
        import review_kit

        a = np.full((80, 120, 3), (20, 40, 200), dtype=np.uint8)
        b = np.full((80, 120, 3), (128, 128, 128), dtype=np.uint8)
        c = np.full((80, 120, 3), (200, 60, 40), dtype=np.uint8)
        im = review_kit.make_breakdown_frame([a, b, c], labels=["成片", "素模", "法线"], angle_deg=0.0, splits=[0.33, 0.67], line_px=0)
        arr = np.asarray(im)
        np.testing.assert_array_equal(arr[10, 10], (20, 40, 200))
        np.testing.assert_array_equal(arr[10, 60], (128, 128, 128))
        np.testing.assert_array_equal(arr[10, 105], (200, 60, 40))

        # 序列滑屏模式
        for idx in range(3):
            self._save_solid(f"l1/{idx:04d}.png", (10, 20, 30), size=(64, 48))
            self._save_solid(f"l2/{idx:04d}.png", (200, 200, 200), size=(64, 48))
        out_dir = self.root / "sweep"
        res = review_kit.make_breakdown_sweep([self.root / "l1", self.root / "l2"], out_dir, labels=["成片", "素模"])
        self.assertEqual(res["frames"], 3)
        self.assertEqual(len(list(out_dir.glob("*.png"))), 3)


@unittest.skipUnless(has("numpy", "PIL"), "webshot 离线测试需要 numpy 和 Pillow")
class WebShotTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_parse_targets_and_init_script(self):
        import webshot
        targets = webshot.parse_targets("classic,classic:1,reef:0.25", default_night=0.0)
        self.assertEqual(
            targets,
            [("classic-day", "classic", 0.0), ("classic-night", "classic", 1.0), ("reef-n025", "reef", 0.25)],
        )
        script = webshot.build_init_script("reef", seed=99, quality="0")
        self.assertIn("aquarium.settings", script)
        self.assertIn("reef", script)
        self.assertIn("Math.random", script)
        self.assertIn("Date.now", script)
        self.assertIn("window.__aqReady", script)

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
