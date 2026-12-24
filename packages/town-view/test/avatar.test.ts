import { spawn } from "node:child_process";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AVATAR_FACIAL_HAIR_IDS,
  AVATAR_HAIR_COLOR_IDS,
  AVATAR_HAIR_STYLE_IDS,
  AVATAR_HEADWEAR_IDS,
  AVATAR_OUTFIT_COLOR_IDS,
  AVATAR_OUTFIT_IDS,
} from "@our-town/protocol";
import type { RgbaImage } from "ply2d";
import { decodePng } from "ply2d/importers/png";
import { describe, expect, it } from "vitest";
import { opaqueBounds } from "../src/pixelate";
import {
  AVATAR_ANCHOR_X,
  AVATAR_ANCHOR_Y,
  AVATAR_ASSET_IDS,
  AVATAR_BASE,
  AVATAR_CANVAS_HEIGHT,
  AVATAR_CANVAS_WIDTH,
  AVATAR_DEFAULT_SELECTION,
  AVATAR_FACIAL_HAIRS,
  AVATAR_HAIR_COLORS,
  AVATAR_HAIR_STYLES,
  AVATAR_HEADWEAR,
  AVATAR_LAYER_ORDER,
  AVATAR_OUTFIT_COLORS,
  AVATAR_OUTFITS,
  composeAvatarLayers,
  resolveAvatarLayers,
  type AvatarLayerImage,
  type AvatarSelection,
} from "../src/avatar";
import {
  AVATAR_BUBBLE_CLEARANCE,
  AVATAR_NAME_CLEARANCE,
  AVATAR_OVERHEAD_TOP_ROW,
  AVATAR_RENDER_SCALE,
  computeAvatarOverheadLayout,
} from "../src/avatar-overhead";
import { AVATAR_SPRITE_URLS, resolveAvatarSpriteUrls } from "../src/avatar-assets";

/** packages/town-view 目录，脚本、素材库和 manifest 都相对它解析。 */
const PACKAGE_DIR = fileURLToPath(new URL("..", import.meta.url));
/** 素材库目录与唯一索引。 */
const LIBRARY_DIR = join(PACKAGE_DIR, "assets", "library");
const MANIFEST_PATH = join(PACKAGE_DIR, "assets", "manifest.json");
/** 分层化身素材处理脚本。 */
const PROCESS_SCRIPT = join(PACKAGE_DIR, "scripts", "process-avatar.ts");
/** 有实际层素材的胡须状态数（去掉不叠层的无胡须）。 */
const FACIAL_LAYER_COUNT = AVATAR_FACIAL_HAIRS.filter((option) => option.assetId !== null).length;
/** 有实际层素材的头饰数（去掉不叠层的无头饰）。 */
const HEADWEAR_LAYER_COUNT = AVATAR_HEADWEAR.filter((option) => option.assetId !== null).length;

/** manifest 中化身素材的处理参数里测试会用到的字段。 */
interface AvatarProcessingEntry {
  /** 处理脚本标识。 */
  script?: string;
  /** 处理方式。 */
  method?: string;
  /** 画布宽度。 */
  canvasWidth?: number;
  /** 画布高度。 */
  canvasHeight?: number;
  /** 锚点横坐标。 */
  anchorX?: number;
  /** 锚点纵坐标。 */
  anchorY?: number;
  /** 颜色上限。 */
  maxColors?: number;
  /** 是否把层精灵左右镜像后输出。 */
  mirrorX?: boolean;
  /** 用哪件发型素材补齐本层缺少的发际线。 */
  capFrom?: string;
  /** 换色记录。 */
  recolor?: {
    fabricOnly?: boolean;
    defaultColor?: string;
    palettes?: Record<string, string[]>;
  };
}

/** manifest 中一条化身素材的测试所需字段。 */
interface ManifestAsset {
  /** 素材 id，也是目录名。 */
  id: string;
  /** 素材类型。 */
  type: string;
  /** 状态。 */
  status: string;
  /** 体积来源。 */
  volumeSource?: string;
  /** 目标尺寸。 */
  targetSize?: string;
  /** 生成提示词。 */
  prompt?: string;
  /** 生成模型。 */
  model?: string;
  /** 生成尺寸。 */
  size?: string;
  /** 目录里的文件表。 */
  files: Record<string, string>;
  /** 处理参数。 */
  processing?: AvatarProcessingEntry;
  /** 化身层元数据。 */
  avatar?: {
    layer?: string;
    option?: string;
    drawOrder?: number;
    hidesHairTop?: boolean;
    anchor?: { x: number; y: number };
    colorFiles?: Record<string, string>;
  };
}

/** manifest 顶层结构。 */
interface Manifest {
  version: number;
  assets: ManifestAsset[];
}

/** 读取 manifest。 */
async function readManifest(): Promise<Manifest> {
  return JSON.parse(await readFile(MANIFEST_PATH, "utf8")) as Manifest;
}

/** 读取 manifest 里所有化身层素材条目。 */
async function avatarEntries(): Promise<ManifestAsset[]> {
  const manifest = await readManifest();
  return manifest.assets.filter((asset) => asset.type === "avatar-layer");
}

/** 读入素材库里某件素材的一张图。 */
async function readLibrarySprite(assetId: string, file: string): Promise<RgbaImage> {
  return decodePng(new Uint8Array(await readFile(join(LIBRARY_DIR, assetId, file))));
}

/** 按目录解析出的顺序把一套选择的每层精灵解码好，供叠放使用。 */
async function loadAvatarLayers(selection: AvatarSelection): Promise<AvatarLayerImage[]> {
  return Promise.all(
    resolveAvatarLayers(selection).map(async (spec) => ({
      spec,
      image: await readLibrarySprite(spec.assetId, spec.file),
    })),
  );
}

/** 把一套选择按目录规则叠成一张化身像素图。 */
async function composeSelection(selection: AvatarSelection): Promise<RgbaImage> {
  return composeAvatarLayers(await loadAvatarLayers(selection));
}

/** 统计两张同尺寸图的像素差异数：RGBA 任一通道不同都算一个差异像素。 */
function pixelDifference(a: RgbaImage, b: RgbaImage): number {
  let diff = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    if (
      a.data[i] !== b.data[i] ||
      a.data[i + 1] !== b.data[i + 1] ||
      a.data[i + 2] !== b.data[i + 2] ||
      a.data[i + 3] !== b.data[i + 3]
    ) {
      diff++;
    }
  }
  return diff;
}

/** 统计两张同尺寸图在指定行范围内（含最后一行）的差异像素数。 */
function pixelDifferenceUpTo(a: RgbaImage, b: RgbaImage, maxY: number): number {
  let diff = 0;
  for (let y = 0; y <= maxY; y++) {
    for (let x = 0; x < a.width; x++) {
      const i = (y * a.width + x) * 4;
      if (
        a.data[i] !== b.data[i] ||
        a.data[i + 1] !== b.data[i + 1] ||
        a.data[i + 2] !== b.data[i + 2] ||
        a.data[i + 3] !== b.data[i + 3]
      ) {
        diff++;
      }
    }
  }
  return diff;
}

/** 统计两张同尺寸图的透明/不透明掩码差异数，用来确认换色没有改变轮廓。 */
function alphaMaskDifference(a: RgbaImage, b: RgbaImage): number {
  let diff = 0;
  for (let i = 3; i < a.data.length; i += 4) {
    if ((a.data[i] === 0) !== (b.data[i] === 0)) diff++;
  }
  return diff;
}

/** 统计某张层精灵的不透明像素数，可按坐标条件过滤。 */
function countOpaque(
  image: RgbaImage,
  predicate: (x: number, y: number) => boolean = () => true,
): number {
  let count = 0;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (image.data[(y * image.width + x) * 4 + 3] === 0) continue;
      if (predicate(x, y)) count++;
    }
  }
  return count;
}

/** 收集一张图里所有不透明像素的 RGB 签名，用来判断换色后颜色确实不同。 */
function colorSignature(image: RgbaImage): string {
  const parts: string[] = [];
  for (let i = 0; i < image.data.length; i += 4) {
    if (image.data[i + 3] === 0) continue;
    parts.push(`${image.data[i]},${image.data[i + 1]},${image.data[i + 2]}`);
  }
  return parts.join(";");
}

/** 脸部下半区（嘴、下巴与下颌）的固定范围，验收胡须状态差别时只看这里。 */
function isLowerFace(x: number, y: number): boolean {
  return x >= 14 && x <= 27 && y >= 20 && y <= 26;
}

/** 计算一张图在基础脸像素范围内的平均亮度，越暗说明胡须越明显。 */
function meanFaceLuminance(image: RgbaImage, base: RgbaImage): number {
  let sum = 0;
  let count = 0;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (!isLowerFace(x, y)) continue;
      const i = (y * image.width + x) * 4;
      if (base.data[i + 3] === 0) continue;
      sum +=
        0.2126 * (image.data[i] ?? 0) +
        0.7152 * (image.data[i + 1] ?? 0) +
        0.0722 * (image.data[i + 2] ?? 0);
      count++;
    }
  }
  return sum / count;
}

/** 命令行运行结果：退出码与合并后的标准输出/错误。 */
interface RunResult {
  /** 子进程退出码；被信号终止时为 null。 */
  code: number | null;
  /** stdout 与 stderr 合并文本，用于失败时定位。 */
  output: string;
}

/** 直接 spawn 化身素材处理命令，读取退出码与输出。 */
function runProcessAvatar(args: string[]): Promise<RunResult> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, [PROCESS_SCRIPT, ...args], { cwd: PACKAGE_DIR });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.on("error", rejectRun);
    child.on("close", (code) => resolveRun({ code, output }));
  });
}

describe("avatar layer catalog", () => {
  it("matches the protocol catalog ids so server validation and sprite layers stay in sync", () => {
    expect(AVATAR_HAIR_STYLES.map((option) => option.id)).toEqual([...AVATAR_HAIR_STYLE_IDS]);
    expect(AVATAR_HAIR_COLORS.map((option) => option.id)).toEqual([...AVATAR_HAIR_COLOR_IDS]);
    expect(AVATAR_FACIAL_HAIRS.map((option) => option.id)).toEqual([...AVATAR_FACIAL_HAIR_IDS]);
    expect(AVATAR_HEADWEAR.map((option) => option.id)).toEqual([...AVATAR_HEADWEAR_IDS]);
    expect(AVATAR_OUTFITS.map((option) => option.id)).toEqual([...AVATAR_OUTFIT_IDS]);
    expect(AVATAR_OUTFIT_COLORS.map((option) => option.id)).toEqual([...AVATAR_OUTFIT_COLOR_IDS]);
  });

  it("covers the agreed hairstyles, natural colours, facial hair, headwear, outfits and outfit colours", () => {
    expect(AVATAR_HAIR_STYLES).toHaveLength(6);
    expect(AVATAR_HAIR_COLORS).toHaveLength(4);
    expect(AVATAR_FACIAL_HAIRS).toHaveLength(5);
    expect(AVATAR_HEADWEAR).toHaveLength(7);
    expect(AVATAR_OUTFITS).toHaveLength(6);
    expect(AVATAR_OUTFIT_COLORS).toHaveLength(6);

    // 无胡须与无头饰是“不叠层”的状态，不能凭空多出素材。
    expect(AVATAR_FACIAL_HAIRS.filter((option) => option.assetId === null).map((option) => option.id)).toEqual([
      "clean",
    ]);
    expect(AVATAR_HEADWEAR.filter((option) => option.assetId === null).map((option) => option.id)).toEqual(["none"]);
    expect(AVATAR_FACIAL_HAIRS.filter((option) => option.assetId !== null)).toHaveLength(4);
    expect(AVATAR_HEADWEAR.filter((option) => option.assetId !== null)).toHaveLength(6);

    const groups = [
      AVATAR_HAIR_STYLES,
      AVATAR_HAIR_COLORS,
      AVATAR_FACIAL_HAIRS,
      AVATAR_HEADWEAR,
      AVATAR_OUTFITS,
      AVATAR_OUTFIT_COLORS,
    ];
    for (const group of groups) {
      expect(new Set(group.map((option) => option.id)).size, "选项 id 不能重复").toBe(group.length);
      expect(new Set(group.map((option) => option.label)).size, "选项中文标签不能重复").toBe(group.length);
      for (const option of group) expect(option.label.trim().length, `${option.id} 缺少中文标签`).toBeGreaterThan(0);
    }
  });

  it("matches every manifest avatar-layer entry with the catalog and its processing record", async () => {
    const entries = await avatarEntries();
    expect(entries.map((entry) => entry.id).sort()).toEqual([...AVATAR_ASSET_IDS].sort());

    for (const entry of entries) {
      expect(entry.status, `${entry.id} 状态`).toBe("canonical");
      expect(entry.volumeSource, `${entry.id} 体积来源`).toBe("sprite");
      expect(entry.targetSize, `${entry.id} 目标尺寸`).toBe("40x56");
      expect(entry.prompt, `${entry.id} 缺少 prompt`).toBeTruthy();
      expect(entry.model, `${entry.id} 缺少 model`).toBeTruthy();
      expect(entry.size, `${entry.id} 生成尺寸`).toBe("1024x1024");
      expect(entry.files.source, `${entry.id} 原图`).toBe("raw.png");
      expect(entry.files.sprite, `${entry.id} 默认精灵`).toBe("sprite.png");
      expect(entry.processing?.script, `${entry.id} 处理脚本`).toBe("scripts/process-avatar.ts");
      expect(entry.processing?.canvasWidth, `${entry.id} 画布宽`).toBe(AVATAR_CANVAS_WIDTH);
      expect(entry.processing?.canvasHeight, `${entry.id} 画布高`).toBe(AVATAR_CANVAS_HEIGHT);
      expect(entry.processing?.anchorX, `${entry.id} 锚点横坐标`).toBe(AVATAR_ANCHOR_X);
      expect(entry.processing?.anchorY, `${entry.id} 锚点纵坐标`).toBe(AVATAR_ANCHOR_Y);
      expect(entry.processing?.maxColors, `${entry.id} 颜色上限`).toBeLessThanOrEqual(32);
      expect(entry.avatar?.anchor, `${entry.id} 化身锚点`).toEqual({ x: AVATAR_ANCHOR_X, y: AVATAR_ANCHOR_Y });
      const drawOrder = entry.avatar?.drawOrder ?? -1;
      expect(AVATAR_LAYER_ORDER[drawOrder], `${entry.id} 叠放顺序`).toBe(entry.avatar?.layer);

      // 每个列出的文件都必须真实存在，且在素材自己的目录里。
      for (const file of Object.values(entry.files)) {
        expect(file.includes("/") || file.includes("\\"), `${entry.id} 文件只能是文件名`).toBe(false);
        await expect(access(join(LIBRARY_DIR, entry.id, file)), `${entry.id}/${file} 不存在`).resolves.toBeUndefined();
      }
    }

    // 基础层只有一件，固定不参与选项。
    const base = entries.find((entry) => entry.id === AVATAR_BASE.assetId);
    expect(base?.avatar?.layer).toBe("base");
    expect(base?.avatar?.option).toBe("fixed");

    // 发型与服装的颜色变体要同时登记在 files、avatar.colorFiles 与 processing.recolor.palettes 里。
    for (const style of AVATAR_HAIR_STYLES) {
      const entry = entries.find((candidate) => candidate.id === style.assetId);
      expect(entry?.avatar, `${style.id} 条目`).toBeTruthy();
      expect(entry?.avatar?.layer).toBe("hair");
      expect(entry?.avatar?.option).toBe(style.id);
      const colorIds = AVATAR_HAIR_COLORS.map((color) => color.id).sort();
      expect(Object.keys(entry?.avatar?.colorFiles ?? {}).sort()).toEqual(colorIds);
      expect(Object.keys(entry?.processing?.recolor?.palettes ?? {}).sort()).toEqual(colorIds);
      for (const color of AVATAR_HAIR_COLORS) {
        const file = entry?.avatar?.colorFiles?.[color.id];
        expect(file, `${style.id} 缺少 ${color.id} 颜色文件`).toBe(`sprite-${color.id}.png`);
        expect(entry?.files[`sprite-${color.id}`], `${style.id} files 缺少 ${color.id}`).toBe(file);
        expect(entry?.processing?.recolor?.palettes?.[color.id], `${color.id} 色带`).toHaveLength(5);
      }
    }
    for (const outfit of AVATAR_OUTFITS) {
      const entry = entries.find((candidate) => candidate.id === outfit.assetId);
      expect(entry?.avatar, `${outfit.id} 条目`).toBeTruthy();
      expect(entry?.avatar?.layer).toBe("outfit");
      expect(entry?.avatar?.option).toBe(outfit.id);
      const colorIds = AVATAR_OUTFIT_COLORS.map((color) => color.id).sort();
      expect(Object.keys(entry?.avatar?.colorFiles ?? {}).sort()).toEqual(colorIds);
      expect(Object.keys(entry?.processing?.recolor?.palettes ?? {}).sort()).toEqual(colorIds);
      for (const color of AVATAR_OUTFIT_COLORS) {
        expect(entry?.files[`sprite-${color.id}`], `${outfit.id} files 缺少 ${color.id}`).toBe(
          `sprite-${color.id}.png`,
        );
      }
    }
    for (const option of [...AVATAR_FACIAL_HAIRS, ...AVATAR_HEADWEAR]) {
      if (option.assetId === null) continue;
      const entry = entries.find((candidate) => candidate.id === option.assetId);
      const expectedLayer = AVATAR_FACIAL_HAIRS.some((candidate) => candidate.id === option.id)
        ? "facial-hair"
        : "headwear";
      expect(entry?.avatar?.layer, `${option.id} 层类型`).toBe(expectedLayer);
      expect(entry?.avatar?.option, `${option.id} 选项 id`).toBe(option.id);
      if (expectedLayer === "headwear") {
        const headwear = AVATAR_HEADWEAR.find((candidate) => candidate.id === option.id);
        expect(entry?.avatar?.hidesHairTop, `${option.id} 是否盖住头顶`).toBe(headwear?.hidesHairTop);
      }
    }
  });

  it("resolves selections into the fixed stacking order with colour-specific sprite paths", async () => {
    expect(AVATAR_LAYER_ORDER).toEqual(["base", "outfit", "hair", "facial-hair", "headwear"]);

    // 默认选择是无胡须、无头饰的短发深棕 + 园丁苔绿，只叠三层。
    expect(resolveAvatarLayers(AVATAR_DEFAULT_SELECTION).map((layer) => layer.kind)).toEqual([
      "base",
      "outfit",
      "hair",
    ]);
    expect(resolveAvatarLayers(AVATAR_DEFAULT_SELECTION).map((layer) => layer.path)).toEqual([
      "avatar-base/sprite.png",
      "avatar-outfit-gardener/sprite-moss.png",
      "avatar-hair-short/sprite-brown.png",
    ]);

    const full: AvatarSelection = {
      hairStyle: "long",
      hairColor: "chestnut",
      facialHair: "beard",
      headwear: "straw-hat",
      outfit: "tea",
      outfitColor: "plum",
    };
    expect(resolveAvatarLayers(full).map((layer) => layer.kind)).toEqual([...AVATAR_LAYER_ORDER]);
    expect(resolveAvatarLayers(full).map((layer) => layer.path)).toEqual([
      "avatar-base/sprite.png",
      "avatar-outfit-tea/sprite-plum.png",
      "avatar-hair-long/sprite-chestnut.png",
      "avatar-facial-beard/sprite.png",
      "avatar-headwear-straw-hat/sprite.png",
    ]);

    // 地址表只收录解析时会用到的精灵：基础 1 + 发型×发色 + 胡须层 + 头饰层 + 服装×主色。
    expect(Object.keys(AVATAR_SPRITE_URLS)).toHaveLength(
      1 +
        AVATAR_HAIR_STYLES.length * AVATAR_HAIR_COLORS.length +
        FACIAL_LAYER_COUNT +
        HEADWEAR_LAYER_COUNT +
        AVATAR_OUTFITS.length * AVATAR_OUTFIT_COLORS.length,
    );
    // 任意单选项切换后解析出的路径都必须有对应精灵文件和浏览器 URL。
    for (const [key, url] of Object.entries(AVATAR_SPRITE_URLS)) {
      expect(url, `${key} 缺少 URL`).toBeTruthy();
      await expect(access(join(LIBRARY_DIR, key)), `${key} 对应的精灵文件不存在`).resolves.toBeUndefined();
    }
    const selections: AvatarSelection[] = [{ ...AVATAR_DEFAULT_SELECTION, facialHair: "stubble", headwear: "none" }];
    for (const style of AVATAR_HAIR_STYLES) {
      for (const color of AVATAR_HAIR_COLORS) {
        selections.push({ ...AVATAR_DEFAULT_SELECTION, hairStyle: style.id, hairColor: color.id });
      }
    }
    for (const state of AVATAR_FACIAL_HAIRS) {
      selections.push({ ...AVATAR_DEFAULT_SELECTION, facialHair: state.id });
    }
    for (const option of AVATAR_HEADWEAR) {
      selections.push({ ...AVATAR_DEFAULT_SELECTION, headwear: option.id });
    }
    for (const outfit of AVATAR_OUTFITS) {
      for (const color of AVATAR_OUTFIT_COLORS) {
        selections.push({ ...AVATAR_DEFAULT_SELECTION, outfit: outfit.id, outfitColor: color.id });
      }
    }
    for (const selection of selections) {
      const layers = resolveAvatarLayers(selection);
      const urls = resolveAvatarSpriteUrls(selection);
      expect(urls, "URL 数量应与层数一致").toHaveLength(layers.length);
      for (const [index, layer] of layers.entries()) {
        expect(urls[index], `${layer.path} 缺少 URL`).toBe(AVATAR_SPRITE_URLS[layer.path]);
      }
    }
  });
});

describe("avatar layer sprites", () => {
  it("ships every layer on the shared 40x56 canvas with clean alpha, limited colours and one bottom-centre anchor", async () => {
    const entries = await avatarEntries();
    let spriteTotal = 0;
    for (const entry of entries) {
      for (const [key, file] of Object.entries(entry.files)) {
        if (!key.startsWith("sprite")) continue;
        spriteTotal++;
        const image = await readLibrarySprite(entry.id, file);
        expect([image.width, image.height], `${entry.id}/${file} 画布尺寸`).toEqual([
          AVATAR_CANVAS_WIDTH,
          AVATAR_CANVAS_HEIGHT,
        ]);
        const colors = new Set<number>();
        let opaque = 0;
        let partial = 0;
        for (let i = 0; i < image.data.length; i += 4) {
          const alpha = image.data[i + 3] ?? 0;
          if (alpha === 0) continue;
          opaque++;
          if (alpha !== 255) partial++;
          const r = image.data[i] ?? 0;
          const g = image.data[i + 1] ?? 0;
          const b = image.data[i + 2] ?? 0;
          colors.add((r << 16) | (g << 8) | b);
          // 精灵里不能残留洋红底色。
          const dr = r - 255;
          const db = b - 255;
          expect(Math.sqrt(dr * dr + g * g + db * db), `${entry.id}/${file} 洋红残留`).toBeGreaterThan(80);
        }
        expect(opaque, `${entry.id}/${file} 不该是空图`).toBeGreaterThan(0);
        expect(partial, `${entry.id}/${file} 不该有半透明像素`).toBe(0);
        expect(colors.size, `${entry.id}/${file} 颜色数`).toBeLessThanOrEqual(32);
      }
      // 多色带素材的 sprite.png 是默认颜色变体，必须与对应颜色文件逐像素一致，方便直接取用。
      // 单色带素材（如胡茬）只有 sprite.png 一份结果，不存在独立颜色文件。
      const paletteCount = Object.keys(entry.processing?.recolor?.palettes ?? {}).length;
      const defaultColor = entry.processing?.recolor?.defaultColor;
      if (defaultColor && paletteCount > 1) {
        const defaultFile = `sprite-${defaultColor}.png`;
        const defaultSprite = await readLibrarySprite(entry.id, "sprite.png");
        const colorSprite = await readLibrarySprite(entry.id, defaultFile);
        expect(Array.from(defaultSprite.data), `${entry.id} 默认精灵应等于 ${defaultFile}`).toEqual(
          Array.from(colorSprite.data),
        );
      }
    }
    const expectedSprites =
      1 + // 基础身体只有一份 sprite.png
      AVATAR_HAIR_STYLES.length * (AVATAR_HAIR_COLORS.length + 1) + // 每款发型：四种发色 + 一份默认 sprite.png
      FACIAL_LAYER_COUNT + // 每个有素材的胡须状态一份 sprite.png
      HEADWEAR_LAYER_COUNT + // 每个头饰一份 sprite.png
      AVATAR_OUTFITS.length * (AVATAR_OUTFIT_COLORS.length + 1); // 每款服装：六种主色 + 一份默认 sprite.png
    expect(spriteTotal).toBe(expectedSprites);

    // 基础身体的脚底站在统一锚点最底行，且横向以锚点居中。
    const base = await readLibrarySprite(AVATAR_BASE.assetId, AVATAR_BASE.file);
    const bounds = opaqueBounds(base);
    expect(bounds, "基础身体不能为空").toBeTruthy();
    expect(bounds?.y1, "脚底必须落在锚点最底行").toBe(AVATAR_ANCHOR_Y);
    expect(bounds?.y0, "基础身体高 46 像素，头顶在画布顶留 10 像素给发髻与头饰").toBe(AVATAR_ANCHOR_Y - 45);
    expect((bounds?.x0 ?? 0) + (bounds?.x1 ?? 0), "基础身体横向以锚点居中").toBe(AVATAR_ANCHOR_X * 2);
  });

  it("keeps all six hairstyles distinct and recolours hair as palette swaps on the same mask", async () => {
    const hairImages = new Map<string, RgbaImage>();
    for (const style of AVATAR_HAIR_STYLES) {
      hairImages.set(style.id, await readLibrarySprite(style.assetId, "sprite-brown.png"));
      // 同一发型的四种发色必须共用同一张不透明掩码，只是颜色不同。
      const brown = hairImages.get(style.id) as RgbaImage;
      const signatures = new Set<string>();
      for (const color of AVATAR_HAIR_COLORS) {
        const image = await readLibrarySprite(style.assetId, `sprite-${color.id}.png`);
        expect(alphaMaskDifference(brown, image), `${style.id}/${color.id} 发色不该改变发型轮廓`).toBe(0);
        signatures.add(colorSignature(image));
      }
      expect(signatures.size, `${style.id} 四种自然发色应产生四种不同配色`).toBe(4);
    }

    // 任意两款发型的像素差都在 30 像素以上，逻辑像素 1× 下也能一眼看出换款。
    for (let i = 0; i < AVATAR_HAIR_STYLES.length; i++) {
      for (let j = i + 1; j < AVATAR_HAIR_STYLES.length; j++) {
        const a = hairImages.get(AVATAR_HAIR_STYLES[i]!.id) as RgbaImage;
        const b = hairImages.get(AVATAR_HAIR_STYLES[j]!.id) as RgbaImage;
        expect(
          pixelDifference(a, b),
          `${AVATAR_HAIR_STYLES[i]!.id} 与 ${AVATAR_HAIR_STYLES[j]!.id} 差异太小`,
        ).toBeGreaterThanOrEqual(30);
      }
    }

    // 短发 / 长发 / 发髻这三种最常对比的款靠轮廓几何也要分得开。
    const short = hairImages.get("short") as RgbaImage;
    const long = hairImages.get("long") as RgbaImage;
    const bun = hairImages.get("bun") as RgbaImage;
    expect(countOpaque(long, (_x, y) => y >= 27), "长发要垂过肩线").toBeGreaterThanOrEqual(6);
    expect(countOpaque(short, (_x, y) => y >= 27), "短发不该垂到肩线以下").toBe(0);
    expect(countOpaque(bun, (_x, y) => y <= 9), "丸子头要高出基础头顶").toBeGreaterThanOrEqual(10);
    expect(countOpaque(short, (_x, y) => y <= 9), "短发不该高出基础头顶").toBe(0);
    expect(pixelDifference(short, long), "短发与长发的差异").toBeGreaterThanOrEqual(30);
    expect(pixelDifference(short, bun), "短发与丸子头的差异").toBeGreaterThanOrEqual(30);
    expect(pixelDifference(long, bun), "长发与丸子头的差异").toBeGreaterThanOrEqual(30);
  });

  it("hangs the ponytail on the viewer's right after mirroring its raw sprite", async () => {
    const ponytail = await readLibrarySprite("avatar-hair-ponytail", "sprite-brown.png");
    const midX = AVATAR_CANVAS_WIDTH / 2;
    const left = countOpaque(ponytail, (x) => x < midX);
    const right = countOpaque(ponytail, (x) => x >= midX);
    expect(right, "马尾辫子应垂在画面右侧").toBeGreaterThan(left);
    // 肩线附近的尾梢必须整段落在右半侧，不再甩到左边（第 18 行左侧是短发鬓角，不算尾梢）。
    expect(countOpaque(ponytail, (x, y) => y >= 19 && x < midX), "尾梢不该甩到左侧").toBe(0);
    const entry = (await avatarEntries()).find((candidate) => candidate.id === "avatar-hair-ponytail");
    expect(entry?.processing?.mirrorX, "马尾朝向应由处理参数记录").toBe(true);
    expect(entry?.processing?.capFrom, "马尾需要借用短发发际线补全前额").toBe("avatar-hair-short");
    // 前额发际线不能被掏空露头皮：第 13、14 行的额头中段要几乎连成整片。
    const hairline = countOpaque(ponytail, (x, y) => y >= 13 && y <= 14 && x >= 15 && x <= 24);
    expect(hairline, "前额发际线覆盖不足").toBeGreaterThanOrEqual(18);
  });

  it("keeps facial-hair states distinguishable and never covers the eyes", async () => {
    const base = await readLibrarySprite(AVATAR_BASE.assetId, AVATAR_BASE.file);
    // 两只眼睛各占两个深色像素，藏在脸部内部区域（避开脸部轮廓线）。
    const eyePixels: [number, number][] = [];
    for (let y = 17; y <= 20; y++) {
      for (let x = 16; x <= 24; x++) {
        const i = (y * base.width + x) * 4;
        const luminance =
          0.2126 * (base.data[i] ?? 0) +
          0.7152 * (base.data[i + 1] ?? 0) +
          0.0722 * (base.data[i + 2] ?? 0);
        if (luminance < 110) eyePixels.push([x, y]);
      }
    }
    expect(eyePixels, "基础脸应能识别出两只眼睛的深色像素").toHaveLength(4);

    // 所有上层素材（含各种发型、胡须、头饰）都不能盖住眼睛像素。
    for (const style of AVATAR_HAIR_STYLES) {
      const image = await readLibrarySprite(style.assetId, "sprite-brown.png");
      for (const [x, y] of eyePixels) {
        expect(image.data[(y * image.width + x) * 4 + 3], `${style.id} 挡住了眼睛`).toBe(0);
      }
    }
    for (const option of [...AVATAR_FACIAL_HAIRS, ...AVATAR_HEADWEAR]) {
      if (option.assetId === null) continue;
      const image = await readLibrarySprite(option.assetId, "sprite.png");
      for (const [x, y] of eyePixels) {
        expect(image.data[(y * image.width + x) * 4 + 3], `${option.id} 挡住了眼睛`).toBe(0);
      }
    }

    const composed = new Map<string, RgbaImage>();
    const layerCounts = new Map<string, number>();
    for (const state of AVATAR_FACIAL_HAIRS) {
      const layers = (await loadAvatarLayers({ ...AVATAR_DEFAULT_SELECTION, facialHair: state.id })).filter(
        (layer) => layer.spec.kind === "base" || layer.spec.kind === "facial-hair",
      );
      const facialLayer = layers.find((layer) => layer.spec.kind === "facial-hair");
      layerCounts.set(state.id, facialLayer ? countOpaque(facialLayer.image) : 0);
      composed.set(state.id, composeAvatarLayers(layers));
    }

    // 无胡须 → 胡茬 → 络腮胡的像素量逐级增加；胡茬与络腮胡都明显改变下半脸。
    expect(layerCounts.get("clean")).toBe(0);
    expect(layerCounts.get("stubble")).toBeGreaterThanOrEqual(20);
    expect(layerCounts.get("beard"), "络腮胡应明显多于胡茬").toBeGreaterThan(
      (layerCounts.get("stubble") ?? 0) + 15,
    );
    const clean = composed.get("clean") as RgbaImage;
    const stubble = composed.get("stubble") as RgbaImage;
    const beard = composed.get("beard") as RgbaImage;
    expect(pixelDifference(clean, stubble), "无胡须与胡茬要能区分").toBeGreaterThanOrEqual(20);
    expect(pixelDifference(clean, beard), "无胡须与络腮胡要能区分").toBeGreaterThanOrEqual(40);
    expect(pixelDifference(stubble, beard), "胡茬与络腮胡要能区分").toBeGreaterThanOrEqual(20);
    expect(
      meanFaceLuminance(clean, base) - meanFaceLuminance(beard, base),
      "络腮胡应显著压暗下半脸",
    ).toBeGreaterThanOrEqual(20);

    // 五种胡须状态两两叠出来差异都在 15 像素以上。
    for (let i = 0; i < AVATAR_FACIAL_HAIRS.length; i++) {
      for (let j = i + 1; j < AVATAR_FACIAL_HAIRS.length; j++) {
        const a = composed.get(AVATAR_FACIAL_HAIRS[i]!.id) as RgbaImage;
        const b = composed.get(AVATAR_FACIAL_HAIRS[j]!.id) as RgbaImage;
        expect(
          pixelDifference(a, b),
          `${AVATAR_FACIAL_HAIRS[i]!.id} 与 ${AVATAR_FACIAL_HAIRS[j]!.id} 差异太小`,
        ).toBeGreaterThanOrEqual(15);
      }
    }
  });

  it("keeps all six headwear options distinct and above the face", async () => {
    const images = new Map<string, RgbaImage>();
    for (const option of AVATAR_HEADWEAR) {
      if (option.assetId === null) continue;
      const image = await readLibrarySprite(option.assetId, "sprite.png");
      images.set(option.id, image);
      expect(countOpaque(image), `${option.id} 头饰像素太少`).toBeGreaterThan(40);
      const bounds = opaqueBounds(image);
      expect(bounds?.y1, `${option.id} 不该盖住嘴巴以下`).toBeLessThanOrEqual(21);
    }
    const ids = [...images.keys()];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        expect(
          pixelDifference(images.get(ids[i]!) as RgbaImage, images.get(ids[j]!) as RgbaImage),
          `${ids[i]} 与 ${ids[j]} 头饰差异太小`,
        ).toBeGreaterThanOrEqual(25);
      }
    }
  });

  it("tucks tall hairstyles under crown-covering headwear without clipping headbands that sit on hair", async () => {
    const crownHeadwear = AVATAR_HEADWEAR.filter((option) => option.assetId !== null && option.hidesHairTop);
    expect(crownHeadwear.map((option) => option.id)).toEqual(["straw-hat", "cap", "beanie", "headphones"]);

    for (const headwear of crownHeadwear) {
      const headwearImage = await readLibrarySprite(headwear.assetId as string, "sprite.png");
      // 头饰每一列最上方的不透明像素：头发不允许露在它上面。
      const tops = new Array<number | undefined>(AVATAR_CANVAS_WIDTH).fill(undefined);
      for (let x = 0; x < headwearImage.width; x++) {
        for (let y = 0; y < headwearImage.height; y++) {
          if ((headwearImage.data[(y * headwearImage.width + x) * 4 + 3] ?? 0) === 0) continue;
          tops[x] = y;
          break;
        }
      }
      for (const style of AVATAR_HAIR_STYLES) {
        const selection: AvatarSelection = {
          ...AVATAR_DEFAULT_SELECTION,
          hairStyle: style.id,
          headwear: headwear.id,
        };
        const layers = await loadAvatarLayers(selection);
        const withHair = composeAvatarLayers(layers);
        const withoutHair = composeAvatarLayers(layers.filter((layer) => layer.spec.kind !== "hair"));
        let leaks = 0;
        const firstLeaks: string[] = [];
        for (let x = 0; x < AVATAR_CANVAS_WIDTH; x++) {
          const top = tops[x];
          if (top === undefined) continue;
          for (let y = 0; y < top; y++) {
            const i = (y * AVATAR_CANVAS_WIDTH + x) * 4;
            const samePixel =
              withHair.data[i] === withoutHair.data[i] &&
              withHair.data[i + 1] === withoutHair.data[i + 1] &&
              withHair.data[i + 2] === withoutHair.data[i + 2] &&
              withHair.data[i + 3] === withoutHair.data[i + 3];
            if (samePixel) continue;
            leaks++;
            if (firstLeaks.length < 5) firstLeaks.push(`(${x},${y})`);
          }
        }
        expect(leaks, `${style.id} × ${headwear.id} 帽顶以上露出头发: ${firstLeaks.join(" ")}`).toBe(0);
        // 裁剪只压住帽顶以上，帽子下面仍要看得见头发；寸头戴鸭舌帽本来就会被整顶盖住。
        if (style.id !== "buzz") {
          expect(
            pixelDifference(withHair, withoutHair),
            `${style.id} × ${headwear.id} 头发被整层裁没了`,
          ).toBeGreaterThan(0);
        }
      }
    }

    // 花环与兔耳发箍戴在头发上，不能把发髻裁掉。
    for (const headwear of AVATAR_HEADWEAR.filter((option) => option.assetId !== null && !option.hidesHairTop)) {
      const selection: AvatarSelection = {
        ...AVATAR_DEFAULT_SELECTION,
        hairStyle: "bun",
        headwear: headwear.id,
      };
      const layers = await loadAvatarLayers(selection);
      const withHair = composeAvatarLayers(layers);
      const withoutHair = composeAvatarLayers(layers.filter((layer) => layer.spec.kind !== "hair"));
      expect(
        pixelDifferenceUpTo(withHair, withoutHair, 12),
        `${headwear.id} 不该裁掉发髻`,
      ).toBeGreaterThan(0);
    }
  });

  it("keeps outfit colours as palette swaps on the same garment and keeps outfits clear of the head", async () => {
    for (const outfit of AVATAR_OUTFITS) {
      const moss = await readLibrarySprite(outfit.assetId, "sprite-moss.png");
      expect(countOpaque(moss), `${outfit.id} 服装像素太少`).toBeGreaterThan(120);
      const bounds = opaqueBounds(moss);
      expect(bounds?.y0, `${outfit.id} 不该盖住脸`).toBeGreaterThanOrEqual(22);

      const signatures = new Set<string>();
      const byColor = new Map<string, RgbaImage>();
      for (const color of AVATAR_OUTFIT_COLORS) {
        const image = await readLibrarySprite(outfit.assetId, `sprite-${color.id}.png`);
        byColor.set(color.id, image);
        expect(alphaMaskDifference(moss, image), `${outfit.id}/${color.id} 换色不该改变服装轮廓`).toBe(0);
        signatures.add(colorSignature(image));
      }
      expect(signatures.size, `${outfit.id} 六种主色应产生六套不同配色`).toBe(6);

      // 任意两种主色之间至少 20 个像素不同。
      for (let i = 0; i < AVATAR_OUTFIT_COLORS.length; i++) {
        for (let j = i + 1; j < AVATAR_OUTFIT_COLORS.length; j++) {
          const a = byColor.get(AVATAR_OUTFIT_COLORS[i]!.id) as RgbaImage;
          const b = byColor.get(AVATAR_OUTFIT_COLORS[j]!.id) as RgbaImage;
          expect(
            pixelDifference(a, b),
            `${outfit.id} 的 ${AVATAR_OUTFIT_COLORS[i]!.id} 与 ${AVATAR_OUTFIT_COLORS[j]!.id} 太接近`,
          ).toBeGreaterThanOrEqual(20);
        }
      }
    }
  });

  it("composes layered avatars on the shared canvas without misalignment or face corruption", async () => {
    const selection: AvatarSelection = {
      hairStyle: "long",
      hairColor: "chestnut",
      facialHair: "beard",
      headwear: "bunny-ears",
      outfit: "tea",
      outfitColor: "plum",
    };
    const composed = await composeSelection(selection);
    expect([composed.width, composed.height]).toEqual([AVATAR_CANVAS_WIDTH, AVATAR_CANVAS_HEIGHT]);

    // 图层叠完后，眼睛与脸的中央仍保留基础像素（没被头发、胡须、头饰改花）。
    const single: AvatarSelection = {
      ...selection,
      hairStyle: "short",
      hairColor: "brown",
      facialHair: "clean",
      headwear: "none",
      outfit: "gardener",
      outfitColor: "moss",
    };
    const singleComposed = await composeSelection(single);
    // 叠层必须真的生效：全副武装与默认三层应有明显差异。
    expect(pixelDifference(composed, singleComposed)).toBeGreaterThanOrEqual(80);
    // 脚底与画布底边仍然对齐。
    expect(opaqueBounds(composed)?.y1).toBe(AVATAR_ANCHOR_Y);
    // 不允许传入尺寸不一致的层，防止锚点错位。
    const baseLayer = (await loadAvatarLayers(single))[0] as AvatarLayerImage;
    expect(() =>
      composeAvatarLayers([
        baseLayer,
        { spec: baseLayer.spec, image: { width: 10, height: 10, data: new Uint8ClampedArray(400) } },
      ]),
    ).toThrow(RangeError);
  });
});

describe("avatar overhead layout", () => {
  it("keeps name and chat bubble anchors above the tallest hair and headwear", async () => {
    // 收集所有发型与头饰素材的最高点，确认没有超出统一画布顶行约定。
    let tallestTopRow = AVATAR_CANVAS_HEIGHT;
    for (const style of AVATAR_HAIR_STYLES) {
      for (const color of AVATAR_HAIR_COLORS) {
        const image = await readLibrarySprite(style.assetId, `sprite-${color.id}.png`);
        tallestTopRow = Math.min(tallestTopRow, opaqueBounds(image)?.y0 ?? AVATAR_CANVAS_HEIGHT);
      }
    }
    for (const option of AVATAR_HEADWEAR) {
      if (option.assetId === null) continue;
      const image = await readLibrarySprite(option.assetId, "sprite.png");
      tallestTopRow = Math.min(tallestTopRow, opaqueBounds(image)?.y0 ?? AVATAR_CANVAS_HEIGHT);
    }
    // 声明的最顶行不能低于实际最高发型/头饰；否则名字与气泡会压到头饰上。
    expect(AVATAR_OVERHEAD_TOP_ROW).toBeLessThanOrEqual(tallestTopRow);

    const standingY = 150;
    const nameHeightPx = 10;
    const layout = computeAvatarOverheadLayout(standingY, nameHeightPx);
    // 运行时按 AVATAR_RENDER_SCALE 缩放，锚点向下取整；名字底边必须落在最高层精灵顶边之上并保住留白。
    const scaledAnchorY = Math.floor(AVATAR_ANCHOR_Y * AVATAR_RENDER_SCALE);
    const tallestTopY = standingY - scaledAnchorY + Math.floor(tallestTopRow * AVATAR_RENDER_SCALE);
    expect(layout.nameBottomY).toBeLessThan(tallestTopY);
    expect(tallestTopY - layout.nameBottomY - 1).toBeGreaterThanOrEqual(AVATAR_NAME_CLEARANCE);

    const nameTopY = layout.nameBottomY - nameHeightPx + 1;
    expect(layout.bubbleBottomY).toBeLessThan(nameTopY);
    expect(nameTopY - layout.bubbleBottomY - 1).toBeGreaterThanOrEqual(AVATAR_BUBBLE_CLEARANCE);
    // 每个组合叠出来的实际顶边也不得压到名字锚点。
    const combined = await composeSelection({
      hairStyle: "bun",
      hairColor: "brown",
      facialHair: "beard",
      headwear: "bunny-ears",
      outfit: "gardener",
      outfitColor: "moss",
    });
    const topRow = opaqueBounds(combined)?.y0 ?? AVATAR_CANVAS_HEIGHT;
    const actualTopY = standingY - scaledAnchorY + Math.floor(topRow * AVATAR_RENDER_SCALE);
    expect(layout.nameBottomY).toBeLessThan(actualTopY);
    expect(actualTopY - layout.nameBottomY - 1).toBeGreaterThanOrEqual(AVATAR_NAME_CLEARANCE);
    // 自定义缩放（如地图换成 1:1 原尺寸）同样按缩放后的顶边留白。
    const unscaledLayout = computeAvatarOverheadLayout(standingY, nameHeightPx, 1);
    const unscaledTopY = standingY - (AVATAR_ANCHOR_Y - tallestTopRow);
    expect(unscaledLayout.nameBottomY).toBeLessThan(unscaledTopY);
    expect(unscaledTopY - unscaledLayout.nameBottomY - 1).toBeGreaterThanOrEqual(AVATAR_NAME_CLEARANCE);
  });
});

describe("avatar layer processing", () => {
  it(
    "re-processes every avatar asset from its manifest parameters into pixel-identical sprites",
    { timeout: 180_000 },
    async () => {
      const entries = await avatarEntries();
      expect(entries).toHaveLength(AVATAR_ASSET_IDS.length);
      const workDir = await mkdtemp(join(tmpdir(), "process-avatar-manifest-"));
      try {
        for (const entry of entries) {
          const outDir = join(workDir, entry.id);
          const result = await runProcessAvatar(["--name", entry.id, "--out-dir", outDir]);
          expect(result.code, `${entry.id}: ${result.output}`).toBe(0);
          for (const [key, file] of Object.entries(entry.files)) {
            if (!key.startsWith("sprite")) continue;
            const fresh = await decodePng(new Uint8Array(await readFile(join(outDir, file))));
            const stored = await readLibrarySprite(entry.id, file);
            expect([fresh.width, fresh.height], `${entry.id}/${file} 尺寸`).toEqual([stored.width, stored.height]);
            expect(
              Array.from(fresh.data),
              `${entry.id}/${file} 重处理结果应与入库精灵逐像素一致`,
            ).toEqual(Array.from(stored.data));
          }
        }
      } finally {
        await rm(workDir, { recursive: true, force: true });
      }
    },
  );
});
