import type { Camera2D, CameraBounds } from "ply2d/scene";
import {
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  MAP_HEIGHT,
  MAP_WIDTH,
  PAN_DAMPING_SECONDS,
  PAN_SPEED_PX_PER_SEC,
  TOWN_SQUASH,
} from "./constants";

/** WASD 平移输入：四个方向的按键按下状态，由入口页面维护并在窗口失焦时清空。 */
export interface TownPanInput {
  /** 是否按住向左（A / ←）。 */
  left: boolean;
  /** 是否按住向右（D / →）。 */
  right: boolean;
  /** 是否按住向上（W / ↑）。 */
  up: boolean;
  /** 是否按住向下（S / ↓）。 */
  down: boolean;
}

/** 四个方向都没按下的输入，松手后用它把目标速度归零。 */
export const NO_PAN_INPUT: TownPanInput = { left: false, right: false, up: false, down: false };

/**
 * 世界坐标 → 逻辑画布坐标（屏幕像素）。横向 1:1，纵向按 squash 压缩；
 * 与 ply2d `camera.project` 完全一致，这里只是把用不到的 z 与 depth 收掉。
 */
export function worldToScreen(
  camera: Camera2D,
  worldX: number,
  worldY: number,
): { x: number; y: number } {
  // 把 wz 固定为 0：地面与精灵站位点都在世界平面上，没有高度偏移。
  const projected = camera.project(worldX, worldY, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
  return { x: projected.x, y: projected.y };
}

/** 逻辑画布坐标（屏幕像素）→ 世界坐标，是 `worldToScreen` 的逆运算。 */
export function screenToWorld(
  camera: Camera2D,
  screenX: number,
  screenY: number,
): { x: number; y: number } {
  // unproject 返回 [worldX, worldY]，这里整理成具名对象方便调用方读取。
  const [worldX, worldY] = camera.unproject(screenX, screenY, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
  return { x: worldX, y: worldY };
}

/**
 * 算出让整块画布始终落在地图内的相机边界：相机落在边界上时，
 * 画布边缘正好贴住地图边缘，不会露出地图外的空白。
 * 地图比画布还小时没有可平移的余量，直接把相机固定在中心。
 */
export function cameraBoundsForMap(
  mapWidth = MAP_WIDTH,
  mapHeight = MAP_HEIGHT,
  viewWidth = LOGICAL_WIDTH,
  viewHeight = LOGICAL_HEIGHT,
): CameraBounds {
  // 横向视野就是逻辑画布宽度；纵向视野要把屏幕高度除以 squash 换成世界单位。
  const horizontal = axisBounds(viewWidth, mapWidth);
  const vertical = axisBounds(viewHeight / TOWN_SQUASH, mapHeight);
  return { minX: horizontal.min, maxX: horizontal.max, minY: vertical.min, maxY: vertical.max };
}

/** 单轴边界：视野（世界单位）与地图同轴比较，地图不够大时 min 与 max 重合在地图中心。 */
function axisBounds(viewSpan: number, mapSpan: number): { min: number; max: number } {
  // 地图不比视野大时，相机只能固定在地图正中（也就是视野中心）。
  if (mapSpan <= viewSpan) return { min: mapSpan / 2, max: mapSpan / 2 };
  // 相机最少停在视野半宽处，最多停在地图边缘减去视野半宽处。
  return { min: viewSpan / 2, max: mapSpan - viewSpan / 2 };
}

/**
 * 把按键状态换算成相机的目标速度。方向先在屏幕空间归一化，保证斜向不会两轴叠加超速；
 * 纵向再除以 squash 换回世界单位，这样屏幕上的纵向速度与横向一致，都是约 90 逻辑像素/秒。
 */
export function panTargetVelocity(
  input: TownPanInput,
  squash = TOWN_SQUASH,
  speed = PAN_SPEED_PX_PER_SEC,
): { vx: number; vy: number } {
  // 右减左、下减上，得到屏幕空间的两个方向分量。
  const dirX = Number(input.right) - Number(input.left);
  const dirY = Number(input.down) - Number(input.up);
  const length = Math.hypot(dirX, dirY);
  // 没有任何方向按下（或同时按住相反方向）时目标速度为零。
  if (length === 0) return { vx: 0, vy: 0 };
  // 归一化保证斜向长度仍是 1；纵向除以 squash 让屏幕纵向位移与横向一致。
  return { vx: (dirX / length) * speed, vy: ((dirY / length) * speed) / squash };
}

/**
 * 步进一帧相机平移：速度按指数阻尼逼近目标速度（按下起速、松手减速都带过渡），
 * 再按速度推进位置，最后用 `camera.bounds` 卡回地图内并清掉指向地图外的速度分量。
 * 不用 `camera.follow`：那是给跟随目标设计的弹簧，只接受一个目标点；这里要的是按住持续满速、松手滑停。
 */
export function stepCameraPan(
  camera: Camera2D,
  input: TownPanInput,
  dt: number,
  dampingSeconds = PAN_DAMPING_SECONDS,
  speed = PAN_SPEED_PX_PER_SEC,
): void {
  // 把按键换算成这一帧期望达到的速度。
  const target = panTargetVelocity(input, camera.squash, speed);
  // 指数阻尼：dt 越大混合比例越接近 1，dampingSeconds 越大越慢。
  const blend = 1 - Math.exp(-dt / dampingSeconds);
  camera.vx += (target.vx - camera.vx) * blend;
  camera.vy += (target.vy - camera.vy) * blend;
  // 用混合后的速度推进相机位置。
  camera.x += camera.vx * dt;
  camera.y += camera.vy * dt;
  // 推进后立刻夹回地图边界，避免任何一帧越界。
  clampCameraToBounds(camera);
}

/**
 * 把相机对准目标站位点并对齐到逻辑像素网格。ply2d 按 `floor(camera.x)` 与
 * `floor(camera.y * squash)` 取整数原点，再对精灵屏幕坐标四舍五入；如果相机直接取
 * 目标的浮点坐标，目标自身的亚像素小数会在 0.5 处两侧来回取整，走路时整帧上下左右抖 1 像素。
 * 这里先把目标投影后的 x 与 y*squash 取成整数，再反推相机坐标（y 加半像素避开浮点误差），
 * 让目标稳定落在同一个屏幕像素上，地面按整数像素滚动。
 */
export function snapCameraToTarget(
  camera: Camera2D,
  targetX: number,
  targetY: number,
  squash = camera.squash,
): void {
  const pixelX = Math.round(targetX);
  const pixelY = Math.round(targetY * squash);
  camera.snap(pixelX, (pixelY + 0.5) / squash);
}

/** 把相机位置卡回边界内；贴边时清掉继续往外推的速度，避免松开反向键后要等速度先泄掉。 */
export function clampCameraToBounds(camera: Camera2D): void {
  const bounds = camera.bounds;
  // 没有边界的相机（纯换算测试或自由观察）无需夹紧。
  if (!bounds) return;
  // 横向左越界：位置钉回左界，并清掉仍在往左推的速度。
  if (camera.x < bounds.minX) {
    camera.x = bounds.minX;
    if (camera.vx < 0) camera.vx = 0;
  } else if (camera.x > bounds.maxX) {
    // 横向右越界：同理钉回右界并清掉往右的速度。
    camera.x = bounds.maxX;
    if (camera.vx > 0) camera.vx = 0;
  }
  // 纵向上越界：钉回上界并清掉往上的速度。
  if (camera.y < bounds.minY) {
    camera.y = bounds.minY;
    if (camera.vy < 0) camera.vy = 0;
  } else if (camera.y > bounds.maxY) {
    // 纵向下越界：钉回下界并清掉往下的速度。
    camera.y = bounds.maxY;
    if (camera.vy > 0) camera.vy = 0;
  }
}
