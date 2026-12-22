import { describe, expect, it } from "vitest";
import { createCamera, type Camera2D } from "ply2d/scene";
import {
  NO_PAN_INPUT,
  cameraBoundsForMap,
  screenToWorld,
  stepCameraPan,
  worldToScreen,
  type TownPanInput,
} from "../src/camera";
import {
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  MAP_HEIGHT,
  MAP_WIDTH,
  PAN_SPEED_PX_PER_SEC,
  TOWN_SQUASH,
} from "../src/constants";

/** 一帧 60 fps 的秒数，平移测试统一按这个步长推进。 */
const FRAME_SECONDS = 1 / 60;

/** 造一台落在指定世界坐标、没有边界的相机，避免边界干扰换算断言。 */
function cameraAt(x: number, y: number): Camera2D {
  // 按小镇 squash 创建相机，确保纵向压缩与场景一致。
  const camera = createCamera({ squash: TOWN_SQUASH });
  // 直接指定世界坐标，绕开相机自带的边界夹紧。
  camera.x = x;
  camera.y = y;
  return camera;
}

/** 只按下指定方向的平移输入。 */
function panInput(directions: Partial<TownPanInput>): TownPanInput {
  // 以全松开输入为底，再覆盖测试需要的方向。
  return { ...NO_PAN_INPUT, ...directions };
}

/** 把一个固定世界点投影到画布上，用来观察相机平移带来的屏幕位移。 */
function probeOnCanvas(camera: Camera2D, probeX = 500, probeY = 300): { x: number; y: number } {
  // 固定世界点在屏幕上的坐标变化，就等于相机反向平移的位移。
  return worldToScreen(camera, probeX, probeY);
}

describe("world and screen conversion", () => {
  it("puts the camera centre at the middle of the logical canvas", () => {
    // 相机对准地图正中心时，世界中心应投影到逻辑画布中心。
    const camera = cameraAt(MAP_WIDTH / 2, MAP_HEIGHT / 2);

    const center = worldToScreen(camera, MAP_WIDTH / 2, MAP_HEIGHT / 2);
    expect(center.x).toBeCloseTo(LOGICAL_WIDTH / 2, 10);
    expect(center.y).toBeCloseTo(LOGICAL_HEIGHT / 2, 10);
  });

  it("compresses world y by squash when mapping to the canvas", () => {
    // 相机对准地图中心，再往右下各偏移 100 世界像素。
    const camera = cameraAt(MAP_WIDTH / 2, MAP_HEIGHT / 2);

    // 相机右下方各偏移 100 世界像素：横向 1:1，纵向要乘 squash。
    const point = worldToScreen(camera, MAP_WIDTH / 2 + 100, MAP_HEIGHT / 2 + 100);
    expect(point.x).toBeCloseTo(LOGICAL_WIDTH / 2 + 100, 10);
    expect(point.y).toBeCloseTo(LOGICAL_HEIGHT / 2 + 100 * TOWN_SQUASH, 10);
  });

  it("round-trips arbitrary canvas corners back to world coordinates", () => {
    // 故意选一个带小数的相机位置，覆盖四舍五入以外的浮点路径。
    const camera = cameraAt(410.5, 260.25);

    // 四角与中间任取一点，屏幕 → 世界 → 屏幕应回到原位。
    const probePoints: Array<[number, number]> = [
      [0, 0],
      [LOGICAL_WIDTH - 1, 0],
      [0, LOGICAL_HEIGHT - 1],
      [LOGICAL_WIDTH - 1, LOGICAL_HEIGHT - 1],
      [123.5, 77.25],
    ];
    for (const [sx, sy] of probePoints) {
      const world = screenToWorld(camera, sx, sy);
      const screen = worldToScreen(camera, world.x, world.y);
      expect(screen.x, `x 往返 ${sx},${sy}`).toBeCloseTo(sx, 8);
      expect(screen.y, `y 往返 ${sx},${sy}`).toBeCloseTo(sy, 8);
    }
  });

  it("maps the canvas top edge to the world row that squash puts there", () => {
    // 画布上边缘的屏幕中点对应哪个世界 y，应由视野半高除以 squash 决定。
    const camera = cameraAt(MAP_WIDTH / 2, MAP_HEIGHT / 2);

    const top = screenToWorld(camera, LOGICAL_WIDTH / 2, 0);
    expect(top.y).toBeCloseTo(MAP_HEIGHT / 2 - LOGICAL_HEIGHT / 2 / TOWN_SQUASH, 8);
  });
});

describe("camera bounds on the map", () => {
  it("keeps the whole canvas inside the map at both extremes", () => {
    // 边界由「视野正好贴住地图四边」反推得出。
    const bounds = cameraBoundsForMap();

    expect(bounds.minX).toBe(LOGICAL_WIDTH / 2);
    expect(bounds.maxX).toBe(MAP_WIDTH - LOGICAL_WIDTH / 2);
    expect(bounds.minY).toBeCloseTo(LOGICAL_HEIGHT / 2 / TOWN_SQUASH, 8);
    expect(bounds.maxY).toBeCloseTo(MAP_HEIGHT - LOGICAL_HEIGHT / 2 / TOWN_SQUASH, 8);

    // 用同一组边界建相机并先瞄准地图中心。
    const camera = createCamera({ squash: TOWN_SQUASH, bounds });
    camera.snap(MAP_WIDTH / 2, MAP_HEIGHT / 2);

    // 卡到左下极端：画布左边缘与下边缘正好贴住地图边界，不会露出地图外。
    camera.snap(bounds.minX, bounds.maxY);
    const bottomLeft = worldToScreen(camera, 0, MAP_HEIGHT);
    expect(bottomLeft.x).toBeCloseTo(0, 8);
    expect(bottomLeft.y).toBeCloseTo(LOGICAL_HEIGHT, 8);

    // 卡到右上极端：画布右边缘与上边缘同样贴住地图边界。
    camera.snap(bounds.maxX, bounds.minY);
    const topRight = worldToScreen(camera, MAP_WIDTH, 0);
    expect(topRight.x).toBeCloseTo(LOGICAL_WIDTH, 8);
    expect(topRight.y).toBeCloseTo(0, 8);
  });

  it("centres the camera when the map is smaller than the canvas", () => {
    // 地图比视野还小时没有可平移的余量，上下界重合在地图中心。
    const bounds = cameraBoundsForMap(100, 100);

    expect(bounds.minX).toBe(50);
    expect(bounds.maxX).toBe(50);
    expect(bounds.minY).toBe(50);
    expect(bounds.maxY).toBe(50);
  });
});

describe("WASD camera pan", () => {
  it("pans about 90 logical pixels per second once up to speed", () => {
    // 用无边界相机单独观察速度曲线，不让地图边界截断位移。
    const camera = cameraAt(MAP_WIDTH / 2, MAP_HEIGHT / 2);
    const input = panInput({ right: true });

    // 先按住 2 秒让阻尼把速度推到稳态，再测接下来 1 秒的屏幕位移。
    for (let frame = 0; frame < 120; frame++) stepCameraPan(camera, input, FRAME_SECONDS);
    const before = probeOnCanvas(camera);
    for (let frame = 0; frame < 60; frame++) stepCameraPan(camera, input, FRAME_SECONDS);
    const after = probeOnCanvas(camera);

    const speed = Math.hypot(after.x - before.x, after.y - before.y);
    expect(speed).toBeGreaterThan(PAN_SPEED_PX_PER_SEC - 1);
    expect(speed).toBeLessThan(PAN_SPEED_PX_PER_SEC + 1);
  });

  it("keeps diagonal speed at the same 90 px/s instead of adding both axes", () => {
    // 斜向同时按右与下，两个方向在屏幕空间先归一化再换算。
    const camera = cameraAt(MAP_WIDTH / 2, MAP_HEIGHT / 2);
    const input = panInput({ right: true, down: true });

    for (let frame = 0; frame < 120; frame++) stepCameraPan(camera, input, FRAME_SECONDS);
    const before = probeOnCanvas(camera);
    for (let frame = 0; frame < 60; frame++) stepCameraPan(camera, input, FRAME_SECONDS);
    const after = probeOnCanvas(camera);

    const speed = Math.hypot(after.x - before.x, after.y - before.y);
    expect(speed).toBeGreaterThan(PAN_SPEED_PX_PER_SEC - 1);
    expect(speed).toBeLessThan(PAN_SPEED_PX_PER_SEC + 1);
    // 两轴各按满速叠加会到约 127 px/s，这里必须明显低于它。
    expect(speed).toBeLessThan(PAN_SPEED_PX_PER_SEC * 1.1);
  });

  it("ramps up on press and glides to a stop after release", () => {
    const camera = cameraAt(MAP_WIDTH / 2, MAP_HEIGHT / 2);
    const startX = camera.x;

    // 第一帧只走满速位移的一小部分，说明起步有阻尼而不是瞬间满速。
    stepCameraPan(camera, panInput({ right: true }), FRAME_SECONDS);
    const firstStep = camera.x - startX;
    expect(firstStep).toBeGreaterThan(0);
    expect(firstStep).toBeLessThan((PAN_SPEED_PX_PER_SEC * FRAME_SECONDS) / 2);

    // 按住两秒达到稳态后松手。
    for (let frame = 0; frame < 120; frame++) stepCameraPan(camera, panInput({ right: true }), FRAME_SECONDS);
    const releaseX = camera.x;

    // 松手后速度不会立刻归零，还会往前滑一点。
    stepCameraPan(camera, NO_PAN_INPUT, FRAME_SECONDS);
    expect(camera.x).toBeGreaterThan(releaseX);
    expect(camera.vx).toBeLessThan(PAN_SPEED_PX_PER_SEC);

    // 再等两秒应基本停稳，位移与速度都趋近于零。
    for (let frame = 0; frame < 120; frame++) stepCameraPan(camera, NO_PAN_INPUT, FRAME_SECONDS);
    const restedX = camera.x;
    stepCameraPan(camera, NO_PAN_INPUT, FRAME_SECONDS);
    expect(Math.abs(camera.x - restedX)).toBeLessThan(0.01);
    expect(Math.abs(camera.vx)).toBeLessThan(0.01);
  });
});

describe("panning inside the map bounds", () => {
  it("never leaves the map and parks exactly on the clamped edge", () => {
    // 真正带边界的相机，从地图中心一直往右上推 30 秒。
    const bounds = cameraBoundsForMap();
    const camera = createCamera({ squash: TOWN_SQUASH, bounds });
    camera.snap(MAP_WIDTH / 2, MAP_HEIGHT / 2);
    const input = panInput({ right: true, up: true });

    // 每一帧都不能越过边界。
    for (let frame = 0; frame < 60 * 30; frame++) {
      stepCameraPan(camera, input, FRAME_SECONDS);
      expect(camera.x).toBeLessThanOrEqual(bounds.maxX + 1e-9);
      expect(camera.y).toBeGreaterThanOrEqual(bounds.minY - 1e-9);
    }

    // 推满后应正好停在右上边界，而不是停在边界附近。
    expect(camera.x).toBeCloseTo(bounds.maxX, 6);
    expect(camera.y).toBeCloseTo(bounds.minY, 6);
  });
});
