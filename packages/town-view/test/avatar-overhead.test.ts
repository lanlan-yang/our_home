import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BAKED_CHARACTER_IDS } from "@our-town/protocol";
import { packRgba, type RgbaImage } from "ply2d";
import { decodePng } from "ply2d/importers/png";
import { createScene } from "ply2d/scene";
import { beforeAll, describe, expect, it } from "vitest";
import {
  AVATAR_BUBBLE_CLEARANCE,
  AVATAR_NAME_CLEARANCE,
  AVATAR_RENDER_SCALE,
  computeAvatarOverheadLayout,
  findAvatarFrameTopRow,
} from "../src/avatar-overhead";
import { avatarLookForId } from "../src/avatar-look";
import { createAvatarView } from "../src/avatar-runtime";
import {
  createBakedCharacter,
  type BakedCharacter,
  type BakedCharacterDirection,
} from "../src/baked-character";
import { TOWN_SQUASH } from "../src/constants";

const CHARACTERS_ROOT = fileURLToPath(new URL("../assets/characters/", import.meta.url));
const BACKGROUND = packRgba(1, 2, 3);

const characters = new Map<string, BakedCharacter>();

beforeAll(async () => {
  await Promise.all(
    BAKED_CHARACTER_IDS.map(async (id) => {
      const dir = join(CHARACTERS_ROOT, id);
      const raw = JSON.parse(await readFile(join(dir, "character.json"), "utf8")) as unknown;
      const atlas = await decodePng(new Uint8Array(await readFile(join(dir, "atlas.png"))));
      characters.set(id, createBakedCharacter(raw, atlas));
    }),
  );
});

function renderedMinY(
  character: BakedCharacter,
  direction: BakedCharacterDirection,
  frame: number,
  standingY: number,
  scale: number,
): number {
  const scene = createScene(320, 180, {
    background: BACKGROUND,
    squash: TOWN_SQUASH,
    outline: false,
    shadows: false,
  });
  scene.camera.snap(960, standingY);
  const view = createAvatarView(
    scene,
    avatarLookForId(character.manifest.id as (typeof BAKED_CHARACTER_IDS)[number]),
    { kind: "baked", character },
    { id: "probe", x: 960, y: standingY, scale },
  );
  // 推到目标朝向与目标帧：先步进 0 秒设方向，再按精确帧号推进相位。
  const velocities: Record<BakedCharacterDirection, [number, number]> = {
    south: [0, 43],
    "south-east": [43 / Math.SQRT2, 43 / Math.SQRT2],
    east: [43, 0],
    "north-east": [43 / Math.SQRT2, -43 / Math.SQRT2],
    north: [0, -43],
    "north-west": [-43 / Math.SQRT2, -43 / Math.SQRT2],
    west: [-43, 0],
    "south-west": [-43 / Math.SQRT2, 43 / Math.SQRT2],
  };
  const [vx, vy] = velocities[direction];
  const worldVy = vy / TOWN_SQUASH;
  const dt = frame === 0 ? 0 : (frame + 0.5) / character.manifest.fps;
  view.step(dt, vx, worldVy);
  expect(view.state.direction).toBe(direction);
  expect(view.state.frame).toBe(frame);

  scene.render();
  for (let y = 0; y < scene.stage.ah; y++) {
    for (let x = 0; x < scene.stage.aw; x++) {
      if (scene.stage.buf32[y * scene.stage.aw + x] !== BACKGROUND) return y;
    }
  }
  throw new Error("rendered frame is empty");
}

describe("baked avatar overhead layout", () => {
  it("matches the actual rendered top pixel across all 5 characters × 8 directions × 8 frames", () => {
    const standingY = 125;
    const nameHeightPx = 10;
    const screenStandingY = 90;

    for (const scale of [AVATAR_RENDER_SCALE, 1]) {
      for (const id of BAKED_CHARACTER_IDS) {
        const character = characters.get(id)!;
        for (const direction of character.manifest.directions) {
          for (let frame = 0; frame < character.manifest.frames; frame++) {
            const label = `${id} ${direction}#${frame} @${scale}`;
            const actualMinY = renderedMinY(character, direction, frame, standingY, scale);
            const layout = computeAvatarOverheadLayout({
              character,
              direction,
              frame,
              standingY: screenStandingY,
              nameHeightPx,
              scale,
            });

            expect(layout.headTopY, label).toBe(actualMinY);
            expect(layout.nameBottomY, label).toBeLessThan(layout.headTopY);
            expect(layout.headTopY - layout.nameBottomY - 1, label).toBe(AVATAR_NAME_CLEARANCE);

            const nameTopY = layout.nameBottomY - nameHeightPx + 1;
            expect(layout.bubbleBottomY, label).toBeLessThan(nameTopY);
            expect(nameTopY - layout.bubbleBottomY - 1, label).toBe(AVATAR_BUBBLE_CLEARANCE);
          }
        }
      }
    }
  });

  it("places overhead anchors higher for characters with taller headwear", () => {
    const gardener = characters.get("lowpoly-gardener-01")!;
    const baker = characters.get("lowpoly-baker-01")!;
    const gardenerLayout = computeAvatarOverheadLayout({
      character: gardener,
      direction: "south",
      frame: 0,
      standingY: 90,
      nameHeightPx: 10,
      scale: 1,
    });
    const bakerLayout = computeAvatarOverheadLayout({
      character: baker,
      direction: "south",
      frame: 0,
      standingY: 90,
      nameHeightPx: 10,
      scale: 1,
    });

    // 烘焙师高帽顶行比园丁草帽更高（屏幕 y 更小）或至少不低于实际最高像素。
    expect(bakerLayout.headTopY).not.toBe(gardenerLayout.headTopY);
    const higherTop = Math.min(bakerLayout.headTopY, gardenerLayout.headTopY);
    expect(Math.min(bakerLayout.nameBottomY, gardenerLayout.nameBottomY)).toBe(
      higherTop - AVATAR_NAME_CLEARANCE - 1,
    );
  });

  it("rejects empty frames and invalid scale or name height inputs", () => {
    const empty: RgbaImage = { width: 4, height: 4, data: new Uint8ClampedArray(4 * 4 * 4) };
    expect(() => findAvatarFrameTopRow(empty)).toThrow(RangeError);

    const gardener = characters.get("lowpoly-gardener-01")!;
    for (const badScale of [0, -1, Number.NaN]) {
      expect(() =>
        computeAvatarOverheadLayout({
          character: gardener,
          direction: "south",
          frame: 0,
          standingY: 90,
          nameHeightPx: 10,
          scale: badScale,
        }),
      ).toThrow(RangeError);
    }
    for (const badHeight of [0, -5, Number.NaN]) {
      expect(() =>
        computeAvatarOverheadLayout({
          character: gardener,
          direction: "south",
          frame: 0,
          standingY: 90,
          nameHeightPx: badHeight,
        }),
      ).toThrow(RangeError);
    }
  });
});
