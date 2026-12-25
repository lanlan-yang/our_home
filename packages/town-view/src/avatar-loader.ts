/**
 * 骨架化身的浏览器资源加载入口：读取 5 个已入库骨架化身的 character.json 与 atlas.png，
 * 按 characterId 缓存加载 Promise（失败时自动清缓存允许重试）。
 * 分层化身回退已退役（ADR-0010），加载失败直接向调用方报错。
 */
import bakerAtlasUrl from "../assets/characters/lowpoly-baker-01/atlas.png";
import bakerManifest from "../assets/characters/lowpoly-baker-01/character.json";
import fisherAtlasUrl from "../assets/characters/lowpoly-fisher-01/atlas.png";
import fisherManifest from "../assets/characters/lowpoly-fisher-01/character.json";
import gardenerAtlasUrl from "../assets/characters/lowpoly-gardener-01/atlas.png";
import gardenerManifest from "../assets/characters/lowpoly-gardener-01/character.json";
import hikerAtlasUrl from "../assets/characters/lowpoly-hiker-01/atlas.png";
import hikerManifest from "../assets/characters/lowpoly-hiker-01/character.json";
import painterAtlasUrl from "../assets/characters/lowpoly-painter-01/atlas.png";
import painterManifest from "../assets/characters/lowpoly-painter-01/character.json";
import { parseAvatarLook, parseBakedCharacterId, type AvatarLook, type BakedCharacterId } from "./avatar-look";
import type { AvatarLookImages, AvatarView } from "./avatar-runtime";
import { createBakedCharacter, type BakedCharacter } from "./baked-character";
import { loadRgbaImage } from "./canvas";

/** 一个骨架化身在浏览器里的资源：图集地址与 character.json 原始内容。 */
export interface BakedCharacterResource {
  /** Vite 打包出来的图集 URL。 */
  atlasUrl: string;
  /** character.json 原始内容，加载时交给清单解析校验。 */
  manifest: unknown;
}

/**
 * 骨架化身 id 到资源的地址表；新增骨架化身时在这里登记 atlas 与 character.json。
 * 图集由 Vite 静态打包，文件名须与 character.json 的 atlas 字段保持一致。
 */
export const BAKED_CHARACTER_RESOURCES: Readonly<
  Record<BakedCharacterId, BakedCharacterResource>
> = {
  "lowpoly-gardener-01": { atlasUrl: gardenerAtlasUrl, manifest: gardenerManifest },
  "lowpoly-hiker-01": { atlasUrl: hikerAtlasUrl, manifest: hikerManifest },
  "lowpoly-fisher-01": { atlasUrl: fisherAtlasUrl, manifest: fisherManifest },
  "lowpoly-painter-01": { atlasUrl: painterAtlasUrl, manifest: painterManifest },
  "lowpoly-baker-01": { atlasUrl: bakerAtlasUrl, manifest: bakerManifest },
};

/** 浏览器内已发起的骨架化身加载 Promise 缓存，预览与运行渲染复用同一份解码结果。 */
const bakedCharacterCache = new Map<BakedCharacterId, Promise<BakedCharacter>>();

/** 按 character.json 与 atlas 加载骨架化身：解码图集后校验尺寸并返回清单。 */
export function loadBakedCharacter(id: BakedCharacterId): Promise<BakedCharacter> {
  const validId = parseBakedCharacterId(id);
  const cached = bakedCharacterCache.get(validId);
  if (cached) return cached;

  const resource = BAKED_CHARACTER_RESOURCES[validId];
  const pending = loadRgbaImage(resource.atlasUrl)
    .then((atlas) => createBakedCharacter(resource.manifest, atlas))
    .catch((error: unknown) => {
      bakedCharacterCache.delete(validId);
      throw error;
    });
  bakedCharacterCache.set(validId, pending);
  return pending;
}

/** 按外观加载并解析骨架化身素材。 */
export async function loadAvatarLookImages(look: AvatarLook): Promise<AvatarLookImages> {
  const parsed = parseAvatarLook(look);
  return { kind: "baked", character: await loadBakedCharacter(parsed.characterId) };
}

/**
 * 切换入口：先校验并加载目标骨架化身，再原地换到化身视图上。
 * 加载失败时不改原外观，直接抛出错误。
 */
export async function applyAvatarLook(
  view: AvatarView,
  look: AvatarLook,
  load: (look: AvatarLook) => Promise<AvatarLookImages> = loadAvatarLookImages,
): Promise<AvatarLook> {
  const parsed = parseAvatarLook(look);
  const images = await load(parsed);
  view.switchLook(parsed, images);
  return parsed;
}
