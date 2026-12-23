/**
 * 地面底图烘焙命令行工具：把 1024×576 的地面连同水面动画的每一帧写进素材库。
 * 同一份参数重跑逐像素一致，产物直接进版本库。
 */
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { encodePng } from "ply2d/importers/png";
import { bakeGroundFrames, countOpaqueColors, GROUND_FRAME_COUNT } from "../src/ground-bake.ts";
import { MAP_HEIGHT, MAP_WIDTH } from "../src/constants.ts";

/** 包装脚本所在的 packages/town-view 目录，默认输出目录相对它解析。 */
const PACKAGE_DIR = fileURLToPath(new URL("..", import.meta.url));

/** 第 n 帧的文件名。 */
function groundFrameFile(frame: number): string {
  return `ground-${frame}.png`;
}

const USAGE = `用法：npm run bake:ground -w @our-town/town-view -- [--dir <输出目录>]

  --dir   地面底图目录，默认 assets/library/ground-01/
          产出四帧 ground-0.png 到 ground-3.png（1024×576）`;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(USAGE);
    return;
  }
  let outputDir = resolve(PACKAGE_DIR, "assets", "library", "ground-01");
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--dir") {
      const next = args[i + 1];
      if (!next) throw new Error("--dir 需要一个目录参数");
      outputDir = resolve(next);
      i++;
      continue;
    }
    throw new Error(`未知参数 ${args[i]}，--help 查看用法`);
  }

  const frames = bakeGroundFrames();
  if (frames.length !== GROUND_FRAME_COUNT) throw new Error(`帧数应为 ${GROUND_FRAME_COUNT}`);
  const targetDir = outputDir;
  await mkdir(targetDir, { recursive: true });

  for (const [index, frame] of frames.entries()) {
    if (frame.width !== MAP_WIDTH || frame.height !== MAP_HEIGHT) {
      throw new Error(`地面底图尺寸应为 ${MAP_WIDTH}x${MAP_HEIGHT}，实际 ${frame.width}x${frame.height}`);
    }
    const path = resolve(targetDir, groundFrameFile(index));
    await writeFile(path, await encodePng(frame));
    console.log(
      `第 ${index} 帧 ${frame.width}x${frame.height}，颜色 ${countOpaqueColors(frame)} 种 → ${path}`,
    );
  }
  console.log(`已写入 ${frames.length} 帧地面底图到 ${targetDir}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
