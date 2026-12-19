"""鳍的末道修整，合成时最后执行，每项由鱼种配置打开，没写就不动。
finOpen {鳍: 半径（体长）或 [半径, 只管 z 以上]}：照片边界、残影在鳍缘留下的小方块和毛刺，用圆形开运算去掉。比半径细的尖叶会被削掉，用第二个数避开
finSrc {鳍: [根混比, 梢混比, 根覆盖, 梢覆盖]}：烘焙去底色时把膜上的深色底和色点一起当背景去掉了，按比例把原片还回来（只用于尾鳍，原片已对齐到躯干的色调）
finFeather {鳍: 半径（体长）}：色素区在膜上齐着一条线断掉，按这个尺度向外渐淡
tailStain [长度, 强度]：尾柄末端的体色顺着鳍条一条长一条短地洇进尾鳍根
tailThick [长度（体长）, 根部厚度]：尾柄的肌肉和叠在一起的鳍条根是慢慢变薄的。厚度若和皮一起截断，透光在那一列突然出现，成片上就是一道竖直的亮度台阶
finThick {鳍: 最薄处}：被鳞的厚鳍（蝴蝶鱼、刺尾鱼的背、臀鳍）透光少
finGain {鳍: [r, g, b]}：整片膜的颜色按比例调，纹样不动
tipMatte x0（躯干）：网格在吻尖收成一点，法线一收，镜面就聚成一个白点。x0 以前收掉银光、做粗
mouthClean [x, z, rx, rz]（躯干）：原片嘴部的唇沟法线和反光整块抹平，再由 mouthSlit 重新描一道缝。两道叠着会成一条白痕
mouthHeal [x, z, rx, rz]（躯干）：椭圆里的颜色由四周补平。原片张着或下撇的嘴连着唇沟阴影，先抹掉才好重描
hueCap [x0, 绿红比]（躯干）：x0 以前的橙皮绿得过头（原片里礁石的反光），绿红比压到这个值附近；白带和黑边不动
backRim [宽（体长）, 前端 x, 压暗几成（可省）]（躯干）：侧照的背缘混进了背景或逆光，整圈发白发灰。背中线两侧这么宽的一条，按体侧更靠里的那一条镜像过来；背色本来就比体侧深，顶灯下不压暗会镶一道亮边"""
import numpy as np
from common import gauss, morph

sm = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a+1e-12), 0, 1))


def opened(m, r):
    """开运算：容不下半径 r 的小块去掉。图块边上补零，照片左右边界留下的直角也算小块"""
    r = int(round(r)); q = np.pad(m>0.5, r+2); q = gauss(morph(morph(q, r, False), r).astype(float), max(r*0.3, 1))          # 八角形的核，抹圆再取中线
    return np.clip((q-0.5)*r*0.5+0.5, 0, 1)[r+2:-r-2, r+2:-r-2]


def face(C, rgb, pos, ppl):
    if 'mouthHeal' in C:
        x, z, rx, rz = C['mouthHeal']; q = np.hypot((pos[..., 0]-x)/rx, (pos[..., 2]-z)/rz); w = sm(0.95, 1.05, q); out = 0*rgb; left = np.ones(q.shape)
        for s in (0.006, 0.014, 0.034, 0.08):          # 近处的先用，够不着再往远处取
            n = gauss(w, s*ppl); t = left*sm(0.02, 0.2, n); out += np.stack([gauss(rgb[..., i]*w, s*ppl) for i in range(3)], -1)/np.maximum(n, 1e-4)[..., None]*t[..., None]; left = left-t
        out += rgb*left[..., None]; m = sm(1.1, 0.9, q)[..., None]; rgb = rgb*(1-m)+np.stack([gauss(out[..., i], 0.004*ppl) for i in range(3)], -1)*m
    if 'hueCap' in C:
        x0, top = C['hueCap']; r, g, b = np.moveaxis(rgb, 2, 0); k = g/np.maximum(r, 1e-3); m = sm(x0, x0+0.04, pos[..., 0])*sm(0.45, 0.25, b/np.maximum(r, 1e-3))*sm(0.04, 0.12, r)
        over = np.maximum(k-0.8*top, 0); rgb = rgb.copy(); rgb[..., 1] = g+(r*(np.minimum(k, 0.8*top)+0.4*top*np.tanh(over/(0.4*top)))-g)*m
    return rgb


def back_rim(C, rgb, guan, pos, N, ppl):
    if 'backRim' not in C: return rgb, guan
    w, x1, dark = np.r_[C['backRim'], 0][:3]; h, n = rgb.shape[:2]; top = pos[..., 2].argmax(0); top = np.round(gauss(top[None].repeat(3, 0).astype(float), 12)[1]).astype(int); row = np.arange(h)[:, None]
    arc = np.cumsum(np.linalg.norm(np.diff(pos, axis=0, prepend=pos[:1]), axis=-1), 0); col = np.arange(n)[None]; off = arc-arc[top, col]; far = np.abs(off); want = arc[top, col]+np.sign(off+1e-9)*(2*w-np.minimum(far, w))
    near = far<w; src = np.zeros((h, n), int)
    for j in range(n): src[:, j] = np.clip(np.searchsorted(arc[:, j], want[:, j]), 0, h-1)
    m = np.where(near, sm(w, w*0.7, far), 0)*sm(x1+0.04, x1, pos[..., 0]); q = rgb[src, col]; g = guan[src, col]
    rgb = rgb*(1-m[..., None])+q*m[..., None]; up = dark*sm(0.10, 0.60, N[..., 2])*sm(x1+0.10, x1, pos[..., 0])
    return rgb*(1-up)[..., None], (guan*(1-m)+g*m)*(1-up)


def tip_matte(C, guan, rough, nrm, pos):
    if 'tipMatte' in C: m = sm(C['tipMatte'], C['tipMatte']+0.008, pos[..., 0]); guan, rough = guan*(1-m), rough+(0.85-rough)*m
    if 'mouthClean' in C:
        x, z, rx, rz = C['mouthClean']; m = sm(1.0, 0.6, np.hypot((pos[..., 0]-x)/rx, (pos[..., 2]-z)/rz)); guan, rough = guan*(1-m), rough+(0.6-rough)*m; nrm = nrm*(1-m[..., None])+np.array([0, 0, 1.])*m[..., None]
    return guan, rough, nrm


def finish(C, k, c, a, cov, thick, ppl, ok, z, tail):
    key = k.rstrip('LR')
    if key in C.get('finOpen', {}):
        r, z0 = np.r_[C['finOpen'][key], -9][:2]; cov = np.where(z>z0, np.minimum(cov, opened(cov, r*ppl)), cov)
    if tail is not None:
        d, flesh = tail['d'], tail['flesh']
        if key in C.get('finSrc', {}):
            r0, r1, a0, a1 = C['finSrc'][key]; far = max(np.quantile(d[ok & (cov>0.5)], 0.98), 1e-3); t = sm(0, 1, np.clip(d/far, 0, 1))
            w = (r0+(r1-r0)*t)*(1-flesh); c = c*(1-w[..., None])+tail['src']*w[..., None]; a = np.maximum(a, (a0+(a1-a0)*t)*(1-flesh))
        ray = tail['ray']
        if 'tailStain' in C:
            n, top = C['tailStain']; w = top*sm(n, 0, d-0.45*n*ray)*(1-flesh); c = c*(1-w[..., None])+tail['skin']*w[..., None]; a = a+(1-a)*w
        if 'tailThick' in C:
            n, top = C['tailThick']
            m = top*sm(n, 0, d-0.35*n*ray); thick = m+(1-m)*thick
    if key in C.get('finFeather', {}):
        r = C['finFeather'][key]*ppl; on = cov>0.5; n = np.maximum(gauss(on.astype(float), r), 1e-3); far = gauss(a*on, r)/n; pre = np.stack([gauss(c[..., i]*a*on, r) for i in range(3)], -1)/n[..., None]/np.maximum(far, 1e-3)[..., None]
        add = np.clip(far*0.95-a, 0, 1); w = add/np.maximum(a+add, 1e-3); c = c*(1-w[..., None])+pre*w[..., None]; a = a+add
    if key in C.get('finGain', {}): c = c*np.array(C['finGain'][key])
    if key in C.get('finThick', {}): m = C['finThick'][key]; thick = m+(1-m)*thick          # 往厚里压，鳍条与膜的起伏留着
    return c, a, cov, thick
