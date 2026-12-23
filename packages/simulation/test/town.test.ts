import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PlotSchema } from '@our-town/protocol';
import {
  DEFAULT_PLOTS,
  PLOT_COUNT,
  PLOT_HEIGHT,
  PLOT_WIDTH,
  TOWN_HEIGHT,
  TOWN_WIDTH,
  plotIdForIndex,
} from '../src/town.js';

/** 地图规格：64×36 个 16 像素瓦片，共 1024×576 地图像素。 */
const MAP_TILE_SIZE = 16;
const MAP_WIDTH = 1024;
const MAP_HEIGHT = 576;

test('小镇尺寸就是俯视地图的像素尺寸（64×36 瓦片）', () => {
  assert.equal(TOWN_WIDTH, MAP_WIDTH);
  assert.equal(TOWN_HEIGHT, MAP_HEIGHT);
});

test('小镇有 10 个地块，序号与 id 都唯一', () => {
  assert.equal(DEFAULT_PLOTS.length, PLOT_COUNT);
  assert.equal(DEFAULT_PLOTS.length, 10);
  assert.equal(new Set(DEFAULT_PLOTS.map((plot) => plot.id)).size, PLOT_COUNT);
  assert.equal(new Set(DEFAULT_PLOTS.map((plot) => plot.plotIndex)).size, PLOT_COUNT);
  DEFAULT_PLOTS.forEach((plot, index) => {
    assert.equal(plot.plotIndex, index);
  });
});

test('地块形状满足协议，且 id 由序号稳定推导', () => {
  for (const plot of DEFAULT_PLOTS) {
    PlotSchema.parse(plot);
    assert.equal(plot.id, plotIdForIndex(plot.plotIndex));
  }
});

test('地块按瓦片格对齐，尺寸固定为整格大小', () => {
  for (const plot of DEFAULT_PLOTS) {
    assert.equal(plot.width, PLOT_WIDTH);
    assert.equal(plot.height, PLOT_HEIGHT);
    // 位置与尺寸都落在 16 像素瓦片网格上，与地图/瓦片坐标同一套单位。
    for (const value of [plot.x, plot.y, plot.width, plot.height]) {
      assert.equal(value % MAP_TILE_SIZE, 0, `${plot.label} 坐标未对齐瓦片：${value}`);
    }
  }
});

test('协议拒绝未对齐瓦片或超出地图范围的地块', () => {
  const valid = DEFAULT_PLOTS[0]!;
  assert.throws(() => PlotSchema.parse({ ...valid, x: valid.x + 1 }), '未对齐瓦片应被拒绝');
  assert.throws(() => PlotSchema.parse({ ...valid, y: valid.y + 8 }), '未对齐瓦片应被拒绝');
  assert.throws(
    () => PlotSchema.parse({ ...valid, x: MAP_WIDTH - MAP_TILE_SIZE, width: MAP_TILE_SIZE * 2 }),
    '横向超出地图应被拒绝',
  );
  assert.throws(
    () => PlotSchema.parse({ ...valid, y: MAP_HEIGHT - MAP_TILE_SIZE, height: MAP_TILE_SIZE * 2 }),
    '纵向超出地图应被拒绝',
  );
});

test('地块全部落在 1024×576 地图范围内且互不重叠', () => {
  for (const plot of DEFAULT_PLOTS) {
    assert.ok(plot.x >= 0 && plot.y >= 0);
    assert.ok(plot.width > 0 && plot.height > 0);
    assert.ok(plot.x + plot.width <= MAP_WIDTH);
    assert.ok(plot.y + plot.height <= MAP_HEIGHT);
  }
  for (let i = 0; i < DEFAULT_PLOTS.length; i += 1) {
    for (let j = i + 1; j < DEFAULT_PLOTS.length; j += 1) {
      const a = DEFAULT_PLOTS[i]!;
      const b = DEFAULT_PLOTS[j]!;
      const overlaps =
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      assert.equal(overlaps, false, `${a.label} 与 ${b.label} 重叠`);
    }
  }
});
