/**
 * 俯视小镇体素小件的场景侧烘焙：把 carveFourViews 雕出的体素按场景俯角投影成一张普通精灵缓存。
 * 四件四视图小件共用同一份烘焙配置（俯角、光照、描边、阴影），运行时只按普通精灵绘制，不再逐帧重算体素。
 */
import {
  applyOutlines,
  createStage,
  drawProjectedShadow,
  drawVolumeInverse,
  makeLight,
  packRgba,
  type Mat3,
  type RgbaImage,
  type Volume,
} from "ply2d";
import type { CarveOptions } from "ply2d/importers/carve";
import { TOWN_SQUASH } from "./constants.ts";

/** 阴影烘焙参数：缓存精灵拿不到 ply2d 的体素投影阴影，只能把阴影直接画进贴图。 */
export interface VoxelBakeShadowConfig {
  /** 投影阴影相对体素地面的横向偏移（像素/体素高度）。 */
  shiftX: number;
  /** 投影阴影相对体素地面的纵向偏移（像素/体素高度，再乘 squash）。 */
  shiftY: number;
  /** 靠近地面的浓阴影色（不透明 RGBA，画布直写不做 alpha 混合）。 */
  nearColor: number;
  /** 高处投下的淡阴影色（不透明 RGBA）。 */
  farColor: number;
  /** 是否用 Bayer 抖动把阴影边缘打散，避免一整块死黑。 */
  dither: boolean;
}

/** 四件体素小件共用的烘焙配置。 */
export interface VoxelBakeConfig {
  /** 俯角 squash，与俯视小镇场景一致。 */
  squash: number;
  /** 每层体素的竖直抬升像素。 */
  lift: number;
  /** 光照方向（世界坐标），与 ply2d makeLight 的约定一致。 */
  lightDir: readonly [number, number, number];
  /** 是否给烘焙精灵描 1px 深色轮廓。 */
  outline: boolean;
  /** 投影阴影的偏移、浓淡色与抖动配置；偏移都为 0 时不画阴影。 */
  shadow: VoxelBakeShadowConfig;
  /** 画布四周给 1px 描边留出的透明边。 */
  padding: number;
}

/**
 * 四件体素小件共用的烘焙配置：俯角、光照、描边、阴影全部在这里定死，四件共用一份。
 * 阴影色选偏暗的草绿，直接压在草地与石板路上都比亮灰阴影自然；画布直写不混合 alpha，所以颜色保持不透明。
 */
export const VOXEL_BAKE_CONFIG: VoxelBakeConfig = {
  squash: TOWN_SQUASH,
  lift: 1,
  lightDir: [-0.52, -0.40, 0.75],
  outline: true,
  shadow: {
    shiftX: 0.4,
    shiftY: 0.22,
    nearColor: packRgba(40, 54, 32, 255),
    farColor: packRgba(62, 80, 44, 255),
    dither: true,
  },
  padding: 1,
};

/** 体素小件的雕刻规格：体积宽×深×高（W×L×H）与 carveFourViews 参数。 */
export interface VoxelPropSpec {
  /** 体素体积尺寸 [宽, 深, 高]。 */
  size: readonly [number, number, number];
  /** 雕刻参数：圆角、倒角、明暗按造型需要设置。 */
  carve: CarveOptions;
}

/**
 * 四件四视图小件的目标体素规格，尺寸来自 spec 的 Implementation Decisions。
 * 闸门通过后才用对应规格拆分视图并雕刻；失败的件不进入雕刻。
 */
export const VOXEL_PROP_SPECS: Record<string, VoxelPropSpec> = {
  "lantern-01": { size: [6, 6, 14], carve: { bevel: 1, shade: 0.2 } },
  "stone-04": { size: [8, 6, 5], carve: { round: true, bevel: 1, shade: 0.2 } },
  "well-01": { size: [10, 10, 8], carve: { bevel: 1, shade: 0.2 } },
  "bridge-01": { size: [16, 6, 4], carve: { bevel: 1, shade: 0.2 } },
};

/** 烘焙产物：一张透明背景的精灵图，以及底边中心锚点（脚下站位点）。 */
export interface BakedVoxelSprite {
  /** 烘焙后的 RGBA 像素图。 */
  image: RgbaImage;
  /** 底边中心锚点的横坐标；与图片宽度的一半对齐。 */
  anchorX: number;
  /** 底边中心锚点的纵坐标；固定为图片最底行。 */
  anchorY: number;
}

/** 烘焙画布尺寸：主体四周留 padding 给描边，右侧给投影阴影留出余量并左右对称补齐，让锚点保持在底边正中。 */
function bakeCanvasSize(volume: Volume, config: VoxelBakeConfig): { width: number; height: number } {
  const { w, l, h } = volume;
  const { squash, lift, padding, shadow } = config;
  // 阴影只向右侧偏移，右侧余量按最高一层的横向投影算；左侧补同样宽度，保证主体仍在图片正中。
  const shadowRight = shadow.shiftX > 0 ? (h - 1) * shadow.shiftX : 0;
  const halfWidth = Math.ceil((w - 1) / 2 + shadowRight) + padding;
  const width = halfWidth * 2 + 1;
  // 纵向：体素从前下边缘往后、往上投影的最高点，上方留 padding 给描边；阴影向下溢出画布的部分直接裁掉，锚点保持最底行。
  const topExtent = Math.ceil((l - 1) * squash + (h - 1) * lift) + padding;
  return { width, height: topExtent + 1 };
}

/**
 * 把体素按场景俯角烘焙成普通像素精灵。
 * 锚点约定：体素前下边缘中心（脚下站位点）落在图片底边正中，即 anchorX = width >> 1、anchorY = height - 1，
 * 与单层精灵的默认锚点一致，场景里可以直接当普通精灵摆到底边中心。
 * 先画投影阴影再画体素本体，最后统一描一圈 1px 深色轮廓，阴影不会盖住本体。
 */
export function bakeVoxelSprite(
  volume: Volume,
  config: VoxelBakeConfig = VOXEL_BAKE_CONFIG,
): BakedVoxelSprite {
  const { width, height } = bakeCanvasSize(volume, config);
  // 锚点固定在底边正中：横向取半宽、纵向取最底行。
  const anchorX = width >> 1;
  const anchorY = height - 1;
  // ply2d 的体素光栅化与描边都把绘制范围夹在 [1, ah - 2]，底边最底行画不进本体；
  // 这里临时多给一行工作画布，让体素前下边缘那一行落在最终图片的底边，画完再把多出的工作行裁掉。
  const stage = createStage(width, height + 1);
  // 透明背景：0 表示四通道全零，后续编码 PNG 时透明像素不会带出杂色。
  stage.clear(0);

  const identity: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  // 把体素坐标原点挪到前下边缘中心，投影后脚下站位点正好落在 (anchorX, anchorY)。
  const instance = {
    vol: volume,
    M: identity,
    bx: -(volume.w - 1) / 2,
    by: -(volume.l - 1),
    bz: 0,
    partId: 1,
  };

  // 先画投影阴影，让阴影始终压在体素本体下面。
  if (config.shadow.shiftX !== 0 || config.shadow.shiftY !== 0) {
    drawProjectedShadow(stage, [instance], {
      originX: anchorX,
      originY: anchorY,
      squash: config.squash,
      shiftX: config.shadow.shiftX,
      shiftY: config.shadow.shiftY,
      nearCol: config.shadow.nearColor,
      farCol: config.shadow.farColor,
      dither: config.shadow.dither,
    });
  }

  // 体素本体按共用俯角、抬升与光照方向绘制。
  drawVolumeInverse(stage, volume, instance, {
    originX: anchorX,
    originY: anchorY,
    squash: config.squash,
    lift: config.lift,
    light: makeLight([...config.lightDir], config.squash),
  });

  // 轮廓统一在本体之后描，避免阴影被当成主体描边。
  if (config.outline) applyOutlines(stage);

  // 只取前 height 行：顶部到锚点行是最终精灵，最后一行是光栅器要求的工作余量。
  const pixels = stage.buf32.subarray(0, width * height);
  const bytes = new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  return {
    image: { width, height, data: new Uint8ClampedArray(bytes) },
    anchorX,
    anchorY,
  };
}
