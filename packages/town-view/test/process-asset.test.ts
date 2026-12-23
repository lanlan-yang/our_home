import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { RgbaImage } from "ply2d";
import { decodePng, encodePng } from "ply2d/importers/png";
import { describe, expect, it } from "vitest";

/** packages/town-view 目录，命令行与素材路径都相对它解析。 */
const PACKAGE_DIR = fileURLToPath(new URL("..", import.meta.url));
/** 素材库与唯一索引，按 manifest 参数重跑时从这里取输入与处理参数。 */
const LIBRARY_DIR = join(PACKAGE_DIR, "assets", "library");
const MANIFEST_PATH = join(PACKAGE_DIR, "assets", "manifest.json");

/** 单件素材在 manifest 里记录的处理参数。 */
interface ProcessingEntry {
  /** 处理脚本，只有 process-asset.ts 的条目参与重处理。 */
  script?: string;
  /** 纯色底颜色，形如 #FF00FF。 */
  keyColor?: string;
  /** 对纯色底的容忍度。 */
  keyTolerance?: number;
  /** 是否裁掉透明边。 */
  cropToOpaque?: boolean;
  /** 降采样方式。 */
  downsample?: string;
  /** 缩放限定框宽高与颜色上限。 */
  maxWidth?: number;
  maxHeight?: number;
  maxColors?: number;
  /** 期望输出尺寸。 */
  outputWidth?: number;
  outputHeight?: number;
  /** 强制拉伸到的尺寸与拉伸方式（木桥必须盖满 48×16 桥位）。 */
  forcedSize?: string;
  forcedSizeMethod?: string;
  /** 横向平铺时把右列复制成左列的记录（木栅栏接缝处理）。 */
  tileableEdges?: string;
}

/** manifest 中一条素材的测试所需字段。 */
interface AssetEntry {
  /** 素材 id，也是素材库里的目录名。 */
  id: string;
  /** 素材类型，只重处理单件。 */
  type: string;
  /** 处理参数。 */
  processing?: ProcessingEntry;
}

/** manifest 顶层结构。 */
interface Manifest {
  /** 素材条目列表。 */
  assets: AssetEntry[];
}

/** 按素材 id 读取 manifest 里的处理参数，并断言它确实由 process-asset.ts 处理。 */
async function assetProcessing(id: string): Promise<ProcessingEntry> {
  const manifest = JSON.parse(await readFile(MANIFEST_PATH, "utf8")) as Manifest;
  const asset = manifest.assets.find((candidate) => candidate.id === id);
  expect(asset, `manifest 里没有 ${id}`).toBeTruthy();
  expect(asset?.processing?.script, `${id} 的处理脚本`).toBe("scripts/process-asset.ts");
  return asset!.processing!;
}

/** 把 manifest 处理参数翻成命令行参数，保证测试真的“按 manifest 参数”重处理。 */
function manifestArgs(processing: ProcessingEntry): string[] {
  const args = [
    "--key",
    processing.keyColor ?? "",
    "--tolerance",
    String(processing.keyTolerance),
    "--downsample",
    processing.downsample ?? "nearest",
    "--max-width",
    String(processing.maxWidth),
    "--max-height",
    String(processing.maxHeight),
    "--max-colors",
    String(processing.maxColors),
  ];
  // 木桥这种强制盖满桥位的素材，把 manifest 记的强制尺寸与拉伸方式原样传进去。
  if (processing.forcedSize) {
    args.push("--forced-size", processing.forcedSize);
    if (processing.forcedSizeMethod) args.push("--forced-size-method", processing.forcedSizeMethod);
  }
  // 木栅栏记录了平铺接缝处理，也原样传入。
  if (processing.tileableEdges) args.push("--tileable-edges", processing.tileableEdges);
  return args;
}

/** 64×64 的确定性噪点图：模拟 AI 原图的颗粒，好让最近邻与区域平均拉开差距。 */
function grainyImage(): RgbaImage {
  const data = new Uint8ClampedArray(64 * 64 * 4);
  for (let i = 0; i < 64 * 64; i++) {
    data[i * 4] = (i * 37) % 256;
    data[i * 4 + 1] = (i * 91) % 256;
    data[i * 4 + 2] = (i * 13) % 256;
    data[i * 4 + 3] = 255;
  }
  return { width: 64, height: 64, data };
}

/** 命令行运行结果：退出码与合并后的标准输出/错误。 */
interface RunResult {
  /** 子进程退出码；被信号终止时为 null。 */
  code: number | null;
  /** stdout 与 stderr 合并文本，用于失败时定位。 */
  output: string;
}

/** 直接 spawn 像素化命令，只看它对外暴露的退出码和输出。 */
function runProcessAsset(args: string[]): Promise<RunResult> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, [join(PACKAGE_DIR, "scripts", "process-asset.ts"), ...args], {
      cwd: PACKAGE_DIR,
    });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.on("error", rejectRun);
    child.on("close", (code) => resolveRun({ code, output }));
  });
}

describe("process:asset 命令行", () => {
  it("同一输入跑两次 box 降采样，输出逐字节一致", { timeout: 60_000 }, async () => {
    const workDir = await mkdtemp(join(tmpdir(), "process-asset-box-"));
    try {
      const input = join(workDir, "raw.png");
      await writeFile(input, await encodePng(grainyImage()));
      const args = ["--input", input, "--max-width", "16", "--max-height", "16", "--max-colors", "32", "--downsample", "box"];

      const first = join(workDir, "box-1.png");
      const second = join(workDir, "box-2.png");
      const firstRun = await runProcessAsset([...args, "--output", first]);
      const secondRun = await runProcessAsset([...args, "--output", second]);

      expect(firstRun.code, firstRun.output).toBe(0);
      expect(secondRun.code, secondRun.output).toBe(0);
      expect(Buffer.compare(await readFile(first), await readFile(second)), "两次 box 输出必须一致").toBe(0);
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });

  it("box 与最近邻的输出像素不同，确认 --downsample 真的生效", { timeout: 60_000 }, async () => {
    const workDir = await mkdtemp(join(tmpdir(), "process-asset-compare-"));
    try {
      const input = join(workDir, "raw.png");
      await writeFile(input, await encodePng(grainyImage()));
      const args = ["--input", input, "--max-width", "16", "--max-height", "16", "--max-colors", "32"];

      const nearest = join(workDir, "nearest.png");
      const box = join(workDir, "box.png");
      expect((await runProcessAsset([...args, "--output", nearest])).code).toBe(0);
      expect((await runProcessAsset([...args, "--output", box, "--downsample", "box"])).code).toBe(0);

      expect(Buffer.compare(await readFile(nearest), await readFile(box))).not.toBe(0);
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });

  it("不认识的降采样方式直接以非零退出码失败", { timeout: 60_000 }, async () => {
    const workDir = await mkdtemp(join(tmpdir(), "process-asset-bad-mode-"));
    try {
      const input = join(workDir, "raw.png");
      await writeFile(input, await encodePng(grainyImage()));

      const result = await runProcessAsset([
        "--input",
        input,
        "--output",
        join(workDir, "out.png"),
        "--downsample",
        "bilinear",
      ]);

      expect(result.code).not.toBe(0);
      expect(result.output).toContain("nearest");
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });

  it("按 manifest 参数重处理全部 13 件单件，输出与入库精灵逐像素一致", { timeout: 120_000 }, async () => {
    const manifest = JSON.parse(await readFile(MANIFEST_PATH, "utf8")) as Manifest;
    const singleAssets = manifest.assets.filter(
      (asset) => asset.type === "single" && asset.processing?.script === "scripts/process-asset.ts",
    );
    expect(singleAssets).toHaveLength(13);

    const workDir = await mkdtemp(join(tmpdir(), "process-asset-manifest-"));
    try {
      for (const asset of singleAssets) {
        const processing = await assetProcessing(asset.id);
        const output = join(workDir, `${asset.id}.png`);
        const result = await runProcessAsset([
          "--input",
          join(LIBRARY_DIR, asset.id, "raw.png"),
          "--output",
          output,
          ...manifestArgs(processing),
        ]);
        expect(result.code, `${asset.id}: ${result.output}`).toBe(0);

        const generated = await decodePng(new Uint8Array(await readFile(output)));
        const committed = await decodePng(
          new Uint8Array(await readFile(join(LIBRARY_DIR, asset.id, "sprite.png"))),
        );
        expect(
          [generated.width, generated.height],
          `${asset.id} 输出尺寸应等于 manifest 记录的 outputWidth×outputHeight`,
        ).toEqual([processing.outputWidth, processing.outputHeight]);
        expect(Array.from(generated.data), `${asset.id} 重处理结果应与入库精灵逐像素一致`).toEqual(
          Array.from(committed.data),
        );
      }
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });
});
