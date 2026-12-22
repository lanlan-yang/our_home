/**
 * 全屏自适应视野：以 480×270 为基准视野，按窗口大小选整数像素倍率，
 * 逻辑分辨率随窗口尺寸变化（窗口越大看到的世界越多），画布始终铺满视口。
 */

/** 基准视野宽：比固定 320×180 更高更广，作为选整数缩放倍率的参照。 */
export const TARGET_VIEW_WIDTH = 480;
/** 基准视野高。 */
export const TARGET_VIEW_HEIGHT = 270;
/** 整数像素倍率上限，避免超大屏上游戏像素粗到失真。 */
const MAX_PIXEL_SCALE = 6;

/** 自适应视图尺寸：逻辑分辨率决定取景范围，scale 是每个逻辑像素占的 CSS 像素数。 */
export interface TownAdaptiveView {
  /** 逻辑画布宽（关卡像素）。 */
  logicalWidth: number;
  /** 逻辑画布高（关卡像素）。 */
  logicalHeight: number;
  /** 整数 CSS 像素倍率（1–6）。 */
  scale: number;
  /** 画布 CSS 宽度 = 逻辑宽 × scale。 */
  cssWidth: number;
  /** 画布 CSS 高度 = 逻辑高 × scale。 */
  cssHeight: number;
}

/**
 * 按窗口大小算自适应视图：
 * 1. 以 480×270 为基准，求窗口最多能放下几个完整基准视野，取最近整数作 CSS 像素倍率；
 * 2. 逻辑分辨率 = ceil(窗口 / 倍率)，保证整数像素放大后正好铺满视口；
 * 3. 窗口比基准视野还小时倍率固定 1，逻辑分辨率直接等于窗口像素。
 */
export function computeAdaptiveView(windowWidth: number, windowHeight: number): TownAdaptiveView {
  // 防御 0 或负尺寸，至少保留 1 像素，避免后续除零。
  const safeWidth = Math.max(1, Math.floor(windowWidth));
  const safeHeight = Math.max(1, Math.floor(windowHeight));
  // 相对基准视野的整数倍目标：四舍五入取最近档，让常见桌面窗口落在 3–5 倍。
  const idealScale = Math.min(safeWidth / TARGET_VIEW_WIDTH, safeHeight / TARGET_VIEW_HEIGHT);
  const scale = Math.max(1, Math.min(MAX_PIXEL_SCALE, Math.round(idealScale)));
  // 逻辑画布向上取整，再放大 scale 倍时会刚好盖满视口（最多溢出不到 scale 像素，由容器居中裁掉）。
  const logicalWidth = Math.ceil(safeWidth / scale);
  const logicalHeight = Math.ceil(safeHeight / scale);
  return {
    logicalWidth,
    logicalHeight,
    scale,
    cssWidth: logicalWidth * scale,
    cssHeight: logicalHeight * scale,
  };
}
