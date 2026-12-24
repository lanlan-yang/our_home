/**
 * 化身外观的浏览器资源加载与回退入口：骨架化身读取 character.json 与 atlas，
 * 分层化身按 #43 地址表加载并叠层；骨架化身素材加载失败时自动回退到分层化身默认选择。
 */
import type { RgbaImage } from "ply2d";
import atlasUrl from "../assets/characters/lowpoly-gardener-01/atlas.png";
import characterManifest from "../assets/characters/lowpoly-gardener-01/character.json";
import {
  composeAvatarLayers,
  resolveAvatarLayers,
  type AvatarLayerImage,
  type AvatarSelection,
} from "./avatar";
import { AVATAR_SPRITE_URLS } from "./avatar-assets";
import {
  DEFAULT_AVATAR_LOOK,
  FALLBACK_AVATAR_LOOK,
  type AvatarLook,
  type BakedCharacterId,
} from "./avatar-look";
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
  "lowpoly-gardener-01": { atlasUrl, manifest: characterManifest },
};

/** 按 character.json 与 atlas 加载骨架化身：解码图集后校验尺寸并返回清单。 */
export async function loadBakedCharacter(id: BakedCharacterId): Promise<BakedCharacter> {
  const resource = BAKED_CHARACTER_RESOURCES[id];
  if (!resource) throw new RangeError(`没有骨架化身资源 ${String(id)}`);
  const atlas = await loadRgbaImage(resource.atlasUrl);
  return createBakedCharacter(resource.manifest, atlas);
}

/** 按 #43 的分层选择加载全部层精灵，并按固定顺序叠成 40×56 成品图。 */
export async function loadLayeredAvatarImage(selection: AvatarSelection): Promise<RgbaImage> {
  const specs = resolveAvatarLayers(selection);
  const layers: AvatarLayerImage[] = await Promise.all(
    specs.map(async (spec) => {
      const url = AVATAR_SPRITE_URLS[spec.path];
      if (!url) throw new RangeError(`化身精灵地址表缺少 ${spec.path}`);
      const image = await loadRgbaImage(url);
      return { spec, image };
    }),
  );
  return composeAvatarLayers(layers);
}

/** 按外观种类加载并解析素材：骨架化身走 atlas + character.json，分层化身走叠层。 */
export async function loadAvatarLookImages(look: AvatarLook): Promise<AvatarLookImages> {
  if (look.kind === "baked") {
    return { kind: "baked", character: await loadBakedCharacter(look.characterId) };
  }
  return { kind: "layered", image: await loadLayeredAvatarImage(look.selection) };
}

/** 一次外观加载的结果：实际采用的 look、素材，以及是否发生了回退。 */
export interface LoadedAvatarLook {
  /** 实际加载成功的外观；发生回退时是分层化身默认选择。 */
  look: AvatarLook;
  /** 与 look 配套的已解码素材。 */
  images: AvatarLookImages;
  /** 是否因为骨架化身加载失败而回退到分层化身。 */
  fallback: boolean;
}

/**
 * 带兜底的外观加载：先按请求的 look 加载；骨架化身加载失败时回退到 #43 分层化身默认选择。
 * 分层化身自身失败时没有更底层的兜底，直接把错误抛给上层。
 * `load` 默认用真实加载函数，测试可注入替身验证回退分支。
 */
export async function loadAvatarLookWithFallback(
  look: AvatarLook = DEFAULT_AVATAR_LOOK,
  load: (look: AvatarLook) => Promise<AvatarLookImages> = loadAvatarLookImages,
): Promise<LoadedAvatarLook> {
  try {
    return { look, images: await load(look), fallback: false };
  } catch (error) {
    // 已经是兜底外观仍加载失败，说明分层素材本身有问题，交给上层报错。
    if (look.kind === "layered") throw error;
    console.warn("骨架化身素材加载失败，回退到分层化身", error);
    const fallbackLook = FALLBACK_AVATAR_LOOK;
    return { look: fallbackLook, images: await load(fallbackLook), fallback: true };
  }
}

/**
 * 切换入口：先带兜底地加载目标外观，再把结果换到化身视图上。
 * 返回实际采用的外观与是否回退，方便调用方同步保存的外观值。
 */
export async function applyAvatarLook(
  view: AvatarView,
  look: AvatarLook,
  load: (look: AvatarLook) => Promise<AvatarLookImages> = loadAvatarLookImages,
): Promise<LoadedAvatarLook> {
  const loaded = await loadAvatarLookWithFallback(look, load);
  view.switchLook(loaded.look, loaded.images);
  return loaded;
}
