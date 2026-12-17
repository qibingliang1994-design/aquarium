import { describe, it, expect } from 'vitest';
import { Group, Mesh, BoxGeometry, MeshBasicMaterial, PerspectiveCamera, Matrix4, Vector3, WebGPUCoordinateSystem } from 'three/webgpu';
import { createImages, MAX_IMAGES } from '../desktop/src/images.js';
import { activeImages, entryPane, imageRects, mirrorsAt } from '../desktop/src/optics.js';
import { HD, HW, WY } from '../desktop/src/dims.js';

const rig = pos => {
  const g = new Group(); for(const n of ['bed','rockHi','rockLo','pebble']){ const m = new Mesh(new BoxGeometry(0.4,0.4,0.4), new MeshBasicMaterial()); m.position.set(0,0.5,0); m.updateMatrix(); m.name = n; g.add(m); }
  const cam = new PerspectiveCamera(40,16/9,0.05,40); cam.coordinateSystem = WebGPUCoordinateSystem; cam.position.set(...pos); cam.lookAt(0,0.8,0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  return { im:createImages(g), imgs:activeImages(pos), pos, vp:new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorld.clone().invert()) };
};
describe('桌面端折射像代理', () => {
  it('每个可见代理都带着正确的入射面与镜像面（漏写会让整张像错位或消失）', () => {
    for(const pos of [[0,1.1,9],[5.4,4.3,5.6],[0.5,0.6,0.5]]){
      const { im, imgs, vp } = rig(pos); im.update(imgs, pos, vp, 2000); expect(imgs.length).toBeLessThanOrEqual(MAX_IMAGES);
      imgs.forEach(([p,m],k)=>{ expect([im.slots[k].pane, im.slots[k].mirror]).toEqual([p,m]); });
      im.slots.slice(imgs.length).forEach(s=>expect(s.items.every(x=>!x.c.visible)).toBe(true));
    }
  });
  it('直视用原始扫描网格，镜像用减面版', () => {
    const { im, imgs, pos, vp } = rig([0,1.1,9]); im.update(imgs, pos, vp, 2000); const vis = k => im.slots[k].items.filter(x=>x.c.visible).map(x=>x.c.name);
    expect(vis(0)).toContain('rockHi'); expect(vis(0)).not.toContain('rockLo'); expect(vis(1)).not.toContain('rockHi');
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
