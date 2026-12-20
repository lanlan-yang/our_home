# 共享主机上使用 systemd 与不可变发布目录

小镇要运行在一台已承载 Nginx 课程站点、FreeCAD Docker 容器且系统已安装 Node.js 22 的 4C4G 轻量主机上。我们决定不把小镇放进 Docker，而是由一个无登录 shell 的 `ourtown` 用户通过 systemd 运行单个 Node 进程；进程只监听回环端口，由新的独立 Nginx 站点代理 80/443。CI 在 Linux x64 + Node 22 生成不可变发布包，上传到 `/opt/our-town/releases/<commit>-<run>`，`/opt/our-town/current` 通过原子 symlink 切换；数据、配置与备份分别长期位于 `/var/lib/our-town`、`/etc/our-town`、`/var/backups/our-town`，不随 release 覆盖。

## Considered Options

- **Docker Compose**：隔离与镜像可复现，但增加镜像、网络、卷、容器日志和原生 SQLite 模块调试面，并与现有 FreeCAD 容器共享 Docker daemon。
- **在服务器上直接构建**：省去 CI 制品，但需要把编译工具链、依赖下载和构建峰值放到生产 4C4G 主机，也会削弱回滚确定性。
- **直接修改已有 `ai-course-v2` 站点**：可以省一份配置，但任何证书或路由错误都会波及现有业务，违反明确保护边界。

## Consequences

- 发布脚本只解包不可变制品、显式迁移、切 symlink 和重启服务；服务器不运行 `npm install`。
- 至少保留最近 5 个 release 用于兼容回滚；数据目录与发布目录分离，禁止把数据库放进 `current`。
- Node 只绑定回环，Nginx 是唯一公网入口；新站点和证书操作必须先备份、测试并仅 reload。
- systemd 负责进程恢复、资源上限、日志收集和备份 timer；应用层仍须满足脱敏日志与最小健康检查。
