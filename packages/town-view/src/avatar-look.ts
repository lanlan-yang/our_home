/**
 * 化身外观：同一套运行时里并存两种外观——带八向走路的骨架化身与 #43 的 40×56 分层化身。
 * 页面和协议只需要保存可序列化的 AvatarLook（kind + id 或选择），运行时再按外观取素材、切视图。
 */
import {
  AVATAR_DEFAULT_SELECTION,
  resolveAvatarLayers,
  type AvatarSelection,
} from "./avatar";

/** 已入库的骨架化身 id 列表，与 assets/characters/<id>/character.json 一一对应。 */
export const BAKED_CHARACTER_IDS = ["lowpoly-gardener-01"] as const;

/** 骨架化身 id 的联合类型。 */
export type BakedCharacterId = (typeof BAKED_CHARACTER_IDS)[number];

/**
 * 可选化身外观：
 * - baked：低模骨架烘焙帧表，带八向走路动画，按 characterId 找素材；
 * - layered：#43 的分层化身，按选择叠 40×56 层精灵，朝南静态、没有走路帧。
 */
export type AvatarLook =
  | { kind: "baked"; characterId: BakedCharacterId }
  | { kind: "layered"; selection: AvatarSelection };

/** 默认外观：优先用带八向走路的低模骨架化身。 */
export const DEFAULT_AVATAR_LOOK: AvatarLook = {
  kind: "baked",
  characterId: "lowpoly-gardener-01",
};

/** 回退外观：骨架化身素材加载失败时退回 #43 分层化身的默认选择。 */
export const FALLBACK_AVATAR_LOOK: AvatarLook = {
  kind: "layered",
  selection: AVATAR_DEFAULT_SELECTION,
};

/** 判断未知值是否是已入库的骨架化身 id。 */
export function isBakedCharacterId(value: unknown): value is BakedCharacterId {
  return typeof value === "string" && (BAKED_CHARACTER_IDS as readonly string[]).includes(value);
}

/** 校验并收窄分层化身选择：字段必须齐全，选项 id 必须都在化身目录里。 */
function parseLayeredSelection(raw: unknown): AvatarSelection {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new RangeError("分层化身选择必须是对象");
  }
  const record = raw as Record<string, unknown>;
  const keys = [
    "hairStyle",
    "hairColor",
    "facialHair",
    "headwear",
    "outfit",
    "outfitColor",
  ] as const;
  const selection = {} as Record<(typeof keys)[number], string>;
  for (const key of keys) {
    const value = record[key];
    if (typeof value !== "string") {
      throw new RangeError(`分层化身选择缺少字段 ${key}`);
    }
    selection[key] = value;
  }
  const candidate = selection as unknown as AvatarSelection;
  // 复用化身目录的解析做选项 id 校验，未知 id 会抛 RangeError。
  resolveAvatarLayers(candidate);
  return {
    hairStyle: candidate.hairStyle,
    hairColor: candidate.hairColor,
    facialHair: candidate.facialHair,
    headwear: candidate.headwear,
    outfit: candidate.outfit,
    outfitColor: candidate.outfitColor,
  };
}

/**
 * 解析并校验一个外观值，供切换入口挡住坏数据。
 * 骨架化身检查 id 是否已入库；分层化身检查选择字段与选项 id；不认识的 kind 直接抛 RangeError。
 */
export function parseAvatarLook(raw: unknown): AvatarLook {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new RangeError("化身外观必须是对象");
  }
  const record = raw as Record<string, unknown>;
  if (record.kind === "baked") {
    if (!isBakedCharacterId(record.characterId)) {
      throw new RangeError(`未知的骨架化身 id ${String(record.characterId)}`);
    }
    return { kind: "baked", characterId: record.characterId };
  }
  if (record.kind === "layered") {
    return { kind: "layered", selection: parseLayeredSelection(record.selection) };
  }
  throw new RangeError(`未知的化身外观类型 ${String(record.kind)}`);
}

/** 判断未知值是否是合法化身外观。 */
export function isAvatarLook(value: unknown): value is AvatarLook {
  try {
    parseAvatarLook(value);
    return true;
  } catch {
    return false;
  }
}
