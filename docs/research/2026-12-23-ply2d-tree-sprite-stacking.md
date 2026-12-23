# ply2d 四视图雕刻做树为什么是方盒/圆桶：调研与下一步

调研日期：2026-12-23。范围：本地一手代码/原型 + ply2d 上游仓库、gallery、issues 及公开的 sprite stacking 资料。只调研，不改代码。

## 结论

1. **是我们的工作流选错了适用范围，不是 AI 画得不好。** `views_to_slices.py` 的雕刻是三张剪影的 visual hull（无凹体、逐高度无记忆）；树的侧/正/背剪影几乎是一整块实心轮廓，而俯视图恰好是树冠最宽横截面，所以树冠每个高度都只剩同一张俯视圆盘 → 竖直挤出；`--round` 只是把这根挤出柱拧成蛋/桶，不会长出花瓣团（`tools/sprite-stacking/scripts/views_to_slices.py:322-341`，`node_modules/ply2d/dist/importers/carve.js:40-150`）。
2. **官方和社区做树/植被不走四视图雕刻。** 官方 gallery 的 12 件作品全是作者本人，其中 2 件 Nature（`Layered Oak Tree`、`Desert Saguaro`）；官方 skill 把精细件直接交给 `VoxelVolume` 手雕（`tools/sprite-stacking/SKILL.md:31`），并把 `foliage_tuft` / `loft` 列为树冠、树干的造型原语（`:100`），而四视图的规则只覆盖凸/方盒/圆物（`:55-62, 87`）。
3. **更好的办法按可行性排：** ① 继续用仓库里已有的 `VoxelVolume` 手雕脚本（原型 `sculpt-tree.py` / `sculpt-tree-64.py` / `variants.py`，视觉可用）② 在 voxel/切片编辑器（MagicaVoxel、spritestack.io、Aseprite 图层）手绘，再 `npx ply2d convert` ③ `.glb/.obj` → voxelize（Blender 或 AI 3D，成本高）④ 四视图继续用于石头、灯、井、箱、桶这类单一实心凸体。
4. **最推荐的下一步：** 树的体积来源改为「体素手雕」——拿 `variants.py` 的 H（花瓣球）/ I（大团打底+边缘小团）做 `sakura-01` 底稿，按现有 `stone-04` 的固定角烘焙方式出 `voxel.png`（不改运行时），四视图雕刻只保留给 `stone-04` 这类通过闸门的凸体。

---

## 1. 我们的流程实际做了什么

### 1.1 输入与结果

- 输入是 Seedream 生成的四视图：`packages/town-view/prototype/tree-stack/views-l.jpg`（TOP 是填满的花球、SIDE/FRONT/BACK 是宽而近乎等宽的穹顶树冠 + 短树干）、`views-m.jpg`（TOP 是九团花簇，SIDE/FRONT/BACK 是层次较多的宽树冠）。
- 结果见 `check-l.png` / `check-m.png`：0° 与 90° 像桶，45° 与 135° 像圆角方盒 / 六边柱。`index.html:88-102` 的变体记录也印证：A「俯视图其实是立面，体积偏板」，E「体型仍是蛋形」，L「体型偏桶」，M「侧面能看出花团缺口」。
- 仓内唯一通过四视图闸门并烘焙 `voxel.png` 的是 `stone-04`（一块圆润偏扁的石头，纯凸体）：`packages/town-view/assets/library/stone-04/notes.md:3-8`。`lantern-01` 因视图比例不一致被判失败并退回单层精灵：`packages/town-view/assets/library/lantern-01/notes.md:3-6`。

### 1.2 关键实现（`tools/sprite-stacking/scripts/views_to_slices.py`）

```python
# views_to_slices.py:322-331
L, W = top.shape[:2]          # TOP 图是高 L、宽 W
H = side.shape[0]             # SIDE 图高 = 片数
top_mask = top[..., 3] > 0
for z in range(H):
    r = H - 1 - z             # 自上而下取侧/正/背视图的第 r 行
    along = side[r, :, 3] > 0                              # 1D：这一行的纵深 y 覆盖
    across = (front[r, :, 3] > 0) | (back[r, :, 3] > 0)    # 1D：这一行的宽度 x 覆盖（前或后）
    occ[z] = top_mask & along[:, None] & across[None, :]   # 交集
```

- `--round`（`:332-341`）：当该行 `along`、`across` 都是连续整段时，把该片再裁成椭圆（半轴取该行侧/正视图跨度的包围盒一半）；只要某行有缺口就保持方形（`:336-337`）。ply2d 的 `carveFourViews` 同算法（`carve.js:80, 92-96`）。
- 着色（`:352-411`）：片边缘 2px 内（`depth<=2`）用侧/正/背视图该行的颜色按索引铺上去（`:383-396`）；片内部（`depth>2`）直接复制上一片的颜色（`:376-381, 398-400`）。
- 预处理：背景抠除（`:26-78`）、自动分格与顺序判断（`:81-188`）、去 1px 描边（`:191-226`）、比例告警（`:229-245`，容差 14%）、共享调色板量化（`:248-266`）、按各视图宽高比非等比缩放（`:441-464`）。ply2d 的对应实现见 `node_modules/ply2d/dist/importers/carve.js:40-150`。

---

## 2. 为什么四视图雕刻必然是方盒/圆桶

### 2.1 数学原因

每个高度 `z` 的占用 = **TOP 掩膜 ∩（纵深区间 × 宽度区间）**，即三张正交剪影的 visual hull（`views_to_slices.py:331`）。它有三个写死的性质：

1. **没有凹体、没有「头顶的挑空」。** 只要某高度上 SIDE 或者 FRONT/BACK 中有一条是连续整段，这一行的体素就是实心；投影时前后花团互相遮挡，剪影里的缝隙会被填满。
2. **TOP 掩膜对所有高度一视同仁，不随 z 变化。** 俯视图只有「最宽横截面 / 自上往下看的表面」，不携带各高度的半径与花团分布。
3. **造型信息只剩 1D 跨度 `along(z)`、`across(z)`。** 树冠的真实体积需要「半径随高度和方位都变化」，这里只剩两个方向各一条 1D 轮廓。

### 2.2 对这棵樱花树的具体后果

- 从雕刻出的 round 切片条反推（round 每片宽度 = 该高度侧/正视图跨度）：`views-l` 48 片里树冠段 z=16..33 宽度一直在 **48–53 px**（最大 53），也就是 AI 画的侧视树冠本身接近「平底、直壁、略收顶」的方拱，而不是球面/椭球面；所以即便 `--round` 做出的是圆柱+圆顶 → 桶/蛋。
- **不加 `--round`**：每片 = 俯视圆盘 ∩ 当前跨度的正方形。在树冠中段，正方形几乎包住整个圆盘，圆盘的 4 个斜角被保留、圆弧被方形边切平 → 4 个平面 + 圆角，即「圆角方盒」（`check-l.png` 的 45°/135°）。量化指标：圆盘在包围盒里的填充率是 π/4≈0.785，而 carved 切片实测平均包围盒填充率 **0.88**，多出来的正是被方形填上的四个角。
- **加 `--round`**：每片变成完整椭圆，填充率 **0.79≈π/4** → 正椭球/桶；由于上面第一条的侧视剖面本身很方，得到的是「蛋形/桶形」（`check-l-round.png`、`check-m-round.png`）。
- **多瓣 TOP 也救不了**：`views-m` 的九团花簇只在 TOP 上，`top_mask` 在每个高度重复同一张掩膜，花瓣间缺口变成从底通到顶的竖槽（45° 看到六边形切面），不会变成「这一层有团、上一层没团」的三维起伏。
- **量化对比**（对切片条逐片统计 alpha 区域，脚本一次性分析，不入库）：

| 切片条 | 片数 | 冠部（≥50% 最大面积） | 与最宽片 IoU>0.9 的最长连续段 | 冠部包围盒填充率 |
| --- | ---: | --- | ---: | ---: |
| `slices-l.png`（views-l 普通雕刻） | 48 | 28 片，z=15..42 | 17 片 | 0.88 |
| `slices-l-round.png`（views-l + `--round`） | 48 | 26 片，z=15..40 | 9 片 | 0.79 |
| `slices-m.png`（views-m 普通雕刻） | 48 | 27 片，z=14..40 | 7 片 | 0.80 |
| `slices-m-round.png`（views-m + `--round`） | 48 | 27 片，z=14..40 | 6 片 | 0.77 |
| `sculpt64/tree64_slices.png`（手雕 64px） | 64 | 18 片，z=34..51 | 3 片 | 0.59 |
| 官方 gallery `coastal-tree_slices.png` | 36 | 14 片，z=20..33 | 7 片 | 0.78 |

读法：carved 树冠占了大半高度（26–28/48），普通雕刻中段连续 17 片与最宽片几乎重合（IoU>0.9），`--round` 后仍有 9 片；手雕 64px 树冠只占约 1/4 高度（18/64），片与片形状持续变化，轮廓填充率 0.59（有团有缝，远低于圆盘的 0.785）。

### 2.3 叠加的画质/对齐问题

- AI 四视图不是严格正交像素剪影：`index.html:89` 记录 A 版俯视图其实是立面；`check_view_alignment` 会对比例不一致告警（`views_to_slices.py:229-245`）；`lantern-01` 就是被这一条拦下（`lantern-01/notes.md:5`）。
- `strip_outline` 去掉 1px 深色描边、`one_palette` 量化到 24 色（`views_to_slices.py:191-226, 248-266`），花团的暗缝与渐变会被削平。
- 非等比缩放（`:441-464`）在视图比例不一致时会拉宽/压扁。

---

## 3. ply2d 官方怎么做树/有机体

### 3.1 支持哪些输入（有没有从单图/多视图直接出切片）

`node_modules/ply2d/README.md:157-164` 的导入器表：

| 输入 | 导入器 | 说明 |
| --- | --- | --- |
| `.glb`（glTF 2.0） | `ply2d/importers/glb` | 节点层级、三角面、`COLOR_0`、`TEXCOORD_0`、PBR、内嵌 PNG 贴图；`parseGlbToVolume` 做体素化 |
| `.obj`（+`.mtl`） | `ply2d/importers/obj` | 四边形/n 边形、顶点色、`Kd/Ke/Ns/d` 材质 |
| `.vox`（MagicaVoxel） | `ply2d/importers/vox` | `SIZE/XYZI`、调色板、`MATL`、`nTRN/nGRP/nSHP` 场景图 |
| `.ase` / `.aseprite` | `ply2d/importers/aseprite` | **可见图层自下而上逐层变成 Z 切片**（`dist/importers/aseprite.js:129-141`） |
| 4 张正交视图 | `ply2d/importers/carve` | visual hull + `round` 椭圆 + `bevel` |
| PNG 切片条 / `.stack.json` | `ply2d/importers/png` + `loadVolume` | `format:"strip"` + `slices:N`（`dist/importers/load.d.ts:6-21`） |

- 命令行：`npx ply2d convert model.glb -o out --resolution 36 --colors 32 --fill --sheet 16`、`convert tank.vox -o out`、`convert hero.aseprite -o out`（`README.md:144-155`）。
- **没有「单张 2D 精灵 / 多层 PNG → 切片」的导入器**；多层只有 Aseprite 图层这一条（每层一片）。`voxelizeMesh` 参数：`resolution` 默认 32（1–256）、`axisUp` 默认 `"y"`（Blender/CAD 用 `"z"`）、`fill` 默认 `false`、`colors` 默认 32（`dist/importers/voxelize.d.ts:2-14`，`voxelize.js:70-104`）。
- 运行时可以直接读 `.vox/.aseprite/.glb/.obj/PNG 切片条/manifest`（`README.md:88`、`examples/import-models.ts:12-19`）；React 组件 `<SpriteStack src="/sprites/car_slices.png" slices={14} .../>`（`README.md:74-86`）。

### 3.2 官方 demo 的资产从哪来

- 仓库里的示例：`examples/vanilla/index.html:22-32` 用 `createVolume(...).fillBox(...).mirrorX().bevel(1).build(...)` 程序化手搓一辆车；`examples/react.tsx:11-15` 直接读 `f1-monaco_slices.png`；`examples/import-models.ts` 演示 glb/obj/vox/aseprite 转 Volume 与切片条。
- 官方 gallery（https://sprite-stacking.dev/gallery，数据 https://sprite-stacking.dev/gallery.json）：共 12 件、430 片，**作者全部是 `danielwh2`**。Nature 只有两件：
  - `Layered Oak Tree`（slug `coastal-tree`，36 片，24×24，note「Organic multi-tier foliage canopy on a tapered trunk」）。切片实测：底部约 17 片是 6×6–8×8 的细树干逐片重复，冠部宽度 18→24→24→20 逐层收放，每片是带抖动噪点的圆盘（83 色）。
  - `Desert Saguaro`（`saguaro-cactus`，22 片，16×16，「Chunky two-arm desert cactus」）。
- 上游没有公开 gallery 的生成脚本，无法 100% 证实用哪条路径；但两件 Nature 的逐层收放剖面（细长树干 → 逐层变半径树冠）与 `articulate.py` 的 `VoxelVolume` 产物特征一致（`SKILL.md:100` 把 `loft/tapered_limb/ellipsoid/foliage_tuft` 列为船体、树干、枝条、树冠团的原语），且 **12 件里没有一件是 AI 四视图树**。
- 官方对「四视图」的定位：
  - skill 描述里确实提到树（`SKILL.md:3`「top-down vehicle, prop, tree or building」），流程也包含四视图（`SKILL.md:15-19`）；但正文的规则明确把四视图限制在凸/方盒/圆物：`SKILL.md:55-62`「square TOP carves a box」「a rectangle makes a cylinder」「Anything that sticks out of a wall carves a ledge along the whole wall」；`SKILL.md:87` 把 `--round` 的适用对象写成「Towers, balloons, pots, bottles」；`SKILL.md:175` 的 Lessons 同样只提塔/气球/罐。
  - `SKILL.md:31`：精细件「sculpt hero architecture directly with `VoxelVolume`（48×48–56×56、50–64 slices）instead of relying on tiny low-res 4-view silhouettes」；`SKILL.md:100` 列 `VoxelVolume` 原语，其中 `foliage_tuft` 明确是「organic moss/ivy/canopy clumps」，`loft` 用于「tree trunks」；`SKILL.md:32` 的 Hero articulated 档位把「wrapping foliage」列入 `articulate.py` 的用途。
  - README 的「How it works」配图 `media/pipeline.png` 是四视图雕车（`README.md:287-289`）。
  - 上游测试里的「tree」夹具本身就是方块顶 + 矩形侧（`tests/check.py:81-84`：`tree_top = view(20,20,[(2,2,18,18,LEAF)])`），`--round` 的测试对象是「wide disc base 上的细塔」（`tests/check.py:114-125`）——测试层面从没把树当作四视图的强项。

### 3.3 官方给出的有机体原语（`tools/sprite-stacking/scripts/articulate.py`）

- `VoxelVolume`：`box`（:93）、`ellipsoid`（:242-287，可空心壳/挖空）、`tapered_limb`（:289-348，带半径渐变的 3D 胶囊段 = 树干/枝条）、`loft`（:350-430，沿轴扫掠截面回调）、`mirror_x`（:432-443）、`rrect_prism`（:468-530）、`foliage_tuft`（:532-580，哈希抖动的有机叶团，「never a rigid sphere」）、`apply_patina`（:621-656）、`bevel_edges`（:658-671）、`shade_surface`（:673-709）。
- 导出：`export_part` 裁到紧包围盒并写 `<name>_slices.png`（+ normals/emissive/materials）（:855-929）；`write_rig_manifest` 写 `rig.json`（:980-996）；`build_rig_viewer` 生成自包含 3D 查看器（:1718-1798）；预览用 `render_rig_preview`（:1542）。
- 上游测试覆盖了 `foliage_tuft`（`tests/check.py:197`）与 `loft/tapered_limb`（`:349-355`）。

### 3.4 上游 issues / 社区讨论

- `danielwh2/ply2d`（2026-11-20 创建，2881 star、233 fork、4 个 open issue）的 issues/PR 里：3 个 bugfix PR（sparse accessor、cached picking、linked cel）、1 个 sprite 投稿、若干 skill 文档改进 PR，**没有**关于树、四视图失败或有机体的 issue。
- 第三方评测提到四视图的边界：「适合车辆/小道具/建筑，隐藏空洞（开口箱、车底）无法从四剪影恢复，1px 细部会闪，视图不一致会出块或拉伸」——GameSlash 总结（https://gameslash.app/en/item/sprite-stacking-four-views-rotating-pixel-game-sprites-nov-2026）；Sulat 的实测只做了灯塔/拖船/直升机（https://news.sulat.com/2026/12/07/sprite-stacking/）。
- 没搜到任何用 ply2d 四视图做树的公开教程或案例。

---

## 4. 社区怎么得到树/有机体的切片

- **主流路线：先有体素模型，再导切片。**
  - MagicaVoxel：控制台 `o slice` 导出竖直排列的切片序列帧（需翻转/反序），再按 1px 抬升绘制 —— Avis 2019 教程（https://medium.com/@avsnoopy/beginners-guide-to-sprite-stacking-in-gamemaker-studio-2-and-magica-voxel-part-1-f7a1394569c0）；中文 wiki 同述（https://gamebar.me/wiki/post/%E6%B8%B8%E6%88%8F%E5%88%B6%E4%BD%9C%E6%8A%80%E5%B7%A7/%E4%BC%AA3d%E4%B9%8Bspritestacking%E5%85%A5%E9%97%A8%E7%AF%87.txt）；续篇讲旋转/排序（https://medium.com/@dev_dwarf/intermediate-guide-to-sprite-stacking-using-gamemaker-studio-2-26f1e9101371）。
  - Goxel（开源体素编辑器）也能导出切片 PNG —— Flame/Flutter 文章「Flaming Stacks」（https://theinsightpost.com/flaming-stacks-using-stacked-sprites-in-flame/），该文开篇正是用一棵树演示 sprite stacking，并引用 Noonz 的手绘树切片视频（https://www.youtube.com/watch?v=1xFVVvoT6eg）。
  - spritestack.io 浏览器编辑器：直接在 2D 俯视或 3D 视图逐层画、用 extrude 复制抬升（https://spritestack.io/editor/help/）。
  - Aseprite 图层：ply2d 直接把可见图层当成 Z 片（`dist/importers/aseprite.js:129-141`），所以「每层画一片」能无缝走 `ply2d convert`。
  - 手绘截面：Chequered Ink 的 Jackdaw 角色就是逐片手绘截面（https://chequered.ink/2-5d-in-gamemaker-using-sprite-stacking/）。
- **「多视图自动生成体素」这一类工具**：ply2d `carve` 和 SpriteLathe（https://lospec.com/software/spritelathe ，$9.99）思路相同；SpriteLathe 的 ROUND 模式说明就是「每一高度层按顶视轮廓缩放、旋出旋转体」，它与 ply2d `--round` 一样只能得到旋转体/方盒类；其官方限制也写着「CARVE 模式只在一个视图画出的部分会被裁掉」。GameSlash 的评测同样指出四视图不能恢复遮挡空洞。这类工具解决的是「视图一致、实心、凸」的物件，不是树冠。

---

## 5. 可选办法排序（含输入要求与代价）

| 排序 | 方案 | 输入 / 工具 | 代价与风险 | 适用 |
| --- | --- | --- | --- | --- |
| 1 | **`VoxelVolume` 脚本手雕**（`articulate.py`） | Python 脚本：色板、比例、树干脆/枝向/花团坐标；参照 `views.jpg` / `raw.png` | 写脚本 & 调参；每品种约百行；确定性可复现、可参数化批量；纯仓库内无新依赖 | 树、灌木、花丛等有机体；也适合精细建筑 |
| 2 | 手绘 `.vox` / `.aseprite` / 直接画切片条 | MagicaVoxel / spritestack.io / Aseprite；`npx ply2d convert x.vox -o out`（或 `.aseprite`） | 每棵 24–48 层手绘，美工时间；工具学习；可精修、像素克制 | 需要美术逐像素把关的主视觉树 |
| 3 | `.glb/.obj` → voxelize | Blender（Sapling/几何节点）或 AI 3D 生成；`npx ply2d convert tree.glb -o out --resolution 40 --colors 24` | 外部工具/服务；48px 体素化丢细节、颜色需调色板管控；**`fill` 默认 false，不要开**（开了会把冠内空隙填实） | 有现成 3D 树资产时；或作为对照实验 |
| 4 | 四视图 carve（现状） | AI 四视图（现有能力） | 结构上只能出挤出体/旋转体（本文第 2 节）；比例容错 14% | 单一实心凸体：石头、箱、桶、灯、井、`--round` 的瓶罐 |
| 5 | 单张 2D 精灵做 2–4 层偏移视差 | 现有 `sprite.png` 裁层/错位 | 只给一点「厚度」与微视差；不可真旋转 | 过渡方案、远景小件 |
| 6 | 其他工具 | SpriteLathe（同局限）、Crocotile 3D、Blender 直接渲转台帧、Goxel | 多一套管线/授权；与 ply2d 无直接衔接 | 仅作备选 |

补充：

- 选 2/3 得到的体素可以直接被 ply2d 消费（`README.md:144-164`；`dist/importers/load.d.ts:6-21`），不需要 Python；选 1 得到的 `*_slices.png` 就是同样格式的水平切片条。
- 把「正/侧/顶视图」自动变体素（`carve`、SpriteLathe）只适合「凸、实心、顶视=最宽横截面」的物件；树恰好三条都不满足（树冠有团间缝与悬挑；顶视只反映最外层花瓣；不同高度的半径与方位都在变）。

---

## 6. 对本仓库（48–64px 俯视像素小镇）的具体建议

### 6.1 现状约束

- `packages/town-view/assets/manifest.json` 里四棵树/灌木全是单层精灵：`sakura-01`（:177-203，`volumeSource: "sprite"` :180）、`maple-01`（:206-233，:209）、`tree-04`（:235-262，:238）、`bush-02`（:264-…，:267）；唯一 `four-view` 是 `stone-04`（:448-451）。
- 运行时 `resolveTownPropSprite` 只认 `voxel.png` 或 `sprite.png` 两种贴图（`packages/town-view/src/props.ts:7-17, 37-44`；`src/mount.ts:41-56, 75-77`）；`voxel.png` 是固定角度烘焙图（`stone-04/notes.md:7`），不是实时切片。
- 闸门 `packages/town-view/scripts/check-views.ts:10-15, 71-87` 写死调用 `views_to_slices.py`，只适用于四视图；素材库测试也把「通过闸门 → 四视图 → 烘焙」当唯一非 sprite 路径（`packages/town-view/test/asset-library.test.ts:12, 26, 191-196`）。

### 6.2 推荐路线（按执行顺序）

1. **停止对树/灌木用四视图闸门与雕刻**，在素材规范里写明适用边界（单一实心凸体才走四视图；树、灌木、花草、带悬挑的件走体素手雕）。
2. **用现有手雕原型产出 `sakura-01` 的第一版切片**：以 `packages/town-view/prototype/tree-stack/variants.py` 的 I（`big-plus-edge`，`index.html:97` 标注「目前最接近饱满树冠」）或 H（`petal-balls`，`index.html:96`）为底，色板取现有 `sakura-01/sprite.png` 的三档粉 + 奶白花点；尺寸按小镇现有 48×48（或 48×64）。同一脚本再派生 `maple-01`（换橙红三档）、`tree-04`（换绿三档）、`bush-02`（无树干、低矮团簇）。
3. **沿用现有烘焙接入，不改运行时**：把 `export_part` 产出的 `*_slices.png` 按 `stone-04` 相同配置（固定角、1px 描边、投影/Bayer 抖动，`stone-04/notes.md:7`）烘成 `voxel.png`，锚点底边正中；在 manifest 里把 `volumeSource` 设为「体素手雕」的约定值（需扩展 `TownVolumeSource` 或复用 `voxel`），证据改为 `slices.png + check 预览 + 脚本`，不再走 `check:views`。
4. **可选（若以后想让树在场景里轻微转向/视差）**：复用 ply2d 运行时直接读切片条 `loadVolume(strip.png, { format: "strip", slices: N })`（`load.d.ts:6-21`）或 `decodeStripVolume`，并按 `stone-04/notes.md:7` 记录的烘焙参数（`squash 0.97`、`lift 1`、光照方向 `[-0.52, -0.40, 0.75]`、1px 描边）对齐现有效果。
5. **保留四视图给凸体**：`stone-04`、井、灯、箱、桶、栅栏柱；圆物（罐/瓶/墩）加 `--round`，方物不加。
6. **可选支线（先做一棵对照再决定）**：在 MagicaVoxel / spritestack.io 手绘一棵 24×24×36 的树导出 `.vox`，`npx ply2d convert tree.vox -o out` 看切片与风格是否契合；或 Blender 做树导出 `.glb` → `convert --resolution 40 --colors 24`（`fill` 保持默认 false）。

### 6.3 每种做法的输入要求与代价

| 做法 | 需要我们准备什么 | 主要代价 | 产出 |
| --- | --- | --- | --- |
| `VoxelVolume` 手雕 | 色板（从 `sprite.png` 取）、参考结构（`views.jpg`）、几组团簇/枝干坐标 | 写/调脚本 0.5–1 天/品种；改形态改代码再跑；无外部依赖、可复现 | `*_slices.png`（+ normals/emissive）、`rig.json`、可预览 html |
| MagicaVoxel / spritestack.io 手绘 | 安装工具或浏览器；手绘 24–48 层 | 人工逐层绘制；`.vox` 授权与风格统一 | `.vox` → `ply2d convert` 直接出 strip + manifest |
| `.glb/.obj` → voxelize | Blender 或 AI 3D 产出树网格 | 外部工具；体素化在 48px 下细节损失、颜色要后处理 | `.glb` → `convert` 出 strip + manifest |
| Aseprite 图层 | 每层一片的 `.aseprite` | 写 `.aseprite` 需自带工具；手绘成本同第 2 行 | `parseAseprite` 直接读，层=片 |
| 四视图 carve | AI 四视图 | 树不成立（挤出体） | 切片条（仅凸体可用） |
| 单层/2–4 层 2D 精灵 | 现有 `sprite.png` | 不可旋转；只能做视差 | 保持现状 |

### 6.4 验收标准建议（给后续票）

- 3/4 视角一眼认出是树：细长树干 + 至少 2–3 层可辨花团 + 团间暗缝，而不是蛋/桶。
- 0°/45°/90°/135° 四个角度轮廓明显不同（参考本次量化：与最宽片 IoU>0.9 的最长连续段应远小于冠部片数）。
- 1:1 放进 480×270 场景与现有 `sakura-01/sprite.png` 并排可读，颜色不超过 32 色且与 key-art 色板一致。
- 可重跑：脚本 + 固定 seed → 逐像素一致；证据文件（slices + 预览图 + 脚本路径）随素材目录归档。

---

## 7. 来源

本地：

- `tools/sprite-stacking/scripts/views_to_slices.py`（`carve` :312-412；`--round` :332-341；着色 :352-411；预处理 :229-266, 441-464）
- `tools/sprite-stacking/scripts/articulate.py`（`VoxelVolume` :68-709；`export_part` :855-929；`write_rig_manifest` :980-996；`build_rig_viewer` :1718-1798）
- `tools/sprite-stacking/SKILL.md`（:3, 15-19, 31-32, 36-38, 53-72, 84-96, 100-108, 170-203）
- `tools/sprite-stacking/UPSTREAM.md`（:9-14 上游版本 commit `d375859` / tag 0.1.1；:25-36 目录与用途）
- `node_modules/ply2d/README.md`（:30, 74-88, 144-164, 287-301）、`dist/volume.d.ts`、`dist/volume.js`（`createVolume` :470-640）、`dist/importers/carve.js`（:40-150）、`carve.d.ts`、`voxelize.d.ts` / `voxelize.js`（:70-104）、`aseprite.d.ts` / `aseprite.js`（:129-141）、`vox.d.ts` / `vox.js`、`glb.d.ts`、`load.d.ts`（:6-21）、`examples/vanilla/index.html`（:22-32）、`examples/import-models.ts`、`examples/react.tsx`
- `packages/town-view/prototype/tree-stack/`：`sculpt-tree.py`（:1-6, 29-84）、`sculpt-tree-64.py`（:1-5, 30-98）、`variants.py`（:28-112）、`make-top-view.py`（:1-5）、`index.html`（:88-102）、`views-l.jpg`、`views-m.jpg`、`check-l*.png`、`check-m*.png`、`sculpt/`、`sculpt64/`、`variants/`
- `packages/town-view/assets/manifest.json`（:177-203, 206-233, 235-262, 264-, 448-451）、`assets/library/stone-04/notes.md`、`assets/library/lantern-01/notes.md`
- `packages/town-view/src/props.ts`（:7-17, 37-44）、`src/mount.ts`（:41-56, 75-77）、`scripts/check-views.ts`（:10-15, 71-87）、`test/asset-library.test.ts`（:12, 26, 191-196）

网络：

- ply2d 仓库与 API：https://github.com/danielwh2/ply2d ，https://api.github.com/repos/danielwh2/ply2d （2881 star / 233 fork / 2026-11-20 创建）
- 上游 tests/check.py（tree 夹具 :81-84；round 塔 :114-125）：https://github.com/danielwh2/ply2d/blob/main/tests/check.py
- 官方 gallery：https://sprite-stacking.dev/gallery ，数据 https://sprite-stacking.dev/gallery.json ，切片 https://sprite-stacking.dev/sprites/coastal-tree_slices.png 与 https://sprite-stacking.dev/sprites/saguaro-cactus_slices.png
- 官方站点 FAQ：https://sprite-stacking.dev/
- ply2d issues/PR：https://github.com/danielwh2/ply2d/issues
- Flame「Flaming Stacks」（含树的 sprite stacking 演示与 Goxel/MagicaVoxel 建议）：https://theinsightpost.com/flaming-stacks-using-stacked-sprites-in-flame/
- Avis「Beginner's guide to sprite stacking in GameMaker Studio 2 and MagicaVoxel」：https://medium.com/@avsnoopy/beginners-guide-to-sprite-stacking-in-gamemaker-studio-2-and-magica-voxel-part-1-f7a1394569c0
- dev_dwarf「Intermediate guide to sprite stacking」：https://medium.com/@dev_dwarf/intermediate-guide-to-sprite-stacking-using-gamemaker-studio-2-26f1e9101371
- spritestack.io 编辑器帮助：https://spritestack.io/editor/help/
- Chequered Ink「2.5D in GameMaker using Sprite-Stacking」：https://chequered.ink/2-5d-in-gamemaker-using-sprite-stacking/
- 中文 wiki「伪3D之SpriteStacking入门篇」（MagicaVoxel Slice 导出）：https://gamebar.me/wiki/post/%E6%B8%B8%E6%88%8F%E5%88%B6%E4%BD%9C%E6%8A%80%E5%B7%A7/%E4%BC%AA3d%E4%B9%8Bspritestacking%E5%85%A5%E9%97%A8%E7%AF%87.txt
- SpriteLathe（ROUND/CARVE 同类工具）：https://lospec.com/software/spritelathe
- GameSlash 对 sprite-stacking skill 的评测（四视图边界）：https://gameslash.app/en/item/sprite-stacking-four-views-rotating-pixel-game-sprites-nov-2026
- Sulat 实测（灯塔/拖船/直升机）：https://news.sulat.com/2026/12/07/sprite-stacking/
- Noonz 手绘树切片视频（经 Flame 文章转引）：https://www.youtube.com/watch?v=1xFVVvoT6eg
