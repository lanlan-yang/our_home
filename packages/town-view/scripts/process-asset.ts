/**
 * 单件素材像素化命令行工具：按 manifest 记录的处理参数重新处理一张原图并写出精灵。
 * 支持纯色底抠图、最近邻/区域平均缩放、调色板量化，以及木桥强制尺寸与木栅栏平铺接缝两种补位。
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { RgbaImage } from "ply2d";
import { decodePng, encodePng } from "ply2d/importers/png";
import { rgbKey, type RgbColor } from "../src/color.ts";
import {
  opaqueBounds,
  pixelateFrames,
  stretchNearest,
  type DownsampleMode,
  type PixelateOptions,
} from "../src/pixelate.ts";

/** 支持的强制尺寸拉伸方式：沿用 manifest 里 forcedSizeMethod 的取值。 */
type ForcedSizeMethod = "nearest-neighbour-stretch";

/** 支持的横向平铺接缝处理方式：沿用 manifest 里 tileableEdges 的取值。 */
type TileableEdgeMode = "right-column-copied-from-left";

/** 强制拉伸的目标尺寸（逻辑像素）。 */
interface ForcedSize {
  /** 拉伸后的宽度。 */
  width: number;
  /** 拉伸后的高度。 */
  height: number;
}

/** 命令行解析后的全部选项。 */
interface CliOptions {
  /** 待处理原图路径列表，与 outputs 一一对应。 */
  inputs: string[];
  /** 输出精灵路径列表，与 inputs 一一对应。 */
  outputs: string[];
  /** 纯色底颜色；不传则跳过抠图。 */
  key?: RgbColor | undefined;
  /** 对纯色底的容忍度。 */
  tolerance: number;
  /** 下采样方式。 */
  downsample: DownsampleMode;
  /** 缩放限定框最大宽度。 */
  maxWidth: number;
  /** 缩放限定框最大高度。 */
  maxHeight: number;
  /** 统一调色板的最大颜色数。 */
  maxColors: number;
  /** 像素化后强制拉伸到的尺寸；不传则不拉伸。 */
  forcedSize?: ForcedSize | undefined;
  /** 强制拉伸方式，目前只支持最近邻拉伸。 */
  forcedSizeMethod: ForcedSizeMethod;
  /** 横向平铺接缝处理；不传则保持像素化结果。 */
  tileableEdges?: TileableEdgeMode | undefined;
}

const USAGE = `用法：npm run process:asset -w @our-town/town-view -- --input <原图> --output <精灵> [参数...]

  --input              待处理的原图 PNG，可重复指定多组
  --output             输出精灵 PNG，数量必须与 --input 一致
  --key                纯色底颜色（如 FF00FF 或 #FF00FF），不传则跳过抠图
  --tolerance          对纯色底的容忍度，默认 0
  --downsample         下采样方式：nearest（默认）或 box
  --max-width          精灵最大宽度，默认 72
  --max-height         精灵最大高度，默认 72
  --max-colors         调色板颜色上限，默认 32
  --forced-size        像素化后用最近邻强制拉伸到指定尺寸，形如 48x16
  --forced-size-method 强制拉伸方式，只支持 nearest-neighbour-stretch
  --tileable-edges     横向平铺接缝处理，只支持 right-column-copied-from-left`;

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

/** 解析形如 48x16 的强制尺寸，宽高都必须是正整数。 */
function parseForcedSize(value: string): ForcedSize {
  const parts = value.split("x").map(Number);
  if (parts.length !== 2 || parts.some((part) => !Number.isInteger(part) || part < 1)) {
    throw new Error(`--forced-size 需要两个正整数（宽x高），收到 ${value}`);
  }
  return { width: parts[0]!, height: parts[1]! };
}

/** 读取一个命令行参数值；参数在末尾缺少取值时直接报错。 */
function requireValue(arg: string, next: string | undefined): string {
  if (next === undefined) throw new Error(`${arg} 缺少取值`);
  return next;
}

/** 逐 token 解析命令行参数，并在返回前校验必填项与数值范围。 */
function parseArgs(argv: string[]): CliOptions {
  // 默认值与参考项目一致：不抠底、最近邻缩放、72×72 限定框、最多 32 色。
  const options: CliOptions = {
    inputs: [],
    outputs: [],
    tolerance: 0,
    downsample: "nearest",
    maxWidth: 72,
    maxHeight: 72,
    maxColors: 32,
    forcedSizeMethod: "nearest-neighbour-stretch",
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const next = argv[i + 1];
    switch (arg) {
      case "--input":
        options.inputs.push(requireValue(arg, next));
        i++;
        break;
      case "--output":
        options.outputs.push(requireValue(arg, next));
        i++;
        break;
      case "--key":
        options.key = parseRgb(requireValue(arg, next));
        i++;
        break;
      case "--tolerance":
        options.tolerance = Number(requireValue(arg, next));
        i++;
        break;
      case "--downsample": {
        const mode = requireValue(arg, next);
        // 只接收两种明确实现过的降采样方式，拼错时把可选值打出来。
        if (mode !== "nearest" && mode !== "box") {
          throw new Error(`--downsample 只支持 nearest 或 box，收到 ${mode}`);
        }
        options.downsample = mode;
        i++;
        break;
      }
      case "--max-width":
        options.maxWidth = Number(requireValue(arg, next));
        i++;
        break;
      case "--max-height":
        options.maxHeight = Number(requireValue(arg, next));
        i++;
        break;
      case "--max-colors":
        options.maxColors = Number(requireValue(arg, next));
        i++;
        break;
      case "--forced-size":
        options.forcedSize = parseForcedSize(requireValue(arg, next));
        i++;
        break;
      case "--forced-size-method": {
        const method = requireValue(arg, next);
        if (method !== "nearest-neighbour-stretch") {
          throw new Error(`--forced-size-method 只支持 nearest-neighbour-stretch，收到 ${method}`);
        }
        options.forcedSizeMethod = method;
        i++;
        break;
      }
      case "--tileable-edges": {
        const mode = requireValue(arg, next);
        if (mode !== "right-column-copied-from-left") {
          throw new Error(`--tileable-edges 只支持 right-column-copied-from-left，收到 ${mode}`);
        }
        options.tileableEdges = mode;
        i++;
        break;
      }
      default:
        throw new Error(`未知参数 ${arg}，--help 查看用法`);
    }
  }
  if (options.inputs.length === 0 || options.outputs.length === 0) {
    throw new Error("必须提供 --input 与 --output，--help 查看用法");
  }
  if (options.inputs.length !== options.outputs.length) {
    throw new Error(
      `--input 与 --output 数量必须一致，收到 ${options.inputs.length} 个输入、${options.outputs.length} 个输出`,
    );
  }
  // 数值参数逐个查：容忍度要有限且非负，尺寸与颜色数要正整数。
  if (
    !Number.isFinite(options.tolerance) ||
    options.tolerance < 0 ||
    !Number.isInteger(options.maxWidth) ||
    options.maxWidth < 1 ||
    !Number.isInteger(options.maxHeight) ||
    options.maxHeight < 1 ||
    !Number.isInteger(options.maxColors) ||
    options.maxColors < 1
  ) {
    throw new Error("数值参数不合法");
  }
  return options;
}

/** 统计不透明像素的颜色数，打印在日志里方便核对量化结果。 */
function opaqueColorCount(image: RgbaImage): number {
  const colors = new Set<number>();
  for (let i = 0; i < image.data.length; i += 4) {
    if (image.data[i + 3] === 0) continue;
    colors.add(rgbKey(image.data[i]!, image.data[i + 1]!, image.data[i + 2]!));
  }
  return colors.size;
}

/** 把最左一列像素复制到最右一列，让横向平铺时两端边缘列完全一致。 */
function copyLeftEdgeToRight(image: RgbaImage): RgbaImage {
  const data = new Uint8ClampedArray(image.data);
  for (let y = 0; y < image.height; y++) {
    // 左右列首像素偏移：每行跨 width 个像素，每个像素 4 字节。
    const left = y * image.width * 4;
    const right = (y * image.width + image.width - 1) * 4;
    for (let channel = 0; channel < 4; channel++) {
      data[right + channel] = data[left + channel] ?? 0;
    }
  }
  return { width: image.width, height: image.height, data };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    return;
  }
  const options = parseArgs(argv);
  const sources = await Promise.all(
    options.inputs.map(async (input) => decodePng(new Uint8Array(await readFile(resolve(input))))),
  );
  const frames = pixelateFrames(sources, {
    keyColor: options.key,
    keyTolerance: options.tolerance,
    downsample: options.downsample,
    maxWidth: options.maxWidth,
    maxHeight: options.maxHeight,
    maxColors: options.maxColors,
  } satisfies PixelateOptions);
  for (let i = 0; i < frames.length; i++) {
    const outputPath = resolve(options.outputs[i]!);
    const source = sources[i]!;
    let result = frames[i]!;
    // 像素化后再按需强制拉伸到目标占位尺寸，木桥靠这一步盖满 48×16。
    if (options.forcedSize && options.forcedSizeMethod === "nearest-neighbour-stretch") {
      result = stretchNearest(result, options.forcedSize.width, options.forcedSize.height);
    }
    // 平铺素材最后把左列复制到右列，保证并排时接缝处没有色差。
    if (options.tileableEdges === "right-column-copied-from-left") {
      result = copyLeftEdgeToRight(result);
    }
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, await encodePng(result));

    // 统计不透明像素数，日志里和颜色数一起打出，方便核对输出是否合理。
    let opaque = 0;
    for (let j = 3; j < result.data.length; j += 4) {
      if (result.data[j] !== 0) opaque++;
    }
    const bounds = opaqueBounds(result);
    console.log(`输入 ${options.inputs[i]} ${source.width}x${source.height}（非透明色 ${opaqueColorCount(source)} 种）`);
    console.log(
      `输出 ${result.width}x${result.height}（${options.downsample} 下采样，非透明像素 ${opaque}/${result.width * result.height}，` +
        `颜色 ${opaqueColorCount(result)} 种，包围盒 ${bounds ? `${bounds.x0},${bounds.y0}..${bounds.x1},${bounds.y1}` : "空"}）`,
    );
    console.log(`已写入 ${outputPath}`);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
