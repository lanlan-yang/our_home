/**
 * 地面底图的确定性烘焙：草地、石板铺装、土路、溪流与岸线全部由代码画出来，
 * 不依赖任何外部材质样张。同一份参数重跑逐像素一致，产物直接进版本库并被测试比对。
 *
 * 溪流是唯一的动画部分：`GROUND_FRAME_COUNT` 帧共用同一张草地与岸线，只有水面波纹每帧向下游移动，
 * 帧间隔循环播放就是活水。
 */
import type { RgbaImage } from "ply2d";
import { rgbKey, type RgbColor } from "./color.ts";
import { MAP_HEIGHT, MAP_WIDTH } from "./constants.ts";
import { forEachPixel, paintGrass, paintStream } from "./ground-paint.ts";
import {
  DIRT_PATHS,
  MAIN_STREET,
  PLAZA,
  STREAM,
  distanceToPolyline,
  rectContains,
  type GroundRect,
  type GroundStroke,
} from "./ground-layout.ts";
import { hash2 } from "./noise.ts";

/** 地面底图的颜色数上限：草地 7 + 小花 4 + 溪水 6 + 岸线 6 + 石板 4 + 土路 3。 */
export const GROUND_MAX_COLORS = 64;

/** 水面动画帧数。 */
export const GROUND_FRAME_COUNT = 4;

/**
 * 鹅卵石排布：行距 12（石高 11 + 1 px 缝），石宽 12/16/20 混排（步距 = 宽 + 1，缝宽由构造保证）。
 * 48 / 12 = 4 排、144 / 12 = 12 排，主街与广场都按 12 px 行网格排，接缝能对上。
 */
const COBBLE_ROW_PITCH = 12;
const COBBLE_HEIGHT = 11;
/** 三档宽度按 3:5:2 混排，宽窄不同才看不出「列」。 */
const COBBLE_WIDTHS = [12, 16, 20] as const;
/** 十二排一个循环的起始相位：相邻排相位必不相同，接缝以 T 形为主，横向找不到 12 px 以外的周期。 */
const COBBLE_PHASES = [0, 7, 3, 10, 5, 1, 8, 4, 11, 6, 2, 9] as const;

/** 街面六档：缝、底暗边、石身主色、石身变体、顶高光、亮帽。取值按整图 key-art-03 街面亮度分位抽。 */
const STONE_COLORS: RgbColor[] = [
  { r: 113, g: 93, b: 70 },
  { r: 124, g: 100, b: 80 },
  { r: 140, g: 117, b: 104 },
  { r: 155, g: 136, b: 120 },
  { r: 173, g: 149, b: 116 },
  { r: 178, g: 158, b: 137 },
];

/**
 * 手绘石头模板：`.` 是缝（留空，不给石头描边），`h` 顶高光、`b` 石身、`s` 底暗边。
 * 每种宽度两版，第二版缺右下角；四角只各剪 1–2 px，剪多了接缝会连成暗斑。
 */
const COBBLE_TEMPLATES = [
  [
    "..hhhhhhhh..",
    ".hhhhhhhhhh.",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    ".ssssssssss.",
  ],
  [
    "..hhhhhhhh..",
    ".hhhhhhhhhh.",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbbbbbb..",
    "..ssssssss..",
  ],
  [
    "..hhhhhhhhhhhh..",
    ".hhhhhhhhhhhhhh.",
    "bbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbb",
    ".ssssssssssssss.",
  ],
  [
    "..hhhhhhhhhhhh..",
    ".hhhhhhhhhhhhhh.",
    "bbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbb..",
    "..ssssssssssss..",
  ],
  [
    "..hhhhhhhhhhhhhhhh..",
    ".hhhhhhhhhhhhhhhhhh.",
    "bbbbbbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbbbbbb",
    ".ssssssssssssssssss.",
  ],
  [
    "..hhhhhhhhhhhhhhhh..",
    ".hhhhhhhhhhhhhhhhhh.",
    "bbbbbbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbbbbbb",
    "bbbbbbbbbbbbbbbbbb..",
    "..ssssssssssssssss..",
  ],
] as const;

/** 土路：踩实的深色、常用色、干土亮色。取值按整图 key-art-03 的土路亮度分位抽。 */
const DIRT_COLORS: RgbColor[] = [
  { r: 159, g: 119, b: 72 },
  { r: 199, g: 150, b: 77 },
  { r: 214, g: 166, b: 83 },
];

/** 直接写一个像素的 RGB，alpha 固定不透明。 */
function setPixel(image: RgbaImage, x: number, y: number, color: RgbColor): void {
  const dst = (y * image.width + x) * 4;
  image.data[dst] = color.r;
  image.data[dst + 1] = color.g;
  image.data[dst + 2] = color.b;
  image.data[dst + 3] = 255;
}

/** 画一条土路：按到折线的距离判定落点，边缘一像素踩实，内部掺少量亮土颗粒。 */
function drawDirtStroke(image: RgbaImage, stroke: GroundStroke): void {
  const half = stroke.width / 2;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of stroke.points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  forEachPixel(image, minX - half - 1, minY - half - 1, maxX + half + 1, maxY + half + 1, (x, y) => {
    const distance = distanceToPolyline(x + 0.5, y + 0.5, stroke.points);
    if (distance > half) return;
    const tone = distance > half - 1.2 ? 0 : hash2(x, y, 7) < 0.18 ? 2 : 1;
    setPixel(image, x, y, DIRT_COLORS[tone]!);
  });
}

/**
 * 盖一颗鹅卵石：按宽度挑模板（每种宽度两版，缺角版随机出现），逐像素落色，模板里的 `.` 留空当缝。
 * 石身二选一、顶高光一档、约一成石头换亮帽，另有约 3% 的石头带一道裂缝，避免整条街一个样。
 */
function stampStone(
  image: RgbaImage,
  isStone: (x: number, y: number) => boolean,
  x0: number,
  y0: number,
  row: number,
  column: number,
  width: number,
): void {
  const base = width === 12 ? 0 : width === 16 ? 2 : 4;
  const variant = hash2(row, column, 12) < 0.5 ? 0 : 1;
  const template = COBBLE_TEMPLATES[base + variant]!;
  const mirror = hash2(row, column, 15) < 0.5;
  const bodyTone = hash2(row, column, 13) < 0.55 ? 2 : 3;
  // 约三成石头不放顶高光，直接把顶行并进石身，免得整条街横着一条条亮带。
  const highlightTone =
    hash2(row, column, 14) < 0.12 ? 5 : hash2(row, column, 18) < 0.35 ? bodyTone : 4;
  for (let ty = 0; ty < template.length; ty++) {
    const line = template[ty]!;
    for (let tx = 0; tx < line.length; tx++) {
      const symbol = line[mirror ? line.length - 1 - tx : tx];
      if (symbol === ".") continue;
      const x = x0 + tx;
      const y = y0 + ty;
      if (!isStone(x, y)) continue;
      const tone = symbol === "h" ? highlightTone : symbol === "s" ? 1 : bodyTone;
      setPixel(image, x, y, STONE_COLORS[tone]!);
    }
  }
  if (hash2(row, column, 16) < 0.03) {
    const crackX = x0 + 2 + Math.floor(hash2(row, column, 17) * (width - 4));
    for (let ty = 1; ty < COBBLE_HEIGHT - 1; ty++) {
      if (!isStone(crackX, y0 + ty)) continue;
      setPixel(image, crackX, y0 + ty, STONE_COLORS[0]!);
    }
  }
}

/**
 * 画一整片鹅卵石铺装：代码排错缝石排，形状用手绘模板盖章，颜色只走 STONE_COLORS 一张表。
 * 步距 = 石宽 + 1，石缝恒为 1 px，不会出现阈值法那种宽窄不一或四角叠成暗斑。
 * 主街与广场按并集处理，共用一套行网格与一条路缘，交界处不会多出一条假路缘。
 * 排布按地图像素绝对坐标取哈希，两块矩形拼接时纹路对得上。
 */
function drawStoneArea(image: RgbaImage, rects: GroundRect[]): void {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const rect of rects) {
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.width - 1);
    maxY = Math.max(maxY, rect.y + rect.height - 1);
  }
  const isStone = (x: number, y: number): boolean => rects.some((rect) => rectContains(rect, x, y));

  const rows = Math.ceil((maxY - minY + 1) / COBBLE_ROW_PITCH);
  for (let row = 0; row < rows; row++) {
    const y = minY + row * COBBLE_ROW_PITCH;
    let cursor = minX - COBBLE_PHASES[row % COBBLE_PHASES.length]!;
    while (cursor < maxX) {
      const widthRoll = hash2(row, cursor, 11);
      const width = COBBLE_WIDTHS[widthRoll < 0.3 ? 0 : widthRoll < 0.8 ? 1 : 2]!;
      stampStone(image, isStone, cursor, y, row, cursor, width);
      cursor += width + 1; // +1 是石缝，缝宽由构造保证
    }
  }

  // 路缘：外圈 1 px 是缝色，里圈 1 px 一整条石板色，把被截断的石头全部接住。
  forEachPixel(image, minX, minY, maxX, maxY, (x, y) => {
    if (!isStone(x, y)) return;
    const onCurb =
      !isStone(x - 1, y) || !isStone(x + 1, y) || !isStone(x, y - 1) || !isStone(x, y + 1);
    if (onCurb) {
      setPixel(image, x, y, STONE_COLORS[0]!);
      return;
    }
    const insideCurb =
      !isStone(x - 2, y) || !isStone(x + 2, y) || !isStone(x, y - 2) || !isStone(x, y + 2);
    if (insideCurb) setPixel(image, x, y, STONE_COLORS[2]!);
  });
}

/** 不含水的一层：草地、土路、石板主街与广场。四帧共用这一层，避免重复画四遍草地。 */
function bakeGroundBase(): RgbaImage {
  const ground: RgbaImage = {
    width: MAP_WIDTH,
    height: MAP_HEIGHT,
    data: new Uint8ClampedArray(MAP_WIDTH * MAP_HEIGHT * 4),
  };
  paintGrass(ground);
  for (const path of DIRT_PATHS) drawDirtStroke(ground, path);
  drawStoneArea(ground, [MAIN_STREET, PLAZA]);
  return ground;
}

/** 烘一帧完整地面：在不含水的那一层上画溪流与岸线，`frame` 只决定水面波纹的相位。 */
export function bakeGroundFrame(frame: number): RgbaImage {
  const ground = bakeGroundBase();
  paintStream(ground, STREAM, frame, GROUND_FRAME_COUNT);
  return ground;
}

/**
 * 烘全部水面动画帧。四帧的草地、石板与岸线逐像素一致，只有水面波纹不同，
 * 播放时岸不动、水在流。
 */
export function bakeGroundFrames(): RgbaImage[] {
  const base = bakeGroundBase();
  return Array.from({ length: GROUND_FRAME_COUNT }, (_, frame) => {
    const ground: RgbaImage = {
      width: MAP_WIDTH,
      height: MAP_HEIGHT,
      data: new Uint8ClampedArray(base.data),
    };
    paintStream(ground, STREAM, frame, GROUND_FRAME_COUNT);
    return ground;
  });
}

/** 统计不透明像素的颜色数，命令行与测试共用。 */
export function countOpaqueColors(image: RgbaImage): number {
  const colors = new Set<number>();
  for (let i = 0; i < image.data.length; i += 4) {
    if (image.data[i + 3] === 0) continue;
    colors.add(rgbKey(image.data[i]!, image.data[i + 1]!, image.data[i + 2]!));
  }
  return colors.size;
}
