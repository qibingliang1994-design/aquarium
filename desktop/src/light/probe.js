/* 测光探头：点一下缸里，读出那一点朝上的照度。和画面同一份灯、阴影、间接光，所以读数跟着画面走。
 * 一次计算只算一个点（16 个取样，相当于直径约 1.5 cm 的感光片），每秒最多几次，不占每帧的时间 */
import { Raycaster, Vector3 } from 'three/webgpu';
import { instancedArray, texture, uniform, wgslFn } from 'three/tsl';
import { HX, HZ, WY } from '../dims.js';
import { giCode } from '../gi.js';
import { onBed, waterRay } from '../pick.js';

const readFn = wgslFn(/* wgsl */`fn probeRead( O: ptr<storage, array<vec4<f32>>, read_write>, sh: ptr<storage, array<vec4<f32>>, read_write>, P: vec3f, R: f32, P0: vec3f, P1: vec3f, P2: vec3f, M0: mat4x4f, M1: mat4x4f, M2: mat4x4f, T0: texture_depth_2d, T1: texture_depth_2d, T2: texture_depth_2d, K: vec3f, lampCol: vec3f ) -> void {
  let N = vec3f( 0.0, 1.0, 0.0 ); var E = vec3f( 0.0 );
  for( var i = 0; i < 16; i++ ){
    let a = f32( i ) * 2.39996323; let Q = P + vec3f( cos( a ), 0.0, sin( a ) ) * R * sqrt( ( f32( i ) + 0.5 ) / 16.0 );
    let q0 = lampGeom( Q, P0 ); let q1 = lampGeom( Q, P1 ); let q2 = lampGeom( Q, P2 );
    E += K.x * q0.w * q0.y * shadow1( Q, N, M0, T0 ) * exp( - SIG * distance( Q, surfHit( Q, q0.xyz ) ) ) + K.y * q1.w * q1.y * shadow1( Q, N, M1, T1 ) * exp( - SIG * distance( Q, surfHit( Q, q1.xyz ) ) ) + K.z * q2.w * q2.y * shadow1( Q, N, M2, T2 ) * exp( - SIG * distance( Q, surfHit( Q, q2.xyz ) ) );
  }
  let D = E / 16.0 * lampCol; (*O)[ 0 ] = vec4f( D, 1.0 ); (*O)[ 1 ] = vec4f( giE( P, N, sh ), 1.0 );
}`, [giCode]);

/** @param {{ renderer:any, gi:any, lamps:any, tank:any, camera:any }} c */
export function createProbe({ renderer, gi, lamps, tank, camera }){
  const out = instancedArray(2, 'vec4'), P = uniform(new Vector3()), [l0,l1,l2] = lamps.lamps, T = lamps.lamps.map(l=>texture(l.rt.depthTexture));
  const job = readFn({ O:out, sh:gi.sh, P, R:uniform(0.03), P0:l0.pos, P1:l1.pos, P2:l2.pos, M0:l0.mat, M1:l1.mat, M2:l2.mat, T0:T[0], T1:T[1], T2:T[2], K:lamps.K, lampCol:lamps.light }).compute(1);
  const ray = new Raycaster(); ray.layers.enableAll(); let busy = false;
  return {
    /** 视线点到的石头、珊瑚或底床，往上抬一点放探头 @param {number[]} dir @returns {number[]|null} */
    aim(dir){
      const w = waterRay(camera.position.toArray(), dir); if(!w) return null; ray.set(new Vector3(...w.o), new Vector3(...w.d).normalize());
      const hit = ray.intersectObjects(tank.hard.list.filter(e=>e.def && e.hi).map(e=>e.hi), false).find(h=>h.point.y<WY), b = onBed(w, tank.bedY), o = new Vector3(...w.o), bed = b && new Vector3(b[0], tank.bedY(b[0], b[1]), b[1]);
      const p = hit && (!bed || hit.point.distanceTo(o)<bed.distanceTo(o)) ? hit.point : bed; if(!p) return null;
      return [Math.max(-HX+0.04, Math.min(HX-0.04, p.x)), Math.min(p.y+0.02, WY-0.02), Math.max(-HZ+0.04, Math.min(HZ-0.04, p.z))];
    },
    /** 某点的照度，直射与间接分开（着色器单位，线性 RGB）。上一次还没读回来时返回 null @param {number[]} p */
    async read(p){
      if(busy) return null; busy = true;
      try { P.value.set(p[0], p[1], p[2]); renderer.compute(job); const a = new Float32Array(await renderer.getArrayBufferAsync(out.value)); return { direct:[a[0],a[1],a[2]], indirect:[a[4],a[5],a[6]] }; } finally { busy = false; }
    },
  };
}
