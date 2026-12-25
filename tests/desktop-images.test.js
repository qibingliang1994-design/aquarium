import { describe, it, expect, vi } from 'vitest';
import { Group, InstancedMesh, Mesh, BoxGeometry, MeshBasicMaterial, PerspectiveCamera, Matrix4, Vector3, WebGPUCoordinateSystem } from 'three/webgpu';
import { createImages, MAX_IMAGES } from '../desktop/src/images.js';
import { activeImages, boxEnters, entryPane, imageRects, mirrorsAt, warpPoint } from '../desktop/src/optics.js';
import { HD, HW, HX, HZ, WY } from '../desktop/src/dims.js';

const rig = (pos, pair=true) => {
  const g = new Group(); for(const n of ['bed','rockHi','rockLo','pebble']){ const m = new Mesh(new BoxGeometry(0.4,0.4,0.4), new MeshBasicMaterial()); m.position.set(0,0.5,0); m.updateMatrix(); m.name = n; g.add(m); }
  const [hi, lo] = ['rockHi','rockLo'].map(n=>/** @type {any} */ (g.children.find(o=>o.name===n))); if(pair) hi.fine = lo.fine = hi;
  const cam = new PerspectiveCamera(40,16/9,0.05,40); cam.coordinateSystem = WebGPUCoordinateSystem; cam.position.set(...pos); cam.lookAt(0,0.8,0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  return { im:createImages(g), imgs:activeImages(pos), pos, vp:new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorld.clone().invert()) };
};
describe('桌面端折射像代理', () => {
  it('实例代理直接共用原矩阵，不重复填充单位矩阵', () => {
    const source = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 100);
    const init = vi.spyOn(InstancedMesh.prototype, 'setMatrixAt');
    const images = createImages(new Group().add(source));
    expect(init.mock.calls.length).toBe(0);
    for(const { items:[{c}] } of images.slots){
      expect(c.count).toBe(source.count);
      expect(c.instanceMatrix).toBe(source.instanceMatrix);
    }
  });
  it('每个可见代理都带着正确的入射面与镜像面（漏写会让整张像错位或消失）', () => {
    for(const pos of [[0,1.1,9],[5.4,4.3,5.6],[0.5,0.6,0.5]]){
      const { im, imgs, vp } = rig(pos); im.update(imgs, pos, vp, 2000); expect(imgs.length).toBeLessThanOrEqual(MAX_IMAGES);
      imgs.forEach(([p,m],k)=>{ expect([im.slots[k].pane, im.slots[k].mirror]).toEqual([p,m]); });
      im.slots.slice(imgs.length).forEach(s=>expect(s.items.every(x=>!x.c.visible)).toBe(true));
    }
  });
  it('直视用原始扫描网格，镜像用减面版', () => {
    const { im, imgs, pos, vp } = rig([0,1.1,9]); im.update(imgs, pos, vp, 9000); const vis = k => im.slots[k].items.filter(x=>x.c.visible).map(x=>x.c.name);
    expect(vis(0)).toContain('rockHi'); expect(vis(0)).not.toContain('rockLo'); expect(vis(1)).not.toContain('rockHi');
  });
  it('按玻璃面剔除不漏：盒里任一点从某面看得到，这个盒就不会在那面被剔掉；斜看时每面确实能剔掉一部分', () => {
    let k = 0; const rnd = () => (k++*0.7548776662)%1*0.5+(k*0.5698402910)%1*0.5, U = (a,b) => a+(b-a)*rnd();
    for(const cam of [[0,1.15,9],[5.4,4.3,5.6],[-5,1.2,4],[0.9,1.98,3.4],[0,4.5,3],[2.6,2.3,1.6]]) for(const pane of new Set(activeImages(cam).map(v=>v[0]))) if(pane){
      let kept = 0, seen = 0; const N = 400;
      for(let n=0;n<N;n++){
        const c = [U(-HX,HX),U(0,WY),U(-HZ,HZ)], h = [U(0,0.6),U(0,0.3),U(0,0.4)], lim = [HX,WY,HZ], lo = c.map((v,i)=>Math.max(v-h[i], i===1 ? 0 : -lim[i])), hi = c.map((v,i)=>Math.min(v+h[i], lim[i])), keep = boxEnters(lo, hi, cam, pane); if(keep) kept++;
        let vis = false; for(let q=0;q<40 && !vis;q++){ const W = warpPoint(lo.map((v,i)=>q<8 ? (q>>i&1 ? hi[i] : v) : U(v,hi[i])), cam, pane), d = W.map((v,i)=>v-cam[i]), l = Math.hypot(...d); vis = entryPane(cam, d.map(v=>v/l))===pane; }
        if(vis){ seen++; expect(keep, `${cam} 面 ${pane} 漏了 ${lo} ~ ${hi}`).toBe(true); }
      }
      expect(kept).toBeLessThanOrEqual(seen+N*0.08); if(cam[0]===5.4 && pane!==1) expect(kept).toBeLessThan(N*0.85);          // 这个机位的正面本来就看得到九成
    }
  });
  it('直视的石头细、粗两版恰好画一个：近处细、远处粗', () => {
    const names = px => { const { im, imgs, pos, vp } = rig([0,1.1,9]); im.update(imgs, pos, vp, px); return im.slots[0].items.filter(x=>x.c.visible && /^rock/.test(x.c.name)).map(x=>x.c.name); };
    expect(names(9000)).toEqual(['rockHi']); expect(names(900)).toEqual(['rockLo']);
    // 没配对的（珊瑚、摆件）直视永远画细模
    const { im, imgs, pos, vp } = rig([0,1.1,9], false); im.update(imgs, pos, vp, 900); expect(im.slots[0].items.filter(x=>x.c.visible && /^rock/.test(x.c.name)).map(x=>x.c.name)).toEqual(['rockHi']);
  });
  it('裁剪框不漏像素：任一条屏幕射线看到的像，都落在那张像的矩形里', () => {
    for(const pos of [[0,1.15,9],[5.4,4.3,5.6],[-5,1.2,4],[0.9,1.98,3.4],[0,4.5,3],[2.6,2.3,1.6]]){
      const { imgs, vp } = rig(pos), inv = vp.clone().invert(), R = imageRects(imgs, pos, vp.elements); let hits = 0, small = 0;
      for(let k=0;k<6000;k++){
        const x = (k*0.754877)%1*2-1, y = (k*0.569840)%1*2-1, d = new Vector3(x,y,0.5).applyMatrix4(inv).sub(new Vector3(...pos)).normalize().toArray(), pane = entryPane(pos, d); if(pane<1 || pane>4) continue;
        const [ax,s,pl] = { 1:[2,1,HD], 2:[0,1,HW], 3:[0,-1,HW], 4:[1,1,WY] }[pane], t = (s*pl-pos[ax])/d[ax], E = pos.map((v,i)=>v+d[i]*t);
        for(const m of mirrorsAt(E, pos, pane)){ const n = imgs.findIndex(v=>v[0]===pane && v[1]===m); if(n<0) continue; hits++; const r = R[n]; if(r) expect(x>=r[0] && x<=r[2] && y>=r[1] && y<=r[3], `${pos} 像 ${pane}/${m} 漏了 ${x},${y}`).toBe(true); }
      }
      R.forEach(r=>{ if(r && (r[2]-r[0])*(r[3]-r[1])<2) small++; }); expect(hits).toBeGreaterThan(500); expect(small).toBeGreaterThan(1);
    }
  });
});
