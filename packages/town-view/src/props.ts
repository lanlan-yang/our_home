/**
 * 俯视小镇小道具的精灵解析：四视图小件用体素烘焙图，体素图缺失或读取失败时退回单层手绘立面。
 * 两版精灵的锚点统一取底边中心（脚下站位点），场景里可以直接当普通精灵摆放。
 */
import type { RgbaImage } from "ply2d";

/** 体积来源三选一：四视图雕刻烘焙、直接体素、单层手绘立面。 */
export type TownVolumeSource = "four-view" | "voxel" | "sprite";

/** 一件小道具可用的两版贴图；体素烘焙版缺失时退回单层版。 */
export interface TownPropImages {
  /** manifest 里记的体积来源；four-view / voxel 且烘焙图存在时才用体素版。 */
  volumeSource: TownVolumeSource;
  /** 单层手绘立面精灵（sprite.png），永远是兜底。 */
  sprite: RgbaImage;
  /** 四视图件烘焙出的体素精灵（voxel.png）；闸门失败、没烘焙或读取失败时为空。 */
  voxel?: RgbaImage | undefined;
}

/** 解析后实际用于摆放的精灵：像素图、底边中心锚点与来源。 */
export interface ResolvedTownProp {
  /** 实际要画的像素图。 */
  image: RgbaImage;
  /** 底边中心锚点横坐标（脚下站位点）。 */
  anchorX: number;
  /** 底边中心锚点纵坐标（脚下站位点）。 */
  anchorY: number;
  /** 这一版来自体素烘焙还是单层手绘立面。 */
  source: "voxel" | "sprite";
}

/**
 * 决定一件小道具实际用哪张精灵：标了 four-view / voxel 且体素烘焙图存在时用体素版，
 * 否则退回单层 sprite.png——体素图缺失或读取失败也不会在场景里留空白。
 * 两版精灵的锚点都取底边中心；体素烘焙图已把脚下站位点放在底边正中。
 */
export function resolveTownPropSprite(prop: TownPropImages): ResolvedTownProp {
  // 单层来源的素材一律不用体素图，即使调用方偶然传了也不切换。
  const voxel = prop.volumeSource === "sprite" ? undefined : prop.voxel;
  // 有体素图就用体素版，否则退回单层 sprite；两版锚点规则相同。
  const chosen =
    voxel !== undefined
      ? { image: voxel, source: "voxel" as const }
      : { image: prop.sprite, source: "sprite" as const };
  return {
    image: chosen.image,
    // 底边中心：横向正中、纵向最底行，正好是精灵的脚下站位点。
    anchorX: chosen.image.width >> 1,
    anchorY: chosen.image.height - 1,
    source: chosen.source,
  };
}
