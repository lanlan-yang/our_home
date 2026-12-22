# lantern-01 闸门记录

- 2026-12-22：四视图模型表经 `npm run check:views -- --input assets/library/lantern-01/views-raw.png --name lantern-01` 产出 `slices.png`（36 片，每片 16×19）与 `check.png`，`viewer.html` 只本地生成、不入库。
- 原始包围盒（背景容差 60）：TOP 279×340、SIDE 239×451、FRONT 234×454、BACK 238×454。
- 闸门判定：**失败，比例不一致**。TOP 深度 340 比 SIDE 深度 239 大 30%，TOP 宽度 279 比 FRONT 234 大 16%、比 BACK 238 大 15%，都超过上游 14% 容差并触发告警；照这个网格雕刻会把侧/前/后视图拉宽或让顶面过胖。四视图方向正确、没有穿透空洞，问题只在比例。
- 处置：不自动重试生成，不推进拆分、雕刻与入场景；`volumeSource` 保持 `sprite`，场景继续用单层 `sprite.png`。检查产物作为「为什么判失败」的证据保留。

## 重建

```bash
cd packages/town-view
npm run check:views -- --input assets/library/lantern-01/views-raw.png --name lantern-01
```
