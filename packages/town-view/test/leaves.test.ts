import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { packRgba, type RgbaImage } from "ply2d";
import { decodePng } from "ply2d/importers/png";
import { beforeAll, describe, expect, it } from "vitest";
import { TOWN_SQUASH } from "../src/constants";
import { streamCenterXAt } from "../src/ground-layout";
import { TOWN_ASSET_IDS, TOWN_PLACEMENTS, type TownAssetId } from "../src/layout";
import {
  createFallingLeaves,
  DEFAULT_FALLING_LEAF_SPECS,
  desiredFallingLeafCount,
  leafViewFromCamera,
  type FallingLeaf,
  type FallingLeafSpec,
  type FallingLeaves,
  type LeafView,
} from "../src/leaves";
import { resolveTownPropSprite, type TownPropImages } from "../src/props";
import { createTownScene, populateTownLayout, renderTown } from "../src/scene";

/** 素材库根目录：像素变化与不遮挡测试直接读入库的 13 件精灵与地面底图。 */
const LIBRARY_DIR = fileURLToPath(new URL("../assets/library/", import.meta.url));

let sprites: Record<TownAssetId, TownPropImages>;
let ground: RgbaImage;

/** 按素材 id 与文件名读取入库 PNG 并解码成 RGBA 像素。 */
async function loadPng(id: string, file: string): Promise<RgbaImage> {
  return decodePng(new Uint8Array(await readFile(join(LIBRARY_DIR, id, file))));
}

beforeAll(async () => {
  // 地面底图第一帧与 13 件素材，用于场景合成与不遮挡检查。
  ground = await loadPng("ground-01", "ground-0.png");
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

/** 造一个按逻辑尺寸换算世界高度的可见区域。 */
function makeView(width: number, height: number, left = 0, top = 0): LeafView {
  return {
    width,
    height,
    left,
    right: left + width,
    top,
    bottom: top + height / TOWN_SQUASH,
  };
}

/** 造一张纯色实心贴图，方便精确统计飘落层覆盖的像素数。 */
function solidTexture(width: number, height: number, color: number): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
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

describe("falling leaves setup", () => {
  it("keeps 12 to 20 grains spread inside adaptive views", () => {
    const sizes: Array<[number, number]> = [
      [320, 180],
      [480, 270],
      [480, 300],
      [512, 288],
      [667, 500],
    ];
    for (const [width, height] of sizes) {
      const view = makeView(width, height, 100, 50);
      const falling = createFallingLeaves(view);
      const count = falling.leaves.length;
      expect(count).toBeGreaterThanOrEqual(12);
      expect(count).toBeLessThanOrEqual(20);
      expect(count).toBe(desiredFallingLeafCount(width, height));
      // 初始颗粒按当前视野铺开，全部落在可见区域内。
      for (const leaf of falling.leaves) {
        expect(leaf.x).toBeGreaterThanOrEqual(view.left);
        expect(leaf.x).toBeLessThanOrEqual(view.right);
        expect(leaf.y).toBeGreaterThanOrEqual(view.top);
        expect(leaf.y).toBeLessThanOrEqual(view.bottom);
        expect(leaf.age).toBe(0);
      }
    }
    // 视野越大在场片数越多，但始终限制在 12–20 片（跟踪 14–20 片，屏幕内约 12–20 片）。
    expect(desiredFallingLeafCount(480, 300)).toBeGreaterThan(desiredFallingLeafCount(320, 180));
    expect(desiredFallingLeafCount(667, 500)).toBe(20);
    expect(desiredFallingLeafCount(1, 1)).toBe(14);
  });

  it("uses pink petals east of the stream and red maple leaves west", () => {
    // 整张地图都在视野内时，东西两岸同时出现两种颗粒，且各自落在溪流正确的一侧。
    const mapView: LeafView = { width: 1536, height: 864, left: 0, right: 1536, top: 0, bottom: 864 };
    const falling = createFallingLeaves(mapView);
    const kinds = new Set(falling.leaves.map((leaf) => leaf.kind));
    expect(kinds).toEqual(new Set(["petal", "maple"]));
    for (const leaf of falling.leaves) {
      const streamX = streamCenterXAt(leaf.y);
      expect(leaf.kind).toBe(leaf.x >= streamX ? "petal" : "maple");
    }

    // 相机只看东岸时全部飘粉；只看西岸时全部飘红。
    const east = createFallingLeaves(makeView(400, 300, 1000, 100));
    expect(east.leaves.every((leaf) => leaf.kind === "petal")).toBe(true);
    const west = createFallingLeaves(makeView(400, 300, 0, 100));
    expect(west.leaves.every((leaf) => leaf.kind === "maple")).toBe(true);

    // 默认花瓣贴图是暖粉色，枫叶贴图是橙红色，与定稿整图色板一致。
    const petal = DEFAULT_FALLING_LEAF_SPECS.petal.texture;
    const maple = DEFAULT_FALLING_LEAF_SPECS.maple.texture;
    let petalPink = 0;
    for (let i = 0; i < petal.data.length; i += 4) {
      if (petal.data[i + 3] === 0) continue;
      if ((petal.data[i] ?? 0) > 220 && (petal.data[i + 2] ?? 0) > 150) petalPink++;
    }
    let mapleOrange = 0;
    for (let i = 0; i < maple.data.length; i += 4) {
      if (maple.data[i + 3] === 0) continue;
      if ((maple.data[i] ?? 0) > 180 && (maple.data[i + 2] ?? 0) < 90) mapleOrange++;
    }
    expect(petalPink).toBeGreaterThan(0);
    expect(mapleOrange).toBeGreaterThan(0);
  });
});

describe("falling leaves stepping", () => {
  it("moves positions predictably from elapsed time and the same seed", () => {
    const view = makeView(480, 300, 500, 100);
    const first = createFallingLeaves(view, { seed: 123 });
    const second = createFallingLeaves(view, { seed: 123 });
    const dt = 1 / 60;
    for (let i = 0; i < 20; i++) {
      first.step(dt, view);
      second.step(dt, view);
    }

    // 同一 seed 与同一时间步进序列，位置、类型与存活时间完全一致。
    const snapshot = (falling: FallingLeaves): Array<[number, number, string, number]> =>
      falling.leaves.map((leaf) => [leaf.x, leaf.y, leaf.kind, leaf.age]);
    expect(snapshot(first)).toEqual(snapshot(second));

    // 对未复位的颗粒，位置严格等于解析公式，给定时间步进后可预测。
    let checked = 0;
    for (const leaf of first.leaves) {
      if (Math.abs(leaf.age - 20 * dt) > 1e-9) continue;
      const spec = DEFAULT_FALLING_LEAF_SPECS[leaf.kind];
      const expectedY = leaf.spawnY + spec.fallSpeed * leaf.speedScale * leaf.age;
      const expectedX =
        leaf.baseX +
        spec.driftSpeed * leaf.speedScale * leaf.age +
        spec.swayAmplitude * leaf.swayScale * Math.sin(leaf.phase + spec.swayFrequency * leaf.age);
      expect(leaf.y).toBeCloseTo(expectedY, 9);
      expect(leaf.x).toBeCloseTo(expectedX, 9);
      checked++;
    }
    expect(checked, "应有未复位的颗粒用于核对解析位置").toBeGreaterThan(0);
  });

  it("uses the configured texture, fall speed and sway parameters", () => {
    const texture = solidTexture(1, 1, packRgba(255, 0, 0, 255));
    const spec: FallingLeafSpec = {
      texture,
      fallSpeed: 100,
      driftSpeed: 0,
      swayAmplitude: 0,
      swayFrequency: 0,
    };
    const specs = { petal: spec, maple: spec };
    const view = makeView(480, 300, 500, 100);
    const falling = createFallingLeaves(view, { specs });
    expect(falling.specs).toBe(specs);

    const initialX = falling.leaves.map((leaf) => leaf.x);
    falling.step(0.25, view);
    let checked = 0;
    for (let i = 0; i < falling.leaves.length; i++) {
      const leaf = falling.leaves[i]!;
      // 只检查这 0.25 秒里没有落出底边复位的颗粒。
      if (leaf.age !== 0.25) continue;
      expect(leaf.y).toBeCloseTo(leaf.spawnY + 100 * leaf.speedScale * 0.25, 9);
      // 横向漂移与摆幅都配成 0，横向位置必须保持不动。
      expect(leaf.x).toBeCloseTo(initialX[i] ?? Number.NaN, 9);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("resets grains only outside the visible area so none pops in mid-screen", () => {
    const dt = 1 / 60;
    const checkResets = (startView: LeafView, panPerSecond: number, steps: number): number => {
      let view = { ...startView };
      const falling = createFallingLeaves(view, { seed: 7 });
      let previous = falling.leaves.map((leaf) => ({ ...leaf }));
      let resets = 0;
      for (let step = 0; step < steps; step++) {
        // 可选地让相机匀速平移，模拟按 WASD 逛小镇时的视野变化。
        const shift = panPerSecond * dt;
        view = { ...view, left: view.left + shift, right: view.right + shift };
        falling.step(dt, view);
        for (let i = 0; i < falling.leaves.length; i++) {
          const leaf = falling.leaves[i]!;
          const before = previous[i];
          if (!before) continue;
          // 存活时间回退说明这一帧发生了复位：新位置必须在可见区域之外。
          if (leaf.age < before.age) {
            resets++;
            const above = leaf.y < view.top;
            const beside = leaf.x < view.left || leaf.x > view.right;
            expect(above || beside, `复位点 (${leaf.x},${leaf.y}) 落在了可见区域内`).toBe(true);
          }
          // 视野内不允许出现向上跳的颗粒（那意味着被瞬移回画面里）。
          if (leaf.age > before.age && leaf.y < before.y && leaf.y > view.top) {
            throw new Error(`颗粒在视野内向上跳动 (${before.y} -> ${leaf.y})`);
          }
        }
        previous = falling.leaves.map((leaf) => ({ ...leaf }));
      }
      return resets;
    };

    // 静止视野与匀速平移视野都要发生复位，且每次复位都落在视野外。
    expect(checkResets(makeView(480, 300, 500, 100), 0, 1800)).toBeGreaterThan(0);
    expect(checkResets(makeView(480, 300, 500, 100), 90, 900)).toBeGreaterThan(0);
  });

  it("adapts its count and range when the adaptive view grows", () => {
    const small = makeView(320, 180, 500, 100);
    const falling = createFallingLeaves(small, { seed: 11 });
    expect(falling.leaves).toHaveLength(14);

    // 窗口放大后逻辑视野变成 667×500：在场片数升到 20，新增颗粒全部从视野上方进入。
    const large = makeView(667, 500, 500, 100);
    const before = falling.leaves.length;
    falling.step(1 / 60, large);
    expect(falling.leaves).toHaveLength(20);
    expect(falling.leaves.length).toBeGreaterThan(before);
    for (let i = before; i < falling.leaves.length; i++) {
      const leaf = falling.leaves[i]!;
      expect(leaf.y, "新增颗粒应在视野上方").toBeLessThan(large.top);
    }
    // 所有颗粒的横向范围都落在新视野内或紧贴视野外侧，不会滞留在旧范围。
    for (const leaf of falling.leaves) {
      expect(leaf.x).toBeGreaterThanOrEqual(large.left - 24);
      expect(leaf.x).toBeLessThanOrEqual(large.right + 24);
    }
  });
});

describe("falling leaves rendering", () => {
  it("draws grains above the ground and steps change pixels in default and large adaptive views", () => {
    // 默认 320×180 与全屏自适应的大视野 667×500 都要：有像素变化、面积克制、步进后继续动。
    const sizes: Array<[number, number]> = [
      [320, 180],
      [480, 300],
      [667, 500],
    ];
    for (const [viewWidth, viewHeight] of sizes) {
      const scene = createTownScene(viewWidth, viewHeight);
      populateTownLayout(scene, sprites);
      const view = leafViewFromCamera(scene);
      const falling = createFallingLeaves(view);

      renderTown(scene, ground);
      const withoutLeaves = Array.from(scene.stage.buf32);
      renderTown(scene, ground, falling);
      const withLeaves = Array.from(scene.stage.buf32);

      // 首帧飘落层确实画上去了，且只占极少量像素（每片 3×3 贴图以内），不抢戏。
      let changed = 0;
      for (let i = 0; i < withLeaves.length; i++) {
        if (withLeaves[i] !== withoutLeaves[i]) changed++;
      }
      expect(changed, `${viewWidth}×${viewHeight} 首帧应能看见飘落颗粒`).toBeGreaterThan(0);
      expect(changed, "飘落层不应覆盖大面积画面").toBeLessThanOrEqual(falling.leaves.length * 9);
      expect(changed / withLeaves.length, "飘落层占比应极小").toBeLessThan(0.002);

      // 步进 0.5 秒后同一区域的像素应继续变化（颗粒在飘落）。
      falling.step(0.5, view);
      renderTown(scene, ground, falling);
      const later = Array.from(scene.stage.buf32);
      let laterChanged = 0;
      for (let i = 0; i < later.length; i++) {
        if (later[i] !== withLeaves[i]) laterChanged++;
      }
      expect(laterChanged, `${viewWidth}×${viewHeight} 步进后颗粒区域应有像素变化`).toBeGreaterThan(0);
    }
  });

  it("keeps the falling layer still when the camera moves by sub-pixel amounts", () => {
    const scene = createTownScene(480, 300);
    const view = leafViewFromCamera(scene);
    const falling = createFallingLeaves(view, { seed: 5 });
    // 相机落在两个半像素之间：与场景实体一样按整像素取整，飘落颗粒不应抖动。
    scene.camera.x = 700.2;
    scene.camera.y = 200.2;
    renderTown(scene, undefined, falling);
    const firstFrame = Array.from(scene.stage.buf32);
    scene.camera.x = 700.7;
    scene.camera.y = 200.5;
    renderTown(scene, undefined, falling);
    expect(Array.from(scene.stage.buf32)).toEqual(firstFrame);
  });

  it("never covers house facades or the torii because entities draw over the falling layer", () => {
    // 造一大块纯色飘落贴图，故意盖住房屋与鸟居的整片区域，验证实体绘制在最上层。
    const solid = solidTexture(120, 120, packRgba(255, 0, 255, 255));
    const spec: FallingLeafSpec = {
      texture: solid,
      fallSpeed: 0,
      driftSpeed: 0,
      swayAmplitude: 0,
      swayFrequency: 0,
    };
    const cover = (worldX: number, worldY: number): FallingLeaves => {
      const leaf: FallingLeaf = {
        x: worldX,
        y: worldY,
        age: 0,
        kind: "petal",
        baseX: worldX,
        spawnY: worldY,
        speedScale: 1,
        swayScale: 1,
        phase: 0,
      };
      return {
        leaves: [leaf],
        specs: { petal: spec, maple: spec },
        step() {
          // 固定位置的遮挡测试不需要步进。
        },
      };
    };

    // 默认 320×180 与全屏自适应 667×500 下都检查：房屋立面与鸟居始终盖在飘落层之上。
    const sizes: Array<[number, number]> = [
      [480, 300],
      [667, 500],
    ];
    for (const [viewWidth, viewHeight] of sizes) {
      for (const id of ["house-01", "house-02", "torii-01"]) {
        const placement = TOWN_PLACEMENTS.find((candidate) => candidate.id === id);
        if (!placement) throw new Error(`排版表缺少 ${id}`);
        const scene = createTownScene(viewWidth, viewHeight);
        populateTownLayout(scene, sprites);
        scene.camera.snap(placement.x, placement.y);

        const resolved = resolveTownPropSprite(sprites[placement.asset]);
        const origin = scene.camera.quantizedOrigin(viewWidth, viewHeight, 1);
        const sx = Math.round(origin.originX + placement.x);
        const sy = Math.round(origin.originY + placement.y * scene.camera.squash);
        const left = sx - resolved.anchorX;
        const top = sy - resolved.anchorY;

        renderTown(scene, ground);
        const withoutCover = Array.from(scene.stage.buf32);
        // 用大贴图覆盖整件精灵中心区域，飘落层若画在实体之上就会改掉立面的像素。
        renderTown(scene, ground, cover(placement.x, placement.y - 20));
        const withCover = Array.from(scene.stage.buf32);

        let spritePixelsChanged = 0;
        let opaquePixels = 0;
        for (let py = 0; py < resolved.image.height; py++) {
          for (let px = 0; px < resolved.image.width; px++) {
            const alpha = resolved.image.data[(py * resolved.image.width + px) * 4 + 3] ?? 0;
            if (alpha === 0) continue;
            const x = left + px;
            const y = top + py;
            if (x < 0 || x >= viewWidth || y < 0 || y >= viewHeight) continue;
            opaquePixels++;
            if (withoutCover[y * viewWidth + x] !== withCover[y * viewWidth + x]) {
              spritePixelsChanged++;
            }
          }
        }
        expect(opaquePixels).toBeGreaterThan(0);
        expect(
          spritePixelsChanged,
          `${viewWidth}×${viewHeight} 下 ${id} 的立面/鸟居像素被飘落层遮挡了`,
        ).toBe(0);

        // 精灵周围的空地确实被飘落层盖住了一部分，证明遮挡测试不是空跑。
        let groundCovered = 0;
        for (let i = 0; i < withCover.length; i++) {
          if (withCover[i] !== withoutCover[i]) groundCovered++;
        }
        expect(groundCovered, "飘落层应能在精灵外的地面像素上生效").toBeGreaterThan(0);
      }
    }
  });
});
