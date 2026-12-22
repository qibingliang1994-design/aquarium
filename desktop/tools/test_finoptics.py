"""透明鳍量具：好膜要过，旧网点、磨砂、糊膜、实心各自被抓，合成图与来历不明的图不能放行。"""
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
import importlib.util
if not all(importlib.util.find_spec(n) for n in ('numpy','PIL')):                         # CI 机器没有这两个库
    raise unittest.SkipTest('鱼类量具需要 Pillow 与 numpy')
import numpy as np
from PIL import Image
import finoptics as fo

# 只减横向重复，保留纵向噪声样本。鳍内有 5 个完整的 34 px 周期，频谱至少需要 4 个。
H, W = 640, 204


def scene():
    """竖纹背板、整片尾鳍、缓斜鳍条。返回背板、鳍号、逐像素覆盖率、膜色"""
    x = np.arange(W)
    line = np.where((x//17)%2, 243., 75.)
    back = np.broadcast_to(line[None,:,None],(H,W,3)).astype('u1').copy()
    parts = np.zeros((H,W),'u1')
    parts[40:-40,16:-16] = 3
    y = np.arange(H)[:,None]+.12*x[None]
    rays = np.exp(-((y%40-20)/3)**2)
    return back, parts, rays


def lay(back, parts, cover, color=(205,120,70), seed=1):
    """按覆盖率把膜叠到背板上，加不足一级的输出抖动"""
    c = np.broadcast_to(cover,parts.shape)[...,None]*(parts>0)[...,None]
    a = back*(1-c)+np.array(color)*c+np.random.default_rng(seed).uniform(-.5,.5,back.shape)
    return np.clip(np.rint(a),0,255).astype('u1')


def dots(back, parts, cover):
    solid = (cover>fo.ign(H,W))&(parts>0)
    return np.where(solid[...,None],np.array([205,120,70]),back).astype('u1')


class FinTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.back, cls.parts, cls.rays = scene()
        cls.cover = .3+.25*cls.rays
        pack = lambda film: dict(film=film,backdrop=cls.back,parts=cls.parts,real=True)
        cls.shots = dict(target=pack(lay(cls.back,cls.parts,cls.cover)), glass=pack(lay(cls.back,cls.parts,0.004,(255,255,255),2)),
                         old=pack(dots(cls.back,cls.parts,cls.cover)), blank=pack(lay(cls.back,cls.parts,np.full((H,W),.35),seed=3)))

    def judged(self, **change):
        result = fo.judge({**self.shots, **change})
        return result, {c['name']:c['ok'] for c in result['checks']}

    def film(self, film, **extra):
        return {**self.shots['target'], 'film':film, **extra}

    def test_good_film(self):
        result, checks = self.judged()
        self.assertEqual(result['verdict'],'pass',result['checks'])
        self.assertFalse(result['calibrated'])
        self.assertAlmostEqual(result['data']['glass']['through'],1,delta=.02)

    def test_old_dots_rejected(self):
        result, checks = self.judged(target=self.film(self.shots['old']['film']))
        self.assertEqual(result['verdict'],'fail')
        self.assertFalse(checks['均匀区噪声降幅'])
        self.assertFalse(checks['均匀区噪声高出玻璃（级）'])

    def test_frosted_and_solid_rejected(self):
        clear = self.shots['target']['film'].astype('f4')
        frosted = fo.cv2.GaussianBlur(clear,(0,0),20).astype('u1')
        for film in (frosted, lay(self.back,self.parts,1-.03*self.rays)):
            result, checks = self.judged(target=self.film(film))
            self.assertEqual(result['verdict'],'fail')
            self.assertFalse(checks['条纹边缘检出率'])

    def test_soft_edges_rejected(self):
        soft = fo.cv2.GaussianBlur(self.shots['target']['film'].astype('f4'),(0,0),sigmaX=2,sigmaY=.01).astype('u1')
        self.assertFalse(self.judged(target=self.film(soft))[1]['条纹边缘展宽 px'])

    def test_wrong_period_rejected(self):
        wide = np.asarray(Image.fromarray(self.back).resize((int(W*1.1),H),0))[:,:W]
        self.assertFalse(self.judged(target=self.film(lay(wide,self.parts,self.cover)))[1]['条纹周期检出率'])

    def test_rayless_film_rejected(self):
        result, checks = self.judged(target=self.film(self.shots['blank']['film']))
        self.assertEqual(result['verdict'],'fail')
        self.assertFalse(checks['尾鳍条对比度 / 糊膜反例'])

    def test_noise_is_not_rays(self):
        film = self.shots['blank']['film']+np.random.default_rng(7).normal(0,6,self.back.shape)
        result, checks = self.judged(target=self.film(np.clip(film,0,255).astype('u1')))
        self.assertFalse(checks['尾鳍条对比度 / 糊膜反例'])

    def test_weak_counterexample_cannot_pass(self):
        # 旧鳍若已近实心或没有网点，降幅没有意义
        for film in (lay(self.back,self.parts,.5), lay(self.back,self.parts,1.)):
            result, checks = self.judged(old=self.film(film))
            self.assertIsNone(checks['均匀区噪声降幅'])
            self.assertEqual(result['verdict'],'insufficient')

    def test_synthetic_or_absent_cannot_pass(self):
        for name in ('glass','old','blank'):
            self.assertEqual(self.judged(**{name:{**self.shots[name],'real':False}})[0]['verdict'],'insufficient')
            self.assertEqual(fo.judge({k:v for k,v in self.shots.items() if k!=name})['verdict'],'insufficient')
        self.assertEqual(self.judged(target={**self.shots['target'],'real':False})[0]['verdict'],'insufficient')

    def test_bad_glass_is_no_reference(self):
        glass = {**self.shots['target'],'film':lay(self.back,self.parts,.02+.5*(np.arange(W)>W//3))}
        result, checks = self.judged(glass=glass)
        self.assertEqual(result['verdict'],'insufficient')

    def test_missing_inputs(self):
        with self.assertRaises(fo.Missing): self.judged(target={**self.shots['target'],'parts':self.parts*0})
        with self.assertRaises(fo.Missing): self.judged(target={**self.shots['target'],'backdrop':self.back*0+90})
        with self.assertRaises(ValueError): self.judged(target=self.film(self.back[:-1]))

    def test_fin_parts(self):
        xyz = np.zeros((60,60,4),'f4')
        xyz[...,3] = 1
        xyz[5:55,5:55,2] = 3
        xyz[10:50:3,10:30:3,3] = 0                         # 旧鳍标签里的网点
        xyz[:,40:,2] = -.4                                 # 躯干
        parts = fo.fin_parts(xyz,['空','fish'])
        self.assertTrue((parts[10:50,10:30]==3).all())
        self.assertFalse(parts[:,37:].any())
        self.assertFalse(fo.fin_parts(xyz,['空','plant']).any())

    def test_load_checks_origin(self):
        size, fo.SIZE = fo.SIZE, [W,H]
        self.addCleanup(setattr, fo, 'SIZE', size)
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            book = {}
            for name, s in self.shots.items():
                files = {}
                for k in ('film','backdrop','parts'):
                    files[k] = f'{name}-{k}.png'
                    Image.fromarray(s[k]).save(d/files[k])
                book[name] = dict(kind='render',files=files,sha256={k:hashlib.sha256((d/f).read_bytes()).hexdigest() for k,f in files.items()},
                                  taa=False,dof=0,size=[W,H],cam=dict(fov=5),source='a',stable=True)
            def verdict(change):
                (d/'samples.json').write_text(json.dumps(dict(samples={k:{**v,**(change if k=='old' else {})} for k,v in book.items()})),encoding='utf8')
                return fo.judge(fo.load(d)[0])['verdict']
            self.assertEqual(verdict({}),'pass')
            for change in (dict(kind='synthetic'),dict(taa=True),dict(dof=1),dict(cam=dict(fov=6)),dict(source='b'),dict(stable=False),dict(size=[1,1]),dict(sha256={})):
                self.assertEqual(verdict(change),'insufficient',change)


if __name__=='__main__': unittest.main()
