---
name: blender-3d-asset
description: 用 Blender（MCP 实时建模）制作带 3D 体积的像素精灵：逐体素建模 → 导出 glb → ply2d convert 切片 → 真实运行时预览 → 转台与 1:1 验收。适用于树、灌木等有机形态的 2.5D 体素资产；触发词：3D 像素精灵、分层精灵、精灵堆叠、Blender 建模、ply2d 转换、体素模型、glb 体素化、2.5D 资产。
---

# Blender 像素精灵工作流

把「参考图/造型描述」做成通过验收的 3D 体素**精灵**（分层精灵／精灵堆叠），落到 `.glb` + ply2d 切片产物。不覆盖**素材库**入库（目录、manifest、证据文件按所在仓库的素材流程另做）。

## 适用与边界

- 有机形态（树、灌木等）优先走本流程；方盒、圆柱类硬表面仍可用四视图**模型表** + **堆叠闸门**。
- 路线不经过**四视图模型表**与**堆叠闸门**，**体积来源**记为**直接构建体素**（如在 Blender 里逐体素建模）。
- 本流程已固化为 ADR：`docs/adr/0007-blender-voxel-modeling-for-organic-sprites.md`（在 `our_home` 仓库里）。

## 工作流

1. **定参考与目标**：准备参考**单件**（如文生图候选，纯色底单物体）或现有**精灵**作为对照；原型阶段用 `--resolution 64`，1:1 验收用 `--resolution 48`。
2. **在实时 Blender 里用 MCP 建模**：先确认 Blender 打开且 MCP for Blender 服务就绪；用 `execute_blender_code` 执行 `templates/builder.py`（把模板复制到 `.tmp/<asset>/builder.py` 后再改造型函数与 `PALETTE`）。不要只写 headless 脚本绕过 MCP；建模脚本是唯一可重跑源。
   - MCP 调用方式（模板文件里的 `# MCP 用法示例`）：重置场景 → `runpy.run_path` → 调 `build_trunk` / `build_canopy` / `build_mesh` → 用 `bpy.app.timers.register` 延迟导出 `.glb`。
   - 造型规则：有机形态由多个独立团块叠压（如树冠 = 18 个大花团 + 每团 5–7 个小绒球），每团按内部高度做 6 档颜色渐变；树干、根须、分叉枝要可见；禁止用单一椭球糊成一坨。
3. **导出 `.glb`**：`export_yup=True`（默认 +Y up，ply2d 的 `--up y` 正好对上）；MCP 上下文里必须用 timer 延迟导出，否则 `active_object` 报错。
4. **ply2d 切片**：
   ```bash
   npx ply2d convert .tmp/<asset>/<asset>.glb -o .tmp/<asset>/out --name <asset> --resolution 64 --colors 32 --up y
   ```
   `--fill` 默认关；1:1 检查把 `--resolution` 换成 48。
5. **预览与验证**（命令在仓库根执行，模板路径相对 `.trae/skills/blender-3d-asset/`）：
   - `python .trae/skills/blender-3d-asset/templates/preview.py .tmp/<asset>/out --name <asset>` → 16 角度转台图 + 0° 放大正面
   - 把 `.trae/skills/blender-3d-asset/templates/viewer/index.html` 复制到 `.tmp/<asset>/viewer/`，在仓库根运行 `node .trae/skills/blender-3d-asset/templates/serve.mjs --port 8100 --root <repo>`，打开 `http://localhost:8100/.tmp/<asset>/viewer/index.html?stack=/.tmp/<asset>/out/<asset>.stack.json`（真实 `createSpriteStack` 运行时，可拖拽旋转、点切片分离）
   - `python .trae/skills/blender-3d-asset/templates/compare.py --stack-dir .tmp/<asset>/out48 --old <现有精灵 sprite.png> --name <asset>` → 48px 1:1 并排（可选 `--ref <参考整图>`）。
6. **验收**：见下方门槛；不达标就记录结论并回退为单层**精灵**，不硬凑。

## 硬约束与已知坑

1. **建模必须通过 Blender MCP 在实时 Blender 里做**；脚本要能无头重跑，但不能只在后台跑。
2. **直接导出球体/普通网格会被 ply2d 采样成空心表面壳**（体素化只记录离三角面 0.62 体素内的体素），切片全是圆环、旋转即碎。必须在 Blender 里**逐体素生成内缩立方体**（0.35..0.65）并加包围盒锚点把最大边（如 Z）钉在 `64`，才能 1:1 还原、不串色。
3. **MCP 执行上下文里 `bpy.ops.export_scene.gltf` 会报缺 `active_object`**：用 `bpy.app.timers.register(export_fn, first_interval=0.2)` 延迟到主循环导出；不要忘了等定时器跑完再切文件。
4. **`ply2d convert --sheet 16` 在 0.1.1 里转台帧会逐渐漂移出画框**：官方运行时预览用 `templates/viewer/index.html`（`createSpriteStack`）；快速静帧检查用 `templates/preview.py` 自己堆叠切片条。
5. **默认参数**：`--resolution 64`（原型）、`48`（1:1 验收）、`--colors 32`、`--fill` 关、`--up y`。
6. **造型禁止单一椭球**：大团之间留暗缝、团内按高度渐变、表面撒浅色花瓣点；树干/根/枝要独立绘制并确保从花团缝隙可见。
7. **验收闭环**：转台图、切片条、真实 ply2d 运行时、与参考/现有精灵的目标分辨率并排，四样都看。
8. **中间产物全部放 `.tmp/<asset>/`**（gitignored），不入 git；正式入库另补素材库目录与证据。
9. Blender 窗口被关闭后 MCP 不可用；继续建模前先重开 Blender 并确认 MCP 连接。
10. `templates/viewer/index.html` 依赖仓库里已有 `node_modules/ply2d`，`serve.mjs` 必须以仓库根为 `--root` 运行。

## 验收门槛与回退

1. 目标分辨率（48px）1:1 并排下可辨认是目标物体；
2. 0°/45°/90°/135° 轮廓明显不同，不是蛋/桶/方盒；
3. 颜色 ≤32 色，色板贴近参考**单件**且符合当前项目**色板**；
4. 建模脚本 + 固定 seed 可重跑，结果一致。

任一条始终不达标：记录「该件不适合体素建模」留档，回退为单层**精灵**。

## 模板文件

以下路径相对本 skill 目录（`.trae/skills/blender-3d-asset/`）：

| 文件 | 用途 |
| --- | --- |
| `templates/builder.py` | 体素建模骨架：通用层（体素椭圆/胶囊、逐体素网格与锚点、材质、glb 导出）+ 樱花树示例造型，换物件改造型函数与 `PALETTE` |
| `templates/preview.py` | 从切片条按多角度堆叠出转台图与正面放大图 |
| `templates/compare.py` | 目标分辨率精灵与现有精灵/参考图的 1:1 并排对比 |
| `templates/serve.mjs` | 无依赖静态服务，供 viewer 页面加载 ply2d ESM 与切片 |
| `templates/viewer/index.html` | `createSpriteStack` 真实运行时预览页，`?stack=<manifest 路径>` 指定体积 |
