import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveConfig } from '../src/config.js';
import { schemaMatchesCode } from '../src/db/messages.js';

test('开发环境默认使用仓库根 data 目录并只监听回环', () => {
  const config = resolveConfig({});
  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.port, 8787);
  assert.match(config.dataDir.replaceAll('\\', '/'), /\/data$/);
});

test('生产环境未显式指定 DATA_DIR 时拒绝启动', () => {
  assert.throws(() => resolveConfig({ NODE_ENV: 'production' }), /DATA_DIR/);
  const explicit = resolveConfig({ NODE_ENV: 'production', DATA_DIR: '/var/lib/our-town' });
  assert.ok(explicit.dataDir.replaceAll('\\', '/').endsWith('/var/lib/our-town'));
});

test('生产环境只允许监听回环地址，防止绕过 Nginx 直接暴露公网', () => {
  for (const host of ['0.0.0.0', '::', '192.168.1.10', 'town.lanlanyy.cn']) {
    assert.throws(
      () => resolveConfig({ NODE_ENV: 'production', DATA_DIR: '/var/lib/our-town', HOST: host }),
      /loopback/,
      `host ${host} should be rejected in production`,
    );
  }
  for (const host of ['127.0.0.1', '::1', 'localhost']) {
    const config = resolveConfig({
      NODE_ENV: 'production',
      DATA_DIR: '/var/lib/our-town',
      HOST: host,
    });
    assert.equal(config.host, host);
  }
});

test('结构版本判定：未迁移或版本不符都不算可用', () => {
  assert.equal(schemaMatchesCode({ schemaVersion: 0, expectedSchemaVersion: 1 }), false);
  assert.equal(schemaMatchesCode({ schemaVersion: 2, expectedSchemaVersion: 1 }), false);
  assert.equal(schemaMatchesCode({ schemaVersion: 1, expectedSchemaVersion: 1 }), true);
});
