"""S′ 路线（规格 2.3）：形体、鳞片、鳃盖细节取自近缘种的扫描，花色换成目标种的授权照片
compose.py 在扫描躯干色图拼好之后调用 apply()：照片按侧面轮廓逐列对位贴到体侧，有俯视照时再按俯视轮廓贴到背面；
低频的颜色、花纹换成照片的，高频（鳞缘、色素点）保留扫描自己的。配置写在 species/<种>.json 的 recolor：
  side: {file, mirror, snout:[px,py], base:px（尾鳍基的 x）, top:[[px,py]…], bottom:[[px,py]…]}   侧面照（左侧朝镜头；头朝右的照片写 mirror）
  top:  {file, mirror, snout:[px,py], base:px, left:[[px,py]…], right:[[px,py]…]}              可选：俯视照（头朝左，鱼的左侧在图的下方）
  sigma: 高频细节的尺度（纹素，默认 10）；keep: 扫描原色保留多少（0–1，默认 0）；xBase: 模型里尾鳍基的 x（默认取躯干纹素的最小 x）
坐标同扫描路线：全长归一，吻端 x = +0.5，背朝 +z，左侧在 +y"""
import numpy as np
from PIL import Image
from common import RAW, gauss, lin, lum, sample

sm = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a+1e-12), 0, 1))


def _photo(o):
    im = Image.open(RAW/o['file']).convert('RGB'); im = im.transpose(Image.FLIP_LEFT_RIGHT) if o.get('mirror') else im
    return lin(np.asarray(im).astype(np.float64)/255)


def _line(pts, px):
    p = np.array(sorted(pts, key=lambda q: q[0]), float); return np.interp(px, p[:, 0], p[:, 1])


def _span(pos, ok, axis, xb):
    """模型每一列（按 x 分箱）的上下（或左右）界：照片轮廓要对上的就是它"""
    xs = np.linspace(xb, 0.5, 160); x = pos[..., 0][ok]; v = pos[..., axis][ok]; b = np.clip(np.searchsorted(xs, x), 1, len(xs)-1); hi = np.full(len(xs), np.nan); lo = np.full(len(xs), np.nan)
    np.fmax.at(hi, b, v); np.fmin.at(lo, b, v); good = ~np.isnan(hi); hi = np.interp(xs, xs[good], hi[good]); lo = np.interp(xs, xs[good], lo[good]); return xs, hi, lo


def _map(o, pos, ok, xb, axis, hiK, loK):
    """把每个纹素按“沿体长比例 + 在这一列上下界之间的比例”对到照片像素"""
    im = _photo(o); s0, b0 = o['snout'][0], o['base']; xs, hi, lo = _span(pos, ok, axis, xb); x = pos[..., 0]; v = pos[..., axis]
    t = np.clip((0.5-x)/(0.5-xb), 0, 1); px = s0+t*(b0-s0); h_, l_ = np.interp(x, xs, hi), np.interp(x, xs, lo); f = np.clip((h_-v)/np.maximum(h_-l_, 1e-6), 0, 1)
    py = _line(o[hiK], px)+f*(_line(o[loK], px)-_line(o[hiK], px)); return sample(im, px, py)


def apply(C, rgb, pos, N, ok):
    R = C.get('recolor')
    if not R: return rgb
    xb = R.get('xBase', float(pos[..., 0][ok].min())); sig = R.get('sigma', 10)
    hf = rgb/np.maximum(np.stack([gauss(rgb[..., i], sig) for i in range(3)], -1), 1e-4)          # 扫描的高频：鳞缘、色素点
    side = _map(R['side'], pos, ok, xb, 2, 'top', 'bottom'); col = side; w = np.zeros(rgb.shape[:2])
    if 'top' in R:                                                                                  # 背面（法线朝上的纹素）改用俯视照：侧面照在这里是擦着看的，花纹被压扁
        top = _map(R['top'], pos, ok, xb, 1, 'left', 'right'); w = sm(0.35, 0.75, N[..., 2]); col = side*(1-w[..., None])+top*w[..., None]
    low = np.stack([gauss(col[..., i], 2.0) for i in range(3)], -1)
    out = np.clip(low*np.clip(hf, 0.4, 2.2), 0, 1); k = R.get('keep', 0.0); out = out*(1-k)+rgb*k
    return np.where(ok[..., None], out, rgb)
