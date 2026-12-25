/**
 * 化身场景运行时：把骨架化身（烘焙帧表）挂成 ply2d 场景实体，
 * 按脚下锚点对齐站位点，交给场景的 y 深度排序参与遮挡；每帧按地面速度切帧。
 */
import type { TurntableCache } from "ply2d";
import type { Scene, SceneEntity } from "ply2d/scene";
import { parseAvatarLook, type AvatarLook } from "./avatar-look";
import {
  createBakedCharacterAnimator,
  extractBakedCharacterFrame,
  resolveAvatarScale,
  scaleAnchor,
  scaleRgbaImage,
  type BakedCharacter,
  type BakedCharacterAnimatorState,
  type BakedCharacterDirection,
} from "./baked-character";
import { createSpriteCache } from "./scene";

/** 与 AvatarLook 一一对应的已解码素材：骨架化身清单与整张图集。 */
export type AvatarLookImages = { kind: "baked"; character: BakedCharacter };

/** 建化身视图时的场景选项：实体 id、站位点世界坐标与渲染缩放。 */
export interface AvatarViewOptions {
  /** 场景实体 id，默认 "avatar"；场景里同一 id 只应有一个化身。 */
  id?: string;
  /** 站位点世界横坐标（脚下锚点对齐到这里）。 */
  x: number;
  /** 站位点世界纵坐标（脚下锚点对齐到这里，也参与 y 深度排序）。 */
  y: number;
  /** 渲染缩放，默认 1（素材原始像素）；<1 时按最近邻缩小帧与锚点，适配小镇比例。 */
  scale?: number;
}

/** 化身视图：一个场景实体 + 当前骨架化身状态，支持每帧步进走路动画与原地切换骨架化身。 */
export interface AvatarView {
  /** 场景实体 id。 */
  readonly id: string;
  /** 当前外观；切换成功后更新。 */
  readonly look: AvatarLook;
  /** 场景实体，x/y 始终是站位点世界坐标，切换外观不会挪位置。 */
  readonly entity: SceneEntity;
  /** 当前动画状态，随 step 原地更新。 */
  readonly state: Readonly<BakedCharacterAnimatorState>;
  /**
   * 每帧步进：传这一帧的世界地面速度（世界像素/秒），只推进动画，位置由调用方改 entity.x/y。
   * 运行时按场景纵向 squash 折算成逻辑画布上的位移速度，保证步频和脚底画布位移一致。
   */
  step(dtSeconds: number, vx: number, vy: number): void;
  /** 切换骨架化身：换成新骨架化身的素材并重建精灵缓存，实体 id、站位点、朝向与场景顺序不变。 */
  switchLook(look: AvatarLook, images: AvatarLookImages): void;
  /** 把实体从场景移除并释放缓存引用。 */
  dispose(): void;
}

/** 当前生效的骨架化身运行时：当前精灵缓存、动画状态与步进函数。 */
interface ActiveLookRuntime {
  /** 当前应挂在场景实体上的精灵缓存。 */
  cache: TurntableCache;
  /** 对应的动画状态对象；字段由 step 原地更新。 */
  readonly state: Readonly<BakedCharacterAnimatorState>;
  /** 步进动画；缓存需要换帧时返回 true。 */
  step(dtSeconds: number, vx: number, vy: number): boolean;
}

/** 校验外观结构并确认外观与素材配套，返回校验后的外观副本，坏数据不进入场景。 */
function resolveLookForImages(look: AvatarLook, images: AvatarLookImages): AvatarLook {
  const parsed = parseAvatarLook(look);
  if (typeof images !== "object" || images === null || images.kind !== "baked") {
    throw new RangeError(`化身外观 baked 与素材 ${String(images?.kind)} 不匹配`);
  }
  if (parsed.characterId !== images.character.manifest.id) {
    throw new RangeError(
      `化身外观 ${parsed.characterId} 与素材 ${images.character.manifest.id} 不匹配`,
    );
  }
  return parsed;
}

/**
 * 建骨架化身的动画运行时：按清单锚点懒烘焙每个朝向、每一列的精灵缓存。
 * ply2d 烘焙时会把锚点取整到像素网格，54.35 与站立点对齐时落在第 54 行。
 */
function buildBakedRuntime(
  character: BakedCharacter,
  initialDirection: BakedCharacterDirection,
  scale: number,
): ActiveLookRuntime {
  const { manifest, atlas } = character;
  const animator = createBakedCharacterAnimator(manifest, initialDirection);
  const caches = new Map<string, TurntableCache>();
  const keyOf = (direction: BakedCharacterDirection, frame: number): string =>
    `${direction}:${String(frame)}`;
  // 同一帧只在真正用到时才切片与烘焙，来回走路复用缓存。
  const cacheFor = (direction: BakedCharacterDirection, frame: number): TurntableCache => {
    const key = keyOf(direction, frame);
    const cached = caches.get(key);
    if (cached) return cached;
    const frameImage = scaleRgbaImage(
      extractBakedCharacterFrame(atlas, manifest, direction, frame),
      scale,
    );
    const cache = createSpriteCache(frameImage, {
      anchorX: scaleAnchor(manifest.anchor.x, scale),
      anchorY: scaleAnchor(manifest.anchor.y, scale),
    });
    caches.set(key, cache);
    return cache;
  };

  let lastKey = keyOf(animator.state.direction, animator.state.frame);
  const runtime: ActiveLookRuntime = {
    cache: cacheFor(animator.state.direction, animator.state.frame),
    state: animator.state,
    step(dtSeconds, vx, vy) {
      animator.step(dtSeconds, vx, vy);
      const key = keyOf(animator.state.direction, animator.state.frame);
      if (key === lastKey) return false;
      lastKey = key;
      runtime.cache = cacheFor(animator.state.direction, animator.state.frame);
      return true;
    },
  };
  return runtime;
}

/**
 * 在场景里建一个骨架化身视图：按站位点 (x, y) 加入场景并关掉投影，
 * 遮挡交给场景 y 深度排序。返回的视图可以每帧 step 推进走路动画、原地 switchLook 切换骨架化身。
 */
export function createAvatarView(
  scene: Scene,
  look: AvatarLook,
  images: AvatarLookImages,
  options: AvatarViewOptions,
): AvatarView {
  const initialLook = resolveLookForImages(look, images);
  // 渲染缩放对整个化身视图固定，切换外观后保持同样大小。
  const scale = resolveAvatarScale(options.scale);
  let facing: BakedCharacterDirection = "south";
  let currentLook = initialLook;
  let runtime = buildBakedRuntime(images.character, facing, scale);
  const entity = scene.add({
    id: options.id ?? "avatar",
    cache: runtime.cache,
    x: options.x,
    y: options.y,
    z: 0,
    // 2D 像素精灵不投影，遮挡只由 y 深度排序决定。
    shadow: false,
  });

  return {
    id: entity.id,
    get look(): AvatarLook {
      return currentLook;
    },
    entity,
    get state(): Readonly<BakedCharacterAnimatorState> {
      return runtime.state;
    },
    step(dtSeconds: number, vx: number, vy: number): void {
      // 场景纵向按相机 squash 压缩：世界速度折成画布位移速度后再同步步频，避免纵向走路轻微滑步。
      if (runtime.step(dtSeconds, vx, vy * scene.camera.squash)) {
        entity.cache = runtime.cache;
      }
      facing = runtime.state.direction;
    },
    switchLook(nextLook: AvatarLook, nextImages: AvatarLookImages): void {
      const resolvedLook = resolveLookForImages(nextLook, nextImages);
      // 先建好新运行时再替换，素材不合法时旧外观原样保留。
      const nextRuntime = buildBakedRuntime(nextImages.character, facing, scale);
      runtime = nextRuntime;
      currentLook = resolvedLook;
      entity.cache = runtime.cache;
    },
    dispose(): void {
      scene.remove(entity.id);
    },
  };
}
