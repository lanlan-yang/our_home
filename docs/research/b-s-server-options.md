# 4c4u 单机 B/S 实时与持久化方案调研

研究票：[调研 4c4u 单机上的 B/S 实时与持久化方案](https://github.com/lanlan-yang/our_home/issues/5)  
研究日期：2026-12-20  
结论性质：为后续架构决策提供事实、候选方案与验证实验；本报告不锁定框架或数据库。

## 1. 范围与假设

研究对象是少数朋友使用的私密像素小镇：一张紧凑地图、约 6～10 块个人小屋地块、少量并发用户、文字聊天与实时在线状态，运行在单台 4 核 4 GB 内存的服务器上。

- 把“4c4u”按 **4 核 CPU、4 GB 内存**理解；服务器的真实内存、操作系统、CPU 架构、带宽与是否已有其他服务仍是未知数，实现前必须实测确认。
- 这里的“在线状态”包括位置、朝向、在线/离线与短暂动作；它不作为长期城镇事实保存。账号、归属、小屋布局与需要保留的聊天记录才是持久数据。
- 统计与估算只用于确定量级，不能替代目标服务器的负载实验。

## 2. 决策相关结论

1. **实时传输优先候选是 WebSocket，HTTP 负责请求—响应。** WebSocket 在一条 TCP 连接上提供浏览器与服务端之间的双向消息，并用帧区分文本和二进制数据；它解决持续上行移动意图、下行在线状态和聊天的基本需求。[RFC 6455](https://www.rfc-editor.org/rfc/rfc6455.html) [WHATWG WebSockets Standard](https://websockets.spec.whatwg.org/)
2. **不需要一开始追求高频游戏同步。** 这是低冲突、低频率的社交空间，适合先验证 5/10/20 Hz 的服务端权威快照或增量、客户端插值和重连快照。是否采用预测、二进制协议或 WebTransport，应由真实指标触发，而不是先验选择。
3. **单机、小数据量下，SQLite（WAL 模式）是与 PostgreSQL 并列的严肃候选，而且通常是更小的运维面。** SQLite 适合由单个应用进程承载的服务端存储；WAL 允许读写并发，但仍只有一个写者，且所有进程必须在同一主机上。[SQLite: Appropriate Uses](https://sqlite.org/whentouse.html) [SQLite: Write-Ahead Logging](https://sqlite.org/wal.html)
4. **PostgreSQL 不是被排除项，但在当前规模会多一个常驻服务和更多内存、备份与升级工作。** 如果团队已熟悉 PostgreSQL，或预计很快出现多进程/多服务写入、复杂查询与报表，它更合适；官方文档列出 SQL dump、文件系统级备份与持续归档三种备份方式。[PostgreSQL Backup and Restore](https://www.postgresql.org/docs/current/backup.html)
5. **最省心的单机部署形态是一个反向代理 + 一个应用进程 + 一个本地数据库。** Caddy 可为公开域名自动申请和续期 HTTPS 证书，并原生代理 WebSocket；Nginx 也可通过 Upgrade/Connection 头代理 WebSocket。[Caddy Automatic HTTPS](https://caddyserver.com/docs/automatic-https) [Caddy reverse_proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) [Nginx WebSocket proxying](https://nginx.org/en/docs/http/websocket.html)
6. **运行时语言在这个规模下不是首要瓶颈。** 若没有团队偏好，TypeScript/Node.js LTS 的显著优势是前端与 `ply2d` 同为 TypeScript、可共享协议类型；Go 的并发模型清晰且标准库 HTTP 成熟；Python 足以处理少量 WebSocket，但必须避免阻塞事件循环；Bun/Deno 提供内置服务端 WebSocket 便利，仍需固定版本并实测运维成熟度。
7. **“7 天访问令牌 + 刷新令牌”是产品方向，但它要求明确的撤销设计。** 公开客户端上的刷新令牌应当轮换或发送者约束；轮换后旧令牌必须失效，检测到重用时应撤销当前令牌族。[RFC 9700 §2.2.2、§4.14.2](https://www.rfc-editor.org/rfc/rfc9700.html) 若 7 天访问令牌是无状态 JWT，撤销后到过期前仍可能有效；若要求即时撤销，就需要数据库会话表/版本号或更短的访问令牌。

## 3. 量级模型

以下只是带宽计算示例，不是基准测试结果。设 10 名用户同时在线，位置状态每条 JSON 为 100～200 字节，只向其他客户端广播：

| 策略 | 计算 | 应用层出站量级 |
| --- | --- | --- |
| 10 Hz 全量快照 | 10 条/快照 × 150 B × 10 Hz × 10 个接收者 | 约 150 KB/s |
| 10 Hz 单人增量 | 150 B × 10 Hz × 9 个接收者 | 约 13.5 KB/s/移动中的用户 |
| 20 Hz 全量快照 | 10 条 × 150 B × 20 Hz × 10 个接收者 | 约 300 KB/s |

这些数字没有计入 TLS、TCP/IP 头、序列化 CPU 与广播时的临时分配。即使再乘数倍，对单人 VPS 的出站带宽通常仍不是主要问题；更值得观察的是：

- 单线程事件循环是否被 JSON 序列化、数据库调用或游戏逻辑阻塞；
- 广播是否对每个接收者重复序列化或产生大量短命对象；
- 手机弱网下，TCP 重传造成的队头阻塞是否让状态过时；
- 备用连接、重连风暴和断线后的状态恢复是否正确。

聊天和持久数据量取决于保留策略，而不是在线帧率。位置不应高频写数据库；只在进入/离开、会话关闭或低频检查点保存必要快照。小屋布局则只在保存/发布时事务写入。

## 4. 运行时与语言

### 4.1 TypeScript / Node.js

事实：

- Node.js 官方发布页当前列出的最新 LTS 是 v26.15.1，并明确建议生产应用只使用 Active LTS 或 Maintenance LTS。[Node.js Releases](https://nodejs.org/en/about/previous-releases)
- Node 官方 `http` 模块提供底层流和消息解析，不是完整 Web 框架。[Node.js HTTP](https://nodejs.org/api/http.html)
- Node 全局 `WebSocket` 是面向浏览器兼容的客户端 API；当前文档展示的是 `Class: WebSocket`，而不是内建 WebSocket 服务端。[Node.js Globals: WebSocket](https://nodejs.org/api/globals.html#class-websocket)
- Node.js 的事件循环不能被长时间同步工作阻塞，否则其余连接和 I/O 会被延迟。[Node.js: Don't Block the Event Loop](https://nodejs.org/learn/asynchronous-work/dont-block-the-event-loop)
- `ws` 是独立的 Node.js WebSocket 客户端与服务端实现；若选 Node 服务端，需要将库版本、维护状态和安全更新纳入依赖策略。[websockets/ws](https://github.com/websockets/ws)

推论：

- 它最适合本项目的地方是语言统一：浏览器、`ply2d`、协议类型、服务端和测试都可保持 TypeScript。
- 对 10 人上下的小镇，Node 事件循环足以承载 I/O 型广播；前提是 tick 逻辑非阻塞、数据库调用使用异步驱动或移出热点路径。
- 单个事件循环是共享故障域；任何同步长任务都会拖慢所有房间。需要心跳超时、每 tick 耗时和事件循环延迟指标。

### 4.2 Go

事实：

- Go 的 `net/http` 标准库直接提供 HTTP 服务器与多路复用器，并有 `ListenAndServeTLS` 等能力。[Go `net/http`](https://pkg.go.dev/net/http)
- Go 通过 goroutine 和 channel 组织并发；官方 Effective Go 强调可在同一进程内以清晰的所有权方式共享数据。[Effective Go: Concurrency](https://go.dev/doc/effective_go#concurrency)

推论：

- 若实现团队更熟悉 Go，它是服务器端的强力候选：单二进制部署、并发与内存行为直观、标准库覆盖面大。
- 代价是前后端语言和共享协议类型分裂；WebSocket 仍需选择并治理第三方库。
- 对本项目而言，Go 的优势主要是工程偏好和运维简单性，不是当前规模下“必须用才能撑住”。

### 4.3 Python

事实：

- `asyncio` 提供事件循环与异步网络 I/O；官方文档明确警告 CPU-bound 或阻塞代码不能直接在事件循环线程运行，否则会延迟所有并发任务。[Python `asyncio`](https://docs.python.org/3/library/asyncio.html) [Developing with asyncio](https://docs.python.org/3/library/asyncio-dev.html)
- FastAPI 官方文档提供 WebSocket 路由模式。[FastAPI WebSockets](https://fastapi.tiangolo.com/advanced/websockets/)

推论：

- 对几个到十几个用户，Python + 异步 WebSocket 完全可以作为候选，尤其适合团队已有 Python 经验时。
- 必须避免把同步 SQLite/文件 I/O、密码哈希或重计算直接放在事件循环里；这会迅速制造“连接很少但全卡住”的问题。

### 4.4 Bun、Deno 与更重型的运行时

- Bun 官方文档提供内建服务端 WebSocket、压缩、TLS 和 topic pub/sub；其文档同时提醒在升级前校验 `Origin` 白名单，以防跨站 WebSocket 劫持。[Bun WebSockets](https://bun.com/docs/runtime/http/websockets)
- Deno 官方提供 `Deno.upgradeWebSocket()`，可在其 HTTP 服务器内创建 WebSocket 连接。[Deno WebSocket upgrade](https://docs.deno.com/api/deno/~/Deno.upgradeWebSocket)
- 这两者能减少“TypeScript + 独立 WebSocket 库”的胶水，但都是较新的服务器运行环境；若采用，应在目标 4c4u 上验证长期运行、升级、systemd/容器集成、内存稳定性和安全更新。
- Rust、Java、.NET、Elixir 等也能实现，但不会自动降低本项目的产品风险。除非团队已有相应能力或有明确性能/并发需求，否则不建议为了理论吞吐先引入语言切换。

## 5. 实时传输与状态同步

### 5.1 传输比较

| 方案 | 一手事实 | 对本项目的影响 |
| --- | --- | --- |
| WebSocket | 一次 HTTP 升级后，在 TCP 上建立双向帧连接；浏览器支持直接通过 WebSocket API 使用。[RFC 6455](https://www.rfc-editor.org/rfc/rfc6455.html) [WHATWG](https://websockets.spec.whatwg.org/) | 同时承载移动、在场和聊天最自然；跨代理配置成熟；TCP 队头阻塞和重连需要处理。 |
| Server-Sent Events | 单向服务器到客户端；客户端不能经同一连接向服务器发送事件。[MDN: Using server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events) | 可推通知，但移动意图仍要另开 HTTP 请求；不适合作为主要实时通道。 |
| WebTransport | 基于 HTTP/3，支持多流、单向流、可靠流与 UDP 式不可靠数据报；MDN 在 2026-03 起标为 Baseline 2026，但 HTTPS 与部署要求更高。[MDN WebTransport](https://developer.mozilla.org/en-US/docs/Web/API/WebTransport_API) | 技术上可解决 TCP 队头阻塞，但需要 HTTP/3 端到端、不同代理/网络兼容验证；当前消息频率下大概率不值得先引入。 |
| WebRTC Data Channel | 浏览器之间可直接交换任意数据，适合点对点；完整栈还涉及信令、连通性与媒体能力。[MDN WebRTC API](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API) | 本项目已有权威服务器，朋友规模也不需要 P2P 网状连接；增加复杂度，不列为首选。 |

**建议保留的默认路径**：登录、管理、资料读取、装饰保存、初始地图与历史消息走 HTTP；连接建立后，实时移动状态、在场和聊天走 WebSocket。

### 5.2 同步模型

候选默认：

- 服务器持有时钟和可验证的在线状态；客户端只发送输入/意图（目标位置、移动方向、开关门、聊天文本）。
- 新连接或重连先收到一份完整世界快照；之后只发送实体加入/离开、状态变化与聊天事件。
- 客户端对远端角色做位置插值；移动端不要求客户端预测其他玩家。本地角色是否预测，需要由移动原型与弱网实验决定。
- 每个连接携带单调递增序号与服务器 tick；客户端能丢弃旧快照，服务端能检测过期输入。
- 心跳周期、超时、退避重连由架构票确定；不能只依赖浏览器页面存活来判断在线。

这不是协议标准要求，而是基于“低动作密度、小并发、以社交为主”的工程推论。Valve 式的客户端预测和复杂回滚主要服务高动作密度竞技游戏；本项目应先测 5/10/20 Hz 下实际手机体验，再决定是否增加成本。

## 6. 持久化数据库与文件存储

### 6.1 SQLite

适配本项目的官方事实：

- SQLite 可被服务端应用当作应用专属数据库引擎使用：客户端不直接访问 SQL，而由应用把请求翻译成查询并返回高级结果；SQLite 官方称许多开发者在单应用数据库服务模式中报告它常比客户端/服务器数据库更快。[SQLite: Server-side database](https://sqlite.org/whentouse.html)
- WAL 模式下读者不阻塞写者、写者不阻塞读者，读和写能并发；但任一时刻仍只能有一个写者，而且所有进程必须位于同一主机、WAL 不能工作在网络文件系统上。[SQLite WAL](https://sqlite.org/wal.html)
- SQLite 官方列出在线备份 API 可在数据库继续运行时生成一致快照；`VACUUM INTO` 是生成紧凑备份的替代方法，但两者在 CPU/I/O 与增量能力上不同。[SQLite Backup API](https://sqlite.org/backup.html) [SQLite VACUUM INTO](https://sqlite.org/lang_vacuum.html)
- SQLite 支持 JSON 函数，适合保存“需要整体校验后写入、按对象读取”的小屋布局；是否将每个物件完全关系化仍属于数据模式决策。[SQLite JSON functions](https://sqlite.org/json1.html)

对本项目的推论：

- 账号、会话、身份、小屋归属与布局都只有少量写入；在线位置不落盘，聊天记录按保留政策裁剪，因此一个写者不是瓶颈。
- 单文件、进程内数据库减少 4 GB 主机的内存和运维压力；备份与恢复流程容易演练。
- 不应使用简单复制 `.db` 文件作为运行中备份，因为还要正确处理 WAL/SHM 状态；使用备份 API、`VACUUM INTO` 或受控停写快照。
- 若未来需要多个应用进程同时写、独立报表、或多台主机，SQLite 的边界会先暴露。

### 6.2 PostgreSQL

适配本项目的官方事实：

- PostgreSQL 提供 ACID 事务、并发控制、丰富约束、JSON/JSONB 与成熟查询能力；其 JSONB 支持索引和多种 JSON 操作。[PostgreSQL JSON Types](https://www.postgresql.org/docs/current/datatype-json.html)
- PostgreSQL 资源文档给出默认值：`shared_buffers` 通常 128 MB、`work_mem` 默认 4 MB、`maintenance_work_mem` 默认 64 MB；实际常驻内存还会包括后端进程、连接与操作系统缓存。[PostgreSQL Resource Configuration](https://www.postgresql.org/docs/current/runtime-config-resource.html)
- 官方备份路径包括 SQL dump、文件系统级备份、持续归档/PITR；各有不同的恢复粒度与操作成本。[PostgreSQL Backup and Restore](https://www.postgresql.org/docs/current/backup.html)

推论：

- 它不会在几张表的小镇上带来明显产品能力优势，除非团队已熟悉并希望用一个长期数据库同时承载未来活动、账本或统计。
- 如果选择 PostgreSQL，4 GB 主机上应调小连接池与内存参数，并实测应用 + 数据库 + 代理 + 操作系统缓存总和；不能套用高并发生产模板。

### 6.3 文件与对象存储

- 静态资源、Sprite Stack 图集与声音适合作为部署制品或只读静态目录，由反向代理缓存，不放进数据库；用户可上传内容若以后出现，再单独设计文件命名、大小与格式限制。
- 家具“定义/目录”是代码或版本化静态数据；每个小屋的“摆放实例”才是持久数据。两者生命周期不同。
- 备份目录必须包含数据库一致快照、必要的上传文件、配置模板和秘密的恢复说明；秘密本身不应随普通备份无保护地复制。

## 7. 4 GB 主机的内存、CPU 与容量边界

### 7.1 初始预算（待实测）

这是验证用的预算框架，不是保证值：

| 区域 | 初始预留 | 说明 |
| --- | ---: | --- |
| 操作系统、SSH、安全更新与页缓存 | 900～1400 MB | 取决于发行版和是否与其他服务共用 |
| 反向代理（Caddy/Nginx） | 30～100 MB | 随并发连接和 TLS 增长 |
| 应用运行时 | 100～300 MB | Node/Go/Python 差异明显，需按进程 RSS 实测 |
| 数据库 | 50～400 MB | 单进程 SQLite 通常很小；PostgreSQL 默认配置基线更高 |
| 峰值与缓存余量 | 至少 1000 MB | 防止构建、日志、备份或突发重连触发 OOM |

只要服务器不运行别的重服务，上述组合对 4 GB 是可行的。真正危险的是把 4 GB 用满，而不是静态平均值。必须设置进程内存上限、日志轮转和备份 I/O 窗口。

### 7.2 CPU 热点

1. WebSocket 帧解析与 JSON 编解码；
2. 每 tick 遍历所有连接并构造/广播状态；
3. TLS 终止；
4. 数据库事务与备份；
5. 静态资源下载和缓存头的正确性；
6. 若运行 Node/Bun 单线程运行时，一条慢路径会抬高全部延迟。

对 10 人规模，前四项都不会天然高负载；需要基准而不是直觉。4 核允许把应用、反向代理、备份等分开观察，但不要依赖“多核”掩盖单事件循环阻塞。

## 8. 单机部署、TLS 与进程治理

### 8.1 推荐候选拓扑

```text
Internet
  │  HTTPS / WSS :443
  ▼
Caddy 或 Nginx
  ├── /assets/*  → 静态文件与缓存
  ├── /api/*     → 应用 HTTP
  └── /ws        → 应用 WebSocket
                     │
                     └── SQLite 文件 或 本地 PostgreSQL
```

选择 Caddy 的理由是官方支持自动 HTTPS 与 WebSocket 双向代理；前提是域名 A/AAAA 已指向服务器，80/443 可达，数据目录可写且持久。[Caddy Automatic HTTPS](https://caddyserver.com/docs/automatic-https) [Caddy reverse_proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)  
选择 Nginx 也完全可行，但必须按官方说明显式传递 `Upgrade` 与 `Connection` 头。[Nginx WebSocket proxying](https://nginx.org/en/docs/http/websocket.html)

应用进程可用 systemd 或 Docker Compose：

- systemd 适合直接管理本地二进制/运行时、自动重启和启动依赖；官方 `systemd.service` 支持 `Restart=`、`RestartSec=` 等进程治理设置。[systemd.service](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html)
- Docker 容器共享宿主机内核，Compose 用于声明多容器应用；Docker 支持为容器设置内存与 CPU 约束。容器镜像提供可复现的应用封装，但持久目录、数据库备份和日志收集仍需明确设计。[Docker overview](https://docs.docker.com/get-started/docker-overview/) [Docker resource constraints](https://docs.docker.com/engine/containers/resource_constraints/) [Docker Compose](https://docs.docker.com/compose/)
- 无论哪种方式，数据库文件/卷都不能只存在于容器可写层；升级和回滚不能顺带清空持久卷。

### 8.2 日志与监控最小集

第一版至少保留：

- 应用结构化日志：启动配置摘要（不含秘密）、登录结果、账号创建/停用、房间状态变化、持久化失败、未捕获异常；
- `/healthz`：只检查进程与必要依赖是否可用，不把敏感版本信息暴露给公网；
- 运行指标：RSS、CPU、事件循环/请求延迟、WebSocket 当前连接数、每分钟新增连接数、断线原因、广播字节数、tick 耗时、数据库大小、最近成功备份时间；
- 反向代理日志：状态码、延迟、字节数；避免记录令牌、完整 Cookie 和私密聊天正文。

无需一开始部署完整 Prometheus + Grafana 集群。先保证指标可被脚本或系统服务导出，再根据维护能力升级。

## 9. 备份、恢复与安全

### 9.1 备份与恢复

最小可行流程：

1. 备份前校验数据库一致性；
2. SQLite 使用在线备份 API 或 `VACUUM INTO` 生成完整一致文件；PostgreSQL 使用 `pg_dump` 或符合恢复目标的官方方法；
3. 同时备份不可重建的上传文件和版本化配置/迁移记录；
4. 在另一块磁盘或异机位置保存加密副本，并设置保留代数；
5. 定期在干净目录实际恢复，验证账号、小屋布局、聊天政策和迁移版本；
6. 记录恢复耗时、最近成功时间和失败告警。

只有“成功备份”而没有恢复演练，不能算完成备份设计。

### 9.2 账号与传输安全

- 公网必须 HTTPS/WSS；Cookie 使用 `Secure`、`HttpOnly`，并按部署方式设置合适的 `SameSite`。MDN 说明 `Secure` 限制只在 HTTPS 发送，`HttpOnly` 阻止 JavaScript 读取 Cookie，`SameSite` 控制跨站发送行为。[MDN HTTP Cookies](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Cookies)
- 刷新令牌应是高熵不可猜测值；按 RFC 9700，公开客户端必须发送者约束或使用刷新令牌轮换。轮换后在数据库中保留令牌族关系；发现已失效令牌再次出现时，撤销当前令牌族。[RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html)
- 访问令牌为 7 天时，必须在“无状态、易扩展”和“可即时撤销”之间明确取舍。若账号停用必须立刻踢下线，服务端应保存会话/令牌版本并在连接与刷新时校验。
- WebSocket 升级要检查 `Origin`、认证状态与账号状态；聊天与移动消息要限长、限速、服务端校验，不信任客户端宣称的位置或权限。
- 管理员创建账号与查看审计信息的入口只允许桌面使用，并采取更强认证与网络限制；不能和普通登录接口共用无保护的后门路径。
- 登录码/刷新令牌在日志中脱敏；秘密放在受限权限的环境文件或秘密管理中，不提交到仓库。

## 10. 候选组合

以下是供「选择客户端—服务端运行时与实时同步架构」票比较的三条候选，不是最终决定。

### 候选 A：最小 TypeScript 单栈

- Node.js LTS + TypeScript 应用；
- HTTP 处理登录/资料/保存，WebSocket 使用经过维护的库处理在场与聊天；
- SQLite WAL + 独立、可恢复的小屋布局 JSON 字段或规范化表；
- Caddy 终止 TLS、提供静态资源并代理 HTTP/WS；
- systemd 或单 Compose 项目管理；
- 优点是共享类型、最少服务和较低 4 GB 资源压力；风险是 Node 事件循环与单写者 SQLite 必须受监控。

### 候选 B：Go 服务 + SQLite/PostgreSQL

- Go `net/http` + 选定的 WebSocket 库；
- SQLite 作为默认候选；若团队已有 PostgreSQL 运维能力则可直接 PostgreSQL；
- Caddy/Nginx + systemd 或 Compose；
- 优点是并发模型和单二进制；风险是协议类型需要生成/共享，团队若不熟 Go 会增加开发成本。

### 候选 C：PostgreSQL 优先的长期服务

- 运行时仍可在 Node/TypeScript、Go 或 Python 中选择；
- PostgreSQL 保存账号、会话、小屋与聊天；
- 适合已熟悉数据库运维，或预期很快出现多位开发者、后台任务与复杂查询的情况；
- 代价是额外常驻服务、连接池、迁移与备份恢复工作，需要在 4 GB 主机上做真实内存预算。

## 11. 在真实 4c4u 上必须完成的最小实验

### 实验 1：主机基线

记录：`uname -a`、CPU 核数/型号、`free -h`、磁盘类型与可用空间、当前常驻服务、到主要用户网络的上行带宽。若 4u 实际不是 4 GB，后续预算必须重算。

### 实验 2：WebSocket 广播负载

用 k6 的 WebSocket API 或等价脚本模拟 10/30/100 个连接：[k6 WebSockets](https://grafana.com/docs/k6/latest/javascript-api/k6-experimental/websockets/)

- 场景：10 个模拟用户，5/10/20 Hz 移动更新，随机 0～10 条/分钟聊天；
- 同时覆盖全量快照与只广播变化两种消息策略；
- 记录服务端 RSS、CPU、事件循环延迟/tick 耗时、端到端 p50/p95/p99、出站字节、掉线与重连恢复时间；
- 通过标准不是“能连上”，而是 **10 个真实目标用户规模下，手机端可接受延迟、服务端 CPU < 50%、RSS 有稳定余量且 GC/内存不持续上涨**。阈值由架构票最终确定。

### 实验 3：弱网与生命周期

- 断网 5 秒、30 秒、5 分钟后重连；
- 手机切后台/锁屏再恢复；
- 刷新令牌恰好接近过期和已过期两种状态；
- 服务器重启后恢复身份、小屋和聊天，清空在线 Presence；
- 记录重复角色、幽灵在线、消息重放、丢失更新与重复保存。

### 实验 4：数据库与备份

- 造 10 个账号、10 间小屋、每间 50～100 个摆放实例与目标保留期聊天数据；
- 连续写入与在线广播并行时执行备份；
- 记录备份耗时、峰值内存/磁盘 I/O、备份文件大小；
- 在干净目录恢复并用应用实际启动，确认登录、布局与聊天。

### 实验 5：4 GB OOM 边界

- 给应用和数据库设置低于主机总内存的硬/软预算；
- 注入突发重连和更大聊天消息，观察 OOM、重试和日志；
- 同时运行每日备份，验证备份不会与在线峰值叠加造成系统失稳。

## 12. 交给架构决策票的问题

研究事实已经足够支持选择，但最终仍应明确以下决定：

- 团队首选运行时是什么，语言熟悉度是否优先于单一语言栈？
- 选择 WebSocket 还是 WebTransport？若选 WebSocket，采用什么库、消息格式和版本策略？
- 服务器权威模型采用全量快照、变化广播还是两者结合？目标 tick、插值、输入校验与重连语义是什么？
- SQLite 还是 PostgreSQL？数据库失败时服务是拒写、降级只读还是重连排队？
- 应用与数据库采用 systemd 还是容器？TLS 用 Caddy 还是 Nginx，域名和证书如何准备？
- 7 天访问令牌是签名令牌还是有状态令牌？账号停用、退出与刷新令牌轮换如何在所有设备上即时生效？
- 4c4u 的真实硬件、操作系统与网络条件何时确认？性能阈值与压测通过线是什么？

## 13. 来源

1. [RFC 6455 — The WebSocket Protocol](https://www.rfc-editor.org/rfc/rfc6455.html)
2. [WHATWG — WebSockets Standard](https://websockets.spec.whatwg.org/)
3. [MDN — WebTransport API](https://developer.mozilla.org/en-US/docs/Web/API/WebTransport_API)
4. [MDN — Using server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)
5. [MDN — WebRTC API](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API)
6. [Node.js — Previous Releases](https://nodejs.org/en/about/previous-releases)
7. [Node.js — HTTP](https://nodejs.org/api/http.html)
8. [Node.js — Globals: WebSocket](https://nodejs.org/api/globals.html#class-websocket)
9. [Node.js — Don't Block the Event Loop](https://nodejs.org/learn/asynchronous-work/dont-block-the-event-loop)
10. [websockets/ws](https://github.com/websockets/ws)
11. [Go — net/http](https://pkg.go.dev/net/http)
12. [Go — Effective Go: Concurrency](https://go.dev/doc/effective_go#concurrency)
13. [Python — asyncio](https://docs.python.org/3/library/asyncio.html)
14. [Python — Developing with asyncio](https://docs.python.org/3/library/asyncio-dev.html)
15. [FastAPI — WebSockets](https://fastapi.tiangolo.com/advanced/websockets/)
16. [Bun — WebSockets](https://bun.com/docs/runtime/http/websockets)
17. [Deno — Deno.upgradeWebSocket](https://docs.deno.com/api/deno/~/Deno.upgradeWebSocket)
18. [SQLite — Appropriate Uses For SQLite](https://sqlite.org/whentouse.html)
19. [SQLite — Write-Ahead Logging](https://sqlite.org/wal.html)
20. [SQLite — Backup API](https://sqlite.org/backup.html)
21. [SQLite — VACUUM INTO](https://sqlite.org/lang_vacuum.html)
22. [SQLite — JSON functions](https://sqlite.org/json1.html)
23. [PostgreSQL — Backup and Restore](https://www.postgresql.org/docs/current/backup.html)
24. [PostgreSQL — Resource Configuration](https://www.postgresql.org/docs/current/runtime-config-resource.html)
25. [PostgreSQL — JSON Types](https://www.postgresql.org/docs/current/datatype-json.html)
26. [Caddy — Automatic HTTPS](https://caddyserver.com/docs/automatic-https)
27. [Caddy — reverse_proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)
28. [Nginx — WebSocket proxying](https://nginx.org/en/docs/http/websocket.html)
29. [systemd.service](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html)
30. [Docker — Resource constraints](https://docs.docker.com/engine/containers/resource_constraints/)
31. [Docker Compose](https://docs.docker.com/compose/)
32. [RFC 9700 — OAuth 2.0 Security Best Current Practice](https://www.rfc-editor.org/rfc/rfc9700.html)
33. [MDN — HTTP Cookies](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Cookies)
34. [Grafana k6 — WebSockets](https://grafana.com/docs/k6/latest/javascript-api/k6-experimental/websockets/)
35. [Docker overview](https://docs.docker.com/get-started/docker-overview/)
