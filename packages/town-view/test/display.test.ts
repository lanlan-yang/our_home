import { describe, expect, it } from "vitest";
import { computeAdaptiveView } from "../src/display";

describe("adaptive fullscreen view", () => {
  it("fills a 1440x900 window with a 480x300 logical view at 3x", () => {
    // 1440/480 = 3、900/270 = 3.33，取最近整数倍 3；逻辑分辨率 = ceil(窗口/3)。
    expect(computeAdaptiveView(1440, 900)).toEqual({
      logicalWidth: 480,
      logicalHeight: 300,
      scale: 3,
      cssWidth: 1440,
      cssHeight: 900,
    });
  });

  it("keeps the 480x270 base view at 4x on a 1920x1080 screen", () => {
    // 1920×1080 正好是基准视野 480×270 的 4 倍，逻辑与 CSS 尺寸都严丝合缝。
    expect(computeAdaptiveView(1920, 1080)).toEqual({
      logicalWidth: 480,
      logicalHeight: 270,
      scale: 4,
      cssWidth: 1920,
      cssHeight: 1080,
    });
  });

  it("shows more world at 5x on a 2560x1440 screen", () => {
    // 2560/480 = 5.33，取最近整数 5；逻辑视野扩到 512×288，窗口越大看到的地图越多。
    expect(computeAdaptiveView(2560, 1440)).toEqual({
      logicalWidth: 512,
      logicalHeight: 288,
      scale: 5,
      cssWidth: 2560,
      cssHeight: 1440,
    });
  });

  it("rounds to the nearest scale and lets the canvas overflow by less than one scale pixel", () => {
    // 1366/480 = 2.846、768/270 = 2.844，四舍五入到 3 倍；逻辑 456×256，CSS 1368×768 只多出 2 像素。
    expect(computeAdaptiveView(1366, 768)).toEqual({
      logicalWidth: 456,
      logicalHeight: 256,
      scale: 3,
      cssWidth: 1368,
      cssHeight: 768,
    });
    // 800/480 = 1.67 取 2 倍，逻辑 400×250 正好铺满 800×500。
    expect(computeAdaptiveView(800, 500)).toEqual({
      logicalWidth: 400,
      logicalHeight: 250,
      scale: 2,
      cssWidth: 800,
      cssHeight: 500,
    });
  });

  it("falls back to 1x when the window is smaller than the base view", () => {
    // 320×180 比基准视野小，倍率固定 1，逻辑分辨率等于窗口像素。
    expect(computeAdaptiveView(320, 180)).toEqual({
      logicalWidth: 320,
      logicalHeight: 180,
      scale: 1,
      cssWidth: 320,
      cssHeight: 180,
    });
  });

  it("caps the pixel scale at 6 on very large screens", () => {
    // 4000/480 = 8.33 本应取 8，但上限 6，防止超大屏上游戏像素粗到失真。
    const view = computeAdaptiveView(4000, 3000);
    expect(view.scale).toBe(6);
    expect(view.logicalWidth).toBe(667);
    expect(view.logicalHeight).toBe(500);
    expect(view.cssWidth).toBe(4002);
    expect(view.cssHeight).toBe(3000);
  });

  it("never returns zero dimensions for degenerate window sizes", () => {
    // 0 或负尺寸按 1 像素兜底，避免后续除零或建出空画布。
    const view = computeAdaptiveView(0, -10);
    expect(view.logicalWidth).toBeGreaterThanOrEqual(1);
    expect(view.logicalHeight).toBeGreaterThanOrEqual(1);
    expect(view.scale).toBe(1);
  });
});
