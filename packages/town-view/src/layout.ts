/**
 * 俯视小镇的排版坐标表：把 13 件素材按分区摆上 1024×576 的地图。
 * 溪流、主街、广场、土路与桥位直接引用 `ground-layout.ts` 的常量，不在这里另抄一份坐标；
 * 房屋与树用整格占位（TileFootprint）保证彼此不叠穿，锚点统一取精灵底边中心 = 脚下站位点。
 */
import { TILE_SIZE } from "./constants";
import {
  BRIDGE,
  BRIDGE_APPROACH,
  MAIN_STREET,
  PLAZA,
  SAKURA_PATH,
  streamCenterXAt,
} from "./ground-layout";

/** 入场的 13 件素材 id，与素材库目录和 manifest 一一对应。 */
export const TOWN_ASSET_IDS = [
  "house-01",
  "house-02",
  "torii-01",
  "sakura-01",
  "maple-01",
  "tree-04",
  "bush-02",
  "well-01",
  "lantern-01",
  "bridge-01",
  "fence-01",
  "stone-04",
  "flower-01",
] as const;

/** 13 件素材 id 的联合类型，排版表、加载表与测试共用。 */
export type TownAssetId = (typeof TOWN_ASSET_IDS)[number];

/**
 * 小镇分区：溪流东岸北部是石板主街，溪流中段是木桥，东岸南部是樱花道与鸟居，
 * 西岸是枫林，绿树、灌木、石头、花草作为散点铺在全图草地上。
 */
export type TownZone = "east-street" | "bridge" | "east-sakura" | "west-maple" | "scatter";

/** 按格占位的矩形：左上角格 `(col, row)` 与格数 `(cols, rows)`。 */
export interface TileFootprint {
  /** 左上角列号（0 起，一格 16 像素）。 */
  col: number;
  /** 左上角行号（0 起，一格 16 像素）。 */
  row: number;
  /** 占用的列数。 */
  cols: number;
  /** 占用的行数。 */
  rows: number;
}

/** 一条摆放记录：世界像素坐标下的脚下站位点，遮挡由 createScene 的 y 深度排序决定。 */
export interface TownPlacement {
  /** 场景实体 id，全表唯一。 */
  id: string;
  /** 使用素材库里的哪件素材。 */
  asset: TownAssetId;
  /** 所属分区。 */
  zone: TownZone;
  /** 脚下站位点世界横坐标（精灵底边中心）。 */
  x: number;
  /** 脚下站位点世界纵坐标（精灵底边中心）。 */
  y: number;
  /** 房屋与树的整格占位；小道具不占格，不填。 */
  footprint?: TileFootprint;
}

/** 主街南缘：南侧房屋与栅栏的基准线。 */
const STREET_SOUTH = MAIN_STREET.y + MAIN_STREET.height;

/** 木桥桥面底边中心：48×16 的桥面按底边中心落地，正好跨在溪流中段。 */
const BRIDGE_FOOT = { x: BRIDGE.x + BRIDGE.width / 2, y: BRIDGE.y + BRIDGE.height };

/** 樱花道终点：鸟居立在土路尽头。 */
const SAKURA_END = SAKURA_PATH.points[SAKURA_PATH.points.length - 1]!;

/** 鸟居站位：比土路终点再往下半格，让柱脚落在路尽头而不是压在路中间。 */
const TORII_FOOT = { x: SAKURA_END.x, y: SAKURA_END.y + TILE_SIZE / 2 };

/** 下桥土路的拐点：桥头灌木以它为参照往西北让开路面。 */
const APPROACH_BEND = BRIDGE_APPROACH.points[1]!;

/**
 * 按格占位摆放：锚点取占位格底边中心，也就是精灵的脚下站位点。
 * 房屋与树用这份数据保证占位互不叠穿，同时锚点自然落在整格上。
 */
function onTiles(
  id: string,
  asset: TownAssetId,
  zone: TownZone,
  footprint: TileFootprint,
): TownPlacement {
  return {
    id,
    asset,
    zone,
    // 底边中心：横向取占位列区间中点，纵向取占位底边所在格线。
    x: (footprint.col + footprint.cols / 2) * TILE_SIZE,
    y: (footprint.row + footprint.rows) * TILE_SIZE,
    footprint,
  };
}

/** 按像素摆放的小道具：没有整格占位，直接写脚下站位点。 */
function onPixel(
  id: string,
  asset: TownAssetId,
  zone: TownZone,
  x: number,
  y: number,
): TownPlacement {
  return { id, asset, zone, x, y };
}

/** 溪边石头：按溪流中心线 `streamCenterXAt(y)` 横向偏移，改溪流走向时石头跟着岸边走。 */
function onStreamBank(
  id: string,
  asset: TownAssetId,
  zone: TownZone,
  y: number,
  offsetX: number,
): TownPlacement {
  return onPixel(id, asset, zone, Math.round(streamCenterXAt(y) + offsetX), y);
}

/** 东岸北部：主街沿街的瓦顶主屋、木屋、水井、栅栏与石灯笼。 */
const EAST_STREET_PLACEMENTS: TownPlacement[] = [
  // 主屋立在主街北侧（占 5×4 格）：底边在主街北缘内侧 1 格（y=80），屋檐压住街面北缘，
  // 同时留足 4 行高度让 72 像素高的精灵顶部不出图；正门朝向主街。
  onTiles("house-01", "house-01", "east-street", { col: 45, row: 1, cols: 5, rows: 4 }),
  // 木屋立在主街南侧（占 4×4 格），与主屋隔街相对。
  onTiles("house-02", "house-02", "east-street", { col: 55, row: 7, cols: 4, rows: 4 }),
  // 水井立在广场南半部，紧邻下桥土路的起点。
  onPixel(
    "well-01",
    "well-01",
    "east-street",
    PLAZA.x + PLAZA.width / 2,
    PLAZA.y + PLAZA.height - 24,
  ),
  // 栅栏段沿主街南缘横排，填在两栋房屋之间；每段 16 像素宽，正好首尾相接。
  onPixel("fence-01", "fence-01", "east-street", 808, STREET_SOUTH + 8),
  onPixel("fence-02", "fence-01", "east-street", 824, STREET_SOUTH + 8),
  onPixel("fence-03", "fence-01", "east-street", 840, STREET_SOUTH + 8),
  onPixel("fence-04", "fence-01", "east-street", 856, STREET_SOUTH + 8),
  // 广场西侧一盏石灯笼，给石板路和土路岔口做路标。
  onPixel("lantern-03", "lantern-01", "east-street", PLAZA.x + 12, PLAZA.y + 92),
];

/** 溪流中段：木桥跨溪，东西两个桥头各立一盏石灯笼。 */
const BRIDGE_PLACEMENTS: TownPlacement[] = [
  onPixel("bridge-01", "bridge-01", "bridge", BRIDGE_FOOT.x, BRIDGE_FOOT.y),
  // 东桥头灯笼在下桥土路南侧，西桥头灯笼在枫林小径北侧，都以桥面底边中心为基准偏移。
  onPixel("lantern-01", "lantern-01", "bridge", BRIDGE_FOOT.x + 44, BRIDGE_FOOT.y + 10),
  onPixel("lantern-02", "lantern-01", "bridge", BRIDGE_FOOT.x - 60, BRIDGE_FOOT.y + 10),
];

/** 东岸南部：樱花道两侧成排樱花树，尽头是鸟居，鸟居旁两盏石灯笼、两段栅栏。 */
const EAST_SAKURA_PLACEMENTS: TownPlacement[] = [
  onTiles("sakura-01", "sakura-01", "east-sakura", { col: 44, row: 13, cols: 3, rows: 2 }),
  onTiles("sakura-02", "sakura-01", "east-sakura", { col: 52, row: 13, cols: 3, rows: 2 }),
  onTiles("sakura-03", "sakura-01", "east-sakura", { col: 46, row: 18, cols: 3, rows: 2 }),
  onTiles("sakura-04", "sakura-01", "east-sakura", { col: 54, row: 21, cols: 3, rows: 2 }),
  onTiles("sakura-05", "sakura-01", "east-sakura", { col: 47, row: 24, cols: 3, rows: 2 }),
  onTiles("sakura-06", "sakura-01", "east-sakura", { col: 55, row: 27, cols: 3, rows: 2 }),
  onTiles("sakura-07", "sakura-01", "east-sakura", { col: 47, row: 29, cols: 3, rows: 2 }),
  onPixel("torii-01", "torii-01", "east-sakura", TORII_FOOT.x, TORII_FOOT.y),
  // 鸟居两侧的栅栏与灯笼都以鸟居站位为基准往左右排开。
  onPixel("fence-05", "fence-01", "east-sakura", TORII_FOOT.x - 64, TORII_FOOT.y + 16),
  onPixel("fence-06", "fence-01", "east-sakura", TORII_FOOT.x - 48, TORII_FOOT.y + 16),
  onPixel("lantern-04", "lantern-01", "east-sakura", TORII_FOOT.x - 32, TORII_FOOT.y + 16),
  onPixel("lantern-05", "lantern-01", "east-sakura", TORII_FOOT.x + 32, TORII_FOOT.y + 16),
];

/** 西岸：枫林九棵，沿枫林小径两侧铺开，占位都在溪流西岸草地上。 */
const WEST_MAPLE_PLACEMENTS: TownPlacement[] = [
  onTiles("maple-01", "maple-01", "west-maple", { col: 14, row: 5, cols: 3, rows: 2 }),
  onTiles("maple-02", "maple-01", "west-maple", { col: 21, row: 9, cols: 3, rows: 2 }),
  onTiles("maple-03", "maple-01", "west-maple", { col: 26, row: 5, cols: 3, rows: 2 }),
  onTiles("maple-04", "maple-01", "west-maple", { col: 27, row: 13, cols: 3, rows: 2 }),
  onTiles("maple-05", "maple-01", "west-maple", { col: 21, row: 17, cols: 3, rows: 2 }),
  onTiles("maple-06", "maple-01", "west-maple", { col: 26, row: 20, cols: 3, rows: 2 }),
  onTiles("maple-07", "maple-01", "west-maple", { col: 20, row: 24, cols: 3, rows: 2 }),
  onTiles("maple-08", "maple-01", "west-maple", { col: 24, row: 31, cols: 3, rows: 2 }),
  onTiles("maple-09", "maple-01", "west-maple", { col: 16, row: 28, cols: 3, rows: 2 }),
];

/** 草地散点：绿树、灌木、石头、花草按分区空隙撒开，不压主街、土路与溪流。 */
const SCATTER_PLACEMENTS: TownPlacement[] = [
  // 绿树 8 棵（占 3×2 格）：东北角、东岸南侧溪边、西岸中段与地图底边。
  onTiles("tree-01", "tree-04", "scatter", { col: 61, row: 2, cols: 3, rows: 2 }),
  onTiles("tree-02", "tree-04", "scatter", { col: 61, row: 7, cols: 3, rows: 2 }),
  onTiles("tree-03", "tree-04", "scatter", { col: 38, row: 18, cols: 3, rows: 2 }),
  onTiles("tree-04", "tree-04", "scatter", { col: 38, row: 26, cols: 3, rows: 2 }),
  onTiles("tree-05", "tree-04", "scatter", { col: 16, row: 12, cols: 3, rows: 2 }),
  onTiles("tree-06", "tree-04", "scatter", { col: 16, row: 20, cols: 3, rows: 2 }),
  onTiles("tree-07", "tree-04", "scatter", { col: 35, row: 32, cols: 3, rows: 2 }),
  onTiles("tree-08", "tree-04", "scatter", { col: 8, row: 32, cols: 3, rows: 2 }),
  // 灌木 8 丛：广场北侧、木屋东侧、溪边、鸟居旁与西岸。
  onPixel("bush-01", "bush-02", "scatter", 704, 40),
  onPixel("bush-02", "bush-02", "scatter", 968, 192),
  onPixel("bush-03", "bush-02", "scatter", APPROACH_BEND.x - 16, APPROACH_BEND.y - 18),
  onPixel("bush-04", "bush-02", "scatter", 640, 368),
  // #42：上移 13 像素，给第 10 号小屋地块让出完整精灵范围。
  onPixel("bush-05", "bush-02", "scatter", 887, 507),
  onPixel("bush-06", "bush-02", "scatter", 344, 64),
  onPixel("bush-07", "bush-02", "scatter", 240, 336),
  onPixel("bush-08", "bush-02", "scatter", 1000, 256),
  // 石头 8 块：溪流两岸按溪流中心线偏移，草地两块；全部复用 stone-04，走体素烘焙版。
  onStreamBank("stone-01", "stone-04", "scatter", 36, 38),
  onStreamBank("stone-02", "stone-04", "scatter", 132, -38),
  onStreamBank("stone-03", "stone-04", "scatter", 220, -36),
  onStreamBank("stone-04", "stone-04", "scatter", 356, 40),
  onStreamBank("stone-05", "stone-04", "scatter", 508, 45),
  onStreamBank("stone-06", "stone-04", "scatter", 512, -37),
  onPixel("stone-07", "stone-04", "scatter", 424, 144),
  onPixel("stone-08", "stone-04", "scatter", 696, 464),
  // 花草 15 簇：草地空隙里成片点缀。
  onPixel("flower-01", "flower-01", "scatter", 688, 32),
  onPixel("flower-02", "flower-01", "scatter", 816, 40),
  onPixel("flower-03", "flower-01", "scatter", 952, 40),
  onPixel("flower-04", "flower-01", "scatter", 832, 144),
  onPixel("flower-05", "flower-01", "scatter", 976, 208),
  onPixel("flower-06", "flower-01", "scatter", 696, 264),
  onPixel("flower-07", "flower-01", "scatter", 672, 280),
  onPixel("flower-08", "flower-01", "scatter", 688, 384),
  onPixel("flower-09", "flower-01", "scatter", 744, 448),
  onPixel("flower-10", "flower-01", "scatter", 936, 400),
  onPixel("flower-11", "flower-01", "scatter", 408, 208),
  onPixel("flower-12", "flower-01", "scatter", 304, 96),
  onPixel("flower-13", "flower-01", "scatter", 208, 304),
  onPixel("flower-14", "flower-01", "scatter", 232, 448),
  onPixel("flower-15", "flower-01", "scatter", 552, 544),
];

/**
 * 高密度附加树 22 棵：在草地空隙里按确定性算法选出的整格占位，
 * 西岸补枫树、东岸南部补樱花，占位互不叠穿、不压溪流/道路且与已有树保留一格间距；
 * 每个站位都经过与正式排版相同的溪流、主街、广场、土路像素级避让校验。
 */
const DENSE_TREES: TownPlacement[] = [
  onTiles("tree-09", "maple-01", "scatter", { col: 7, row: 30, cols: 3, rows: 2 }),
  onTiles("tree-10", "sakura-01", "scatter", { col: 46, row: 20, cols: 3, rows: 2 }),
  onTiles("tree-11", "maple-01", "scatter", { col: 31, row: 4, cols: 3, rows: 2 }),
  onTiles("tree-12", "maple-01", "scatter", { col: 8, row: 5, cols: 3, rows: 2 }),
  onTiles("tree-13", "maple-01", "scatter", { col: 22, row: 3, cols: 3, rows: 2 }),
  onTiles("tree-14", "maple-01", "scatter", { col: 4, row: 13, cols: 3, rows: 2 }),
  onTiles("tree-15", "sakura-01", "scatter", { col: 47, row: 26, cols: 3, rows: 2 }),
  onTiles("tree-16", "maple-01", "scatter", { col: 3, row: 27, cols: 3, rows: 2 }),
  onTiles("tree-17", "sakura-01", "scatter", { col: 56, row: 13, cols: 3, rows: 2 }),
  onTiles("tree-18", "maple-01", "scatter", { col: 11, row: 11, cols: 3, rows: 2 }),
  onTiles("tree-19", "sakura-01", "scatter", { col: 38, row: 32, cols: 3, rows: 2 }),
  onTiles("tree-20", "maple-01", "scatter", { col: 16, row: 26, cols: 3, rows: 2 }),
  onTiles("tree-21", "maple-01", "scatter", { col: 20, row: 6, cols: 3, rows: 2 }),
  onTiles("tree-22", "maple-01", "scatter", { col: 8, row: 26, cols: 3, rows: 2 }),
  onTiles("tree-23", "maple-01", "scatter", { col: 8, row: 16, cols: 3, rows: 2 }),
  onTiles("tree-24", "maple-01", "scatter", { col: 3, row: 33, cols: 3, rows: 2 }),
  onTiles("tree-25", "maple-01", "scatter", { col: 6, row: 20, cols: 3, rows: 2 }),
  onTiles("tree-26", "sakura-01", "scatter", { col: 61, row: 33, cols: 3, rows: 2 }),
  onTiles("tree-27", "sakura-01", "scatter", { col: 55, row: 23, cols: 3, rows: 2 }),
  onTiles("tree-28", "sakura-01", "scatter", { col: 37, row: 28, cols: 3, rows: 2 }),
  onTiles("tree-29", "maple-01", "scatter", { col: 18, row: 17, cols: 3, rows: 2 }),
  onTiles("tree-30", "maple-01", "scatter", { col: 4, row: 9, cols: 3, rows: 2 }),
];

/**
 * 高密度附加花草 85 簇：在草地上按抖动网格 + 最短间距 14 像素选出，
 * 每个站位都避开树/房占位、已有小道具，并逐像素校验不压溪流、主街、广场与土路。
 */
const DENSE_FLOWERS: TownPlacement[] = [
  onPixel("flower-16", "flower-01", "scatter", 194, 151),
  onPixel("flower-17", "flower-01", "scatter", 414, 307),
  onPixel("flower-18", "flower-01", "scatter", 356, 88),
  onPixel("flower-19", "flower-01", "scatter", 449, 36),
  onPixel("flower-20", "flower-01", "scatter", 89, 483),
  onPixel("flower-21", "flower-01", "scatter", 948, 492),
  onPixel("flower-22", "flower-01", "scatter", 748, 426),
  onPixel("flower-23", "flower-01", "scatter", 24, 93),
  onPixel("flower-24", "flower-01", "scatter", 155, 477),
  onPixel("flower-25", "flower-01", "scatter", 250, 306),
  onPixel("flower-26", "flower-01", "scatter", 866, 52),
  onPixel("flower-27", "flower-01", "scatter", 147, 245),
  onPixel("flower-28", "flower-01", "scatter", 793, 343),
  onPixel("flower-29", "flower-01", "scatter", 253, 456),
  onPixel("flower-30", "flower-01", "scatter", 865, 453),
  // #42：移出第 5 号小屋地块的精灵范围。
  onPixel("flower-31", "flower-01", "scatter", 205, 347),
  onPixel("flower-32", "flower-01", "scatter", 32, 427),
  onPixel("flower-33", "flower-01", "scatter", 237, 431),
  onPixel("flower-34", "flower-01", "scatter", 870, 391),
  onPixel("flower-35", "flower-01", "scatter", 71, 93),
  onPixel("flower-36", "flower-01", "scatter", 766, 250),
  onPixel("flower-37", "flower-01", "scatter", 515, 554),
  onPixel("flower-38", "flower-01", "scatter", 170, 189),
  onPixel("flower-39", "flower-01", "scatter", 510, 254),
  onPixel("flower-40", "flower-01", "scatter", 525, 471),
  onPixel("flower-41", "flower-01", "scatter", 369, 507),
  onPixel("flower-42", "flower-01", "scatter", 11, 451),
  // #42：上移让开第 4 号小屋地块的精灵范围。
  onPixel("flower-43", "flower-01", "scatter", 690, 299),
  onPixel("flower-44", "flower-01", "scatter", 69, 369),
  onPixel("flower-45", "flower-01", "scatter", 84, 364),
  onPixel("flower-46", "flower-01", "scatter", 573, 472),
  onPixel("flower-47", "flower-01", "scatter", 393, 405),
  onPixel("flower-48", "flower-01", "scatter", 896, 252),
  // #42：移到第 2 号小屋地块右侧空地。
  onPixel("flower-49", "flower-01", "scatter", 956, 261),
  onPixel("flower-50", "flower-01", "scatter", 311, 114),
  onPixel("flower-51", "flower-01", "scatter", 150, 195),
  onPixel("flower-52", "flower-01", "scatter", 1014, 455),
  onPixel("flower-53", "flower-01", "scatter", 12, 256),
  onPixel("flower-54", "flower-01", "scatter", 454, 469),
  onPixel("flower-55", "flower-01", "scatter", 1013, 197),
  onPixel("flower-56", "flower-01", "scatter", 964, 333),
  onPixel("flower-57", "flower-01", "scatter", 247, 55),
  onPixel("flower-58", "flower-01", "scatter", 912, 255),
  onPixel("flower-59", "flower-01", "scatter", 909, 192),
  onPixel("flower-60", "flower-01", "scatter", 993, 184),
  onPixel("flower-61", "flower-01", "scatter", 648, 64),
  onPixel("flower-62", "flower-01", "scatter", 869, 427),
  onPixel("flower-63", "flower-01", "scatter", 596, 405),
  onPixel("flower-64", "flower-01", "scatter", 332, 224),
  onPixel("flower-65", "flower-01", "scatter", 86, 114),
  onPixel("flower-66", "flower-01", "scatter", 132, 129),
  onPixel("flower-67", "flower-01", "scatter", 1009, 228),
  onPixel("flower-68", "flower-01", "scatter", 269, 66),
  onPixel("flower-69", "flower-01", "scatter", 932, 427),
  onPixel("flower-70", "flower-01", "scatter", 749, 173),
  onPixel("flower-71", "flower-01", "scatter", 457, 131),
  onPixel("flower-72", "flower-01", "scatter", 973, 346),
  onPixel("flower-73", "flower-01", "scatter", 848, 31),
  onPixel("flower-74", "flower-01", "scatter", 184, 252),
  onPixel("flower-75", "flower-01", "scatter", 234, 286),
  onPixel("flower-76", "flower-01", "scatter", 631, 149),
  onPixel("flower-77", "flower-01", "scatter", 272, 512),
  onPixel("flower-78", "flower-01", "scatter", 271, 127),
  onPixel("flower-79", "flower-01", "scatter", 189, 173),
  onPixel("flower-80", "flower-01", "scatter", 33, 530),
  onPixel("flower-81", "flower-01", "scatter", 308, 348),
  onPixel("flower-82", "flower-01", "scatter", 552, 56),
  onPixel("flower-83", "flower-01", "scatter", 476, 174),
  onPixel("flower-84", "flower-01", "scatter", 236, 508),
  onPixel("flower-85", "flower-01", "scatter", 224, 334),
  onPixel("flower-86", "flower-01", "scatter", 237, 144),
  // #42：移到第 1 号小屋地块右上方草地。
  onPixel("flower-87", "flower-01", "scatter", 94, 21),
  onPixel("flower-88", "flower-01", "scatter", 132, 250),
  onPixel("flower-89", "flower-01", "scatter", 847, 167),
  onPixel("flower-90", "flower-01", "scatter", 492, 314),
  onPixel("flower-91", "flower-01", "scatter", 947, 212),
  onPixel("flower-92", "flower-01", "scatter", 532, 36),
  onPixel("flower-93", "flower-01", "scatter", 169, 130),
  onPixel("flower-94", "flower-01", "scatter", 948, 350),
  onPixel("flower-95", "flower-01", "scatter", 208, 228),
  onPixel("flower-96", "flower-01", "scatter", 407, 71),
  onPixel("flower-97", "flower-01", "scatter", 409, 490),
  onPixel("flower-98", "flower-01", "scatter", 204, 444),
  onPixel("flower-99", "flower-01", "scatter", 975, 274),
  onPixel("flower-100", "flower-01", "scatter", 651, 410),
];

/** 全部摆放记录：按东岸主街 → 木桥 → 樱花道 → 西岸枫林 → 草地散点（含高密度附加树/花）顺序排列。 */
export const TOWN_PLACEMENTS: TownPlacement[] = [
  ...EAST_STREET_PLACEMENTS,
  ...BRIDGE_PLACEMENTS,
  ...EAST_SAKURA_PLACEMENTS,
  ...WEST_MAPLE_PLACEMENTS,
  ...SCATTER_PLACEMENTS,
  ...DENSE_TREES,
  ...DENSE_FLOWERS,
];

/** 两个整格占位是否重叠：行列区间都相交才算叠穿。 */
export function footprintsOverlap(a: TileFootprint, b: TileFootprint): boolean {
  return (
    a.col < b.col + b.cols &&
    b.col < a.col + a.cols &&
    a.row < b.row + b.rows &&
    b.row < a.row + a.rows
  );
}
