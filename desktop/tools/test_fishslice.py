"""样板门禁量具要能拒绝缺样、坏样和恰好超过临界值的输入。"""
import unittest
import importlib.util
if not all(importlib.util.find_spec(n) for n in ('numpy','PIL')):                         # CI 机器没有这两个库
    raise unittest.SkipTest('鱼类量具需要 Pillow 与 numpy')
import numpy as np
from fishgate import nearest_body
from fishslice import check_gain, wave_phase, thin_gain, detached_outline, check_spacing, fidelity, midlines, color_patch, chroma_deviation, check_front_film, check_steady, bad, bands, check_contact, check_tissue, overlap, profiles, topology
from fishmove import history_reset, history_failures, slice_failures


class SliceTests(unittest.TestCase):
    def test_wave_phase(self):
        t = np.arange(30)[:,None,None]*2*np.pi/30
        travel = np.arange(4)[None,None,:]*np.pi/6
        sample = np.zeros((30,3,4,2))
        for phase in (0,travel):
            sample[...,0] = np.sin(t+phase)
            with self.assertRaises(ValueError):
                wave_phase(sample)
        sample[...,0] = np.sin(t-travel)
        np.testing.assert_allclose(wave_phase(sample)['degrees'],30)

    def test_gain_limits(self):
        zones = ('dorsal','ventral','tail')
        valid = {k:dict(on=1.15,gain=.15) for k in zones}
        check_gain([valid,valid])
        for bad in ([valid],[valid,{**valid,'tail':dict(on=1.149,gain=.149)}],
                    [valid,{**valid,'dorsal':dict(on=0,gain=float('nan'))}]):
            with self.assertRaises(ValueError):
                check_gain(bad)

    def test_thin_gain(self):
        mask = np.ones((60,100),bool)
        base = np.ones((60,100,3),'f4')
        for zone in thin_gain(base*1.14,base,mask).values():
            self.assertLess(zone['gain'],.15)
        # 全黑基线：看得见的透光算数，暗得显示不出来的不算；近零残值与正好为零结论一样
        for dark in (0,1e-8):
            check_gain([thin_gain(base*.008,base*dark,mask)]*2)
            with self.assertRaises(ValueError):
                check_gain([thin_gain(base*3e-4,base*dark,mask)]*2)
        with self.assertRaises(ValueError):
            thin_gain(base,base,~mask)

    def test_detached_outline(self):
        patch = np.full((20,40,3),[95,155,190],dtype='u1')
        with self.assertRaises(ValueError):
            detached_outline(patch)
        patch[10:] = [223,111,66]
        self.assertEqual(detached_outline(patch),0)
        patch[3,4:9] = [200,195,180]
        self.assertEqual(detached_outline(patch),5)

    def test_spacing(self):
        def run(values):
            q = dict(frames=3600, nearest=values)
            check_spacing(q)
            return q['spacingP05']
        self.assertEqual(run([.85]*3600), .85)
        for xs in ([],[.9]*3599,[.84]*181+[1]*3419,[np.nan]+[1]*3599):
            with self.assertRaises(ValueError):
                run(xs)

    def test_fidelity(self):
        linear = np.zeros((8,8,3),'f4')
        linear[...,0] = 1
        rough = np.linspace(.35,.45,64).reshape(8,8)
        def result(rgb):
            return fidelity(linear,np.broadcast_to(rgb,linear.shape),rough)
        self.assertTrue(result([1,.25,.25])['colorOK'])
        self.assertFalse(result([1,.26,.26])['colorOK'])
        self.assertTrue(result([1,0,.25])['colorOK'])
        self.assertFalse(result([1,.26,0])['colorOK'])
        self.assertFalse(fidelity(linear,linear,rough*0+.5)['roughOK'])
        with self.assertRaises(ValueError):
            fidelity(linear*0,linear,rough)

    def test_midlines(self):
        a = np.arange(64,dtype='f4')[:,None]*np.ones((1,64))
        q = midlines(a)
        self.assertFalse(q['dorsal']['peak'])
        self.assertTrue(q['ventral']['peak'])
        self.assertGreater(q['dorsal']['mirrorError'],0)
        with self.assertRaises(ValueError):
            midlines(a[:-1])

    def test_color_patch(self):
        orange = np.full((16,16,3),[212,76,17],dtype=np.uint8)
        gray = np.full_like(orange,110)
        self.assertGreater(color_patch(orange)['chroma'],60)
        self.assertLess(color_patch(gray)['chroma'],1)
        self.assertAlmostEqual(chroma_deviation(85,100),.15)
        self.assertGreater(chroma_deviation(115.01,100),.15)
        for ref in (0,-1,np.nan,np.inf):
            with self.assertRaises(ValueError):
                chroma_deviation(85,ref)

    def test_front_film(self):
        a = np.array([1,2,-1,4,5/256,6/256],dtype='f4')
        b = np.array([0,0,-1,0,5,6],dtype='f4')
        self.assertEqual(check_front_film(a,b),2)
        for wrong in (np.roll(b,1),np.zeros_like(b),b+0.01):
            with self.assertRaises(ValueError):
                check_front_film(a,wrong)
        with self.assertRaises(ValueError):
            check_front_film(b,b)

    def test_body_query(self):
        rng = np.random.default_rng(3)
        body = rng.random((100,3))
        body[1] = body[0]
        pts = np.vstack((body[0],rng.random((16,3))))
        expected = ((pts[:,None]-body)**2).sum(-1).argmin(1)
        np.testing.assert_array_equal(nearest_body(body,pts),expected)

    def test_steady(self):
        ok = dict(startH=6,near=[2520]*5)
        check_steady([ok])
        for f in [dict(ok,startH=1.5),dict(ok,near=[3600]*4+[2519]),dict(ok,near=[3600]*4),
                  dict(ok,startH=np.nan),dict(ok,near=[np.nan]*5)]:
            with self.assertRaises(ValueError):
                check_steady([ok,f])

    def test_counterexamples(self):
        bad()

    def test_shared_border(self):
        y,x = np.ogrid[:256,:512]
        a = bands((x-320)**2+(y-128)**2<60**2)
        self.assertGreater(overlap(a,a),128)
        self.assertEqual(overlap(a,np.roll(a,70,axis=1)),0)

    def test_missing(self):
        with self.assertRaises(ValueError):
            profiles(np.ones((10,5)),np.ones((10,5)))
        with self.assertRaises(ValueError):
            topology(np.zeros((128,128)))
        with self.assertRaises(ValueError):
            slice_failures([])

    def test_film_history(self):
        old = np.zeros((5,5))
        old[2,2] = -1/32
        now = old.copy()
        vel = np.zeros((5,5,2))
        now[2,2] = -12/32                                      # 膜接着膜积累，不算露出背景
        self.assertEqual(history_reset(old,now,vel,reach=1),dict(exposed=0,missed=0))
        now[2,2] = 1/32
        self.assertEqual(history_reset(old,now,vel,reach=1),dict(exposed=1,missed=0))
        now[2,2] = 2/32                                        # 膜走了，背景却沿用膜的历史
        self.assertEqual(history_reset(old,now,vel,reach=1)['missed'],1)
        with self.assertRaises(ValueError):                    # 膜刚到，却沿用背景的历史
            history_reset(np.abs(old),-now,vel,reach=1)

    def test_extra_history(self):
        main = dict(exposed=5,slow=0,missed=0,slowMissed=0)
        extra = dict(main,slow=3)
        self.assertIsNone(history_failures([main],[extra]))
        self.assertTrue(history_failures([main],[]))
        self.assertTrue(history_failures([dict(main,exposed=0)],[extra]))
        self.assertTrue(history_failures([main],[dict(extra,slowMissed=1)]))
        self.assertTrue(history_failures([dict(main,missed=1)],[extra]))

    def test_thick_skin(self):
        gm = np.array([[[1,0,1,126],[0,0,1,128]]],dtype='u1')
        self.assertEqual(check_tissue(gm),1)
        gm[0,0,0]=0
        with self.assertRaises(ValueError):
            check_tissue(gm)
        with self.assertRaises(ValueError):
            check_tissue(gm[:,1:])

    def test_contact(self):
        hit = dict(gapTL=.02,atContact=1)
        check_contact([hit])
        for bad_hit in ([],[hit,dict(hit,gapTL=.020001)],[dict(hit,atContact=0)],[dict(hit,gapTL=float('nan'))]):
            with self.assertRaises(ValueError):
                check_contact(bad_hit)

    def test_nonfinite(self):
        rows = [dict(speed=i/10,fishTrail=1,noise=1,missed=0,slowMissed=0) for i in range(1,11)]
        rows[1]['noise'] = float('nan')
        self.assertEqual(slice_failures(rows),[.2])
        with self.assertRaises(ValueError):
            topology(np.full((20,20),np.nan))

