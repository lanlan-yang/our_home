/**
 * 骨架化身外观：运行时只保留骨架化身一条外观路径（ADR-0010），
 * 页面和协议只保存可序列化的 BakedCharacterId，运行时按目录加载对应烘焙帧表。
 */
import {
  BAKED_CHARACTER_IDS,
  DEFAULT_BAKED_CHARACTER_ID,
  type BakedCharacterId,
} from "@our-town/protocol";

export { BAKED_CHARACTER_IDS, DEFAULT_BAKED_CHARACTER_ID, type BakedCharacterId };

/** 骨架化身目录展示项：稳定 id 与中文名称。 */
export interface BakedCharacterCatalogItem {
  /** 目录 id，与 assets/characters/<id>/ 目录名一致。 */
  readonly id: BakedCharacterId;
  /** 面板与预览里展示的中文名称。 */
  readonly label: string;
}

/** 全部可选骨架化身目录，顺序与协议 BAKED_CHARACTER_IDS 一致。 */
export const BAKED_CHARACTER_CATALOG: readonly BakedCharacterCatalogItem[] = [
  { id: "lowpoly-gardener-01", label: "园丁" },
  { id: "lowpoly-hiker-01", label: "旅人" },
  { id: "lowpoly-fisher-01", label: "渔夫" },
  { id: "lowpoly-painter-01", label: "画家" },
  { id: "lowpoly-baker-01", label: "烘焙师" },
] as const;

/** 唯一可选化身外观：低模骨架烘焙帧表，带八向 × 8 帧走路循环。 */
export type AvatarLook = {
  readonly kind: "baked";
  readonly characterId: BakedCharacterId;
};

/** 构造指定骨架化身 id 对应的外观对象。 */
export function avatarLookForId(characterId: BakedCharacterId): AvatarLook {
  return { kind: "baked", characterId };
}

/** 默认外观：默认骨架化身 `lowpoly-gardener-01`。 */
export const DEFAULT_AVATAR_LOOK: AvatarLook = avatarLookForId(DEFAULT_BAKED_CHARACTER_ID);

/** 判断未知值是否是已入库的骨架化身 id。 */
export function isBakedCharacterId(value: unknown): value is BakedCharacterId {
  return typeof value === "string" && (BAKED_CHARACTER_IDS as readonly string[]).includes(value);
}

/** 校验并收窄骨架化身 id，未知值直接抛 RangeError。 */
export function parseBakedCharacterId(raw: unknown): BakedCharacterId {
  if (!isBakedCharacterId(raw)) {
    throw new RangeError(`未知的骨架化身 id ${String(raw)}`);
  }
  return raw;
}

/**
 * 解析并校验一个外观值，供切换与加载入口挡住坏数据。
 * 只接受 `{ kind: "baked", characterId }` 且不允许夹带速度、碰撞半径或能力等额外字段。
 */
export function parseAvatarLook(raw: unknown): AvatarLook {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new RangeError("化身外观必须是对象");
  }
  const record = raw as Record<string, unknown>;
  if (record.kind !== "baked") {
    throw new RangeError(`未知的化身外观类型 ${String(record.kind)}`);
  }
  for (const key of Object.keys(record)) {
    if (key !== "kind" && key !== "characterId") {
      throw new RangeError(`化身外观不允许包含额外字段 ${key}`);
    }
  }
  return avatarLookForId(parseBakedCharacterId(record.characterId));
}

/** 判断未知值是否是合法骨架化身外观。 */
export function isAvatarLook(value: unknown): value is AvatarLook {
  try {
    parseAvatarLook(value);
    return true;
  } catch {
    return false;
  }
}
