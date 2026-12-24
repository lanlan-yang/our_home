import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  ActivateResponseSchema,
  ApiErrorSchema,
  MeResponseSchema,
  type ApiError,
  type AvatarSelection,
} from '@our-town/protocol';
import {
  ADMIN_ENTRY,
  CookieJar,
  MIGRATE_ENTRY,
  parseSetCookies,
  requestJson,
  runNode,
  startServer,
} from './harness.js';

/**
 * 登录与身份运行系统测试：管理员 CLI、真实 Fastify 进程、真实临时 SQLite 与真实 Cookie 协议。
 * 只断言外部可观察行为（CLI 输出、数据库摘要、HTTP 响应与 Set-Cookie），不 mock 内部模块。
 */

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/** 首次激活必须同时提交的默认分层化身选择。 */
const SAMPLE_AVATAR: AvatarSelection = {
  hairStyle: 'short',
  hairColor: 'brown',
  facialHair: 'clean',
  headwear: 'none',
  outfit: 'gardener',
  outfitColor: 'moss',
};

interface CreatedResident {
  accountId: string;
  residentId: string;
  code: string;
  canonicalCode: string;
  expiresAt: string;
}

async function migrate(dataDir: string): Promise<void> {
  const result = await runNode(MIGRATE_ENTRY, [], { ...process.env, DATA_DIR: dataDir });
  assert.equal(result.code, 0, result.stderr);
}

function parseCreatedResident(stdout: string): CreatedResident {
  const accountId = /\[admin\] account id: (\S+)/.exec(stdout)?.[1];
  const residentId = /\[admin\] resident id: (\S+)/.exec(stdout)?.[1];
  const code = /\[admin\] login code: (\S+)/.exec(stdout)?.[1];
  const expiresAt = /\[admin\] login code expires at: (\S+)/.exec(stdout)?.[1];
  assert.ok(accountId, `missing account id in: ${stdout}`);
  assert.ok(residentId, `missing resident id in: ${stdout}`);
  assert.ok(code, `missing login code in: ${stdout}`);
  assert.ok(expiresAt, `missing login code expiry in: ${stdout}`);
  return {
    accountId,
    residentId,
    code,
    canonicalCode: code.replaceAll('-', ''),
    expiresAt,
  };
}

async function createResident(dataDir: string): Promise<CreatedResident> {
  const result = await runNode(ADMIN_ENTRY, ['create-resident'], {
    ...process.env,
    DATA_DIR: dataDir,
  });
  assert.equal(result.code, 0, result.stderr);
  return parseCreatedResident(result.stdout);
}

async function regenerateCode(dataDir: string, residentId: string): Promise<CreatedResident> {
  const result = await runNode(ADMIN_ENTRY, ['regenerate-code', residentId], {
    ...process.env,
    DATA_DIR: dataDir,
  });
  assert.equal(result.code, 0, result.stderr);
  const code = /\[admin\] login code: (\S+)/.exec(result.stdout)?.[1];
  const expiresAt = /\[admin\] login code expires at: (\S+)/.exec(result.stdout)?.[1];
  assert.ok(code, `missing login code in: ${result.stdout}`);
  assert.ok(expiresAt, `missing login code expiry in: ${result.stdout}`);
  return {
    accountId: '',
    residentId,
    code,
    canonicalCode: code.replaceAll('-', ''),
    expiresAt,
  };
}

test('管理员创建镇民与登录码：朋友激活设昵称后，刷新与服务重启都保持身份', async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'our-town-auth-'));
  const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: dataDir };

  try {
    await migrate(dataDir);
    const created = await createResident(dataDir);

    await t.test('登录码创建时只显示一次，数据库只保存摘要，且 7 天有效', () => {
      const lifetime = Date.parse(created.expiresAt) - Date.now();
      assert.ok(lifetime > SEVEN_DAYS_MS - 60_000, `code lifetime too short: ${lifetime}`);
      assert.ok(lifetime <= SEVEN_DAYS_MS, `code lifetime too long: ${lifetime}`);
      assert.equal(created.canonicalCode.length, 32);

      const db = new DatabaseSync(join(dataDir, 'town.sqlite3'));
      try {
        const rows = db.prepare('SELECT code_hash AS codeHash FROM login_codes').all() as Array<{
          codeHash: string;
        }>;
        assert.equal(rows.length, 1);
        const digest = rows[0]!.codeHash;
        assert.match(digest, /^[0-9a-f]{64}$/);
        assert.ok(!digest.includes(created.canonicalCode));
        assert.notEqual(digest, created.canonicalCode);
        assert.notEqual(digest, created.code);

        const residentRow = db
          .prepare('SELECT nickname FROM residents WHERE id = ?')
          .get(created.residentId) as { nickname: string | null } | undefined;
        assert.ok(residentRow);
        assert.equal(residentRow.nickname, null);
      } finally {
        db.close();
      }
    });

    const server = await startServer(dataDir);
    // 与浏览器一样：整段流程共用一个 Cookie 罐，模拟页面刷新时自动携带 Cookie。
    const jar = new CookieJar();
    try {
      const activateUrl = `${server.url}/api/v1/auth/activate`;

      await t.test('只提交登录码不会激活，空白昵称被拒绝且不消耗登录码', async () => {
        const needNickname = await requestJson(activateUrl, { body: { code: created.code } });
        assert.equal(needNickname.status, 400);
        assert.equal(ApiErrorSchema.parse(needNickname.body).error, 'nickname_required');
        assert.equal(parseSetCookies(needNickname.headers).length, 0);

        const blank = await requestJson(activateUrl, {
          body: { code: created.code, nickname: '   ' },
        });
        assert.equal(blank.status, 400);
        assert.equal(ApiErrorSchema.parse(blank.body).error, 'nickname_invalid');
        assert.equal(parseSetCookies(blank.headers).length, 0);
      });

      await t.test('首次激活必须同时完成化身选择，缺选择或未知目录项都不消耗登录码', async () => {
        const missingAvatar = await requestJson(activateUrl, {
          body: { code: created.code, nickname: '小溪' },
        });
        assert.equal(missingAvatar.status, 400);
        assert.equal(ApiErrorSchema.parse(missingAvatar.body).error, 'avatar_required');
        assert.equal(parseSetCookies(missingAvatar.headers).length, 0);

        const unknownOption = await requestJson(activateUrl, {
          body: {
            code: created.code,
            nickname: '小溪',
            avatar: { ...SAMPLE_AVATAR, hairStyle: 'mohawk' },
          },
        });
        assert.equal(unknownOption.status, 400);
        assert.equal(ApiErrorSchema.parse(unknownOption.body).error, 'avatar_invalid');
        assert.equal(parseSetCookies(unknownOption.headers).length, 0);

        const extraField = await requestJson(activateUrl, {
          body: {
            code: created.code,
            nickname: '小溪',
            avatar: { ...SAMPLE_AVATAR, speed: 999 },
          },
        });
        assert.equal(extraField.status, 400);
        assert.equal(ApiErrorSchema.parse(extraField.body).error, 'avatar_invalid');
        assert.equal(parseSetCookies(extraField.headers).length, 0);
      });

      await t.test('首次激活设置昵称并经同源安全 Cookie 发放双令牌', async () => {
        const activated = await requestJson(activateUrl, {
          body: { code: created.code, nickname: '  小溪  ', avatar: SAMPLE_AVATAR },
          jar,
          // 浏览器同源请求会带 Origin，其 Host 与请求 Host 一致。
          headers: { origin: server.url },
        });
        assert.equal(activated.status, 200);
        const body = ActivateResponseSchema.parse(activated.body);
        assert.equal(body.resident.id, created.residentId);
        assert.equal(body.resident.nickname, '小溪');
        assert.deepEqual(body.resident.avatar, SAMPLE_AVATAR);
        assert.equal(activated.headers.get('cache-control'), 'no-store');

        const cookies = jar.store(activated.headers);
        assert.deepEqual(
          cookies.map((cookie) => cookie.name).sort(),
          ['ourtown_access', 'ourtown_refresh'],
        );
        const access = jar.get('ourtown_access');
        const refresh = jar.get('ourtown_refresh');
        assert.ok(access && refresh);
        // 两枚令牌都必须 HttpOnly + Secure + SameSite=Lax，前端脚本不能读取。
        for (const cookie of [access, refresh]) {
          assert.equal(cookie.attributes.get('httponly'), true);
          assert.equal(cookie.attributes.get('secure'), true);
          assert.equal(cookie.attributes.get('samesite'), 'Lax');
          assert.ok(!cookie.value.includes(created.canonicalCode));
        }
        assert.equal(access.attributes.get('path'), '/');
        assert.equal(access.attributes.get('max-age'), String(7 * 24 * 60 * 60));
        // 刷新 Cookie 限定到刷新接口路径，不会随普通 API 请求发送。
        assert.equal(refresh.attributes.get('path'), '/api/v1/auth/refresh');
        assert.equal(refresh.attributes.get('max-age'), String(30 * 24 * 60 * 60));
        assert.equal(jar.headerFor('/api/v1/me'), `ourtown_access=${access.value}`);
      });

      await t.test('身份查询需要有效会话，并能返回当前镇民', async () => {
        const meUrl = `${server.url}/api/v1/me`;
        const anonymous = await requestJson(meUrl);
        assert.equal(anonymous.status, 401);
        assert.equal(ApiErrorSchema.parse(anonymous.body).error, 'unauthorized');

        const me = await requestJson(meUrl, { jar });
        assert.equal(me.status, 200);
        assert.equal(me.headers.get('cache-control'), 'no-store');
        const meBody = MeResponseSchema.parse(me.body);
        assert.equal(meBody.resident.id, created.residentId);
        assert.equal(meBody.resident.nickname, '小溪');
        assert.deepEqual(meBody.resident.avatar, SAMPLE_AVATAR);
      });

      await t.test('已使用与非法登录码得到同一个错误，且不泄露账号是否存在', async () => {
        const reused = await requestJson(activateUrl, {
          body: { code: created.code, nickname: '小溪', avatar: SAMPLE_AVATAR },
        });
        const bogus = await requestJson(activateUrl, {
          body: { code: 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH' },
        });
        assert.equal(reused.status, 401);
        assert.equal(bogus.status, 401);
        assert.deepEqual(ApiErrorSchema.parse(reused.body), ApiErrorSchema.parse(bogus.body));
        assert.equal((reused.body as ApiError).error, 'invalid_code');
        assert.equal((reused.body as ApiError).message, (bogus.body as ApiError).message);
      });

      await t.test('不存在公开注册入口', async () => {
        const registerUrl = `${server.url}/api/v1/auth/register`;
        const create = await requestJson(registerUrl, { body: { nickname: '新来的人' } });
        assert.equal(create.status, 404);
        const read = await requestJson(registerUrl);
        assert.equal(read.status, 404);
      });

      await t.test('格式错误的激活请求得到可理解的错误', async () => {
        const wrongShape = await requestJson(activateUrl, { body: { code: 42 } });
        assert.equal(wrongShape.status, 400);
        const wrongShapeError = ApiErrorSchema.parse(wrongShape.body);
        assert.equal(wrongShapeError.error, 'invalid_request');
        assert.ok(wrongShapeError.message.length > 0);

        const malformed = await fetch(activateUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{not-json',
        });
        assert.equal(malformed.status, 400);
        const malformedError = ApiErrorSchema.parse(await malformed.json());
        assert.equal(malformedError.error, 'invalid_request');
        assert.ok(malformedError.message.length > 0);
      });

      await t.test('非安全方法校验同源 Origin 与 JSON Content-Type', async () => {
        const probeCode = 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH';
        const crossOrigin = await fetch(activateUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'http://evil.example' },
          body: JSON.stringify({ code: probeCode }),
        });
        assert.equal(crossOrigin.status, 403);
        assert.equal(ApiErrorSchema.parse(await crossOrigin.json()).error, 'forbidden');

        const wrongContentType = await fetch(activateUrl, {
          method: 'POST',
          headers: { 'content-type': 'text/plain' },
          body: JSON.stringify({ code: probeCode }),
        });
        assert.equal(wrongContentType.status, 415);
        const wrongTypeError = ApiErrorSchema.parse(await wrongContentType.json());
        assert.equal(wrongTypeError.error, 'invalid_request');
        assert.match(wrongTypeError.message, /application\/json/);
      });
    } finally {
      await server.stop();
    }

    await t.test('刷新页面与服务重启后仍以同一身份可见', async () => {
      const restarted = await startServer(dataDir);
      try {
        // 用同一 Cookie 罐请求身份，等价于浏览器刷新页面/服务重启后重新加载。
        const meAfterRestart = await requestJson(`${restarted.url}/api/v1/me`, { jar });
        assert.equal(meAfterRestart.status, 200);
        const body = MeResponseSchema.parse(meAfterRestart.body);
        assert.equal(body.resident.id, created.residentId);
        assert.equal(body.resident.nickname, '小溪');
      } finally {
        await restarted.stop();
      }
    });
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('首次激活要求当前唯一昵称：空白、过长与重复都被拒绝，且不消耗登录码', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'our-town-nickname-'));
  try {
    await migrate(dataDir);
    const first = await createResident(dataDir);
    const second = await createResident(dataDir);
    const server = await startServer(dataDir);
    try {
      const activateUrl = `${server.url}/api/v1/auth/activate`;

      const firstActivated = await requestJson(activateUrl, {
        body: { code: first.code, nickname: '小溪', avatar: SAMPLE_AVATAR },
      });
      assert.equal(firstActivated.status, 200);
      assert.equal(ActivateResponseSchema.parse(firstActivated.body).resident.nickname, '小溪');

      const blank = await requestJson(activateUrl, {
        body: { code: second.code, nickname: ' \t ' },
      });
      assert.equal(blank.status, 400);
      assert.equal(ApiErrorSchema.parse(blank.body).error, 'nickname_invalid');

      const tooLong = await requestJson(activateUrl, {
        body: { code: second.code, nickname: '一'.repeat(21) },
      });
      assert.equal(tooLong.status, 400);
      assert.equal(ApiErrorSchema.parse(tooLong.body).error, 'nickname_invalid');

      const zeroWidthOnly = await requestJson(activateUrl, {
        body: { code: second.code, nickname: '\u200B\u200B' },
      });
      assert.equal(zeroWidthOnly.status, 400);
      assert.equal(ApiErrorSchema.parse(zeroWidthOnly.body).error, 'nickname_invalid');

      const duplicate = await requestJson(activateUrl, {
        body: { code: second.code, nickname: '小溪' },
      });
      assert.equal(duplicate.status, 409);
      assert.equal(ApiErrorSchema.parse(duplicate.body).error, 'nickname_taken');

      const secondJar = new CookieJar();
      const secondActivated = await requestJson(activateUrl, {
        body: { code: second.code, nickname: '小树', avatar: SAMPLE_AVATAR },
        jar: secondJar,
      });
      assert.equal(secondActivated.status, 200);
      assert.equal(ActivateResponseSchema.parse(secondActivated.body).resident.id, second.residentId);
      assert.equal(ActivateResponseSchema.parse(secondActivated.body).resident.nickname, '小树');
      assert.deepEqual(ActivateResponseSchema.parse(secondActivated.body).resident.avatar, SAMPLE_AVATAR);

      const me = await requestJson(`${server.url}/api/v1/me`, { jar: secondJar });
      assert.equal(MeResponseSchema.parse(me.body).resident.nickname, '小树');
    } finally {
      await server.stop();
    }
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('管理员可重新生成登录码：旧码立即失效，新码只能激活一次', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'our-town-regenerate-'));
  try {
    await migrate(dataDir);
    const created = await createResident(dataDir);
    const regenerated = await regenerateCode(dataDir, created.residentId);
    assert.notEqual(regenerated.canonicalCode, created.canonicalCode);
    const lifetime = Date.parse(regenerated.expiresAt) - Date.now();
    assert.ok(lifetime > SEVEN_DAYS_MS - 60_000 && lifetime <= SEVEN_DAYS_MS);

    const server = await startServer(dataDir);
    try {
      const activateUrl = `${server.url}/api/v1/auth/activate`;
      const withOldCode = await requestJson(activateUrl, {
        body: { code: created.code, nickname: '小溪' },
      });
      assert.equal(withOldCode.status, 401);
      assert.equal(ApiErrorSchema.parse(withOldCode.body).error, 'invalid_code');

      const withNewCode = await requestJson(activateUrl, {
        body: { code: regenerated.code, nickname: '小溪', avatar: SAMPLE_AVATAR },
      });
      assert.equal(withNewCode.status, 200);
      assert.equal(ActivateResponseSchema.parse(withNewCode.body).resident.id, created.residentId);

      const reusedNewCode = await requestJson(activateUrl, {
        body: { code: regenerated.code, nickname: '小溪' },
      });
      assert.equal(reusedNewCode.status, 401);
      assert.equal(ApiErrorSchema.parse(reusedNewCode.body).error, 'invalid_code');
    } finally {
      await server.stop();
    }

    const missing = await runNode(
      ADMIN_ENTRY,
      ['regenerate-code', '00000000-0000-4000-8000-000000000000'],
      { ...process.env, DATA_DIR: dataDir },
    );
    assert.equal(missing.code, 1);
    assert.match(missing.stderr, /resident not found/);
    assert.doesNotMatch(missing.stderr, /\n\s+at /);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('过期登录码与非法登录码统一报错，连续失败会触发限速', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'our-town-rate-limit-'));
  try {
    await migrate(dataDir);
    const created = await createResident(dataDir);
    const db = new DatabaseSync(join(dataDir, 'town.sqlite3'));
    try {
      db.prepare('UPDATE login_codes SET expires_at = ?').run(
        new Date(Date.now() - 60_000).toISOString(),
      );
    } finally {
      db.close();
    }

    const server = await startServer(dataDir);
    try {
      const activateUrl = `${server.url}/api/v1/auth/activate`;
      const expired = await requestJson(activateUrl, {
        body: { code: created.code, nickname: '小溪', avatar: SAMPLE_AVATAR },
      });
      const bogus = await requestJson(activateUrl, {
        body: { code: 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH' },
      });
      assert.equal(expired.status, 401);
      assert.equal(bogus.status, 401);
      assert.deepEqual(ApiErrorSchema.parse(expired.body), ApiErrorSchema.parse(bogus.body));

      // 已记录 2 次失败；再失败 8 次达到 10 次上限。
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const failed = await requestJson(activateUrl, {
          body: { code: `AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HH${String(attempt).padStart(2, '0')}` },
        });
        assert.equal(failed.status, 401);
        assert.equal(ApiErrorSchema.parse(failed.body).error, 'invalid_code');
      }

      const blocked = await requestJson(activateUrl, {
        body: { code: created.code, nickname: '小溪', avatar: SAMPLE_AVATAR },
      });
      assert.equal(blocked.status, 429);
      const blockedError = ApiErrorSchema.parse(blocked.body);
      assert.equal(blockedError.error, 'rate_limited');
      assert.ok(blockedError.message.length > 0);
      const retryAfter = blocked.headers.get('retry-after');
      assert.ok(retryAfter !== null && Number.parseInt(retryAfter, 10) > 0);
    } finally {
      await server.stop();
    }
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('未迁移的数据目录拒绝管理 CLI 操作', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'our-town-admin-unmigrated-'));
  try {
    const result = await runNode(ADMIN_ENTRY, ['create-resident'], {
      ...process.env,
      DATA_DIR: dataDir,
    });
    assert.equal(result.code, 1);
    assert.match(result.stderr, /npm run db:migrate/);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
