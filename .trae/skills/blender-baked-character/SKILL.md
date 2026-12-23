---
name: blender-baked-character
description: 用 Blender 低模角色 + 骨架烘焙 8 向 8 帧走路帧表，输出描边 atlas.png 与 character.json，并可在 viewer 里试走。适用于要新做一个可自定义、带 8 向动画的化身，或修改现有角色造型/步态后重烘；触发词：烘焙角色、低模角色、走路帧表、8 向帧表、角色 atlas、character.json、低模化身。
---

# Blender 低模角色烘焙

## 适用与边界

一套角色 = 一份 **spec**（部件网格、色板、骨骼、绑定、半周期步态、导出元数据）+ 通用管线脚本。
通用脚本在本 skill 的 `templates/`；角色 spec 和成品在 `packages/town-view/assets/characters/<id>/`：

```
packages/town-view/assets/characters/<id>/
  source/spec.py      唯一权威源（入库）
  atlas.png           8 行（方向）× 8 列（帧）描边帧表，48×64 cell（入库）
  character.json      运行时清单：cell/anchor/grid/directions/fps/speed 等（入库）
.tmp/character-bake/<id>/raw/   烘焙中间产物（gitignored，可随时重烘）
```

边界：
- 不做 `.blend` / `.glb` 入库；脚本即源，删掉 `.tmp/` 能完整重烘。
- 不做多角色抽象层、不做换装系统：需要新角色就复制一份 spec 改数值。
- 只产帧表与清单，不接入 `packages/town-view` 运行时（那是另一件事）。
- 只跑帧表/atlas 不需要 Blender；只有重烘才需要 Blender 5.3 + MCP addon（TCP 9876，GUI 实例）。

## 工作流

1. 复制现有 spec 为新角色目录 `packages/town-view/assets/characters/<id>/source/spec.py`，改 `PALETTE` / `build_parts()` / `META`（必要时改 `BONES`、`BIND`、`HALF_CYCLE`）。
2. 在运行中的 Blender 里通过 MCP `execute_blender_code` 调用 `templates/bake.py`：

   ```python
   import runpy
   runpy.run_path(r'<repo>\.trae\skills\blender-baked-character\templates\bake.py',
                  init_globals={'SPEC_PATH': r'<repo>\packages\town-view\assets\characters\<id>\source\spec.py'},
                  run_name='__main__')
   ```

   预期打印 `static ok: N parts` 与 `walk ok: N parts, M bones, 8 dirs x 8 frames`。
3. 用系统 Python（带 PIL）描边并打包：

   ```
   python .trae/skills/blender-baked-character/templates/outline_atlas.py --char packages/town-view/assets/characters/<id>
   ```

   生成 `<char>/atlas.png`、`<char>/character.json`，审核图在 `.tmp/character-bake/<id>/raw/review/`（`sheet.png` 4x 全表、`walk-zoom.png` 南/东南/东 6x、`turnaround.png` 静态 8 向 6x）。
4. 看审核图，逐项过验收门槛；不过就改 spec 回第 2 步。
5. 从仓库根起静态服务（如 `python -m http.server 8103 --bind 127.0.0.1`），打开 `.trae/skills/blender-baked-character/templates/viewer/index.html?char=/packages/town-view/assets/characters/<id>`，WASD 试走确认方向、帧率、锚点。

## spec 契约

必须导出：`PALETTE`（色键→sRGB 三元组）、`META`（`id/display_name/canvas/anchor/fps/speed_px/outline/part_count/bone_count`）、`build_parts(make_builder, parent)`（返回部件对象列表，网格坐标用体素单位）、`BONES`（`(name, head, tail, parent)` 列表）、`BIND`（部件名→骨名）、`HALF_CYCLE`（4 帧半周期，每帧含 `thighL/shinL/thighR/shinR/armL/forearmL/armR/forearmR/dx/dz/hips_yaw/spine_yaw/pitch`）。

## 硬约束与已知坑

- **渲染固定参数**（`pipeline.setup_scene`）：Workbench、`canvas` RGBA 透明、FLAT + MATERIAL、关阴影/腔体/物体描边、`filter_size=0`、AA OFF、Standard/None/exposure 0、正交 `ortho_scale=3.1`、pitch 30°、相机 `(0, -10·cos30, 1.25 + 10·sin30)`。改了相机就必须重算 `META.anchor`。
- **坐标事实**：`V=0.1` 米/体素，1 体素 = 2.065 px；原点投影恒定在像素 `(24, 54.35)`（脚底锚点），48×64 画布；角色面朝 -Y，+X 是角色左侧（面朝南时出现在屏幕右侧）。方向靠旋转根物体 `rotation_euler.z`（`DIR_YAW`：south=0 逆时针每 45° 一档）。
- **颜色空间**：Workbench + Standard 会把线性值编码回 sRGB，所以材质颜色必须先用 `srgb_to_lin()` 线性化再写 `diffuse_color`；直接写 0-255/255 会整体被二次提亮。
- **骨骼轴向**：hips/spine/head 的 local X=世界 X（`rx>0` 前倾），local Y=世界 Z（`ry` 为扭转）；hips 位移 `(dx, dz, 0)` 米。四肢骨指向 -Z：`rx<0` 前摆、`rx>0` 后摆；`shin rx>0` 屈膝；`forearm rx<0` 屈肘。`pipeline.animate` 会先清空再写每帧关键帧，并把 fcurve 设为 LINEAR（同时兼容 Blender 4.4+ 的 layered action）。
- **刚性绑定**：整个部件 100% 权重绑到一根骨、不做权重混合；部件 pivot 设在对应关节位置，否则旋转时会撕开。
- **脚踝缝**：裤腿与靴筒之间只要有空隙，1px 描边就会把它涂成深色线，看起来像脚断了——必须有过渡体块压住两端（bz 例：`pants` 脚踝桥接椭球）。
- **裙摆穿模**：裙子长过膝盖时走路必然被大腿从前面顶穿；保持裙摆高于膝盖，同时把大腿收细内收、步幅控制在腿长可消化的范围。
- **描边**：alpha≥128 的 4 邻域透明像素涂 `META.outline`（当前 `(58,32,20)`），每帧独立做；atlas 行序 = `character.json.directions`，列 = 帧 1→8。
- **fps 与速度成对调**：改步幅/节奏时 `META.fps` 与 `META.speed_px` 一起改，否则脚会滑步（当前 11fps / 43px/s）。

## 验收门槛与回退

- `bake.py` 正常打印两个 ok，`outline_atlas.py` 打印 atlas `(frameW × cols, cellH × rows)` 且 `character.json` 字段齐全。
- `review/sheet.png` 逐行看过：8 方向不镜像错位、不穿模、不露底；`walk-zoom.png` 确认迈步与摆臂、脚底不抖；`turnaround.png` 确认静态造型。
- viewer 里 WASD：方向切换对、行走时帧号推进、松手回第 1 帧、锚点在脚下而非身体中心。
- 重烘后若 `atlas.png` 与上一版逐像素一致，说明 spec 改写无回归。
- 回退：`.tmp/` 下的 raw 可删重烘；spec 有版本管理，改坏了 `git checkout` 该文件再重跑第 2、3 步。

## 模板文件

| 文件 | 用途 |
| --- | --- |
| `templates/pipeline.py` | Blender 侧通用库：材质、Builder、相机场景、骨架、绑定、步态镜像/动画、按方向渲染 |
| `templates/bake.py` | Blender MCP 入口：读 spec → 渲染静态 8 向 + 8×8 行走原始帧 + `raw/meta.json` |
| `templates/outline_atlas.py` | 系统 Python + PIL：逐帧描边、拼 atlas、写 `character.json`、出审核图 |
| `templates/viewer/index.html` | 读 `character.json` + `atlas.png` 的试走页（WASD，`?char=` 指定角色目录） |
