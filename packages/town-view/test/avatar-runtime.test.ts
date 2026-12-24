import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { packRgba, type RgbaImage } from "ply2d";
import { decodePng } from "ply2d/importers/png";
import { createScene, type Scene } from "ply2d/scene";
import { beforeAll, describe, expect, it } from "vitest";
import {
  AVATAR_CANVAS_HEIGHT,
  AVATAR_CANVAS_WIDTH,
  AVATAR_DEFAULT_SELECTION,
} from "../src/avatar";
import { DEFAULT_AVATAR_LOOK } from "../src/avatar-look";
import { createAvatarView } from "../src/avatar-runtime";
import { snapCameraToTarget } from "../src/camera";
import { createBakedCharacter, type BakedCharacter } from "../src/baked-character";
import { TOWN_SQUASH } from "../src/constants";
import { createSpriteCache } from "../src/scene";

/** 入库的低模骨架化身素材目录。 */
const CHARACTER_DIR = fileURLToPath(
  new URL("../assets/characters/lowpoly-gardener-01/", import.meta.url),
);

/** 测试场景兜底底色：取一个不会和角色色板撞色的值，方便扫描精灵像素范围。 */
const BACKGROUND = packRgba(1, 2, 3);

let character: BakedCharacter;

beforeAll(async () => {
  const rawManifest = JSON.parse(
    await readFile(join(CHARACTER_DIR, "character.json"), "utf8"),
  ) as unknown;
  const atlas = await decodePng(new Uint8Array(await readFile(join(CHARACTER_DIR, "atlas.png"))));
  character = createBakedCharacter(rawManifest, atlas);
});

/** 建一个 320×180 的测试场景，相机对准站位点 (960, 125)。 */
function createTestScene(): Scene {
  const scene = createScene(320, 180, {
    background: BACKGROUND,
    squash: TOWN_SQUASH,
    outline: false,
    shadows: false,
  });
  scene.camera.snap(960, 125);
  return scene;
}

/** 扫描画布上所有不是兜底底色的像素，返回包围盒与数量。 */
function spriteBounds(scene: Scene): { minX: number; maxX: number; minY: number; maxY: number; count: number } {
  let minX = scene.stage.aw;
  let maxX = -1;
  let minY = scene.stage.ah;
  let maxY = -1;
  let count = 0;
  for (let y = 0; y < scene.stage.ah; y++) {
    for (let x = 0; x < scene.stage.aw; x++) {
      if (scene.stage.buf32[y * scene.stage.aw + x] === BACKGROUND) continue;
      count++;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  return { minX, maxX, minY, maxY, count };
}

/** 造一张 40×56 的分层化身成品图：只有中间偏下一块 10×10 的品红方块，方便验证锚点。 */
function magentaAvatarImage(): RgbaImage {
  const width = AVATAR_CANVAS_WIDTH;
  const height = AVATAR_CANVAS_HEIGHT;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 45; y <= 54; y++) {
    for (let x = 15; x <= 24; x++) {
      const i = (y * width + x) * 4;
      data[i] = 255;
      data[i + 1] = 0;
      data[i + 2] = 255;
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

/** 统计两次画布快照里有多少像素不同。 */
function countDiffPixels(a: Uint32Array, b: Uint32Array): number {
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) diff++;
  }
  return diff;
}

describe("baked avatar view rendering", () => {
  it("aligns the baked frame to the standing point using the manifest anchor (24, 54.35)", () => {
    const scene = createTestScene();
    const view = createAvatarView(
      scene,
      DEFAULT_AVATAR_LOOK,
      { kind: "baked", character },
      { id: "me", x: 960, y: 125 },
    );

    expect(view.id).toBe("me");
    expect(view.look).toEqual(DEFAULT_AVATAR_LOOK);
    expect(view.state).toEqual({ direction: "south", frame: 0, moving: false, playbackRate: 0 });
    expect(scene.get("me")).toBe(view.entity);
    expect(view.entity.x).toBe(960);
    expect(view.entity.y).toBe(125);
    expect(view.entity.z).toBe(0);
    expect(view.entity.shadow).toBe(false);

    scene.render();
    // 相机原点把 (960, 125) 映射到屏幕 (160, 90)；朝南第 1 帧不透明范围是 [14,8]–[33,58]，
    // 减去锚点 (24, 54.35) 取整后的 (24, 54) 后，屏幕范围应为 [150,44]–[169,94]。
    expect(spriteBounds(scene)).toEqual({
      minX: 150,
      maxX: 169,
      minY: 44,
      maxY: 94,
      count: 706,
    });
    // 站位点正对的像素正好落在第 1 帧的锚点像素 (24, 54) 上：描边色 [58, 32, 20]。
    expect(scene.stage.buf32[90 * 320 + 160]).toBe(packRgba(58, 32, 20));
  });

  it("scales the rendered frame and anchor together when scale is given", () => {
    const scene = createTestScene();
    const view = createAvatarView(
      scene,
      DEFAULT_AVATAR_LOOK,
      { kind: "baked", character },
      { id: "me", x: 960, y: 125, scale: 0.5 },
    );

    scene.render();
    // 0.5 倍最近邻：48×64 帧缩为 24×32，锚点 (24, 54.35) 缩为 (12, 27)，
    // 朝南第 1 帧不透明范围应缩为约 10×26，脚底仍对齐站位点像素。
    expect(spriteBounds(scene)).toEqual({
      minX: 155,
      maxX: 164,
      minY: 67,
      maxY: 92,
      count: 175,
    });
    expect(scene.stage.buf32[90 * 320 + 160]).toBe(packRgba(58, 32, 20));
    expect(view.entity.x).toBe(960);
    expect(view.entity.y).toBe(125);
  });

  it("keeps the avatar on a fixed screen pixel when the camera follows fractional movement", () => {
    const scene = createTestScene();
    const view = createAvatarView(
      scene,
      DEFAULT_AVATAR_LOOK,
      { kind: "baked", character },
      { id: "me", x: 960, y: 125 },
    );

    // 模拟走路时每帧的亚像素位移：相机跟随并做像素对齐后，化身包围盒应始终落在同一屏幕像素。
    const bounds = new Set<string>();
    for (let i = 0; i < 20; i++) {
      view.entity.x = 960 + i * 0.37;
      view.entity.y = 125 + i * 0.23;
      snapCameraToTarget(scene.camera, view.entity.x, view.entity.y);
      scene.render();
      const b = spriteBounds(scene);
      bounds.add(`${b.minX},${b.minY},${b.maxX},${b.maxY}`);
    }
    expect(bounds.size).toBe(1);
  });

  it("rejects non-positive or non-finite scales", () => {
    const scene = createTestScene();
    for (const scale of [0, -0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        createAvatarView(
          scene,
          DEFAULT_AVATAR_LOOK,
          { kind: "baked", character },
          { id: "me", x: 960, y: 125, scale },
        ),
      ).toThrow(RangeError);
    }
  });

  it("advances columns while walking, picks rows by movement direction and returns to frame 1 on stop", () => {
    const scene = createTestScene();
    const view = createAvatarView(
      scene,
      DEFAULT_AVATAR_LOOK,
      { kind: "baked", character },
      { id: "me", x: 960, y: 125 },
    );

    scene.render();
    const southFrame0 = scene.stage.buf32.slice();

    // 43px/s 走 0.1 秒 = 1.1 帧 → 朝南第 2 帧，画面应和走路前不同。
    view.step(0.1, 0, 43);
    expect(view.state).toMatchObject({ direction: "south", frame: 1, moving: true });
    scene.render();
    const southFrame1 = scene.stage.buf32.slice();
    expect(countDiffPixels(southFrame0, southFrame1)).toBeGreaterThan(0);

    // 停下回第 1 帧，静止画面与走路前的第 1 帧逐像素一致。
    view.step(0.2, 0, 0);
    expect(view.state).toMatchObject({ direction: "south", frame: 0, moving: false });
    scene.render();
    expect(countDiffPixels(southFrame0, scene.stage.buf32)).toBe(0);

    // 向右走：切到 east 行，即使还在第 1 帧，画面也与朝南第 1 帧不同。
    view.step(0, 43, 0);
    expect(view.state).toMatchObject({ direction: "east", frame: 0, moving: true, playbackRate: 1 });
    scene.render();
    const eastFrame0 = scene.stage.buf32.slice();
    expect(countDiffPixels(southFrame0, eastFrame0)).toBeGreaterThan(0);
    // east 行第 1 帧不透明范围是 [13,8]–[35,56]。
    expect(spriteBounds(scene)).toEqual({
      minX: 149,
      maxX: 171,
      minY: 44,
      maxY: 92,
      count: 631,
    });

    // 斜向走：落到 south-east 行，播放倍率按画布位移速度（纵向乘 squash）与 43 的比值缩放。
    view.step(0.05, 30, 30);
    expect(view.state.direction).toBe("south-east");
    expect(view.state.moving).toBe(true);
    expect(view.state.playbackRate).toBeCloseTo(Math.hypot(30, 30 * TOWN_SQUASH) / 43, 10);
  });

  it("compensates camera squash so vertical walking keeps the 43px canvas stride", () => {
    const scene = createTestScene();
    const view = createAvatarView(
      scene,
      DEFAULT_AVATAR_LOOK,
      { kind: "baked", character },
      { id: "me", x: 960, y: 125 },
    );

    // 世界速度 43/squash 在画布上的纵向位移正好 43px/s，步频回到 11fps（倍率 1）。
    view.step(1, 0, 43 / TOWN_SQUASH);
    expect(view.state).toMatchObject({ direction: "south", moving: true });
    expect(view.state.playbackRate).toBeCloseTo(1, 10);

    // 世界速度 43 纵向走时画布上只走 43×0.97 px/s，步频按同一比例降到 0.97。
    view.step(0.01, 0, 43);
    expect(view.state.playbackRate).toBeCloseTo(TOWN_SQUASH, 10);
  });

  it("y-sorts the avatar with scene entities by standing point y", () => {
    // 一块 4×4 纯白实心精灵，调整锚点让它从不同站位点都能盖到屏幕 (160, 92)。
    const propSprite: RgbaImage = {
      width: 4,
      height: 4,
      data: new Uint8ClampedArray(4 * 4 * 4).fill(255),
    };

    // 场景 A：道具站位 y=120 在化身（y=125）身后，最后绘制的是化身，描边盖住白色道具。
    const behindScene = createTestScene();
    createAvatarView(
      behindScene,
      DEFAULT_AVATAR_LOOK,
      { kind: "baked", character },
      { id: "me", x: 960, y: 125 },
    );
    behindScene.add({
      id: "behind-prop",
      cache: createSpriteCache(propSprite, { anchorX: 2, anchorY: -4 }),
      x: 960,
      y: 120,
      z: 0,
      shadow: false,
    });
    behindScene.render();
    expect(behindScene.stage.buf32[92 * 320 + 160]).toBe(packRgba(58, 32, 20));

    // 场景 B：道具站位 y=130 在化身前面，最后绘制的是白色道具，盖住化身的描边。
    const frontScene = createTestScene();
    createAvatarView(
      frontScene,
      DEFAULT_AVATAR_LOOK,
      { kind: "baked", character },
      { id: "me", x: 960, y: 125 },
    );
    frontScene.add({
      id: "front-prop",
      cache: createSpriteCache(propSprite, { anchorX: 2, anchorY: 4 }),
      x: 960,
      y: 130,
      z: 0,
      shadow: false,
    });
    frontScene.render();
    expect(frontScene.stage.buf32[92 * 320 + 160]).toBe(packRgba(255, 255, 255));
  });
});

describe("avatar appearance switching", () => {
  it("switches between baked and layered looks on the same entity, keeping position and facing", () => {
    const scene = createTestScene();
    const view = createAvatarView(
      scene,
      DEFAULT_AVATAR_LOOK,
      { kind: "baked", character },
      { id: "me", x: 960, y: 125 },
    );
    // 先向右走一步，记住朝东的姿态。
    view.step(0.05, 43, 0);
    expect(view.state.direction).toBe("east");

    // 切到 #43 分层化身：静态朝南第 1 帧，锚点改为 40×56 的底边中心 (20, 55)。
    const layeredLook = { kind: "layered" as const, selection: AVATAR_DEFAULT_SELECTION };
    view.switchLook(layeredLook, { kind: "layered", image: magentaAvatarImage() });
    expect(view.look).toEqual(layeredLook);
    expect(view.entity.x).toBe(960);
    expect(view.entity.y).toBe(125);
    expect(scene.get("me")).toBe(view.entity);
    expect(view.state).toEqual({ direction: "south", frame: 0, moving: false, playbackRate: 0 });

    scene.render();
    // 品红方块在 40×56 图里的范围是 [15,45]–[24,54]，减去锚点 (20, 55) 后落在屏幕 [155,80]–[164,89]。
    expect(spriteBounds(scene)).toEqual({
      minX: 155,
      maxX: 164,
      minY: 80,
      maxY: 89,
      count: 100,
    });

    // 分层化身没有走路帧：步进后状态保持静态。
    view.step(0.5, 43, 43);
    expect(view.state).toEqual({ direction: "south", frame: 0, moving: false, playbackRate: 0 });

    // 切回骨架化身：站位点不变，朝向恢复成切换前记住的 east。
    view.switchLook(DEFAULT_AVATAR_LOOK, { kind: "baked", character });
    expect(view.look).toEqual(DEFAULT_AVATAR_LOOK);
    expect(view.entity.x).toBe(960);
    expect(view.entity.y).toBe(125);
    expect(view.state).toEqual({ direction: "east", frame: 0, moving: false, playbackRate: 0 });
    scene.render();
    expect(spriteBounds(scene)).toEqual({
      minX: 149,
      maxX: 171,
      minY: 44,
      maxY: 92,
      count: 631,
    });
  });

  it("rejects mismatched look and images or wrong layer canvas size without changing the view", () => {
    const scene = createTestScene();
    const view = createAvatarView(
      scene,
      DEFAULT_AVATAR_LOOK,
      { kind: "baked", character },
      { id: "me", x: 960, y: 125 },
    );
    const layeredLook = { kind: "layered" as const, selection: AVATAR_DEFAULT_SELECTION };

    // 外观种类与素材种类不一致。
    expect(() => view.switchLook(layeredLook, { kind: "baked", character })).toThrow(RangeError);
    // 画布不是 40×56 的分层图。
    const wrongSize: RgbaImage = {
      width: 41,
      height: 56,
      data: new Uint8ClampedArray(41 * 56 * 4),
    };
    expect(() => view.switchLook(layeredLook, { kind: "layered", image: wrongSize })).toThrow(RangeError);
    // 失败的切换不能改掉原外观、原位置与原实体。
    expect(view.look).toEqual(DEFAULT_AVATAR_LOOK);
    expect(view.state).toEqual({ direction: "south", frame: 0, moving: false, playbackRate: 0 });
    expect(view.entity.x).toBe(960);
    expect(view.entity.y).toBe(125);
    expect(scene.get("me")).toBe(view.entity);

    // 建视图时外观与素材不匹配同样直接抛错，场景里不会多出半个实体。
    expect(() =>
      createAvatarView(
        scene,
        layeredLook,
        { kind: "baked", character },
        { id: "ghost", x: 10, y: 10 },
      ),
    ).toThrow(RangeError);
    expect(scene.get("ghost")).toBeUndefined();

    // 未入库的分层选择在入口处就被拦下，切换失败也不影响原外观。
    const invalidLayered = {
      kind: "layered" as const,
      selection: { ...AVATAR_DEFAULT_SELECTION, outfit: "wizard" as never },
    };
    expect(() =>
      view.switchLook(invalidLayered, { kind: "layered", image: magentaAvatarImage() }),
    ).toThrow(RangeError);
    expect(view.look).toEqual(DEFAULT_AVATAR_LOOK);
    expect(() =>
      createAvatarView(
        scene,
        invalidLayered,
        { kind: "layered", image: magentaAvatarImage() },
        { id: "ghost", x: 10, y: 10 },
      ),
    ).toThrow(RangeError);
    expect(scene.get("ghost")).toBeUndefined();
  });

  it("removes the entity from the scene on dispose", () => {
    const scene = createTestScene();
    const view = createAvatarView(
      scene,
      DEFAULT_AVATAR_LOOK,
      { kind: "baked", character },
      { id: "me", x: 960, y: 125 },
    );
    expect(scene.list()).toHaveLength(1);
    view.dispose();
    expect(scene.list()).toHaveLength(0);
    expect(scene.get("me")).toBeUndefined();
  });
});
