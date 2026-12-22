#!/usr/bin/env bash
# 在临时 Nginx 前缀里验证独立站点配置语法：不触碰 /etc/nginx，也不需要真实证书或正在运行的服务端。
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if ! command -v nginx >/dev/null 2>&1; then
  echo "[nginx-check] nginx is required (Ubuntu: apt-get install nginx)" >&2
  exit 1
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
mkdir -p "$TMP_DIR"/{certs,logs,client_body,proxy,fastcgi,uwsgi,scgi}

# 生成一次性自签证书，仅用于让 nginx -t 能加载 ssl_certificate 指令。
openssl req -x509 -nodes -newkey rsa:2048 -days 1 \
  -subj "/CN=town.lanlanyy.cn" \
  -keyout "$TMP_DIR/certs/privkey.pem" \
  -out "$TMP_DIR/certs/fullchain.pem" >/dev/null 2>&1

# CI 以普通用户运行，无法绑定 80/443；只在临时副本里改用高位端口做语法校验，仓库里的正式配置不动。
sed \
  -e "s#/etc/letsencrypt/live/town.lanlanyy.cn#$TMP_DIR/certs#g" \
  -e "s#/opt/our-town/current#$TMP_DIR/current#g" \
  -e 's/listen 80;/listen 18080;/g' \
  -e 's/listen \[::\]:80;/listen [::]:18080;/g' \
  -e 's/listen 443 ssl http2;/listen 18443 ssl http2;/g' \
  -e 's/listen \[::\]:443 ssl http2;/listen [::]:18443 ssl http2;/g' \
  "$REPO_DIR/deploy/nginx/our-town.conf" > "$TMP_DIR/our-town.conf"

cat > "$TMP_DIR/nginx.conf" <<EOF
pid $TMP_DIR/nginx.pid;
error_log $TMP_DIR/logs/error.log warn;
events {}
http {
    include /etc/nginx/mime.types;
    access_log off;
    client_body_temp_path $TMP_DIR/client_body;
    proxy_temp_path $TMP_DIR/proxy;
    fastcgi_temp_path $TMP_DIR/fastcgi;
    uwsgi_temp_path $TMP_DIR/uwsgi;
    scgi_temp_path $TMP_DIR/scgi;
    include $TMP_DIR/our-town.conf;
}
EOF

nginx -t -p "$TMP_DIR" -c "$TMP_DIR/nginx.conf"
echo "[nginx-check] our-town.conf syntax ok"
