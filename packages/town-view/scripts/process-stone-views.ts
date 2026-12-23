/**
 * 四视图模型表拆分命令行工具：把 2x2 模型表按目标体素规格拆成 top/side/front/back 四张视图并像素化。
 * 先在整张表上抠掉纯色底并统一量化，四个视图共用一套颜色，最后分别裁边并最近邻缩到对应体素尺寸。
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { RgbaImage } from "ply2d";
import { decodePng, encodePng } from "ply2d/importers/png";
import type { RgbColor } from "../src/color.ts";
import {
  cropToBounds,
  downsampleNearest,
  opaqueBounds,
  quantizeColors,
  removeSolidBackground,
} from "../src/pixelate.ts";

/** 包装脚本所在的 packages/town-view 目录，默认输出目录相对它解析。 */
const PACKAGE_DIR = fileURLToPath(new URL("..", import.meta.url));

/** 2x2 四视图模型表里每个格子的视图角色，按阅读顺序排列（左上、右上、左下、右下）。 */
const VIEW_ORDER = ["top", "side", "front", "back"] as const;

/** 单个视图名：top / side / front / back。 */
type ViewName = (typeof VIEW_ORDER)[number];

/** 命令行解析后的全部选项。 */
interface CliOptions {
  /** 2x2 四视图模型表 PNG 路径。 */
  input: string;
  /** 素材名，决定默认输出目录 assets/library/<素材名>/。 */
  name: string;
  /** 输出目录；不传则写到素材库里该素材的目录。 */
  outputDir?: string | undefined;
  /** 目标体素宽度（top/front/back 的宽，side 的宽取深度）。 */
  width: number;
  /** 目标体素深度（top 的高、side 的宽）。 */
  depth: number;
  /** 目标体素高度（side/front/back 的高）。 */
  height: number;
  /** 纯色底颜色。 */
  key: RgbColor;
  /** 对纯色底的容忍度。 */
  tolerance: number;
  /** 统一调色板的最大颜色数。 */
  maxColors: number;
}

const USAGE = `用法：npm run process:stone-views -w @our-town/town-view -- --input <四视图模型表> --name <素材名> --size <宽x深x高> --key <底色> [参数...]

  --input       2x2 四视图模型表 PNG（左上 TOP、右上 SIDE、左下 FRONT、右下 BACK）
  --name        素材名，决定默认输出目录 assets/library/<素材名>/
  --output-dir  输出目录，默认 assets/library/<素材名>/
  --size        目标体素规格（宽x深x高），如 8x6x5
  --key         纯色底颜色（如 ff00ff 或 #FF00FF）
  --tolerance   对纯色底的容忍度，默认 48
  --max-colors  调色板颜色上限，默认 32

产出与体素尺寸对应的四张透明底视图：top.png / side.png / front.png / back.png`;

/** 解析 6 位十六进制颜色（可带 #），不合法时直接报错。 */
function parseRgb(hex: string): RgbColor {
  const value = hex.replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(value)) throw new Error(`--key 需要 6 位十六进制颜色，收到 ${hex}`);
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  };
}

/** 解析形如 8x6x5 的体素规格，宽、深、高都必须是正整数。 */
function parseSize(value: string): { width: number; depth: number; height: number } {
  const parts = value.split("x").map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isInteger(part) || part < 1)) {
    throw new Error(`--size 需要三个正整数（宽x深x高），收到 ${value}`);
  }
  return { width: parts[0]!, depth: parts[1]!, height: parts[2]! };
}

/** 读取一个命令行参数值；参数在末尾缺少取值时直接报错。 */
function requireValue(arg: string, next: string | undefined): string {
  if (next === undefined) throw new Error(`${arg} 缺少取值`);
  return next;
}

/** 逐 token 解析命令行参数，并在返回前校验必填项与数值范围。 */
function parseArgs(argv: string[]): CliOptions {
  let input: string | undefined;
  let name: string | undefined;
  let outputDir: string | undefined;
  let size: { width: number; depth: number; height: number } | undefined;
  let key: RgbColor | undefined;
  let tolerance = 48;
  let maxColors = 32;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const next = argv[i + 1];
    switch (arg) {
      case "--input":
        input = requireValue(arg, next);
        i++;
        break;
      case "--name":
        name = requireValue(arg, next);
        i++;
        break;
      case "--output-dir":
        outputDir = requireValue(arg, next);
        i++;
        break;
      case "--size":
        size = parseSize(requireValue(arg, next));
        i++;
        break;
      case "--key":
        key = parseRgb(requireValue(arg, next));
        i++;
        break;
      case "--tolerance":
        tolerance = Number(requireValue(arg, next));
        i++;
        break;
      case "--max-colors":
        maxColors = Number(requireValue(arg, next));
        i++;
        break;
      default:
        throw new Error(`未知参数 ${arg}，--help 查看用法`);
    }
  }
  if (!input || !name) {
    throw new Error("必须提供 --input 与 --name，--help 查看用法");
  }
  if (!size || !key) {
    throw new Error("必须提供 --size 与 --key，--help 查看用法");
  }
  // 容忍度要有限且非负，颜色上限要正整数，拼错时直接报错。
  if (!Number.isFinite(tolerance) || tolerance < 0 || !Number.isInteger(maxColors) || maxColors < 1) {
    throw new Error("数值参数不合法");
  }
  return {
    input,
    name,
    outputDir,
    width: size.width,
    depth: size.depth,
    height: size.height,
    key,
    tolerance,
    maxColors,
  };
}

/** 从整张模型表里切出一个矩形区域，保留原像素。 */
function subImage(image: RgbaImage, x0: number, y0: number, width: number, height: number): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // 原图坐标 + 子图坐标换算出源像素与目标像素的字节偏移。
      const src = ((y0 + y) * image.width + x0 + x) * 4;
      const dst = (y * width + x) * 4;
      data[dst] = image.data[src] ?? 0;
      data[dst + 1] = image.data[src + 1] ?? 0;
      data[dst + 2] = image.data[src + 2] ?? 0;
      data[dst + 3] = image.data[src + 3] ?? 0;
    }
  }
  return { width, height, data };
}

/** 每个视图在雕刻时占用的体素尺寸：俯视图是宽x深，侧视图是深x高，前后视图是宽x高。 */
function targetSizeFor(view: ViewName, { width, depth, height }: CliOptions): { width: number; height: number } {
  if (view === "top") return { width, height: depth };
  if (view === "side") return { width: depth, height };
  return { width, height };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    return;
  }
  const options = parseArgs(argv);
  const source = await decodePng(new Uint8Array(await readFile(resolve(options.input))));
  // 2x2 网格要求宽高都是偶数，否则切不出四个等大的格子。
  if (source.width % 2 !== 0 || source.height % 2 !== 0) {
    throw new Error(`2x2 模型表宽高必须是偶数，收到 ${source.width}x${source.height}`);
  }

  // 先在整张表上抠掉纯色底，再统一量化：透明像素不参与调色板，四个视图共用同一套颜色。
  const raw = { width: source.width, height: source.height, data: new Uint8ClampedArray(source.data) };
  const keyedSheet = removeSolidBackground(raw, options.key, options.tolerance);
  const quantized = quantizeColors(keyedSheet, options.maxColors);

  // 四个视图按 2x2 网格等分：宽半、高半。
  const cellWidth = quantized.width / 2;
  const cellHeight = quantized.height / 2;
  // 输出目录默认就是这件素材在素材库里的目录，文件名按约定固定为 <视图>.png。
  const outputDir = options.outputDir
    ? resolve(options.outputDir)
    : resolve(PACKAGE_DIR, "assets", "library", options.name);
  await mkdir(outputDir, { recursive: true });

  for (let index = 0; index < VIEW_ORDER.length; index++) {
    const view = VIEW_ORDER[index]!;
    // 阅读顺序：前两个在上一行，后两个在下一行。
    const col = index % 2;
    const row = Math.floor(index / 2);
    const cell = subImage(quantized, col * cellWidth, row * cellHeight, cellWidth, cellHeight);
    const bounds = opaqueBounds(cell);
    if (!bounds) throw new Error(`${view} 视图里没有不透明像素`);
    // 裁掉格子四周的透明留白，再缩到该视图对应的体素尺寸。
    const cropped = cropToBounds(cell, bounds);
    const target = targetSizeFor(view, options);
    const processed = downsampleNearest(cropped, target.width, target.height);
    const outputPath = resolve(outputDir, `${view}.png`);
    await writeFile(outputPath, await encodePng(processed));
    console.log(
      `${view}: 原图格子 ${cellWidth}x${cellHeight}，包围盒 ${cropped.width}x${cropped.height} ` +
        `→ 输出 ${processed.width}x${processed.height} → ${outputPath}`,
    );
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
