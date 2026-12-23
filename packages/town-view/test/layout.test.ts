import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { packRgba, type RgbaImage } from "ply2d";
import { decodePng } from "ply2d/importers/png";
import { DEFAULT_PLOTS, PLOT_COUNT, TOWN_HEIGHT, TOWN_WIDTH } from "@our-town/simulation";
import { beforeAll, describe, expect, it } from "vitest";
import { worldToScreen } from "../src/camera";
import {
  BACKGROUND_COLOR,
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  MAP_HEIGHT,
  MAP_WIDTH,
  TILE_SIZE,
  TOWN_INITIAL_CAMERA,
} from "../src/constants";
import {
  BRIDGE,
  DIRT_PATHS,
  MAIN_STREET,
  MARKET_PLAZA,
  PLAZA,
  POND,
  SAKURA_PATH,
  STREAM,
  distanceToPolyline,
  insidePond,
  rectContains,
} from "../src/ground-layout";
import {
  TOWN_ASSET_IDS,
  TOWN_PLACEMENTS,
  footprintsOverlap,
  type TownAssetId,
} from "../src/layout";
import { resolveTownPropSprite, type TownPropImages } from "../src/props";
import {
  createSpriteCache,
  createTownScene,
  populateTownLayout,
  renderTown,
} from "../src/scene";

/** 素材库根目录：排版测试直接读库里提交的 13 件精灵。 */
const LIBRARY_DIR = fileURLToPath(new URL("../assets/library/", import.meta.url));

/** 分区表里每个素材应出现的次数：13 件素材全部入场，树/花为高密度版（树 104 / 花 225）。 */
const EXPECTED_ASSET_COUNTS: Record<TownAssetId, number> = {
  "house-01": 1,
  "house-02": 1,
  "torii-01": 1,
  "sakura-01": 32,
  "maple-01": 54,
  "tree-04": 18,
  "bush-02": 8,
  "well-01": 1,
  "lantern-01": 7,
  "bridge-01": 1,
  "fence-01": 8,
  "stone-04": 10,
  "flower-01": 225,
};

/** 分区表里每个分区的实体数：主街 6、石板广场 1、集市广场 5、木桥 3、樱花道 37、枫林 54、池塘 3、散点 258。 */
const EXPECTED_ZONE_COUNTS = {
  "east-street": 6,
  "stone-plaza": 1,
  "market-plaza": 5,
  bridge: 3,
  "east-sakura": 37,
  "west-maple": 54,
  pond: 3,
  scatter: 258,
} as const;

let sprites: Record<TownAssetId, TownPropImages>;
let ground: RgbaImage;

/** 按素材 id 与文件名读取入库 PNG 并解码成 RGBA 像素。 */
async function loadPng(id: string, file: string): Promise<RgbaImage> {
  return decodePng(new Uint8Array(await readFile(join(LIBRARY_DIR, id, file))));
}

beforeAll(async () => {
  // 地面底图第一帧：场景实际合成时铺在精灵下面，像素抽样与兜底底色断言都靠它。
  ground = await loadPng("ground-01", "ground-0.png");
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

describe("town layout table", () => {
  it("brings all thirteen assets onto the map with the planned zone counts", () => {
    // 每条记录的 id 必须唯一，场景里才能按 id 精确查找与替换。
    const ids = TOWN_PLACEMENTS.map((placement) => placement.id);
    expect(new Set(ids).size, "实体 id 不能重复").toBe(ids.length);

    // 统计每件素材与每个分区各出现多少次，和分区表逐一对照。
    const assetCounts = Object.fromEntries(
      TOWN_ASSET_IDS.map((asset) => [asset, 0]),
    ) as Record<TownAssetId, number>;
    const zoneCounts: Record<keyof typeof EXPECTED_ZONE_COUNTS, number> = {
      "east-street": 0,
      "stone-plaza": 0,
      "market-plaza": 0,
      bridge: 0,
      "east-sakura": 0,
      "west-maple": 0,
      pond: 0,
      scatter: 0,
    };
    for (const placement of TOWN_PLACEMENTS) {
      assetCounts[placement.asset]++;
      zoneCounts[placement.zone]++;
    }

    expect(assetCounts).toEqual(EXPECTED_ASSET_COUNTS);
    expect(zoneCounts).toEqual(EXPECTED_ZONE_COUNTS);
  });

  it("keeps houses and trees on non-overlapping tile footprints inside the map and off the stream", () => {
    const footprinted = TOWN_PLACEMENTS.filter((placement) => placement.footprint);
    // 106 个整格占位：2 栋房屋、32 棵樱花、54 棵枫树、18 棵绿树。
    expect(footprinted).toHaveLength(106);
    // 占位必须离溪流中心线超过「半宽 + 岸线」，不能压进水面或岸线。
    const streamClearance = STREAM.width / 2 + STREAM.bankWidth;

    for (const placement of footprinted) {
      const footprint = placement.footprint!;
      const left = footprint.col * TILE_SIZE;
      const right = (footprint.col + footprint.cols) * TILE_SIZE;
      const bottom = (footprint.row + footprint.rows) * TILE_SIZE;
      // 整格占位的锚点必须正好落在占位底边中心，与脚下站位点一致。
      expect(placement.x, `${placement.id} 锚点应取占位底边中心`).toBe((left + right) / 2);
      expect(placement.y, `${placement.id} 锚点应取占位底边`).toBe(bottom);
      // 占位四边都要在 1536×864 地图以内。
      expect(footprint.col).toBeGreaterThanOrEqual(0);
      expect(footprint.row).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(MAP_WIDTH);
      expect(bottom).toBeLessThanOrEqual(MAP_HEIGHT);

      // 占位里的每个像素都要离溪流中心线超过半宽加岸线。
      for (let y = footprint.row * TILE_SIZE; y < (footprint.row + footprint.rows) * TILE_SIZE; y++) {
        for (let x = footprint.col * TILE_SIZE; x < (footprint.col + footprint.cols) * TILE_SIZE; x++) {
          const distance = distanceToPolyline(x + 0.5, y + 0.5, STREAM.points);
          if (distance <= streamClearance) {
            throw new Error(`${placement.id} 的占位 (${x},${y}) 压进了溪流或岸线`);
          }
        }
      }
    }

    // 任意两个整格占位的行列区间都不能相交，保证房屋与树不叠穿。
    for (let i = 0; i < footprinted.length; i++) {
      for (let j = i + 1; j < footprinted.length; j++) {
        const a = footprinted[i]!;
        const b = footprinted[j]!;
        expect(
          footprintsOverlap(a.footprint!, b.footprint!),
          `${a.id} 与 ${b.id} 的占位叠穿了`,
        ).toBe(false);
      }
    }
  });

  it("anchors the bridge, torii, well and houses to the ground layout", () => {
    const byId = new Map(TOWN_PLACEMENTS.map((placement) => [placement.id, placement]));

    // 木桥按 48×16 桥面底边中心落地，正好跨在溪流中段。
    const bridge = byId.get("bridge-01")!;
    expect(bridge.x).toBe(BRIDGE.x + BRIDGE.width / 2);
    expect(bridge.y).toBe(BRIDGE.y + BRIDGE.height);

    // 鸟居站在樱花道土路终点下方半格。
    const torii = byId.get("torii-01")!;
    const sakuraEnd = SAKURA_PATH.points[SAKURA_PATH.points.length - 1]!;
    expect(torii.x).toBe(sakuraEnd.x);
    expect(torii.y).toBe(sakuraEnd.y + TILE_SIZE / 2);

    // 水井落在集市广场范围内，石板广场保留原来的路标石灯笼。
    const well = byId.get("well-01")!;
    expect(rectContains(MARKET_PLAZA, well.x, well.y)).toBe(true);
    const plazaLantern = byId.get("lantern-03")!;
    expect(rectContains(PLAZA, plazaLantern.x, plazaLantern.y)).toBe(true);

    // 主屋在街北、木屋在街南，两栋房屋隔着石板主街相对。
    const house01 = byId.get("house-01")!;
    const house02 = byId.get("house-02")!;
    expect(house01.footprint!.row * TILE_SIZE).toBeLessThanOrEqual(MAIN_STREET.y);
    expect(house02.footprint!.row * TILE_SIZE).toBeGreaterThanOrEqual(
      MAIN_STREET.y + MAIN_STREET.height,
    );

    // 所有站位点都要落在地图范围以内。
    for (const placement of TOWN_PLACEMENTS) {
      expect(placement.x).toBeGreaterThan(0);
      expect(placement.x).toBeLessThan(MAP_WIDTH);
      expect(placement.y).toBeGreaterThan(0);
      expect(placement.y).toBeLessThanOrEqual(MAP_HEIGHT);
    }
  });

  it("keeps every sprite inside the map bounds", () => {
    for (const placement of TOWN_PLACEMENTS) {
      // 按锚点把整张精灵换算成世界像素矩形，四条边都不能出 1536×864 地图。
      const resolved = resolveTownPropSprite(sprites[placement.asset]);
      const left = placement.x - resolved.anchorX;
      const top = placement.y - resolved.anchorY;
      expect(left, `${placement.id} 左侧出图`).toBeGreaterThanOrEqual(0);
      expect(top, `${placement.id} 顶部出图`).toBeGreaterThanOrEqual(0);
      expect(left + resolved.image.width, `${placement.id} 右侧出图`).toBeLessThanOrEqual(MAP_WIDTH);
      expect(top + resolved.image.height, `${placement.id} 底部出图`).toBeLessThanOrEqual(MAP_HEIGHT);
    }
  });

  it("keeps sprites off the water, pond, street, plazas and dirt paths except where they belong", () => {
    const marketMarkers = new Set(["well-01", "lantern-06", "lantern-07", "fence-07", "fence-08"]);
    for (const placement of TOWN_PLACEMENTS) {
      const resolved = resolveTownPropSprite(sprites[placement.asset]);
      const left = placement.x - resolved.anchorX;
      const top = placement.y - resolved.anchorY;
      const { width, height, data } = resolved.image;
      // 归属例外：木桥跨溪、鸟居立路尽头、主屋屋檐压主街北缘、石板广场灯笼与集市广场标记落在各自铺装上。
      const isBridge = placement.asset === "bridge-01";
      const isTorii = placement.asset === "torii-01";
      const isHouse = placement.id === "house-01";
      const isOnStonePlaza = placement.id === "lantern-03";
      const isOnMarketPlaza = marketMarkers.has(placement.id);

      // 只检查不透明的精灵像素，透明底下的地面不受影响。
      for (let py = 0; py < height; py++) {
        for (let px = 0; px < width; px++) {
          if (data[(py * width + px) * 4 + 3] === 0) continue;
          const wx = left + px;
          const wy = top + py;
          const cx = wx + 0.5;
          const cy = wy + 0.5;

          if (!isBridge && distanceToPolyline(cx, cy, STREAM.points) <= STREAM.width / 2) {
            throw new Error(`${placement.id} 压到溪水 (${wx},${wy})`);
          }
          if (insidePond(wx, wy, POND.bankWidth + 8)) {
            throw new Error(`${placement.id} 压到池塘或岸线 (${wx},${wy})`);
          }
          if (!isHouse && rectContains(MAIN_STREET, wx, wy)) {
            throw new Error(`${placement.id} 压到主街 (${wx},${wy})`);
          }
          if (!isOnStonePlaza && rectContains(PLAZA, wx, wy)) {
            throw new Error(`${placement.id} 压到石板广场 (${wx},${wy})`);
          }
          if (!isOnMarketPlaza && rectContains(MARKET_PLAZA, wx, wy)) {
            throw new Error(`${placement.id} 压到集市广场 (${wx},${wy})`);
          }
          if (!isBridge && !isTorii) {
            for (const stroke of DIRT_PATHS) {
              if (distanceToPolyline(cx, cy, stroke.points) <= stroke.width / 2) {
                throw new Error(`${placement.id} 压到土路 (${wx},${wy})`);
              }
            }
          }
        }
      }
    }
  });
});

describe("house plots on the town map", () => {
  it("uses the same 1536x864 tile coordinate system as the map", () => {
    expect(DEFAULT_PLOTS).toHaveLength(PLOT_COUNT);
    expect(TOWN_WIDTH).toBe(MAP_WIDTH);
    expect(TOWN_HEIGHT).toBe(MAP_HEIGHT);
    for (const plot of DEFAULT_PLOTS) {
      // 地块四边都按 16 像素瓦片对齐，并且整块落在地图内。
      for (const value of [plot.x, plot.y, plot.width, plot.height]) {
        expect(value % TILE_SIZE, `${plot.label} 未对齐瓦片：${value}`).toBe(0);
      }
      expect(plot.x).toBeGreaterThanOrEqual(0);
      expect(plot.y).toBeGreaterThanOrEqual(0);
      expect(plot.x + plot.width).toBeLessThanOrEqual(MAP_WIDTH);
      expect(plot.y + plot.height).toBeLessThanOrEqual(MAP_HEIGHT);
    }
  });

  it("keeps plots off terrain and clear of the 104-tree / 225-flower layout baseline", () => {
    const streamClearance = STREAM.width / 2 + STREAM.bankWidth;
    for (const plot of DEFAULT_PLOTS) {
      // 逐像素避开溪流与岸线、池塘、主街、石板/集市广场、桥位和全部土路。
      for (let y = plot.y; y < plot.y + plot.height; y++) {
        for (let x = plot.x; x < plot.x + plot.width; x++) {
          const cx = x + 0.5;
          const cy = y + 0.5;
          if (distanceToPolyline(cx, cy, STREAM.points) <= streamClearance) {
            throw new Error(`${plot.label} 压进溪流或岸线 (${x},${y})`);
          }
          if (insidePond(x, y, POND.bankWidth + 8)) {
            throw new Error(`${plot.label} 压到池塘或岸线 (${x},${y})`);
          }
          if (rectContains(MAIN_STREET, x, y)) {
            throw new Error(`${plot.label} 压到主街 (${x},${y})`);
          }
          if (rectContains(PLAZA, x, y)) {
            throw new Error(`${plot.label} 压到石板广场 (${x},${y})`);
          }
          if (rectContains(MARKET_PLAZA, x, y)) {
            throw new Error(`${plot.label} 压到集市广场 (${x},${y})`);
          }
          if (rectContains(BRIDGE, x, y)) {
            throw new Error(`${plot.label} 压到桥位 (${x},${y})`);
          }
          for (const stroke of DIRT_PATHS) {
            if (distanceToPolyline(cx, cy, stroke.points) <= stroke.width / 2) {
              throw new Error(`${plot.label} 压到土路 (${x},${y})`);
            }
          }
        }
      }

      // 按精灵实际绘制范围（底边中心锚点 + 图像宽高）检查，不压任何现有素材，
      // 包括 104 棵树、房屋、小道具与 225 簇花草，保证画面不叠穿。
      for (const placement of TOWN_PLACEMENTS) {
        const resolved = resolveTownPropSprite(sprites[placement.asset]);
        const left = placement.x - resolved.anchorX;
        const top = placement.y - resolved.anchorY;
        const overlaps =
          plot.x < left + resolved.image.width &&
          left < plot.x + plot.width &&
          plot.y < top + resolved.image.height &&
          top < plot.y + plot.height;
        expect(overlaps, `${plot.label} 压到 ${placement.id} 的精灵`).toBe(false);
      }
    }
  });
});

/** 造一张纯色实心小精灵，用来观察两件同 x 不同 y 时的绘制顺序。 */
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

/** 统计一帧里满足颜色条件的像素数。 */
function countPixels(
  pixels: Uint32Array,
  match: (r: number, g: number, b: number) => boolean,
): number {
  let count = 0;
  for (const color of pixels) {
    // 从打包像素里拆出三通道，再交给条件判断。
    const r = color & 0xff;
    const g = (color >> 8) & 0xff;
    const b = (color >> 16) & 0xff;
    if (match(r, g, b)) count++;
  }
  return count;
}

/** 统计一帧里与指定打包颜色完全相同的像素数，用来确认兜底底色没有露出来。 */
function countExactColor(pixels: Uint32Array, color: number): number {
  let count = 0;
  for (const pixel of pixels) {
    if (pixel === color) count++;
  }
  return count;
}

/** 在精灵里找一个最靠近中心的不透明像素，用来核对场景里该位置确实画上了这枚精灵。 */
function opaquePixelNearCentre(image: RgbaImage): { px: number; py: number; color: number } {
  const cx = image.width / 2;
  const cy = image.height / 2;
  let best: { px: number; py: number; color: number } | undefined;
  let bestDistance = Infinity;
  for (let py = 0; py < image.height; py++) {
    for (let px = 0; px < image.width; px++) {
      const i = (py * image.width + px) * 4;
      const alpha = image.data[i + 3] ?? 0;
      if (alpha === 0) continue;
      const distance = Math.hypot(px - cx, py - cy);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = {
          px,
          py,
          color: packRgba(
            image.data[i] ?? 0,
            image.data[i + 1] ?? 0,
            image.data[i + 2] ?? 0,
            alpha,
          ),
        };
      }
    }
  }
  if (!best) throw new Error("精灵里找不到不透明像素");
  return best;
}

/** 判断两个世界坐标矩形是否相交；相机视野与主街、广场的对齐检查共用。 */
function rectsOverlap(
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number },
): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

describe("town layout in the scene", () => {
  it("adds one entity per placement at its foot anchor", () => {
    const scene = createTownScene();
    populateTownLayout(scene, sprites);

    // 场景实体集合必须与排版表一一对应，不多不少。
    const entities = scene.list();
    expect(entities.map((entity) => entity.id).sort()).toEqual(
      TOWN_PLACEMENTS.map((placement) => placement.id).sort(),
    );
    for (const placement of TOWN_PLACEMENTS) {
      const entity = scene.get(placement.id);
      expect(entity, `缺少实体 ${placement.id}`).toBeDefined();
      // 每件精灵都按脚下站位点落地、z=0，遮挡完全交给场景的 y 深度排序。
      expect(entity!.x).toBe(placement.x);
      expect(entity!.y).toBe(placement.y);
      expect(entity!.z).toBe(0);
      expect(entity!.visible).toBe(true);
      expect(entity!.cache).toBeDefined();
    }
  });

  it("frames both houses, the main street and the stone plaza on the initial screen", () => {
    const scene = createTownScene();
    populateTownLayout(scene, sprites);
    renderTown(scene, ground);
    // 渲染时相机原点按整像素取整，精灵矩形也要用同一套原点换算。
    const origin = scene.camera.quantizedOrigin(LOGICAL_WIDTH, LOGICAL_HEIGHT, 1);

    // 两栋房屋必须整件落在初始 320×180 取景框里，并真实画到画面上。
    for (const id of ["house-01", "house-02"]) {
      const placement = TOWN_PLACEMENTS.find((candidate) => candidate.id === id);
      if (!placement) throw new Error(`排版表缺少 ${id}`);
      const resolved = resolveTownPropSprite(sprites[placement.asset]);
      // 与 ply2d 的缓存精灵落点一致：横向整像素、纵向按 squash 压缩后四舍五入。
      const sx = Math.round(origin.originX + placement.x);
      const sy = Math.round(origin.originY + placement.y * scene.camera.squash);
      const left = sx - resolved.anchorX;
      const top = sy - resolved.anchorY;
      expect(left, `${id} 左侧出屏`).toBeGreaterThanOrEqual(0);
      expect(top, `${id} 顶部出屏`).toBeGreaterThanOrEqual(0);
      expect(left + resolved.image.width, `${id} 右侧出屏`).toBeLessThanOrEqual(LOGICAL_WIDTH);
      expect(top + resolved.image.height, `${id} 底部出屏`).toBeLessThanOrEqual(LOGICAL_HEIGHT);

      // 取精灵中心附近的一个不透明像素，确认画布上这个位置画的就是它本身的颜色。
      const probe = opaquePixelNearCentre(resolved.image);
      const rendered = scene.stage.buf32[(top + probe.py) * LOGICAL_WIDTH + (left + probe.px)];
      expect(rendered, `${id} 没按锚点画到画布上`).toBe(probe.color);
    }

    // 初始相机视野还应同时盖住石板主街与石板广场。
    const halfWidth = LOGICAL_WIDTH / 2;
    const halfHeight = LOGICAL_HEIGHT / 2 / scene.camera.squash;
    const view = {
      left: scene.camera.x - halfWidth,
      right: scene.camera.x + halfWidth,
      top: scene.camera.y - halfHeight,
      bottom: scene.camera.y + halfHeight,
    };
    expect(
      rectsOverlap(view, {
        left: MAIN_STREET.x,
        right: MAIN_STREET.x + MAIN_STREET.width,
        top: MAIN_STREET.y,
        bottom: MAIN_STREET.y + MAIN_STREET.height,
      }),
      "初始画面要能看到主街",
    ).toBe(true);
    expect(
      rectsOverlap(view, {
        left: PLAZA.x,
        right: PLAZA.x + PLAZA.width,
        top: PLAZA.y,
        bottom: PLAZA.y + PLAZA.height,
      }),
      "初始画面要能看到广场",
    ).toBe(true);
  });

  it("frames both houses, the main street and the stone plaza in the 480x300 fullscreen view", () => {
    // 全屏自适应在 1440×900 窗口下落到 480×300；初始相机 y 被夹到地图北缘，x 保持在主街西段。
    const viewWidth = 480;
    const viewHeight = 300;
    const scene = createTownScene(viewWidth, viewHeight);
    populateTownLayout(scene, sprites);
    renderTown(scene, ground);
    const bounds = scene.camera.bounds;
    if (!bounds) throw new Error("小镇场景必须带相机边界");
    expect(scene.camera.x).toBe(TOWN_INITIAL_CAMERA.x);
    expect(scene.camera.y).toBeCloseTo(bounds.minY, 8);
    const origin = scene.camera.quantizedOrigin(viewWidth, viewHeight, 1);

    // 两栋房屋都应整件落在 480×300 取景框里，并真实画到画面上。
    for (const id of ["house-01", "house-02"]) {
      const placement = TOWN_PLACEMENTS.find((candidate) => candidate.id === id);
      if (!placement) throw new Error(`排版表缺少 ${id}`);
      const resolved = resolveTownPropSprite(sprites[placement.asset]);
      const sx = Math.round(origin.originX + placement.x);
      const sy = Math.round(origin.originY + placement.y * scene.camera.squash);
      const left = sx - resolved.anchorX;
      const top = sy - resolved.anchorY;
      expect(left, `${id} 左侧出屏`).toBeGreaterThanOrEqual(0);
      expect(top, `${id} 顶部出屏`).toBeGreaterThanOrEqual(0);
      expect(left + resolved.image.width, `${id} 右侧出屏`).toBeLessThanOrEqual(viewWidth);
      expect(top + resolved.image.height, `${id} 底部出屏`).toBeLessThanOrEqual(viewHeight);

      const probe = opaquePixelNearCentre(resolved.image);
      const rendered = scene.stage.buf32[(top + probe.py) * viewWidth + (left + probe.px)];
      expect(rendered, `${id} 没按锚点画到全屏画布上`).toBe(probe.color);
    }
  });

  it("draws the stone as the voxel sprite and falls back to the single layer across the layout", () => {
    // 选草地上的 stone-08，四周没有其他实体遮挡，适合做逐像素探针。
    const placement = TOWN_PLACEMENTS.find((candidate) => candidate.id === "stone-08");
    if (!placement) throw new Error("排版表缺少 stone-08");
    const stoneSprites = sprites["stone-04"];

    // 用指定石头贴图重建整张排版，把相机对准石头，返回中心探针处的实际渲染颜色。
    const renderStoneProbe = (prop: TownPropImages): number => {
      const scene = createTownScene();
      populateTownLayout(scene, { ...sprites, "stone-04": prop });
      scene.camera.snap(placement.x, placement.y);
      renderTown(scene, ground);
      // 与 ply2d 缓存精灵落点一致：用取整后的相机原点换算屏幕坐标。
      const origin = scene.camera.quantizedOrigin(LOGICAL_WIDTH, LOGICAL_HEIGHT, 1);
      const resolved = resolveTownPropSprite(prop);
      const sx = Math.round(origin.originX + placement.x);
      const sy = Math.round(origin.originY + placement.y * scene.camera.squash);
      const left = sx - resolved.anchorX;
      const top = sy - resolved.anchorY;
      const probe = opaquePixelNearCentre(resolved.image);
      return scene.stage.buf32[(top + probe.py) * LOGICAL_WIDTH + (left + probe.px)]!;
    };

    // 体素图存在时，石头确实画出体素烘焙版的像素。
    const voxelResolved = resolveTownPropSprite(stoneSprites);
    expect(voxelResolved.source).toBe("voxel");
    expect(renderStoneProbe(stoneSprites)).toBe(opaquePixelNearCentre(voxelResolved.image).color);

    // 模拟体素图读取失败：来源仍是 four-view 但 voxel 缺失，整张排版照常入场并退回单层精灵。
    const fallbackProp: TownPropImages = {
      volumeSource: "four-view",
      sprite: stoneSprites.sprite,
    };
    expect(renderStoneProbe(fallbackProp)).toBe(opaquePixelNearCentre(fallbackProp.sprite).color);
  });

  it("draws the entity with the larger y on top when two share the same x", () => {
    const scene = createTownScene();
    // 清掉排版表里的实体，只留两枚纯色方块观察绘制顺序。
    scene.clear();
    scene.camera.snap(200, 140);

    const red = packRgba(220, 40, 40, 255);
    const blue = packRgba(40, 80, 220, 255);
    const upper = scene.add({
      id: "upper",
      cache: createSpriteCache(solidSprite(8, 8, red)),
      x: 200,
      y: 140,
      z: 0,
      shadow: false,
    });
    const lower = scene.add({
      id: "lower",
      cache: createSpriteCache(solidSprite(8, 8, blue)),
      x: 200,
      y: 144,
      z: 0,
      shadow: false,
    });

    // 两件同 x、底边 y 相差 4 像素，精灵上半部在屏幕上重叠；取重叠区里的一个像素观察。
    const foot = worldToScreen(scene.camera, 200, 140);
    const probeX = Math.round(foot.x);
    const probeY = Math.round(foot.y) - 1;
    const probe = (): number => scene.stage.buf32[probeY * LOGICAL_WIDTH + probeX]!;

    renderTown(scene);
    // y 更大的蓝色那件更靠下，应该压在红色上面。
    expect(probe()).toBe(blue);

    // 只交换两件的 y：现在红色那件更靠下，重叠区应变成红色，顺序跟着 y 走。
    upper.y = 144;
    lower.y = 140;
    renderTown(scene);
    expect(probe()).toBe(red);
  });

  it("keeps the ground covered with the layout populated while the camera sweeps the map", () => {
    const scene = createTownScene();
    populateTownLayout(scene, sprites);
    const bounds = scene.camera.bounds;
    if (!bounds) throw new Error("小镇场景必须带相机边界");

    // 沿两条对角线各扫 48 步，覆盖整张地图。
    const steps = 48;
    const sweeps: Array<{ from: [number, number]; to: [number, number] }> = [
      { from: [bounds.minX, bounds.minY], to: [bounds.maxX, bounds.maxY] },
      { from: [bounds.minX, bounds.maxY], to: [bounds.maxX, bounds.minY] },
    ];
    for (const sweep of sweeps) {
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = sweep.from[0] + (sweep.to[0] - sweep.from[0]) * t;
        const y = sweep.from[1] + (sweep.to[1] - sweep.from[1]) * t;
        scene.camera.snap(x, y);
        renderTown(scene, ground);
        for (const color of scene.stage.buf32) {
          if (color === BACKGROUND_COLOR) throw new Error(`相机在 ${x},${y} 露出了兜底底色`);
          if (color >>> 24 === 0) throw new Error(`相机在 ${x},${y} 出现了透明像素`);
        }
      }
    }
  });

  it("shows sakura pink on the east bank, maple orange on the west bank and stream blue in between", () => {
    const scene = createTownScene();
    populateTownLayout(scene, sprites);

    // 东岸南部樱花道：暖粉像素应成片出现。
    scene.camera.snap(1240, 420);
    renderTown(scene, ground);
    const pink = countPixels(
      scene.stage.buf32,
      (r, g, b) => r > 220 && b > 150 && r - g > 30,
    );
    expect(pink, "东岸樱花粉太少").toBeGreaterThan(1500);
    expect(countExactColor(scene.stage.buf32, BACKGROUND_COLOR), "画面不应露出兜底底色").toBe(0);

    // 西岸枫林：橙红像素应成片出现。
    scene.camera.snap(350, 420);
    renderTown(scene, ground);
    const orange = countPixels(
      scene.stage.buf32,
      (r, g, b) => r > 180 && g > 40 && g < 150 && b < 90 && r - b > 110,
    );
    expect(orange, "西岸枫叶橙太少").toBeGreaterThan(1000);
    expect(countExactColor(scene.stage.buf32, BACKGROUND_COLOR), "画面不应露出兜底底色").toBe(0);

    // 溪流中段：蓝绿色水面像素应成片出现，且画面不露兜底底色。
    scene.camera.snap(740, 432);
    renderTown(scene, ground);
    const blue = countPixels(
      scene.stage.buf32,
      (r, g, b) => b >= 140 && b - r >= 100,
    );
    expect(blue, "溪流蓝绿色水面太少").toBeGreaterThan(2000);
    expect(countExactColor(scene.stage.buf32, BACKGROUND_COLOR), "画面不应露出兜底底色").toBe(0);
  });
});
