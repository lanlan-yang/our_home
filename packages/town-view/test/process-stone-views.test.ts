import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { decodePng } from "ply2d/importers/png";
import { describe, expect, it } from "vitest";

/** packages/town-view 目录，命令行相对它解析。 */
const PACKAGE_DIR = fileURLToPath(new URL("..", import.meta.url));
/** 素材库根目录，测试读 stone-04 已入库的四视图模型表与拆分后的四张视图。 */
const LIBRARY_DIR = join(PACKAGE_DIR, "assets", "library", "stone-04");

/** 命令行运行结果：退出码与合并后的标准输出/错误。 */
interface RunResult {
  /** 子进程退出码；被信号终止时为 null。 */
  code: number | null;
  /** stdout 与 stderr 合并文本，用于失败时定位。 */
  output: string;
}

/** 直接 spawn 四视图拆分命令，只看它对外暴露的退出码和输出。 */
function runStoneViews(args: string[]): Promise<RunResult> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, [join(PACKAGE_DIR, "scripts", "process-stone-views.ts"), ...args], {
      cwd: PACKAGE_DIR,
    });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.on("error", rejectRun);
    child.on("close", (code) => resolveRun({ code, output }));
  });
}

describe("process:stone-views 命令行", () => {
  it("把石头四视图模型表拆成四张像素化视图，与入库视图逐像素一致", { timeout: 60_000 }, async () => {
    const outputDir = await mkdtemp(join(tmpdir(), "stone-views-"));
    try {
      const result = await runStoneViews([
        "--input",
        join(LIBRARY_DIR, "views-raw.png"),
        "--name",
        "stone-04",
        "--output-dir",
        outputDir,
        "--size",
        "8x6x5",
        "--key",
        "ff00ff",
        "--tolerance",
        "48",
        "--max-colors",
        "32",
      ]);

      expect(result.code, result.output).toBe(0);

      // 四张视图按目标体素规格输出：俯视 宽×深、侧视 深×高、前后 宽×高。
      const expectedSizes: Record<string, [number, number]> = {
        top: [8, 6],
        side: [6, 5],
        front: [8, 5],
        back: [8, 5],
      };
      for (const [view, [width, height]] of Object.entries(expectedSizes)) {
        const outputPath = join(outputDir, `${view}.png`);
        expect(existsSync(outputPath), `缺少 ${view}.png`).toBe(true);
        const generated = await decodePng(new Uint8Array(await readFile(outputPath)));
        const committed = await decodePng(new Uint8Array(await readFile(join(LIBRARY_DIR, `${view}.png`))));
        expect([generated.width, generated.height], `${view}.png 尺寸`).toEqual([width, height]);
        expect(Array.from(generated.data), `${view}.png 应与入库视图逐像素一致`).toEqual(
          Array.from(committed.data),
        );
      }
    } finally {
      await rm(outputDir, { recursive: true, force: true });
    }
  });

  it("缺少必填参数时以非零退出码失败", { timeout: 60_000 }, async () => {
    const outputDir = await mkdtemp(join(tmpdir(), "stone-views-missing-"));
    try {
      const result = await runStoneViews([
        "--input",
        join(LIBRARY_DIR, "views-raw.png"),
        "--name",
        "stone-04",
        "--output-dir",
        outputDir,
        "--key",
        "ff00ff",
      ]);

      expect(result.code).not.toBe(0);
    } finally {
      await rm(outputDir, { recursive: true, force: true });
    }
  });
});
