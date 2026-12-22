# stone-04 闸门与体素烘焙记录

- 2026-12-22：四视图模型表经 `npm run check:views -- --input assets/library/stone-04/views-raw.png --name stone-04` 产出 `slices.png`（36 片，每片 47×41）与 `check.png`，`viewer.html` 只本地生成、不入库。
- 原始包围盒（背景容差 60）：TOP 373×327、SIDE 376×328、FRONT 375×319、BACK 374×319。比例核对：TOP 深度 327 vs SIDE 深度 376 差 13%（在 14% 容差内，未告警）、TOP 宽度 373 vs FRONT 375 差 0.5%、SIDE 高度 328 vs FRONT 319 差 2.7%。四个视图都是同一块圆润偏扁的青灰石头，方向正确、轮廓连贯、没有穿透空洞，8 角度转台没有露底。
- 闸门判定：**通过**。比例与正交关系成立，没有空洞，放行进入拆分、雕刻与烘焙；这是四件里唯一通过的件。
- 2026-12-22 拆分：按目标体素 8×6×5 运行 `process:stone-views`，得到 `top.png` 8×6、`side.png` 6×5、`front.png` 8×5、`back.png` 8×5。
- 2026-12-22 雕刻与烘焙：`carveFourViews`（`round: true`、`bevel: 1`、`shade: 0.2`）雕成 8×6×5 体素，再按 `src/town/voxel-bake.ts` 的共用配置（squash 0.97、lift 1、光照方向 `[-0.52, -0.40, 0.75]`、1px 描边、阴影 shift 0.4/0.22 加 Bayer 抖动）烘焙成 `voxel.png`：15×11，锚点 (7, 10) = 底边正中，锚点行就是体素本体底边。烘焙像素与重跑逐像素一致，阴影已烘进贴图。
- 运行时：`volumeSource` 改为 `four-view`，场景优先用 `voxel.png`；若体素图或四视图缺失，`resolveTownPropSprite` 自动退回 `sprite.png`，不留空白。

## 重建

```bash
cd packages/town-view
npm run check:views -- --input assets/library/stone-04/views-raw.png --name stone-04
npm run process:stone-views -- --input assets/library/stone-04/views-raw.png --name stone-04 --size 8x6x5 --key ff00ff --tolerance 48 --max-colors 32
npm run bake:voxel -- --name stone-04
```
