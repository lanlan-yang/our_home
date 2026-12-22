# bridge-01 闸门记录

- 2026-12-22：四视图模型表经 `npm run check:views -- --input assets/library/bridge-01/views-raw.png --name bridge-01` 产出 `slices.png`（36 片，每片 153×86）与 `check.png`，`viewer.html` 只本地生成、不入库。
- 原始包围盒（背景容差 60，按阅读顺序 TOP/SIDE/FRONT/BACK）：TOP 433×243、SIDE 419×99、FRONT 433×181、BACK 418×173。
- 闸门判定：**失败，比例不一致且封闭空隙留洋红**。
  - 比例：TOP 深度 243 与 SIDE 深度 433 差 44%；SIDE 高度 181 与 FRONT 高度 99 差 45%，都远超 14% 容差并触发告警。上游自动排序因此把 SIDE 与 FRONT 对调，说明四格尺度已经对不上。
  - 空洞/抠底：栏杆与桥面之间的封闭空隙不连到视图外缘，检查图里留下洋红/粉色条带（SIDE/FRONT/BACK 各约 0.3 万像素），切片与 8 角度转台里能看到粉色横条。
- 处置：不自动重试生成，不推进拆分、雕刻与入场景；`volumeSource` 保持 `sprite`，场景继续用单层 `sprite.png`。检查产物保留作证据。

## 重建

```bash
cd packages/town-view
npm run check:views -- --input assets/library/bridge-01/views-raw.png --name bridge-01
```
