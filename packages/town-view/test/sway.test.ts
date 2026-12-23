import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { packRgba, type RgbaImage } from "ply2d";
import { decodePng } from "ply2d/importers/png";
import { beforeAll, describe, expect, it } from "vitest";
import { LOGICAL_HEIGHT, LOGICAL_WIDTH } from "../src/constants";
import { TOWN_ASSET_IDS, TOWN_PLACEMENTS, type TownAssetId } from "../src/layout";
import { resolveTownPropSprite, type TownPropImages } from "../src/props";
import { createSpriteCache, createTownScene, populateTownLayout, renderTown } from "../src/scene";
import { bakeSwayFrames, createPlantSway, PLANT_SWAY_PROFILES } from "../src/sway";

/** 素材库根目录：微摆测试直接读库里提交的 13 件精灵。 */
const LIBRARY_DIR = fileURLToPath(new URL("../assets/library/", import.meta.url));

/** 会随风微摆的五类植物素材。 */
const SWAY_ASSETS = ["sakura-01", "maple-01", "tree-04", "bush-02", "flower-01"] as const;

/** 不该参与微摆的房屋、鸟居与小道具素材。 */
const STILL_ASSETS: TownAssetId[] = [
  "house-01",
  "house-02",
  "torii-01",
  "well-01",
  "lantern-01",
  "bridge-01",
  "fence-01",
  "stone-04",
];

let sprites: Record<TownAssetId, TownPropImages>;

/** 按素材 id 与文件名读取入库 PNG 并解码成 RGBA 像素。 */
async function loadPng(id: string, file: string): Promise<RgbaImage> {
  return decodePng(new Uint8Array(await readFile(join(LIBRARY_DIR, id, file))));
}

beforeAll(async () => {
  // 一次加载 13 件素材：石头另带体素烘焙版，其余只有单层 sprite。
  const entries = await Promise.all(
    TOWN_ASSET_IDS.map(async (asset) => {
      const sprite = await loadPng(asset, "sprite.png");
      const voxel = asset === "stone-04" ? await loadPng(asset, "voxel.png") : undefined;
      const images: TownPropImages = {
        volumeSource: voxel ? "four-view" : "sprite",
        sprite,
        voxel,
      };
      return [asset, images] as const;
    }),
  );
  sprites = Object.fromEntries(entries) as Record<TownAssetId, TownPropImages>;
});

/** 造一张纯色实心小精灵，方便逐行观察弯曲位移。 */
function solidSprite(width: number, height: number, color: number): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  // packRgba 按小端打包：低字节是红、其次是绿和蓝、最高字节是透明度。
  const r = color & 0xff;
  const g = (color >> 8) & 0xff;
  const b = (color >> 16) & 0xff;
  const a = color >>> 24;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = a;
  }
  return { width, height, data };
}

/** 返回某一行所有不透明像素的列号，用来观察弯曲帧的横向位移。 */
function opaqueColumns(image: RgbaImage, row: number): number[] {
  const columns: number[] = [];
  for (let x = 0; x < image.width; x++) {
    if ((image.data[(row * image.width + x) * 4 + 3] ?? 0) !== 0) columns.push(x);
  }
  return columns;
}

/** 返回某一行全部 RGBA 字节，用来确认根部行逐像素不变。 */
function rowBytes(image: RgbaImage, row: number): number[] {
  const start = row * image.width * 4;
  return Array.from(image.data.slice(start, start + image.width * 4));
}

describe("plant sway baking", () => {
  it("covers sakura, maple, green trees, bushes and flowers while leaving houses and props still", () => {
    const scene = createTownScene();
    populateTownLayout(scene, sprites);
    // 建微摆之前先记住静态实体原本的缓存，建完后必须保持同一个对象。
    const stillIds = TOWN_PLACEMENTS.filter((placement) =>
      STILL_ASSETS.includes(placement.asset),
    ).map((placement) => placement.id);
    const beforeCaches = new Map(stillIds.map((id) => [id, scene.get(id)?.cache]));

    const sway = createPlantSway(scene, sprites);
    const expectedIds = TOWN_PLACEMENTS.filter((placement) =>
      (SWAY_ASSETS as readonly string[]).includes(placement.asset),
    ).map((placement) => placement.id);

    // 五类植物的全部站位都入场，且顺序与排版表一致；初始弯曲量都是 0（中立帧）。
    expect(sway.plants.map((plant) => plant.id)).toEqual(expectedIds);
    // 高密度排版基线：樱花 32 + 枫树 54 + 绿树 18 + 灌木 8 + 花草 225 = 337 株植物。
    expect(sway.plants).toHaveLength(337);
    expect(sway.plants.every((plant) => plant.bend === 0)).toBe(true);
    // 五类植物都配置了微摆参数，其余素材没有配置。
    for (const asset of SWAY_ASSETS) expect(PLANT_SWAY_PROFILES[asset]).toBeDefined();
    for (const asset of STILL_ASSETS) expect(PLANT_SWAY_PROFILES[asset]).toBeUndefined();
    // 房屋、鸟居与小道具的缓存没有被替换，保持静止。
    for (const id of stillIds) {
      expect(scene.get(id)?.cache, `${id} 不应参与微摆`).toBe(beforeCaches.get(id));
    }
  });

  it("bakes bent frames with the root row fixed and larger shifts toward the crown", () => {
    // 5×10 的纯色竖条：根部在底行，顶部整行一起移动，方便逐行核对位移。
    const sprite = solidSprite(5, 10, packRgba(100, 200, 50, 255));
    const frames = bakeSwayFrames(sprite, 2, 2);

    // maxBend=2 烘焙 -2..+2 共 5 帧，两侧各留 2 像素，宽度从 5 变 9。
    expect(frames).toHaveLength(5);
    const [farLeft, , neutral, , farRight] = frames;
    if (!farLeft || !neutral || !farRight) throw new Error("弯曲帧数量不足");
    expect(neutral.width).toBe(9);
    expect(neutral.height).toBe(10);

    // 最底行（根部）在所有弯曲帧里都逐像素不变，树干不会整块平移。
    const neutralRoot = rowBytes(neutral, 9);
    for (const frame of frames) {
      expect(rowBytes(frame, 9)).toEqual(neutralRoot);
    }
    // 中立帧顶部像素位于 [2..6]（左右各留白 2 像素）。
    expect(opaqueColumns(neutral, 0)).toEqual([2, 3, 4, 5, 6]);
    // 向右弯 2 像素：顶部整行右移 2 像素；向左弯同理。
    expect(opaqueColumns(farRight, 0)).toEqual([4, 5, 6, 7, 8]);
    expect(opaqueColumns(farLeft, 0)).toEqual([0, 1, 2, 3, 4]);
    // 靠近根部的第 7 行高度比例约 0.22，弯曲量不足半像素，必须保持不动。
    expect(opaqueColumns(farRight, 7)).toEqual(opaqueColumns(neutral, 7));
    // 根部行也保持不动。
    expect(opaqueColumns(farRight, 9)).toEqual([2, 3, 4, 5, 6]);
  });
});

describe("plant sway in the scene", () => {
  it("changes crown pixels across steps while keeping the root anchored in default and adaptive views", () => {
    // 同时验证默认 320×180 与全屏自适应 480×300：两种逻辑分辨率下根部都钉住、树冠都会变。
    const views: Array<[number, number]> = [
      [LOGICAL_WIDTH, LOGICAL_HEIGHT],
      [480, 300],
    ];
    for (const [viewWidth, viewHeight] of views) {
      const scene = createTownScene(viewWidth, viewHeight);
      scene.clear();
      // 只放一棵樱花树，隔离观察树冠与根部的像素变化。
      const placement = TOWN_PLACEMENTS.find((candidate) => candidate.id === "sakura-01");
      if (!placement) throw new Error("排版表缺少 sakura-01");
      const resolved = resolveTownPropSprite(sprites[placement.asset]);
      scene.add({
        id: placement.id,
        cache: createSpriteCache(resolved.image, resolved),
        x: placement.x,
        y: placement.y,
        z: 0,
        shadow: false,
      });
      scene.camera.snap(placement.x, placement.y);

      const sway = createPlantSway(scene, sprites);
      expect(sway.plants.map((plant) => plant.id)).toEqual([placement.id]);

      renderTown(scene);
      const neutral = Array.from(scene.stage.buf32);
      const origin = scene.camera.quantizedOrigin(viewWidth, viewHeight, 1);
      const sx = Math.round(origin.originX + placement.x);
      const sy = Math.round(origin.originY + placement.y * scene.camera.squash);
      const left = sx - resolved.anchorX;
      const top = sy - resolved.anchorY;
      const rootRow = top + resolved.image.height - 1;

      // 按 60fps 步进直到出现非零弯曲量（最多 10 秒）。
      let steps = 0;
      while (sway.plants[0]!.bend === 0 && steps < 600) {
        sway.step(steps / 60, 1 / 60);
        steps++;
      }
      expect(sway.plants[0]!.bend, "步进后应有非零弯曲量").not.toBe(0);

      renderTown(scene);
      const bent = Array.from(scene.stage.buf32);

      // 根部行逐像素不变：精灵的锚点钉在脚下，没有整张平移。
      let rootChanged = 0;
      for (let x = left; x < left + resolved.image.width; x++) {
        if (neutral[rootRow * viewWidth + x] !== bent[rootRow * viewWidth + x]) {
          rootChanged++;
        }
      }
      expect(rootChanged, `${viewWidth}×${viewHeight} 下根部行不应随微摆变化`).toBe(0);

      // 树冠（精灵上半部）的像素应发生变化。
      let crownChanged = 0;
      for (let y = top; y < top + resolved.image.height / 2; y++) {
        for (let x = left - 2; x < left + resolved.image.width + 2; x++) {
          if (x < 0 || x >= viewWidth) continue;
          const index = y * viewWidth + x;
          if (neutral[index] !== bent[index]) crownChanged++;
        }
      }
      expect(crownChanged, `${viewWidth}×${viewHeight} 下树冠区域应随弯曲帧变化`).toBeGreaterThan(0);
    }
  });

  it("switches frames for all five plant kinds over time", () => {
    const scene = createTownScene();
    populateTownLayout(scene, sprites);
    const sway = createPlantSway(scene, sprites);
    // 站位 id → 素材 id，用来统计哪些植物素材真的摆到过非中立帧。
    const assetById = new Map(TOWN_PLACEMENTS.map((placement) => [placement.id, placement.asset]));
    const movedAssets = new Set<TownAssetId>();
    // 按 60fps 步进 10 秒，覆盖一整轮阵风相位；任意一帧出现非零弯曲就算摆过。
    for (let i = 0; i < 600; i++) {
      sway.step(i / 60, 1 / 60);
      for (const plant of sway.plants) {
        if (plant.bend !== 0) movedAssets.add(assetById.get(plant.id)!);
      }
    }
    // 樱花、枫树、绿树、灌木、花草五类都真的会切到弯曲帧。
    expect(Array.from(movedAssets).sort()).toEqual([...SWAY_ASSETS].sort());
  });

  it("steps sway deterministically for the same time sequence", () => {
    // 用同一串时间步进建两遍完整场景，弯曲量与最终画面必须逐像素一致。
    const build = (): { bends: number[]; pixels: number[] } => {
      const scene = createTownScene();
      populateTownLayout(scene, sprites);
      const sway = createPlantSway(scene, sprites);
      for (let i = 0; i < 180; i++) {
        sway.step((i + 1) / 60, 1 / 60);
      }
      renderTown(scene);
      return {
        bends: sway.plants.map((plant) => plant.bend),
        pixels: Array.from(scene.stage.buf32),
      };
    };

    const first = build();
    const second = build();
    expect(first.bends).toEqual(second.bends);
    expect(first.pixels).toEqual(second.pixels);
    // 180 帧后确实有植物在摆动，而不是全部停在 0。
    expect(first.bends.some((bend) => bend !== 0)).toBe(true);
  });
});
