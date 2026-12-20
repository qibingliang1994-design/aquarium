/* 面板打开时给它让位：缸会被压住，就把整幅画面缩小、左移，收起后复原。只动投影的取景框，机位不变，压不到的缸什么都不做 */
import { Vector3 } from 'three/webgpu';
import { HD, HW, TH } from '../dims.js';

const GAP = 16, SMALLEST = 0.6, TIME = 0.35;
/** 缸在屏幕上占 [x0,x1]，可用宽度 free → 缩到几倍、缸的中心放到哪（像素）。放得下时返回 null @param {number} x0 @param {number} x1 @param {number} free */
export function fitBeside(x0, x1, free){
  if(x1<=free-GAP) return null; const k = Math.max(SMALLEST, Math.min(1, (free-2*GAP)/(x1-x0))); return { k, from:(x0+x1)/2, to:free-GAP-(x1-x0)*k/2 };
}
/** @param {{ camera:any }} o */
export function createDock({ camera }){
  let k = 0, aim = 0, size = '', free = () => innerWidth, fit = /** @type {ReturnType<typeof fitBeside>} */ (null); const v = new Vector3(), still = matchMedia('(prefers-reduced-motion:reduce)');
  function measure(){
    camera.clearViewOffset(); camera.updateMatrixWorld(); let x0 = Infinity, x1 = -Infinity; for(let i=0;i<8;i++){ const x = (v.set(i&1 ? HW : -HW, i&2 ? TH : 0, i&4 ? HD : -HD).project(camera).x+1)/2*innerWidth; x0 = Math.min(x0,x); x1 = Math.max(x1,x); }
    fit = fitBeside(x0, x1, free()); size = `${innerWidth}×${innerHeight}`;
  }
  return {
    /** @param {boolean} on @param {()=>number} [left] 面板左缘的像素位置 */
    toggle(on, left){ if(on){ if(left) free = left; measure(); } aim = on && fit ? 1 : 0; },
    update(dt){
      if(k===0 && aim===0) return; const stale = size!==`${innerWidth}×${innerHeight}`; if(k===aim && !stale) return; if(stale) measure(); if(!fit){ k = aim = 0; camera.clearViewOffset(); return; }
      k = still.matches ? aim : aim>k ? Math.min(aim, k+dt/TIME) : Math.max(aim, k-dt/TIME); if(k===0){ camera.clearViewOffset(); return; }
      const e = k*k*(3-2*k), s = 1+(fit.k-1)*e, to = fit.from+(fit.to-fit.from)*e; camera.setViewOffset(innerWidth, innerHeight, fit.from-to/s, innerHeight/2*(1-1/s), innerWidth/s, innerHeight/s);
    },
  };
}
