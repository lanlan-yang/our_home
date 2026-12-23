# 可自定义角色的动画与换装：逐帧精灵表、2D 骨骼、3D 烘焙与生成式方案

调研日期：2026-12-23。范围：本地基线（`packages/town-view` 的 #43 分层化身素材与处理脚本）加引擎/工具官方文档、官方博客与论坛、开发者一手分享、官方 API 文档。每条关键结论尽量给出一手来源；只能找到二手/社区资料时在文中标注「二级」「社区」「未核实」。只调研，不改代码。

要回答的问题：**「可自定义角色（换装/捏人）是怎么做动画的？如果走路只能靠固定的成品精灵图逐帧播放，是不是就没法自定义了？」** 本文把「可自定义」拆成部件组合、颜色/纹理、朝向、动画四个维度，分别看 2D 骨骼、经典像素游戏同构层表、配色替换、3D→2D 管线、生成式工具如何覆盖。

## 结论

1. **「固定成品精灵图 + 逐帧播放」完全可以自定义；不可自定义的只是「一张不可拆的整图」**。可自定义的关键是把成品图做成**同构帧表**（paper doll，纸娃娃：所有部件层共用同一张画布、同一格尺寸、同一锚点，逐方向逐帧叠放）：Stardew Valley 的农夫自下而上叠 Head/Torso/Boots → Pants → Shirt → Accessories → Hair → Hat → Arms，每层各是一张独立精灵表、走路每方向 4 帧；RPG Maker 的角色生成器则是把选项**离线合成**后导出成品行走图（[Stardew Valley Wiki: Modding:Farmer sprite](https://stardewvalleywiki.com/Modding:Farmer_sprite)，社区二级；[RPG Maker MV 官方指南](https://rpgmakerofficial.com/product/mv/guide/004_003e.html)，一手）。Habbo 与 Terraria 也走「部件贴图 + 预生成各方向/动作帧」（[HAFN 化身规范](https://habbianos.github.io/notations/avatar-figure/)，社区二级；[Terraria Wiki: Dyes](https://terraria.wiki.gg/wiki/Dyes)，社区维基二级）。
2. **成本的真实公式是「层数 × 方向数 × 帧数」，颜色是唯一能靠算法消掉的维度**。Stardew 在基础图上预留调色板区域（肤色、眼睛、靴、裤、臂、衬衫袖）按调色板重着色，颜色不新增图；Terraria 用染料槽改已装备盔甲/时装/配饰的颜色与纹理；Minecraft 用一套固定人形模型 + 任意 64×64 贴图承载所有皮肤（[Stardew Valley Wiki: Modding:Farmer sprite](https://stardewvalleywiki.com/Modding:Farmer_sprite)；[Terraria Wiki: Dyes](https://terraria.wiki.gg/wiki/Dyes)；[Microsoft Learn: Introduction to Skin Packs](https://learn.microsoft.com/en-us/minecraft/creator/documents/skinpack?view=minecraft-bedrock-stable)，官方）。我们项目 #43 已经在做离线色带换色（`scripts/process-avatar.ts:37-45` 的 `AvatarRecolor`），颜色维度不需要再花手绘量。
3. **2D 骨骼确实能让换装复用同一套骨骼动画，机制是把动画与具体贴图解耦**：Spine 的 skin 是「槽位占位名 → 附件」映射，运行时把多个部件 skin 合并成一个（`new Skin` + `addSkin("shirt/pink")`…），换装后 `setSkin → setSlotsToSetupPose → animationState.apply`；用「留白足够的模板图」保证任意附件都挂在同一位置（[Spine: Runtime Skins](https://en.esotericsoftware.com/spine-runtime-skins)，官方）。Unity 的 Sprite Swap / Sprite Library、Godot 的 `Polygon2D` + `Bone2D` + 权重、Live2D 的姿势切换都是同一思路（[Unity: Swapping individual Sprites](https://docs.unity3d.com/Packages/com.unity.2d.animation@9.0/manual/CharacterParts.html)；[Godot: 2D skeletons](https://docs.godotengine.org/en/4.6/tutorials/animation/2d_skeletons.html)；[Live2D: 创建有姿势切换的动态](https://docs.live2d.com/zh-CHS/cubism-editor-manual/change-pose/)，均官方）。
4. **但像素风下骨骼的旋转与网格变形会与像素网格打架，这是有官方说明和实战教训的**：Spine 的 Pixel grid 按 viewport 光栅化以模拟像素画，官方人员明确「图与网格未对齐就必然滤波」，图像偏差半像素就可能丢整行/列（[Spine Settings](https://en.esotericsoftware.com/spine-settings)；[Spine 论坛帖](https://eu.esotericsoftware.com/forum/d/17146-why-does-my-pixel-grid-character-look-weird-in-pixel-grid)，官方回复）。像素游戏《Dan the Man》的开发者介绍他们用 Spine 的结论是：**像素画不用 mesh/权重、去掉运动插值、部件尽量少、只在长时间静态姿势（idle、收招）把部件画好，用旋转在关键姿势间过渡**（[Spine 论坛：Using Spine with Pixelart in Dan The Man](https://eu.esotericsoftware.com/forum/d/7532-using-spine-with-pixelart-in-dan-the-man)，一手）。部件拆分本身还要额外美术（被遮挡处要画、关节圆头重叠、前后层拆开、描边随旋转保留，[Spine 官方博客：How to cut your assets for animation](https://eu.esotericsoftware.com/blog/How-to-cut-your-assets-for-animation)）。
5. **3D 低模 → 烘焙 2D 帧是「大量自定义 × 多动画」的标准解，《Dead Cells》是代表**：先画 2D 像素模型表，再在 3ds Max 建极简模型与骨架，用自研程序以小尺寸无抗锯齿渲染成 PNG 序列并输出法线，交给卡通着色器；30 FPS 关键帧烘焙。好处是加新造型/换装非常简单、同一套动画能套不同模型；坏处是帧间像素闪烁不可避免、需要人工修帧（[Dead Cells 流程译文](https://sudonull.com/post/14066-Dead-Cells-Using-3D-Pipeline-for-2D-Animation)，二级；[Famitsu 开发者座谈](https://s.famitsu.com/news/201906/04177285.html)，一手）。
6. **生成式（PixelLab）能出 8 方向静态帧、按模板出动画、并把一套骨架存成 aseprite 图层跨角色复用，但「逐搭配出图」仍是乘法**：按项目现有 6 发型×4 色×5 胡须×7 头饰×6 服装×6 色 = 30240 种搭配，逐套出图不现实；只能「每层出一次无色模板 + 离线换色」，且风格/跨帧一致性与返工仍需人工（[PixelLab API](https://www.pixellab.ai/pixellab-api)；[PixelLab: Animate with skeleton](https://www.pixellab.ai/docs/tools/animate-with-skeleton)，官方）。
7. **对当前项目：推荐「固定成品帧表 + 同构分层模板 + 离线色带换色」，不做实时骨骼旋转，不做实时 3D；生成式只当补帧草稿**。现有 `composeAvatarLayers` 已经把 5 层按 40×56 同画布同锚点叠放（`packages/town-view/src/avatar.ts:259-293`），要补的只是「把单张图扩展成 3 个绘制方向 × 4 帧走路」的帧模板：#43 的 23 个非空造型里，手绘无色模板约 130 余张 40×56，颜色变体由脚本生成，输出约 550 张 PNG，仍是 1:1 像素贴图、与 ply2d 软件光栅零冲突；#44 的 64×64 8 向静态图尺寸与风格独立，保留作 NPC 或造型参考，不并入同一层表。

---

## 1. 问题拆解与本项目基线

### 1.1 「逐帧成品」与「自定义」是三件独立的事

- **画面来源**：手绘逐帧成品图 / 2D 骨骼实时变形 / 3D 模型烘焙或实时渲染 / 生成式出图。它只决定「像素怎么来」，不决定能不能换装。
- **换装机制**：整图替换 / 同构分层叠放（授权时合成或运行时合成）/ 骨骼 skin 切换 / 3D 模型与贴图替换。前三种都能配任意画面来源。
- **颜色机制**：离线生成多张颜色变体 / 运行时调色板替换 / 着色器染色 / 任意画贴图。

「只能逐帧播放成品图，所以没法自定义」的直觉只对一种情况成立：**成品图是一整张不可拆、各造型之间帧表对不上**。只要所有部件共用同一帧模板，逐帧成品图本身就是可自定义的（见第 3 节）。

### 1.2 本地基线（#43 与 #44）

| 项 | 现状 | 本地依据 |
| --- | --- | --- |
| 画布与锚点 | 所有层共用 40×56 画布；锚点为底边中心 `(20, 55)`，与道具脚下站位点一致 | `packages/town-view/src/avatar.ts:8-17`；`assets/manifest.json:536-543` |
| 叠放顺序 | 自下而上 `["base", "outfit", "hair", "facial-hair", "headwear"]`；`composeAvatarLayers` 硬边像素覆盖，帽类按 `hidesHairTop` 裁掉高出帽顶的头发 | `src/avatar.ts:20, 71-87, 259-293` |
| 选项规模 | base 1；发型 6 款 × 4 发色（ink/brown/chestnut/flax）；胡须 4 款 +「无」；头饰 6 款 +「无」；服装 6 款 × 6 主色（moss/navy/brick/ochre/denim/plum） | `src/avatar.ts:33-113`；`src/avatar-assets.ts:8-160` |
| 文件数 | 71 张静态 PNG（1 + 24 + 4 + 6 + 36），非空造型 23 个（1+6+4+6+6） | `src/avatar-assets.ts:85-159` |
| 素材管线 | 1024×1024 洋红底原图（manifest 记录为 Seedream 生图）→ 基础层 `canvas-place` 摆到 40×56，叠层 `layer-diff` 与基础图做像素差分提层 → 按 `AvatarRecolor.palettes`（颜色 id → 5 阶明暗色带）离线生成颜色变体写出 | `scripts/process-avatar.ts:1-6, 17-86`；`assets/manifest.json:550-561, 604-640` |
| 朝向与动画 | 只有朝南静态图（任务描述；代码里没有方向/帧字段，#44 另有一批 64×64 8 向静态转面帧） | `src/avatar.ts` 全文无朝向/帧定义 |

两条已有的工程结论（任务描述中的原型验证）与第 2 节的文献一致：**① 把单张成品图按头/躯干/腿切开做步态，腿会像断的；② 实时拆件旋转做奔跑会出现关节像素抖动、空隙与锯齿**。所以下面讨论的「自定义 + 动画」必须避开「拆一张成品图再转」这条路。

---

## 2. 2D 骨骼与纸娃娃

### 2.1 换装如何复用同套骨骼动画

| 工具 | 换装机制 | 关键约束 | 来源 |
| --- | --- | --- | --- |
| Spine | skin = 「槽位占位名 → 附件」映射；运行时新建空 skin 并 `addSkin` 合并多件装备 skin，再 `setSkin → setSlotsToSetupPose → animationState.apply`；编辑器 3.7 起 Skins 视图可同时固定多个 skin 并按顺序叠看 | 附件按父骨骼定位；不同尺寸的附件用「留白足够的模板图」保证挂同一位置（多余留白可由打包器裁掉） | [Runtime Skins](https://en.esotericsoftware.com/spine-runtime-skins)、[Spine 3.7 released](https://en.esotericsoftware.com/blog/Spine-3-7-released)（官方） |
| Unity 2D Animation | Sprite Swap：交换单个部件的精灵；Sprite Library + Sprite Resolver 按类目/标签换整套皮肤 | 未绑骨的被替换精灵 pivot 不同或尺寸差大时会错位，要调 Custom Pivot；绑骨精灵的 pivot 被骨骼覆盖 | [Swapping individual Sprites](https://docs.unity3d.com/Packages/com.unity.2d.animation@9.0/manual/CharacterParts.html)、[Sprite Swap samples](https://docs.unity3d.com/Packages/com.unity.2d.animation@11.0/manual/ex-sprite-swap.html)（官方） |
| Godot | `Polygon2D` 逐件画多边形 + `Bone2D` 骨骼链 + 权重绘制；节点顺序控制遮挡，内部顶点（internal vertices）解决三角剖分弯曲异常；可导入 Spine/DragonBones 或用内置骨骼 | 每件要单独画多边形并调权重；像素精度无专门说明 | [2D skeletons](https://docs.godotengine.org/en/4.6/tutorials/animation/2d_skeletons.html)、[Bone2D](https://docs.godotengine.org/en/4.5/classes/class_bone2d.html)（官方） |
| Live2D | 姿势切换：需在模型上分离要切换的部件，在动画文件打键，Viewer/SDK 用 `pose3.json` 管理可见部件 | 面向高分辨率插画式网格变形；未找到 Live2D 官方像素画支持说明 | [创建有姿势切换的动态](https://docs.live2d.com/zh-CHS/cubism-editor-manual/change-pose/)、[Notes on Pose Switching](https://docs.live2d.com/en/cubism-sdk-tutorials/attention-changepose/)（官方） |
| DragonBones | 数据格式与 Spine 类似（骨架/皮肤/插槽） | 维护状态说法不一：社区 npm 包页称原公司已多年停更，另有社区文档称 runtime 仍在维护，未找到官方公告 | [npm: dragonbones-pixijs](https://www.npmjs.com/package/dragonbones-pixijs)、[OpenHub: DragonBones](https://openhub.net/p/dragonbones_github_com)（社区，未核实） |

要点：**这套机制能成立的前提是「所有可换部件都画在同一套骨骼坐标系里、用模板留白对齐」**——这和有帧模板的逐帧成品图要求是同一件事，只是骨骼方案把「对齐」交给枢轴与模板图，把「多方向」交给骨骼变换。

### 2.2 像素风下骨骼旋转与网格变形的问题

- **Pixel grid 是视口光栅化，不是像素对齐**：Spine 设置里的 Pixel grid 让骨架按 viewport 渲染光栅化以模拟像素画，官方文档标注每骨架限制 2048×2048 像素；Smoothing 为 0 时用最近邻采样（[Spine Settings](https://en.esotericsoftware.com/spine-settings)）。
- **图与网格不对齐必然滤波**：Spine 官方论坛帖中官方人员解释，pixel grid 是把网格光栅化写回网格，当图像像素与网格像素不对齐时必然发生滤波（取最近或平均像素），图像偏差半像素就可能丢掉整行/整列（[Spine 论坛帖](https://eu.esotericsoftware.com/forum/d/17146-why-does-my-pixel-grid-character-look-weird-in-pixel-grid)）。
- **实战取舍（Dan the Man，像素动作游戏）**：开发者称游戏原本是逐帧像素动画，为了做到「可自定义角色、能穿/组合大量不同部件」且逐帧画全部招式太贵而引入 Spine；具体做法是像素画不使用 mesh/权重等高级功能、关掉运动插值、尽量少分部件（让做服装便宜）、只在长时间静态姿势（idle、攻击收招）把各部件画好、用旋转在关键姿势之间过渡；他自评这是「能蒙混过关」的做法（[Spine 论坛帖](https://eu.esotericsoftware.com/forum/d/7532-using-spine-with-pixelart-in-dan-the-man)）。这与我们「实时拆件旋转会抖动、空隙、锯齿」的结论一致：**像素风用骨骼，能接受的是「槽位切换 + 少量整部件旋转」，而非连续肢体摆动与网格变形**。
- **拆件美术规范**（Spine 官方博客）：被遮挡的部分也要画全，否则转动会露空；关节处画成接近圆形、互相重叠的端头，避免露缝并增大可用旋转角；前/后层分到不同图层（可用同权重或 weld 焊接）；有描边的风格要在肢体上下都画描边，旋转后轮廓仍成立；需要弯曲的部件从直图开始画；PSD 导入加 origin 便于后续加素材（[How to cut your assets for animation](https://eu.esotericsoftware.com/blog/How-to-cut-your-assets-for-animation)）。这套规范本身就把美术成本抬高了一截。

**小结**：2D 骨骼很适合「高分辨率插画风、部位少、换装多」的角色（换一件衣服只画一个附件，动画复用）；对「16px 瓦片 + 40×56 像素小人 + 俯视 3/4 视角」的项目，骨骼还要额外解决「俯视转向」——等距/俯视角下不同朝向不能靠平面旋转得到，仍得按方向准备部件或骨骼，省不掉方向乘法。

---

## 3. 经典像素游戏的部件做法

### 3.1 对照表

| 游戏/工具 | 架构 | 自定义维度 | 动画来源 | 颜色如何变 | 来源级别 |
| --- | --- | --- | --- | --- | --- |
| Stardew Valley | 同构分层帧表：各层各是一张精灵表，按固定顺序叠放（Head/Torso/Boots → Pants → Shirt → Accessories → Hair → Hat → Arms）；农夫 16×32，走路每方向 4 帧（3 个不同姿势 F1F2F1F3），左朝向是右朝向水平翻转 | 发型、帽子、衬衫、裤子、配饰（眼镜、胡须等）、肤色 | 手绘逐帧 | 基础图预留调色板区域（肤色、眼睛、靴、裤、臂、衬衫袖）按调色板重着色 | 社区 Wiki（二级）[Modding:Farmer sprite](https://stardewvalleywiki.com/Modding:Farmer_sprite) |
| Terraria | 头/腿/身分件贴图（玩家贴图命名如 `Armor_Head_#`、`Armor_Legs_#`、`Armor/Armor_#`）；盔甲槽 + 时装槽 | 盔甲/时装/配饰外观独立于属性 | 贴图按装备槽绘制 | 染料槽改变已装备盔甲、时装、配饰的颜色和/或纹理（维基列出 119 种染料） | Re-Logic 官方论坛玩家帖（一手，细节有限）[链接](https://forums.terraria.org/index.php?threads/i-need-help-with-vanity-and-wings.108910/)；[Terraria Wiki: Dyes](https://terraria.wiki.gg/wiki/Dyes)（社区维基，二级）；[tModLoader 文档镜像](http://tmp.mosra.cz/terraria-docs/Terraria.ModLoader.ModItem.html)（`DrawHands`/`DrawHair` 等绘制钩子） |
| Habbo | 等距 2D 纸娃娃：化身外观是由 figuredata 派生的多部件串，每部件编码类型/setId/至多两个颜色 id；部件按方向与动作出图 | 发色、服装、配饰等大量组合 | 预生成各方向/动作帧（8 方向） | 部件串里带颜色 id | 社区规范 [HAFN](https://habbianos.github.io/notations/avatar-figure/)、[HAFN v2.0](https://habbianos.github.io/notations/avatar-figure/spec/HAFN-v2_0.html)；开源渲染器 [nitro-renderer](https://github.com/billsonnn/nitro-renderer)；[参数说明帖](https://retrotools.xyz/threads/arcturus-latest-nitro-imager-krews-org.45/)（二级）；未找到 Sulake 官方架构文档 |
| RPG Maker MV 角色生成器 | **离线合成**：在生成器里选多项设定生成原创角色，导出脸/行走/倒地/战斗成品图后导入工程 | 生成器预设的有限维度 | 导出即成品帧表 | 生成时烘焙进成品图 | [RPG Maker MV 官方指南](https://rpgmakerofficial.com/product/mv/guide/004_003e.html)（一手） |
| Mana Seed（Seliel）商品化素材 | 售卖「Farmer Sprite System」，自称内置角色自定义系统，含多层可换色服装与发型；配套 Character Base 需使用者在基础图上自画原创服装和发型 | 发型、服装、换色层 | 成品精灵表叠层 | 颜色可替换层 | [Seliel the Shaper 资产页](https://selieltheshaper.weebly.com/assets.html)（官方商品说明，一手）；「paper doll 同构布局」类表述来自二手博客 [blakecrosley](https://blakecrosley.com/blog/pixel-art-characters-on-iphone)（二级） |

RimWorld、Maplestory 的一手架构资料本轮未取得，不展开；见第 9 节。

### 3.2 读出来的规律

1. **主流是「逐帧成品图 + 同构叠层」，不是逐帧骨骼**：Stardew、Habbo、Mana Seed、RPG Maker 生成器都能自定义，靠的都是共用帧模板的分层图，运行时或授权时把层叠起来。
2. **每个可换层是独立的整张表**：Stardew 的衬衫通常 8×8 而躯干可达 16 宽——每层只画自己那部分、按统一上半身格对齐（[社区 Wiki](https://stardewvalleywiki.com/Modding:Farmer_sprite)，二级）。也就是说「一件衣服要画的不多，但要按方向 × 帧画全」。
3. **颜色单独处理**：要么预留调色区重着色（Stardew），要么部件串带颜色 id（Habbo），要么染料槽着色（Terraria）——颜色维度不占图。
4. **动作越复杂，自定义越贵**：Habbo 的 8 方向 × 多动作是「叶数 × 8 × 动作帧」；这也是 Stardew 的帽子/头发等配件在部分动作下只做简单遮挡的原因（社区观察，未核实到官方说明）。因此经典方案会**压低每个可换层的动作数量**：把「躯干以下摆动」交给 base/服装走路帧，头发、胡须、头饰这类头部层随身体整体位移而不单独摆动。

---

## 4. 配色 / 纹理可变 + 固定模板

### 4.1 调色板替换（palette swap）

- Stardew Valley 的农夫基础图预留了一批调色区域（肤色、眼睛、靴、裤、臂、衬衫袖），游戏按玩家选择的调色板对这些区域重着色（[Stardew Valley Wiki: Modding:Farmer sprite](https://stardewvalleywiki.com/Modding:Farmer_sprite)，社区二级）。这是运行时换色。
- 我们项目走的是**离线换色**：`AvatarRecolor` 只处理服装的低饱和浅色布料（`fabricOnly`）或头发/胡茬，把颜色 id 映射成 5 阶明暗色带，脚本批量生成 `sprite-<颜色 id>.png`（`scripts/process-avatar.ts:37-45`；`assets/manifest.json:634-640`）。两种方式结果等价，离线版让运行时零开销、但文件数乘上颜色数。
- 限制：换色只能替换「被单独分配了颜色 id 的区域」，阴影/高光保留色阶；跨材质（布料 vs 金属）或带纹理的染色要额外处理。

### 4.2 纹理 / 贴图可变

| 方案 | 机制 | 对 2D 像素的启示 | 来源 |
| --- | --- | --- | --- |
| Terraria 染料 | 染料放进染料槽，改变已装备盔甲/时装/配饰的颜色和/或纹理；维基列出 119 种染料 | 2D 像素可以做到「染色」，但纹理变化是有限种类的预设效果，不是任意生成 | [Dyes](https://terraria.wiki.gg/wiki/Dyes)（二级） |
| Minecraft 皮肤 | 皮肤是一张 PNG 贴图，套在固定人形模型上；Bedrock 的 skin pack 由 `<skin>.png` + `geometry.humanoid.custom`（或 `customSlim`）模型 + `skins.json` 元数据组成 | 自定义自由度来自「任意画贴图」，动画来自模型部件驱动——**这套模板只需要一套动画**，所以 64×64 贴图能承载无限皮肤 | [Make a Custom Skin](https://help.minecraft.net/hc/articles/4408894664461)、[Introduction to Skin Packs](https://learn.microsoft.com/en-us/minecraft/creator/documents/skinpack?view=minecraft-bedrock-stable)（官方） |
| Roblox 分层服装 | 服装是绑到骨骼的 3D 网格 + 笼网格，贴合任意体型 | 3D 化身把「贴合不同体型」做成网格变形，代价是 3D 资产与绑定 | [Layered clothing](https://create.roblox.com/docs/en-us/art/accessories/layered-clothing)、[Layered accessories](https://create.roblox.com/docs/en-us/avatar/layered-accessories)（官方） |
| VRM / VRoid | VRM 是基于 glTF 2.0 的人形化身标准，定义 Humanoid 骨骼以便人形动作在不同化身间复用；VRoid Studio 免费捏 3D 人形 | 3D 路线中「换装/捏人 × 动画复用」已成标准：骨骼先行、外观任意 | [VRM 文档](https://vrm.dev/en/vrm/vrm_about)、[VRoid Studio](https://vroid.com/studio)（官方） |

---

## 5. 3D 低模 → 2D 像素精灵管线

### 5.1 《Dead Cells》的流程（代表案例）

Motion Twin 的 Thomas Vasseur 在 Gamasutra 的文章（原文链接已无法抓取；此处用作者文章的译文与 Famitsu 座谈）描述：

1. 先用 2D 像素**模型表**确定造型与比例（角色约 50 像素高）；
2. 在 3ds Max 建极简低模并绑骨，导出 FBX；
3. 自研渲染程序把模型以**极小的分辨率、无抗锯齿**渲染成 PNG 序列，同时输出法线；
4. 游戏内用卡通着色器处理光照；
5. 动画按 **30 FPS** 关键帧制作后烘焙成序列帧。

收益：加新造型/盔甲等元素非常简单，同一套动画可直接套到不同模型上——这正是「自定义 × 动画」的乘法被 3D 解决掉的地方。代价：帧与帧之间的像素闪烁不可避免，需要人工修；风格统一（像素密度、轮廓、轮廓光）全靠管线纪律（[译文](https://sudonull.com/post/14066-Dead-Cells-Using-3D-Pipeline-for-2D-Animation)，二级；[Famitsu 座谈](https://s.famitsu.com/news/201906/04177285.html)，一手）。

### 5.2 Blender 绑骨烘焙帧序列

- Blender 官方手册说明动画渲染可输出 PNG 帧序列（[Rendering Animations](https://docs.blender.org/manual/en/4.1/render/output/animation.html)）；正交相机用 Orthographic Scale 控制表观大小、平行线保持平行（[Cameras](https://docs.blender.org/manual/en/latest/render/cameras.html)）。
- 若要复刻 Dead Cells 思路，工程上需自己约定：固定正交机位与分辨率、关闭抗锯齿、缩小到 40×56 用最近邻、统一光照与色板、方向与帧命名与现有层模板一致。**这部分属于工程判断，没有找到针对「像素游戏化身换装」的一手指南**。
- 实时路线（3D 实时渲染 → 低分辨率 RenderTexture → 点采样放大）可参考 A Short Hike 的做法（低分辨率 RenderTexture + 点采样、平光、无 AA、软描边），但那是场景相机而非角色换装（见同目录 [2.5D 做法盘点](2026-12-23-2.5d-game-approaches.md) 第 6 条）。对我们项目而言，实时 3D 意味着改写当前纯 TS + ply2d 软件光栅的渲染层，并与 Y 排序混合，风险最大。

### 5.3 3D 路线与「自定义」的天然兼容性

- 换装 = 换网格/贴图，骨骼动画不动（Dead Cells 的结论；VRM Humanoid 的通用动作复用）。
- 代价是帧量：离线烘焙时，**带换装的组合仍然要烘焙**（要么每套搭配烘一遍，要么接受「只有无装模型能换」），否则实时渲染；方向 × 帧 × 帧率 = 序列帧数；像素闪烁修帧是常态化工作。
- 对我们：现有 #43 的 2D 分层图不能直接变成 3D 资产；#44 的 64×64 8 向静态图反而接近 Dead Cells 定义的「2D 像素模型表」，可作建模参考。

---

## 6. 生成式逐套出图（PixelLab）

以下为官方 API 页面抓取于 2026-12-23 的标价与能力（价格和能力可能变动）：

| 端点 | 能力 | 页面标价（64×64） |
| --- | --- | --- |
| `create-character` | 由描述生成 4 方向或 8 方向静态帧 | 4 向 $0.0122；8 向 $0.0173 |
| `create-character-v3` | 从南向参考图（或从零）生成 8 方向 | $0.041 |
| `animate-character` | 用模板动画给角色出 8 帧动画（按方向计费） | $0.0323/方向 |
| `create-character-state` | 生成角色状态/变体 | $0.08 |
| `animate-with-text-v3` | 文本驱动动画（最多 16 帧） | — |

来源：[PixelLab API](https://www.pixellab.ai/pixellab-api)、[MCP 文档](https://api.pixellab.ai/mcp/docs)（官方）。MCP 的 `create_character` 无 seed，可用 `style_character_id` 或参考图统一风格；官方称生成通常需要约 2–5 分钟。

**骨架复用**：PixelLab 的「Animate with skeleton」工具让用户在一张图上摆骨架并生成姿势，骨架可存成图片/aseprite 并套到其他角色上；骨架图层须命名为 `Pose - PixelLab`；`fixed head → always` 能保持帧间头部一致；画布仅支持 16/32/64/128/256（需 Tier 1）（[Animate with skeleton](https://www.pixellab.ai/docs/tools/animate-with-skeleton)，官方）。这意味着可以把「一套骨架」当作姿势模板让不同部件/造型的帧保持同一姿势——但它是**整角色动画工具，不是分层工具**。

**成本测算（按页面标价，仅示意，不含返工与手修）**：

- 4 向单造型 = `create-character` $0.0122 + 4 × `animate-character` $0.0323 = **$0.1414/套**。
- 8 向单造型 = $0.0173 + 8 × $0.0323 = **$0.2757/套**。
- 按「23 个非空造型各出一次」：4 向 ≈ **$3.25**；8 向 ≈ **$6.34**。颜色维度仍走离线色带（否则 ×4 或 ×6）。
- 按「逐搭配出图」：组合数 6×4×5×7×6×6 = **30240 种**，4 向约需 **$4276**，且 30240 套图不可能进入仓库与验收流程——**逐搭配出图在数学上就不可行**。

**风险**：8 方向与 4 方向的生成分辨率默认 64×64，与我们 40×56 模板不同，需缩放并可能损失像素或错位；跨帧一致、透明底、像素对齐、骨骼/风格统一都需人工检查与重画；我们没有找到官方对「分层/部件分离」的支持说明。所以它只适合当**草稿与补帧工具**，不能替代人工修帧。

---

## 7. 现实案例：可自定义 + 流畅走动的架构

- **Stardew Valley（逐帧同构层表 + 运行时调色）**：农夫是 16×32 的叠层成品帧，走路每方向 4 帧（3 种姿势交替），左朝向水平翻转右朝向；各层独立精灵表按固定顺序叠放；颜色在基础图预留的调色区域上按调色板重着色（[社区 Wiki](https://stardewvalleywiki.com/Modding:Farmer_sprite)，二级；官方未公开技术文档）。这直接证明「成品帧表」可以同时是「可自定义 + 流畅走动」。
- **Habbo（等距部件 + 8 方向预生成帧）**：化身是 figuredata 派生的多部件串，每部件带类型、setId 与颜色 id；渲染器按方向（`direction`/`head_direction` 0–7）与动作/手势取对应帧（[HAFN](https://habbianos.github.io/notations/avatar-figure/)、[nitro-renderer](https://github.com/billsonnn/nitro-renderer)、[参数帖](https://retrotools.xyz/threads/arcturus-latest-nitro-imager-krews-org.45/)，二级）。它证明「海量搭配」可以靠「部件 × 方向 × 帧」的预生成表实现，代价是帧量很大。
- **Minecraft（固定模型 + 任意贴图）**：模型固定（`geometry.humanoid.custom` / `customSlim`），皮肤是任意 64×64 PNG，动画由模型部件驱动（[Microsoft Learn](https://learn.microsoft.com/en-us/minecraft/creator/documents/skinpack?view=minecraft-bedrock-stable)，官方）。这是 3D 模板思路的极端形态：自由度全给贴图，动画成本只付一次。
- **Dead Cells（3D 烘焙）** 与 **Dan the Man（逐帧像素 + Spine 部件）** 分别代表「3D 解决组合爆炸」与「2D 骨骼做换装但按像素画纪律克制变形」两条代价更高的路（见第 2、5 节）。

---

## 8. 对我们项目的建议

### 8.1 四条路线对比

| 路线 | 实现代价 | 美术工作量量级（手绘 40×56 无色模板） | 480×270 是否可行 | 与 #43 / #44 衔接 |
| --- | --- | --- | --- | --- |
| **a. 固定成品帧表 + 捏人只做配色/局部替换** | 最低：沿用 `resolveAvatarLayers`/`composeAvatarLayers` 与离线色带；扩展「帧模板」字段与帧序列即可，渲染仍是 1:1 像素叠图 | 「层数 × 方向 × 帧」：base+6 服装走全走路动画，头部层（发 6/须 4/饰 6）每方向 1 张；全维度约 130 余张模板（见 8.2 的算法） | 完全可行：40×56 是画布高度约 1/5，1:1 最近邻绘制，无滤波、无骨骼抖动、与 ply2d 软件光栅一致 | **直接衔接 #43**：朝南 71 张 PNG 即朝南 idle 帧；颜色变体继续由 `process-avatar.ts` 生成；`hidesHairTop` 裁剪规则逐帧沿用。#44 保持独立，不并入层表 |
| **b. 分层部件化 2D 骨骼 + 复用同套动画** | 高：项目无骨骼运行时（ply2d 软件光栅 + 纯 TS），需自研或引入 Spine/Godot 类运行时；网格变形在像素风下需按 Spine pixel grid / Dan the Man 的纪律（不用 mesh、去插值、少部件）；俯视角转向仍要按方向准备部件 | 部件需**重画**：被遮挡处画全、关节圆头重叠、前后层拆开、描边上下都有（Spine 拆件规范）；每个可换层（6 服装×拆分、6 发、4 须、6 饰）都要按部件规范重画，美术量不低于路线 a，且需多方向部件 | 可行但风险高：我们已原型验证实时拆件旋转有抖动/空隙/锯齿；像素 1:1 与光栅化网格难两全 | 与 #43 不通用（现有层是合成成品像素，不能直接绑骨），只能当造型参考；#44 也不通用 |
| **c. 3D 低模化身 + 烘焙 / 实时像素化渲染** | 最高：Blender 低模 + 骨骼 + 服装网格/贴图 + 渲染管线；离线烘焙则组合仍按套烘焙，实时渲染则要重写渲染栈并与 Y 排序混排 | 建 1 个低模人形 + 6 服装 + 6 发 + 6 饰 + 4 须的 3D 资产，动画一套（idle/walk × 3–4 向）；像素闪烁需人工修帧 | 离线烘焙可行（控制为 40×56 最近邻）；实时渲染与当前 ply2d 架构冲突 | 与 #43 不通用（需全部重建）；**#44 的 64×64 8 向静态帧可作「2D 像素模型表」参考**（Dead Cells 流程第一步） |
| **d. 生成式逐搭配出图** | 中（调 API，省手绘）但数量爆炸：30240 种搭配不可能逐套出图；即使只按 23 个非空造型×方向×帧生成也需人工对齐、返工、离线换色；默认 64×64 与 40×56 不一致 | 手绘量降为「修帧」量；按页面标价 4 向 23 套 ≈ $3.25、8 向 ≈ $6.34（不含返工） | 需缩放/重采样到 40×56，像素可能糊；验收仍需逐帧人工检查 | 与 #43 管线同源（#43 原图本身即 Seedream 生成 + 差分提层），**适合作为「北/侧朝向与走路帧」的补帧草稿工具**，不适合作为独立路线 |

### 8.2 推荐：固定成品帧表的「同构分层模板」，颜色离线色带，生成式只补草稿

理由：① 现有代码已经是同构层表（5 层、40×56 同画布、同锚点、硬边覆盖），扩展「方向 + 帧」是自然演进；② 像素 1:1 与 ply2d 软件光栅零冲突，不需要新渲染栈；③ 造型维度已定型（6/4/6/6），真正缺的只有朝向与走路帧；④ 路线 b/c 的额外成本（重画拆件、3D 资产、像素闪烁修帧）对小团队不划算，且我们已用原型排除 b 的实时拆件旋转。

**帧表规格建议**（实现细节，供后续排期参考）：

- 单帧画布沿用 40×56（`src/avatar.ts:8-17`），锚点 `(20, 55)` 不变；走路帧若需要抬身留出 2px 余量，需全层统一新画布尺寸并同步 `AVATAR_ANCHOR_Y`。
- 方向：绘制 3 套（南、北、侧），西向用现有 `mirrorX` 同类做法水平翻转（`scripts/process-avatar.ts:73` 已有 `mirrorX` 参数，使用处 :589）；与 #44 的 8 向不强行统一。
- 帧：走路每方向 4 帧（可仿 Stardew 3 种姿势的循环，社区二级参考）；idle 沿用现有朝南单张，其余方向可用走路帧的首帧。
- 分层规则：走路时**只有 base 与 outfit 换帧**；hair、facial-hair、headwear 在走路时保持静态贴片随身体位移（整帧同偏移），避免头部层也要逐帧重画；`hidesHairTop` 的裁剪规则照旧适用于每一帧。

**分阶段美术量（手绘无色模板 → 离线换色输出）**：

| 阶段 | 层 | 手绘模板数 | 离线换色后 PNG 数 |
| --- | --- | --- | --- |
| 1（必做） | base：3 向 × 4 帧 | 12 | 12 |
| 1（必做） | outfit：6 套 × 3 向 × 4 帧 | 72 | 72 × 6 色 = 432 |
| 2 | hair：6 款 × 3 向 × 1 张（头部不动） | 18 | 18 × 4 色 = 72 |
| 3 | facial-hair：4 款 × 3 向 × 1 张 | 12 | 12 |
| 3 | headwear：6 款 × 3 向 × 1 张 | 18 | 18 |
| 合计 | | **132** | **546** |

- 若头发要随步上下浮 1px，可把阶段 2 改为 6 款 × 3 向 × 2 帧 = 36 张模板，输出 144 张 PNG（合计 168 张模板 / 618 张 PNG）。
- 量级感受：132 张 40×56 无色模板是「手绘或生成后逐帧修」的工作量；546 张 PNG 由脚本从模板按色带生成（40×56 RGBA 原图约 8.8 KB/张，546 张约 4.9 MB 未压缩，PNG 压缩后更小）。是否把同一层多帧合成一张横向 strip 以减文件数，属于实现取舍，不在本文范围。
- 如果连头发/胡须/头饰的首版（3 向各 1 张）先不做，最少可只做阶段 1（84 张模板 / 444 张 PNG），就能上线「基础 + 6 套服装 × 6 色 + 走路的 4 向移动」，其余配饰先按静态贴片跟随（已有 71 张朝南图可直接用）。

**升级阈值**：当可换部件再涨一个量级（如 20+ 服装、或需要战斗/工具使用等 5 个以上动作），或需要体型差异时，再评估路线 c（先按 Dead Cells 做 2D 模型表，#44 的 8 向图可作参考）；在此之前不引入骨骼运行时或 3D 管线。

**不要做的事**：不要把单张成品图切成头部/躯干/腿做步态（已验证腿会断）；不要在运行时旋转/缩放像素部件（已验证抖动、空隙、锯齿；Dan the Man 与 Spine 官方说明都指向同一结论）。

**验收要点**：每帧每层画布与锚点一致（沿用 `composeAvatarLayers` 的尺寸校验，`src/avatar.ts:271-275`）；用测试对比各层叠放后的轮廓不越界、无透明空洞；用 `hidesHairTop` 检查帽类在每帧都裁对头发；颜色变体用脚本重新生成并比对 5 阶色带。

---

## 9. 未解决问题

- **DragonBones 维护状态**：社区 npm 包页与社区文档说法不一，未找到官方公告；文中已标注。
- **Live2D 像素画支持**：未找到官方说明；Live2D 官方文档只覆盖网格变形与姿势切换。
- **RimWorld、Maplestory 的架构**：未取得可靠一手资料，正文未展开。
- **实时 3D 低分辨率像素化渲染用于角色换装**：未找到针对该用途的一手工程文章；第 5.2 节相关说明为工程判断。
- **Dead Cells 原文**：原 Gamasutra 文章链接无法抓取；正文细节来自作者文章译文（二级）与 Famitsu 座谈（一手），「30 FPS 关键帧」「约 50 像素高」等数字来自译文，未逐字核对英文原文。
- **Habbo 官方架构**：Sulake 未公开官方文档；使用社区规范 HAFN 与开源 Nitro 渲染器（二级）。
- **Stardew Valley 细节**：来自社区维基（二级），非 ConcernedApe 官方文档。
- **PixelLab**：价格为 2026-12-23 抓取页面标价，可能变动；生成质量、跨帧一致性、透明底与分层能力未实测。
- **#44 资产**：本地未定位到 #44「程序员化身 A1」的 64×64 8 向 PNG 文件，文中按任务描述陈述，未引用具体路径。

---

## 10. 参考来源

### 本地（一手基线）

- `packages/town-view/src/avatar.ts`（画布 40×56、锚点 :8-17；`AVATAR_LAYER_ORDER` :20；选项表 :33-113；`AvatarSelection` :116-129；`resolveAvatarLayers` :186-232；`hidesHairTop` 与 `composeAvatarLayers` :71-87, 259-293）
- `packages/town-view/src/avatar-assets.ts`（71 张 PNG 导入 :8-82；`AVATAR_SPRITE_URLS` :85-159；`resolveAvatarSpriteUrls` :160）
- `packages/town-view/scripts/process-avatar.ts`（`AvatarRegion` :17；`AvatarRecolor` :37；`AvatarProcessing` :47-86；`mirrorX` 等对齐参数；`recolorLayer` :496）
- `packages/town-view/assets/manifest.json`（avatar-base 条目 :531-561；叠层 `layer-diff` 参数 :604-640；Seedream 生图来源记录）
- `packages/town-view/test/avatar.test.ts`（叠放顺序、层解析与合成断言）

### 网络（按来源级别）

一手 / 官方：

- Spine《Runtime Skins》：https://en.esotericsoftware.com/spine-runtime-skins
- Spine《Skins》（User Guide）：https://en.esotericsoftware.com/spine-skins
- Spine 官方博客《How to cut your assets for animation》（2025-03-06）：https://eu.esotericsoftware.com/blog/How-to-cut-your-assets-for-animation
- Spine《Settings》（Pixel grid、Smoothing）：https://en.esotericsoftware.com/spine-settings
- Spine 官方论坛《Why Does My Pixel Grid Character Look Weird in Pixel Grid?》（官方人员回复）：https://eu.esotericsoftware.com/forum/d/17146-why-does-my-pixel-grid-character-look-weird-in-pixel-grid
- Spine 官方论坛《Using Spine with Pixelart in Dan The Man》（开发者分享）：https://eu.esotericsoftware.com/forum/d/7532-using-spine-with-pixelart-in-dan-the-man
- Spine 官方博客《Spine 3.7 released》（Skins 视图固定多 skin、像素画预览）：https://en.esotericsoftware.com/blog/Spine-3-7-released
- Unity 2D Animation 手册《Swapping individual Sprites》：https://docs.unity3d.com/Packages/com.unity.2d.animation@9.0/manual/CharacterParts.html
- Unity 2D Animation 手册《Sprite Swap samples》：https://docs.unity3d.com/Packages/com.unity.2d.animation@11.0/manual/ex-sprite-swap.html
- Unity Learn《How to animate 2D characters》：https://learn.unity.com/article/how-to-animate-2d-characters
- Godot 文档《2D skeletons》：https://docs.godotengine.org/en/4.6/tutorials/animation/2d_skeletons.html
- Godot 类参考 `Bone2D`：https://docs.godotengine.org/en/4.5/classes/class_bone2d.html
- Godot 类参考 `Skeleton2D`：https://docs.godotengine.org/en/4.7/classes/class_skeleton2d.html
- Live2D 文档《创建有姿势切换的动态》：https://docs.live2d.com/zh-CHS/cubism-editor-manual/change-pose/
- Live2D SDK 教程《Notes on Pose Switching》：https://docs.live2d.com/en/cubism-sdk-tutorials/attention-changepose/
- Terraria Wiki《Dyes》（wiki.gg，社区维护的官方合作维基）：https://terraria.wiki.gg/wiki/Dyes
- Re-Logic 官方论坛帖（玩家贴图表命名）：https://forums.terraria.org/index.php?threads/i-need-help-with-vanity-and-wings.108910/
- tModLoader 文档镜像《ModItem》（DrawHands/DrawHair）：http://tmp.mosra.cz/terraria-docs/Terraria.ModLoader.ModItem.html
- Minecraft 官方帮助《Make a Custom Skin in Minecraft: Java Edition》：https://help.minecraft.net/hc/articles/4408894664461
- Microsoft Learn《Introduction to Skin Packs》：https://learn.microsoft.com/en-us/minecraft/creator/documents/skinpack?view=minecraft-bedrock-stable
- Roblox 文档《Layered clothing》：https://create.roblox.com/docs/en-us/art/accessories/layered-clothing
- Roblox 文档《Layered accessories》：https://create.roblox.com/docs/en-us/avatar/layered-accessories
- Roblox 文档《Avatar》：https://create.roblox.com/docs/avatar
- RPG Maker MV 官方指南《オリジナルグラフィックのキャラを作る》：https://rpgmakerofficial.com/product/mv/guide/004_003e.html
- VRM 文档《What is VRM?》：https://vrm.dev/en/vrm/vrm_about
- VRoid Studio 官网：https://vroid.com/studio
- Blender Manual《Rendering Animations》：https://docs.blender.org/manual/en/4.1/render/output/animation.html
- Blender Manual《Cameras》：https://docs.blender.org/manual/en/latest/render/cameras.html
- Famitsu《Dead Cells》开发者座谈（2019-06-04）：https://s.famitsu.com/news/201906/04177285.html
- Seliel the Shaper 资产页（Mana Seed Farmer Sprite System / Character Base）：https://selieltheshaper.weebly.com/assets.html
- PixelLab API（价格与端点，抓取于 2026-12-23）：https://www.pixellab.ai/pixellab-api
- PixelLab Docs《Animate with skeleton》：https://www.pixellab.ai/docs/tools/animate-with-skeleton
- PixelLab Docs《Create 8-directional sprite (Pro)》：https://www.pixellab.ai/docs/tools/create-8-rotations-pro
- PixelLab MCP 文档：https://api.pixellab.ai/mcp/docs

二级 / 社区（正文已标注）：

- Stardew Valley Wiki《Modding:Farmer sprite》：https://stardewvalleywiki.com/Modding:Farmer_sprite
- HAFN（Habbo Avatar Figure Notation，社区规范）：https://habbianos.github.io/notations/avatar-figure/ ，https://habbianos.github.io/notations/avatar-figure/spec/HAFN-v2_0.html
- Nitro Renderer（社区开源 HTML5 客户端）：https://github.com/billsonnn/nitro-renderer
- Habbo Imager 参数帖（direction/head_direction 0–7 等）：https://retrotools.xyz/threads/arcturus-latest-nitro-imager-krews-org.45/
- Dead Cells 3D→2D 流程译文（Thomas Vasseur 原文；原 Gamasutra 链接 https://www.gamasutra.com/view/news/313026/Art_Design_Deep_Dive_Using_a_3D_pipeline_for_2D_animation_in_Dead_Cells.php 已无法抓取）：https://sudonull.com/post/14066-Dead-Cells-Using-3D-Pipeline-for-2D-Animation ，https://habr.com/ru/articles/416589/
- blakecrosley 博客《像素角色》（paper doll 同构布局表述、Stardew 绘制顺序）：https://blakecrosley.com/blog/pixel-art-characters-on-iphone
- npm 社区包 `dragonbones-pixijs`（停更说法）：https://www.npmjs.com/package/dragonbones-pixijs
- OpenHub《DragonBones》：https://openhub.net/p/dragonbones_github_com
- 中文译述《Dead Cells 的 3D 转 2D 动画管线》：http://www.gamelook.com.cn/2018/01/319293 ，https://indienova.com/u/iwse/blogread/28382
