#!/usr/bin/env bash
# 共享主机一次性初始化（Ubuntu）：创建无登录用户、分离目录、安装 systemd 单元与独立 Nginx 站点。
# 只新增 our-town 的配置；不修改 ai-course-v2 站点，也不启动服务（等首次发布后再启动）。
set -euo pipefail

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  echo "[install] 需要 root 权限，请使用 sudo 运行" >&2
  exit 1
fi

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_USER="ourtown"
APP_GROUP="ourtown"
APP_ROOT="/opt/our-town"
DATA_DIR="/var/lib/our-town"
BACKUP_DIR="/var/backups/our-town"
ETC_DIR="/etc/our-town"
RELEASE_SCRIPT_SRC="$REPO_DIR/deploy/ourtown-release.mjs"
RELEASE_SCRIPT_DST="/usr/local/bin/ourtown-release"

# 运行入口固定使用系统级 Node 22：缺少或版本过低都会让后续服务无法启动。
if [[ ! -x /usr/bin/node ]]; then
  echo "[install] 未找到 /usr/bin/node；请先安装 Node.js 22" >&2
  exit 1
fi
NODE_MAJOR="$(/usr/bin/node -p "Number(process.versions.node.split('.')[0])" 2>/dev/null || echo 0)"
if [[ "$NODE_MAJOR" -lt 22 ]]; then
  echo "[install] 需要 Node.js 22 及以上，当前为：$("/usr/bin/node" --version 2>/dev/null || echo unknown)" >&2
  exit 1
fi
if ! command -v nginx >/dev/null 2>&1; then
  echo "[install] 未找到 nginx；请先安装 Nginx" >&2
  exit 1
fi

# 1. 独立、非登录系统用户：没有登录 shell，也不创建家目录。
if ! id -u "$APP_USER" >/dev/null 2>&1; then
  useradd --system --user-group --no-create-home --home-dir "$DATA_DIR" --shell /usr/sbin/nologin "$APP_USER"
  echo "[install] created system user $APP_USER (shell: /usr/sbin/nologin)"
else
  echo "[install] system user $APP_USER already exists"
fi

# 2. 目录分离（ADR-0005）：发布、数据、配置、备份互不覆盖；备份目录仅 root 可读写。
install -d -o root -g root -m 0755 "$APP_ROOT" "$APP_ROOT/releases"
install -d -o "$APP_USER" -g "$APP_GROUP" -m 0750 "$DATA_DIR"
install -d -o root -g root -m 0700 "$BACKUP_DIR"
install -d -o root -g "$APP_GROUP" -m 0750 "$ETC_DIR"
if [[ ! -f "$ETC_DIR/our-town.env" ]]; then
  install -o root -g "$APP_GROUP" -m 0640 "$REPO_DIR/deploy/ourtown.env.example" "$ETC_DIR/our-town.env"
  echo "[install] wrote $ETC_DIR/our-town.env"
fi

# 3. 发布管理命令：服务器只解包、显式迁移、原子切换链接与重启，不在主机上安装依赖或构建。
install -o root -g root -m 0755 "$RELEASE_SCRIPT_SRC" "$RELEASE_SCRIPT_DST"

# 4. systemd 单元：有限重启、资源上限、最小权限；先 enable，首次部署后再启动。
install -o root -g root -m 0644 "$REPO_DIR/deploy/systemd/our-town.service" /etc/systemd/system/our-town.service
systemctl daemon-reload
systemctl enable our-town.service

# 5. 独立 Nginx 站点：先备份整个 /etc/nginx，再只新增 our-town.conf；nginx -t 通过后才 reload。
BACKUP_FILE="$BACKUP_DIR/nginx-config-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
tar -czf "$BACKUP_FILE" -C /etc nginx
echo "[install] backed up nginx config to $BACKUP_FILE"

NGINX_AVAILABLE="/etc/nginx/sites-available/our-town.conf"
NGINX_ENABLED="/etc/nginx/sites-enabled/our-town.conf"
install -o root -g root -m 0644 "$REPO_DIR/deploy/nginx/our-town.conf" "$NGINX_AVAILABLE"
ln -sfn ../sites-available/our-town.conf "$NGINX_ENABLED"

if ! nginx -t; then
  # 只撤销本次新增的小镇站点文件；既有课程站点配置保持原样，不 reload。
  rm -f "$NGINX_ENABLED" "$NGINX_AVAILABLE"
  echo "[install] nginx -t 失败，已撤销 our-town 站点文件；请确认已有 town.lanlanyy.cn 的 TLS 证书" >&2
  exit 1
fi
systemctl reload nginx
echo "[install] nginx site enabled and reloaded"

echo "[install] 完成。下一步：把 CI 产物上传到主机后执行"
echo "          sudo ourtown-release deploy /path/to/our-town-<release>.tar.gz"
