# our_home

这是我们大家的家。

## 像素小镇 v0.1

邀请制的私密像素社交小镇。当前进度：可运行的小镇骨架（唯一小镇 + 16 个预设地块 + 最小健康检查）、一次性登录码激活（管理员 CLI 预建镇民、首次激活设置昵称并完成骨架化身选择、之后可在“我的形象”改选、同源安全 Cookie 双令牌会话与身份查询）、共享主机上的可重复发布与回环运行基线（Linux CI 不可变发布包、systemd 无登录用户与资源约束、独立 Nginx 回环站点、原子切换与兼容回滚、脱敏日志与运行状态命令），以及登录后可进入的全屏俯视像素小镇。小镇入口目前提供本地玩家骨架化身（5 个可选骨架化身，8 向 × 8 帧走路循环）：可用键盘在完整地图里走动、镜头跟随与水面流动；碰撞、寻路、多人同步、聊天与小屋编辑尚未实现。

### 结构

npm workspaces 单仓库，五个逻辑包：

- `packages/protocol`：Zod 协议与共享类型（`/healthz`、`/api/v1/town`）
- `packages/simulation`：纯 TypeScript 模拟逻辑（小镇名称、预设地块布局）
- `packages/server`：Node 22 + Fastify 服务端；SQLite 由专用 Worker 串行读写
- `packages/town-view`：俯视小镇素材库（13 件物件、四帧地面、定稿整图与暂留仓库的 23 件已退役分层素材，统一登记在 `assets/manifest.json`）、5 个骨架化身帧表目录（`assets/characters/<id>/`）、四视图堆叠闸门、骨架化身预览/头顶布局/场景运行时与全屏自适应画布挂载
- `packages/web`：React + Vite 前端
- `tools/sprite-stacking/`：从上游 `ply2d` 复制的四视图堆叠闸门技能副本（Python 虚拟环境不入库）
- `deploy/`：systemd 单元、独立 Nginx 站点配置、生产环境示例与发布管理命令
- `scripts/`：发布包生成、隔离环境发布/回滚演示与发布基线测试

### 本地运行

需要 Node.js ≥ 22.18（`node:sqlite` 与直接运行 TypeScript 脚本均可用）。四视图堆叠闸门另需 Python 3.12 及 `tools/sprite-stacking/requirements.txt` 里的依赖。

```bash
npm ci
npm run db:migrate   # 显式迁移 + 幂等初始化小镇与预设地块（应用启动不会自动迁移）
npm run admin -- create-resident          # 管理员 CLI：预建账号、镇民与 7 天一次性登录码（只显示一次）
npm run admin -- regenerate-code <镇民 id> # 重新生成登录码，旧码立即失效
npm run dev          # 仅用于本地开发：服务端 127.0.0.1:8787，前端 http://localhost:5173
```

打开 `http://localhost:5173`，在唯一的小镇入口页提交一次性登录码，并完成昵称设置与骨架化身选择后即可进入小镇；之后可在“我的形象”面板改选 5 个骨架化身（园丁、旅人、渔夫、画家、烘焙师），预览与运行渲染播放同一套 8 向 × 8 帧走路循环。迁移前 `avatar_id` 为 `NULL` 的老镇民下次进入时会强制补选完才进镇。小镇不开放注册：朋友在登录页只提交管理员发放的一次性登录码，首次激活时设置唯一昵称并完成骨架化身选择；登录状态由同源 `HttpOnly`、`Secure`、`SameSite=Lax` Cookie 保存。管理命令也直接调用服务端代码：`node --experimental-sqlite packages/server/dist/cli/admin.js create-resident`。

数据目录默认在仓库根的 `data/`；`NODE_ENV=production` 时必须显式给出 `DATA_DIR`，且 `HOST` 只能是回环地址，否则拒绝启动（默认值会随发布目录一起被替换，公网入口只能由 Nginx 承担）。

### 小镇入口与操作

本仓库只有**小镇**这一个游戏入口，登录并设置昵称与化身选择后直接进入全屏小镇；不沿用参考项目的双入口（小镇 + 另一页面）与双入口截图要求。

- **操作**：`WASD` 或方向键移动本地玩家骨架化身，支持八向（含斜向）走路循环，移动速度固定 43px/s 且不受造型影响。输入框、文本框、下拉框、可编辑区域聚焦时或按住 Ctrl / Alt / Meta 时不拦截按键；窗口失焦会清空按键。当前仅做本地预览，行走没有碰撞和寻路，镜头会按地图边界停住。
- **全屏自适应**：逻辑基准视野为 **480×270**。窗口尺寸变化时按 `scale = clamp(round(min(窗口宽 / 480, 窗口高 / 270)), 1, 6)` 取 **1–6 倍整数像素倍率**，逻辑分辨率取 `ceil(窗口宽 / scale) × ceil(窗口高 / scale)`，因此逻辑分辨率随窗口比例变化；画布以最近邻放大铺满整个视口并居中，最多裁掉不足 1 倍率的边缘像素。例如 1440×900 得到 3 倍、逻辑 480×300；1920×1080 得到 4 倍、逻辑 480×270。
- **HUD 与提示**：左上角显示“像素小镇 · 持久存在”标识、小镇名（当前为“溪畔花田”）、当前镇民昵称与持久化状态徽章，右下角显示“WASD / 方向键走动”提示；键盘监听挂在 `window` 上，输入框聚焦、可编辑区域聚焦或按住 Ctrl / Alt / Meta 时不拦截。场景就绪后画布带 `data-scene-ready="true"`。
- **场景分区**：溪流把地图分成东岸与西岸——东岸北部是石板主街与主屋/木屋，主街西端是石板广场，往东南接集市广场；溪流中段是唯一过河点木桥；东岸南部是樱花道与鸟居；西岸是枫林小径、枫林与独立池塘。场景含 13 件物件、高密度树/花、按 y 深度排序的遮挡、四帧循环流动的溪水与池塘、植物微摆与花瓣/枫叶飘落动效。本地玩家骨架化身使用 0.5 倍渲染缩放，运行时只保留骨架化身一条外观路径，旧分层化身已退出运行时（ADR-0010）。

### 素材库与 manifest

`packages/town-view/assets/library/` 采用「一件一目录，`id` 即目录名」约定，全部正式素材登记在 [assets/manifest.json](packages/town-view/assets/manifest.json)（`version: 2`，顶层含 `version`、`keyArt`、`assets`）。典型目录文件：

- `raw.png`：生图原始稿；`notes.md`：来源、提示词选择与重试记录
- `sprite.png`：去底、最近邻缩放到目标尺寸并限制色板后的游戏内精灵
- 四视图件额外包含 `views-raw.png` 与堆叠闸门产物 `slices.png` / `check.png`；闸门未通过的条目到此为止。只有通过闸门并完成体素烘焙的 `stone-04` 额外拥有拆分后的 `top.png` / `side.png` / `front.png` / `back.png` 与 `voxel.png`
- `ground-01` 为 `ground-0.png` … `ground-3.png` 四帧地面底图；`key-art-03` 为定稿整图与 `notes.md`
- 分层化身层为 40×56 透明底精灵，锚点 `(20, 55)`，按 `avatar.layer` / `avatar.option` / `avatar.drawOrder` 组合

manifest 条目按类型记录以下字段（并非每条都有全部字段）：

- 通用：`id`、`type`（`key-art` / `ground` / `single` / `avatar-layer`）、`status`（正式素材为 `canonical`）、`files`（逻辑文件名 → 实际文件）
- 生成溯源（`key-art`、`single`、`avatar-layer` 与四视图 `viewSheet`）：`prompt`、`model`、`size`、`format`、`source`、`generatedAt`；四视图的提示词与模型参数在 `viewSheet.prompt/model/size/source`；`key-art` 另有 `scene`、`palette`。`ground-01` 是程序化烘焙，没有 `prompt/model/size/format/source`，只有 `generatedAt` 与 `processing`
- 小道具：`volumeSource`（`sprite` / `four-view` / `voxel`）、`targetSize`、`viewSheet`（含 `gateStatus`）、`voxelBake`（体积、输出尺寸、底边中心锚点）
- 处理记录：`processing`（脚本、去底色 `keyColor` / `keyTolerance`、缩放与裁切、`maxColors`、输出尺寸；地面另记 `method`、`painter`、`layout`、`frames`、`frameIntervalMs`、`toneSource`）
- 分层化身：`avatar.layer`、`avatar.option`、`avatar.drawOrder`、`avatar.anchor`、`avatar.colorFiles`（发色等色板变体）

低模骨架化身不进素材库 manifest，独立放在 `packages/town-view/assets/characters/<id>/`（共 5 个：`lowpoly-gardener-01`、`lowpoly-hiker-01`、`lowpoly-fisher-01`、`lowpoly-painter-01`、`lowpoly-baker-01`）：每个目录含 `atlas.png`（384×512，8 行方向 × 8 列帧，单元格 48×64）、`character.json`（锚点 `(24, 54.35)`、8 向顺序、帧数、`fps: 11`、`speedPxPerSec: 43`、网格）与 `source/spec.py` 源规格。自动化测试会核对「一件一目录」、manifest 文件存在性、尺寸/色板/锚点、生图参数、四视图闸门状态与骨架化身帧表规格。

### 重新生成与重烘

#### 1. 可选：本机文生图

仅在需要重做原始稿时使用本机 Seedream 技能（`byted-ark-seedream-skill` 的本地 `generate.js`；manifest 的 `source` 已记录每次调用使用的模式，如 `--model flash` / `--model pro`、是否带 `key-art-03` 参考图、`no reference image` 与提示词优化/水印开关）。参数**照抄 manifest**，不要自行改写：

- 单件素材：复制该条目的 `prompt`、`model`、`size`；图生图参考 `key-art-03/raw.png`（见 `source` 字段）
- 四视图：复制 `viewSheet.prompt`、`viewSheet.model`、`viewSheet.size`
- API Key 只放在本机 `.env`（已在 `.gitignore` 中忽略），不要写进 prompt、manifest、代码或提交历史；生成结果人工挑选后覆盖对应目录的 `raw.png` / `views-raw.png`，并在 `notes.md` 记录来源与重试次数。

#### 2. 单件重新像素化

用 `process-asset.ts` 对 `raw.png` 去洋红底、裁到不透明范围、最近邻缩放到目标尺寸并限制色板；关键参数以 manifest 的 `processing` 为准。脚本把实际输出尺寸与色板统计打印到标准输出，**不会自动改写 manifest**；重跑后需人工核对并同步 `processing` 与 `generatedAt`。示例（`house-01`）：

```bash
npm run process:asset -w @our-town/town-view -- \
  --input assets/library/house-01/raw.png \
  --output assets/library/house-01/sprite.png \
  --key FF00FF --tolerance 48 --max-width 80 --max-height 72 --max-colors 32
```

> 用 `-w @our-town/town-view` 执行以下命令时，工作目录是 `packages/town-view`，所以输入输出路径都相对该目录写 `assets/library/...`。

#### 3. 四视图堆叠闸门

四视图件先跑堆叠闸门，确认四个正交视图的轮廓能稳定堆叠成体素；只有 `gateStatus: "passed"` 的条目（当前为 `stone-04`）才走体素烘焙，其余物件仍使用单层 `sprite.png` 兜底：

```bash
python -m venv tools/sprite-stacking/.venv
tools/sprite-stacking/.venv/bin/python -m pip install -r tools/sprite-stacking/requirements.txt
npm run check:views -w @our-town/town-view -- \
  --input assets/library/stone-04/views-raw.png --name stone-04
```

闸门产物为 `slices.png`、`check.png` 与本地 `viewer.html`（需要人工确认时用浏览器打开）；通过后人工把 manifest 的 `viewSheet.gateStatus` 改为 `passed`（脚本不自动改写 manifest）。Windows 下虚拟环境 Python 路径是 `tools\sprite-stacking\.venv\Scripts\python.exe`。

#### 4. 拆分四视图与体素烘焙

拆分 `views-raw.png` 为 `top/side/front/back.png`，再按 `src/voxel-bake.ts` 中 `VOXEL_PROP_SPECS` 的体积规格烘焙体素精灵：

```bash
npm run process:stone-views -w @our-town/town-view -- \
  --input assets/library/stone-04/views-raw.png \
  --name stone-04 --size 8x6x5 --key FF00FF --tolerance 48 --max-colors 32
npm run bake:voxel -w @our-town/town-view -- --name stone-04
```

`VOXEL_PROP_SPECS` 的雕刻规格为：`lantern-01` 6×6×14、`stone-04` 8×6×5、`well-01` 10×10×8、`bridge-01` 16×6×4；当前通过闸门并实际烘焙出 `voxel.png` 的只有 `stone-04`。`bake:voxel` 输出 `voxel.png`（锚点统一为底边中心），并把尺寸与锚点打印到标准输出；脚本不自动改写 manifest，需人工核对后同步 `voxelBake`。

#### 5. 地面底图重烘

地面由 `src/ground-layout.ts`（区域坐标）与 `src/ground-paint.ts`（程序化草地、石板、土路、溪流与池塘）确定性烘焙，四帧共用同一层陆地、只让水面波纹变化；`src/ground-bake.ts` 输出 1536×864 的 `ground-0.png` … `ground-3.png`（切帧间隔 140ms）。修改排版或配色后重跑：

```bash
npm run bake:ground -w @our-town/town-view
```

同参数重复烘焙逐像素一致；调色基准来自 `key-art-03`。脚本输出四帧 PNG 与统计信息，不自动改写 manifest；重跑后人工核对并同步 `ground-01.processing` 与 `generatedAt`。

#### 6. 分层化身重处理

分层化身层按 manifest 的 `processing`（40×56 画布、锚点 `(20, 55)`、底身高度基准 46、最近邻缩放与色板上限）生成；改完素材后单件重跑（例如 `avatar-hair-short`）：

```bash
npm run process:avatar -w @our-town/town-view -- --name avatar-hair-short
```

#### 7. 低模骨架化身重烘（Blender）

需要修改角色造型、骨架或步态时，按项目内技能 [.trae/skills/blender-baked-character/SKILL.md](.trae/skills/blender-baked-character/SKILL.md) 操作：在 Blender 5.3 中修改 `assets/characters/lowpoly-gardener-01/source/spec.py`，通过 Blender MCP 的 `execute_blender_code` 以 `SPEC_PATH` 指向该 `spec.py` 调用 `templates/bake.py`，烘焙 8 向 × 8 帧的 48×64 单元格；再用 `templates/outline_atlas.py --char packages/town-view/assets/characters/lowpoly-gardener-01` 生成 384×512 描边 `atlas.png` 与 `character.json`，并在 `.tmp/character-bake/lowpoly-gardener-01/raw/review/` 留检视图。运行时按 `character.json` 的锚点与 `fps: 11` / `speedPxPerSec: 43` 同步步频。

### 发布与部署（共享主机基线）

生产布局遵循 ADR-0005：发布在 `/opt/our-town/releases/<commit>-<run>`（只读、不可变），当前版本由 `/opt/our-town/current` 原子 symlink 指向；数据、配置与备份目录分别在 `/var/lib/our-town`、`/etc/our-town`、`/var/backups/our-town`，不随发布覆盖。服务器不执行 `npm install`，也不执行生产构建。

```bash
# CI（Linux）生成不可变发布包与 .sha256；本地可先 npm run build 再手动打包
npm run package:release -- --release-id <commit>-<run> --out-dir dist-release
# 产物：dist-release/our-town-<release>.tar.gz（含 dist、migrations、生产依赖与 release.json）

# 主机一次性初始化（root）：创建无登录 shell 的 ourtown 用户、目录、systemd 单元与独立 Nginx 站点。
# 会先备份 /etc/nginx，nginx -t 通过后才 reload，不修改 ai-course-v2；需已具备 town.lanlanyy.cn 证书。
sudo bash deploy/install-host.sh

# 发布：校验摘要（--sha256 或同名 .sha256，缺失即拒绝）-> 解包 -> 用新包内 CLI 显式迁移
# -> 切换 current -> 重启 -> 最小健康检查 -> 保留最近 5 个发布
sudo ourtown-release deploy /path/to/our-town-<release>.tar.gz

# 运行状态：当前发布、健康检查、数据库结构兼容性；失败时非零退出
sudo ourtown-release status
sudo ourtown-release status --json
sudo ourtown-release list

# 兼容回滚：默认回到上一个发布，也可指定 releaseId；数据库结构不兼容时拒绝切换
sudo ourtown-release rollback [<releaseId>]
```

- systemd 以 `ourtown`（无登录 shell）运行单个 Node 进程，仅监听 `127.0.0.1:8787`；`Restart=on-failure` 配合 `StartLimitBurst=5 / StartLimitIntervalSec=60` 做有限重启，并有 `MemoryMax=512M`、`CPUQuota=100%`、`TasksMax=64` 等资源约束与只读系统盘沙箱。
- Nginx 使用独立站点文件 [our-town.conf](deploy/nginx/our-town.conf)：代理 `/api/`、`/healthz` 与为后续实时功能预留的 `/ws`（含 WebSocket Upgrade），`/assets/` 内容哈希资源成功响应长期不可变缓存、`index.html` 不缓存，并统一附加安全头。
- 应用日志只记录 `[access] 方法 去查询串路径 状态码 耗时` 与脱敏错误摘要；不记录令牌、登录码、Cookie、正文或请求体。日志由 journald 收集（`journalctl -u our-town`）。
- 隔离环境演示发布、健康检查、兼容回滚、拒绝不兼容回滚与保留 5 个发布（无需 systemd/root）：

```bash
node scripts/demo-isolated.mjs --artifact dist-release/our-town-<release>.tar.gz
```

### 检查与验收

```bash
npm run typecheck
npm run build
npm test             # 含 HTTP/真实浏览器运行系统测试、日志脱敏/状态命令测试，以及真实发布包的隔离发布回滚测试
```

- 素材库与 manifest 追溯由 `packages/town-view/test/asset-library.test.ts` 覆盖（一件一目录、文件存在、尺寸/色板/锚点、生图参数、四视图闸门与体素产物）。
- 浏览器端到端测试通过 `playwright-core` 驱动系统已安装的 Google Chrome（不下载浏览器），覆盖登录页激活、首次设置昵称与骨架化身选择、无旧分层控件、预览 8 向走路循环播放、“我的形象”改选与刷新后持久保存、迁移后 `avatar_id = NULL` 强制补选、非法更新被拒绝、手机尺寸下 5 个骨架化身全部可区分、预览与运行渲染逐像素一致、城镇走路动画播放、1440×900 自适应画布、水面四帧流动、按键移动与樱花道/枫林分区；测试中也会切到 1920×1080 校验画布自适应。没有 Chrome 的环境请先安装本机 Chrome。
- 四视图堆叠闸门需要项目内 Python 虚拟环境；没建时 `npm test` 会自动跳过闸门命令行测试，CI 会创建环境并真实执行：

```bash
python -m venv tools/sprite-stacking/.venv
tools/sprite-stacking/.venv/bin/python -m pip install -r tools/sprite-stacking/requirements.txt  # Windows 用 tools\sprite-stacking\.venv\Scripts\python.exe
npm run check:views -w @our-town/town-view -- --input assets/library/stone-04/views-raw.png --name stone-04
```

#### 验收截图

以下截图来自本地登录后的真实浏览器，覆盖唯一小镇入口的全屏自适应显示（左上 HUD、右下操作提示、铺满视口的画布）：

![1440×900 全屏小镇（3 倍整数像素倍率，逻辑分辨率 480×300）](docs/screenshots/town-1440x900.png)

*1440×900 @3x：逻辑分辨率 480×300，画布铺满视口。*

![1920×1080 全屏小镇（4 倍整数像素倍率，逻辑分辨率 480×270）](docs/screenshots/town-1920x1080.png)

*1920×1080 @4x：逻辑分辨率 480×270，画布铺满视口。*

在 1440×900 下用 WASD 走到不同分区补拍的验收截图（同一真实浏览器会话，无控制台错误）：

![集市广场与木桥](docs/screenshots/town-market-bridge-1440x900.png)

*集市广场、水井、石灯笼、木桥与溪流。*

![樱花道与鸟居](docs/screenshots/town-sakura-1440x900.png)

*东岸南部的樱花道、鸟居、石灯笼与栅栏。*

![西岸枫林与池塘](docs/screenshots/town-west-pond-1440x900.png)

*西岸枫林、独立池塘、灌木与溪边石头。*

这些静态截图用于确认全屏铺满、HUD 与操作提示、分区与遮挡；溪水四帧流动、按键移动与预览/运行渲染一致性由浏览器 e2e 断言持续验证。

### 领域语言与决策

- 领域词汇见 [GLOSSARY.md](GLOSSARY.md)
- 架构决策见 `docs/adr/`
