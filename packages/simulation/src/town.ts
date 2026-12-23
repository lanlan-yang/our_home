import {
  MAP_HEIGHT,
  MAP_TILE_SIZE,
  MAP_WIDTH,
  type Plot,
} from '@our-town/protocol';

/** 唯一小镇的固定身份。UUID 一旦发布就不能改变，否则迁移会创建第二个小镇。 */
export const TOWN_ID = '6f1d3c1e-0b2a-4d55-9a41-1f0f2b8f7c11';
export const TOWN_NAME = '溪畔花田';

/** 小镇范围与俯视地图共用同一套像素尺寸（96×54 瓦片 × 16 像素 = 1536×864）。 */
export const TOWN_WIDTH = MAP_WIDTH;
export const TOWN_HEIGHT = MAP_HEIGHT;

/** 小屋地块的固定尺寸：5×4 个瓦片（80×64 像素），足以容纳小屋并留出门口空地。 */
export const PLOT_TILE_WIDTH = 5;
export const PLOT_TILE_HEIGHT = 4;
export const PLOT_WIDTH = PLOT_TILE_WIDTH * MAP_TILE_SIZE;
export const PLOT_HEIGHT = PLOT_TILE_HEIGHT * MAP_TILE_SIZE;

/**
 * 16 个小屋地块在地图瓦片网格上的左上角（列、行，0 起）。
 * 前 8 个组成主街/东侧组团，后 8 个组成西岸/南侧组团；
 * 这些位置避开了溪流与岸线、石板主街、石板广场、集市广场、池塘、桥位、全部土路，
 * 也避开了 13 件素材排版表里所有精灵的实际绘制包围盒（房屋、104 棵树、
 * 小道具与 225 簇花草）。
 */
export const PLOT_TILE_ORIGINS: readonly { col: number; row: number }[] = [
  { col: 63, row: 0 },
  { col: 70, row: 0 },
  { col: 78, row: 0 },
  { col: 86, row: 0 },
  { col: 67, row: 9 },
  { col: 66, row: 30 },
  { col: 90, row: 16 },
  { col: 90, row: 28 },
  { col: 6, row: 2 },
  { col: 20, row: 1 },
  { col: 34, row: 2 },
  { col: 6, row: 14 },
  { col: 22, row: 14 },
  { col: 34, row: 16 },
  { col: 8, row: 48 },
  { col: 76, row: 48 },
];

export const PLOT_COUNT = PLOT_TILE_ORIGINS.length;

/** FNV-1a 32 位哈希，用于从地块序号得到稳定的 128 位 id，不需要额外依赖。 */
function hash32(input: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function hex(value: number, length: number): string {
  return (value >>> 0).toString(16).padStart(length, '0').slice(-length);
}

/**
 * 第 index 个地块的稳定 128 位 id（RFC 4122 版本 5 形态，实际是自有 FNV-1a 推导，不是真正的 UUIDv5）。
 * 同一序号在任何进程、任何时间都得到同一个 id，保证重复初始化不会产生重复实体。
 */
export function plotIdForIndex(index: number): string {
  const a = hash32(`plot:${index}:a`, 0x811c9dc5);
  const b = hash32(`plot:${index}:b`, 0x811c9dc5);
  const c = hash32(`plot:${index}:c`, 0x811c9dc5);
  const d = hash32(`plot:${index}:d`, 0x811c9dc5);
  const timeHigh = ((b >>> 16) & 0x0fff) | 0x5000;
  const clockSeq = ((b & 0x3fff) | 0x8000) >>> 0;
  return [
    hex(a, 8),
    hex(timeHigh, 4),
    hex(clockSeq, 4),
    hex(c, 4),
    hex(c >>> 16, 4) + hex(d, 8),
  ].join('-');
}

/** 16 个预设地块的完整布局；顺序即 plotIndex，客户端与小屋归属都以此为准。 */
export const DEFAULT_PLOTS: readonly Plot[] = PLOT_TILE_ORIGINS.map((origin, index) => ({
  id: plotIdForIndex(index),
  plotIndex: index,
  label: `第 ${index + 1} 号地块`,
  x: origin.col * MAP_TILE_SIZE,
  y: origin.row * MAP_TILE_SIZE,
  width: PLOT_WIDTH,
  height: PLOT_HEIGHT,
}));
