"""T6.2 离线正反例。光流掩码手工给定，测试不占显卡。"""
import copy
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
try:
    import numpy as np
    import flicker as f
    import flicker_fast as q
    from compare_flicker import compare
except ModuleNotFoundError as err:
    if err.name not in ('numpy','cv2','PIL','playwright'): raise
    raise unittest.SkipTest(f'未安装 {err.name}') from err


class Temporal(unittest.TestCase):
    def test_local_flash(self):
        # 持续反转 96²（1080p 的 0.44%），全屏统计会放行，但局部必须准确定位。
        a = np.zeros((1080,1920),'u1')
        b = a.copy()
        b[128:224,192:288] = 255
        h = f.stats(f.raw_diff(a,b,a))
        self.assertTrue(f.judge(h,dict(p99=0)))
        self.assertAlmostEqual(h['jump'],96**2/a.size)
        lit = f.tiles(f.difference(a,b,a)>40)
        off = np.zeros_like(lit)
        local = f.local_peak([off,lit,lit,off,lit])
        self.assertEqual(local['peak'],dict(x=192,y=128,frame=3,jump=1))
        self.assertEqual(local['longest'],dict(x=192,y=128,end=4,triples=2))
        self.assertEqual(f.local_peak([off]*3)['longest']['triples'],0)
        self.assertEqual(f.tiles(np.ones((65,65),bool))[1,1],1)

    def test_common_and_occlusion(self):
        # 两侧独立残差都含一个很大的值，共同有效区只有一个像素，且无跳变。
        a = np.zeros((2,2),'u1')
        b = np.array([[0,21],[21,20]],'u1')
        d = np.array([[7,510],[45,0]],'f')
        masks = [np.array([[1,1],[0,0]],bool),np.array([[1,0],[1,0]],bool)]
        with patch.object(f,'compensated',side_effect=[(d,m) for m in masks]):
            rows = [f.measure_frame(2,a,b,a) for _ in masks]
        for row,stats in zip(rows,f.flow_pair(rows)):
            s = f.flow_summary([stats],[row['hist']])
            self.assertEqual(s['coverage'],.5)
            self.assertEqual(s['invalidJumpRate'],.5)
            self.assertEqual(s['shareOfJumpsExcluded'],.5)
            self.assertEqual(s['commonCoverage'],.25)
            self.assertEqual(s['common'],dict(p99=7,jump=0,pixels=1))
            self.assertEqual(s['compensated']['jump'],.5)
        with patch.object(f,'compensated',return_value=(d,~masks[0])):
            other = f.measure_frame(2,a,b,a)
        self.assertIsNone(f.flow_summary([f.flow_pair([rows[0],other])[0]],[rows[0]['hist']])['common'])

    def test_cache_and_sampling(self):
        a = np.zeros((3,4),'u1')
        with patch.object(f,'compensated',return_value=(a.astype('f'),np.ones_like(a,bool))),patch.object(f,'STRIDE',5):
            rows = {i:f.measure_frame(i,a,a,a) for i in range(2,9)}
        self.assertEqual([i for i in rows if 'flow' in rows[i]],[2,7])
        info = dict(key='k',lacks=['panda'],standins={'cardinal':'tetra'})
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/'test.npz'
            f.cache_rows(path,{'seg':rows},info)
            self.assertIsNone(f.load_rows(path,'wrong'))
            restored,actual = f.load_rows(path,'k')
            self.assertEqual(info,actual)
            for i,row in rows.items():
                for k,v in row.items(): np.testing.assert_array_equal(v,restored['seg'][i][k])

    def test_replay(self):
        # 运动矢量依赖前后两组姿态，改掉上一帧一个分量也必须拦住。
        cam = 'cam_hero'
        record = {'tag':[[[{'pos':[0,1,2]}, {'panda':[[1.0]*32]}, 20.5, 0]]]}
        with tempfile.TemporaryDirectory() as tmp:
            dst = Path(tmp)
            digest = f.save_track(dst,cam,record)
            self.assertEqual(f.read_track(dst,cam,digest),record)
            record['tag'][0][0][1]['panda'][0][16] = 0.01
            f.save_track(dst,cam,record)
            with self.assertRaises(ValueError): f.read_track(dst,cam,digest)

    def test_replay_inputs(self):
        a = dict(scene='classic',seeds={'fish':40},actualSize=[1920,1080],gpu='a',browser='b',
                 temporal=dict(step=1/60,warmup=60,assets='aa',flowStride=1,opencv='5'))
        f.same_inputs(a,copy.deepcopy(a))
        for obj,field in [(None,'scene'),(None,'actualSize'),(None,'seeds'),('temporal','assets'),('temporal','step')]:
            b = copy.deepcopy(a)
            (b[obj] if obj else b)[field] = 'mismatch'
            with self.assertRaises(ValueError): f.same_inputs(a,b)

    def test_legacy_key(self):
        with tempfile.TemporaryDirectory() as tmp,patch.object(f,'ROOT',Path(tmp)),patch.object(f,'TOOLS',Path(tmp)/'tools'):
            root = Path(tmp)
            (root/'package-lock.json').write_text('{}')
            (root/'public').mkdir()
            base = f.legacy_code()
            with patch.object(f,'STRIDE',f.STRIDE+1): self.assertNotEqual(base,f.legacy_code())
            (root/'index.html').write_text('changed')
            page = f.legacy_code()
            self.assertNotEqual(base,page)
            (root/'public/a').write_text('a')
            self.assertNotEqual(page,f.legacy_code())

    def test_compare(self):
        meta = dict(scene='classic',seeds={},actualSize=[1920,1080],gpu='a',browser='b',
                    temporal=dict(flowStride=1,step=1/60,warmup=60,opencv='5',assets='a',trajectory=dict.fromkeys(f.CAMERAS,'digest')))
        segments = {f'{c}-{k}-{n}':dict(current=dict(p99=8,jump=.005),diagnostics=dict(current=dict(triples=n-2)))
                    for c in f.CAMERAS for k in ('fixed','orbit') for n in (60,180)}
        before = meta,segments
        after = copy.deepcopy(before)
        self.assertTrue(all(v['passed'] for v in compare(before,after).values()))
        seg = 'cam_hero-fixed-60'
        after[1][seg]['current']['p99'] = 9
        self.assertFalse(compare(before,after)[seg]['passed'])
        for k in ['assets','trajectory','flowStride']:
            bad = copy.deepcopy(before)
            bad[0]['temporal'][k] = 'changed'
            with self.assertRaises(ValueError): compare(before,bad)
        after[1][seg]['diagnostics']['current']['triples'] = 12
        with self.assertRaises(ValueError): compare(before,after)


class Fast(unittest.TestCase):
    """快查：判据与挑缸，不占显卡"""
    def segment(self, level=2.0, bumps=0, by=3.0, track='a'):
        tiles = np.full((4,6,8),level)
        tiles[:,0,:bumps] += by
        hist = np.zeros(511,'i8'); hist[2] = 1000
        return dict(tiles=tiles,hist=hist,track=track,frames=[])

    def verdict(self, **new):
        return q.judge({'s':self.segment(**new)},{'s':self.segment()})['s']

    def test_judge(self):
        self.assertTrue(self.verdict()['passed'])
        self.assertTrue(self.verdict(bumps=1)['passed'])                 # 单独一块不算
        bad = self.verdict(bumps=2)
        self.assertFalse(bad['passed'])
        self.assertEqual((bad['tiles'],bad['worst']['before'],bad['worst']['after']),(2,2.0,5.0))
        self.assertTrue(self.verdict(bumps=8,by=.9)['passed'])           # 涨幅不到 1 级，肉眼看不出
        self.assertTrue(q.judge({'s':self.segment(20.0,8,4)},{'s':self.segment(20.0)})['s']['passed'])      # 不到 1.3 倍

    def test_changed_motion_is_not_compared_by_tile(self):
        row = self.verdict(bumps=8,track='b')
        self.assertFalse(row['comparable'])
        self.assertTrue(row['passed'])

    def test_means_at_edges(self):
        d = np.arange(40*20, dtype='u2').reshape(40,20)
        expected = [[d[y:y+16,x:x+16].mean() for x in (0,16)] for y in (0,16,32)]
        np.testing.assert_allclose(q.means(d), expected)

    def test_pick(self):
        import check
        self.assertEqual(check.pick_fast(['pond','garden']),(['pond','garden'],[]))
        go,held = check.pick_fast(check.SCENES)
        self.assertEqual((set(go),len(held)),(set(check.FLICK),len(check.SCENES)-3))
        self.assertEqual(check.pick_fast(['reef','donha','ashy','pond'])[0],['reef','donha','ashy'])
