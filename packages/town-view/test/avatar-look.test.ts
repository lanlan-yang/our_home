import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { packRgba } from "ply2d";
import { decodePng } from "ply2d/importers/png";
import { createScene } from "ply2d/scene";
import { BAKED_CHARACTER_IDS as PROTOCOL_BAKED_CHARACTER_IDS } from "@our-town/protocol";
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAvatarLook,
  BAKED_CHARACTER_RESOURCES,
  loadAvatarLookImages,
} from "../src/avatar-loader";
import {
  avatarLookForId,
  BAKED_CHARACTER_CATALOG,
  BAKED_CHARACTER_IDS,
  DEFAULT_AVATAR_LOOK,
  isAvatarLook,
  isBakedCharacterId,
  parseAvatarLook,
  parseBakedCharacterId,
  type AvatarLook,
} from "../src/avatar-look";
import { createAvatarView, type AvatarLookImages } from "../src/avatar-runtime";
import {
  createBakedCharacter,
  parseBakedCharacterManifest,
  type BakedCharacter,
} from "../src/baked-character";

/** 入库的骨架化身素材目录根。 */
const CHARACTERS_ROOT = fileURLToPath(new URL("../assets/characters/", import.meta.url));

async function loadCharacterFromDisk(id: string): Promise<BakedCharacter> {
  const dir = join(CHARACTERS_ROOT, id);
  const rawManifest = JSON.parse(await readFile(join(dir, "character.json"), "utf8")) as unknown;
  const atlas = await decodePng(new Uint8Array(await readFile(join(dir, "atlas.png"))));
  return createBakedCharacter(rawManifest, atlas);
}

let gardener: BakedCharacter;
let baker: BakedCharacter;

beforeAll(async () => {
  [gardener, baker] = await Promise.all([
    loadCharacterFromDisk("lowpoly-gardener-01"),
    loadCharacterFromDisk("lowpoly-baker-01"),
  ]);
});

describe("baked avatar catalog and look parsing", () => {
  it("exposes all 5 baked characters matching protocol ids with unique Chinese labels", () => {
    expect(BAKED_CHARACTER_IDS).toEqual(PROTOCOL_BAKED_CHARACTER_IDS);
    expect(BAKED_CHARACTER_CATALOG).toHaveLength(5);
    expect(BAKED_CHARACTER_CATALOG.map((item) => item.id)).toEqual([...PROTOCOL_BAKED_CHARACTER_IDS]);

    const labels = new Set(BAKED_CHARACTER_CATALOG.map((item) => item.label));
    expect(labels.size).toBe(5);
    for (const item of BAKED_CHARACTER_CATALOG) {
      expect(item.label.trim().length).toBeGreaterThan(0);
    }
  });

  it("accepts all 5 baked avatar looks and rejects layered looks, unknown ids, and extra fields", () => {
    for (const id of BAKED_CHARACTER_IDS) {
      const look = avatarLookForId(id);
      expect(parseBakedCharacterId(id)).toBe(id);
      expect(isBakedCharacterId(id)).toBe(true);
      expect(parseAvatarLook(look)).toEqual({ kind: "baked", characterId: id });
      expect(isAvatarLook(look)).toBe(true);
    }

    expect(DEFAULT_AVATAR_LOOK).toEqual({
      kind: "baked",
      characterId: "lowpoly-gardener-01",
    });

    const badLooks: unknown[] = [
      null,
      [],
      "lowpoly-gardener-01",
      { kind: "baked", characterId: "ghost-01" },
      { kind: "layered", selection: {} },
      { kind: "ghost" },
      { kind: "baked", characterId: "lowpoly-gardener-01", speed: 999 },
      { kind: "baked", characterId: "lowpoly-gardener-01", radius: 20 },
      { kind: "baked", characterId: "lowpoly-gardener-01", abilities: ["fly"] },
    ];
    for (const bad of badLooks) {
      expect(() => parseAvatarLook(bad), JSON.stringify(bad)).toThrow(RangeError);
      expect(isAvatarLook(bad), JSON.stringify(bad)).toBe(false);
    }

    expect(isBakedCharacterId("lowpoly-gardener-02")).toBe(false);
    expect(isBakedCharacterId(42)).toBe(false);
    expect(() => parseBakedCharacterId("ghost-01")).toThrow(RangeError);
    expect(() => parseAvatarLook({ kind: "baked", characterId: "ghost-01" })).toThrow(
      /未知的骨架化身 id/,
    );
    expect(() => parseAvatarLook({ kind: "layered", selection: {} })).toThrow(/未知的化身外观类型/);
  });

  it("registers browser resources for all 5 baked characters with matching manifests", () => {
    for (const id of BAKED_CHARACTER_IDS) {
      const resource = BAKED_CHARACTER_RESOURCES[id];
      expect(resource, id).toBeDefined();
      expect(typeof resource.atlasUrl, id).toBe("string");
      expect(resource.atlasUrl.length, id).toBeGreaterThan(0);

      const manifest = parseBakedCharacterManifest(resource.manifest);
      expect(manifest.id, id).toBe(id);
      expect(manifest.cell, id).toEqual({ w: 48, h: 64 });
      expect(manifest.anchor, id).toEqual({ x: 24, y: 54.35 });
      expect(manifest.frames, id).toBe(8);
      expect(manifest.fps, id).toBe(11);
      expect(manifest.speedPxPerSec, id).toBe(43);
    }
  });
});

describe("baked avatar look switch entry", () => {
  it("switches between baked characters in-place and propagates load errors without layered fallback", async () => {
    const scene = createScene(160, 120, { background: packRgba(1, 2, 3), squash: 0.97 });
    const view = createAvatarView(
      scene,
      DEFAULT_AVATAR_LOOK,
      { kind: "baked", character: gardener },
      { id: "me", x: 80, y: 60 },
    );

    const bakerLook = avatarLookForId("lowpoly-baker-01");
    const successLoad = async (requested: AvatarLook): Promise<AvatarLookImages> => ({
      kind: "baked",
      character: requested.characterId === "lowpoly-baker-01" ? baker : gardener,
    });

    const applied = await applyAvatarLook(view, bakerLook, successLoad);
    expect(applied).toEqual(bakerLook);
    expect(view.look).toEqual(bakerLook);
    expect(view.entity.x).toBe(80);
    expect(view.entity.y).toBe(60);
    expect(scene.get("me")).toBe(view.entity);

    view.step(0.1, 43, 0);
    expect(view.state).toMatchObject({ direction: "east", frame: 1, moving: true });

    // 骨架素材加载失败时直接抛错，不再回退到已退役的分层化身，原视图保持不变。
    const failingLoad = async (): Promise<AvatarLookImages> => {
      throw new Error("模拟 atlas 404");
    };
    await expect(applyAvatarLook(view, DEFAULT_AVATAR_LOOK, failingLoad)).rejects.toThrow(
      "模拟 atlas 404",
    );
    expect(view.look).toEqual(bakerLook);
    expect(view.state).toMatchObject({ direction: "east", frame: 1, moving: true });

    // 传入非骨架外观在加载入口直接被拒绝。
    await expect(
      loadAvatarLookImages({ kind: "layered", selection: {} } as unknown as AvatarLook),
    ).rejects.toThrow(RangeError);
  });
});
