import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { packRgba, type RgbaImage } from "ply2d";
import { decodePng } from "ply2d/importers/png";
import { createScene } from "ply2d/scene";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  AVATAR_CANVAS_HEIGHT,
  AVATAR_CANVAS_WIDTH,
  AVATAR_DEFAULT_SELECTION,
} from "../src/avatar";
import {
  applyAvatarLook,
  BAKED_CHARACTER_RESOURCES,
  loadAvatarLookWithFallback,
} from "../src/avatar-loader";
import {
  BAKED_CHARACTER_IDS,
  DEFAULT_AVATAR_LOOK,
  FALLBACK_AVATAR_LOOK,
  isAvatarLook,
  isBakedCharacterId,
  parseAvatarLook,
  type AvatarLook,
} from "../src/avatar-look";
import { createAvatarView, type AvatarLookImages } from "../src/avatar-runtime";
import { createBakedCharacter, parseBakedCharacterManifest, type BakedCharacter } from "../src/baked-character";

/** 入库的低模骨架化身素材目录。 */
const CHARACTER_DIR = fileURLToPath(
  new URL("../assets/characters/lowpoly-gardener-01/", import.meta.url),
);

let character: BakedCharacter;

beforeAll(async () => {
  const rawManifest = JSON.parse(
    await readFile(join(CHARACTER_DIR, "character.json"), "utf8"),
  ) as unknown;
  const atlas = await decodePng(new Uint8Array(await readFile(join(CHARACTER_DIR, "atlas.png"))));
  character = createBakedCharacter(rawManifest, atlas);
});

/** 造一张 40×56 的纯色分层成品图，用来给回退/切换测试当素材。 */
function solidAvatarImage(): RgbaImage {
  const width = AVATAR_CANVAS_WIDTH;
  const height = AVATAR_CANVAS_HEIGHT;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255;
    data[i + 1] = 0;
    data[i + 2] = 255;
    data[i + 3] = 255;
  }
  return { width, height, data };
}

describe("avatar look parsing", () => {
  it("accepts the default baked look and layered selections", () => {
    expect(parseAvatarLook(DEFAULT_AVATAR_LOOK)).toEqual(DEFAULT_AVATAR_LOOK);
    expect(parseAvatarLook(FALLBACK_AVATAR_LOOK)).toEqual(FALLBACK_AVATAR_LOOK);
    const layered = { kind: "layered", selection: { ...AVATAR_DEFAULT_SELECTION } };
    expect(parseAvatarLook(layered)).toEqual(layered);
    expect(isAvatarLook(DEFAULT_AVATAR_LOOK)).toBe(true);
    expect(isAvatarLook(FALLBACK_AVATAR_LOOK)).toBe(true);
  });

  it("rejects unknown kinds, baked ids and malformed layered selections", () => {
    const badLooks: unknown[] = [
      null,
      "lowpoly-gardener-01",
      { kind: "baked", characterId: "ghost-01" },
      { kind: "ghost" },
      { kind: "layered" },
      { kind: "layered", selection: { ...AVATAR_DEFAULT_SELECTION, outfit: "wizard" } },
      { kind: "layered", selection: { ...AVATAR_DEFAULT_SELECTION, hairStyle: undefined } },
      // 外观不能夹带速度、碰撞半径或能力等额外字段。
      { kind: "layered", selection: { ...AVATAR_DEFAULT_SELECTION, speed: 999 } },
      { kind: "layered", selection: { ...AVATAR_DEFAULT_SELECTION, abilities: ["fly"] } },
    ];
    for (const bad of badLooks) {
      expect(() => parseAvatarLook(bad), JSON.stringify(bad)).toThrow(RangeError);
      expect(isAvatarLook(bad), JSON.stringify(bad)).toBe(false);
    }
    expect(() => parseAvatarLook({ kind: "baked", characterId: "ghost-01" })).toThrow(
      /未知的骨架化身 id/,
    );
    expect(() => parseAvatarLook({ kind: "ghost" })).toThrow(/未知的化身外观类型/);
  });

  it("registers the baked character resources and reads parameters from character.json", () => {
    expect(BAKED_CHARACTER_IDS).toContain("lowpoly-gardener-01");
    expect(isBakedCharacterId("lowpoly-gardener-01")).toBe(true);
    expect(isBakedCharacterId("lowpoly-gardener-02")).toBe(false);
    expect(isBakedCharacterId(42)).toBe(false);

    const resource = BAKED_CHARACTER_RESOURCES["lowpoly-gardener-01"];
    expect(typeof resource.atlasUrl).toBe("string");
    expect(resource.atlasUrl.length).toBeGreaterThan(0);
    const manifest = parseBakedCharacterManifest(resource.manifest);
    expect(manifest.id).toBe("lowpoly-gardener-01");
    expect(manifest.cell).toEqual({ w: 48, h: 64 });
    expect(manifest.anchor).toEqual({ x: 24, y: 54.35 });
    expect(manifest.frames).toBe(8);
    expect(manifest.fps).toBe(11);
    expect(manifest.speedPxPerSec).toBe(43);
  });
});

describe("avatar look loading fallback", () => {
  it("falls back to the layered default selection when baked assets fail to load", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const calls: AvatarLook[] = [];
      const load = async (requested: AvatarLook): Promise<AvatarLookImages> => {
        calls.push(requested);
        if (requested.kind === "baked") throw new Error("模拟 atlas 404");
        return { kind: "layered", image: solidAvatarImage() };
      };

      const loaded = await loadAvatarLookWithFallback(DEFAULT_AVATAR_LOOK, load);
      expect(loaded.fallback).toBe(true);
      expect(loaded.look).toEqual(FALLBACK_AVATAR_LOOK);
      expect(loaded.images.kind).toBe("layered");
      expect(calls).toEqual([DEFAULT_AVATAR_LOOK, FALLBACK_AVATAR_LOOK]);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it("keeps the requested look when loading succeeds", async () => {
    const load = vi.fn(async (requested: AvatarLook): Promise<AvatarLookImages> => {
      return requested.kind === "baked"
        ? { kind: "baked", character }
        : { kind: "layered", image: solidAvatarImage() };
    });

    const loaded = await loadAvatarLookWithFallback(DEFAULT_AVATAR_LOOK, load);
    expect(loaded.fallback).toBe(false);
    expect(loaded.look).toEqual(DEFAULT_AVATAR_LOOK);
    expect(loaded.images.kind).toBe("baked");
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith(DEFAULT_AVATAR_LOOK);
  });

  it("rethrows layered loading failures instead of falling back any further", async () => {
    let calls = 0;
    const load = async (): Promise<AvatarLookImages> => {
      calls++;
      throw new Error("分层素材缺失");
    };
    await expect(loadAvatarLookWithFallback(FALLBACK_AVATAR_LOOK, load)).rejects.toThrow(
      "分层素材缺失",
    );
    expect(calls).toBe(1);
  });
});

describe("avatar look switch entry", () => {
  it("applies the requested look to a view and reports fallback when baked assets fail", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const scene = createScene(160, 120, { background: packRgba(1, 2, 3), squash: 0.97 });
      const view = createAvatarView(
        scene,
        FALLBACK_AVATAR_LOOK,
        { kind: "layered", image: solidAvatarImage() },
        { id: "me", x: 80, y: 60 },
      );

      const fallbackLoad = async (requested: AvatarLook): Promise<AvatarLookImages> => {
        if (requested.kind === "baked") throw new Error("模拟 atlas 404");
        return { kind: "layered", image: solidAvatarImage() };
      };
      const applied = await applyAvatarLook(view, DEFAULT_AVATAR_LOOK, fallbackLoad);
      expect(applied.fallback).toBe(true);
      expect(applied.look).toEqual(FALLBACK_AVATAR_LOOK);
      expect(view.look).toEqual(FALLBACK_AVATAR_LOOK);
      expect(view.entity.x).toBe(80);
      expect(view.entity.y).toBe(60);
      expect(scene.get("me")).toBe(view.entity);
      expect(view.state).toEqual({ direction: "south", frame: 0, moving: false, playbackRate: 0 });

      // 加载成功时直接切到骨架化身，之后可以正常步进走路动画。
      const successLoad = async (requested: AvatarLook): Promise<AvatarLookImages> =>
        requested.kind === "baked"
          ? { kind: "baked", character }
          : { kind: "layered", image: solidAvatarImage() };
      const bakedApplied = await applyAvatarLook(view, DEFAULT_AVATAR_LOOK, successLoad);
      expect(bakedApplied.fallback).toBe(false);
      expect(view.look).toEqual(DEFAULT_AVATAR_LOOK);
      view.step(0.1, 43, 0);
      expect(view.state).toMatchObject({ direction: "east", frame: 1, moving: true });

      // 分层素材也加载失败时抛错，视图保持切换前的外观。
      const failingLayered = async (): Promise<AvatarLookImages> => {
        throw new Error("分层素材缺失");
      };
      await expect(
        applyAvatarLook(view, FALLBACK_AVATAR_LOOK, failingLayered),
      ).rejects.toThrow("分层素材缺失");
      expect(view.look).toEqual(DEFAULT_AVATAR_LOOK);
    } finally {
      warn.mockRestore();
    }
  });
});
