import { describe, expect, it } from "vitest";
import { computeDisplaySize } from "../src/display";

describe("town canvas display size", () => {
  it("uses 4x when the window can fit the maximum integer scale", () => {
    // 1440×900 的窗口足以放下 4 倍画布（1280×720），应取上限 4 倍。
    expect(computeDisplaySize(1440, 900)).toEqual({ width: 1280, height: 720, scale: 4 });
    // 窗口再大也不超过 4 倍。
    expect(computeDisplaySize(2560, 1440)).toEqual({ width: 1280, height: 720, scale: 4 });
  });

  it("steps down to the largest integer scale that still fits", () => {
    // 800×500 放不下 3 倍（960×540），最多只能到 2 倍。
    expect(computeDisplaySize(800, 500)).toEqual({ width: 640, height: 360, scale: 2 });
    // 400×220 放不下 2 倍（640×360），只能取 1 倍。
    expect(computeDisplaySize(400, 220)).toEqual({ width: 320, height: 180, scale: 1 });
  });

  it("only scales proportionally below 1x when even 1x does not fit", () => {
    // 160×90 连 1 倍都放不下，按两轴中更紧的比例等比缩到一半。
    expect(computeDisplaySize(160, 90)).toEqual({ width: 160, height: 90, scale: 0.5 });
    // 200×100 高度更紧：按 100/180 缩放后宽度向下取整为 177，保证不裁切。
    const size = computeDisplaySize(200, 100);
    expect(size.width).toBeLessThanOrEqual(200);
    expect(size.height).toBeLessThanOrEqual(100);
    expect(size.scale).toBeCloseTo(100 / 180, 10);
    expect(size.width).toBe(177);
    expect(size.height).toBe(100);
  });
});
