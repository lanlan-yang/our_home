import { describe, expect, it } from "vitest";
import {
  BAKED_CHARACTER_DIRECTION_LABELS,
  velocityForDirection,
} from "../src/avatar-preview";
import {
  BAKED_CHARACTER_DIRECTIONS,
  bakedCharacterDirectionFromVelocity,
} from "../src/baked-character";

describe("baked character preview helpers", () => {
  it("labels all 8 directions with unique non-empty Chinese labels", () => {
    expect(Object.keys(BAKED_CHARACTER_DIRECTION_LABELS).sort()).toEqual(
      [...BAKED_CHARACTER_DIRECTIONS].sort(),
    );
    const labels = new Set<string>();
    for (const direction of BAKED_CHARACTER_DIRECTIONS) {
      const label = BAKED_CHARACTER_DIRECTION_LABELS[direction];
      expect(label.trim().length, direction).toBeGreaterThan(0);
      labels.add(label);
    }
    expect(labels.size).toBe(BAKED_CHARACTER_DIRECTIONS.length);
  });

  it("produces normalized velocity vectors matching each direction and exact speed", () => {
    const speed = 43;
    for (const direction of BAKED_CHARACTER_DIRECTIONS) {
      const { vx, vy } = velocityForDirection(direction, speed);
      expect(Math.hypot(vx, vy), direction).toBeCloseTo(speed, 10);
      expect(bakedCharacterDirectionFromVelocity(vx, vy), direction).toBe(direction);
    }
  });

  it("rejects non-positive or non-finite preview speeds", () => {
    for (const badSpeed of [0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => velocityForDirection("south", badSpeed)).toThrow(RangeError);
    }
  });
});
