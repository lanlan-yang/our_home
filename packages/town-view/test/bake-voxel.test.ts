import { spawn } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { decodePng } from "ply2d/importers/png";
import { describe, expect, it } from "vitest";

/** packages/town-view 目录，命令行与素材路径相对它解析。 */
const PACKAGE_DIR = fileURLToPath(new URL("..", import.meta.url));
/** stone-04 在素材库里的目录：读取已入库的四张视图与 voxel.png 对照。 */
const STONE_DIR = join(PACKAGE_DIR, "assets", "library", "stone-04");
/** 唯一索引：烘焙产物的尺寸与锚点以这里记录的 voxelBake 为准。 */
const MANIFEST_PATH = join(PACKAGE_DIR, "assets", "manifest.json");

/** manifest 里 stone-04 的体素烘焙记录。 */
interface VoxelBakeRecord {
  /** 烘焙脚本路径。 */
  script: string;
  /** 体素体积规格。 */
  volume: string;
  /** 烘焙产物宽度。 */
  outputWidth: number;
  /** 烘焙产物高度。 */
  outputHeight: number;
  /** 锚点横坐标。 */
  anchorX: number;
  /** 锚点纵坐标。 */
  anchorY: number;
}

/** manifest 顶层结构（测试只读 stone-04 条目）。 */
interface Manifest {
  /** 素材条目列表。 */
  assets: Array<{ id: string; voxelBake?: VoxelBakeRecord }>;
}

/** 命令行运行结果：退出码与合并后的标准输出/错误。 */
interface RunResult {
  /** 子进程退出码；被信号终止时为 null。 */
  code: number | null;
  /** stdout 与 stderr 合并文本，用于失败时定位。 */
  output: string;
}

/** 直接 spawn 体素烘焙命令，只看它对外暴露的退出码和输出。 */
function runBakeVoxel(args: string[]): Promise<RunResult> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, [join(PACKAGE_DIR, "scripts", "bake-voxel.ts"), ...args], {
      cwd: PACKAGE_DIR,
    });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.on("error", rejectRun);
    child.on("close", (code) => resolveRun({ code, output }));
  });
}

describe("bake:voxel 命令行", () => {
  it("重烘 stone-04 的 voxel.png，尺寸与锚点符合 manifest 记录且与入库逐像素一致", { timeout: 60_000 }, async () => {
    const manifest = JSON.parse(await readFile(MANIFEST_PATH, "utf8")) as Manifest;
    const stone = manifest.assets.find((asset) => asset.id === "stone-04");
    const recorded = stone?.voxelBake;
    expect(recorded, "manifest 缺少 stone-04 的 voxelBake 记录").toBeTruthy();
    if (!recorded) return;

    const workDir = await mkdtemp(join(tmpdir(), "bake-voxel-"));
    try {
      // 把四张视图复制到临时目录再烘焙，绝不覆盖入库产物。
      for (const view of ["top", "side", "front", "back"]) {
        await copyFile(join(STONE_DIR, `${view}.png`), join(workDir, `${view}.png`));
      }

      const result = await runBakeVoxel(["--name", "stone-04", "--dir", workDir]);
      expect(result.code, result.output).toBe(0);

      const baked = await decodePng(new Uint8Array(await readFile(join(workDir, "voxel.png"))));
      const committed = await decodePng(new Uint8Array(await readFile(join(STONE_DIR, "voxel.png"))));
      expect([baked.width, baked.height], "烘焙产物尺寸应与 manifest 记录一致").toEqual([
        recorded.outputWidth,
        recorded.outputHeight,
      ]);
      expect(baked.width >> 1, "锚点横向在底边正中").toBe(recorded.anchorX);
      expect(baked.height - 1, "锚点纵向在最底行").toBe(recorded.anchorY);
      // 标准输出打印的尺寸与锚点也要和 manifest 记录一致，方便人工核对。
      expect(result.output).toContain(`${recorded.outputWidth}x${recorded.outputHeight}`);
      expect(result.output).toContain(`(${recorded.anchorX}, ${recorded.anchorY})`);
      expect(Array.from(baked.data), "重烘产物应与入库 voxel.png 逐像素一致").toEqual(
        Array.from(committed.data),
      );
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });

  it("没有对应体素规格时以非零退出码失败", { timeout: 60_000 }, async () => {
    const workDir = await mkdtemp(join(tmpdir(), "bake-voxel-unknown-"));
    try {
      const result = await runBakeVoxel(["--name", "ghost-01", "--dir", workDir]);
      expect(result.code).not.toBe(0);
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });
});
