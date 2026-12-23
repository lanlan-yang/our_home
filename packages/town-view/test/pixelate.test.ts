import type { RgbaImage } from "ply2d";
import { describe, expect, it } from "vitest";
import {
  cropToBounds,
  cropToOpaqueBounds,
  downsampleBox,
  downsampleNearest,
  opaqueBounds,
  pixelateFrames,
  pixelateSprite,
  quantizeColors,
  removeSolidBackground,
  stretchNearest,
  unionOpaqueBounds,
} from "../src/pixelate";

/** 洋红纯色底：单件素材生成时统一使用的底色。 */
const MAGENTA_KEY = { r: 255, g: 0, b: 255 };

/** 构造一个 RGBA 像素值，默认不透明。 */
function rgba(r: number, g: number, b: number, a = 255): [number, number, number, number] {
  return [r, g, b, a];
}

/** 用逐像素列表拼出一张测试图，像素按行优先排列。 */
function makeImage(width: number, height: number, pixels: Array<[number, number, number, number]>): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  pixels.forEach((pixel, index) => data.set(pixel, index * 4));
  return { width, height, data };
}

/** 读取某个坐标的 RGBA 四元组，便于断言原始像素。 */
function pixelAt(image: RgbaImage, x: number, y: number): [number, number, number, number] {
  const i = (y * image.width + x) * 4;
  return [image.data[i]!, image.data[i + 1]!, image.data[i + 2]!, image.data[i + 3]!];
}

describe("removeSolidBackground", () => {
  it("removes magenta background pixels including slightly noisy ones and keeps foreground", () => {
    const image = makeImage(4, 1, [
      rgba(255, 0, 255),
      rgba(221, 18, 240),
      rgba(118, 168, 92),
      rgba(112, 82, 54),
    ]);

    const result = removeSolidBackground(image, MAGENTA_KEY);

    expect(pixelAt(result, 0, 0)).toEqual(rgba(0, 0, 0, 0));
    expect(pixelAt(result, 1, 0)).toEqual(rgba(0, 0, 0, 0));
    expect(pixelAt(result, 2, 0)).toEqual(rgba(118, 168, 92));
    expect(pixelAt(result, 3, 0)).toEqual(rgba(112, 82, 54));
  });

  it("removes enclosed key-colored holes as well as border background", () => {
    const image = makeImage(3, 3, [
      rgba(90, 140, 70), rgba(90, 140, 70), rgba(90, 140, 70),
      rgba(90, 140, 70), rgba(255, 0, 255), rgba(90, 140, 70),
      rgba(90, 140, 70), rgba(90, 140, 70), rgba(90, 140, 70),
    ]);

    const result = removeSolidBackground(image, MAGENTA_KEY);

    expect(pixelAt(result, 1, 1)).toEqual(rgba(0, 0, 0, 0));
    expect(pixelAt(result, 0, 0)).toEqual(rgba(90, 140, 70));
  });

  it("keeps pixels whose magenta bias stays under the tolerance", () => {
    const image = makeImage(1, 1, [rgba(160, 140, 150)]);
    const result = removeSolidBackground(image, MAGENTA_KEY, 20);
    expect(pixelAt(result, 0, 0)).toEqual(rgba(160, 140, 150));
  });
});

describe("opaqueBounds and cropToOpaqueBounds", () => {
  it("finds the bounding box of non-transparent pixels and crops to it", () => {
    const image = makeImage(4, 4, new Array(16).fill(rgba(0, 0, 0, 0)));
    image.data.set(rgba(20, 40, 60), (1 * 4 + 1) * 4);
    image.data.set(rgba(70, 80, 90), (2 * 4 + 2) * 4);

    expect(opaqueBounds(image)).toEqual({ x0: 1, y0: 1, x1: 2, y1: 2 });

    const cropped = cropToOpaqueBounds(image);
    expect(cropped.width).toBe(2);
    expect(cropped.height).toBe(2);
    expect(pixelAt(cropped, 0, 0)).toEqual(rgba(20, 40, 60));
    expect(pixelAt(cropped, 1, 1)).toEqual(rgba(70, 80, 90));
  });

  it("returns the original size when every pixel is transparent", () => {
    const image = makeImage(2, 2, new Array(4).fill(rgba(0, 0, 0, 0)));
    expect(opaqueBounds(image)).toBeNull();
    const cropped = cropToOpaqueBounds(image);
    expect(cropped.width).toBe(2);
    expect(cropped.height).toBe(2);
  });
});

describe("downsampleNearest", () => {
  it("samples pixel centers without blending and preserves transparency", () => {
    const image = makeImage(4, 4, [
      rgba(1, 0, 0), rgba(2, 0, 0), rgba(3, 0, 0), rgba(4, 0, 0),
      rgba(5, 0, 0), rgba(6, 0, 0), rgba(7, 0, 0), rgba(8, 0, 0),
      rgba(9, 0, 0), rgba(10, 0, 0), rgba(11, 0, 0), rgba(12, 0, 0),
      rgba(13, 0, 0), rgba(14, 0, 0), rgba(15, 0, 0), rgba(0, 0, 0, 0),
    ]);

    const result = downsampleNearest(image, 2, 2);

    // 中心采样：4×4 → 2×2 取 (1,1)、(3,1)、(1,3)、(3,3)
    expect(pixelAt(result, 0, 0)).toEqual(rgba(6, 0, 0));
    expect(pixelAt(result, 1, 0)).toEqual(rgba(8, 0, 0));
    expect(pixelAt(result, 0, 1)).toEqual(rgba(14, 0, 0));
    expect(pixelAt(result, 1, 1)).toEqual(rgba(0, 0, 0, 0));
  });

  it("returns a copy unchanged when the size already matches", () => {
    const image = makeImage(1, 1, [rgba(10, 20, 30)]);
    const result = downsampleNearest(image, 1, 1);
    expect(result).not.toBe(image);
    expect(pixelAt(result, 0, 0)).toEqual(rgba(10, 20, 30));
  });
});

describe("stretchNearest", () => {
  it("stretches columns from the left edge without blending, matching committed wide sprites", () => {
    // 3×1 拉伸到 5×1：左对齐取样映射为 0,0,1,1,2。
    const image = makeImage(3, 1, [rgba(10, 0, 0), rgba(20, 0, 0), rgba(30, 0, 0)]);

    const result = stretchNearest(image, 5, 1);

    expect([result.width, result.height]).toEqual([5, 1]);
    expect(pixelAt(result, 0, 0)).toEqual(rgba(10, 0, 0));
    expect(pixelAt(result, 1, 0)).toEqual(rgba(10, 0, 0));
    expect(pixelAt(result, 2, 0)).toEqual(rgba(20, 0, 0));
    expect(pixelAt(result, 3, 0)).toEqual(rgba(20, 0, 0));
    expect(pixelAt(result, 4, 0)).toEqual(rgba(30, 0, 0));
  });

  it("also stretches rows and keeps transparency when growing larger", () => {
    const image = makeImage(1, 2, [rgba(40, 50, 60), rgba(0, 0, 0, 0)]);

    const result = stretchNearest(image, 1, 4);

    expect(pixelAt(result, 0, 0)).toEqual(rgba(40, 50, 60));
    expect(pixelAt(result, 0, 1)).toEqual(rgba(40, 50, 60));
    expect(pixelAt(result, 0, 2)).toEqual(rgba(0, 0, 0, 0));
    expect(pixelAt(result, 0, 3)).toEqual(rgba(0, 0, 0, 0));
  });
});

describe("downsampleBox", () => {
  it("averages the source area covered by each target pixel instead of point sampling", () => {
    // 4×4 的灰度梯度，每 2×2 合成一个目标像素。
    const image = makeImage(4, 4, [
      rgba(0, 0, 0), rgba(10, 10, 10), rgba(20, 20, 20), rgba(30, 30, 30),
      rgba(40, 40, 40), rgba(50, 50, 50), rgba(60, 60, 60), rgba(70, 70, 70),
      rgba(80, 80, 80), rgba(90, 90, 90), rgba(100, 100, 100), rgba(110, 110, 110),
      rgba(120, 120, 120), rgba(130, 130, 130), rgba(140, 140, 140), rgba(150, 150, 150),
    ]);

    const result = downsampleBox(image, 2, 2);

    expect(result.width).toBe(2);
    expect(result.height).toBe(2);
    expect(pixelAt(result, 0, 0)).toEqual(rgba(25, 25, 25));
    expect(pixelAt(result, 1, 0)).toEqual(rgba(45, 45, 45));
    expect(pixelAt(result, 0, 1)).toEqual(rgba(105, 105, 105));
    expect(pixelAt(result, 1, 1)).toEqual(rgba(125, 125, 125));
  });

  it("weights partially covered source pixels by their overlap when the ratio is not an integer", () => {
    // 3×1 → 2×1：左目标覆盖像素 0（全部）与 1（一半），右目标覆盖 1（一半）与 2（全部）。
    const image = makeImage(3, 1, [rgba(0, 0, 0), rgba(100, 100, 100), rgba(200, 200, 200)]);

    const result = downsampleBox(image, 2, 1);

    expect(pixelAt(result, 0, 0)).toEqual(rgba(33, 33, 33));
    expect(pixelAt(result, 1, 0)).toEqual(rgba(167, 167, 167));
  });

  it("averages color through alpha so transparent pixels never darken the edge", () => {
    // 一半不透明、一半全透明：颜色只由不透明像素决定，alpha 折半，不掺黑。
    const image = makeImage(2, 2, [
      rgba(255, 0, 0), rgba(0, 255, 0),
      rgba(0, 0, 0, 0), rgba(0, 0, 0, 0),
    ]);

    const result = downsampleBox(image, 1, 1);

    expect(pixelAt(result, 0, 0)).toEqual(rgba(128, 128, 0, 128));
  });

  it("outputs the same pixels every run for the same input", () => {
    const pixels: Array<[number, number, number, number]> = [];
    for (let i = 0; i < 64; i++) {
      pixels.push(rgba((i * 37) % 256, (i * 91) % 256, (i * 13) % 256));
    }
    const image = makeImage(8, 8, pixels);

    const first = downsampleBox(image, 3, 3);
    const second = downsampleBox(image, 3, 3);

    expect(Array.from(second.data)).toEqual(Array.from(first.data));
    expect(first.width).toBe(3);
    expect(first.height).toBe(3);
  });
});

describe("quantizeColors", () => {
  it("limits opaque colors to the palette size while keeping alpha and dimensions", () => {
    const pixels: Array<[number, number, number, number]> = [];
    for (let i = 0; i < 64; i++) {
      pixels.push(rgba(i * 4, 255 - i * 4, (i * 37) % 256));
    }
    pixels.push(rgba(0, 0, 0, 0));
    const image = makeImage(65, 1, pixels);

    const result = quantizeColors(image, 8);

    const palette = new Set<string>();
    for (let x = 0; x < 64; x++) {
      const [r, g, b, a] = pixelAt(result, x, 0);
      expect(a).toBe(255);
      palette.add(`${r},${g},${b}`);
    }
    expect(palette.size).toBeLessThanOrEqual(8);
    expect(pixelAt(result, 64, 0)).toEqual(rgba(0, 0, 0, 0));
  });

  it("leaves images with few enough colors untouched", () => {
    const image = makeImage(2, 1, [rgba(10, 20, 30), rgba(40, 50, 60)]);
    const result = quantizeColors(image, 32);
    expect(pixelAt(result, 0, 0)).toEqual(rgba(10, 20, 30));
    expect(pixelAt(result, 1, 0)).toEqual(rgba(40, 50, 60));
  });
});

describe("pixelateSprite", () => {
  it("cuts the key, crops, fits within the box preserving aspect, and quantizes", () => {
    // 8×4 图像：中间 4×2 洋红背景上画 2×2 前景，其余也是洋红
    const pixels: Array<[number, number, number, number]> = [];
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 8; x++) {
        const isTree = x >= 3 && x <= 4 && y >= 1 && y <= 2;
        if (!isTree) {
          pixels.push(rgba(255, 0, 255));
        } else {
          pixels.push(x === 3 ? rgba(60, 140, 70) : rgba(180, 90, 50));
        }
      }
    }
    const image = makeImage(8, 4, pixels);

    const result = pixelateSprite(image, {
      keyColor: MAGENTA_KEY,
      maxWidth: 2,
      maxHeight: 2,
      maxColors: 2,
    });

    expect(result.width).toBe(2);
    expect(result.height).toBe(2);
    expect(pixelAt(result, 0, 0)[3]).toBe(255);
    expect(pixelAt(result, 1, 0)[3]).toBe(255);
    expect(pixelAt(result, 0, 0)).toEqual(rgba(60, 140, 70));
    expect(pixelAt(result, 1, 0)).toEqual(rgba(180, 90, 50));
  });

  it("takes the box route when asked, so large flat textures keep no point-sample grain", () => {
    const image = makeImage(4, 4, [
      rgba(0, 0, 0), rgba(10, 10, 10), rgba(20, 20, 20), rgba(30, 30, 30),
      rgba(40, 40, 40), rgba(50, 50, 50), rgba(60, 60, 60), rgba(70, 70, 70),
      rgba(80, 80, 80), rgba(90, 90, 90), rgba(100, 100, 100), rgba(110, 110, 110),
      rgba(120, 120, 120), rgba(130, 130, 130), rgba(140, 140, 140), rgba(150, 150, 150),
    ]);

    const result = pixelateSprite(image, { maxWidth: 2, maxHeight: 2, maxColors: 32, downsample: "box" });

    expect(pixelAt(result, 0, 0)).toEqual(rgba(25, 25, 25));
    expect(pixelAt(result, 1, 1)).toEqual(rgba(125, 125, 125));
  });

  it("keeps aspect ratio when only one axis is the constraint", () => {
    const pixels: Array<[number, number, number, number]> = [];
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 4; x++) {
        pixels.push(rgba(40, 120, 60));
      }
    }
    const image = makeImage(4, 8, pixels);

    const result = pixelateSprite(image, { maxWidth: 10, maxHeight: 4, maxColors: 16 });

    expect(result.width).toBe(2);
    expect(result.height).toBe(4);
  });
});

describe("unionOpaqueBounds and cropToBounds", () => {
  it("unions opaque bounds across frames and treats out-of-range crop pixels as transparent", () => {
    const frameA = makeImage(4, 1, [rgba(10, 20, 30), rgba(0, 0, 0, 0), rgba(0, 0, 0, 0), rgba(0, 0, 0, 0)]);
    const frameB = makeImage(4, 1, [rgba(0, 0, 0, 0), rgba(0, 0, 0, 0), rgba(0, 0, 0, 0), rgba(40, 50, 60)]);

    expect(unionOpaqueBounds([frameA, frameB])).toEqual({ x0: 0, y0: 0, x1: 3, y1: 0 });
    expect(unionOpaqueBounds([makeImage(1, 1, [rgba(0, 0, 0, 0)])])).toBeNull();

    const clipped = cropToBounds(frameA, { x0: -1, y0: 0, x1: 1, y1: 0 });
    expect(clipped.width).toBe(3);
    expect(clipped.height).toBe(1);
    expect(pixelAt(clipped, 0, 0)).toEqual(rgba(0, 0, 0, 0));
    expect(pixelAt(clipped, 1, 0)).toEqual(rgba(10, 20, 30));
  });
});

describe("pixelateFrames", () => {
  it("shares one crop box and output size so differing frames stay aligned pixel for pixel", () => {
    const frameA = makeImage(4, 1, [rgba(40, 140, 70), rgba(30, 100, 200), rgba(255, 0, 255), rgba(255, 0, 255)]);
    const frameB = makeImage(4, 1, [rgba(255, 0, 255), rgba(30, 100, 200), rgba(40, 140, 70), rgba(255, 0, 255)]);

    const [outA, outB] = pixelateFrames([frameA, frameB], {
      keyColor: MAGENTA_KEY,
      maxWidth: 4,
      maxHeight: 2,
      maxColors: 16,
    });

    expect(outA?.width).toBe(3);
    expect(outA?.height).toBe(1);
    expect(outB?.width).toBe(outA?.width);
    expect(outB?.height).toBe(outA?.height);
    expect(pixelAt(outA!, 0, 0)).toEqual(rgba(40, 140, 70));
    expect(pixelAt(outA!, 1, 0)).toEqual(rgba(30, 100, 200));
    expect(pixelAt(outA!, 2, 0)).toEqual(rgba(0, 0, 0, 0));
    expect(pixelAt(outB!, 0, 0)).toEqual(rgba(0, 0, 0, 0));
    expect(pixelAt(outB!, 1, 0)).toEqual(rgba(30, 100, 200));
    expect(pixelAt(outB!, 2, 0)).toEqual(rgba(40, 140, 70));
  });

  it("quantizes all frames with the same palette so identical source colors stay identical", () => {
    const frameA = makeImage(2, 1, [rgba(10, 10, 10), rgba(200, 40, 40)]);
    const frameB = makeImage(2, 1, [rgba(230, 220, 210), rgba(200, 40, 40)]);

    const [outA, outB] = pixelateFrames([frameA, frameB], {
      maxWidth: 2,
      maxHeight: 1,
      maxColors: 2,
    });

    const palette = new Set<string>();
    for (const frame of [outA!, outB!]) {
      for (let x = 0; x < frame.width; x++) {
        const [r, g, b] = pixelAt(frame, x, 0);
        palette.add(`${r},${g},${b}`);
      }
    }
    expect(palette.size).toBeLessThanOrEqual(2);
    expect(pixelAt(outA!, 1, 0)).toEqual(pixelAt(outB!, 1, 0));
  });
});
