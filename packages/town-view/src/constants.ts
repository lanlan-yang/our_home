/**
 * 俯视小镇的骨架常量：逻辑画布、地图格数与像素尺寸、投影 squash。
 * 地图比逻辑画布大，逻辑画布在这里是相机的取景框；瓦片 16 像素，地图 96×54 格 = 1536×864。
 */
import { packRgba } from "ply2d";
import {
  MAP_HEIGHT as SHARED_MAP_HEIGHT,
  MAP_TILE_SIZE,
  MAP_TILES_X as SHARED_MAP_TILES_X,
  MAP_TILES_Y as SHARED_MAP_TILES_Y,
  MAP_WIDTH as SHARED_MAP_WIDTH,
} from "@our-town/protocol";

/** 逻辑画布宽度（内部像素），也是相机取景框的宽度。 */
export const LOGICAL_WIDTH = 320;

/** 逻辑画布高度（内部像素），也是相机取景框的高度。 */
export const LOGICAL_HEIGHT = 180;

/** 单格瓦片的像素边长；与协议、模拟包和地块坐标共用同一个来源。 */
export const TILE_SIZE = MAP_TILE_SIZE;

/** 地图横向格数（96 格 × 16 = 1536 像素）。 */
export const MAP_TILES_X = SHARED_MAP_TILES_X;

/** 地图纵向格数（54 格 × 16 = 864 像素）。 */
export const MAP_TILES_Y = SHARED_MAP_TILES_Y;

/** 地图总宽度（世界像素），地面底图也是这个宽度。 */
export const MAP_WIDTH = SHARED_MAP_WIDTH;

/** 地图总高度（世界像素），地面底图也是这个高度。 */
export const MAP_HEIGHT = SHARED_MAP_HEIGHT;

/**
 * 星露谷式正俯视的 squash。不取 1.0：ply2d 的俯角由 asin(squash) 换算，
 * 满 1.0 会让 camera.depthOf 退化成只比较 z，同排物体的前后顺序随机，遮挡会闪。
 */
export const TOWN_SQUASH = 0.97;

/** WASD 平移速度，按逻辑画布（屏幕）像素/秒计，斜向也保持这个速度。 */
export const PAN_SPEED_PX_PER_SEC = 90;

/** 平移起停的阻尼时间常数（秒）：按下后速度按指数逼近满速，松手后按同一节奏停下。 */
export const PAN_DAMPING_SECONDS = 0.12;

/** 地面底图还没加载出来或加载失败时的兜底草地色。 */
export const GROUND_FALLBACK_COLOR = packRgba(124, 158, 86);

/** 场景兜底底色：相机边界正确时不该出现在画面上。 */
export const BACKGROUND_COLOR = packRgba(44, 52, 38);

/** 水面四帧的切帧间隔（毫秒）：约 7 帧/秒，四帧循环形成流动的溪水。 */
export const WATER_FRAME_INTERVAL_MS = 140;

/** 单帧最大步进秒数：切回标签页时不会让相机一下跳出很远。 */
export const MAX_FRAME_SECONDS = 0.1;

/** 初始相机世界坐标：石板广场东侧的新主街西段，一屏能看到石板广场、两栋房屋与主街。 */
export const TOWN_INITIAL_CAMERA = { x: 960, y: 125 } as const;
