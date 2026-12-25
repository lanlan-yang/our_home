/**
 * 骨架化身的渲染缩放与头顶布局规则：按当前渲染帧的实际最高不透明像素（覆盖头顶与头饰）
 * 换算名字与聊天气泡的底边屏幕行，保证两者排在最高点之上并留出统一留白，供地图渲染直接复用。
 */
import type { RgbaImage } from "ply2d";
import {
  extractBakedCharacterFrame,
  resolveAvatarScale,
  scaleAnchor,
  scaleRgbaImage,
  type BakedCharacter,
  type BakedCharacterDirection,
} from "./baked-character";

/**
 * 骨架化身的渲染缩放：48×64 单元格缩到 0.5 后与房屋、树木和路面比例协调；
 * 运行时的精灵缩放与头顶布局共用这一个常量，避免两边各算一套坐标。
 */
export const AVATAR_RENDER_SCALE = 0.5;

/** 名字底边与渲染帧实际最高点之间留出的像素行数。 */
export const AVATAR_NAME_CLEARANCE = 2;

/** 聊天气泡底边与名字顶边之间留出的像素行数。 */
export const AVATAR_BUBBLE_CLEARANCE = 2;

/** 计算头顶布局的输入：当前骨架化身帧、站位点屏幕 y、名字高度与渲染缩放。 */
export interface BakedAvatarOverheadInput {
  /** 当前渲染使用的骨架化身清单与图集。 */
  character: BakedCharacter;
  /** 当前朝向。 */
  direction: BakedCharacterDirection;
  /** 当前走路循环帧号（0 起）。 */
  frame: number;
  /** 脚下站位点在屏幕上的 y 坐标。 */
  standingY: number;
  /** 名字标签的像素高度（正数）。 */
  nameHeightPx: number;
  /** 渲染缩放，默认 AVATAR_RENDER_SCALE（0.5）。 */
  scale?: number;
}

/** 化身头顶的布局锚点：实际最高点、名字与聊天气泡的底边屏幕行。 */
export interface AvatarOverheadLayout {
  /** 当前渲染帧最高不透明像素（含头顶与头饰）在屏幕上的 y 坐标。 */
  headTopY: number;
  /** 名字底边的屏幕 y 坐标（含端点像素行），排在 headTopY 之上并留白。 */
  nameBottomY: number;
  /** 聊天气泡底边的屏幕 y 坐标（含端点像素行），排在名字上方并留白。 */
  bubbleBottomY: number;
}

/** 扫描一帧像素图，返回最上方不透明像素（alpha > 0）的行号；全透明帧抛 RangeError。 */
export function findAvatarFrameTopRow(frame: RgbaImage): number {
  for (let y = 0; y < frame.height; y++) {
    const rowOffset = y * frame.width * 4;
    for (let x = 0; x < frame.width; x++) {
      if ((frame.data[rowOffset + x * 4 + 3] ?? 0) > 0) {
        return y;
      }
    }
  }
  throw new RangeError("化身渲染帧为空，无法计算头顶布局");
}

/**
 * 按骨架化身当前渲染帧的实际最高点计算名字与聊天气泡的头顶布局锚点，
 * 缩放与锚点取整直接复用运行时规则，确保屏幕位置与真实精灵像素完全对齐。
 */
export function computeAvatarOverheadLayout(
  input: BakedAvatarOverheadInput,
): AvatarOverheadLayout {
  const scale = resolveAvatarScale(input.scale ?? AVATAR_RENDER_SCALE);
  if (!Number.isFinite(input.standingY)) {
    throw new RangeError(`站位点屏幕 y 必须是有限数字，收到 ${String(input.standingY)}`);
  }
  if (!Number.isFinite(input.nameHeightPx) || input.nameHeightPx <= 0) {
    throw new RangeError(`名字高度必须是正数，收到 ${String(input.nameHeightPx)}`);
  }

  const rawFrame = extractBakedCharacterFrame(
    input.character.atlas,
    input.character.manifest,
    input.direction,
    input.frame,
  );
  // 与 avatar-runtime 复用完全相同的最近邻缩放与锚点向下取整逻辑。
  const renderedFrame = scaleRgbaImage(rawFrame, scale);
  const scaledAnchorY = scaleAnchor(input.character.manifest.anchor.y, scale);
  const topRow = findAvatarFrameTopRow(renderedFrame);
  const headTopY = input.standingY - scaledAnchorY + topRow;
  // 留白行数不含两端像素本身。
  const nameBottomY = headTopY - AVATAR_NAME_CLEARANCE - 1;
  const bubbleBottomY = nameBottomY - input.nameHeightPx - AVATAR_BUBBLE_CLEARANCE;
  return { headTopY, nameBottomY, bubbleBottomY };
}
