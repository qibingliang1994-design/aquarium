/* ================================================================
 * 尺寸与光学常量。场景沿用现有 TANK（src/scene/tank-dims.js）：
 * 1 单位 = 0.26 m → 缸外尺寸约 120 × 57 × 47 cm（常见 120 缸），规格里的 cm / mm 阈值都按它换算
 * ================================================================ */
import { TANK } from '../../src/scene/tank-dims.js';

export const UNIT_M = 0.26;
export const cm = v => v/100/UNIT_M;                      // 厘米 → 场景单位
export const HW = TANK.W/2, HD = TANK.D/2, WY = TANK.waterY, TH = TANK.H, GLASS = TANK.glass;
export const HX = HW-GLASS, HZ = HD-GLASS;                // 玻璃内壁
export const IOR = 1.333;
export const FLOOR_Y = -2.55, WALL_Z = -1.35, SKIRT = 0.34;             // 柜高约 66 cm；缸背离墙约 12 cm；踢脚线高约 9 cm
/** 入射面 / 镜像面编号（G-buffer 里存的就是它） */
export const PANE = { AIR:0, FRONT:1, RIGHT:2, LEFT:3, TOP:4, INSIDE:5 };
export const MIRROR = { NONE:0, TOP:1, RIGHT:2, LEFT:3, TOP_RIGHT:4, TOP_LEFT:5 };
