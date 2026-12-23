/**
 * 单件素材的像素化纯函数：纯色底抠图、透明边裁剪、最近邻/区域平均缩放、统一调色板量化，
 * 以及拉伸到指定尺寸的最近邻补位。所有函数只吃 RGBA 像素图、吐出新的 RGBA 像素图，不碰磁盘。
 */
import type { RgbaImage } from "ply2d";
import { rgbKey, type RgbColor } from "./color.ts";

/** 非透明像素的包围盒，坐标按像素闭区间计（x1、y1 都包含在盒内）。 */
export interface SpriteBounds {
  /** 最左非透明像素的 x 坐标。 */
  x0: number;
  /** 最上非透明像素的 y 坐标。 */
  y0: number;
  /** 最右非透明像素的 x 坐标。 */
  x1: number;
  /** 最下非透明像素的 y 坐标。 */
  y1: number;
}

/** 下采样方式：`nearest` 守住单件硬边，`box` 用区域平均抹平地面底图这类大面积的颗粒。 */
export type DownsampleMode = "nearest" | "box";

/** 像素化流水线的参数：可选抠底色、降采样方式、限定框与颜色上限。 */
export interface PixelateOptions {
  /** 纯色底的底色；不传则跳过抠图。 */
  keyColor?: RgbColor | undefined;
  /** 对底色偏向的容忍度，默认 0。 */
  keyTolerance?: number | undefined;
  /** 下采样方式，默认 `nearest`；地面底图这类大面积图像用 `box`。 */
  downsample?: DownsampleMode | undefined;
  /** 处理后精灵的最大宽度（逻辑像素）。 */
  maxWidth: number;
  /** 处理后精灵的最大高度（逻辑像素）。 */
  maxHeight: number;
  /** 统一调色板的最大颜色数。 */
  maxColors: number;
}

/** 复制一张像素图，后续修改不会回写输入。 */
function copyImage(image: RgbaImage): RgbaImage {
  return {
    width: image.width,
    height: image.height,
    data: new Uint8ClampedArray(image.data),
  };
}

/**
 * 判断像素是否偏向纯色底：底色中高亮通道取最小值，减去低亮通道取最大值。
 * 例如洋红底（255,0,255）的偏向值为 min(r,b) - g，背景明显为正、自然色前景通常不为正。
 */
function keyDominance(r: number, g: number, b: number, keyColor: RgbColor): number {
  // 逐通道记录「像素值 + 底色值」，用于挑出底色里该高该低的通道。
  const channels: Array<[number, number]> = [
    [r, keyColor.r],
    [g, keyColor.g],
    [b, keyColor.b],
  ];
  let minHigh = Infinity;
  let maxLow = -Infinity;
  for (const [value, keyValue] of channels) {
    if (keyValue >= 128) {
      // 底色里偏亮的通道：取最小值，这些通道都应接近 255。
      if (value < minHigh) minHigh = value;
    } else {
      // 底色里偏暗的通道：取最大值，这些通道都应接近 0。
      if (value > maxLow) maxLow = value;
    }
  }
  if (minHigh === Infinity || maxLow === -Infinity) return -Infinity;
  return minHigh - maxLow;
}

/**
 * 按纯色底抠图：偏向值超过容忍度的像素（含被前景包围的同色洞）变为透明，其余像素保持原样。
 * 透明像素的 RGB 一并清零，避免后续缩放或合成时带回底色。
 */
export function removeSolidBackground(image: RgbaImage, keyColor: RgbColor, tolerance = 0): RgbaImage {
  const result = copyImage(image);
  const data = result.data;
  for (let i = 0; i < data.length; i += 4) {
    // 原本就透明的像素顺手清掉 RGB，防止半透明边缘被底色污染。
    if (data[i + 3] === 0) {
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      continue;
    }
    if (keyDominance(data[i]!, data[i + 1]!, data[i + 2]!, keyColor) > tolerance) {
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 0;
    }
  }
  return result;
}

/** 找出非透明像素的包围盒；全透明时返回 null。 */
export function opaqueBounds(image: RgbaImage): SpriteBounds | null {
  // 初始框反过来放：左/上取大值，右/下取小值，扫到像素再收紧。
  let x0 = image.width;
  let y0 = image.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (image.data[(y * image.width + x) * 4 + 3] === 0) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  // 一个非透明像素都没扫到时 x1 仍小于 x0。
  if (x1 < x0) return null;
  return { x0, y0, x1, y1 };
}

/** 把包围盒裁成具体像素：越界部分按透明处理。 */
export function cropToBounds(image: RgbaImage, bounds: SpriteBounds): RgbaImage {
  const width = bounds.x1 - bounds.x0 + 1;
  const height = bounds.y1 - bounds.y0 + 1;
  if (width < 1 || height < 1) {
    throw new RangeError(`裁剪框必须非空，收到 ${bounds.x0},${bounds.y0}..${bounds.x1},${bounds.y1}`);
  }
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const srcY = bounds.y0 + y;
    // 源行越界时整行保持透明，不强行补边。
    if (srcY < 0 || srcY >= image.height) continue;
    for (let x = 0; x < width; x++) {
      const srcX = bounds.x0 + x;
      if (srcX < 0 || srcX >= image.width) continue;
      const src = (srcY * image.width + srcX) * 4;
      const dst = (y * width + x) * 4;
      data[dst] = image.data[src] ?? 0;
      data[dst + 1] = image.data[src + 1] ?? 0;
      data[dst + 2] = image.data[src + 2] ?? 0;
      data[dst + 3] = image.data[src + 3] ?? 0;
    }
  }
  return { width, height, data };
}

/** 裁掉四周的全透明边；全透明时原样返回副本。 */
export function cropToOpaqueBounds(image: RgbaImage): RgbaImage {
  const bounds = opaqueBounds(image);
  if (!bounds) return copyImage(image);
  return cropToBounds(image, bounds);
}

/** 多帧非透明像素的并集包围盒；全部透明时返回 null。 */
export function unionOpaqueBounds(images: RgbaImage[]): SpriteBounds | null {
  let result: SpriteBounds | null = null;
  for (const image of images) {
    const bounds = opaqueBounds(image);
    // 全透明帧不参与并集，免得把其他帧的框扩成全透明区域。
    if (!bounds) continue;
    result = result
      ? {
          x0: Math.min(result.x0, bounds.x0),
          y0: Math.min(result.y0, bounds.y0),
          x1: Math.max(result.x1, bounds.x1),
          y1: Math.max(result.y1, bounds.y1),
        }
      : bounds;
  }
  return result;
}

/**
 * 最近邻下采样：每个目标像素取对应源区域中心点的颜色，不混合、保留透明通道。
 * 目标尺寸大于源尺寸时同样按最近邻取样。
 */
export function downsampleNearest(image: RgbaImage, width: number, height: number): RgbaImage {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new RangeError(`目标尺寸必须是正整数，收到 ${width}x${height}`);
  }
  if (image.width === width && image.height === height) return copyImage(image);
  const data = new Uint8ClampedArray(width * height * 4);
  // 目标像素中心落在源图的坐标按比例换算。
  const scaleX = image.width / width;
  const scaleY = image.height / height;
  for (let y = 0; y < height; y++) {
    const srcY = Math.min(image.height - 1, Math.floor((y + 0.5) * scaleY));
    for (let x = 0; x < width; x++) {
      const srcX = Math.min(image.width - 1, Math.floor((x + 0.5) * scaleX));
      const src = (srcY * image.width + srcX) * 4;
      const dst = (y * width + x) * 4;
      if (image.data[src + 3] === 0) continue;
      data[dst] = image.data[src] ?? 0;
      data[dst + 1] = image.data[src + 1] ?? 0;
      data[dst + 2] = image.data[src + 2] ?? 0;
      data[dst + 3] = image.data[src + 3] ?? 0;
    }
  }
  return { width, height, data };
}

/**
 * 把精灵按最近邻拉伸到指定尺寸，用于必须正好盖住整格占位的素材（例如木桥强制成 48×16）。
 * 与 `downsampleNearest` 的中心取样不同，这里按左对齐取样：目标第 n 个像素取源图
 * `floor(n * 源长 / 目标长)`，保证拉伸后最左、最右像素仍对应源图两端。
 */
export function stretchNearest(image: RgbaImage, width: number, height: number): RgbaImage {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new RangeError(`目标尺寸必须是正整数，收到 ${width}x${height}`);
  }
  if (image.width === width && image.height === height) return copyImage(image);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    // 目标行映射回源行，越界钳到最底行。
    const srcY = Math.min(image.height - 1, Math.floor((y * image.height) / height));
    for (let x = 0; x < width; x++) {
      // 目标列映射回源列，越界钳到最右列。
      const srcX = Math.min(image.width - 1, Math.floor((x * image.width) / width));
      const src = (srcY * image.width + srcX) * 4;
      const dst = (y * width + x) * 4;
      if (image.data[src + 3] === 0) continue;
      data[dst] = image.data[src] ?? 0;
      data[dst + 1] = image.data[src + 1] ?? 0;
      data[dst + 2] = image.data[src + 2] ?? 0;
      data[dst + 3] = image.data[src + 3] ?? 0;
    }
  }
  return { width, height, data };
}

/**
 * 源像素在某个目标坐标上的覆盖权重：目标像素 t 覆盖源区间 [t*scale, (t+1)*scale)，
 * 与源像素 s 的覆盖长度就是权重，非整数倍缩放时两端像素按比例计入。
 */
function coverageWeights(sourceLength: number, targetLength: number): Array<Array<[number, number]>> {
  const scale = sourceLength / targetLength;
  const result: Array<Array<[number, number]>> = [];
  for (let target = 0; target < targetLength; target++) {
    // 当前目标像素覆盖源图的半开区间 [start, end)。
    const start = target * scale;
    const end = (target + 1) * scale;
    const entries: Array<[number, number]> = [];
    for (let source = Math.floor(start); source < sourceLength && source < end; source++) {
      const overlap = Math.min(end, source + 1) - Math.max(start, source);
      if (overlap > 0) entries.push([source, overlap]);
    }
    result.push(entries);
  }
  return result;
}

/**
 * 区域平均下采样：每个目标像素取所覆盖源区域的平均颜色，适合地面底图这类大面积图像。
 * 最近邻在 6×6 的源块里只取 1 个像素，会把原图的颗粒放大成雪花噪点；区域平均把颗粒抹平。
 * 颜色按 alpha 前置乘后平均，透明像素不会给边缘染上黑边；放大时按子像素覆盖面积取样。
 */
export function downsampleBox(image: RgbaImage, width: number, height: number): RgbaImage {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new RangeError(`目标尺寸必须是正整数，收到 ${width}x${height}`);
  }
  if (image.width === width && image.height === height) return copyImage(image);
  const data = new Uint8ClampedArray(width * height * 4);
  // 预先算好每行、每列覆盖了源图的哪些像素与各自权重。
  const columns = coverageWeights(image.width, width);
  const rows = coverageWeights(image.height, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let area = 0;
      let alphaSum = 0;
      let redSum = 0;
      let greenSum = 0;
      let blueSum = 0;
      for (const [sourceY, rowWeight] of rows[y]!) {
        for (const [sourceX, columnWeight] of columns[x]!) {
          const weight = rowWeight * columnWeight;
          area += weight;
          const src = (sourceY * image.width + sourceX) * 4;
          const alpha = (image.data[src + 3] ?? 0) / 255;
          // 全透明像素不参与颜色平均，只计入覆盖面积。
          if (alpha === 0) continue;
          alphaSum += alpha * weight;
          redSum += (image.data[src] ?? 0) * alpha * weight;
          greenSum += (image.data[src + 1] ?? 0) * alpha * weight;
          blueSum += (image.data[src + 2] ?? 0) * alpha * weight;
        }
      }
      if (area === 0 || alphaSum === 0) continue;
      const dst = (y * width + x) * 4;
      data[dst] = Math.round(redSum / alphaSum);
      data[dst + 1] = Math.round(greenSum / alphaSum);
      data[dst + 2] = Math.round(blueSum / alphaSum);
      data[dst + 3] = Math.round((alphaSum / area) * 255);
    }
  }
  return { width, height, data };
}

/** 中位切分用的颜色盒：一组颜色以及其中跨度最大的通道。 */
interface ColorBox {
  /** 盒内全部不透明像素的颜色。 */
  entries: RgbColor[];
  /** 盒内跨度最大通道的极差，用来挑下一个要切的盒。 */
  range: number;
  /** 跨度最大的通道名，切分时按它排序。 */
  channel: "r" | "g" | "b";
}

/** 按盒内各通道极差找出跨度最大的通道，作为切分方向。 */
function makeBox(entries: RgbColor[]): ColorBox {
  // 四轮极值初始化：最小值从 255 起、最大值从 0 起。
  let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
  for (const entry of entries) {
    if (entry.r < minR) minR = entry.r;
    if (entry.r > maxR) maxR = entry.r;
    if (entry.g < minG) minG = entry.g;
    if (entry.g > maxG) maxG = entry.g;
    if (entry.b < minB) minB = entry.b;
    if (entry.b > maxB) maxB = entry.b;
  }
  const spans: Array<[ColorBox["channel"], number]> = [
    ["r", maxR - minR],
    ["g", maxG - minG],
    ["b", maxB - minB],
  ];
  // 极差降序排，排第一的就是跨度最大的通道。
  spans.sort((a, b) => b[1] - a[1]);
  const primary = spans[0]!;
  return { entries, range: primary[1], channel: primary[0] };
}

/** 把一盒颜色平均成一个代表色。 */
function averageColor(entries: RgbColor[]): RgbColor {
  let r = 0, g = 0, b = 0;
  for (const entry of entries) {
    r += entry.r;
    g += entry.g;
    b += entry.b;
  }
  const n = entries.length;
  return { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) };
}

/** 调色板查询表：颜色数没超上限时不下切、直接原样返回。 */
interface PaletteLookup {
  /** 输入颜色数不超过上限时为 null，表示无需量化。 */
  palette: RgbColor[] | null;
  /** 源颜色键到量化后颜色的缓存，避免同一颜色反复找最近色。 */
  lookup: Map<number, RgbColor>;
}

/** 用中位切分把多帧的不透明像素一起切成不超过 `maxColors` 个颜色盒。 */
function buildPalette(images: RgbaImage[], maxColors: number): PaletteLookup {
  const opaque: RgbColor[] = [];
  const unique = new Set<number>();
  for (const image of images) {
    for (let i = 0; i < image.data.length; i += 4) {
      if (image.data[i + 3] === 0) continue;
      const r = image.data[i] ?? 0;
      const g = image.data[i + 1] ?? 0;
      const b = image.data[i + 2] ?? 0;
      opaque.push({ r, g, b });
      unique.add(rgbKey(r, g, b));
    }
  }
  // 颜色本来就够少时不用量化，也省得平白改色。
  if (unique.size <= maxColors) return { palette: null, lookup: new Map() };

  let boxes: ColorBox[] = [makeBox(opaque)];
  while (boxes.length < maxColors) {
    // 找还能继续切、且跨度最大的颜色盒；全部盒只剩一种颜色就提前收工。
    let splitIndex = -1;
    let bestRange = 0;
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i]!.entries.length > 1 && boxes[i]!.range > bestRange) {
        bestRange = boxes[i]!.range;
        splitIndex = i;
      }
    }
    if (splitIndex < 0) break;
    const box = boxes[splitIndex]!;
    const channel = box.channel;
    const sorted = box.entries.slice().sort((a, b) => a[channel] - b[channel]);
    const mid = sorted.length >> 1;
    boxes.splice(splitIndex, 1, makeBox(sorted.slice(0, mid)), makeBox(sorted.slice(mid)));
  }

  return { palette: boxes.map((box) => averageColor(box.entries)), lookup: new Map() };
}

/** 把图像里的每个不透明像素映射到最近似调色板颜色，透明像素保持不变。 */
function mapToPalette(image: RgbaImage, { palette, lookup }: PaletteLookup): RgbaImage {
  const result = copyImage(image);
  if (!palette) return result;
  for (let i = 0; i < result.data.length; i += 4) {
    if (result.data[i + 3] === 0) continue;
    const r = result.data[i] ?? 0;
    const g = result.data[i + 1] ?? 0;
    const b = result.data[i + 2] ?? 0;
    const key = rgbKey(r, g, b);
    let mapped = lookup.get(key);
    if (!mapped) {
      // 缓存里没有这个源颜色：在调色板里找欧氏距离最近的一色并记入缓存。
      let best = palette[0]!;
      let bestDistance = Infinity;
      for (const color of palette) {
        const dr = color.r - r, dg = color.g - g, db = color.b - b;
        const distance = dr * dr + dg * dg + db * db;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = color;
        }
      }
      mapped = best;
      lookup.set(key, mapped);
    }
    result.data[i] = mapped.r;
    result.data[i + 1] = mapped.g;
    result.data[i + 2] = mapped.b;
  }
  return result;
}

/**
 * 用中位切分（median cut）把非透明像素的颜色统一到最多 `maxColors` 色的调色板。
 * 只量化 RGB，透明像素原样保留，透明通道不变。
 */
export function quantizeColors(image: RgbaImage, maxColors: number): RgbaImage {
  if (!Number.isInteger(maxColors) || maxColors < 1) {
    throw new RangeError(`maxColors 必须是正整数，收到 ${maxColors}`);
  }
  return mapToPalette(image, buildPalette([image], maxColors));
}

/**
 * 单件像素化流水线：可选纯色底抠图 → 裁掉透明边 → 保持宽高比缩到限定框内（最近邻或区域平均）→ 统一调色板量化。
 * 输出可直接按 1:1 逻辑像素放到 320×180 场景画布上。
 */
export function pixelateSprite(image: RgbaImage, options: PixelateOptions): RgbaImage {
  const [first] = pixelateFrames([image], options);
  if (!first) throw new Error("像素化流水线没有产出精灵");
  return first;
}

/**
 * 多帧同构图精灵的像素化流水线：各帧分别抠图，之后共用并集包围盒裁剪、
 * 同一缩放比例与同一降采样方式下采样、同一套调色板量化，保证交替显示时轮廓与配色都对齐。
 */
export function pixelateFrames(images: RgbaImage[], options: PixelateOptions): RgbaImage[] {
  const { keyColor, keyTolerance = 0, downsample = "nearest", maxWidth, maxHeight, maxColors } = options;
  if (images.length === 0) throw new RangeError("至少需要一帧图像");
  if (downsample !== "nearest" && downsample !== "box") {
    throw new RangeError(`downsample 只支持 nearest 或 box，收到 ${String(downsample)}`);
  }
  if (!Number.isInteger(maxWidth) || !Number.isInteger(maxHeight) || maxWidth < 1 || maxHeight < 1) {
    throw new RangeError(`精灵最大尺寸必须是正整数，收到 ${maxWidth}x${maxHeight}`);
  }
  if (!Number.isInteger(maxColors) || maxColors < 1) {
    throw new RangeError(`maxColors 必须是正整数，收到 ${maxColors}`);
  }

  // 每帧先各自抠掉纯色底；没有指定底色就原样进入后续步骤。
  const keyed = images.map((image) => (keyColor ? removeSolidBackground(image, keyColor, keyTolerance) : image));
  const bounds = unionOpaqueBounds(keyed);
  // 全部透明时没有可裁的框，各帧原样复制返回。
  if (!bounds) return keyed.map(copyImage);
  const boxWidth = bounds.x1 - bounds.x0 + 1;
  const boxHeight = bounds.y1 - bounds.y0 + 1;
  // 只缩小不放大：按限定框的宽高比例取最小缩放比，至少留 1 像素。
  const scale = Math.min(1, maxWidth / boxWidth, maxHeight / boxHeight);
  const width = Math.max(1, Math.min(maxWidth, Math.round(boxWidth * scale)));
  const height = Math.max(1, Math.min(maxHeight, Math.round(boxHeight * scale)));

  const sampler = downsample === "box" ? downsampleBox : downsampleNearest;
  const downsampled = keyed.map((image) =>
    sampler(cropToBounds(image, bounds), width, height),
  );
  // 多帧共用一套调色板，避免同一颜色在不同帧被量化成两种色。
  const palette = buildPalette(downsampled, maxColors);
  return downsampled.map((frame) => mapToPalette(frame, palette));
}
