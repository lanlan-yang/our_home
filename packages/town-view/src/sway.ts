/**
 * 植物微摆：樱花树、枫树、绿树、灌木与花草的根部钉在脚下站位点，
 * 借用 ply2d/rig 的 stepFlexibleProps 驱动每株植物的弹性弯曲量，
 * 再把弯曲量量化到预烘焙好的弯曲帧上——只弯树冠，不是整张精灵左右平移。
 */
import type { FlexibleProp, RgbaImage, TurntableCache } from "ply2d";
import { stepFlexibleProps } from "ply2d/rig";
import type { Scene, SceneEntity } from "ply2d/scene";
import { TOWN_PLACEMENTS, type TownAssetId, type TownPlacement } from "./layout";
import { resolveTownPropSprite, type TownPropImages } from "./props";
import { createSpriteCache } from "./scene";

/** 一类植物的微摆参数：弯曲帧范围、弯曲曲线与弹性步进参数。 */
export interface PlantSwayProfile {
  /** 预烘焙弯曲帧的最大横向偏移（像素），帧覆盖 -maxBend..+maxBend。 */
  maxBend: number;
  /** 高度弯曲幂次：根部为 0、顶部为 1，幂次越大树干越不容易动。 */
  power: number;
  /** 把灵活道具的横向偏移换算成像素弯曲量的增益。 */
  gain: number;
  /** 弹性步进的自然频率（Hz）。 */
  freq: number;
  /** 弹性步进的阻尼比。 */
  zeta: number;
}

/**
 * 会随风微摆的五类植物素材；房屋、鸟居、桥、栅栏、水井、灯笼、石头保持静止。
 * 树类弯曲三像素、灌木与花草弯曲一像素，避免大窗口下动效抢戏。
 */
export const PLANT_SWAY_PROFILES: Partial<Record<TownAssetId, PlantSwayProfile>> = {
  // 树类把弯曲量分到 -3..+3 七档、幂次降到 1.3：台阶从三档变四档，越靠树冠越密，
  // 位移仍从根部 0 递增，树干基本不动，但不再被读成几层错开的薄片。
  "sakura-01": { maxBend: 3, power: 1.3, gain: 1.5, freq: 1.55, zeta: 0.6 },
  "maple-01": { maxBend: 3, power: 1.3, gain: 1.5, freq: 1.45, zeta: 0.58 },
  "tree-04": { maxBend: 3, power: 1.3, gain: 1.5, freq: 1.6, zeta: 0.6 },
  // 灌木与花草更矮，幂次略降，让上半丛叶子也能轻晃而不是只动最顶一行。
  "bush-02": { maxBend: 1, power: 1.6, gain: 0.65, freq: 1.8, zeta: 0.55 },
  "flower-01": { maxBend: 1, power: 1.5, gain: 0.45, freq: 2, zeta: 0.5 },
};

/** 驱动微摆的风：以横向为主，纵向分量不参与 2D 精灵的弯曲。 */
const SWAY_WIND: [number, number] = [6, 0.4];

/** stepFlexibleProps 的阵风目标围绕 wind[0] * 0.7 上下摆动，这里提取同一系数保持基准一致。 */
const WIND_BASE_FACTOR = 0.7;

/** 风的基础偏移：用来从 bx 中扣掉基准值，只留下左右摆动量。 */
const SWAY_BASE_X = SWAY_WIND[0] * WIND_BASE_FACTOR;

/**
 * 预烘焙一帧横向弯曲的植物精灵：最底行（根部）保持原位，越往上横向位移越大；
 * 输出画布横向两侧各留 padding 像素，保证最大弯曲量也不会裁掉树冠。
 */
function bakeBentFrame(
  image: RgbaImage,
  bend: number,
  power: number,
  padding: number,
): RgbaImage {
  // 弯曲帧与原图同高，横向加宽两侧留白；透明像素保持透明。
  const width = image.width + padding * 2;
  const height = image.height;
  const data = new Uint8ClampedArray(width * height * 4);
  // 最底行是根部，高度比例为 0；height 为 1 时也安全退化为 0。
  const bottomRow = Math.max(1, height - 1);
  for (let y = 0; y < height; y++) {
    // 根部 0、顶部 1；幂次越大，靠近树干的低处越不容易动。
    const heightFraction = (height - 1 - y) / bottomRow;
    // 左右弯曲按同一套绝对值取整，保证向左右弯的帧严格镜像、不会一边多一像素。
    const magnitude = Math.round(Math.abs(bend) * heightFraction ** power);
    const shift = bend < 0 ? -magnitude : magnitude;
    for (let x = 0; x < image.width; x++) {
      const source = (y * image.width + x) * 4;
      const alpha = image.data[source + 3] ?? 0;
      // 透明像素不写入弯曲帧，保持原有透明底。
      if (alpha === 0) continue;
      // 弯曲后的落点；留白按最大弯曲量给出，正常情况下不会越界。
      const targetX = x + padding + shift;
      if (targetX < 0 || targetX >= width) continue;
      const target = (y * width + targetX) * 4;
      data[target] = image.data[source] ?? 0;
      data[target + 1] = image.data[source + 1] ?? 0;
      data[target + 2] = image.data[source + 2] ?? 0;
      data[target + 3] = alpha;
    }
  }
  return { width, height, data };
}

/** 预烘焙一组弯曲帧：索引 0..2*maxBend 依次对应偏移 -maxBend..+maxBend。 */
export function bakeSwayFrames(image: RgbaImage, maxBend: number, power: number): RgbaImage[] {
  const frames: RgbaImage[] = [];
  // 从最左弯到最右弯逐帧烘焙，中立帧（偏移 0）落在索引 maxBend。
  for (let bend = -maxBend; bend <= maxBend; bend++) {
    frames.push(bakeBentFrame(image, bend, power, maxBend));
  }
  return frames;
}

/** 一株植物当前的微摆状态：站位 id 与弯曲像素偏移放在同一个对象里，避免平行数组错位。 */
export interface PlantSwayState {
  /** 场景实体 id（排版表站位 id）。 */
  id: string;
  /** 当前弯曲偏移（像素，-maxBend..+maxBend）；0 表示中立帧。 */
  bend: number;
}

/** 微摆控制器：由 populateTownLayout 之后的场景实体建立，每帧步进一次。 */
export interface PlantSway {
  /** 参与微摆的植物状态列表，顺序与排版表一致。 */
  readonly plants: readonly PlantSwayState[];
  /** 步进一次：推进 ply2d 灵活道具，并把每株植物切到最近的预烘焙弯曲帧。 */
  step(timeSeconds: number, dtSeconds: number): void;
}

/** 一株参与微摆的植物：实体、参数、弹性道具与懒创建的弯曲帧缓存。 */
interface SwayingPlant {
  state: PlantSwayState;
  entity: SceneEntity;
  profile: PlantSwayProfile;
  prop: FlexibleProp;
  /** 预烘焙弯曲帧（与 bend 一一对应）。 */
  frameImages: RgbaImage[];
  /** 弯曲帧的转台缓存；只有真正摆到的帧才创建，减少内存与启动开销。 */
  frameCaches: Array<TurntableCache | undefined>;
  /** 弯曲帧锚点：原锚点加上左侧留白，保证根部仍落在同一世界坐标。 */
  anchorX: number;
  anchorY: number;
  /** 当前弯曲帧索引，初始为中立帧。 */
  frameIndex: number;
}

/**
 * 给场景里的植物建立微摆控制器：按排版表找到每株植物实体，
 * 预烘焙 -maxBend..+maxBend 的弯曲帧并先挂上中立帧，再返回可每帧步进的控制器。
 * 没被 populateTownLayout 摆进场景的站位自动跳过，方便测试只放单株植物。
 */
export function createPlantSway(
  scene: Scene,
  sprites: Record<TownAssetId, TownPropImages>,
  placements: readonly TownPlacement[] = TOWN_PLACEMENTS,
): PlantSway {
  const plants: SwayingPlant[] = [];

  // 逐条扫描排版表：只给五类植物素材建立微摆，其余实体保持静态缓存。
  for (const placement of placements) {
    const profile = PLANT_SWAY_PROFILES[placement.asset];
    // 非植物素材不参与微摆，直接跳过。
    if (!profile) continue;
    const entity = scene.get(placement.id);
    // 场景里没有这个站位（例如测试只摆了单株植物）时跳过，不强行补实体。
    if (!entity) continue;

    const resolved = resolveTownPropSprite(sprites[placement.asset]);
    const frameImages = bakeSwayFrames(resolved.image, profile.maxBend, profile.power);
    const frameCaches: Array<TurntableCache | undefined> = new Array(frameImages.length);
    // 弯曲帧两侧留白让锚点横向偏移 maxBend，根部像素与静态精灵完全对齐。
    const anchorX = resolved.anchorX + profile.maxBend;
    const anchorY = resolved.anchorY;
    const neutralIndex = profile.maxBend;
    const neutralCache = createSpriteCache(frameImages[neutralIndex]!, { anchorX, anchorY });
    frameCaches[neutralIndex] = neutralCache;
    // 首帧与静态渲染一致，先挂中立帧。
    entity.cache = neutralCache;

    const prop: FlexibleProp = {
      x: placement.x,
      y: placement.y,
      flex: 1,
      freq: profile.freq,
      zeta: profile.zeta,
      // 从风的基准位置出发，避免第一帧从零弹到满幅弯曲。
      bx: SWAY_BASE_X,
      vbx: 0,
      by: SWAY_WIND[1] * WIND_BASE_FACTOR,
      vby: 0,
    };
    plants.push({
      state: { id: placement.id, bend: 0 },
      entity,
      profile,
      prop,
      frameImages,
      frameCaches,
      anchorX,
      anchorY,
      frameIndex: neutralIndex,
    });
  }

  const props = plants.map((plant) => plant.prop);
  const states = plants.map((plant) => plant.state);

  return {
    plants: states,
    step(timeSeconds: number, dtSeconds: number): void {
      // 没有植物时不必调用灵活道具步进。
      if (plants.length === 0) return;
      // 沿用 ply2d 的灵活道具步进：所有植物共享同一阵风，相位按索引自然错开。
      stepFlexibleProps(props, { t: timeSeconds, dt: dtSeconds, wind: SWAY_WIND });
      for (const plant of plants) {
        // 去掉风的基准偏移，只保留左右摆动量，再按植物类型换算成像素弯曲量。
        const offset = (plant.prop.bx ?? 0) - SWAY_BASE_X;
        const bend = Math.max(
          -plant.profile.maxBend,
          Math.min(plant.profile.maxBend, Math.round(offset * plant.profile.gain)),
        );
        plant.state.bend = bend;
        const frameIndex = bend + plant.profile.maxBend;
        // 弯曲帧没变就保持当前缓存，避免每帧重复赋值。
        if (frameIndex === plant.frameIndex) continue;
        // 懒创建弯曲帧缓存：只有真正摆到的帧才烘焙。
        let cache = plant.frameCaches[frameIndex];
        if (!cache) {
          cache = createSpriteCache(plant.frameImages[frameIndex]!, {
            anchorX: plant.anchorX,
            anchorY: plant.anchorY,
          });
          plant.frameCaches[frameIndex] = cache;
        }
        plant.entity.cache = cache;
        plant.frameIndex = frameIndex;
      }
    },
  };
}
