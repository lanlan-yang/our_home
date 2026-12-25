import { createHash } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { RgbaImage } from "ply2d";
import { decodePng } from "ply2d/importers/png";
import { beforeAll, describe, expect, it } from "vitest";
import {
  BAKED_CHARACTER_DIRECTIONS,
  bakedCharacterCellRect,
  bakedCharacterDirectionFromVelocity,
  createBakedCharacter,
  createBakedCharacterAnimator,
  extractBakedCharacterFrame,
  parseBakedCharacterManifest,
  type BakedCharacter,
} from "../src/baked-character";

/** 入库的低模骨架化身素材目录。 */
const CHARACTER_DIR = fileURLToPath(
  new URL("../assets/characters/lowpoly-gardener-01/", import.meta.url),
);

let rawManifest: unknown;
let character: BakedCharacter;

beforeAll(async () => {
  rawManifest = JSON.parse(await readFile(join(CHARACTER_DIR, "character.json"), "utf8")) as unknown;
  const atlas = await decodePng(new Uint8Array(await readFile(join(CHARACTER_DIR, "atlas.png"))));
  character = createBakedCharacter(rawManifest, atlas);
});

/** 复制一份清单对象，方便每个用例只改坏一个字段。 */
function cloneManifest(): Record<string, unknown> {
  return structuredClone(rawManifest) as Record<string, unknown>;
}

describe("baked character manifest and atlas", () => {
  it("parses lowpoly-gardener-01 character.json with its baked parameters", () => {
    const { manifest, atlas } = character;

    expect(manifest.id).toBe("lowpoly-gardener-01");
    expect(manifest.cell).toEqual({ w: 48, h: 64 });
    expect(manifest.anchor).toEqual({ x: 24, y: 54.35 });
    expect(manifest.grid).toEqual({ columns: 8, rows: 8 });
    expect(manifest.directions).toEqual([
      "south",
      "south-east",
      "east",
      "north-east",
      "north",
      "north-west",
      "west",
      "south-west",
    ]);
    expect(manifest.frames).toBe(8);
    expect(manifest.fps).toBe(11);
    expect(manifest.speedPxPerSec).toBe(43);
    // 384×512 = 8 列 × 8 行 × 48×64 cell。
    expect(atlas.width).toBe(384);
    expect(atlas.height).toBe(512);
  });

  it("rejects an atlas whose size does not match the manifest grid", () => {
    const atlas = character.atlas;
    const smaller: RgbaImage = {
      width: atlas.width - 1,
      height: atlas.height,
      data: new Uint8ClampedArray((atlas.width - 1) * atlas.height * 4),
    };
    expect(() => createBakedCharacter(rawManifest, smaller)).toThrow(RangeError);
    expect(() => createBakedCharacter(rawManifest, smaller)).toThrow(/384x512/);
  });

  it("rejects manifests with inconsistent grid, frames, directions, fps or anchor", () => {
    // 网格行数与方向数不一致。
    const badRows = cloneManifest();
    (badRows.grid as { rows: number }).rows = 7;
    expect(() => parseBakedCharacterManifest(badRows)).toThrow(RangeError);

    // 列数与帧数不一致。
    const badColumns = cloneManifest();
    (badColumns.grid as { columns: number }).columns = 7;
    expect(() => parseBakedCharacterManifest(badColumns)).toThrow(RangeError);

    // 方向少一个。
    const missingDirection = cloneManifest();
    (missingDirection.directions as string[]).pop();
    expect(() => parseBakedCharacterManifest(missingDirection)).toThrow(RangeError);

    // fps 必须大于 0。
    const badFps = cloneManifest();
    badFps.fps = 0;
    expect(() => parseBakedCharacterManifest(badFps)).toThrow(RangeError);

    // 锚点必须落在单帧画布内。
    const badAnchor = cloneManifest();
    (badAnchor.anchor as { y: number }).y = 64.5;
    expect(() => parseBakedCharacterManifest(badAnchor)).toThrow(RangeError);
  });

  it("maps directions and frames to atlas cells and extracts frames pixel-for-pixel", () => {
    const manifest = character.manifest;
    expect(bakedCharacterCellRect(manifest, "south", 0)).toEqual({ x: 0, y: 0, w: 48, h: 64 });
    // north-west 是第 6 行（索引 5），第 8 帧（索引 7）落在最右一格。
    expect(bakedCharacterCellRect(manifest, "north-west", 7)).toEqual({
      x: 336,
      y: 320,
      w: 48,
      h: 64,
    });
    expect(() => bakedCharacterCellRect(manifest, "south", 8)).toThrow(RangeError);

    const frame = extractBakedCharacterFrame(character.atlas, manifest, "south", 0);
    expect(frame.width).toBe(48);
    expect(frame.height).toBe(64);
    // 第 1 帧朝南的不透明范围（相对单帧左上角）是入库规格的已知值。
    let opaque = 0;
    let minX = 48;
    let maxX = -1;
    let minY = 64;
    let maxY = -1;
    for (let y = 0; y < frame.height; y++) {
      for (let x = 0; x < frame.width; x++) {
        const alpha = frame.data[(y * frame.width + x) * 4 + 3] ?? 0;
        if (alpha === 0) continue;
        opaque++;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
    expect(opaque).toBe(706);
    expect([minX, minY, maxX, maxY]).toEqual([14, 8, 33, 58]);
    // 切出的像素必须与图集左上角那一格逐像素一致。
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 48; x++) {
        const source = (y * character.atlas.width + x) * 4;
        const target = (y * 48 + x) * 4;
        expect(frame.data[target]).toBe(character.atlas.data[source]);
        expect(frame.data[target + 3]).toBe(character.atlas.data[source + 3]);
      }
    }
  });
});

describe("baked character direction selection", () => {
  it("maps eight axis and diagonal velocities to the matching direction rows", () => {
    const cases: Array<[number, number, string]> = [
      [0, 1, "south"],
      [1, 1, "south-east"],
      [1, 0, "east"],
      [1, -1, "north-east"],
      [0, -1, "north"],
      [-1, -1, "north-west"],
      [-1, 0, "west"],
      [-1, 1, "south-west"],
    ];
    for (const [vx, vy, expected] of cases) {
      expect(bakedCharacterDirectionFromVelocity(vx, vy), `(${vx}, ${vy})`).toBe(expected);
      // 放大、缩小不改方向，斜向保持斜向。
      expect(bakedCharacterDirectionFromVelocity(vx * 43, vy * 43)).toBe(expected);
    }
    expect(bakedCharacterDirectionFromVelocity(12, -40)).toBe("north");
    expect(bakedCharacterDirectionFromVelocity(30, 30)).toBe("south-east");
    expect(bakedCharacterDirectionFromVelocity(-30, 30)).toBe("south-west");
  });

  it("returns undefined for a zero velocity", () => {
    expect(bakedCharacterDirectionFromVelocity(0, 0)).toBeUndefined();
  });
});

describe("baked character walk animator", () => {
  it("advances columns at 11 fps when ground speed is 43 px/s and loops after 8 frames", () => {
    const animator = createBakedCharacterAnimator(character.manifest);
    expect(animator.state).toEqual({
      direction: "south",
      frame: 0,
      moving: false,
      playbackRate: 0,
    });

    // 0.05 秒 × 11 帧/秒 = 0.55 帧：还没跨过第 1 帧，但已经进入移动状态。
    animator.step(0.05, 0, 43);
    expect(animator.state.frame).toBe(0);
    expect(animator.state.moving).toBe(true);
    expect(animator.state.direction).toBe("south");
    expect(animator.state.playbackRate).toBeCloseTo(1, 10);

    // 累计 0.1 秒 = 1.1 帧 → 第 2 帧（列索引 1）。
    animator.step(0.05, 0, 43);
    expect(animator.state.frame).toBe(1);

    // 再走 0.65 秒累计 0.75 秒 = 8.25 帧：绕回一轮后落在第 1 帧（列索引 0）。
    for (let i = 0; i < 13; i++) animator.step(0.05, 0, 43);
    expect(animator.state.frame).toBe(0);
    expect(animator.state.moving).toBe(true);
  });

  it("scales playback rate with ground speed so distance per cycle matches the baked stride", () => {
    // 清单规定 43px/s 配 11fps、8 帧一圈：一轮的步幅 = 43 × 8 / 11 像素。
    const stridePerCycle = (43 * 8) / 11;
    const animator = createBakedCharacterAnimator(character.manifest);

    // 小镇现有平移速度 90px/s：按 90/43 倍率调帧率，不重烘也能保持脚底不滑步。
    animator.step(0.5, 90, 0);
    expect(animator.state.direction).toBe("east");
    expect(animator.state.playbackRate).toBeCloseTo(90 / 43, 10);
    // 0.5 秒 × 11fps × (90/43) = 11.512 帧，绕一圈后落在第 4 帧（列索引 3）。
    expect(animator.state.frame).toBe(3);

    const frameSeconds = 1 / (11 * (90 / 43));
    const cycleSeconds = frameSeconds * 8;
    expect(90 * cycleSeconds).toBeCloseTo(stridePerCycle, 10);

    // 速度正好 43px/s 时一轮 8 帧同样对应这段步幅。
    expect(43 * ((8 / 11) * 1)).toBeCloseTo(stridePerCycle, 10);
  });

  it("picks diagonal rows and resets to frame 1 on stop while keeping facing", () => {
    const animator = createBakedCharacterAnimator(character.manifest);
    const diagonal = 43 / Math.SQRT2;
    animator.step(0.1, diagonal, diagonal);
    expect(animator.state.direction).toBe("south-east");
    expect(animator.state.moving).toBe(true);
    expect(animator.state.playbackRate).toBeCloseTo(1, 10);

    // 地面速度归零：朝向保持，帧列与相位回到第 1 帧。
    animator.step(0.2, 0, 0);
    expect(animator.state).toEqual({
      direction: "south-east",
      frame: 0,
      moving: false,
      playbackRate: 0,
    });

    // 重新起步从第 1 帧重新累计，0.02 秒只有 0.22 帧，仍在第 1 帧。
    animator.step(0.02, 43, 0);
    expect(animator.state.direction).toBe("east");
    expect(animator.state.frame).toBe(0);
    expect(animator.state.moving).toBe(true);
  });

  it("treats residual speeds below the stop threshold as stopped and rejects bad inputs", () => {
    const animator = createBakedCharacterAnimator(character.manifest);
    animator.step(0.3, 0, 43);
    expect(animator.state.frame).toBeGreaterThan(0);
    animator.step(0.05, 0.001, 0);
    expect(animator.state.frame).toBe(0);
    expect(animator.state.moving).toBe(false);
    expect(() => animator.step(-0.1, 0, 43)).toThrow(RangeError);
    expect(() => animator.step(0.1, Number.NaN, 0)).toThrow(RangeError);
  });

  it("starts from the requested initial direction", () => {
    const animator = createBakedCharacterAnimator(character.manifest, "north");
    expect(animator.state.direction).toBe("north");
    expect(animator.state.frame).toBe(0);
    expect(BAKED_CHARACTER_DIRECTIONS).toContain(animator.state.direction);
  });
});

const CHARACTERS_ROOT = fileURLToPath(new URL("../assets/characters/", import.meta.url));
const CATALOG_IDS = [
  "lowpoly-gardener-01",
  "lowpoly-hiker-01",
  "lowpoly-fisher-01",
  "lowpoly-painter-01",
  "lowpoly-baker-01",
] as const;

describe("baked character catalog (#46)", () => {
  it("ships 5 complete, valid, and spec-aligned character directories", async () => {
    for (const id of CATALOG_IDS) {
      const dir = join(CHARACTERS_ROOT, id);
      await access(join(dir, "source", "spec.py"));
      const rawText = await readFile(join(dir, "character.json"), "utf8");
      const raw = JSON.parse(rawText) as Record<string, unknown>;
      const atlasBytes = await readFile(join(dir, "atlas.png"));
      const atlas = await decodePng(new Uint8Array(atlasBytes));
      const parsed = createBakedCharacter(raw, atlas);
      const { manifest } = parsed;

      expect(manifest.id, id).toBe(id);
      expect(manifest.cell, id).toEqual({ w: 48, h: 64 });
      expect(manifest.anchor, id).toEqual({ x: 24, y: 54.35 });
      expect(manifest.grid, id).toEqual({ columns: 8, rows: 8 });
      expect(manifest.directions, id).toEqual(BAKED_CHARACTER_DIRECTIONS);
      expect(manifest.frames, id).toBe(8);
      expect(manifest.fps, id).toBe(11);
      expect(manifest.speedPxPerSec, id).toBe(43);
      expect(atlas.width, id).toBe(384);
      expect(atlas.height, id).toBe(512);

      expect(raw.outlineColor, id).toEqual([58, 32, 20]);
      expect(raw.source, id).toBe("source/spec.py");
      expect(raw.boneCount, id).toBe(11);
      expect(Number.isInteger(raw.partCount) && (raw.partCount as number) > 0, id).toBe(true);
    }
  });

  it("keeps all 64 frames per character inside the cell border and in scale", async () => {
    for (const id of CATALOG_IDS) {
      const dir = join(CHARACTERS_ROOT, id);
      const raw = JSON.parse(await readFile(join(dir, "character.json"), "utf8")) as unknown;
      const atlas = await decodePng(new Uint8Array(await readFile(join(dir, "atlas.png"))));
      const { manifest } = createBakedCharacter(raw, atlas);

      for (const direction of manifest.directions) {
        for (let frameIndex = 0; frameIndex < manifest.frames; frameIndex++) {
          const frame = extractBakedCharacterFrame(atlas, manifest, direction, frameIndex);
          let opaque = 0;
          let minX = frame.width;
          let maxX = -1;
          let minY = frame.height;
          let maxY = -1;
          for (let y = 0; y < frame.height; y++) {
            for (let x = 0; x < frame.width; x++) {
              const alpha = frame.data[(y * frame.width + x) * 4 + 3] ?? 0;
              if (alpha === 0) continue;
              opaque++;
              minX = Math.min(minX, x);
              maxX = Math.max(maxX, x);
              minY = Math.min(minY, y);
              maxY = Math.max(maxY, y);
            }
          }
          const label = `${id} ${direction}#${frameIndex + 1}`;
          expect(opaque, label).toBeGreaterThanOrEqual(450);
          expect(opaque, label).toBeLessThanOrEqual(1400);
          expect(minX, label).toBeGreaterThanOrEqual(1);
          expect(maxX, label).toBeLessThanOrEqual(46);
          expect(minY, label).toBeGreaterThanOrEqual(1);
          expect(maxY, label).toBeLessThanOrEqual(62);
        }
      }
    }
  });

  it("stores pairwise distinct atlases for all 5 characters", async () => {
    const hashes = new Set<string>();
    for (const id of CATALOG_IDS) {
      const atlasBytes = await readFile(join(CHARACTERS_ROOT, id, "atlas.png"));
      hashes.add(createHash("sha256").update(atlasBytes).digest("hex"));
    }
    expect(hashes.size).toBe(CATALOG_IDS.length);
  });
});
