import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { packRgba, type RgbaImage } from "ply2d";
import { decodePng } from "ply2d/importers/png";
import { createScene, type Scene } from "ply2d/scene";
import { beforeAll, describe, expect, it } from "vitest";
import { avatarLookForId, DEFAULT_AVATAR_LOOK, type AvatarLook } from "../src/avatar-look";
import { createAvatarView } from "../src/avatar-runtime";
import { snapCameraToTarget } from "../src/camera";
import { createBakedCharacter, type BakedCharacter } from "../src/baked-character";
import { TOWN_SQUASH } from "../src/constants";
import { createSpriteCache } from "../src/scene";

/** 入库的骨架化身素材目录根。 */
const CHARACTERS_ROOT = fileURLToPath(new URL("../assets/characters/", import.meta.url));

/** 测试场景兜底底色：取一个不会和角色色板撞色的值，方便扫描精灵像素范围。 */
const BACKGROUND = packRgba(1, 2, 3);

async function loadCharacter(id: string): Promise<BakedCharacter> {
  const dir = join(CHARACTERS_ROOT, id);
  const rawManifest = JSON.parse(await readFile(join(dir, "character.json"), "utf8")) as unknown;
  const atlas = await decodePng(new Uint8Array(await readFile(join(dir, "atlas.png"))));
  return createBakedCharacter(rawManifest, atlas);
}

let character: BakedCharacter;
let baker: BakedCharacter;

beforeAll(async () => {
  [character, baker] = await Promise.all([
    loadCharacter("lowpoly-gardener-01"),
    loadCharacter("lowpoly-baker-01"),
  ]);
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
function spriteBounds(scene: Scene): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  count: number;
} {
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

    view.step(0.1, 0, 43);
    expect(view.state).toMatchObject({ direction: "south", frame: 1, moving: true });
    scene.render();
    const southFrame1 = scene.stage.buf32.slice();
    expect(countDiffPixels(southFrame0, southFrame1)).toBeGreaterThan(0);

    view.step(0.2, 0, 0);
    expect(view.state).toMatchObject({ direction: "south", frame: 0, moving: false });
    scene.render();
    expect(countDiffPixels(southFrame0, scene.stage.buf32)).toBe(0);

    view.step(0, 43, 0);
    expect(view.state).toMatchObject({ direction: "east", frame: 0, moving: true, playbackRate: 1 });
    scene.render();
    const eastFrame0 = scene.stage.buf32.slice();
    expect(countDiffPixels(southFrame0, eastFrame0)).toBeGreaterThan(0);
    expect(spriteBounds(scene)).toEqual({
      minX: 149,
      maxX: 171,
      minY: 44,
      maxY: 92,
      count: 631,
    });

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

    view.step(1, 0, 43 / TOWN_SQUASH);
    expect(view.state).toMatchObject({ direction: "south", moving: true });
    expect(view.state.playbackRate).toBeCloseTo(1, 10);

    view.step(0.01, 0, 43);
    expect(view.state.playbackRate).toBeCloseTo(TOWN_SQUASH, 10);
  });

  it("y-sorts the avatar with scene entities by standing point y", () => {
    const propSprite: RgbaImage = {
      width: 4,
      height: 4,
      data: new Uint8ClampedArray(4 * 4 * 4).fill(255),
    };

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
  it("switches between baked characters on the same entity, keeping position and facing", () => {
    const scene = createTestScene();
    const view = createAvatarView(
      scene,
      DEFAULT_AVATAR_LOOK,
      { kind: "baked", character },
      { id: "me", x: 960, y: 125 },
    );

    view.step(0.05, 43, 0);
    expect(view.state.direction).toBe("east");
    scene.render();
    const gardenerEast = scene.stage.buf32.slice();

    const bakerLook = avatarLookForId("lowpoly-baker-01");
    view.switchLook(bakerLook, { kind: "baked", character: baker });
    expect(view.look).toEqual(bakerLook);
    expect(view.entity.x).toBe(960);
    expect(view.entity.y).toBe(125);
    expect(scene.get("me")).toBe(view.entity);
    expect(view.state).toEqual({ direction: "east", frame: 0, moving: false, playbackRate: 0 });
    scene.render();
    const bakerEast = scene.stage.buf32.slice();
    expect(countDiffPixels(gardenerEast, bakerEast)).toBeGreaterThan(0);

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

  it("rejects mismatched baked ids or legacy layered looks without changing the view", () => {
    const scene = createTestScene();
    const view = createAvatarView(
      scene,
      DEFAULT_AVATAR_LOOK,
      { kind: "baked", character },
      { id: "me", x: 960, y: 125 },
    );
    const bakerLook = avatarLookForId("lowpoly-baker-01");

    // 声明的是 baker，但素材给的是 gardener。
    expect(() => view.switchLook(bakerLook, { kind: "baked", character })).toThrow(RangeError);
    // 已退役的分层外观不再被运行时接受。
    expect(() =>
      view.switchLook(
        { kind: "layered", selection: {} } as unknown as AvatarLook,
        { kind: "baked", character },
      ),
    ).toThrow(RangeError);

    expect(view.look).toEqual(DEFAULT_AVATAR_LOOK);
    expect(view.state).toEqual({ direction: "south", frame: 0, moving: false, playbackRate: 0 });
    expect(view.entity.x).toBe(960);
    expect(view.entity.y).toBe(125);
    expect(scene.get("me")).toBe(view.entity);

    expect(() =>
      createAvatarView(
        scene,
        bakerLook,
        { kind: "baked", character },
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
