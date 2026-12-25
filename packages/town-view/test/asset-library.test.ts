import { access, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { RgbaImage } from "ply2d";
import { decodePng } from "ply2d/importers/png";
/** 暂时保留在素材库里的 23 件已退役分层化身层目录（ADR-0010：后续单独清理）。 */
const ARCHIVED_LAYERED_AVATAR_ASSET_IDS = [
  "avatar-base",
  "avatar-facial-beard",
  "avatar-facial-goatee",
  "avatar-facial-mustache",
  "avatar-facial-stubble",
  "avatar-hair-bun",
  "avatar-hair-buzz",
  "avatar-hair-curly",
  "avatar-hair-long",
  "avatar-hair-ponytail",
  "avatar-hair-short",
  "avatar-headwear-beanie",
  "avatar-headwear-bunny-ears",
  "avatar-headwear-cap",
  "avatar-headwear-flower-crown",
  "avatar-headwear-headphones",
  "avatar-headwear-straw-hat",
  "avatar-outfit-chef",
  "avatar-outfit-fisher",
  "avatar-outfit-gardener",
  "avatar-outfit-hiker",
  "avatar-outfit-painter",
  "avatar-outfit-tea",
] as const;

/** 素材库根目录与唯一索引，测试里的路径都从这两处出发。 */
const LIBRARY_DIR = fileURLToPath(new URL("../assets/library/", import.meta.url));
const MANIFEST_PATH = fileURLToPath(new URL("../assets/manifest.json", import.meta.url));
/** 体积来源的三种取值：四视图雕刻、直接体素、单层手绘立面。 */
const VOLUME_SOURCES = ["four-view", "voxel", "sprite"];
/** 俯视小镇首批 13 件：06 票逐件生成并像素化入库，四件另带四视图模型表；07 票过闸门后只有石头改走四视图烘焙。 */
const TOWN_ASSETS = [
  { id: "house-01", target: "80x72", sheet: false, volumeSource: "sprite" },
  { id: "house-02", target: "64x64", sheet: false, volumeSource: "sprite" },
  { id: "torii-01", target: "48x40", sheet: false, volumeSource: "sprite" },
  { id: "sakura-01", target: "48x64", sheet: false, volumeSource: "sprite" },
  { id: "maple-01", target: "48x64", sheet: false, volumeSource: "sprite" },
  { id: "tree-04", target: "40x56", sheet: false, volumeSource: "sprite" },
  { id: "bush-02", target: "24x20", sheet: false, volumeSource: "sprite" },
  { id: "well-01", target: "24x24", sheet: true, volumeSource: "sprite", gateStatus: "failed" },
  { id: "lantern-01", target: "16x24", sheet: true, volumeSource: "sprite", gateStatus: "failed" },
  { id: "bridge-01", target: "48x16", sheet: true, volumeSource: "sprite", gateStatus: "failed" },
  { id: "fence-01", target: "16x16", sheet: false, volumeSource: "sprite" },
  { id: "stone-04", target: "16x12", sheet: true, volumeSource: "four-view", gateStatus: "passed" },
  { id: "flower-01", target: "16x16", sheet: false, volumeSource: "sprite" },
] as const;
/** 俯视小镇整图必须抄出的六组色板，06 票逐件对色时按这六组查漂移。 */
const TOWN_PALETTE_GROUPS = ["grass", "water", "roof", "wood", "sakura", "maple"];
/** 四件带四视图模型表的俯视小镇小件，闸门证据必须归档在各自目录里。 */
const TOWN_FOUR_VIEW_IDS = ["lantern-01", "stone-04", "well-01", "bridge-01"];
/** 本次搬入的整张地面底图与定稿整图。 */
const GROUND_ID = "ground-01";
const KEY_ART_ID = "key-art-03";
/** 素材库只允许保留俯视小镇 15 件素材与分层化身 23 件层素材，旧溪边小景与草稿整图都不搬入。 */
const EXPECTED_IDS = [
  ...TOWN_ASSETS.map((asset) => asset.id),
  GROUND_ID,
  KEY_ART_ID,
  ...ARCHIVED_LAYERED_AVATAR_ASSET_IDS,
].sort();

interface AssetEntry {
  id: string;
  type: string;
  status: string;
  scene?: string;
  volumeSource?: string;
  targetSize?: string;
  prompt?: string;
  model?: string;
  size?: string;
  palette?: Record<string, string[]>;
  files: Record<string, string>;
  processing?: Record<string, unknown>;
  viewSheet?: {
    files: string;
    prompt: string;
    model: string;
    size: string;
    source: string;
    gateStatus: string;
  };
  voxelBake?: {
    script: string;
    volume: string;
    outputWidth: number;
    outputHeight: number;
    anchorX: number;
    anchorY: number;
  };
}

interface Manifest {
  version: number;
  keyArt?: Record<string, string>;
  assets: AssetEntry[];
}

async function readManifest(): Promise<Manifest> {
  return JSON.parse(await readFile(MANIFEST_PATH, "utf8")) as Manifest;
}

function entryOf(manifest: Manifest, id: string): AssetEntry {
  const asset = manifest.assets.find((candidate) => candidate.id === id);
  if (!asset) throw new Error(`manifest 里没有 ${id}`);
  return asset;
}

async function readSprite(id: string): Promise<RgbaImage> {
  return decodePng(new Uint8Array(await readFile(join(LIBRARY_DIR, id, "sprite.png"))));
}

/** 洋红残留判据：离 #FF00FF 足够近才算残留；樱花深粉、枫叶橙红都远在阈值外。 */
const MAGENTA_RESIDUE_DISTANCE = 80;

function isMagentaResidue(r: number, g: number, b: number): boolean {
  const dr = r - 255;
  const dg = g;
  const db = b - 255;
  return Math.sqrt(dr * dr + dg * dg + db * db) < MAGENTA_RESIDUE_DISTANCE;
}

describe("asset library manifest", () => {
  it("keeps only the top-down town assets and puts every asset's files inside its own directory", async () => {
    const manifest = await readManifest();
    expect(manifest.version).toBe(2);
    expect(manifest.keyArt).toEqual({ "topdown-town": KEY_ART_ID });

    const ids = new Set<string>();
    for (const asset of manifest.assets) {
      expect(ids.has(asset.id), `素材 id ${asset.id} 重复`).toBe(false);
      ids.add(asset.id);
      for (const [kind, file] of Object.entries(asset.files)) {
        // 素材库的目录名就是素材 id，文件按约定平铺在目录里，不再套子目录。
        expect(file.includes("/") || file.includes("\\"), `${asset.id} 的 ${kind} 只能是文件名`).toBe(false);
        await expect(
          access(join(LIBRARY_DIR, asset.id, file)),
          `${asset.id} 的 ${kind} 文件不存在`,
        ).resolves.toBeUndefined();
      }
    }

    expect([...ids].sort()).toEqual(EXPECTED_IDS);
    // 素材目录必须与 manifest 一一对应，旧溪边小景目录不能混进来。
    expect((await readdir(LIBRARY_DIR)).sort()).toEqual(EXPECTED_IDS);
  });

  it("labels every sprite with one of the three volume sources and leaves whole images unlabelled", async () => {
    const manifest = await readManifest();
    for (const asset of manifest.assets) {
      // 整图只做风格参考，地面底图只是烘焙产物，两者都不是精灵，不标体积来源。
      if (asset.type === "key-art" || asset.type === "ground") {
        expect(asset.volumeSource, `${asset.id} 不是精灵，不该有体积来源`).toBeUndefined();
        continue;
      }
      expect(VOLUME_SOURCES, `${asset.id} 的体积来源取值`).toContain(asset.volumeSource);
    }
  });

  it("fills the thirteen town entries with generated sprites, prompts and processing parameters", async () => {
    const manifest = await readManifest();
    expect(TOWN_ASSETS).toHaveLength(13);

    for (const expected of TOWN_ASSETS) {
      const asset = entryOf(manifest, expected.id);
      expect(asset.type, `${expected.id} 类型`).toBe("single");
      expect(asset.status, `${expected.id} 状态`).toBe("canonical");
      expect(asset.volumeSource, `${expected.id} 体积来源`).toBe(expected.volumeSource);
      expect(asset.targetSize, `${expected.id} 目标尺寸`).toBe(expected.target);
      expect(asset.prompt, `${expected.id} 缺少 prompt`).toBeTruthy();
      expect(asset.model, `${expected.id} 缺少 model`).toBeTruthy();
      expect(asset.size, `${expected.id} 尺寸`).toBe("1024x1024");
      expect(asset.files.source, `${expected.id} 原图`).toBe("raw.png");
      expect(asset.files.sprite, `${expected.id} 精灵`).toBe("sprite.png");

      expect(asset.processing?.script, `${expected.id} 处理脚本`).toBe("scripts/process-asset.ts");
      expect(asset.processing?.keyColor, `${expected.id} 底色`).toBe("#FF00FF");
      expect(asset.processing?.cropToOpaque, `${expected.id} 裁透明边`).toBe(true);
      expect(asset.processing?.downsample, `${expected.id} 降采样方式`).toBe("nearest");
      expect(asset.processing?.maxColors, `${expected.id} 颜色上限`).toBeLessThanOrEqual(32);
      if (expected.id === "fence-01") {
        expect(asset.processing?.maxColors, "栅栏用 16 色压掉噪点").toBe(16);
        expect(asset.processing?.tileableEdges, "栅栏要记录平铺处理").toBeTruthy();
      }

      const [maxWidthText, maxHeightText] = expected.target.split("x");
      const maxWidth = Number(maxWidthText);
      const maxHeight = Number(maxHeightText);
      expect(asset.processing?.maxWidth, `${expected.id} 最大宽度`).toBe(maxWidth);
      expect(asset.processing?.maxHeight, `${expected.id} 最大高度`).toBe(maxHeight);
      const outputWidth = asset.processing?.outputWidth as number;
      const outputHeight = asset.processing?.outputHeight as number;
      expect(outputWidth, `${expected.id} 输出宽度`).toBeGreaterThan(0);
      expect(outputHeight, `${expected.id} 输出高度`).toBeGreaterThan(0);
      expect(outputWidth, `${expected.id} 输出超宽`).toBeLessThanOrEqual(maxWidth);
      expect(outputHeight, `${expected.id} 输出超高`).toBeLessThanOrEqual(maxHeight);
      if (expected.id === "bridge-01") {
        expect([outputWidth, outputHeight], "木桥必须正好盖住 48×16 的桥位").toEqual([48, 16]);
        expect(asset.processing?.forcedSize, "木桥记录了强制尺寸").toBe("48x16");
      }

      if (expected.sheet) {
        expect(asset.files.views, `${expected.id} 四视图模型表`).toBe("views-raw.png");
        expect(asset.files.slices, `${expected.id} 闸门切片条带`).toBe("slices.png");
        expect(asset.files.check, `${expected.id} 闸门检查图`).toBe("check.png");
        expect(asset.files.notes, `${expected.id} 生成记录`).toBe("notes.md");
        expect(asset.viewSheet?.files, `${expected.id} 模型表记录`).toBe("views-raw.png");
        expect(asset.viewSheet?.prompt, `${expected.id} 模型表 prompt`).toBeTruthy();
        expect(asset.viewSheet?.model, `${expected.id} 模型表 model`).toBeTruthy();
        expect(asset.viewSheet?.size, `${expected.id} 模型表尺寸`).toBe("1024x1024");
        expect(asset.viewSheet?.gateStatus, `${expected.id} 闸门状态`).toBe(expected.gateStatus);

        if (expected.gateStatus === "passed") {
          // 通过闸门的件才拆分视图、雕刻并烘焙 voxel.png；失败件不推进雕刻。
          for (const view of ["top", "side", "front", "back"]) {
            expect(asset.files[view], `${expected.id} 缺 ${view} 视图`).toBe(`${view}.png`);
          }
          expect(asset.files.voxel, `${expected.id} 体素烘焙精灵`).toBe("voxel.png");
          expect(asset.voxelBake?.script, `${expected.id} 烘焙脚本`).toBe("scripts/bake-voxel.ts");
          expect(asset.voxelBake?.volume, `${expected.id} 体素体积`).toBe("8x6x5");
        } else {
          expect(asset.files.voxel, `${expected.id} 闸门失败不该有体素精灵`).toBeUndefined();
          expect(asset.voxelBake, `${expected.id} 闸门失败不该有烘焙记录`).toBeUndefined();
        }
      } else {
        expect(asset.files.views, `${expected.id} 不该带四视图模型表`).toBeUndefined();
        expect(asset.viewSheet, `${expected.id} 不该带模型表记录`).toBeUndefined();
      }
    }
  });

  it("ships every town sprite with clean alpha, at most 32 colours and no magenta residue", async () => {
    const manifest = await readManifest();
    for (const expected of TOWN_ASSETS) {
      const asset = entryOf(manifest, expected.id);
      const image = await readSprite(expected.id);
      expect(image.width, `${expected.id} 输出宽度`).toBe(asset.processing?.outputWidth);
      expect(image.height, `${expected.id} 输出高度`).toBe(asset.processing?.outputHeight);

      const colors = new Set<number>();
      let opaque = 0;
      let partial = 0;
      let magenta = 0;
      for (let i = 0; i < image.data.length; i += 4) {
        const alpha = image.data[i + 3]!;
        if (alpha === 0) continue;
        opaque++;
        if (alpha < 255) partial++;
        const r = image.data[i]!;
        const g = image.data[i + 1]!;
        const b = image.data[i + 2]!;
        colors.add((r << 16) | (g << 8) | b);
        if (isMagentaResidue(r, g, b)) magenta++;
      }

      expect(opaque, `${expected.id} 不该是空图`).toBeGreaterThan(0);
      expect(partial, `${expected.id} 不该有半透明杂边`).toBe(0);
      expect(magenta, `${expected.id} 不该有洋红残留`).toBe(0);
      expect(colors.size, `${expected.id} 颜色数`).toBeLessThanOrEqual(32);

      if (expected.id === "fence-01") {
        // 左右边缘列必须一致，横向平铺时才不会出现接缝色带。
        for (let y = 0; y < image.height; y++) {
          const left = y * image.width * 4;
          const right = (y * image.width + image.width - 1) * 4;
          expect(
            [...image.data.subarray(right, right + 4)],
            `fence-01 第 ${y} 行接缝`,
          ).toEqual([...image.data.subarray(left, left + 4)]);
        }
      }
    }
  });

  it("keeps the four-view sheets at their original size on a magenta backdrop for the gate", async () => {
    const manifest = await readManifest();
    const sheetIds = TOWN_ASSETS.filter((asset) => asset.sheet);
    expect(sheetIds).toHaveLength(4);

    for (const expected of sheetIds) {
      const asset = entryOf(manifest, expected.id);
      expect(asset.viewSheet?.gateStatus, `${expected.id} 闸门状态`).toBe(expected.gateStatus);
      const image = await decodePng(
        new Uint8Array(await readFile(join(LIBRARY_DIR, expected.id, "views-raw.png"))),
      );
      expect([image.width, image.height], `${expected.id} 模型表保持原分辨率`).toEqual([1024, 1024]);

      let magenta = 0;
      for (let i = 0; i < image.data.length; i += 4) {
        if (image.data[i + 3] === 0) continue;
        if (isMagentaResidue(image.data[i]!, image.data[i + 1]!, image.data[i + 2]!)) magenta++;
      }
      expect(magenta / (image.width * image.height), `${expected.id} 模型表要保留洋红底`).toBeGreaterThan(0.4);
    }
  });

  it("archives a gate verdict plus slices and check evidence for every four-view asset", async () => {
    const manifest = await readManifest();
    const sheetAssets = manifest.assets.filter((asset) => asset.files.views !== undefined);
    expect(sheetAssets.map((asset) => asset.id).sort()).toEqual([...TOWN_FOUR_VIEW_IDS].sort());

    for (const asset of sheetAssets) {
      expect(["passed", "failed"], `${asset.id} 闸门结论`).toContain(asset.viewSheet?.gateStatus);
      expect(asset.files.slices, `${asset.id} 切片条带`).toBe("slices.png");
      expect(asset.files.check, `${asset.id} 检查图`).toBe("check.png");
      expect(asset.files.notes, `${asset.id} 闸门记录`).toBe("notes.md");

      for (const file of ["slices.png", "check.png"]) {
        const image = await decodePng(new Uint8Array(await readFile(join(LIBRARY_DIR, asset.id, file))));
        expect(image.width, `${asset.id}/${file} 宽度`).toBeGreaterThan(0);
        expect(image.height, `${asset.id}/${file} 高度`).toBeGreaterThan(0);
      }

      if (asset.viewSheet?.gateStatus === "failed") {
        expect(asset.volumeSource, `${asset.id} 闸门失败要保持单层`).toBe("sprite");
        expect(asset.files.voxel, `${asset.id} 闸门失败不该有体素精灵`).toBeUndefined();
        expect(asset.voxelBake, `${asset.id} 闸门失败不该有烘焙记录`).toBeUndefined();
      } else {
        expect(asset.volumeSource, `${asset.id} 闸门通过改走四视图`).toBe("four-view");
        for (const view of ["top", "side", "front", "back", "voxel"]) {
          expect(asset.files[view], `${asset.id} 缺 ${view}`).toBe(`${view}.png`);
        }
        expect(asset.voxelBake, `${asset.id} 缺体素烘焙记录`).toBeTruthy();
      }
    }
  });

  it("ships the baked stone voxel sprite at its documented size and anchor", async () => {
    const manifest = await readManifest();
    const stone = entryOf(manifest, "stone-04");
    const baked = stone.voxelBake;
    expect(baked).toBeTruthy();
    if (!baked) return;

    const image = await decodePng(new Uint8Array(await readFile(join(LIBRARY_DIR, "stone-04", "voxel.png"))));
    expect([image.width, image.height], "烘焙产物尺寸与 manifest 记录一致").toEqual([
      baked.outputWidth,
      baked.outputHeight,
    ]);
    expect(baked.anchorX, "锚点横向在底边正中").toBe(image.width >> 1);
    expect(baked.anchorY, "锚点纵向在底边最底行").toBe(image.height - 1);

    let opaque = 0;
    let partial = 0;
    for (let i = 0; i < image.data.length; i += 4) {
      const alpha = image.data[i + 3]!;
      if (alpha === 0) continue;
      opaque++;
      if (alpha < 255) partial++;
    }
    expect(opaque, "烘焙精灵不该是空图").toBeGreaterThan(0);
    expect(partial, "烘焙精灵不该有半透明像素").toBe(0);
  });

  it("records prompt, model and size for every asset that already has files", async () => {
    const manifest = await readManifest();
    for (const asset of manifest.assets) {
      if (Object.keys(asset.files).length === 0) continue;
      if (asset.type === "ground") {
        // 地面由代码烘焙，没有 AI 的 prompt、模型与尺寸；来源记在 processing 里。
        expect(asset.prompt, `${asset.id} 不该有 prompt`).toBeUndefined();
        expect(asset.processing, `${asset.id} 缺少 processing`).toBeTruthy();
        continue;
      }
      expect(asset.prompt, `${asset.id} prompt`).toBeTruthy();
      expect(asset.model, `${asset.id} model`).toBeTruthy();
      expect(asset.size, `${asset.id} size`).toBeTruthy();
    }
  });

  it("locks the one canonical town key art with a six-group palette and leaves old scene art out", async () => {
    const manifest = await readManifest();
    const town = manifest.assets.filter(
      (asset) => asset.type === "key-art" && asset.scene === "topdown-town",
    );
    expect(town.map((asset) => asset.id), "俯视小镇只搬入定稿整图").toEqual([KEY_ART_ID]);

    const selected = town[0];
    expect(selected?.status).toBe("canonical");
    expect(manifest.keyArt?.["topdown-town"], "顶层 keyArt 要指向定稿整图").toBe(selected?.id);

    const palette = selected?.palette ?? {};
    for (const group of TOWN_PALETTE_GROUPS) {
      const tones = palette[group];
      expect(Array.isArray(tones), `${KEY_ART_ID} 缺少 ${group} 色板`).toBe(true);
      expect(tones?.length, `${KEY_ART_ID} 的 ${group} 色板太少`).toBeGreaterThanOrEqual(3);
      for (const tone of tones ?? []) expect(tone, `${KEY_ART_ID} 的 ${group} 色值`).toMatch(/^#[0-9a-f]{6}$/);
    }

    expect(manifest.assets.some((asset) => asset.scene === "pixel-scene"), "旧溪边小景整图不该搬入").toBe(false);
  });

  it("bakes the ground from the canonical town key art's tones", async () => {
    const manifest = await readManifest();
    const ground = entryOf(manifest, GROUND_ID);
    expect(ground.processing?.toneSource, "地面底图的草地与水面色调来源").toBe(KEY_ART_ID);
  });
});
