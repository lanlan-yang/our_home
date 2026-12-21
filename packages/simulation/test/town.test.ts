import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PlotSchema } from '@our-town/protocol';
import {
  DEFAULT_PLOTS,
  PLOT_COUNT,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  plotIdForIndex,
} from '../src/town.js';

test('小镇有 10 个地块，序号与 id 都唯一', () => {
  assert.equal(DEFAULT_PLOTS.length, PLOT_COUNT);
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

test('地块全部落在世界范围内且互不重叠', () => {
  for (const plot of DEFAULT_PLOTS) {
    assert.ok(plot.x >= 0 && plot.y >= 0);
    assert.ok(plot.x + plot.width <= WORLD_WIDTH);
    assert.ok(plot.y + plot.height <= WORLD_HEIGHT);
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
