import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { RgbaImage } from "ply2d";
import { decodePng } from "ply2d/importers/png";
import { beforeAll, describe, expect, it } from "vitest";
import { cameraBoundsForMap } from "../src/camera";
import {
  BACKGROUND_COLOR,
  GROUND_FALLBACK_COLOR,
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  MAP_HEIGHT,
  MAP_WIDTH,
  TOWN_INITIAL_CAMERA,
  TOWN_SQUASH,
} from "../src/constants";
import { createTownScene, renderTown } from "../src/scene";

/** 烘焙后的地面底图颜色上限，与 manifest 记录的处理参数一致。 */
const GROUND_MAX_COLORS = 64;

/** 04 票烘焙出来的地面底图第一帧，小镇场景的画面底子。 */
const GROUND_PATH = fileURLToPath(
  new URL("../assets/library/ground-01/ground-0.png", import.meta.url),
);

let ground: RgbaImage;

beforeAll(async () => {
  // 只解码一次地面底图，供本文件所有场景断言复用。
  ground = await decodePng(new Uint8Array(await readFile(GROUND_PATH)));
});

/** 统计一帧里不该出现的像素：兜底底色和透明像素。 */
function countBrokenPixels(pixels: Uint32Array): { fallback: number; transparent: number } {
  let fallback = 0;
  let transparent = 0;
  for (const color of pixels) {
    // 场景背景色出现说明相机边界或地面裁切露了底。
    if (color === BACKGROUND_COLOR) fallback++;
    // alpha 为 0 说明地面有空洞，画面不该出现透明像素。
    if (color >>> 24 === 0) transparent++;
  }
  return { fallback, transparent };
}

describe("town scene skeleton", () => {
  it("creates a 320x180 canvas with squash 0.97 and the initial main-street camera", () => {
    // 建出的场景骨架应是 320×180 逻辑画布，并带上固定的 squash 与初始相机。
    const scene = createTownScene();

    expect(scene.stage.aw).toBe(LOGICAL_WIDTH);
    expect(scene.stage.ah).toBe(LOGICAL_HEIGHT);
    expect(scene.camera.squash).toBeCloseTo(TOWN_SQUASH, 10);
    expect(scene.camera.x).toBe(TOWN_INITIAL_CAMERA.x);
    expect(scene.camera.y).toBe(TOWN_INITIAL_CAMERA.y);
    // 相机边界必须与地图四边的夹紧规则完全一致。
    expect(scene.camera.bounds).toEqual(cameraBoundsForMap());
  });

  it("covers the whole canvas with the baked ground at the centre and every map corner", () => {
    const scene = createTownScene();
    const bounds = scene.camera.bounds;
    // 没有边界的场景无法验证四角夹紧，直接判定测试前提失败。
    if (!bounds) throw new Error("小镇场景必须带相机边界");

    // 依次检查地图中心与四角：每个位置整块画布都必须被地面铺满。
    const positions: Array<[number, number]> = [
      [MAP_WIDTH / 2, MAP_HEIGHT / 2],
      [bounds.minX, bounds.minY],
      [bounds.maxX, bounds.minY],
      [bounds.minX, bounds.maxY],
      [bounds.maxX, bounds.maxY],
    ];
    for (const [x, y] of positions) {
      scene.camera.snap(x, y);
      renderTown(scene, ground);
      const broken = countBrokenPixels(scene.stage.buf32);
      expect(broken.fallback, `相机在 ${x},${y} 时露出了兜底底色`).toBe(0);
      expect(broken.transparent, `相机在 ${x},${y} 时出现透明像素`).toBe(0);
    }
  });

  it("creates an adaptive fullscreen scene with view-sized bounds and full ground coverage", () => {
    // 1440×900 窗口的自适应逻辑分辨率是 480×300；建出的场景与边界都要按这个视野变化。
    const viewWidth = 480;
    const viewHeight = 300;
    const scene = createTownScene(viewWidth, viewHeight);
    const bounds = scene.camera.bounds;
    if (!bounds) throw new Error("小镇场景必须带相机边界");

    expect(scene.stage.aw).toBe(viewWidth);
    expect(scene.stage.ah).toBe(viewHeight);
    expect(bounds.minX).toBe(viewWidth / 2);
    expect(bounds.maxX).toBe(MAP_WIDTH - viewWidth / 2);
    expect(bounds.minY).toBeCloseTo(viewHeight / 2 / TOWN_SQUASH, 8);
    expect(bounds.maxY).toBeCloseTo(MAP_HEIGHT - viewHeight / 2 / TOWN_SQUASH, 8);
    // 初始相机 y 小于 480×300 视野的上边界，应被夹到合法位置；x 保持在初始主街位置。
    expect(scene.camera.x).toBe(TOWN_INITIAL_CAMERA.x);
    expect(scene.camera.y).toBeCloseTo(bounds.minY, 8);

    // 视野变大后四角仍要完全被地面铺满，不能露背景色或透明像素。
    const positions: Array<[number, number]> = [
      [MAP_WIDTH / 2, MAP_HEIGHT / 2],
      [bounds.minX, bounds.minY],
      [bounds.maxX, bounds.minY],
      [bounds.minX, bounds.maxY],
      [bounds.maxX, bounds.maxY],
    ];
    for (const [x, y] of positions) {
      scene.camera.snap(x, y);
      renderTown(scene, ground);
      const broken = countBrokenPixels(scene.stage.buf32);
      expect(broken.fallback, `相机在 ${x},${y} 时露出了兜底底色`).toBe(0);
      expect(broken.transparent, `相机在 ${x},${y} 时出现透明像素`).toBe(0);
    }
  });

  it("shows no more colours than the baked ground's cap and never the fallback colour", () => {
    const scene = createTownScene();
    renderTown(scene, ground);

    // 收集一帧中出现的全部颜色，确认裁切没有引入额外杂色。
    const colors = new Set<number>();
    for (const color of scene.stage.buf32) colors.add(color);
    expect(colors.size).toBeLessThanOrEqual(GROUND_MAX_COLORS);
    expect(countBrokenPixels(scene.stage.buf32).fallback).toBe(0);
  });

  it("keeps sub-pixel camera moves identical, so panning never jitters between half pixels", () => {
    const scene = createTownScene();
    // 先落在两个半像素之间。
    scene.camera.x = 512.2;
    scene.camera.y = 288.2;
    renderTown(scene, ground);
    const firstFrame = Array.from(scene.stage.buf32);

    // 横向 0.5、纵向 0.3 的亚像素移动都跨不过整像素边界，画面必须逐像素一致。
    scene.camera.x = 512.7;
    scene.camera.y = 288.5;
    renderTown(scene, ground);
    expect(Array.from(scene.stage.buf32)).toEqual(firstFrame);

    // 真正跨过一整像素后画面才允许变化。
    scene.camera.x = 513.2;
    renderTown(scene, ground);
    expect(Array.from(scene.stage.buf32)).not.toEqual(firstFrame);
  });

  it("falls back to the grass colour when the ground failed to load", () => {
    const scene = createTownScene();
    // 不传地面底图，模拟四帧全部加载失败。
    renderTown(scene);

    // 整块画布都应铺成兜底草色，不能保留场景背景色或透明像素。
    for (const color of scene.stage.buf32) {
      expect(color).toBe(GROUND_FALLBACK_COLOR);
    }
  });
});
