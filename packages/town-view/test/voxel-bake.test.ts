import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { RgbaImage } from "ply2d";
import { unpackRgba } from "ply2d";
import { carveFourViews, type FourViews } from "ply2d/importers/carve";
import { decodePng } from "ply2d/importers/png";
import { describe, expect, it } from "vitest";
import { VOXEL_BAKE_CONFIG, VOXEL_PROP_SPECS, bakeVoxelSprite } from "../src/voxel-bake";

/** 素材库根目录，测试直接读 stone-04 已入库的四张视图与烘焙产物。 */
const LIBRARY_DIR = fileURLToPath(new URL("../assets/library/", import.meta.url));

/** 读取一张入库 PNG 并解码成 RGBA 像素图。 */
async function loadPng(path: string): Promise<RgbaImage> {
  return decodePng(new Uint8Array(await readFile(path)));
}

/** 读取 stone-04 已入库的 top/side/front/back 四张视图。 */
async function loadStoneViews(): Promise<FourViews> {
  const dir = join(LIBRARY_DIR, "stone-04");
  const [top, side, front, back] = await Promise.all([
    loadPng(join(dir, "top.png")),
    loadPng(join(dir, "side.png")),
    loadPng(join(dir, "front.png")),
    loadPng(join(dir, "back.png")),
  ]);
  return { top, side, front, back };
}

describe("voxel small prop bake", () => {
  it("carves stone-04 into an 8x6x5 volume and bakes it at the shared squash, light, outline and shadow", async () => {
    const views = await loadStoneViews();
    const spec = VOXEL_PROP_SPECS["stone-04"];
    expect(spec, "manifest 已记录 stone-04 的体素规格").toBeTruthy();
    if (!spec) return;
    expect(spec.size, "石头体素规格").toEqual([8, 6, 5]);

    const volume = carveFourViews(views, { name: "stone-04", ...spec.carve });
    expect([volume.w, volume.l, volume.h], "雕刻出的体素尺寸").toEqual([8, 6, 5]);

    const baked = bakeVoxelSprite(volume, VOXEL_BAKE_CONFIG);
    // 外部约定：stone-04 烘焙后是 15×11，锚点 (7, 10) 在底边正中；横向在图片正中，纵向在最底行。
    expect([baked.image.width, baked.image.height], "烘焙产物尺寸").toEqual([15, 11]);
    expect([baked.anchorX, baked.anchorY], "底边中心锚点").toEqual([7, 10]);
    expect(baked.anchorX, "锚点横向在底边正中").toBe(baked.image.width >> 1);
    expect(baked.anchorY, "锚点纵向在最底行").toBe(baked.image.height - 1);

    // 阴影烘焙进贴图：贴图里必须出现阴影色像素，且主体不能是空图。
    const { shadow } = VOXEL_BAKE_CONFIG;
    const shadowColors = new Set(
      [shadow.nearColor, shadow.farColor].map((packed) => {
        const [r, g, b] = unpackRgba(packed);
        return (r << 16) | (g << 8) | b;
      }),
    );
    /** 读某个坐标的颜色键；透明像素返回 undefined。 */
    const pixelColor = (image: RgbaImage, x: number, y: number): number | undefined => {
      const i = (y * image.width + x) * 4;
      if (image.data[i + 3] === 0) return undefined;
      return (image.data[i]! << 16) | (image.data[i + 1]! << 8) | image.data[i + 2]!;
    };
    let shadowPixels = 0;
    let bodyPixels = 0;
    for (let i = 0; i < baked.image.data.length; i += 4) {
      const alpha = baked.image.data[i + 3]!;
      if (alpha === 0) continue;
      expect(alpha, "烘焙精灵不该有半透明像素").toBe(255);
      const color =
        (baked.image.data[i]! << 16) | (baked.image.data[i + 1]! << 8) | baked.image.data[i + 2]!;
      if (shadowColors.has(color)) shadowPixels++;
      else bodyPixels++;
    }
    expect(shadowPixels, "贴图里要有烘焙进去的投影阴影").toBeGreaterThan(0);
    expect(bodyPixels, "贴图里要有体素本体").toBeGreaterThan(0);

    // 锚点行就是体素本体底边：这一行必须有本体像素，且锚点本身不是阴影或透明，确认底行没被光栅器裁掉。
    const anchorColor = pixelColor(baked.image, baked.anchorX, baked.anchorY);
    expect(anchorColor, "锚点像素应不透明").toBeDefined();
    expect(shadowColors.has(anchorColor ?? -1), "锚点像素应是体素本体而非阴影").toBe(false);
    let bodyOnAnchorRow = 0;
    for (let x = 0; x < baked.image.width; x++) {
      const color = pixelColor(baked.image, x, baked.anchorY);
      if (color !== undefined && !shadowColors.has(color)) bodyOnAnchorRow++;
    }
    expect(bodyOnAnchorRow, "锚点行要有体素本体像素").toBeGreaterThan(0);

    // 库里的 voxel.png 是确定性产物，必须与按当前配置重烘的结果逐像素一致。
    const committed = await loadPng(join(LIBRARY_DIR, "stone-04", "voxel.png"));
    expect([committed.width, committed.height], "入库烘焙产物尺寸").toEqual([
      baked.image.width,
      baked.image.height,
    ]);
    expect(Array.from(committed.data), "入库烘焙产物应与重烘逐像素一致").toEqual(
      Array.from(baked.image.data),
    );
  });
});
