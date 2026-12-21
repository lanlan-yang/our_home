# our_home

这是我们大家的家。

## 像素小镇 v0.1

邀请制的私密像素社交小镇。当前进度：可运行的小镇骨架（唯一小镇 + 10 个预设地块 + 最小健康检查）与一次性登录码激活（管理员 CLI 预建镇民、首次激活设置昵称、同源安全 Cookie 双令牌会话与身份查询）；走动、聊天与小屋编辑尚未实现。

### 结构

npm workspaces 单仓库，四个逻辑包：

- `packages/protocol`：Zod 协议与共享类型（`/healthz`、`/api/v1/town`）
- `packages/simulation`：纯 TypeScript 模拟逻辑（小镇名称、预设地块布局）
- `packages/server`：Node 22 + Fastify 服务端；SQLite 由专用 Worker 串行读写
- `packages/web`：React + Vite 前端

### 本地运行

需要 Node.js ≥ 22.5（`node:sqlite` 从这个版本起可用）。

```bash
npm ci
npm run db:migrate   # 显式迁移 + 幂等初始化小镇与预设地块（应用启动不会自动迁移）
npm run admin -- create-resident          # 管理员 CLI：预建账号、镇民与 7 天一次性登录码（只显示一次）
npm run admin -- regenerate-code <镇民 id> # 重新生成登录码，旧码立即失效
npm run dev          # 仅用于本地开发：服务端 127.0.0.1:8787，前端 http://localhost:5173
```

小镇不开放注册：朋友在登录页只提交管理员发放的一次性登录码，首次激活时设置唯一昵称；登录状态由同源 `HttpOnly`、`Secure`、`SameSite=Lax` Cookie 保存。管理命令也直接调用服务端代码：`node --experimental-sqlite packages/server/dist/cli/admin.js create-resident`。

数据目录默认在仓库根的 `data/`；`NODE_ENV=production` 时必须显式给出 `DATA_DIR`，否则拒绝启动（默认值会随发布目录一起被替换）。

### 检查

```bash
npm run typecheck
npm run build
npm test             # 含从 HTTP/真实浏览器进入真实 Fastify 进程与临时 SQLite 的运行系统测试
```

浏览器端到端测试通过 `playwright-core` 驱动系统已安装的 Google Chrome（不下载浏览器），覆盖登录页激活、首次设置昵称与刷新后保持身份。

### 领域语言与决策

- 领域词汇见 [GLOSSARY.md](GLOSSARY.md)
- 架构决策见 `docs/adr/`
