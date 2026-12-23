/**
 * 俯视小镇的排版坐标表：把 13 件素材按分区摆上 1536×864 的地图。
 * 溪流、主街、石板广场、集市广场、池塘、土路与桥位直接引用 `ground-layout.ts` 的常量，
 * 不在这里另抄一份坐标；房屋与树用整格占位（TileFootprint）保证彼此不叠穿，
 * 锚点统一取精灵底边中心 = 脚下站位点。
 */
import { TILE_SIZE } from "./constants";
import {
  BRIDGE,
  BRIDGE_APPROACH,
  MAIN_STREET,
  MARKET_PLAZA,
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
 * 小镇分区：溪流东岸北部是石板主街，西端是石板广场，东南是集市广场；
 * 溪流中段是木桥，东岸南部是樱花道与鸟居，西岸是枫林与独立池塘，
 * 绿树、灌木、石头、花草作为散点铺在全图草地上。
 */
export type TownZone =
  | "east-street"
  | "stone-plaza"
  | "market-plaza"
  | "bridge"
  | "east-sakura"
  | "west-maple"
  | "pond"
  | "scatter";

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

/** 主街南缘：南侧栅栏的基准线。 */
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

/** 东岸主街：沿街的瓦顶主屋、木屋与主街南缘的栅栏。 */
const EAST_STREET_PLACEMENTS: TownPlacement[] = [
  // 主屋立在主街北侧（占 5×4 格）：边线在主街北缘内侧 1 格（y=112），屋檐压住街面北缘。
  onTiles("house-01", "house-01", "east-street", { col: 58, row: 3, cols: 5, rows: 4 }),
  // 木屋立在主街南侧（占 4×4 格），与主屋隔街相对。
  onTiles("house-02", "house-02", "east-street", { col: 62, row: 9, cols: 4, rows: 4 }),
  // 栅栏段沿主街南缘横排，填在石板广场与木屋之间；每段 16 像素宽，正好首尾相接。
  onPixel("fence-01", "fence-01", "east-street", 944, STREET_SOUTH + 8),
  onPixel("fence-02", "fence-01", "east-street", 960, STREET_SOUTH + 8),
  onPixel("fence-03", "fence-01", "east-street", 976, STREET_SOUTH + 8),
  onPixel("fence-04", "fence-01", "east-street", 1328, STREET_SOUTH + 8),
];

/** 石板广场：西侧一盏石灯笼，给石板路、土路与集市广场的岔口做路标。 */
const STONE_PLAZA_PLACEMENTS: TownPlacement[] = [
  onPixel("lantern-03", "lantern-01", "stone-plaza", PLAZA.x + 12, PLAZA.y + 92),
];

/** 集市广场：南侧水井、两角石灯笼与北缘两段栅栏做边界标记，中间保留开阔铺装。 */
const MARKET_PLAZA_PLACEMENTS: TownPlacement[] = [
  onPixel(
    "well-01",
    "well-01",
    "market-plaza",
    MARKET_PLAZA.x + MARKET_PLAZA.width / 2,
    MARKET_PLAZA.y + MARKET_PLAZA.height - 24,
  ),
  onPixel("lantern-06", "lantern-01", "market-plaza", 956, 400),
  onPixel("lantern-07", "lantern-01", "market-plaza", 1172, 400),
  onPixel("fence-07", "fence-01", "market-plaza", 1136, 256),
  onPixel("fence-08", "fence-01", "market-plaza", 1152, 256),
];

/** 溪流中段：木桥跨溪，东西两个桥头各立一盏石灯笼。 */
const BRIDGE_PLACEMENTS: TownPlacement[] = [
  onPixel("bridge-01", "bridge-01", "bridge", BRIDGE_FOOT.x, BRIDGE_FOOT.y),
  // 东西桥头灯笼各往岸边让开，避免压到下桥土路与枫林小径。
  onPixel("lantern-01", "lantern-01", "bridge", BRIDGE_FOOT.x + 60, BRIDGE_FOOT.y + 10),
  onPixel("lantern-02", "lantern-01", "bridge", BRIDGE_FOOT.x - 70, BRIDGE_FOOT.y + 10),
];

/** 东岸南部：樱花道两侧成排樱花树，尽头是鸟居，鸟居旁两盏石灯笼、两段栅栏。 */
const EAST_SAKURA_PLACEMENTS: TownPlacement[] = [
  onTiles("sakura-01", "sakura-01", "east-sakura", { col: 79, row: 13, cols: 3, rows: 2 }),
  onTiles("sakura-02", "sakura-01", "east-sakura", { col: 77, row: 10, cols: 3, rows: 2 }),
  onTiles("sakura-03", "sakura-01", "east-sakura", { col: 82, row: 12, cols: 3, rows: 2 }),
  onTiles("sakura-04", "sakura-01", "east-sakura", { col: 84, row: 9, cols: 3, rows: 2 }),
  onTiles("sakura-05", "sakura-01", "east-sakura", { col: 81, row: 19, cols: 3, rows: 2 }),
  onTiles("sakura-06", "sakura-01", "east-sakura", { col: 80, row: 16, cols: 3, rows: 2 }),
  onTiles("sakura-07", "sakura-01", "east-sakura", { col: 84, row: 17, cols: 3, rows: 2 }),
  onTiles("sakura-08", "sakura-01", "east-sakura", { col: 87, row: 19, cols: 3, rows: 2 }),
  onTiles("sakura-09", "sakura-01", "east-sakura", { col: 82, row: 23, cols: 3, rows: 2 }),
  onTiles("sakura-10", "sakura-01", "east-sakura", { col: 74, row: 24, cols: 3, rows: 2 }),
  onTiles("sakura-11", "sakura-01", "east-sakura", { col: 84, row: 20, cols: 3, rows: 2 }),
  onTiles("sakura-12", "sakura-01", "east-sakura", { col: 85, row: 24, cols: 3, rows: 2 }),
  onTiles("sakura-13", "sakura-01", "east-sakura", { col: 83, row: 29, cols: 3, rows: 2 }),
  onTiles("sakura-14", "sakura-01", "east-sakura", { col: 73, row: 30, cols: 3, rows: 2 }),
  onTiles("sakura-15", "sakura-01", "east-sakura", { col: 72, row: 27, cols: 3, rows: 2 }),
  onTiles("sakura-16", "sakura-01", "east-sakura", { col: 82, row: 26, cols: 3, rows: 2 }),
  onTiles("sakura-17", "sakura-01", "east-sakura", { col: 74, row: 33, cols: 3, rows: 2 }),
  onTiles("sakura-18", "sakura-01", "east-sakura", { col: 84, row: 33, cols: 3, rows: 2 }),
  onTiles("sakura-19", "sakura-01", "east-sakura", { col: 86, row: 28, cols: 3, rows: 2 }),
  onTiles("sakura-20", "sakura-01", "east-sakura", { col: 87, row: 34, cols: 3, rows: 2 }),
  onTiles("sakura-21", "sakura-01", "east-sakura", { col: 84, row: 36, cols: 3, rows: 2 }),
  onTiles("sakura-22", "sakura-01", "east-sakura", { col: 74, row: 36, cols: 3, rows: 2 }),
  onTiles("sakura-23", "sakura-01", "east-sakura", { col: 72, row: 41, cols: 3, rows: 2 }),
  onTiles("sakura-24", "sakura-01", "east-sakura", { col: 84, row: 41, cols: 3, rows: 2 }),
  onTiles("sakura-25", "sakura-01", "east-sakura", { col: 82, row: 46, cols: 3, rows: 2 }),
  onTiles("sakura-26", "sakura-01", "east-sakura", { col: 71, row: 45, cols: 3, rows: 2 }),
  onTiles("sakura-27", "sakura-01", "east-sakura", { col: 75, row: 39, cols: 3, rows: 2 }),
  onTiles("sakura-28", "sakura-01", "east-sakura", { col: 81, row: 42, cols: 3, rows: 2 }),
  onTiles("sakura-29", "sakura-01", "east-sakura", { col: 73, row: 48, cols: 3, rows: 2 }),
  onTiles("sakura-30", "sakura-01", "east-sakura", { col: 82, row: 50, cols: 3, rows: 2 }),
  onTiles("sakura-31", "sakura-01", "east-sakura", { col: 85, row: 45, cols: 3, rows: 2 }),
  onTiles("sakura-32", "sakura-01", "east-sakura", { col: 72, row: 51, cols: 3, rows: 2 }),
  onPixel("torii-01", "torii-01", "east-sakura", TORII_FOOT.x, TORII_FOOT.y),
  // 鸟居两侧的栅栏与灯笼都以鸟居站位为基准往左右排开。
  onPixel("fence-05", "fence-01", "east-sakura", TORII_FOOT.x - 64, TORII_FOOT.y + 16),
  onPixel("fence-06", "fence-01", "east-sakura", TORII_FOOT.x - 48, TORII_FOOT.y + 16),
  onPixel("lantern-04", "lantern-01", "east-sakura", TORII_FOOT.x - 32, TORII_FOOT.y + 16),
  onPixel("lantern-05", "lantern-01", "east-sakura", TORII_FOOT.x + 32, TORII_FOOT.y + 16),
];

/** 西岸：枫林 54 棵，沿枫林小径与西岸草地铺开，占位都在溪流西岸。 */
const WEST_MAPLE_PLACEMENTS: TownPlacement[] = [
  onTiles("maple-01", "maple-01", "west-maple", { col: 37, row: 40, cols: 3, rows: 2 }),
  onTiles("maple-02", "maple-01", "west-maple", { col: 0, row: 2, cols: 3, rows: 2 }),
  onTiles("maple-03", "maple-01", "west-maple", { col: 0, row: 51, cols: 3, rows: 2 }),
  onTiles("maple-04", "maple-01", "west-maple", { col: 39, row: 2, cols: 3, rows: 2 }),
  onTiles("maple-05", "maple-01", "west-maple", { col: 13, row: 27, cols: 3, rows: 2 }),
  onTiles("maple-06", "maple-01", "west-maple", { col: 20, row: 8, cols: 3, rows: 2 }),
  onTiles("maple-07", "maple-01", "west-maple", { col: 20, row: 51, cols: 3, rows: 2 }),
  onTiles("maple-08", "maple-01", "west-maple", { col: 40, row: 21, cols: 3, rows: 2 }),
  onTiles("maple-09", "maple-01", "west-maple", { col: 0, row: 18, cols: 3, rows: 2 }),
  onTiles("maple-10", "maple-01", "west-maple", { col: 0, row: 35, cols: 3, rows: 2 }),
  onTiles("maple-11", "maple-01", "west-maple", { col: 28, row: 29, cols: 3, rows: 2 }),
  onTiles("maple-12", "maple-01", "west-maple", { col: 12, row: 40, cols: 3, rows: 2 }),
  onTiles("maple-13", "maple-01", "west-maple", { col: 28, row: 17, cols: 3, rows: 2 }),
  onTiles("maple-14", "maple-01", "west-maple", { col: 32, row: 51, cols: 3, rows: 2 }),
  onTiles("maple-15", "maple-01", "west-maple", { col: 11, row: 15, cols: 3, rows: 2 }),
  onTiles("maple-16", "maple-01", "west-maple", { col: 11, row: 2, cols: 3, rows: 2 }),
  onTiles("maple-17", "maple-01", "west-maple", { col: 44, row: 11, cols: 3, rows: 2 }),
  onTiles("maple-18", "maple-01", "west-maple", { col: 28, row: 2, cols: 3, rows: 2 }),
  onTiles("maple-19", "maple-01", "west-maple", { col: 20, row: 35, cols: 3, rows: 2 }),
  onTiles("maple-20", "maple-01", "west-maple", { col: 19, row: 20, cols: 3, rows: 2 }),
  onTiles("maple-21", "maple-01", "west-maple", { col: 34, row: 10, cols: 3, rows: 2 }),
  onTiles("maple-22", "maple-01", "west-maple", { col: 4, row: 27, cols: 3, rows: 2 }),
  onTiles("maple-23", "maple-01", "west-maple", { col: 4, row: 10, cols: 3, rows: 2 }),
  onTiles("maple-24", "maple-01", "west-maple", { col: 4, row: 43, cols: 3, rows: 2 }),
  onTiles("maple-25", "maple-01", "west-maple", { col: 29, row: 37, cols: 3, rows: 2 }),
  onTiles("maple-26", "maple-01", "west-maple", { col: 33, row: 23, cols: 3, rows: 2 }),
  onTiles("maple-27", "maple-01", "west-maple", { col: 13, row: 48, cols: 3, rows: 2 }),
  onTiles("maple-28", "maple-01", "west-maple", { col: 46, row: 4, cols: 3, rows: 2 }),
  onTiles("maple-29", "maple-01", "west-maple", { col: 21, row: 27, cols: 3, rows: 2 }),
  onTiles("maple-30", "maple-01", "west-maple", { col: 9, row: 33, cols: 3, rows: 2 }),
  onTiles("maple-31", "maple-01", "west-maple", { col: 27, row: 9, cols: 3, rows: 2 }),
  onTiles("maple-32", "maple-01", "west-maple", { col: 7, row: 21, cols: 3, rows: 2 }),
  onTiles("maple-33", "maple-01", "west-maple", { col: 37, row: 47, cols: 3, rows: 2 }),
  onTiles("maple-34", "maple-01", "west-maple", { col: 26, row: 23, cols: 3, rows: 2 }),
  onTiles("maple-35", "maple-01", "west-maple", { col: 39, row: 15, cols: 3, rows: 2 }),
  onTiles("maple-36", "maple-01", "west-maple", { col: 17, row: 14, cols: 3, rows: 2 }),
  onTiles("maple-37", "maple-01", "west-maple", { col: 10, row: 9, cols: 3, rows: 2 }),
  onTiles("maple-38", "maple-01", "west-maple", { col: 34, row: 29, cols: 3, rows: 2 }),
  onTiles("maple-39", "maple-01", "west-maple", { col: 26, row: 50, cols: 3, rows: 2 }),
  onTiles("maple-40", "maple-01", "west-maple", { col: 17, row: 2, cols: 3, rows: 2 }),
  onTiles("maple-41", "maple-01", "west-maple", { col: 5, row: 37, cols: 3, rows: 2 }),
  onTiles("maple-42", "maple-01", "west-maple", { col: 15, row: 33, cols: 3, rows: 2 }),
  onTiles("maple-43", "maple-01", "west-maple", { col: 5, row: 49, cols: 3, rows: 2 }),
  onTiles("maple-44", "maple-01", "west-maple", { col: 31, row: 6, cols: 3, rows: 2 }),
  onTiles("maple-45", "maple-01", "west-maple", { col: 38, row: 35, cols: 3, rows: 2 }),
  onTiles("maple-46", "maple-01", "west-maple", { col: 40, row: 7, cols: 3, rows: 2 }),
  onTiles("maple-47", "maple-01", "west-maple", { col: 25, row: 34, cols: 3, rows: 2 }),
  onTiles("maple-48", "maple-01", "west-maple", { col: 12, row: 22, cols: 3, rows: 2 }),
  onTiles("maple-49", "maple-01", "west-maple", { col: 0, row: 40, cols: 3, rows: 2 }),
  onTiles("maple-50", "maple-01", "west-maple", { col: 0, row: 13, cols: 3, rows: 2 }),
  onTiles("maple-51", "maple-01", "west-maple", { col: 0, row: 46, cols: 3, rows: 2 }),
  onTiles("maple-52", "maple-01", "west-maple", { col: 0, row: 7, cols: 3, rows: 2 }),
  onTiles("maple-53", "maple-01", "west-maple", { col: 4, row: 32, cols: 3, rows: 2 }),
  onTiles("maple-54", "maple-01", "west-maple", { col: 31, row: 46, cols: 3, rows: 2 }),
];

/** 池塘：岸边一丛灌木与两块石头做点缀，水面与岸线本身不压任何精灵。 */
const POND_PLACEMENTS: TownPlacement[] = [
  onPixel("bush-04", "bush-02", "pond", 520, 700),
  onPixel("stone-09", "stone-04", "pond", 252, 706),
  onPixel("stone-10", "stone-04", "pond", 512, 672),
];

/** 草地散点：绿树、灌木、石头与花草按分区空隙撒开，不压主街、广场、池塘、土路与溪流。 */
const SCATTER_PLACEMENTS: TownPlacement[] = [
  // 绿树 18 棵（占 3×2 格）：全图草地空隙里均匀散开。
  onTiles("tree-01", "tree-04", "scatter", { col: 55, row: 31, cols: 3, rows: 2 }),
  onTiles("tree-02", "tree-04", "scatter", { col: 54, row: 49, cols: 3, rows: 2 }),
  onTiles("tree-03", "tree-04", "scatter", { col: 59, row: 12, cols: 3, rows: 2 }),
  onTiles("tree-04", "tree-04", "scatter", { col: 93, row: 2, cols: 3, rows: 2 }),
  onTiles("tree-05", "tree-04", "scatter", { col: 48, row: 40, cols: 3, rows: 2 }),
  onTiles("tree-06", "tree-04", "scatter", { col: 61, row: 41, cols: 3, rows: 2 }),
  onTiles("tree-07", "tree-04", "scatter", { col: 93, row: 51, cols: 3, rows: 2 }),
  onTiles("tree-08", "tree-04", "scatter", { col: 55, row: 21, cols: 3, rows: 2 }),
  onTiles("tree-09", "tree-04", "scatter", { col: 45, row: 51, cols: 3, rows: 2 }),
  onTiles("tree-10", "tree-04", "scatter", { col: 55, row: 2, cols: 3, rows: 2 }),
  onTiles("tree-11", "tree-04", "scatter", { col: 63, row: 50, cols: 3, rows: 2 }),
  onTiles("tree-12", "tree-04", "scatter", { col: 93, row: 41, cols: 3, rows: 2 }),
  onTiles("tree-13", "tree-04", "scatter", { col: 93, row: 13, cols: 3, rows: 2 }),
  onTiles("tree-14", "tree-04", "scatter", { col: 75, row: 2, cols: 3, rows: 2 }),
  onTiles("tree-15", "tree-04", "scatter", { col: 63, row: 28, cols: 3, rows: 2 }),
  onTiles("tree-16", "tree-04", "scatter", { col: 49, row: 26, cols: 3, rows: 2 }),
  onTiles("tree-17", "tree-04", "scatter", { col: 93, row: 25, cols: 3, rows: 2 }),
  onTiles("tree-18", "tree-04", "scatter", { col: 83, row: 2, cols: 3, rows: 2 }),
  // 灌木 7 丛：广场北侧、溪边、桥头、鸟居旁与西岸。
  onPixel("bush-01", "bush-02", "scatter", 1112, 228),
  onPixel("bush-02", "bush-02", "scatter", 848, 196),
  onPixel("bush-03", "bush-02", "scatter", APPROACH_BEND.x - 16, APPROACH_BEND.y - 18),
  onPixel("bush-05", "bush-02", "scatter", 1200, 740),
  onPixel("bush-06", "bush-02", "scatter", 260, 120),
  onPixel("bush-07", "bush-02", "scatter", 260, 340),
  onPixel("bush-08", "bush-02", "scatter", 1490, 180),
  // 石头 8 块：溪流两岸按溪流中心线偏移，草地两块；全部复用 stone-04，走体素烘焙版。
  onStreamBank("stone-01", "stone-04", "scatter", 40, 42),
  onStreamBank("stone-02", "stone-04", "scatter", 150, -42),
  onStreamBank("stone-03", "stone-04", "scatter", 250, -40),
  onStreamBank("stone-04", "stone-04", "scatter", 360, 44),
  onStreamBank("stone-05", "stone-04", "scatter", 508, 45),
  onStreamBank("stone-06", "stone-04", "scatter", 560, -42),
  onPixel("stone-07", "stone-04", "scatter", 520, 180),
  onPixel("stone-08", "stone-04", "scatter", 1210, 430),
];

/**
 * 高密度花草 225 簇：按确定性算法在草地空隙里选出，
 * 每个站位都避开树/房占位、已有小道具与 16 个小屋地块，
 * 并逐像素校验不压溪流、岸线、池塘、主街、三个广场与土路。
 */
const DENSE_FLOWERS: TownPlacement[] = [
  onPixel("flower-001", "flower-01", "scatter", 1171, 598),
  onPixel("flower-002", "flower-01", "scatter", 796, 800),
  onPixel("flower-003", "flower-01", "scatter", 1331, 166),
  onPixel("flower-004", "flower-01", "scatter", 129, 110),
  onPixel("flower-005", "flower-01", "scatter", 889, 735),
  onPixel("flower-006", "flower-01", "scatter", 29, 387),
  onPixel("flower-007", "flower-01", "scatter", 165, 454),
  onPixel("flower-008", "flower-01", "scatter", 1217, 324),
  onPixel("flower-009", "flower-01", "scatter", 1527, 148),
  onPixel("flower-010", "flower-01", "scatter", 213, 541),
  onPixel("flower-011", "flower-01", "scatter", 952, 474),
  onPixel("flower-012", "flower-01", "scatter", 1376, 776),
  onPixel("flower-013", "flower-01", "scatter", 1264, 732),
  onPixel("flower-014", "flower-01", "scatter", 854, 642),
  onPixel("flower-015", "flower-01", "scatter", 301, 619),
  onPixel("flower-016", "flower-01", "scatter", 1128, 722),
  onPixel("flower-017", "flower-01", "scatter", 829, 528),
  onPixel("flower-018", "flower-01", "scatter", 494, 545),
  onPixel("flower-019", "flower-01", "scatter", 1066, 90),
  onPixel("flower-020", "flower-01", "scatter", 1466, 409),
  onPixel("flower-021", "flower-01", "scatter", 24, 404),
  onPixel("flower-022", "flower-01", "scatter", 483, 398),
  onPixel("flower-023", "flower-01", "scatter", 1416, 432),
  onPixel("flower-024", "flower-01", "scatter", 601, 470),
  onPixel("flower-025", "flower-01", "scatter", 560, 634),
  onPixel("flower-026", "flower-01", "scatter", 1298, 386),
  onPixel("flower-027", "flower-01", "scatter", 1282, 317),
  onPixel("flower-028", "flower-01", "scatter", 90, 378),
  onPixel("flower-029", "flower-01", "scatter", 1453, 629),
  onPixel("flower-030", "flower-01", "scatter", 576, 337),
  onPixel("flower-031", "flower-01", "scatter", 688, 175),
  onPixel("flower-032", "flower-01", "scatter", 1503, 87),
  onPixel("flower-033", "flower-01", "scatter", 941, 467),
  onPixel("flower-034", "flower-01", "scatter", 89, 483),
  onPixel("flower-035", "flower-01", "scatter", 948, 614),
  onPixel("flower-036", "flower-01", "scatter", 1279, 852),
  onPixel("flower-037", "flower-01", "scatter", 406, 800),
  onPixel("flower-038", "flower-01", "scatter", 1129, 783),
  onPixel("flower-039", "flower-01", "scatter", 1080, 466),
  onPixel("flower-040", "flower-01", "scatter", 521, 651),
  onPixel("flower-041", "flower-01", "scatter", 1523, 108),
  onPixel("flower-042", "flower-01", "scatter", 247, 604),
  onPixel("flower-043", "flower-01", "scatter", 1479, 198),
  onPixel("flower-044", "flower-01", "scatter", 1414, 126),
  onPixel("flower-045", "flower-01", "scatter", 679, 529),
  onPixel("flower-046", "flower-01", "scatter", 1145, 862),
  onPixel("flower-047", "flower-01", "scatter", 965, 817),
  onPixel("flower-048", "flower-01", "scatter", 597, 806),
  onPixel("flower-049", "flower-01", "scatter", 461, 325),
  onPixel("flower-050", "flower-01", "scatter", 1224, 699),
  onPixel("flower-051", "flower-01", "scatter", 310, 408),
  onPixel("flower-052", "flower-01", "scatter", 731, 288),
  onPixel("flower-053", "flower-01", "scatter", 193, 764),
  onPixel("flower-054", "flower-01", "scatter", 1416, 185),
  onPixel("flower-055", "flower-01", "scatter", 1383, 365),
  onPixel("flower-056", "flower-01", "scatter", 716, 822),
  onPixel("flower-057", "flower-01", "scatter", 621, 189),
  onPixel("flower-058", "flower-01", "scatter", 577, 255),
  onPixel("flower-059", "flower-01", "scatter", 1234, 434),
  onPixel("flower-060", "flower-01", "scatter", 148, 495),
  onPixel("flower-061", "flower-01", "scatter", 287, 484),
  onPixel("flower-062", "flower-01", "scatter", 275, 742),
  onPixel("flower-063", "flower-01", "scatter", 1093, 649),
  onPixel("flower-064", "flower-01", "scatter", 860, 507),
  onPixel("flower-065", "flower-01", "scatter", 602, 849),
  onPixel("flower-066", "flower-01", "scatter", 237, 109),
  onPixel("flower-067", "flower-01", "scatter", 375, 223),
  onPixel("flower-068", "flower-01", "scatter", 293, 89),
  onPixel("flower-069", "flower-01", "scatter", 527, 297),
  onPixel("flower-070", "flower-01", "scatter", 835, 730),
  onPixel("flower-071", "flower-01", "scatter", 981, 780),
  onPixel("flower-072", "flower-01", "scatter", 77, 648),
  onPixel("flower-073", "flower-01", "scatter", 1423, 712),
  onPixel("flower-074", "flower-01", "scatter", 496, 815),
  onPixel("flower-075", "flower-01", "scatter", 1429, 495),
  onPixel("flower-076", "flower-01", "scatter", 1035, 716),
  onPixel("flower-077", "flower-01", "scatter", 503, 327),
  onPixel("flower-078", "flower-01", "scatter", 95, 649),
  onPixel("flower-079", "flower-01", "scatter", 1381, 827),
  onPixel("flower-080", "flower-01", "scatter", 851, 414),
  onPixel("flower-081", "flower-01", "scatter", 675, 165),
  onPixel("flower-082", "flower-01", "scatter", 1439, 181),
  onPixel("flower-083", "flower-01", "scatter", 1495, 626),
  onPixel("flower-084", "flower-01", "scatter", 1420, 697),
  onPixel("flower-085", "flower-01", "scatter", 681, 70),
  onPixel("flower-086", "flower-01", "scatter", 184, 639),
  onPixel("flower-087", "flower-01", "scatter", 1199, 281),
  onPixel("flower-088", "flower-01", "scatter", 922, 598),
  onPixel("flower-089", "flower-01", "scatter", 78, 24),
  onPixel("flower-090", "flower-01", "scatter", 595, 22),
  onPixel("flower-091", "flower-01", "scatter", 428, 488),
  onPixel("flower-092", "flower-01", "scatter", 1429, 401),
  onPixel("flower-093", "flower-01", "scatter", 1086, 792),
  onPixel("flower-094", "flower-01", "scatter", 1464, 826),
  onPixel("flower-095", "flower-01", "scatter", 147, 437),
  onPixel("flower-096", "flower-01", "scatter", 905, 424),
  onPixel("flower-097", "flower-01", "scatter", 710, 307),
  onPixel("flower-098", "flower-01", "scatter", 829, 378),
  onPixel("flower-099", "flower-01", "scatter", 288, 613),
  onPixel("flower-100", "flower-01", "scatter", 397, 207),
  onPixel("flower-101", "flower-01", "scatter", 297, 500),
  onPixel("flower-102", "flower-01", "scatter", 597, 605),
  onPixel("flower-103", "flower-01", "scatter", 950, 812),
  onPixel("flower-104", "flower-01", "scatter", 718, 33),
  onPixel("flower-105", "flower-01", "scatter", 859, 585),
  onPixel("flower-106", "flower-01", "scatter", 1417, 606),
  onPixel("flower-107", "flower-01", "scatter", 792, 528),
  onPixel("flower-108", "flower-01", "scatter", 1517, 184),
  onPixel("flower-109", "flower-01", "scatter", 388, 145),
  onPixel("flower-110", "flower-01", "scatter", 299, 150),
  onPixel("flower-111", "flower-01", "scatter", 948, 562),
  onPixel("flower-112", "flower-01", "scatter", 626, 364),
  onPixel("flower-113", "flower-01", "scatter", 419, 222),
  onPixel("flower-114", "flower-01", "scatter", 962, 638),
  onPixel("flower-115", "flower-01", "scatter", 878, 583),
  onPixel("flower-116", "flower-01", "scatter", 1125, 824),
  onPixel("flower-117", "flower-01", "scatter", 583, 794),
  onPixel("flower-118", "flower-01", "scatter", 604, 235),
  onPixel("flower-119", "flower-01", "scatter", 426, 505),
  onPixel("flower-120", "flower-01", "scatter", 1516, 528),
  onPixel("flower-121", "flower-01", "scatter", 1239, 229),
  onPixel("flower-122", "flower-01", "scatter", 875, 700),
  onPixel("flower-123", "flower-01", "scatter", 916, 640),
  onPixel("flower-124", "flower-01", "scatter", 795, 852),
  onPixel("flower-125", "flower-01", "scatter", 28, 449),
  onPixel("flower-126", "flower-01", "scatter", 473, 786),
  onPixel("flower-127", "flower-01", "scatter", 512, 427),
  onPixel("flower-128", "flower-01", "scatter", 535, 21),
  onPixel("flower-129", "flower-01", "scatter", 1032, 573),
  onPixel("flower-130", "flower-01", "scatter", 1132, 646),
  onPixel("flower-131", "flower-01", "scatter", 1081, 839),
  onPixel("flower-132", "flower-01", "scatter", 861, 346),
  onPixel("flower-133", "flower-01", "scatter", 124, 709),
  onPixel("flower-134", "flower-01", "scatter", 118, 863),
  onPixel("flower-135", "flower-01", "scatter", 873, 625),
  onPixel("flower-136", "flower-01", "scatter", 1473, 127),
  onPixel("flower-137", "flower-01", "scatter", 1104, 738),
  onPixel("flower-138", "flower-01", "scatter", 1196, 84),
  onPixel("flower-139", "flower-01", "scatter", 828, 860),
  onPixel("flower-140", "flower-01", "scatter", 777, 686),
  onPixel("flower-141", "flower-01", "scatter", 633, 610),
  onPixel("flower-142", "flower-01", "scatter", 1484, 17),
  onPixel("flower-143", "flower-01", "scatter", 966, 437),
  onPixel("flower-144", "flower-01", "scatter", 729, 692),
  onPixel("flower-145", "flower-01", "scatter", 452, 430),
  onPixel("flower-146", "flower-01", "scatter", 1060, 600),
  onPixel("flower-147", "flower-01", "scatter", 15, 501),
  onPixel("flower-148", "flower-01", "scatter", 1260, 596),
  onPixel("flower-149", "flower-01", "scatter", 326, 782),
  onPixel("flower-150", "flower-01", "scatter", 932, 734),
  onPixel("flower-151", "flower-01", "scatter", 212, 604),
  onPixel("flower-152", "flower-01", "scatter", 1253, 857),
  onPixel("flower-153", "flower-01", "scatter", 1203, 352),
  onPixel("flower-154", "flower-01", "scatter", 518, 526),
  onPixel("flower-155", "flower-01", "scatter", 399, 451),
  onPixel("flower-156", "flower-01", "scatter", 1144, 658),
  onPixel("flower-157", "flower-01", "scatter", 397, 130),
  onPixel("flower-158", "flower-01", "scatter", 1511, 148),
  onPixel("flower-159", "flower-01", "scatter", 865, 419),
  onPixel("flower-160", "flower-01", "scatter", 703, 58),
  onPixel("flower-161", "flower-01", "scatter", 1066, 858),
  onPixel("flower-162", "flower-01", "scatter", 1085, 94),
  onPixel("flower-163", "flower-01", "scatter", 160, 760),
  onPixel("flower-164", "flower-01", "scatter", 1150, 511),
  onPixel("flower-165", "flower-01", "scatter", 1465, 18),
  onPixel("flower-166", "flower-01", "scatter", 771, 743),
  onPixel("flower-167", "flower-01", "scatter", 1458, 93),
  onPixel("flower-168", "flower-01", "scatter", 526, 602),
  onPixel("flower-169", "flower-01", "scatter", 381, 163),
  onPixel("flower-170", "flower-01", "scatter", 914, 444),
  onPixel("flower-171", "flower-01", "scatter", 428, 448),
  onPixel("flower-172", "flower-01", "scatter", 785, 783),
  onPixel("flower-173", "flower-01", "scatter", 723, 262),
  onPixel("flower-174", "flower-01", "scatter", 49, 706),
  onPixel("flower-175", "flower-01", "scatter", 987, 827),
  onPixel("flower-176", "flower-01", "scatter", 1346, 860),
  onPixel("flower-177", "flower-01", "scatter", 1175, 88),
  onPixel("flower-178", "flower-01", "scatter", 182, 358),
  onPixel("flower-179", "flower-01", "scatter", 231, 482),
  onPixel("flower-180", "flower-01", "scatter", 954, 728),
  onPixel("flower-181", "flower-01", "scatter", 1235, 506),
  onPixel("flower-182", "flower-01", "scatter", 314, 184),
  onPixel("flower-183", "flower-01", "scatter", 340, 189),
  onPixel("flower-184", "flower-01", "scatter", 951, 582),
  onPixel("flower-185", "flower-01", "scatter", 176, 304),
  onPixel("flower-186", "flower-01", "scatter", 74, 304),
  onPixel("flower-187", "flower-01", "scatter", 84, 267),
  onPixel("flower-188", "flower-01", "scatter", 1015, 777),
  onPixel("flower-189", "flower-01", "scatter", 400, 334),
  onPixel("flower-190", "flower-01", "scatter", 500, 398),
  onPixel("flower-191", "flower-01", "scatter", 879, 556),
  onPixel("flower-192", "flower-01", "scatter", 609, 861),
  onPixel("flower-193", "flower-01", "scatter", 1073, 768),
  onPixel("flower-194", "flower-01", "scatter", 384, 348),
  onPixel("flower-195", "flower-01", "scatter", 1486, 553),
  onPixel("flower-196", "flower-01", "scatter", 771, 617),
  onPixel("flower-197", "flower-01", "scatter", 988, 24),
  onPixel("flower-198", "flower-01", "scatter", 1418, 653),
  onPixel("flower-199", "flower-01", "scatter", 233, 283),
  onPixel("flower-200", "flower-01", "scatter", 158, 648),
  onPixel("flower-201", "flower-01", "scatter", 913, 689),
  onPixel("flower-202", "flower-01", "scatter", 571, 836),
  onPixel("flower-203", "flower-01", "scatter", 85, 563),
  onPixel("flower-204", "flower-01", "scatter", 1380, 851),
  onPixel("flower-205", "flower-01", "scatter", 228, 588),
  onPixel("flower-206", "flower-01", "scatter", 265, 294),
  onPixel("flower-207", "flower-01", "scatter", 272, 92),
  onPixel("flower-208", "flower-01", "scatter", 658, 630),
  onPixel("flower-209", "flower-01", "scatter", 1390, 105),
  onPixel("flower-210", "flower-01", "scatter", 49, 405),
  onPixel("flower-211", "flower-01", "scatter", 1295, 438),
  onPixel("flower-212", "flower-01", "scatter", 1418, 766),
  onPixel("flower-213", "flower-01", "scatter", 876, 717),
  onPixel("flower-214", "flower-01", "scatter", 130, 307),
  onPixel("flower-215", "flower-01", "scatter", 1465, 333),
  onPixel("flower-216", "flower-01", "scatter", 756, 653),
  onPixel("flower-217", "flower-01", "scatter", 966, 847),
  onPixel("flower-218", "flower-01", "scatter", 809, 706),
  onPixel("flower-219", "flower-01", "scatter", 91, 740),
  onPixel("flower-220", "flower-01", "scatter", 967, 683),
  onPixel("flower-221", "flower-01", "scatter", 305, 536),
  onPixel("flower-222", "flower-01", "scatter", 1482, 801),
  onPixel("flower-223", "flower-01", "scatter", 985, 451),
  onPixel("flower-224", "flower-01", "scatter", 1405, 105),
  onPixel("flower-225", "flower-01", "scatter", 42, 172),
];

/** 全部摆放记录：主街 → 石板广场 → 集市广场 → 木桥 → 樱花道 → 枫林 → 池塘 → 草地散点与花草。 */
export const TOWN_PLACEMENTS: TownPlacement[] = [
  ...EAST_STREET_PLACEMENTS,
  ...STONE_PLAZA_PLACEMENTS,
  ...MARKET_PLAZA_PLACEMENTS,
  ...BRIDGE_PLACEMENTS,
  ...EAST_SAKURA_PLACEMENTS,
  ...WEST_MAPLE_PLACEMENTS,
  ...POND_PLACEMENTS,
  ...SCATTER_PLACEMENTS,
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
