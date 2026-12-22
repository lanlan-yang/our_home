import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { decodePng } from "ply2d/importers/png";

/** packages/town-view 目录，测试里的相对路径都从它出发。 */
const PACKAGE_DIR = fileURLToPath(new URL("..", import.meta.url));
/** 仓库根目录，堆叠闸门的技能副本和虚拟环境在它下面。 */
const REPO_ROOT = resolve(PACKAGE_DIR, "..", "..");
const GATE_DIR = join(REPO_ROOT, "tools", "sprite-stacking");
/** 闸门脚本固定用项目内虚拟环境，找不到就整组跳过，不让没装 Python 的机器挂掉 `npm test`。 */
const VENV_PYTHON = join(GATE_DIR, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
/** 07 票的四件四视图小件，闸门产物都归档在各自的素材库目录里。 */
const TOWN_FOUR_VIEW_IDS = ["lantern-01", "stone-04", "well-01", "bridge-01"];

interface GateResult {
  code: number | null;
  output: string;
}

/** 直接 spawn 包装命令，只看它对外暴露的退出码和输出。 */
function runGate(args: string[]): Promise<GateResult> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, [join(PACKAGE_DIR, "scripts", "check-views.ts"), ...args], {
      cwd: PACKAGE_DIR,
    });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.on("error", rejectRun);
    child.on("close", (code) => resolveRun({ code, output }));
  });
}

describe.skipIf(!existsSync(VENV_PYTHON))("check:views 命令行闸门", () => {
  it("用石头四视图模型表跑出切片条带、检查图和转台页面", { timeout: 120_000 }, async () => {
    const outputDir = await mkdtemp(join(tmpdir(), "sprite-gate-"));
    try {
      // 不传 --bg-tol，顺带验证闸门默认容差对带噪点的洋红底可用。
      const result = await runGate([
        "--input",
        join(PACKAGE_DIR, "assets", "library", "stone-04", "views-raw.png"),
        "--name",
        "stone-04",
        "--out",
        outputDir,
        "--slices",
        "36",
      ]);

      expect(result.code, result.output).toBe(0);

      const strip = await decodePng(new Uint8Array(await readFile(join(outputDir, "slices.png"))));
      expect(strip.width % 36, "切片条带宽度应能被切片数整除").toBe(0);
      expect(strip.width / 36).toBeGreaterThan(0);
      expect(strip.height).toBeGreaterThan(0);

      const check = await decodePng(new Uint8Array(await readFile(join(outputDir, "check.png"))));
      expect(check.width).toBeGreaterThan(0);
      expect(check.height).toBeGreaterThan(0);
      expect(check.data.length).toBeGreaterThan(4 * 100 * 100);

      expect(existsSync(join(outputDir, "viewer.html"))).toBe(true);
    } finally {
      await rm(outputDir, { recursive: true, force: true });
    }
  });

  it("输入文件不存在时以非零退出码失败", { timeout: 120_000 }, async () => {
    const outputDir = await mkdtemp(join(tmpdir(), "sprite-gate-missing-"));
    try {
      const result = await runGate([
        "--input",
        join(PACKAGE_DIR, "assets", "library", "ghost", "views-raw.png"),
        "--name",
        "ghost",
        "--out",
        outputDir,
      ]);

      expect(result.code).not.toBe(0);
    } finally {
      await rm(outputDir, { recursive: true, force: true });
    }
  });

  it("runs the gate on a new town four-view sheet with the default tolerance", { timeout: 120_000 }, async () => {
    const outputDir = await mkdtemp(join(tmpdir(), "sprite-gate-town-"));
    try {
      const result = await runGate([
        "--input",
        join(PACKAGE_DIR, "assets", "library", "lantern-01", "views-raw.png"),
        "--name",
        "lantern-01",
        "--out",
        outputDir,
      ]);

      expect(result.code, result.output).toBe(0);
      const strip = await decodePng(new Uint8Array(await readFile(join(outputDir, "slices.png"))));
      expect(strip.width % 36, "默认自动切片数为 36").toBe(0);
      const check = await decodePng(new Uint8Array(await readFile(join(outputDir, "check.png"))));
      expect(check.width).toBeGreaterThan(0);
      expect(check.height).toBeGreaterThan(0);
    } finally {
      await rm(outputDir, { recursive: true, force: true });
    }
  });
});

describe("archived gate artifacts for the four town props", () => {
  it("keeps slices.png and check.png in each asset's library folder", async () => {
    for (const id of TOWN_FOUR_VIEW_IDS) {
      for (const file of ["slices.png", "check.png"]) {
        const path = join(PACKAGE_DIR, "assets", "library", id, file);
        const image = await decodePng(new Uint8Array(await readFile(path)));
        expect(image.width, `${id}/${file} 宽度`).toBeGreaterThan(0);
        expect(image.height, `${id}/${file} 高度`).toBeGreaterThan(0);
      }
    }
  });
});
