# 低模角色走 Blender 骨架烘焙帧表

`packages/town-view` 的镇民化身原先只有 #43 的 40×56 分层化身（扁平像素叠层），没有走路动画，也不带身体转向。要让化身在八向移动时走起来，需要一个能重复制作、能随换电脑带走、并且成品仍是普通像素精灵的方案。我们选择用 Blender 建低模角色并绑骨架，烘焙成 8 向 × 8 帧的描边帧表（atlas），再以 `character.json` 清单描述帧格与锚点；管线脚本整理成项目 skill，角色规格与成品图集一并入库。

## Considered Options

- **在分层化身上手绘 8 向走路帧**：像素量 64 帧起步且换装组合爆炸，八向一致性靠人眼对齐，弃用。
- **运行时直接渲染 3D 角色**：与像素小镇的美术口径冲突，锚点与瓦片体系都要重做，弃用。
- **把 `.blend` / `.glb` 资产入库，烘焙脚本放本机**：跨机器要带 Blender 工程与 MCP 插件状态，二进制定稿难以审阅；改由脚本即源（spec + 通用管线）重烘即可复现，弃用。
- **每方向每帧单独文件入库**：8×8 共 64 张 PNG，引用散乱、加载与缓存不友好，弃用。
- **采用**：spec 脚本入库 + 通用管线进 skill `templates/` + 单张 atlas PNG 与 `character.json` 入库；原始帧放 `.tmp` 可删可重烘。

## Consequences

- 新增项目 skill `.trae/skills/blender-baked-character/`：通用脚本（pipeline/bake/outline_atlas/viewer）不写死角色数值；角色数值（色板、部件网格、骨骼、绑定、半周期步态、元数据）在 `packages/town-view/assets/characters/<id>/source/spec.py`，是唯一权威源。
- 烘焙依赖 Blender 5.3 + BlenderMCP addon 的实时 GUI 实例；仅跑描边与打包只需要系统 Python + PIL。换电脑时无需携带 `.blend`/`.glb`，重跑 skill 工作流即可重烘出同一张图集。
- 绑定为刚性绑定（整个部件 100% 权重到一根骨，不做权重混合），关节靠体块重叠与脚踝桥接体块掩盖，避免描边把缝隙画成断线；裙摆保持及膝，避免走路穿模。
- 运行时接入（#45）与 #43 分层化身并存：`avatar-look.ts` 用 `AvatarLook` 描述外观（`baked` 带 `characterId`，`layered` 带 `AvatarSelection`），`avatar-runtime.ts` 的 `createAvatarView` 按外观建场景实体并支持原地 `switchLook`，`avatar-loader.ts` 按 `character.json` 加载 atlas 与参数，骨架化身加载失败时回退到分层化身默认选择；两种外观共用站位点，切换不挪位置。`mount.ts` 已接入最小本地预览：WASD/方向键以 43px/s 地面速度走动、八向切帧、镜头跟随；碰撞、寻路与手机操控仍留给 #22 本地漫游。
- 帧表固定 48×64 cell、锚点 (24, 54.35)、8 向 8 帧、fps 11 与地面速度 43px/s 成对出现；改相机或步幅时必须同步更新 `character.json`。
- 该工作流的约束与踩坑记录在 skill 的 `SKILL.md`；术语「骨架化身」「烘焙帧表」进入 `GLOSSARY.md`。
