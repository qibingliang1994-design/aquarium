"""烘焙中间量 → 运行时贴图 alb / nor / orm / hgt / flu（通道约定见 ../../CONTRACTS.md 与 manifest.json）。
所有颜色变化只由扫描量驱动：岛内泊松高度（微孔）、网格多尺度外凸量、曝光度、肉厚、原件自身的明暗冷暖斑。
用法：python compose.py <名...>；--prev 另存 1K 掩膜预览到 .tmp/corals/mask/"""
import os, sys, json, pathlib
import numpy as np
from maps import *
HERE = pathlib.Path(__file__).resolve().parent; ROOT = HERE.parent.parent; WORK = ROOT/'.assets-src'/'corals'/'work'; OUT = ROOT/'public'/'assets'/'models'
MAN = json.load(open(HERE/'manifest.json', encoding='utf8'))['assets']; STY = json.load(open(HERE/'styles.json', encoding='utf8'))

def load(name):
    meta = json.load(open(WORK/f'{name}.json')); g = lambda k: np.load(WORK/f'{name}.{k}.npy'); isl = g('isl'); hit = g('hit')&(isl>0); half = hit[0::2,0::2]|hit[1::2,1::2]|hit[0::2,1::2]|hit[1::2,0::2]; d = {}
    for k in ('nor','alb','pol','rel','var','pos','wn','occ'):
        if k=='pol' and not MAN[name].get('polyps'): continue
        x = np.nan_to_num(g(k).astype(np.float32)); d[k] = fill(x, hit) if len(x)==len(hit) else up2(fill(x, half))
    n = d['nor']*2-1; n[...,2] = np.maximum(n[...,2],0.22); n /= np.linalg.norm(n,axis=-1,keepdims=True); d['n'] = n      # 触手背面、缝底会烘出背向法线，压回朝外
    for k in ('rel','var','wn'): d[k] = d[k]*2-1
    return meta, d, isl, hit

def fields(name, meta, d, isl, hit):
    """扫描量 → 归一化场。h：微孔高度 [-1,1]；r1/r2：杯尺度、枝尺度外凸；sky：开阔度；up：朝上；flesh：肉厚；det：原件明暗细节"""
    a = MAN[name]; ell = float(np.clip(0.7*a['polyp']/meta['texel'], 6, 48)); cache = WORK/f'{name}.h.npy'
    if cache.exists() and cache.stat().st_mtime>(WORK/f'{name}.json').stat().st_mtime: h = np.load(cache).astype(np.float32)
    else:
        h = poisson(d['n'], isl, ell); h -= np.median(h[hit]); h /= np.percentile(np.abs(h[hit][::7]),95)+1e-6; h = fill(np.clip(h,-1.6,1.6)/1.6, isl>0); np.save(cache, h.astype(np.float16))
    r = d['rel']; q = lambda x: np.clip(x/(np.percentile(np.abs(x[hit][::7]),96)+1e-6),-1,1)
    L = d['alb']@LUM; occ = d['occ']; L = np.log(np.maximum(L,0.004)/(0.25+0.75*occ[...,0])); lo, hi = np.percentile(L[hit][::7],[4,96]); det = np.clip((L-lo)/(hi-lo),0,1)
    z = d['pos'][...,2]*max(meta['dims'])/meta['dims'][2]
    return dict(h=h, r0=q(r[...,0]), r1=q(r[...,1]), r2=q(r[...,2]), sky=occ[...,0], cup=occ[...,1], thick=occ[...,2], up=d['wn'][...,2], det=det, v1=d['var'][...,0], v2=d['var'][...,1], warm=d['var'][...,2], z=z, ell=ell)

def coral(name, meta, d, f):
    s = STY[name]; C = {k: hexlin(v) for k,v in s.items() if isinstance(v,str)}; ridge = C.get('ridge', C['base'])
    pit = ss(0.05,0.75, -(0.62*f['h']+0.38*f['r0'])); crest = ss(0.1,0.85, 0.5*f['h']+0.35*f['r0']+0.25*f['r1'])            # 杯底（水螅体）/ 骨脊
    if 'pol' in d: pit = pit*s.get('pit_amt',0.35)                                                       # 有水螅体层的种，扫描凹处只是枝腋，不当口盘着色
    live = ss(0.16,0.5, f['sky']*0.75+0.25*f['up']+0.12*f['v2']+0.35*(f['z']-0.25)); foot = s.get('foot',0.16); live = live*ss(0.35,1.0,(f['z']+0.10*f['v2']+0.05*f['h'])/max(foot,1e-3)) if foot else live; tip = ss(*s.get('tip_at',[0.55,1.05]), f['r2']+0.15*f['v1']+0.10*(f['det']-0.5))*ss(0.3,0.75,f['sky'])*ss(0.22,0.45,f['z'])
    c = mix(C['base'], C['alt'], ss(-0.5,0.9,f['v2']*0.7+f['warm']*0.5)*0.7)
    c = mix(c, C['deep'], np.clip(1-ss(0.15,0.7,f['sky']),0,1)*0.75); c = mix(c, ridge*1.12, crest*0.45); c = mix(c, C['tip'], tip*s.get('tip_amt',0.85))
    c = mix(c, C['polyp'], pit*s.get('polyp_amt',0.8)*(1-0.55*tip))
    if 'pol' in d:                                                                                              # 水螅体：杯缘偏浅，口盘取水螅体色，触手半透明、梢端亮
        p = d['pol']; on, disc, ten = p[...,0], p[...,1], ss(0.2,0.5,p[...,2]); end = ss(0.75,0.98,p[...,2]); pit = np.clip(np.maximum(disc, ten*0.9),0,1)
        c = mix(c, mix(C['base'],C['tip'],0.35)*1.05, on*(1-pit)*0.35*(1-tip)); c = mix(c, C['polyp'], disc*0.75); c = mix(c, mix(C['polyp'],C['tip'],0.25+0.5*end)*1.12, ten*s.get('ten_amt',0.8))
    dead = mix(C['dead'], hexlin('#6d4257'), ss(-0.1,0.6,f['v2']+0.5*f['warm']+0.3*f['h'])*0.65)                # 老死基部：灰褐骨骼上爬珊瑚藻，落到活石上不突兀
    c = mix(c, dead*(0.55+0.75*f['det'])[...,None], (1-live)*0.88)
    c = c*(0.80+0.28*f['det']+0.10*f['h']+0.06*f['v1'])[...,None]
    flesh = np.clip(0.22+0.42*pit+0.30*ss(0.15,0.9,f['thick'])-0.22*crest-0.30*tip, 0.02, 1)*(0.25+0.75*live)
    rough = 0.60-0.16*flesh*live+0.10*crest+0.20*(1-live)+0.07*(0.5-f['det'])
    e = s['flu']; E = (pit*live*(1-0.4*tip))[...,None]*np.array(e['polyp'],np.float32)+(tip*live)[...,None]*np.array(e['tip'],np.float32)*(0.45+0.55*f['det'])[...,None]+(live*(0.5+0.5*f['det']))[...,None]*np.array(e['base'],np.float32)
    return c, rough, flesh, E, dict(pit=pit, crest=crest, live=live, tip=tip)

def soft(name, meta, d, f):
    """软体件：alb 这一路传的是建模标记。海葵 = (沿触手 0→1, 泡部色环, 单根随机)；皮革 = (半径 0→1, 上表面, 柄)"""
    s = STY[name]; C = {k: hexlin(v) for k,v in s.items() if isinstance(v,str)}; t, u, w = d['alb'][...,0], d['alb'][...,1], d['alb'][...,2]; fine = np.clip(f['warm']*0.5+f['h']*0.6,-1,1); deep = 1-ss(0.12,0.6,f['sky'])
    c = mix(C['base'], C['alt'], np.clip(0.5+0.6*f['v2']+0.25*f['v1'],0,1)*0.8); tip = pit = None
    if 'anemone' in name:
        stem = ss(0.02,0.10,t); c = mix(C['dead'], c, stem); c = mix(c, C['alt'], (w-0.5).clip(-0.4,0.4)+0.2*stem); ring = np.clip(u,0,1)*ss(0.3,0.8,0.5+0.5*f['v1']+0.3*w); tip = ss(0.80,0.97,t+0.03*f['v1']); c = mix(c, C['ridge'], ring*0.55); c = mix(c, C['tip'], tip*0.9); pit = ss(0.25,0.75,t)*(1-0.4*tip)
        flesh = np.clip(0.20+0.10*ring-0.06*tip+0.22*f['thick']+0.45*(1-stem),0.05,1); rough = 0.52+0.22*fine+0.10*f['v1']+0.12*(1-stem)-0.06*tip      # 触手是充水的薄壁管，透光强；体柱才是厚肉
        grain = ss(0.05,0.55,fine+0.25*f['v1'])*(1-0.75*tip)*stem; c = mix(c, C['deep']*1.05, grain*0.55); c = mix(c, C['ridge'], ss(0.35,0.8,-fine)*0.22*stem)      # 虫黄藻成簇：褐色细斑，斑间透出浅色体壁，不是一色橡胶
    else:
        top = ss(0.3,0.7,u)*(1-w); c = mix(c, C['ridge'], (1-top)*0.75); tip = ss(0.86,1.0,t)*(1-w); c = mix(c, C['tip'], tip*0.45); p = d['pol']; disc, ten = p[...,1], ss(0.2,0.5,p[...,2]); end = ss(0.6,0.98,p[...,2])
        c = mix(c, C['polyp'], np.clip(disc*0.6+ten*0.85,0,1)); c = mix(c, C['tip']*1.15, ten*end*0.6); pit = np.clip(disc+ten,0,1); flesh = np.clip(0.62+0.2*f['thick']-0.35*ten-0.1*fine,0.05,1); rough = 0.58+0.10*fine-0.10*ten
    c = mix(c, C['deep'], deep*0.6)*(0.94+0.14*fine+0.07*f['v1'])[...,None]; e = s['flu']; live = 0.35+0.65*ss(0.1,0.5,f['sky'])
    E = ((pit*live)[...,None]*np.array(e['polyp'],np.float32)+(tip*live)[...,None]*np.array(e['tip'],np.float32)+np.array(e['base'],np.float32)*live[...,None])*(0.75+0.35*fine)[...,None]
    return c, rough, flesh, E, dict(pit=pit, crest=u, live=live, tip=tip)

def rock(name, meta, d, f):
    """活石：保留扫描自身的明暗与孔洞，浸水压暗，再按朝向 / 开阔度 / 原件色斑长出珊瑚藻（粉紫）、褐绿藻膜，孔内偏暗有机质"""
    l = d['alb']; L = (l@LUM)[...,None]; c = (L+(l-L)*0.9)*np.array([0.36,0.32,0.26],np.float32); pit = ss(0.05,0.8,-(0.6*f['h']+0.4*f['r0'])); crest = ss(0.1,0.85,0.6*f['h']+0.4*f['r1'])
    cca = ss(0.10,0.62, 0.60*f['v2']+0.40*f['warm']+0.25*f['r2']+0.30*f['h']+0.25*f['v1']+0.30*(f['det']-0.5)-0.06); film = ss(-0.15,0.45, 0.45*f['up']-0.50*f['v2']+0.30*f['v1']+0.25*f['sky']-0.10)
    det = (0.40+0.80*f['det']+0.10*f['h'])[...,None]; w = np.clip(0.5+0.7*f['v1'],0,1); g = ss(0.1,0.8,-f['warm']+0.4*f['v1'])
    c = mix(c, mix(mix(hexlin('#5c4d33'), hexlin('#46552b'), g), hexlin('#7a6844'), w)*det, film*(1-0.5*cca)*0.80); c = mix(c, mix(hexlin('#4a2a40'), hexlin('#84506a'), w)*det, cca*0.78); spot = ss(0.25,0.7,0.6*f['v1']-0.5*f['v2']+0.5*f['up']+0.35*f['h']-0.2); c = mix(c, hexlin('#3f5a2a')*det, spot*(1-cca)*0.7); c = mix(c, hexlin('#3d3325')*det, pit*(0.35+0.45*(1-f['sky']))); c = c*(1+0.22*(crest-pit))[...,None]
    rough = 0.80-0.14*film-0.06*cca+0.08*pit+0.08*(0.5-f['det']); cav = np.clip(0.5+0.32*f['h']+0.22*f['r0'],0,1)
    E = (cca*ss(0.2,0.6,f['sky'])*(0.4+0.6*f['det']))[...,None]*np.array([0.10,0.025,0.01],np.float32)
    return c, rough, cav, E, dict(pit=pit, crest=cca, live=film, tip=cca)

def fringe_tile(name, c, n, rough, third, ao, h, E, hit):
    """图集右上角小格：伸展水螅体的颜色，竖向由柄到触手梢"""
    k = int(len(c)*0.030); t = np.linspace(1,0,k)[:,None].repeat(k,1).astype(np.float32); w = np.random.default_rng(1).normal(0,0.10,k).astype(np.float32); w = np.interp(np.arange(k),np.arange(0,k,6),w[::6][:len(range(0,k,6))]).astype(np.float32); s = STY[name]; C = lambda x: hexlin(s[x])
    t = np.clip((t-0.12)/0.76,0,1); g = mix(mix(C('base'),C('polyp'),0.6), C('polyp'), ss(0.2,0.55,t)); g = mix(g, C('tip')*1.1, ss(0.6,1,t)*0.75)*(1+w)[None,:,None]; R = (slice(0,k),slice(-k,None)); e = s['flu']
    c[R] = g; n[R] = (0,0,1); rough[R] = 0.46; third[R] = 0.30-0.18*t; ao[R] = 0.45+0.55*ss(0,0.5,t); h[R] = 0; E[R] = np.array(e['polyp'],np.float32)*(0.25+0.75*ss(0.4,1,t))[...,None]; hit[R] = True

def finish_maps(name, d, n, f, c, rough, third, E, hit):
    o = OUT/name; c = np.maximum(c,0); L = c@LUM; k = np.clip(L,0.024,0.72)/np.maximum(L,1e-4); c = np.clip(c*k[...,None],0.004,0.9)
    cup = f['cup'] if 'pol' not in d else mix(f['cup'], np.sqrt(np.clip(f['cup'],0,1)), d['pol'][...,0])          # 触手是透光组织，缝里不该死黑
    ao = np.clip(f['sky']**0.85*(0.55+0.45*cup)*(1-0.28*ss(0.1,1,-f['h'])),0.03,1)
    if MAN[name].get('fringe'): E = np.array(E); f['r0'] = np.array(f['r0']); fringe_tile(name, c, n, rough, third, ao, f['h'], E, hit)
    save(srgb(fill(c,hit)), o/'alb.jpg', 92); m = fill(n,hit); m /= np.maximum(np.linalg.norm(m,axis=-1,keepdims=True),1e-4); save(m*0.5+0.5, o/'nor.jpg', 93)
    save(np.dstack([fill(ao,hit), fill(np.clip(rough,0.18,0.97),hit), fill(third,hit)]), o/'orm.jpg', 90)
    save(fill(np.clip(0.5+0.30*f['h']+0.20*f['r0'],0,1),hit), o/'hgt.jpg', 91); save(srgb(fill(np.clip(E,0,1),hit)), o/'flu.jpg', 88)
    p = np.percentile((c@LUM)[hit],[1,50,99]); return f"albedo {p[0]:.3f}/{p[1]:.3f}/{p[2]:.3f} 粗糙 {rough[hit].mean():.2f}±{rough[hit].std():.3f} AO {ao[hit].mean():.2f} 第三通道 {third[hit].mean():.2f}±{third[hit].std():.2f}"

def build(name, prev=False):
    meta, d, isl, hit = load(name); f = fields(name, meta, d, isl, hit); role = MAN[name]['role']; c, rough, third, E, M = (rock if role=='rock' else soft if 'url' not in MAN[name] else coral)(name, meta, d, f); n = d['n']; k = STY.get(name,{}).get('soften',0)
    if k: n = n.copy(); n[...,:2] *= (1-k*np.clip(third*1.6,0,1))[...,None]; n /= np.linalg.norm(n,axis=-1,keepdims=True)      # 肉质填平隔片的尖锐细纹：肉越厚法线越平
    print('COMPOSE', name, f"{meta['size']}²", finish_maps(name, d, n, f, c, rough, third, E, hit), flush=True)
    if prev:
        k = max(1, meta['size']//1024); P = [0.5+0.5*f['h'], 0.5+0.5*f['r0'], 0.5+0.5*f['r1'], 0.5+0.5*f['r2'], f['sky'], f['det'], 0.5+0.5*f['v2'], M['pit'], M['crest'], M['live'], M['tip'], third]
        save(np.concatenate([np.concatenate([x[::k,::k] for x in P[i:i+4]],1) for i in range(0,12,4)],0), ROOT.parent/'.tmp'/'corals'/'mask'/f'{name}.jpg', 85)

if __name__=='__main__':
    want = [x for x in sys.argv[1:] if not x.startswith('--')]
    names = [n for n in MAN if (not want or n in want) and (WORK/f'{n}.json').exists()]; prev = '--prev' in sys.argv
    from concurrent.futures import ThreadPoolExecutor                                   # numpy 大数组运算会放开 GIL，线程即可并行；每件峰值约 6 GB 内存
    with ThreadPoolExecutor(int(os.environ.get('CORAL_JOBS', 4))) as ex: list(ex.map(build, names, [prev]*len(names)))
