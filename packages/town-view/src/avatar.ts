/**
 * 分层化身素材目录：固定身体与脸部基础，再按固定顺序叠放服装、头发、胡须与头饰。
 * 所有层共用同一张 40×56 画布与底边中心锚点（脚下站位点），叠放时不需要逐层偏移。
 */
import type { AvatarSelection } from "@our-town/protocol";
import type { RgbaImage } from "ply2d";

export type { AvatarSelection };

/** 化身层精灵的统一画布宽度（逻辑像素）。 */
export const AVATAR_CANVAS_WIDTH = 40;

/** 化身层精灵的统一画布高度（逻辑像素）。 */
export const AVATAR_CANVAS_HEIGHT = 56;

/** 统一锚点横坐标：底边正中，与道具精灵的脚下站位点一致。 */
export const AVATAR_ANCHOR_X = AVATAR_CANVAS_WIDTH >> 1;

/** 统一锚点纵坐标：画布最底行。 */
export const AVATAR_ANCHOR_Y = AVATAR_CANVAS_HEIGHT - 1;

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
 * 计算名字与聊天气泡的头顶布局锚点，后续地图渲染直接复用同一规则：
 * 先按站位点与统一画布算出最高发型/头饰的顶边，再把名字与气泡依次往上排。
 */
export function computeAvatarOverheadLayout(
  standingY: number,
  nameHeightPx: number,
): AvatarOverheadLayout {
  // 画布顶行相对脚下站位点的屏幕上边：最高发型与头饰不会超过这一行。
  const overheadTopY = standingY - (AVATAR_ANCHOR_Y - AVATAR_OVERHEAD_TOP_ROW);
  // 名字底边与气泡底边都按含端点像素行计算，留白行数不含两端像素本身。
  const nameBottomY = overheadTopY - AVATAR_NAME_CLEARANCE - 1;
  const bubbleBottomY = nameBottomY - nameHeightPx - AVATAR_BUBBLE_CLEARANCE;
  return { nameBottomY, bubbleBottomY };
}

/** 从下到上的固定叠放顺序：基础身体与脸 → 服装 → 头发 → 胡须 → 头饰。 */
export const AVATAR_LAYER_ORDER = ["base", "outfit", "hair", "facial-hair", "headwear"] as const;

/** 层类型的联合类型。 */
export type AvatarLayerKind = (typeof AVATAR_LAYER_ORDER)[number];

/** 基础身体与脸部：所有化身共用的一件固定素材。 */
export const AVATAR_BASE = {
  assetId: "avatar-base",
  file: "sprite.png",
  label: "基础身体与脸部",
} as const;

/** 发型选项：每款发型对应一件分层素材，颜色变体按发色 id 取文件。 */
export const AVATAR_HAIR_STYLES = [
  { id: "short", label: "利落短发", assetId: "avatar-hair-short" },
  { id: "long", label: "及肩长发", assetId: "avatar-hair-long" },
  { id: "bun", label: "高丸子头", assetId: "avatar-hair-bun" },
  { id: "curly", label: "蓬松卷发", assetId: "avatar-hair-curly" },
  { id: "ponytail", label: "高马尾", assetId: "avatar-hair-ponytail" },
  { id: "buzz", label: "极短寸头", assetId: "avatar-hair-buzz" },
] as const;

/** 单款发型选项的结构。 */
export type AvatarHairStyleOption = (typeof AVATAR_HAIR_STYLES)[number];

/** 发型 id 的联合类型。 */
export type AvatarHairStyleId = AvatarHairStyleOption["id"];

/** 自然发色选项：只决定发色，从属于所选发型。 */
export const AVATAR_HAIR_COLORS = [
  { id: "ink", label: "墨黑" },
  { id: "brown", label: "深棕" },
  { id: "chestnut", label: "栗棕" },
  { id: "flax", label: "亚麻褐" },
] as const;

/** 发色 id 的联合类型。 */
export type AvatarHairColorId = (typeof AVATAR_HAIR_COLORS)[number]["id"];

/** 胡须状态选项：无胡须不叠层，其余状态各对应一件胡须层素材。 */
export const AVATAR_FACIAL_HAIRS = [
  { id: "clean", label: "无胡须", assetId: null },
  { id: "stubble", label: "胡茬", assetId: "avatar-facial-stubble" },
  { id: "mustache", label: "八字胡", assetId: "avatar-facial-mustache" },
  { id: "goatee", label: "山羊胡", assetId: "avatar-facial-goatee" },
  { id: "beard", label: "络腮胡", assetId: "avatar-facial-beard" },
] as const;

/** 胡须状态 id 的联合类型。 */
export type AvatarFacialHairId = (typeof AVATAR_FACIAL_HAIRS)[number]["id"];

/**
 * 头饰选项：无头饰不叠层，其余头饰各对应一件头饰层素材。
 * `hidesHairTop` 表示帽类盖住头顶：叠放时会把高出发顶的头发（发髻、马尾顶、卷发顶）
 * 裁到帽顶轮廓以下，避免头发穿出帽子；花环与兔耳发箍戴在头发上，不裁剪。
 */
export const AVATAR_HEADWEAR = [
  { id: "none", label: "无头饰", assetId: null, hidesHairTop: false },
  { id: "straw-hat", label: "宽檐草帽", assetId: "avatar-headwear-straw-hat", hidesHairTop: true },
  { id: "cap", label: "鸭舌帽", assetId: "avatar-headwear-cap", hidesHairTop: true },
  { id: "beanie", label: "针织毛线帽", assetId: "avatar-headwear-beanie", hidesHairTop: true },
  { id: "flower-crown", label: "花环", assetId: "avatar-headwear-flower-crown", hidesHairTop: false },
  { id: "headphones", label: "头戴耳机", assetId: "avatar-headwear-headphones", hidesHairTop: true },
  { id: "bunny-ears", label: "兔耳发箍", assetId: "avatar-headwear-bunny-ears", hidesHairTop: false },
] as const;

/** 头饰 id 的联合类型。 */
export type AvatarHeadwearId = (typeof AVATAR_HEADWEAR)[number]["id"];

/** 小镇服装选项：每款服装对应一件服装层素材，主色按主色 id 取文件。 */
export const AVATAR_OUTFITS = [
  { id: "gardener", label: "园丁背带围裙", assetId: "avatar-outfit-gardener" },
  { id: "fisher", label: "渔夫马甲", assetId: "avatar-outfit-fisher" },
  { id: "painter", label: "画家罩衫", assetId: "avatar-outfit-painter" },
  { id: "hiker", label: "旅人夹克", assetId: "avatar-outfit-hiker" },
  { id: "tea", label: "茶客长衫", assetId: "avatar-outfit-tea" },
  { id: "chef", label: "厨师围裙", assetId: "avatar-outfit-chef" },
] as const;

/** 服装 id 的联合类型。 */
export type AvatarOutfitId = (typeof AVATAR_OUTFITS)[number]["id"];

/** 衣服主色选项：只决定服装主面料颜色，从属于所选服装。 */
export const AVATAR_OUTFIT_COLORS = [
  { id: "moss", label: "苔绿" },
  { id: "navy", label: "藏青" },
  { id: "brick", label: "砖红" },
  { id: "ochre", label: "赭黄" },
  { id: "denim", label: "靛蓝" },
  { id: "plum", label: "紫褐" },
] as const;

/** 衣服主色 id 的联合类型。 */
export type AvatarOutfitColorId = (typeof AVATAR_OUTFIT_COLORS)[number]["id"];

/** 一套完整的化身选择；#21 持久化与协议校验直接使用这些 id。 */
// AvatarSelection 类型由协议统一导出，这里重新导出以保持 town-view 公共入口一致。
// （具体字段与可选项以 @our-town/protocol 的 AvatarSelectionSchema 为准。）

/** 默认选择：用于预览初始状态与外层测试构造，不代替首次激活时的必填选择。 */
export const AVATAR_DEFAULT_SELECTION: AvatarSelection = {
  hairStyle: "short",
  hairColor: "brown",
  facialHair: "clean",
  headwear: "none",
  outfit: "gardener",
  outfitColor: "moss",
};

/** 解析后的一层精灵：说明它是哪一层、来自哪件素材、对应素材库里的哪个文件。 */
export interface AvatarLayerSpec {
  /** 层类型，决定叠放顺序与位置。 */
  kind: AvatarLayerKind;
  /** 素材库里的素材 id，也是目录名。 */
  assetId: string;
  /** 素材目录里的文件名。 */
  file: string;
  /** 相对素材库根目录的路径，形如 `avatar-hair-short/sprite-brown.png`。 */
  path: string;
}

/** 已解码的一层精灵：目录解析出的层说明与对应像素图，叠放时靠层说明判断裁剪规则。 */
export interface AvatarLayerImage {
  /** 这一层的解析结果：层类型、素材 id 与文件名。 */
  spec: AvatarLayerSpec;
  /** 这一层对应文件的像素图，必须与统一画布同尺寸。 */
  image: RgbaImage;
}

/** 单件分层素材在素材库里的全部 id：与 manifest 里的 avatar-layer 条目一一对应。 */
export const AVATAR_ASSET_IDS = [
  AVATAR_BASE.assetId,
  ...AVATAR_HAIR_STYLES.map((option) => option.assetId),
  ...AVATAR_FACIAL_HAIRS.flatMap((option) => (option.assetId === null ? [] : [option.assetId])),
  ...AVATAR_HEADWEAR.flatMap((option) => (option.assetId === null ? [] : [option.assetId])),
  ...AVATAR_OUTFITS.map((option) => option.assetId),
] as const;

/** 有颜色变体的层：颜色文件统一命名成 `sprite-<颜色 id>.png`。 */
function colorVariantFile(colorId: string): string {
  return `sprite-${colorId}.png`;
}

/** 按选项 id 在目录里找一项；id 来自类型约束，找不到说明目录数据被改坏了。 */
function optionById<T extends { id: string }>(options: readonly T[], id: string, kind: string): T {
  const found = options.find((option) => option.id === id);
  if (!found) throw new RangeError(`化身目录里没有 ${kind} 选项 ${id}`);
  return found;
}

/**
 * 把一套化身选择解析成从下到上的层列表：基础身体与脸部永远在最底，
 * 服装与头发按颜色挑变体文件，无胡须与无头饰时不产生对应层。
 */
export function resolveAvatarLayers(selection: AvatarSelection): AvatarLayerSpec[] {
  const hairStyle = optionById(AVATAR_HAIR_STYLES, selection.hairStyle, "发型");
  optionById(AVATAR_HAIR_COLORS, selection.hairColor, "发色");
  const facialHair = optionById(AVATAR_FACIAL_HAIRS, selection.facialHair, "胡须");
  const headwear = optionById(AVATAR_HEADWEAR, selection.headwear, "头饰");
  const outfit = optionById(AVATAR_OUTFITS, selection.outfit, "服装");
  optionById(AVATAR_OUTFIT_COLORS, selection.outfitColor, "衣服主色");

  // 按固定叠放顺序收集每一层：服装盖住身体，头发盖住头顶，胡须在脸上，头饰最后戴上。
  const layers: AvatarLayerSpec[] = [
    {
      kind: "base",
      assetId: AVATAR_BASE.assetId,
      file: AVATAR_BASE.file,
      path: `${AVATAR_BASE.assetId}/${AVATAR_BASE.file}`,
    },
    {
      kind: "outfit",
      assetId: outfit.assetId,
      file: colorVariantFile(selection.outfitColor),
      path: `${outfit.assetId}/${colorVariantFile(selection.outfitColor)}`,
    },
    {
      kind: "hair",
      assetId: hairStyle.assetId,
      file: colorVariantFile(selection.hairColor),
      path: `${hairStyle.assetId}/${colorVariantFile(selection.hairColor)}`,
    },
  ];
  if (facialHair.assetId !== null) {
    layers.push({
      kind: "facial-hair",
      assetId: facialHair.assetId,
      file: "sprite.png",
      path: `${facialHair.assetId}/sprite.png`,
    });
  }
  if (headwear.assetId !== null) {
    layers.push({
      kind: "headwear",
      assetId: headwear.assetId,
      file: "sprite.png",
      path: `${headwear.assetId}/sprite.png`,
    });
  }
  return layers;
}

/** 按素材 id 查头饰选项。 */
function headwearOption(assetId: string): (typeof AVATAR_HEADWEAR)[number] | undefined {
  return AVATAR_HEADWEAR.find((option) => option.assetId === assetId);
}

/** 量出一张层精灵每一列最上方的不透明像素纵坐标；整列透明时记 undefined。 */
function columnTops(image: RgbaImage): (number | undefined)[] {
  const tops: (number | undefined)[] = [];
  for (let x = 0; x < image.width; x++) {
    let top: number | undefined;
    for (let y = 0; y < image.height; y++) {
      if ((image.data[(y * image.width + x) * 4 + 3] ?? 0) === 0) continue;
      top = y;
      break;
    }
    tops.push(top);
  }
  return tops;
}

/**
 * 把同一画布尺寸的若干层按传入顺序从下到上叠成一张透明底像素图，后传入的层盖住前面的层。
 * 所有层必须与统一画布同尺寸，避免锚点不一致导致错位；用来生成预览、运行渲染与验收叠放效果。
 * 叠放戴在头顶的帽类时，头发高于帽顶轮廓（同一列头饰最高点以上）的像素会被裁掉，避免发髻、马尾顶穿出帽子。
 */
export function composeAvatarLayers(layers: readonly AvatarLayerImage[]): RgbaImage {
  const output: RgbaImage = {
    width: AVATAR_CANVAS_WIDTH,
    height: AVATAR_CANVAS_HEIGHT,
    data: new Uint8ClampedArray(AVATAR_CANVAS_WIDTH * AVATAR_CANVAS_HEIGHT * 4),
  };
  // 先找到盖住头顶的头饰，用它每一列的最高点作为头发裁剪线；没有这类头饰时不裁剪。
  const crownHeadwear = layers.find(
    (layer) => layer.spec.kind === "headwear" && headwearOption(layer.spec.assetId)?.hidesHairTop === true,
  );
  const hairClipTops = crownHeadwear ? columnTops(crownHeadwear.image) : undefined;
  for (const layer of layers) {
    if (layer.image.width !== AVATAR_CANVAS_WIDTH || layer.image.height !== AVATAR_CANVAS_HEIGHT) {
      throw new RangeError(
        `化身层画布必须是 ${AVATAR_CANVAS_WIDTH}x${AVATAR_CANVAS_HEIGHT}，收到 ${layer.image.width}x${layer.image.height}`,
      );
    }
    const clipTops = layer.spec.kind === "hair" ? hairClipTops : undefined;
    for (let y = 0; y < AVATAR_CANVAS_HEIGHT; y++) {
      for (let x = 0; x < AVATAR_CANVAS_WIDTH; x++) {
        const top = clipTops?.[x];
        if (top !== undefined && y < top) continue;
        const i = (y * AVATAR_CANVAS_WIDTH + x) * 4;
        const alpha = layer.image.data[i + 3] ?? 0;
        if (alpha === 0) continue;
        // 层精灵都是硬边像素（alpha 为 255 或 0），直接覆盖下层像素即可。
        output.data[i] = layer.image.data[i] ?? 0;
        output.data[i + 1] = layer.image.data[i + 1] ?? 0;
        output.data[i + 2] = layer.image.data[i + 2] ?? 0;
        output.data[i + 3] = alpha;
      }
    }
  }
  return output;
}
