# our_home

这是我们大家的家。

## 像素小镇 v0.1

邀请制的私密像素社交小镇。当前进度：可运行的小镇骨架（唯一小镇 + 16 个预设地块 + 最小健康检查）、一次性登录码激活（管理员 CLI 预建镇民、首次激活设置昵称、同源安全 Cookie 双令牌会话与身份查询），以及共享主机上的可重复发布与回环运行基线（Linux CI 不可变发布包、systemd 无登录用户与资源约束、独立 Nginx 回环站点、原子切换与兼容回滚、脱敏日志与运行状态命令）；走动、聊天与小屋编辑尚未实现。

### 结构

npm workspaces 单仓库，五个逻辑包：

- `packages/protocol`：Zod 协议与共享类型（`/healthz`、`/api/v1/town`）
- `packages/simulation`：纯 TypeScript 模拟逻辑（小镇名称、预设地块布局）
- `packages/server`：Node 22 + Fastify 服务端；SQLite 由专用 Worker 串行读写
- `packages/town-view`：俯视小镇素材库（13 件物件、四帧地面、定稿整图、23 件分层化身层素材与低模骨架化身帧表，统一登记在 manifest）、四视图堆叠闸门、化身分层目录、骨架化身运行时与后续 2.5D 渲染适配层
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

小镇不开放注册：朋友在登录页只提交管理员发放的一次性登录码，首次激活时设置唯一昵称；登录状态由同源 `HttpOnly`、`Secure`、`SameSite=Lax` Cookie 保存。管理命令也直接调用服务端代码：`node --experimental-sqlite packages/server/dist/cli/admin.js create-resident`。

数据目录默认在仓库根的 `data/`；`NODE_ENV=production` 时必须显式给出 `DATA_DIR`，且 `HOST` 只能是回环地址，否则拒绝启动（默认值会随发布目录一起被替换，公网入口只能由 Nginx 承担）。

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

### 检查

```bash
npm run typecheck
npm run build
npm test             # 含 HTTP/真实浏览器运行系统测试、日志脱敏/状态命令测试，以及真实发布包的隔离发布回滚测试
```

浏览器端到端测试通过 `playwright-core` 驱动系统已安装的 Google Chrome（不下载浏览器），覆盖登录页激活、首次设置昵称与刷新后保持身份。

四视图堆叠闸门需要项目内 Python 虚拟环境；没建时 `npm test` 会自动跳过闸门命令行测试，CI 会创建环境并真实执行：

```bash
python -m venv tools/sprite-stacking/.venv
tools/sprite-stacking/.venv/bin/python -m pip install -r tools/sprite-stacking/requirements.txt  # Windows 用 tools\sprite-stacking\.venv\Scripts\python.exe
npm run check:views -w @our-town/town-view -- --input assets/library/stone-04/views-raw.png --name stone-04
```

### 领域语言与决策

- 领域词汇见 [GLOSSARY.md](GLOSSARY.md)
- 架构决策见 `docs/adr/`
