import type { RgbaImage, Stage } from "ply2d";
import { createScene, type Scene } from "ply2d/scene";
import { cameraBoundsForMap } from "./camera";
import {
  BACKGROUND_COLOR,
  GROUND_FALLBACK_COLOR,
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  TOWN_INITIAL_CAMERA,
  TOWN_SQUASH,
} from "./constants";

/**
 * 建一个 320×180 的俯视小镇骨架：squash 0.97、相机初始落在东岸北部主街西段、
 * 相机边界卡住地图四边。ply2d 的场景/相机细节都收敛在这里，页面只拿 Scene 用。
 */
export function createTownScene(): Scene {
  // 逻辑画布就是相机取景框；兜底底色只在相机越界时才会露出来。
  const scene = createScene(LOGICAL_WIDTH, LOGICAL_HEIGHT, {
    background: BACKGROUND_COLOR,
    squash: TOWN_SQUASH,
  });
  // 把相机边界设成「整块画布始终落在地图内」的边界，再瞬移到初始位置。
  scene.camera.bounds = cameraBoundsForMap();
  scene.camera.snap(TOWN_INITIAL_CAMERA.x, TOWN_INITIAL_CAMERA.y);
  return scene;
}

/**
 * 合成一帧：先铺地面底图，再把实体交给 ply2d 按深度排序绘制（实体排版在后续票接入）。
 * 不传地面（加载失败或四帧全缺）时整块画布填兜底草色，相机与输入仍可照常工作。
 */
export function renderTown(scene: Scene, ground?: RgbaImage): void {
  scene.render({
    onBeforeEntities: (stage, originX, originY) => {
      // 有地面底图就按相机取整后的原点裁一块画上去；没有就铺兜底草色。
      if (ground) drawGround(stage, ground, originX, originY, scene.camera.squash);
      else stage.buf32.fill(GROUND_FALLBACK_COLOR);
    },
  });
}

/**
 * 把 1024×576 的地面底图按相机原点裁一块画到 320×180 画布上。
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
