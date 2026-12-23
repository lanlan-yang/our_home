import { packRgba, type RgbaImage, type Stage, type TurntableCache } from "ply2d";
import { createTurntableCache } from "ply2d/cache";
import { createScene, type Scene } from "ply2d/scene";
import { cameraBoundsForMap } from "./camera";
import {
  BACKGROUND_COLOR,
  GROUND_FALLBACK_COLOR,
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  MAP_HEIGHT,
  MAP_WIDTH,
  TOWN_INITIAL_CAMERA,
  TOWN_SQUASH,
} from "./constants";
import { TOWN_PLACEMENTS, type TownAssetId } from "./layout";
import { drawFallingLeaves, type FallingLeaves } from "./leaves";
import { resolveTownPropSprite, type TownPropImages } from "./props";

/** 精灵缓存锚点，默认取底边中心；小道具与建筑都按脚下站位点落地。 */
export interface SpriteAnchor {
  /** 锚点横坐标（自精灵左边缘算起的像素列）。 */
  anchorX: number;
  /** 锚点纵坐标（自精灵上边缘算起的像素行，含端点）。 */
  anchorY: number;
}

/**
 * 把一张 RGBA 像素精灵从 stage 左上角 (0,0) 起按 1:1 画上去，透明像素跳过。
 * 供转台缓存首次烘焙精灵时使用，每件精灵只画一次。
 */
function drawSpritePixels(stage: Stage, sprite: RgbaImage): void {
  // 逐行逐列扫描精灵像素：alpha 为 0 的透明底不写，其余像素按 1:1 落到 stage。
  for (let y = 0; y < sprite.height; y++) {
    for (let x = 0; x < sprite.width; x++) {
      const i = (y * sprite.width + x) * 4;
      const alpha = sprite.data[i + 3] ?? 0;
      if (alpha === 0) continue;
      // 打包成 stage 使用的 32 位像素；深度 0 表示这层精灵自身的相对深度基准。
      const color = packRgba(
        sprite.data[i] ?? 0,
        sprite.data[i + 1] ?? 0,
        sprite.data[i + 2] ?? 0,
        alpha,
      );
      stage.setPixel(x, y, color, 0);
    }
  }
}

/**
 * 把处理后的 2D 像素精灵包成 ply2d 转台缓存：烘焙一次、不描边，
 * 默认锚点取精灵底边中心，让精灵像素按 1:1 落到逻辑像素网格上。
 */
export function createSpriteCache(sprite: RgbaImage, anchor?: SpriteAnchor): TurntableCache {
  // 没给锚点时取底边中心：横向正中、纵向最底行，正好是脚下站位点。
  const anchorX = anchor?.anchorX ?? sprite.width >> 1;
  const anchorY = anchor?.anchorY ?? sprite.height - 1;
  // 转台缓存的地图画布要容得下整张精灵，取宽高较大者即可。
  const size = Math.max(sprite.width, sprite.height);
  return createTurntableCache(
    (stage) => {
      // 精灵从缓存画布的左上角 (0,0) 开始画；锚点是相对精灵的偏移，烘焙时据此换算。
      drawSpritePixels(stage, sprite);
    },
    { steps: 1, size, anchorX, anchorY, outline: false },
  );
}

/**
 * 建一个俯视小镇骨架：默认 320×180，也可传入全屏自适应的逻辑分辨率。
 * squash 0.97、相机初始落在石板广场旁的新主街西段、相机边界卡住地图四边；
 * 全屏自适应时取景范围随逻辑尺寸变化，边界保证整块画布落在地图内。
 */
export function createTownScene(
  viewWidth = LOGICAL_WIDTH,
  viewHeight = LOGICAL_HEIGHT,
): Scene {
  // 逻辑尺寸至少 1 像素，避免自适应计算异常时建出空画布。
  const width = Math.max(1, Math.floor(viewWidth));
  const height = Math.max(1, Math.floor(viewHeight));
  // 逻辑画布就是相机取景框；兜底底色只在相机越界时才会露出来。
  const scene = createScene(width, height, {
    background: BACKGROUND_COLOR,
    squash: TOWN_SQUASH,
  });
  // 边界按「整块画布始终落在地图内」计算；视野比地图大时相机固定在地图中心。
  scene.camera.bounds = cameraBoundsForMap(MAP_WIDTH, MAP_HEIGHT, width, height);
  // 瞬移到初始位置；全屏视野更大时由边界自动夹到合法位置。
  scene.camera.snap(TOWN_INITIAL_CAMERA.x, TOWN_INITIAL_CAMERA.y);
  return scene;
}

/**
 * 按排版坐标表把 13 件素材摆进场景：每件精灵都按底边中心锚点落地，
 * 遮挡全部交给 createScene 自带的 y 深度排序，不手工分层。
 * 传入的贴图按素材 id 索引，四视图小件由 resolveTownPropSprite 决定用体素烘焙版还是单层版。
 */
export function populateTownLayout(
  scene: Scene,
  sprites: Record<TownAssetId, TownPropImages>,
): void {
  // 按排版表逐条入场：每条记录对应一个场景实体，id 与站位点完全取自坐标表。
  for (const placement of TOWN_PLACEMENTS) {
    const resolved = resolveTownPropSprite(sprites[placement.asset]);
    scene.add({
      id: placement.id,
      // 精灵缓存锚点取底边中心（脚下站位点），与排版表的 x/y 对齐。
      cache: createSpriteCache(resolved.image, resolved),
      x: placement.x,
      y: placement.y,
      z: 0,
      // 2D 像素精灵不投影，遮挡只由 y 深度排序决定。
      shadow: false,
    });
  }
}

/**
 * 合成一帧：先铺地面底图，再画飘落的花瓣与枫叶，最后让场景里的实体按 y 深度排序绘制在最上层。
 * 飘落层放在实体之前，房屋立面与鸟居会自然盖住经过的颗粒；不遮挡立面也不改变遮挡顺序。
 * 不传地面（加载失败或四帧全缺）时整块画布填兜底草色，相机与输入仍可照常工作。
 */
export function renderTown(scene: Scene, ground?: RgbaImage, leaves?: FallingLeaves): void {
  scene.render({
    onBeforeEntities: (stage, originX, originY) => {
      // 有地面底图就按相机取整后的原点裁一块画上去；没有就铺兜底草色。
      if (ground) drawGround(stage, ground, originX, originY, scene.camera.squash);
      else stage.buf32.fill(GROUND_FALLBACK_COLOR);
      // 飘落层画在地面之上、实体之下，不参与 y 深度排序，也不遮挡房屋与鸟居。
      if (leaves) drawFallingLeaves(stage, leaves, originX, originY, scene.camera.squash);
    },
  });
}

/**
 * 把 1536×864 的地面底图按相机原点裁一块画到逻辑画布上（尺寸随自适应视图变化）。
 * 横向世界坐标 1:1 映射到屏幕，纵向按 squash 压缩，和精灵的世界坐标保持同一套换算；
 * 越界的行列留空，相机边界正确时不会发生。
 */
export function drawGround(
  stage: Stage,
  ground: RgbaImage,
  originX: number,
  originY: number,
  squash: number,
): void {
  // 逐屏幕行扫描：先把屏幕 y 反算成世界 y，再看这一行是否落在地图内。
  for (let screenY = 0; screenY < stage.ah; screenY++) {
    const worldY = Math.floor((screenY - originY) / squash);
    if (worldY < 0 || worldY >= ground.height) continue;
    // 源图与目标阶段的行首索引，行内逐像素相加即可。
    const sourceRow = worldY * ground.width;
    const targetRow = screenY * stage.aw;
    for (let screenX = 0; screenX < stage.aw; screenX++) {
      const worldX = screenX - originX;
      if (worldX < 0 || worldX >= ground.width) continue;
      // 源图是 RGBA 字节序；stage.buf32 是 0xAABBGGRR 小端打包，按蓝绿红顺序装回。
      const source = (sourceRow + worldX) * 4;
      // 索引可能被类型系统视为越界，缺省按 0 处理；地面尺寸正确时不会触发缺省。
      const red = ground.data[source] ?? 0;
      const green = ground.data[source + 1] ?? 0;
      const blue = ground.data[source + 2] ?? 0;
      stage.buf32[targetRow + screenX] = (255 << 24) | (blue << 16) | (green << 8) | red;
    }
  }
}
