# well-01 闸门记录

- 2026-12-22：四视图模型表经 `npm run check:views -- --input assets/library/well-01/views-raw.png --name well-01` 产出 `slices.png`（36 片，每片 30×31）与 `check.png`，`viewer.html` 只本地生成、不入库。
- 原始包围盒（背景容差 60）：TOP 365×374、SIDE 349×406、FRONT 358×409、BACK 354×409；比例在 14% 容差内，上游没有比例告警。
- 闸门判定：**失败，四视图语义不一致且封闭空隙留洋红**。
  - TOP 格只有圆形石井圈，没有侧/前/后视图里的两根木柱、横梁与吊桶；视觉外壳取交集时，木架会被 TOP 裁掉，雕出来的井只剩石圈。
  - 木架与井圈之间的封闭空隙不连到视图外缘，闸门的背景洪泛抠不干净，检查图里留下成片洋红/粉色（SIDE 约 1.2 万、FRONT 约 1.6 万、BACK 约 2.0 万像素），切片条带与 8 角度转台里能看到粉色竖条。
- 处置：不自动重试生成，不推进拆分、雕刻与入场景；`volumeSource` 保持 `sprite`，场景继续用单层 `sprite.png`。检查产物保留作证据。

## 重建

```bash
cd packages/town-view
npm run check:views -- --input assets/library/well-01/views-raw.png --name well-01
```
