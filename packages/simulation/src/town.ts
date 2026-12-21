import type { Plot } from '@our-town/protocol';

/** 唯一小镇的固定身份。UUID 一旦发布就不能改变，否则迁移会创建第二个小镇。 */
export const TOWN_ID = '6f1d3c1e-0b2a-4d55-9a41-1f0f2b8f7c11';
export const TOWN_SLUG = 'creek-meadow';
export const TOWN_NAME = '溪畔花田';

/** 地块在世界中的尺寸与间距，服务端播种与客户端绘制共用同一份数字。 */
export const PLOT_WIDTH = 8;
export const PLOT_HEIGHT = 6;
export const PLOT_GAP_X = 2;
export const PLOT_GAP_Y = 3;
export const PLOT_COLUMNS = 5;
export const PLOT_ROWS = 2;
export const ORIGIN_X = 4;
export const ORIGIN_Y = 6;

export const PLOT_COUNT = PLOT_COLUMNS * PLOT_ROWS;

export const WORLD_WIDTH = ORIGIN_X * 2 + PLOT_COLUMNS * PLOT_WIDTH + (PLOT_COLUMNS - 1) * PLOT_GAP_X;
export const WORLD_HEIGHT = ORIGIN_Y * 2 + PLOT_ROWS * PLOT_HEIGHT + (PLOT_ROWS - 1) * PLOT_GAP_Y;

/** FNV-1a 32 位哈希，用于从地块序号得到稳定的 UUID，不需要额外依赖。 */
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
 * 第 index 个地块的稳定 UUID（RFC 4122 版本 5 形态）。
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

/** 10 个预设地块的完整布局；顺序即 plotIndex，客户端与小屋归属都以此为准。 */
export const DEFAULT_PLOTS: readonly Plot[] = Array.from({ length: PLOT_COUNT }, (_, index) => {
  const column = index % PLOT_COLUMNS;
  const row = Math.floor(index / PLOT_COLUMNS);
  return {
    id: plotIdForIndex(index),
    plotIndex: index,
    label: `第 ${index + 1} 号地块`,
    x: ORIGIN_X + column * (PLOT_WIDTH + PLOT_GAP_X),
    y: ORIGIN_Y + row * (PLOT_HEIGHT + PLOT_GAP_Y),
    width: PLOT_WIDTH,
    height: PLOT_HEIGHT,
  };
});
