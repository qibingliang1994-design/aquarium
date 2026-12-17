"""wood_fallen：几何与 UV 用扫描原件（焊接后本来就是一整块），贴图按浸水沉木重新定色，补出 cavity 与高度。用法：python fallen.py"""
import numpy as np
from common import OUT, SRC, TEX, TMP, gauss, lin, load, lum, save, srgb, sstep, unit
from bake import gltf, normals, pushpull, spans, split
from field import vnoise

def main():
    z = np.load(TMP/'fallen.npz'); v, t, uv = z['v'], z['t'], z['uv']; n0 = str(z['src']); res, d = TEX, SRC/n0/'textures'; n = normals(v, t); D = OUT/'wood_fallen'
    alb, nor, arm = lin(load(d/f'{n0}_diff_4k.jpg')), load(d/f'{n0}_nor_gl_4k.jpg'), load(d/f'{n0}_arm_4k.jpg')
    # 顶点级亮度在网格上扩散成“大块明暗”，再插回纹素：跨 UV 岛也连续，白藓与焦黑就不会在接缝处断开
    q = uv*[1,-1]+[0,1]; c = np.clip((q*res).astype(int), 0, res-1); L4 = gauss(lum(alb), 6); s = np.zeros(len(v)); k = np.zeros(len(v)); np.add.at(s, t.ravel(), L4[c[...,1], c[...,0]].ravel()); np.add.at(k, t.ravel(), 1); s = s/np.maximum(k,1); e = np.concatenate([t[:,[0,1]], t[:,[1,2]], t[:,[2,0]]])
    for _ in range(160): a = np.zeros(len(v)); w = np.zeros(len(v)); np.add.at(a, e[:,0], s[e[:,1]]); np.add.at(a, e[:,1], s[e[:,0]]); np.add.at(w, e.ravel(), 1); s = .4*s+.6*a/np.maximum(w,1)
    base, P, mask = np.zeros((res,res), np.float32), np.zeros((res,res,3), np.float32), np.zeros((res,res), bool); Q = q*res
    for b in np.array_split(np.arange(len(t)), 40):
        Z = Q[b]; j, x, y = spans(Z, res); e1, e2 = Z[:,1]-Z[:,0], Z[:,2]-Z[:,0]; det = e1[:,0]*e2[:,1]-e1[:,1]*e2[:,0]; det = np.where(abs(det)<1e-9, 1e-9, det)[j]; dd = np.stack([x+.5,y+.5],1)-Z[j,0]; b1, b2 = (dd[:,0]*e2[j,1]-dd[:,1]*e2[j,0])/det, (dd[:,1]*e1[j,0]-dd[:,0]*e1[j,1])/det; m = (b1>=-.01)&(b2>=-.01)&(b1+b2<=1.01); j, x, y = j[m], x[m], y[m]; B = np.stack([1-b1-b2,b1,b2],1)[m]; T = t[b][j]
        base[y,x] = (s[T]*B).sum(1); P[y,x] = (v[T]*B[...,None]).sum(1); mask[y,x] = True
    p = P[mask]; L = np.maximum(lum(alb[mask]), 1e-4); B = np.maximum(base[mask], 1e-3); g = (B/np.median(B))**.30*np.clip(L/B, .10, 1.9)**.95; g = g/(1+.30*np.maximum(g-1.25, 0)); hue = np.clip(alb[mask]/L[:,None], .35, 2); kk = sstep(.3,1.3,g)[:,None]
    ton = (np.array([1.50,.90,.62])*(1-kk)+np.array([1.66,.86,.47])*kk)*.64+hue*np.array([1.26,.945,.66])*.36; ton /= lum(ton.astype(np.float32))[:,None]; w = vnoise(p[:,0]*19+p[:,2]*11, p[:,1]*19-p[:,2]*13, 5)*.6+vnoise(p[:,0]*63-p[:,2]*41, p[:,1]*61+p[:,2]*37, 6)*.4
    # 高度：原件没有位移图，用法线在图集上做频域积分（岛外坡度为 0），只留 ≤ 60 纹素的细节
    nz = np.maximum(nor[...,2]*2-1, .25); gx, gy = -(nor[...,0]*2-1)/nz*mask, (nor[...,1]*2-1)/nz*mask; ky, kx = 2*np.pi*np.fft.fftfreq(res)[:,None], 2*np.pi*np.fft.rfftfreq(res)[None]; k2 = kx**2+ky**2; dsp = np.fft.irfft2((-1j*kx*np.fft.rfft2(gx)-1j*ky*np.fft.rfft2(gy))/(k2+(2*np.pi/240)**2), (res,res)).astype(np.float32)
    h = dsp; W = mask.astype(np.float32); hp = sum((h-gauss(h*W, s_)/np.maximum(gauss(W, s_), 1e-3))*a for s_, a in ((2.5,1.),(11,.5))); cav = .5+.5*np.tanh(hp/(np.percentile(abs(hp[mask]), 90)+1e-6)); ao = arm[...,0]
    c = .070*g[:,None]*ton*(.80+.42*w)[:,None]*(.82+.36*cav[mask])[:,None]*(.62+.38*ao[mask])[:,None]; LL = np.maximum(lum(c.astype(np.float32)), 1e-5); c = np.clip(c*np.maximum(.031/LL, 1)[:,None], .008, .8); rgb = np.zeros((res,res,3), np.float32); rgb[mask] = c; rgb = pushpull(rgb, mask)
    save(srgb(rgb), D/'alb.jpg', 95); save(nor, D/'nor.jpg', 94); save(np.dstack([ao, np.clip(.30+.62*arm[...,1]+.10*(.5-cav), .25, .95), cav]), D/'orm.jpg', 91); lo, hi = np.percentile(dsp[mask], [.2,99.8]); save(np.clip((dsp-lo)/(hi-lo),0,1), D/'hgt.jpg', 92)
    gltf(D, 'wood_fallen', [('wood_fallen', *split(v, t, uv, n))]); lv, lt = z['lv'], z['lt']; gltf(D, 'wood_fallen_lod', [('wood_fallen', *split(lv, lt, z['luv'], normals(lv, lt)))]); np.savez(TMP/'mesh_wood_fallen.npz', n=1, v0=v, t0=t, uv0=uv)
    print(f'wood_fallen {len(t)} 面，UV 占用 {mask.mean():.2f}，反照率均值 {c.mean(0).round(3)}，尺寸 {np.ptp(v,0).round(3)} m')
if __name__=='__main__': main()
