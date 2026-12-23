/**
 * 基础颜色类型与编码：程序化地面作画与烘焙共用，不依赖 ply2d。
 */

/** 8 位 RGB 三通道颜色；写入像素时 alpha 固定为不透明。 */
export interface RgbColor {
  /** 红通道 0–255。 */
  r: number;
  /** 绿通道 0–255。 */
  g: number;
  /** 蓝通道 0–255。 */
  b: number;
}

/** 把 RGB 压成 24 位整数键，便于按颜色去重与统计。 */
export function rgbKey(r: number, g: number, b: number): number {
  return (r << 16) | (g << 8) | b;
}
