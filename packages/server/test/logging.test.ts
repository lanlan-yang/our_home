import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { formatError, redactText, redactValue } from '../src/logging.js';
import {
  ADMIN_ENTRY,
  CookieJar,
  MIGRATE_ENTRY,
  requestJson,
  runNode,
  startServer,
} from './harness.js';

/**
 * 日志脱敏验收：既检查脱敏函数，也从真实服务进程捕获 stdout/stderr，
 * 确认令牌、登录码、Cookie、正文与请求体都不会出现在日志里。
 */

test('日志脱敏：自由文本与结构化字段都会擦除令牌、登录码、Cookie 与正文', () => {
  const codeDisplay = 'ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ23-4567';
  const canonical = codeDisplay.replaceAll('-', '');
  const token = 'eyJhbGciOiJIUzI1NiJ9-secret-token-value';
  const raw = [
    `Cookie: ourtown_access=${token}; theme=dark`,
    `Authorization: Bearer ${token}`,
    `login code ${codeDisplay} and canonical ${canonical}`,
  ].join('\n');

  const cleaned = redactText(raw);
  for (const secret of [token, codeDisplay, canonical]) {
    assert.ok(!cleaned.includes(secret), `redactText leaked: ${secret}`);
  }
  assert.ok(!cleaned.includes('\n'));
  assert.match(cleaned, /\[REDACTED\]/);

  const record = redactValue({
    method: 'POST',
    path: '/api/v1/auth/activate',
    statusCode: 200,
    headers: { cookie: `ourtown_access=${token}` },
    body: { code: codeDisplay, nickname: '小溪' },
    nested: { accessToken: token, ok: true },
  });
  assert.deepEqual(record, {
    method: 'POST',
    path: '/api/v1/auth/activate',
    statusCode: 200,
    headers: '[REDACTED]',
    body: '[REDACTED]',
    nested: { accessToken: '[REDACTED]', ok: true },
  });

  const formatted = formatError(
    new Error(`boom Cookie: ourtown_access=${token} code ${codeDisplay}\nsecond line`),
  );
  for (const secret of [token, codeDisplay]) {
    assert.ok(!formatted.includes(secret), `formatError leaked: ${secret}`);
  }
  assert.ok(!formatted.includes('\n'));
});

test('真实服务访问日志只记录最小事实，不记录登录码、令牌、Cookie、正文或请求体', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'our-town-logging-'));
  const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: dataDir };
  try {
    const migrated = await runNode(MIGRATE_ENTRY, [], env);
    assert.equal(migrated.code, 0, migrated.stderr);
    const created = await runNode(ADMIN_ENTRY, ['create-resident'], env);
    assert.equal(created.code, 0, created.stderr);
    const code = /\[admin\] login code: (\S+)/.exec(created.stdout)?.[1];
    assert.ok(code, `missing login code in: ${created.stdout}`);
    const canonicalCode = code.replaceAll('-', '');
    const nickname = '秘密昵称';

    const server = await startServer(dataDir);
    let accessToken = '';
    let refreshToken = '';
    try {
      const jar = new CookieJar();
      const activate = await requestJson(`${server.url}/api/v1/auth/activate`, {
        body: { code, nickname },
        jar,
      });
      assert.equal(activate.status, 200);
      accessToken = jar.get('ourtown_access')?.value ?? '';
      refreshToken = jar.get('ourtown_refresh')?.value ?? '';
      assert.ok(accessToken.length > 20);
      assert.ok(refreshToken.length > 20);

      const me = await requestJson(`${server.url}/api/v1/me`, { jar });
      assert.equal(me.status, 200);

      // 故意把令牌和登录码放进查询串，确认日志只保留去查询串后的路径。
      const town = await fetch(
        `${server.url}/api/v1/town?token=${encodeURIComponent(accessToken)}&code=${encodeURIComponent(code)}`,
      );
      assert.equal(town.status, 200);
    } finally {
      await server.stop();
    }

    const logs = server.logs();
    const combined = `${logs.stdout}\n${logs.stderr}`;
    assert.match(combined, /\[access\] POST \/api\/v1\/auth\/activate 200 \d+ms/);
    assert.match(combined, /\[access\] GET \/api\/v1\/me 200 \d+ms/);
    assert.match(combined, /\[access\] GET \/api\/v1\/town 200 \d+ms/);

    for (const secret of [code, canonicalCode, accessToken, refreshToken, nickname]) {
      assert.ok(!combined.includes(secret), `server logs leaked secret: ${secret}`);
    }
    assert.ok(!combined.includes('ourtown_access='));
    assert.ok(!combined.includes('ourtown_refresh='));
    assert.ok(!combined.includes('token='));
    assert.ok(!combined.includes('"code"'));
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
