# ply2d 在双端多人小镇中的可行边界

研究票：[调研 ply2d 在双端多人小镇中的可行边界](https://github.com/lanlan-yang/our_home/issues/4)  
研究日期：2026-12-20  
结论范围：`ply2d@0.1.1`、其 npm 分发包、官方 README/源码链接，以及本机 `F:\workspace\ply2d-demo` 当前工作区。研究不替最终客户端或服务端架构作决定。

## 结论摘要

1. **可以继续用 `ply2d` 做小镇视觉与低分辨率 2.5D 渲染原型，但应把它定位为“渲染与本地表现工具”，不能把整个多人客户端都寄希望于它。** 它提供 Sprite Stack 体积渲染、固定斜俯视相机、实体列表、像素拾取、固定步长循环、缓存和模型导入；不提供游戏输入映射、地图/分块、导航、碰撞世界、账号、房间、网络同步或状态协调。
2. **它采用纯 CPU 的 2D Canvas 路径。** 官方 README 明确说明没有 WebGL、没有 shader，并在作者自己的 M4 Pro 基准中给出“1,000 个未缓存的 26×48×14 车辆约 23.859 ms，超过 60 FPS 的 16.6 ms 帧预算”；72 方向缓存显著更快，但固定了光照与角度精度。该基准不是移动设备结果。
3. **对本项目的建议规模，现有证据支持“值得做原型”，不支持“已证明手机可承受”。** 在本机 i7-12700KF 的 Node 合成实验中，`240×160` 内部舞台的 10 个动态小 Avatar 约 0.148 ms，10 Avatar + 10 动态小屋约 0.412 ms；这些数字只覆盖 `scene.render()`，未包含 `putImageData`、`drawImage`、浏览器合成、GC、低端手机降频和触摸延迟。
4. **静态房屋/家具应优先走缓存路径，动态角色保留实时体积渲染。** `ply2d/cache` 能把可见跨度烘焙成紧凑 span sprite，并在场景中与其他实体按深度交错。合成实验中 110 个实体（10 动态 Avatar + 100 个预烘焙缓存实体）的 `scene.render()` 中位数为 0.136 ms；首次填充缓存、缓存内存和真实美术体积仍需测量。
5. **当前 demo 不是移动端基础。** 它的 60 FPS 循环和纯模拟层可复用，但直升机操控只有键盘与 pointer 指针瞄准，没有虚拟摇杆或点击移动；画布固定为 `960×640`，容器只有 `max-width: 100%`，高度与画布比例不随窄屏重算。
6. **库本身很新。** npm 官方元数据记录 `ply2d` 的第一个发布版本为 2026-12-17，截至研究日只有 `0.0.0-stage`、`0.1.0`、`0.1.1` 三个版本。若采用，应锁定精确版本，把调用收敛在项目自己的渲染适配层内，并保留替换渲染路径的空间。
7. **建议在决策中保留一条低风险替代路径：** 继续把 `ply2d` 作为离线/构建时的 Sprite Stack 生成器或小型角色渲染器；若手机原型达不到预算，改用常规 2D 场景/瓦片引擎承担世界、输入与相机，只消费 `ply2d` 生成的方向精灵图。不要在没有移动端实测前先替换成完整 3D/WebGL 引擎。

## 1. 研究对象与一手基线

### 1.1 包与版本事实

- 本地安装与 lockfile 均为 `ply2d@0.1.1`，MIT，纯 ESM，零运行时依赖，带 TypeScript 类型；CLI 要求 Node `>=20`，React 是可选 peer dependency。[本地 package.json](file:///F:/workspace/ply2d-demo/node_modules/ply2d/package.json) · [npm 0.1.1 元数据](https://registry.npmjs.org/ply2d/0.1.1)
- 截至 2026-12-20，`npm view ply2d time --json` 返回的版本发布时间为：`0.0.0-stage` 2026-12-17、`0.1.0` 2026-12-17、`0.1.1` 2026-12-17。该包仍处于 `0.x` 且发布历史极短。[npm registry 元数据](https://registry.npmjs.org/ply2d)
- 官方仓库：[danielwh2/ply2d](https://github.com/danielwh2/ply2d)。由于本地已安装分发包，本报告优先引用包内 dist、类型声明和 README，避免把未安装的主分支行为当成 0.1.1 行为。

### 1.2 本地参考 demo 状态

- 参考目录：`F:\workspace\ply2d-demo`，HEAD 为 `c26b701310ae1b8667627c11f62a75f825fb1ec8`。
- 研究开始时该工作区存在用户未提交改动：`GLOSSARY.md`、`package.json`、`src/helicopter/art/scene.ts` 已修改，并有多项未跟踪文件。本次研究没有修改它，也没有在那里执行会生成文件的构建。
- 因而本文对 demo 的源码判断只代表 2026-12-20 的工作区状态；磁盘上已有 `dist` 仅用于“现有构建产物大小”观察，不代表对未提交改动的全新构建。

## 2. 渲染与视角模型

### 2.1 它实际提供的相机

`createScene(aw, ah)` 创建固定分辨率的低分辨率舞台和固定斜俯视相机。相机投影公式来自 `dist/scene.js`：

- `x = aw/2 + (wx - cam.x)`；
- `y = ah/2 + (wy - cam.y) * squash - wz * lift`；
- `depth = wy * cosElevation + wz * sinElevation`。

相机支持 `squash`、`lift`、跟随阻尼和边界夹紧，但**没有相机 yaw 参数，也没有自由环绕或透视相机**。实体可以拥有 `yaw/pitch/roll`，世界是任意连续 `x/y/z`，不是内置瓦片网格。相机跟随以阻尼弹簧更新。[`dist/scene.js:5-48`](file:///F:/workspace/ply2d-demo/node_modules/ply2d/dist/scene.js) · [`dist/scene.d.ts`](file:///F:/workspace/ply2d-demo/node_modules/ply2d/dist/scene.d.ts)

**边界含义：**

- 适合固定朝向、低分辨率、斜俯视的紧凑小镇。
- 如果后续要求旋转镜头、自由 360° 环绕、透视或复杂高低差，`ply2d/scene` 没有现成能力，需要在应用层重写投影/相机或更换渲染器。
- 瓦片地图、可行走区域、碰撞体、路径查找和家具占位规则都不能从 `createScene` 获得，需要由项目领域模型实现。

### 2.2 场景层级与深度

- `createScene` 用 `Map` 保存实体；每个实体可有 `volume` 或 `cache`，并可带位置、朝向、阴影、可见性和自定义 `data`。
- 实时体积由 `drawVolumeInverse` 画入共享深度缓冲，随后统一描边；缓存实体按相机深度排序后做 span-sprite 写入。
- `resolveOverlaps2D` 只做二维圆形重叠推开，不是障碍物导航或连续碰撞系统。[`dist/scene.js:54-205`](file:///F:/workspace/ply2d-demo/node_modules/ply2d/dist/scene.js) · [`dist/scene.js:207-247`](file:///F:/workspace/ply2d-demo/node_modules/ply2d/dist/scene.js)

### 2.3 拾取与实体上限风险

`scene.pick` 依赖舞台像素中的 `pickId`。源码只为 `1..511` 分配可拾取 ID；超过 511 个活动实体后没有空闲 ID，分配器回退到 `1`，会产生拾取歧义。[`dist/scene.js:59-70`](file:///F:/workspace/ply2d-demo/node_modules/ply2d/dist/scene.js) · [`dist/scene.js:122-132`](file:///F:/workspace/ply2d-demo/node_modules/ply2d/dist/scene.js)

这不是“最多只能画 511 个对象”的绘制硬上限，而是 `scene.pick` 的标识上限。若未来每件家具都作为可点击实体挂在同一个 `scene` 中，需要控制数量或建立自己的逻辑拾取/分组策略。当前承诺的 6～10 间小屋、少量玩家和有限家具通常远低于该规模，但仍应把这一点写入客户端约束。

### 2.4 没有世界分块与空间索引

`scene.render()` 每次遍历全部可见实体，把实时实体与缓存实体分到数组；源码没有按相机视口先做空间查询或分块裁剪。离屏实体仍会进入列表，裁剪主要发生在后续栅格器/缓存写入内部。[`dist/scene.js:132-194`](file:///F:/workspace/ply2d-demo/node_modules/ply2d/dist/scene.js)

因此地图可以大于屏幕，但“可承载的大地图”不是自动成立的能力。v0.1 应保持一张紧凑地图，并对真实实体数、装饰件数和离屏实体成本做实测。

## 3. 性能、内存与包体

### 3.1 CPU 渲染特征

官方 README 说明渲染器在普通 2D Canvas 上运行，不需要 WebGL；每次绘制使用固定点光栅器、深度缓冲、描边与 cel-shading LUT。作者给出的“无 GPU / SwiftShader”对比显示 CPU 路径在小规模 Sprite Stack 上占优，但 1,000 个未缓存的 `26×48×14` 车辆达到约 23.859 ms，超过 60 FPS 的 16.6 ms 帧预算。[README:233-268](file:///F:/workspace/ply2d-demo/node_modules/ply2d/README.md)

作者的 72 方向缓存能让 1,000 个静态车辆降到亚毫秒到毫秒级，但 README 同时明确说明代价是固定光照和 5° 角度步进；该测试运行于 Apple M4 Pro、Chromium 159 与 macOS，不是手机或低端设备结果。[README:247-260](file:///F:/workspace/ply2d-demo/node_modules/ply2d/README.md)

### 3.2 舞台内存

`createStage(aw, ah)` 分配 [Uint32 buffer、Float32 depth、Uint16 id、Uint8 shadow、Uint8 emissive] 五个缓冲区，即每个舞台像素固定约 12 字节；另有缓存和图像缓冲。[`dist/stage.js:2-11`](file:///F:/workspace/ply2d-demo/node_modules/ply2d/dist/stage.js)

| 内部舞台 | 约舞台内存 |
| --- | ---: |
| 240×160 | 0.44 MiB |
| 320×180 | 0.66 MiB |
| 480×270 | 1.48 MiB |
| 960×640 | 7.03 MiB |

这也解释了当前 demo 的设计：它把内部美术舞台固定在 `240×160`，再以 4 倍整数放大到显示画布 `960×640`。高分辨率显示画布不会把 CPU 光栅器成本同步放大到 640p 内部分辨率，但浏览器仍要执行放大后的 `drawImage` 合成。[`src/helicopter/art/spec.ts:46-50`](file:///F:/workspace/ply2d-demo/src/helicopter/art/spec.ts) · [`src/helicopter/mode/renderer.ts:44-56`](file:///F:/workspace/ply2d-demo/src/helicopter/mode/renderer.ts) · [`src/helicopter/mode/renderer.ts:221-233`](file:///F:/workspace/ply2d-demo/src/helicopter/mode/renderer.ts)

### 3.3 本次可复现合成实验

环境：Windows、Node `v24.13.0`、Intel Core i7-12700KF。测试对象为合成的 `12×12×16` Avatar 体积与 `30×26×22` 小屋体积；每个场景预热 10 次，再测 40 次 `scene.render()`，记录中位数与 p95。缓存场景使用预烘焙的 28×20 实心 span sprite，因此只代表缓存命中后的稳态写入，不代表真实美术复杂度或首次烘焙开销。

| 场景 | 内部舞台 | 中位数 | p95 |
| --- | --- | ---: | ---: |
| 10 动态 Avatar | 240×160 | 0.148 ms | 0.333 ms |
| 10 动态 Avatar | 320×180 | 0.180 ms | 0.245 ms |
| 50 动态 Avatar | 240×160 | 0.465 ms | 0.604 ms |
| 100 动态 Avatar | 240×160 | 0.872 ms | 1.045 ms |
| 10 Avatar + 10 动态小屋 | 240×160 | 0.412 ms | 0.717 ms |
| 10 Avatar + 10 预烘焙缓存实体 | 240×160 | 0.108 ms | 0.119 ms |
| 10 Avatar + 100 预烘焙缓存实体 | 240×160 | 0.136 ms | 0.205 ms |

**能支持的结论：** 在桌面 CPU 上，`ply2d` 的算法和小规模实体量很有希望；静态对象走缓存比实时体积明显便宜。  
**不能支持的结论：** 这些数字不能换算成手机 FPS。实验没有测量 Canvas `putImageData`、`drawImage`、页面前台/后台切换、移动浏览器主线程抖动、GC、缓存首次填充、低端 Android 降频或 iOS 内存压力。

### 3.4 现有 demo 构建产物大小

对磁盘现有 `F:\workspace\ply2d-demo\dist` 做 gzip 观察：

- 主 JS：`92,720 B` 原始 / `34,092 B` gzip；
- CSS：`12,802 B` 原始 / `3,679 B` gzip；
- HTML：`12,908 B` 原始 / `3,622 B` gzip；
- VOX、GLB、Aseprite、OBJ 导入器为独立懒加载块，各约 `0.9–2.9 KiB` gzip。

这些是包含完整 Playground/直升机 demo 的现有构建，不是纯 `ply2d` 渲染器体积，也不是全新构建结果。即使把主 JS 作为上限，包体本身不像主要风险；真实美术资源、手机内存和运行时帧率才是主要风险。

## 4. 输入、移动与触屏

`ply2d` 的 `createSpriteStack` 控制器只解决展示型 Sprite Stack 的拖拽、悬停、指针光、破碎和键盘交互；它使用 Pointer Events 并对拖拽调用 pointer capture，但不是游戏输入系统。`ply2d/scene` 不提供动作映射、虚拟摇杆、点击移动、手柄或输入缓冲。[`dist/controller.js:299-387`](file:///F:/workspace/ply2d-demo/node_modules/ply2d/dist/controller.js)

Pointer Events 的官方规范统一 mouse、pen、touch 等指针输入，并定义 pointer capture；项目中仍必须自行处理 `pointerType`、多点触控、取消、焦点丢失和不同设备的控制布局。[W3C Pointer Events Level 3](https://www.w3.org/TR/pointerevents3/)

当前直升机 demo：

- 键盘监听 `keydown/keyup`，pointer 监听 `pointerenter/pointermove/pointerdown/pointerleave` 来瞄准与开火；
- 有 `preventDefault` 与失焦清空输入；
- 没有移动端的虚拟摇杆、点击到达、动作按钮或竖屏/横屏布局；
- CSS 把舞台写死为 `960×640`，父容器只限制 `max-width: 100%`；窄屏宽度会收缩，但高度和内部显示比例没有随之重算。[`src/helicopter/mode.ts:285-370`](file:///F:/workspace/ply2d-demo/src/helicopter/mode.ts) · [`src/style.css:580-617`](file:///F:/workspace/ply2d-demo/src/style.css)

**移动端地基要求不能从 demo 继承，必须在项目内明确设计：**

- 输入抽象为“移动轴 + 主要动作 + 取消”，键鼠和触屏只是适配器；
- 画布按可用视口等比布局，明确横屏/竖屏策略；
- 用 CSS `touch-action` 控制浏览器手势，并为拖拽/摇杆处理 pointer capture 与多点触控。[Pointer Events 规范](https://www.w3.org/TR/pointerevents3/)
- 处理 `devicePixelRatio` 变化，并在“像素风锐利度”和实际显示像素数之间做明确预算；`imageSmoothingEnabled = false` 可关闭缩放平滑以保持像素边缘。[MDN: devicePixelRatio](https://developer.mozilla.org/en-US/docs/Web/API/Window/devicePixelRatio) · [MDN: imageSmoothingEnabled](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/imageSmoothingEnabled)
- 处理页面可见性变化、浏览器挂起、触摸取消与重连确认；后台页面的动画/定时可能被节流。[MDN: Page Visibility API](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API)

`OffscreenCanvas` 是未来把绘制迁出主线程的一种浏览器能力，但 `ply2d` 当前没有内置 OffscreenCanvas/Worker 管线，且并非所有目标浏览器策略相同；若要采用，需要单独原型验证。[MDN: OffscreenCanvas](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas) · [`dist/stage.js`](file:///F:/workspace/ply2d-demo/node_modules/ply2d/dist/stage.js)

## 5. 动画、循环与本地模拟

### 5.1 固定步长循环

`ply2d/scene` 的 `createLoop` 默认 `fixedDt = 1/60`，`maxFrameDt = 0.1`，用 accumulator 防止切换标签页后一次补算过大的物理步数，并以 `requestAnimationFrame` 驱动。它提供的是本地循环，不提供服务器 tick、输入序列号、预测、回滚、和解或断线恢复。[`dist/scene.js:249-290`](file:///F:/workspace/ply2d-demo/node_modules/ply2d/dist/scene.js)

### 5.2 可复用的结构

- 直升机 demo 把纯 TypeScript 模拟状态与 Canvas 渲染分开，固定 `1/60` 步进，渲染层对前后快照做插值；这部分模式适合迁移到玩家移动和本地表现。[`src/helicopter/mode.ts:138-158`](file:///F:/workspace/ply2d-demo/src/helicopter/mode.ts) · [`src/helicopter/mode/renderer.ts`](file:///F:/workspace/ply2d-demo/src/helicopter/mode/renderer.ts)
- `ply2d` 还提供 `ply2d/rig` 的父子层级、IK、步态和转子辅助，以及 `createTurntableCache` 的方向缓存；它们适合表现层动画，不应被误当成多人权威模拟。[README:138-142](file:///F:/workspace/ply2d-demo/node_modules/ply2d/README.md)
- `createTurntableCache` 默认 72 个方向、128×128 scratch stage，并懒加载每个方向；方向数、尺寸和缓存实例数必须在手机上测量，避免“每个唯一物件各建 72 向缓存”导致内存膨胀。[`dist/cache.js:79-119`](file:///F:/workspace/ply2d-demo/node_modules/ply2d/dist/cache.js)

## 6. 动画资源、导入格式与包体

`ply2d` 可从 `.glb`、`.obj`、`.vox`、`.ase`/`.aseprite` 与 PNG 水平切片条生成或加载体积；`ply2d convert` 输出 `ply2d-stack/1` manifest、切片图及可选法线/材质/发光图。[README:144-170](file:///F:/workspace/ply2d-demo/node_modules/ply2d/README.md)

对项目有利的部分：

- 现有美术工作流可产出真正的 2.5D Sprite Stack，而不是把 PNG 序列伪装成旋转模型；
- 导入器大多可懒加载，运行时依赖为零；
- `ply2d/cache` 的 `renderSpriteSheet` 还能生成 N 方向静态精灵表，为脱离 `ply2d` 场景渲染器保留退路。[`dist/cache.js:194-223`](file:///F:/workspace/ply2d-demo/node_modules/ply2d/dist/cache.js)

尚未提供、必须由项目决定的部分：

- 资源的线上上传、审核、版本、尺寸/安全限制、CDN/缓存头和回滚；
- 手机首屏预算、空闲预取、按小屋按需加载、缓存失效；
- 家具与 Avatar 的内容目录、锚点规范和碰撞形状。`ply2d` 的 `pivot`/`radius` 只解决绘制与粗略重叠，不等于领域占位。

## 7. 与实时多人同步的边界

`ply2d` 没有任何网络、账号、会话、房间、聊天、状态序列化或服务器协调 API。它最多解决“收到状态后怎样画得好”，不能解决“多个客户端对世界状态达成什么一致”。

可以在后续架构中复用的经验是：

- 纯 TS 模拟状态与渲染快照分离（现有直升机代码已采用）；
- 固定步长循环与渲染插值；
- 位置/朝向等小型表现状态适合通过网络高频发送，而小屋布局等低频持久数据走普通请求/命令。

需要由后续票决定、且 `ply2d` 不提供现成答案的事项：

- 谁是权威状态、输入如何校验、服务器 tick 频率；
- 本地控制角色是否预测、远端角色如何插值/外推；
- 重连后的快照恢复与幂等命令；
- 静态装饰数据与场景缓存怎样预加载；
- 服务器是否只同步逻辑位置，还是同时同步朝向、椅子/表情等表现动作。

因此，现实架构边界应是：**`ply2d` 负责客户端表现与其本地模拟工具；实时协议、权威状态、持久化、重连与房间规则由独立的 B/S 架构负责。**

## 8. 主要风险与待验证事项

| 风险 | 现有证据 | 应在哪个原型/决策中关闭 |
| --- | --- | --- |
| 手机 CPU 帧率未知 | 作者基准在 Apple M4 Pro；本次只在桌面 Node 测了内部 `scene.render()`，不含 Canvas 合成 | 在真实低/中端 Android 与 iPhone 上做 `240×160`/`320×180` 压力原型；记录 JS、绘制、长任务、FPS、内存 |
| 移动端输入与布局缺失 | 直升机 demo 只有键鼠/pointer 瞄准；舞台固定 960×640 | 移动原型同时验证虚拟摇杆与点击移动、竖屏/横屏、触控取消 |
| 包年轻且 API 可能变化 | 0.1.1，2026-12-17 首次发布，总版本历史仅 3 个 | 锁精确版本并把 API 封装在项目适配层；架构票显式保留替换成本 |
| 无相机旋转、空间索引和分块 | 投影公式固定；渲染遍历全部实体；无 tilemap/chunk API | 固定世界视角并保持小地图，或原型验证替代场景层 |
| 拾取 ID 上限 | 源码只分配 `1..511` 个 `pickId`，超出后回退 `1` | 限制同场景可拾取实体数，或自建按小屋/区域的逻辑拾取分组 |
| 缓存内存与首帧烘焙 | 默认 72 方向/128×128 scratch；每个方向懒烘焙 | 手机压力测试多小屋/多家具的缓存命中、首帧和峰值内存；必要时减方向、尺寸或只缓存静态大件 |
| 高分辨率画布填率 | 内部舞台低分辨率可减轻 CPU 栅格，但显示放大仍经过浏览器合成 | 实机比较不同 CSS 尺寸、DPR 和整数缩放；不要以 960×640 内部舞台直接渲染 |
| 后台标签页/移动切后台 | 本地 RAF 和连接无法替代应用级生命周期处理 | 重连与 Page Visibility 场景纳入验收 |

## 9. 可行的替代路径

以下路径都还没有在本票中做成原型，因此只作为后续可验证分支：

1. **混合路径（风险最低）：** 保留 `ply2d` 做资产转换和 Sprite Stack 烘焙，用常规 2D 场景/瓦片引擎负责地图、相机、碰撞、输入和多人表现。`ply2d/cache` 已提供 `renderSpriteSheet`，官方包还带 Phaser 3 adapter。[README:162-176](file:///F:/workspace/ply2d-demo/node_modules/ply2d/README.md) · [`dist/cache.js:194-223`](file:///F:/workspace/ply2d-demo/node_modules/ply2d/dist/cache.js)
2. **继续深度使用 `ply2d/scene`：** 仅当移动原型在目标设备上满足预算，并且接受固定斜俯视、小地图和自建输入/碰撞时成立。它是最小依赖、视觉一致性的路径。
3. **完整 3D/WebGL 引擎：** 只有在后续要求自由相机、透视、1080p+ 填率、数千个未缓存动态物件或 PBR 等功能时才值得考虑。官方 README 也把“需要透视/全景填率/大量未缓存物件”列为使用 3D 引擎的信号。[README:269-277](file:///F:/workspace/ply2d-demo/node_modules/ply2d/README.md)

## 10. 给「原型小镇视角、移动与手机操控」的最小验证门槛

后续原型票不应只比较截图，至少要让同一版本在代表性手机上产生可比较的事实：

1. **固定设备与网络记录：** 一台低/中端 Android、一台 iPhone、一个桌面浏览器；记录系统、浏览器、DPR、屏幕可用尺寸。
2. **固定场景基线：** 10 个动态 Avatar、6～10 间小屋、一个家具密集小屋、至少一种动态阴影/描边配置。
3. **两套输入：** 点击/触摸目的地与屏幕摇杆；同时保留键盘作为桌面回归。
4. **两份渲染数据：** `scene.render()` 耗时、从 `putImageData` 到显示 `drawImage` 的总帧耗时、长任务、FPS 分布和 JS 堆峰值。
5. **至少三种朝向：** 桌面横屏、手机竖屏、手机横屏；观察视口、聊天输入和触控区是否互相遮挡。
6. **失败门槛预先写死：** 例如目标设备的低分位帧率、输入到本地反馈延迟、峰值内存与切后台恢复；达不到时触发混合路径实验，而不是滑入“桌面还行所以先这样”。

这些门槛应在原型票中由体验目标和可用工具决定，本票只提供必须采集的证据类型。

## 一手来源

### `ply2d` 自身

- [npm: ply2d 0.1.1 元数据](https://registry.npmjs.org/ply2d/0.1.1)
- [npm: ply2d registry 与版本时间](https://registry.npmjs.org/ply2d)
- [官方仓库 danielwh2/ply2d](https://github.com/danielwh2/ply2d)
- 本地 `node_modules/ply2d/README.md`、`package.json`、`dist/*.js`、`dist/*.d.ts`
- 本地参考实现：`F:\workspace\ply2d-demo\src\helicopter\**`、`src\style.css`

### 浏览器与平台

- [W3C Pointer Events Level 3](https://www.w3.org/TR/pointerevents3/)
- [CSSOM View: Window.devicePixelRatio](https://drafts.csswg.org/cssom-view/#dom-window-devicepixelratio)
- [WHATWG HTML: Canvas](https://html.spec.whatwg.org/multipage/canvas.html)
- [MDN: devicePixelRatio](https://developer.mozilla.org/en-US/docs/Web/API/Window/devicePixelRatio)
- [MDN: imageSmoothingEnabled](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/imageSmoothingEnabled)
- [MDN: touch-action](https://developer.mozilla.org/en-US/docs/Web/CSS/touch-action)
- [MDN: Page Visibility API](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API)
- [MDN: OffscreenCanvas](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas)
