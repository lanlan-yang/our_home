import { DISPLAY_SCALE, LOGICAL_HEIGHT, LOGICAL_WIDTH } from "./constants";

/** 画布在窗口里的显示尺寸：宽高都是整数像素，scale 是相对逻辑画布的倍数。 */
export interface TownDisplaySize {
  /** 画布显示宽度（CSS 像素）。 */
  width: number;
  /** 画布显示高度（CSS 像素）。 */
  height: number;
  /** 实际使用的缩放倍数；正常是 1–4 的整数，窗口太小时才小于 1。 */
  scale: number;
}

/**
 * 按窗口大小挑画布的显示尺寸：优先用不超过 4 倍的整数倍保证像素锐利；
 * 窗口连某个整数倍都放不下时逐档降低；连 1 倍都放不下才退回等比缩小，避免画面被裁切。
 */
export function computeDisplaySize(windowWidth: number, windowHeight: number): TownDisplaySize {
  // 横向、纵向各自能容纳的最大整数倍（向下取整）。
  const fitW = Math.floor(windowWidth / LOGICAL_WIDTH);
  const fitH = Math.floor(windowHeight / LOGICAL_HEIGHT);
  // 取两轴与上限 4 倍中最小的整数倍。
  const integerScale = Math.min(DISPLAY_SCALE, fitW, fitH);
  // 1 倍及以上直接用整数倍；连 1 倍都放不下时按两轴中更紧的比例等比缩小。
  const scale =
    integerScale >= 1
      ? integerScale
      : Math.min(windowWidth / LOGICAL_WIDTH, windowHeight / LOGICAL_HEIGHT);
  // 宽高向下取整，保证等比缩小时也不超出窗口。
  return {
    width: Math.floor(LOGICAL_WIDTH * scale),
    height: Math.floor(LOGICAL_HEIGHT * scale),
    scale,
  };
}
