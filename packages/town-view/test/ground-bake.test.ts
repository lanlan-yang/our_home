import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { RgbaImage } from "ply2d";
import { decodePng } from "ply2d/importers/png";
import { beforeAll, describe, expect, it } from "vitest";
import { rgbKey } from "../src/color";
import { MAP_HEIGHT, MAP_WIDTH, TILE_SIZE } from "../src/constants";
import {
  GROUND_FRAME_COUNT,
  GROUND_MAX_COLORS,
  bakeGroundFrames,
  countOpaqueColors,
} from "../src/ground-bake";
import {
  BRIDGE,
  BRIDGE_APPROACH,
  MAIN_STREET,
  MARKET_PLAZA,
  MARKET_ROAD,
  MAPLE_TRAIL,
  PLAZA,
  POND,
  STREAM,
  distanceToPolyline,
  insidePond,
  rectContains,
  streamCenterXAt,
} from "../src/ground-layout";
import { WATER_COLORS } from "../src/ground-paint";

const LIBRARY_DIR = fileURLToPath(new URL("../assets/library/ground-01/", import.meta.url));

async function loadPng(name: string): Promise<RgbaImage> {
  return decodePng(new Uint8Array(await readFile(`${LIBRARY_DIR}${name}`)));
}

/**
 * 雪花噪点占比：亮度偏离 3×3 中值超过 `threshold` 的像素比例，指标沿用 spec 里
 * `pixel-scene` 10 号票的诊断（超过 16 记为噪点）。草叶笔触本身是 2–3 像素的同色短笔，
 * 只有叶尖那一像素会比周围亮，所以这个数字比纯噪声低得多，但仍高于完全平滑的色块。
 */
function noiseRatio(image: RgbaImage, threshold = 16): number {
  const luminance = new Uint8Array(image.width * image.height);
  for (let i = 0, pixel = 0; i < image.data.length; i += 4, pixel++) {
    luminance[pixel] =
      (image.data[i]! * 299 + image.data[i + 1]! * 587 + image.data[i + 2]! * 114) / 1000;
  }
  const window: number[] = [];
  let noisy = 0;
  let total = 0;
  for (let y = 1; y < image.height - 1; y++) {
    for (let x = 1; x < image.width - 1; x++) {
      window.length = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          window.push(luminance[(y + dy) * image.width + x + dx]!);
        }
      }
      window.sort((a, b) => a - b);
      if (Math.abs(luminance[y * image.width + x]! - window[4]!) > threshold) noisy++;
      total++;
    }
  }
  return noisy / total;
}

/** 像素到溪流折线的距离：水面与岸线之外的地方在四帧之间必须逐像素一致。 */
function distanceToStream(x: number, y: number): number {
  return distanceToPolyline(x + 0.5, y + 0.5, STREAM.points);
}

describe("ground bake", () => {
  let frames: RgbaImage[];
  let baked: RgbaImage[];

  beforeAll(async () => {
    frames = [];
    for (let frame = 0; frame < GROUND_FRAME_COUNT; frame++) {
      frames.push(await loadPng(`ground-${frame}.png`));
    }
    baked = bakeGroundFrames();
  }, 120000);

  it("bakes four 1536x864 frames with no transparent pixel", () => {
    expect(frames).toHaveLength(GROUND_FRAME_COUNT);
    for (const [index, frame] of frames.entries()) {
      expect(frame.width, `第 ${index} 帧宽`).toBe(MAP_WIDTH);
      expect(frame.height, `第 ${index} 帧高`).toBe(MAP_HEIGHT);
      let transparent = 0;
      for (let i = 3; i < frame.data.length; i += 4) {
        if (frame.data[i] !== 255) transparent++;
      }
      expect(transparent, `第 ${index} 帧透明像素`).toBe(0);
    }
  });

  it("is deterministic: the same parameters bake the committed frames twice", () => {
    const second = bakeGroundFrames();
    expect(baked).toHaveLength(GROUND_FRAME_COUNT);
    for (let frame = 0; frame < GROUND_FRAME_COUNT; frame++) {
      expect(baked[frame]!.data, `第 ${frame} 帧两次烘焙不一致`).toEqual(second[frame]!.data);
      // 提交进库的帧必须就是脚本从参数重新烘焙出来的结果。
      expect(baked[frame]!.data, `提交的 ground-${frame}.png 与重新烘焙结果不一致`).toEqual(
        frames[frame]!.data,
      );
    }
  }, 120000);

  it("stays inside the 64 colour cap", () => {
    for (const [index, frame] of frames.entries()) {
      const colors = countOpaqueColors(frame);
      expect(colors, `第 ${index} 帧颜色数`).toBeLessThanOrEqual(GROUND_MAX_COLORS);
      expect(colors, `第 ${index} 帧颜色数`).toBeGreaterThan(8);
    }
  });

  it("keeps grass, street, dirt paths and banks identical across frames, and only moves the water", () => {
    const waterWidth = STREAM.width / 2 + STREAM.bankWidth + 1;
    const first = frames[0]!.data;
    let changed = 0;
    for (let y = 0; y < MAP_HEIGHT; y++) {
      for (let x = 0; x < MAP_WIDTH; x++) {
        const index = (y * MAP_WIDTH + x) * 4;
        // 四个通道全部一致才算该像素在帧之间没变，只比 RGB 任一分量都可能漏掉差异。
        const same = frames.every((frame) => {
          const data = frame.data;
          return (
            data[index] === first[index] &&
            data[index + 1] === first[index + 1] &&
            data[index + 2] === first[index + 2] &&
            data[index + 3] === first[index + 3]
          );
        });
        const inWaterRegion =
          distanceToStream(x, y) <= waterWidth || insidePond(x, y, POND.bankWidth + 2);
        if (!inWaterRegion) {
          expect(same, `水面之外的像素 ${x},${y} 在帧之间变了`).toBe(true);
        } else if (!same) {
          changed++;
        }
      }
    }
    // 波纹要真的在动：水面范围内有一成左右的像素逐帧不同。
    expect(changed / (MAP_WIDTH * MAP_HEIGHT)).toBeGreaterThan(0.002);
    expect(changed / (MAP_WIDTH * MAP_HEIGHT)).toBeLessThan(0.06);
  }, 120000);

  it("keeps the baked ground free of coloured snow", () => {
    // 草叶笔触与路缘的硬边会让这个数字高于纯色块（也不是 AI 样张那两成逐像素杂色）。
    expect(noiseRatio(frames[0]!)).toBeLessThan(0.14);
  }, 30000);

  it("keeps the painted water within the bridge coverage margin", () => {
    // 岸线内缘随流向摆动，水面最多略超名义半宽约 0.3 像素，仍落在桥面覆盖的 1.5 像素余量内。
    const waterKeys = new Set(
      Object.values(WATER_COLORS).map((color) => rgbKey(color.r, color.g, color.b)),
    );
    let outside = 0;
    for (let y = 0; y < MAP_HEIGHT; y++) {
      for (let x = 0; x < MAP_WIDTH; x++) {
        const index = (y * MAP_WIDTH + x) * 4;
        const key = rgbKey(
          frames[0]!.data[index]!,
          frames[0]!.data[index + 1]!,
          frames[0]!.data[index + 2]!,
        );
        if (!waterKeys.has(key)) continue;
        // 溪水必须落在桥面覆盖余量内；独立池塘的水面允许留在池塘范围内。
        if (distanceToStream(x, y) > STREAM.width / 2 + 1.5 && !insidePond(x, y, POND.bankWidth + 2)) {
          outside++;
        }
      }
    }
    expect(outside).toBe(0);
  }, 60000);
});

describe("ground layout", () => {
  it("keeps the stream two to three map cells wide and crossing the whole map", () => {
    expect(STREAM.width).toBeGreaterThanOrEqual(TILE_SIZE * 2);
    expect(STREAM.width).toBeLessThanOrEqual(TILE_SIZE * 3);
    expect(streamCenterXAt(0)).toBeGreaterThan(0);
    expect(streamCenterXAt(0)).toBeLessThan(MAP_WIDTH);
    expect(streamCenterXAt(MAP_HEIGHT - 1)).toBeGreaterThan(0);
    expect(streamCenterXAt(MAP_HEIGHT - 1)).toBeLessThan(MAP_WIDTH);
    // 北边缘偏东、南边缘偏西才算斜穿。
    expect(streamCenterXAt(0)).toBeGreaterThan(streamCenterXAt(MAP_HEIGHT - 1));
  });

  it("puts the bridge across the stream, covering every water column under the deck", () => {
    const centerX = BRIDGE.x + BRIDGE.width / 2;
    const centerY = BRIDGE.y + BRIDGE.height / 2;
    expect(distanceToPolyline(centerX, centerY, STREAM.points)).toBeLessThanOrEqual(STREAM.width / 2);
    for (let y = BRIDGE.y; y < BRIDGE.y + BRIDGE.height; y++) {
      let firstWater = Infinity;
      let lastWater = -Infinity;
      for (let x = 0; x < MAP_WIDTH; x++) {
        if (distanceToPolyline(x + 0.5, y + 0.5, STREAM.points) > STREAM.width / 2) continue;
        firstWater = Math.min(firstWater, x);
        lastWater = Math.max(lastWater, x);
      }
      expect(firstWater, `第 ${y} 行桥面左边露水`).toBeGreaterThanOrEqual(BRIDGE.x);
      expect(lastWater, `第 ${y} 行桥面右边露水`).toBeLessThan(BRIDGE.x + BRIDGE.width);
    }
  });

  it("hands the dirt paths over inside the bridge footprint, so the deck has no grass gap", () => {
    const insideBridge = (point: { x: number; y: number }): boolean =>
      point.x >= BRIDGE.x &&
      point.x <= BRIDGE.x + BRIDGE.width &&
      point.y >= BRIDGE.y &&
      point.y <= BRIDGE.y + BRIDGE.height;
    expect(insideBridge(BRIDGE_APPROACH.points[BRIDGE_APPROACH.points.length - 1]!)).toBe(true);
    expect(insideBridge(MAPLE_TRAIL.points[0]!)).toBe(true);
  });

  it("keeps the stone street, both plazas and the pond inside the map on dry land", () => {
    for (const rect of [MAIN_STREET, PLAZA, MARKET_PLAZA]) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(MAP_WIDTH);
      expect(rect.y + rect.height).toBeLessThanOrEqual(MAP_HEIGHT);
      const points = [
        { x: rect.x, y: rect.y },
        { x: rect.x + rect.width, y: rect.y },
        { x: rect.x, y: rect.y + rect.height },
        { x: rect.x + rect.width, y: rect.y + rect.height },
      ];
      for (const point of points) {
        const distance = distanceToPolyline(point.x, point.y, STREAM.points);
        expect(distance, `石板路面贴着溪流：${point.x},${point.y}`).toBeGreaterThan(
          STREAM.width / 2 + STREAM.bankWidth,
        );
      }
    }
  });

  it("keeps the pond an independent still-water body away from the stream and connected by no extra crossing", () => {
    // 池塘整块都在地图内，且中心确实按池塘判定命中。
    expect(POND.cx - POND.rx - POND.bankWidth).toBeGreaterThan(0);
    expect(POND.cy - POND.ry - POND.bankWidth).toBeGreaterThan(0);
    expect(POND.cx + POND.rx + POND.bankWidth).toBeLessThan(MAP_WIDTH);
    expect(POND.cy + POND.ry + POND.bankWidth).toBeLessThan(MAP_HEIGHT);
    expect(insidePond(POND.cx, POND.cy)).toBe(true);

    // 池塘与溪流之间必须留有草地间隔，不能相连；溪流中心线也不进入池塘。
    const streamClearance = STREAM.width / 2 + STREAM.bankWidth;
    for (let y = POND.cy - POND.ry - POND.bankWidth; y <= POND.cy + POND.ry + POND.bankWidth; y++) {
      if (y < 0 || y >= MAP_HEIGHT) continue;
      const vertical = (y - POND.cy) / (POND.ry + POND.bankWidth);
      if (Math.abs(vertical) >= 1) continue;
      const pondRight = POND.cx + (POND.rx + POND.bankWidth) * Math.sqrt(1 - vertical * vertical);
      const streamLeft = streamCenterXAt(y) - streamClearance;
      expect(streamLeft - pondRight, `第 ${y} 行池塘与溪流挨在一起`).toBeGreaterThan(24);
    }

    // 集市广场比原有石板广场更大，且两者的联络土路两端都伸进铺装范围。
    expect(MARKET_PLAZA.width * MARKET_PLAZA.height).toBeGreaterThan(PLAZA.width * PLAZA.height * 2);
    expect(rectContains(PLAZA, MARKET_ROAD.points[0]!.x, MARKET_ROAD.points[0]!.y)).toBe(true);
    expect(
      rectContains(MARKET_PLAZA, MARKET_ROAD.points[MARKET_ROAD.points.length - 1]!.x, MARKET_ROAD.points[MARKET_ROAD.points.length - 1]!.y),
    ).toBe(true);
  });
});
