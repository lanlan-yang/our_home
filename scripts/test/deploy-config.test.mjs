import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

/** 主机配置静态验收：systemd 单元、环境变量示例、独立 Nginx 站点、安装脚本与 CI 作业。 */

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (relativePath) => readFileSync(join(REPO_ROOT, relativePath), 'utf8');

test('systemd 单元：独立非登录用户、只监听回环、有限重启与资源约束', () => {
  const unit = read('deploy/systemd/our-town.service');
  // 独立服务用户（无登录 shell 由安装脚本的 useradd 保证）。
  assert.match(unit, /^User=ourtown$/m);
  assert.match(unit, /^Group=ourtown$/m);
  assert.match(unit, /^WorkingDirectory=\/opt\/our-town\/current$/m);
  assert.match(unit, /^EnvironmentFile=\/etc\/our-town\/our-town\.env$/m);
  assert.match(
    unit,
    /^ExecStart=\/usr\/bin\/node .*--experimental-sqlite .*\/packages\/server\/dist\/index\.js$/m,
  );
  assert.doesNotMatch(unit, /^User=root$/m);
  assert.doesNotMatch(unit, /0\.0\.0\.0/);

  // 有限重启：失败后重试，但受 StartLimitBurst / StartLimitIntervalSec 限制。
  assert.match(unit, /^Restart=on-failure$/m);
  assert.match(unit, /^StartLimitIntervalSec=\d+$/m);
  assert.match(unit, /^StartLimitBurst=\d+$/m);

  // 资源约束满足 4C4G 共享主机预算。
  assert.match(unit, /^MemoryMax=\d+M$/m);
  assert.match(unit, /^CPUQuota=\d+%$/m);
  assert.match(unit, /^TasksMax=\d+$/m);

  // 最小权限沙箱：只读系统盘，仅数据目录可写。
  assert.match(unit, /^ProtectSystem=strict$/m);
  assert.match(unit, /^ReadWritePaths=\/var\/lib\/our-town$/m);
  assert.match(unit, /^NoNewPrivileges=true$/m);
  assert.match(unit, /^PrivateTmp=true$/m);

  // 日志交给 journald。
  assert.match(unit, /^StandardOutput=journal$/m);
  assert.match(unit, /^StandardError=journal$/m);
});

test('生产环境变量示例：独立数据目录与回环监听', () => {
  const env = read('deploy/ourtown.env.example');
  assert.match(env, /^NODE_ENV=production$/m);
  assert.match(env, /^DATA_DIR=\/var\/lib\/our-town$/m);
  assert.match(env, /^HOST=127\.0\.0\.1$/m);
  assert.match(env, /^PORT=8787$/m);
});

test('独立 Nginx 站点：代理 HTTP 与 WebSocket、静态缓存、安全头且不触碰课程站点', () => {
  const conf = read('deploy/nginx/our-town.conf');
  assert.match(conf, /server_name town\.lanlanyy\.cn;/);
  assert.match(conf, /listen 443 ssl http2;/);

  // HTTP 与 WebSocket 代理到只监听回环的 Node 进程。
  assert.match(conf, /map \$http_upgrade \$ourtown_connection_upgrade/);
  assert.match(conf, /proxy_pass http:\/\/127\.0\.0\.1:8787;/);
  assert.match(conf, /proxy_set_header Upgrade \$http_upgrade;/);
  assert.match(conf, /proxy_set_header Connection \$ourtown_connection_upgrade;/);
  assert.match(conf, /proxy_set_header Host \$host;/);
  assert.match(conf, /location \/api\//);
  assert.match(conf, /location \/ws/);
  assert.match(conf, /location = \/healthz/);

  // 静态资源来自 current 链接指向的发布目录；哈希资源长期缓存、入口不缓存。
  assert.match(conf, /root \/opt\/our-town\/current\/packages\/web\/dist;/);
  assert.match(conf, /location \/assets\//);
  // 静态缓存头不带 always：404 等错误响应不能被长期缓存。
  assert.ok(conf.includes('add_header Cache-Control "public, max-age=31536000, immutable";'));
  assert.match(conf, /Cache-Control "no-cache, must-revalidate"/);

  // 安全头齐全（含自带 add_header 的静态缓存 location）。
  for (const header of [
    'X-Content-Type-Options',
    'X-Frame-Options',
    'Referrer-Policy',
    'Permissions-Policy',
    'Content-Security-Policy',
    'Strict-Transport-Security',
  ]) {
    assert.ok(conf.includes(`add_header ${header} `), `missing security header: ${header}`);
  }

  // 独立站点文件：不引用课程站点的配置文件。
  assert.ok(!conf.includes('ai-course-v2.conf'));
});

test('主机安装脚本：无登录系统用户、先备份测试再 reload、不改既有站点', () => {
  const script = read('deploy/install-host.sh');
  assert.match(script, /useradd --system .*--shell \/usr\/sbin\/nologin/);
  assert.match(script, /APP_ROOT="\/opt\/our-town"/);
  assert.match(script, /\$APP_ROOT\/releases/);
  assert.match(script, /install -d -o root -g root -m 0700 "\$BACKUP_DIR"/);
  assert.match(script, /\/usr\/local\/bin\/ourtown-release/);
  // 先备份整个 /etc/nginx，再新增独立站点，nginx -t 通过后仅 reload。
  assert.match(script, /nginx-config-.*\.tar\.gz/);
  assert.match(script, /tar -czf "\$BACKUP_FILE" -C \/etc nginx/);
  assert.match(script, /nginx -t/);
  assert.match(script, /systemctl reload nginx/);
  assert.doesNotMatch(script, /systemctl restart nginx/);
  assert.match(script, /sites-available\/our-town\.conf/);
  assert.match(script, /sites-enabled\/our-town\.conf/);
  // 不在安装阶段启动服务，等首次发布。
  assert.doesNotMatch(script, /systemctl (?:enable|start) --now/);
});

test('CI 生成不可变发布包并在隔离环境演示发布、健康检查与回滚', () => {
  const ci = read('.github/workflows/ci.yml');
  assert.match(ci, /scripts\/package-release\.mjs/);
  assert.match(ci, /actions\/upload-artifact/);
  assert.match(ci, /actions\/download-artifact/);
  assert.match(ci, /scripts\/demo-isolated\.mjs/);
  assert.match(ci, /scripts\/check-nginx-config\.sh/);
});
