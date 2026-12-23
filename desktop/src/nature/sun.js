/* ================================================================
 * 太阳：用一盏极远、窄视角的灯代替，阴影图、焦散、GI 都沿用缸灯那一套
 * 灯正对下方看，视锥斜切到太阳那一侧，深度图上的一格在各个深度大小一致。水上水下共用水里的方向：影子和焦散主要落在水底，
 * 岸上的影子因此比真实的短一点，看不出来；水面反光用空气里的真方向
 * ================================================================ */
import { HD, HW, IOR, VOLUME, WY } from '../dims.js';

/** 离天顶的角度、方位（从 +x 转向 +z，度）：从左侧偏后来，草叶逆光透亮，影子朝镜头这边落 */
const ZENITH = 42, AZIMUTH = 200;
const rad = Math.PI/180, toward = zen => [Math.sin(zen)*Math.cos(AZIMUTH*rad), Math.cos(zen), Math.sin(zen)*Math.sin(AZIMUTH*rad)];
/** 指向太阳的单位向量：空气里、水里 */
export const SUN_AIR = toward(ZENITH*rad), SUN_WATER = toward(Math.asin(Math.sin(ZENITH*rad)/IOR));
/** 灯离水底多高；深度图要盖住水体外多宽的一圈岸（投影到水底的那一层） */
const H = 32, SHORE = 2.8, half = Math.max(HW,HD)+SHORE;
export const SUN = {
  pos:[SUN_WATER[0]/SUN_WATER[1]*H, 1+H, SUN_WATER[2]/SUN_WATER[1]*H],
  /** 视锥半角正切，视线中心的斜率 */
  tan:half/H, lean:[-SUN_WATER[0]/SUN_WATER[1], -SUN_WATER[2]/SUN_WATER[1]],
  near:H-(VOLUME.tall ?? 4.5), far:H+1.4,
  /** 水平面上的照度系数，与缸灯照到水底中部的那一档相同，曝光不用另调 */
  k:0.145,
  /** 半影：太阳张角 0.53°，再算上薄云散开的一圈 */
  disc:0.013*H, top:WY+0.5,
};
