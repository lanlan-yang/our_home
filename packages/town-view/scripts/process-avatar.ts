/**
 * 分层化身素材处理命令行工具：从 manifest 读取某件化身素材的处理参数，
 * 把 1024×1024 的洋红底原图对齐、抠成各层精灵并写出到素材目录（或指定目录）。
 * 基础身体层用 canvas-place：抠底后按统一缩放摆到 40×56 画布；
 * 其余层用 layer-diff：与基础原图做像素差分，按层区域过滤后提取成透明底叠层，
 * 发型与服装再按调色板生成发色/主色变体。参数全部留在 manifest 里，可重复处理。
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { RgbaImage } from "ply2d";
import { decodePng, encodePng } from "ply2d/importers/png";
import type { RgbColor } from "../src/color.ts";
import { opaqueBounds, quantizeColors, removeSolidBackground, type SpriteBounds } from "../src/pixelate.ts";

/** manifest 中的差分区域参数。 */
interface AvatarRegion {
  /** 区域左上角横坐标（含）。 */
  x0: number;
  /** 区域左上角纵坐标（含）。 */
  y0: number;
  /** 区域右下角横坐标（含）。 */
  x1: number;
  /** 区域右下角纵坐标（含）。 */
  y1: number;
  /** 与基础画布的颜色距离阈值，超过才算改动像素。 */
  threshold: number;
  /** 连通组件最小像素数，小于它的噪点会被丢掉。 */
  minComponent: number;
  /** 形态学闭运算半径，用来补浅色布料之间的细缝。 */
  closeRadius: number;
  /** 是否填充被掩码包围的封闭空洞（服装压住同色内衫时用）。 */
  fillHoles: boolean;
}

/** manifest 中的换色参数。 */
interface AvatarRecolor {
  /** 是否只给低饱和浅色布料换色（服装用 true，头发与胡茬用 false）。 */
  fabricOnly: boolean;
  /** 默认颜色 id，写 sprite.png 时用它。 */
  defaultColor: string;
  /** 颜色 id 到 5 阶明暗色带的映射。 */
  palettes: Record<string, string[]>;
}

/** manifest 中一件化身素材的 processing 字段。 */
interface AvatarProcessing {
  /** 处理脚本标识，固定为 scripts/process-avatar.ts。 */
  script: string;
  /** 处理方式：基础层摆画布或分层差分提取。 */
  method: "canvas-place" | "layer-diff";
  /** 分层差分时参照的基础素材 id。 */
  base?: string;
  /** 纯色背景颜色，形如 #FF00FF。 */
  keyColor: string;
  /** 纯色背景抠图容忍度。 */
  keyTolerance: number;
  /** 下采样方式，目前固定为最近邻。 */
  downsample: "nearest";
  /** 基础身体在画布上的目标高度。 */
  baseHeight: number;
  /** 统一画布宽度。 */
  canvasWidth: number;
  /** 统一画布高度。 */
  canvasHeight: number;
  /** 统一锚点横坐标（底边中心）。 */
  anchorX: number;
  /** 统一锚点纵坐标（最底行）。 */
  anchorY: number;
  /** 层精灵调色板颜色上限。 */
  maxColors: number;
  /** 是否把提取出的层左右镜像后输出，用来纠正生成素材的朝向。 */
  mirrorX?: boolean;
  /** 用另一件发型素材的精灵补齐本层缺少的头顶与发际线覆盖。 */
  capFrom?: string;
  /** 对齐搜索允许的最大位移像素数。 */
  alignSearch?: number;
  /** 从哪一行开始用身体像素判断对齐。 */
  alignFromY?: number;
  /** 身体像素对齐时的同色阈值。 */
  alignThreshold?: number;
  /** 差分区域。 */
  region?: AvatarRegion;
  /** 换色参数；没有则直接输出量化后的层。 */
  recolor?: AvatarRecolor;
}

/** manifest 里我们关心的最小字段集合。 */
interface ManifestAsset {
  /** 素材 id，也是目录名。 */
  id: string;
  /** 素材类型。 */
  type: string;
  /** 处理参数。 */
  processing?: AvatarProcessing;
}

/** manifest 顶层结构。 */
interface Manifest {
  /** manifest 版本。 */
  version: number;
  /** 素材条目列表。 */
  assets: ManifestAsset[];
}

/** 命令行参数。 */
interface CliOptions {
  /** 要处理的素材 id。 */
  name: string;
  /** 输出目录；不传时写回素材库里的素材目录。 */
  outDir?: string;
}

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const PACKAGE_DIR = resolve(SCRIPT_DIR, "..");
const ASSETS_DIR = join(PACKAGE_DIR, "assets");
const MANIFEST_PATH = join(ASSETS_DIR, "manifest.json");
const LIBRARY_DIR = join(ASSETS_DIR, "library");

const USAGE = `用法：npm run process:avatar -w @our-town/town-view -- --name <素材 id> [--out-dir <输出目录>]

  --name      manifest 里的化身素材 id，如 avatar-hair-short
  --out-dir   可选，精灵输出目录；不传时写回素材库中对应素材目录
  处理参数全部从 manifest 的 processing 字段读取，保证可重复处理。`;

/** 解析命令行参数。 */
function parseCli(argv: string[]): CliOptions {
  let name: string | undefined;
  let outDir: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--name") name = argv[++i];
    else if (arg === "--out-dir") outDir = argv[++i];
    else if (arg === "--help" || arg === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else throw new Error(`未知参数 ${arg ?? ""}\n${USAGE}`);
  }
  if (!name) throw new Error(`缺少 --name\n${USAGE}`);
  return outDir ? { name, outDir } : { name };
}

/** 解析 #RRGGBB 或 RRGGBB 颜色。 */
function parseHex(hex: string): RgbColor {
  const value = hex.replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(value)) throw new Error(`颜色需要 6 位十六进制，收到 ${hex}`);
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  };
}

/** 校验并读入 manifest。 */
async function loadManifest(): Promise<Manifest> {
  return JSON.parse(await readFile(MANIFEST_PATH, "utf8")) as Manifest;
}

/** 读取一张 PNG 原图并按参数抠掉纯色背景。 */
async function readKeyedRaw(path: string, processing: AvatarProcessing): Promise<RgbaImage> {
  const raw = await decodePng(new Uint8Array(await readFile(path)));
  return removeSolidBackground(raw, parseHex(processing.keyColor), processing.keyTolerance);
}

/** 原图坐标到统一画布的换算参数：由基础身体在原图里的包围盒决定。 */
interface CanvasTransform {
  /** 基础身体在原图里的不透明包围盒。 */
  bounds: SpriteBounds;
  /** 原图到画布的缩放比例。 */
  scale: number;
  /** 基础身体在画布上的左边界。 */
  left: number;
  /** 基础身体在画布上的上边界。 */
  top: number;
}

/** 根据基础原图的不透明包围盒与 manifest 参数算出统一画布换算关系。 */
function createTransform(baseKeyed: RgbaImage, processing: AvatarProcessing): CanvasTransform {
  const bounds = opaqueBounds(baseKeyed);
  if (!bounds) throw new Error("基础身体原图抠底后没有不透明像素");
  const height = bounds.y1 - bounds.y0 + 1;
  const width = bounds.x1 - bounds.x0 + 1;
  const scale = processing.baseHeight / height;
  const placedWidth = Math.round(width * scale);
  const left = processing.anchorX - (placedWidth >> 1);
  const top = processing.anchorY - processing.baseHeight + 1;
  return { bounds, scale, left, top };
}

/** 按统一画布换算关系，从抠底原图里最近邻采样出一张透明底的 40×56 画布图。 */
function sampleToCanvas(raw: RgbaImage, transform: CanvasTransform, processing: AvatarProcessing): RgbaImage {
  const width = processing.canvasWidth;
  const height = processing.canvasHeight;
  const canvas: RgbaImage = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  const { bounds, scale, left, top } = transform;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // 取画布像素中心映射回原图的坐标，避免缩放后整体偏移半格。
      const rx = Math.floor(bounds.x0 + (x - left + 0.5) / scale);
      const ry = Math.floor(bounds.y0 + (y - top + 0.5) / scale);
      if (rx < 0 || ry < 0 || rx >= raw.width || ry >= raw.height) continue;
      const src = (ry * raw.width + rx) * 4;
      if (raw.data[src + 3] === 0) continue;
      const dst = (y * width + x) * 4;
      canvas.data[dst] = raw.data[src] ?? 0;
      canvas.data[dst + 1] = raw.data[src + 1] ?? 0;
      canvas.data[dst + 2] = raw.data[src + 2] ?? 0;
      canvas.data[dst + 3] = 255;
    }
  }
  return canvas;
}

/** 图像像素数据容器的联合类型：ply2d 解码结果可能是普通字节数组或钳制字节数组。 */
type PixelData = RgbaImage["data"];

/** 两张同尺寸画布在同一像素处的 RGB 欧氏距离。 */
function colorDistance(a: PixelData, ai: number, b: PixelData, bi: number): number {
  const dr = (a[ai] ?? 0) - (b[bi] ?? 0);
  const dg = (a[ai + 1] ?? 0) - (b[bi + 1] ?? 0);
  const db = (a[ai + 2] ?? 0) - (b[bi + 2] ?? 0);
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/** 在允许位移范围内搜索让基础身体下半身最贴合画布的偏移量；同分时优先保持零位移。 */
function findAlignment(
  baseRawCanvas: RgbaImage,
  variantCanvas: RgbaImage,
  processing: AvatarProcessing,
): { dx: number; dy: number } {
  const search = processing.alignSearch ?? 0;
  const fromY = processing.alignFromY ?? 0;
  const threshold = processing.alignThreshold ?? 40;
  const width = processing.canvasWidth;
  const height = processing.canvasHeight;
  const scoreAt = (dx: number, dy: number): number => {
    let match = 0;
    let mismatch = 0;
    let missing = 0;
    // 只在基础身体已有的下半身像素上比对：同色加分，错色和身体缺失扣分。
    for (let y = fromY; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const bi = (y * width + x) * 4;
        if (baseRawCanvas.data[bi + 3] === 0) continue;
        const sx = x - dx;
        const sy = y - dy;
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) {
          missing++;
          continue;
        }
        const vi = (sy * width + sx) * 4;
        if (variantCanvas.data[vi + 3] === 0) {
          missing++;
          continue;
        }
        if (colorDistance(baseRawCanvas.data, bi, variantCanvas.data, vi) <= threshold) match++;
        else mismatch++;
      }
    }
    return match - mismatch - missing;
  };
  let best = { dx: 0, dy: 0, score: scoreAt(0, 0) };
  for (let dy = -search; dy <= search; dy++) {
    for (let dx = -search; dx <= search; dx++) {
      if (dx === 0 && dy === 0) continue;
      const score = scoreAt(dx, dy);
      // 同分时保持零位移，只有严格更高分才采用偏移量，避免无意义的平移。
      if (score > best.score) best = { dx, dy, score };
    }
  }
  return { dx: best.dx, dy: best.dy };
}

/** 把画布平移整数像素，用来把变体对齐到基础身体。 */
function shiftCanvas(image: RgbaImage, dx: number, dy: number): RgbaImage {
  const { width, height } = image;
  const shifted: RgbaImage = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sx = x - dx;
      const sy = y - dy;
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
      const src = (sy * width + sx) * 4;
      const dst = (y * width + x) * 4;
      shifted.data[dst] = image.data[src] ?? 0;
      shifted.data[dst + 1] = image.data[src + 1] ?? 0;
      shifted.data[dst + 2] = image.data[src + 2] ?? 0;
      shifted.data[dst + 3] = image.data[src + 3] ?? 0;
    }
  }
  return shifted;
}

/** 把画布水平镜像，用来纠正生成素材的左右朝向。 */
function mirrorCanvasX(image: RgbaImage): RgbaImage {
  const { width, height } = image;
  const mirrored: RgbaImage = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = (y * width + (width - 1 - x)) * 4;
      const dst = (y * width + x) * 4;
      mirrored.data[dst] = image.data[src] ?? 0;
      mirrored.data[dst + 1] = image.data[src + 1] ?? 0;
      mirrored.data[dst + 2] = image.data[src + 2] ?? 0;
      mirrored.data[dst + 3] = image.data[src + 3] ?? 0;
    }
  }
  return mirrored;
}

/** 用另一件发型精灵补齐本层透明的头顶与发际线像素，已有像素保持不变。 */
function fillFromCap(layer: RgbaImage, cap: RgbaImage, processing: AvatarProcessing): RgbaImage {
  if (cap.width !== processing.canvasWidth || cap.height !== processing.canvasHeight) {
    throw new Error(`补齐发型的精灵尺寸 ${cap.width}x${cap.height} 与统一画布不一致`);
  }
  const merged: RgbaImage = { width: layer.width, height: layer.height, data: new Uint8ClampedArray(layer.data) };
  for (let i = 0; i < layer.data.length; i += 4) {
    if ((merged.data[i + 3] ?? 0) !== 0 || (cap.data[i + 3] ?? 0) === 0) continue;
    merged.data[i] = cap.data[i] ?? 0;
    merged.data[i + 1] = cap.data[i + 1] ?? 0;
    merged.data[i + 2] = cap.data[i + 2] ?? 0;
    merged.data[i + 3] = cap.data[i + 3] ?? 0;
  }
  return merged;
}

/** 丢点点连通域：8 邻域里连成一片的掩码像素，小于 minComponent 的整块丢弃。 */
function filterComponents(mask: Uint8Array, width: number, height: number, minComponent: number): void {
  const visited = new Uint8Array(width * height);
  for (let start = 0; start < width * height; start++) {
    if (!mask[start] || visited[start]) continue;
    // 用显式栈收集这一块连通域，不递归以免大块掩码爆栈。
    const stack = [start];
    const component: number[] = [];
    visited[start] = 1;
    while (stack.length > 0) {
      const current = stack.pop() as number;
      component.push(current);
      const cx = current % width;
      const cy = Math.floor(current / width);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (ox === 0 && oy === 0) continue;
          const nx = cx + ox;
          const ny = cy + oy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const ni = ny * width + nx;
          if (mask[ni] && !visited[ni]) {
            visited[ni] = 1;
            stack.push(ni);
          }
        }
      }
    }
    // 太小的孤立块当作编辑器抖动留下的噪点清掉，不进入层精灵。
    if (component.length < minComponent) {
      for (const index of component) mask[index] = 0;
    }
  }
}

/** 对掩码做一次 8 邻域二值闭运算（先膨胀后腐蚀），只允许在给定区域内生长。 */
function closeMask(mask: Uint8Array, width: number, height: number, region: AvatarRegion, radius: number): void {
  const dilate = (source: Uint8Array, steps: number): Uint8Array => {
    let current = source;
    for (let step = 0; step < steps; step++) {
      // 8 邻域膨胀：给区域内的空格子补上邻居的掩码值。
      const next = new Uint8Array(current);
      for (let y = region.y0; y <= region.y1; y++) {
        for (let x = region.x0; x <= region.x1; x++) {
          if (current[y * width + x]) continue;
          let near = false;
          for (let oy = -1; oy <= 1 && !near; oy++) {
            for (let ox = -1; ox <= 1 && !near; ox++) {
              const nx = x + ox;
              const ny = y + oy;
              if (nx < region.x0 || ny < region.y0 || nx > region.x1 || ny > region.y1) continue;
              if (current[ny * width + nx]) near = true;
            }
          }
          if (near) next[y * width + x] = 1;
        }
      }
      current = next;
    }
    return current;
  };
  const erode = (source: Uint8Array, steps: number): Uint8Array => {
    let current = source;
    for (let step = 0; step < steps; step++) {
      // 8 邻域腐蚀：邻域里只要有一个空格子就把这一格收回。
      const next = new Uint8Array(current);
      for (let y = region.y0; y <= region.y1; y++) {
        for (let x = region.x0; x <= region.x1; x++) {
          if (!current[y * width + x]) continue;
          let all = true;
          for (let oy = -1; oy <= 1 && all; oy++) {
            for (let ox = -1; ox <= 1 && all; ox++) {
              const nx = x + ox;
              const ny = y + oy;
              if (nx < region.x0 || ny < region.y0 || nx > region.x1 || ny > region.y1) continue;
              if (!current[ny * width + nx]) all = false;
            }
          }
          if (!all) next[y * width + x] = 0;
        }
      }
      current = next;
    }
    return current;
  };
  // 先膨胀补上细缝，再腐蚀还原原有边缘厚度，避免浅色布料之间留下细洞。
  const closed = erode(dilate(mask, radius), radius);
  mask.set(closed);
}

/** 从画布边界向内做四邻域泛洪，没被泛洪到又不是掩码的格子就是封闭空洞，补进掩码。 */
function fillMaskHoles(mask: Uint8Array, width: number, height: number): void {
  const outside = new Uint8Array(width * height);
  const queue: number[] = [];
  const push = (index: number): void => {
    if (!mask[index] && !outside[index]) {
      outside[index] = 1;
      queue.push(index);
    }
  };
  // 从四条边开始四邻域泛洪，能走到的格子都属于掩码外部。
  for (let x = 0; x < width; x++) {
    push(x);
    push((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    push(y * width);
    push(y * width + width - 1);
  }
  let head = 0;
  while (head < queue.length) {
    const current = queue[head++] as number;
    const cx = current % width;
    const cy = Math.floor(current / width);
    if (cx > 0) push(current - 1);
    if (cx < width - 1) push(current + 1);
    if (cy > 0) push(current - width);
    if (cy < height - 1) push(current + width);
  }
  // 没被泛洪到又不在掩码里的格子被掩码包围，属于封闭空洞，一并补进掩码。
  for (let index = 0; index < width * height; index++) {
    if (!outside[index] && !mask[index]) mask[index] = 1;
  }
}

/** 从变体画布中按差分区域提取出一张透明底叠层。 */
function extractLayer(
  baseRawCanvas: RgbaImage,
  variantCanvas: RgbaImage,
  processing: AvatarProcessing,
): RgbaImage {
  const region = processing.region;
  if (!region) throw new Error("layer-diff 处理缺少 region 参数");
  const width = processing.canvasWidth;
  const height = processing.canvasHeight;
  // 先对齐变体画布，再差分出这一层改动的像素，还原成单独可叠放的透明底图。
  const alignment = findAlignment(baseRawCanvas, variantCanvas, processing);
  const aligned = shiftCanvas(variantCanvas, alignment.dx, alignment.dy);
  const mask = new Uint8Array(width * height);
  // 区域内有改动的像素才进掩码：基础为空（新增头发/帽子）或颜色差异超过阈值。
  for (let y = region.y0; y <= region.y1; y++) {
    for (let x = region.x0; x <= region.x1; x++) {
      const i = (y * width + x) * 4;
      if (aligned.data[i + 3] === 0) continue;
      const baseAlpha = baseRawCanvas.data[i + 3] ?? 0;
      const changed =
        baseAlpha === 0 ||
        colorDistance(aligned.data, i, baseRawCanvas.data, i) > region.threshold;
      if (changed) mask[y * width + x] = 1;
    }
  }
  // 先清零星噪点，再按层类型需要做补缝和填洞。
  filterComponents(mask, width, height, region.minComponent);
  if (region.closeRadius > 0) closeMask(mask, width, height, region, region.closeRadius);
  if (region.fillHoles) fillMaskHoles(mask, width, height);
  // 把掩码内的变体像素拷进透明底画布，其余位置保持透明。
  const layer: RgbaImage = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  for (let index = 0; index < width * height; index++) {
    if (!mask[index]) continue;
    const i = index * 4;
    layer.data[i] = aligned.data[i] ?? 0;
    layer.data[i + 1] = aligned.data[i + 1] ?? 0;
    layer.data[i + 2] = aligned.data[i + 2] ?? 0;
    layer.data[i + 3] = aligned.data[i + 3] ?? 0;
  }
  return quantizeColors(layer, processing.maxColors);
}

/** 按换色参数把一张层精灵换成多个颜色变体：按选中像素的相对亮度落到 5 阶色带。 */
function recolorLayer(
  layer: RgbaImage,
  recolor: AvatarRecolor,
  width: number,
  height: number,
): Map<string, RgbaImage> {
  // 挑出要换色的像素：服装只选低饱和浅色主面料，头发与胡茬等则选全部不透明像素。
  const selected: number[] = [];
  for (let i = 0; i < width * height * 4; i += 4) {
    if (layer.data[i + 3] === 0) continue;
    const r = layer.data[i] ?? 0;
    const g = layer.data[i + 1] ?? 0;
    const b = layer.data[i + 2] ?? 0;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const saturation = max === 0 ? 0 : (max - min) / max;
    const lightness = (max + min) / 2 / 255;
    if (recolor.fabricOnly && !(saturation <= 0.4 && lightness >= 0.42)) continue;
    selected.push(i);
  }
  if (selected.length === 0) throw new Error("换色时没有选中任何像素，检查 fabricOnly 参数");
  // 按选中像素自身的亮度范围归一化，再映射到 5 阶明暗色带。
  const luminance = selected.map(
    (i) => 0.2126 * (layer.data[i] ?? 0) + 0.7152 * (layer.data[i + 1] ?? 0) + 0.0722 * (layer.data[i + 2] ?? 0),
  );
  const minLum = Math.min(...luminance);
  const maxLum = Math.max(...luminance);
  const variants = new Map<string, RgbaImage>();
  // 每个颜色 id 生成一张只替换选中像素、其余像素保持原样的变体。
  for (const [colorId, palette] of Object.entries(recolor.palettes)) {
    if (palette.length !== 5) throw new Error(`颜色 ${colorId} 的色带必须正好 5 阶`);
    const tones = palette.map(parseHex);
    const output: RgbaImage = { width, height, data: new Uint8ClampedArray(layer.data) };
    for (let k = 0; k < selected.length; k++) {
      const i = selected[k] as number;
      const t = maxLum === minLum ? 0.5 : ((luminance[k] ?? 0) - minLum) / (maxLum - minLum);
      // 亮度分档阈值与调色板的 5 阶一一对应。
      const bin = t < 0.18 ? 0 : t < 0.38 ? 1 : t < 0.6 ? 2 : t < 0.82 ? 3 : 4;
      const tone = tones[bin] as RgbColor;
      output.data[i] = tone.r;
      output.data[i + 1] = tone.g;
      output.data[i + 2] = tone.b;
    }
    variants.set(colorId, output);
  }
  return variants;
}

/** 检查处理结果尺寸与统一画布一致。 */
function assertCanvas(image: RgbaImage, processing: AvatarProcessing): void {
  if (image.width !== processing.canvasWidth || image.height !== processing.canvasHeight) {
    throw new Error(`输出尺寸 ${image.width}x${image.height} 与统一画布不一致`);
  }
}

/** 处理一件化身素材并写出全部精灵文件。 */
async function processAsset(manifest: Manifest, name: string, outDirOverride?: string): Promise<void> {
  const asset = manifest.assets.find((entry) => entry.id === name);
  if (!asset) throw new Error(`manifest 里没有素材 ${name}`);
  const processing = asset.processing;
  if (!processing || processing.script !== "scripts/process-avatar.ts") {
    throw new Error(`素材 ${name} 不是由 scripts/process-avatar.ts 处理的化身素材`);
  }
  if (processing.downsample !== "nearest") throw new Error("化身层处理只支持 nearest 下采样");
  const outDir = outDirOverride ? resolve(outDirOverride) : join(LIBRARY_DIR, name);
  await mkdir(outDir, { recursive: true });
  const rawPath = join(LIBRARY_DIR, name, "raw.png");
  const outputs = new Map<string, RgbaImage>();

  if (processing.method === "canvas-place") {
    // 基础身体：抠底后直接按换算关系摆到统一画布，再统一调色板量化。
    const baseKeyed = await readKeyedRaw(rawPath, processing);
    const transform = createTransform(baseKeyed, processing);
    const canvas = sampleToCanvas(baseKeyed, transform, processing);
    const sprite = quantizeColors(canvas, processing.maxColors);
    assertCanvas(sprite, processing);
    outputs.set("sprite.png", sprite);
  } else if (processing.method === "layer-diff") {
    // 分层差分：先重算基础身体原图画布，再对齐变体、差分、过滤、量化与换色。
    if (!processing.base) throw new Error(`素材 ${name} 缺少 base 参照`);
    const baseKeyed = await readKeyedRaw(join(LIBRARY_DIR, processing.base, "raw.png"), processing);
    const transform = createTransform(baseKeyed, processing);
    const baseRawCanvas = sampleToCanvas(baseKeyed, transform, processing);
    const variantKeyed = await readKeyedRaw(rawPath, processing);
    const variantCanvas = sampleToCanvas(variantKeyed, transform, processing);
    const extracted = extractLayer(baseRawCanvas, variantCanvas, processing);
    const capped = processing.capFrom
      ? fillFromCap(
          extracted,
          await decodePng(new Uint8Array(await readFile(join(LIBRARY_DIR, processing.capFrom, "sprite.png")))),
          processing,
        )
      : extracted;
    const layer = processing.mirrorX ? mirrorCanvasX(capped) : capped;
    if (processing.recolor) {
      const variants = recolorLayer(layer, processing.recolor, processing.canvasWidth, processing.canvasHeight);
      for (const sprite of variants.values()) assertCanvas(sprite, processing);
      const defaultSprite = variants.get(processing.recolor.defaultColor);
      if (!defaultSprite) throw new Error(`defaultColor ${processing.recolor.defaultColor} 不在 palettes 里`);
      // 只有一套色带时（如胡茬），sprite.png 就是唯一结果，不再多写一份重复变体文件。
      if (variants.size > 1) {
        for (const [colorId, sprite] of variants) outputs.set(`sprite-${colorId}.png`, sprite);
      }
      outputs.set("sprite.png", defaultSprite);
    } else {
      assertCanvas(layer, processing);
      outputs.set("sprite.png", layer);
    }
  } else {
    throw new Error(`未知的化身素材处理方式 ${String(processing.method)}`);
  }

  // 逐个写出精灵文件，默认 sprite.png 始终是这套素材的基准或默认颜色。
  for (const [fileName, image] of outputs) {
    await writeFile(join(outDir, fileName), await encodePng(image));
  }
  // 统计默认精灵的不透明像素数，方便核对每层是否正常落在画布上。
  const summarySprite = outputs.get("sprite.png") ?? [...outputs.values()][0];
  let opaquePixels = 0;
  if (summarySprite) {
    for (let i = 3; i < summarySprite.data.length; i += 4) {
      if (summarySprite.data[i] !== 0) opaquePixels++;
    }
  }
  console.log(
    `[${name}] ${processing.method} → ${outDir}，写出 ${outputs.size} 个文件（${processing.canvasWidth}x${processing.canvasHeight}，不透明像素 ${opaquePixels}）`,
  );
}

const options = parseCli(process.argv.slice(2));
const manifest = await loadManifest();
await processAsset(manifest, options.name, options.outDir);
