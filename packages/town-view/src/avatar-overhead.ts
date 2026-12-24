/**
 * 分层化身的渲染缩放与头顶布局规则：统一换算层精灵顶点在屏幕上的位置，
 * 保证名字与聊天气泡排在最高发型与头饰之上，后续地图渲染直接复用。
 */
import { AVATAR_ANCHOR_Y } from "./avatar";

/**
 * 分层化身的渲染缩放：层精灵 40×56 画布缩到 0.5 后约 28px 高，和房屋、树木与路面比例协调；
 * 运行时的精灵缩放与头顶布局共用这一个常量，避免两边各算一套坐标。
 */
export const AVATAR_RENDER_SCALE = 0.5;

/** 最高发型与头饰可能到达的层精灵顶行（0 为统一画布最顶行）。 */
export const AVATAR_OVERHEAD_TOP_ROW = 0;

/** 名字底边与最高发型/头饰之间至少留出的像素行数。 */
export const AVATAR_NAME_CLEARANCE = 2;

/** 聊天气泡底边与名字顶边之间至少留出的像素行数。 */
export const AVATAR_BUBBLE_CLEARANCE = 2;

/** 化身头顶的布局锚点：名字与聊天气泡的底边屏幕行，均排在最高发型与头饰之上。 */
export interface AvatarOverheadLayout {
  /** 名字底边的屏幕 y 坐标（含端点像素行）。 */
  nameBottomY: number;
  /** 聊天气泡底边的屏幕 y 坐标（含端点像素行），在名字上方。 */
  bubbleBottomY: number;
}

/**
 * 计算名字与聊天气泡的头顶布局锚点，使用与场景渲染相同的缩放与向下取整锚点：
 * 先按站位点和缩放后的锚点算出最高发型/头饰的顶边，再把名字与气泡依次往上排。
 */
export function computeAvatarOverheadLayout(
  standingY: number,
  nameHeightPx: number,
  scale: number = AVATAR_RENDER_SCALE,
): AvatarOverheadLayout {
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new RangeError(`化身渲染缩放必须是正数，收到 ${String(scale)}`);
  }
  // 与 avatar-runtime 的像素缩放和锚点取整保持一致：先缩层精灵，再按底边锚点对齐站位点。
  const scaledAnchorY = Math.floor(AVATAR_ANCHOR_Y * scale);
  const scaledTopRow = Math.floor(AVATAR_OVERHEAD_TOP_ROW * scale);
  // 画布顶行在屏幕上的 y 坐标：最高发型与头饰不会超过这一行。
  const overheadTopY = standingY - scaledAnchorY + scaledTopRow;
  // 名字底边与气泡底边都按含端点像素行计算，留白行数不含两端像素本身。
  const nameBottomY = overheadTopY - AVATAR_NAME_CLEARANCE - 1;
  const bubbleBottomY = nameBottomY - nameHeightPx - AVATAR_BUBBLE_CLEARANCE;
  return { nameBottomY, bubbleBottomY };
}
