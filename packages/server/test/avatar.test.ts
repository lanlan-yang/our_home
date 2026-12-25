import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  ApiErrorSchema,
  BAKED_CHARACTER_IDS,
  BakedCharacterIdSchema,
  DEFAULT_BAKED_CHARACTER_ID,
  MeResponseSchema,
  type BakedCharacterId,
} from '@our-town/protocol';
import {
  ADMIN_ENTRY,
  CookieJar,
  MIGRATE_ENTRY,
  requestJson,
  runNode,
  startServer,
} from './harness.js';

/** 默认骨架化身 id：与目录默认值一致。 */
const DEFAULT_AVATAR: BakedCharacterId = DEFAULT_BAKED_CHARACTER_ID;

/** 第二套用于验证更新与持久化的骨架化身 id。 */
const UPDATED_AVATAR: BakedCharacterId = 'lowpoly-baker-01';

/** 已退役的旧六项分层化身对象，协议与服务端必须拒绝。 */
const LEGACY_LAYERED_AVATAR = {
  hairStyle: 'short',
  hairColor: 'brown',
  facialHair: 'clean',
  headwear: 'none',
  outfit: 'gardener',
  outfitColor: 'moss',
};

/** 已被删除的六项分层外观列名。 */
const RETIRED_AVATAR_COLUMNS = [
  'avatar_hair_style',
  'avatar_hair_color',
  'avatar_facial_hair',
  'avatar_headwear',
  'avatar_outfit',
  'avatar_outfit_color',
];

function residentColumnNames(db: DatabaseSync): string[] {
  const columns = db.prepare('PRAGMA table_info(residents)').all() as Array<{ name: string }>;
  return columns.map((column) => column.name);
}

test('协议：骨架化身选择只接受目录内 5 个角色 id，拒绝未知 id 与旧分层对象', () => {
  assert.deepEqual([...BAKED_CHARACTER_IDS], [
    'lowpoly-gardener-01',
    'lowpoly-hiker-01',
    'lowpoly-fisher-01',
    'lowpoly-painter-01',
    'lowpoly-baker-01',
  ]);
  for (const id of BAKED_CHARACTER_IDS) {
    assert.equal(BakedCharacterIdSchema.parse(id), id);
  }

  const invalid: unknown[] = [
    null,
    undefined,
    '',
    [],
    42,
    'ghost-01',
    'lowpoly-gardener-02',
    LEGACY_LAYERED_AVATAR,
    { id: DEFAULT_AVATAR },
    { characterId: DEFAULT_AVATAR },
    { characterId: DEFAULT_AVATAR, speed: 999 },
    { characterId: DEFAULT_AVATAR, radius: 20 },
    { characterId: DEFAULT_AVATAR, abilities: ['fly'] },
  ];
  for (const candidate of invalid) {
    assert.equal(
      BakedCharacterIdSchema.safeParse(candidate).success,
      false,
      `应拒绝非法化身选择 ${JSON.stringify(candidate)}`,
    );
  }
});

test('服务端：首次激活必须选骨架化身，“我的形象”持久保存并拒绝非法输入', async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'our-town-avatar-'));
  const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: dataDir };
  try {
    await runNode(MIGRATE_ENTRY, [], env);
    const createdResult = await runNode(ADMIN_ENTRY, ['create-resident'], env);
    assert.equal(createdResult.code, 0, createdResult.stderr);
    const residentId = /\[admin\] resident id: (\S+)/.exec(createdResult.stdout)?.[1];
    const code = /\[admin\] login code: (\S+)/.exec(createdResult.stdout)?.[1];
    assert.ok(residentId, `missing resident id in: ${createdResult.stdout}`);
    assert.ok(code, `missing login code in: ${createdResult.stdout}`);

    const server = await startServer(dataDir);
    const jar = new CookieJar();
    try {
      const activateUrl = `${server.url}/api/v1/auth/activate`;

      await t.test('首次激活缺昵称、缺化身、未知 id、旧分层对象或夹带额外字段都被拒绝且不消耗登录码', async () => {
        const needNickname = await requestJson(activateUrl, { body: { code } });
        assert.equal(needNickname.status, 400);
        assert.equal(ApiErrorSchema.parse(needNickname.body).error, 'nickname_required');

        const needAvatar = await requestJson(activateUrl, {
          body: { code, nickname: '阿满' },
        });
        assert.equal(needAvatar.status, 400);
        assert.equal(ApiErrorSchema.parse(needAvatar.body).error, 'avatar_required');

        for (const badAvatar of [
          'ghost-01',
          '',
          null,
          LEGACY_LAYERED_AVATAR,
          { characterId: DEFAULT_AVATAR, speed: 999 },
        ]) {
          const rejected = await requestJson(activateUrl, {
            body: { code, nickname: '阿满', avatar: badAvatar },
          });
          assert.equal(rejected.status, 400);
          assert.equal(ApiErrorSchema.parse(rejected.body).error, 'avatar_invalid');
        }

        // 顶层夹带速度/碰撞半径/能力等额外字段由 strict schema 拒绝。
        for (const extra of [{ speed: 999 }, { radius: 20 }, { abilities: ['fly'] }]) {
          const rejected = await requestJson(activateUrl, {
            body: { code, nickname: '阿满', avatar: DEFAULT_AVATAR, ...extra },
          });
          assert.equal(rejected.status, 400);
          assert.equal(ApiErrorSchema.parse(rejected.body).error, 'invalid_request');
        }
      });

      await t.test('首次激活只持久化单一 avatar_id 列，旧六项分层列已删除', async () => {
        const activated = await requestJson(activateUrl, {
          body: { code, nickname: '阿满', avatar: DEFAULT_AVATAR },
          jar,
        });
        assert.equal(activated.status, 200);
        const body = MeResponseSchema.parse(activated.body);
        assert.equal(body.resident.id, residentId);
        assert.equal(body.resident.nickname, '阿满');
        assert.equal(body.resident.avatar, DEFAULT_AVATAR);
        assert.deepEqual(Object.keys(body.resident).sort(), ['avatar', 'id', 'nickname']);

        const me = await requestJson(`${server.url}/api/v1/me`, { jar });
        assert.equal(me.status, 200);
        assert.equal(MeResponseSchema.parse(me.body).resident.avatar, DEFAULT_AVATAR);

        const db = new DatabaseSync(join(dataDir, 'town.sqlite3'));
        try {
          const columns = residentColumnNames(db);
          assert.ok(columns.includes('avatar_id'), `residents 应包含 avatar_id，实际 ${columns.join(', ')}`);
          for (const retired of RETIRED_AVATAR_COLUMNS) {
            assert.ok(!columns.includes(retired), `residents 不应再包含旧列 ${retired}`);
          }
          const row = db
            .prepare('SELECT avatar_id AS avatarId FROM residents WHERE id = ?')
            .get(residentId) as { avatarId: string | null } | undefined;
          assert.equal(row?.avatarId, DEFAULT_AVATAR);
        } finally {
          db.close();
        }
      });

      await t.test('“我的形象”可改选其他骨架化身，跨刷新与服务重启保持；非法更新不改库', async () => {
        const avatarUrl = `${server.url}/api/v1/me/avatar`;
        const updated = await requestJson(avatarUrl, {
          method: 'PUT',
          body: { avatar: UPDATED_AVATAR },
          jar,
        });
        assert.equal(updated.status, 200);
        assert.equal(MeResponseSchema.parse(updated.body).resident.avatar, UPDATED_AVATAR);

        for (const badAvatar of [
          'ghost-01',
          '',
          null,
          LEGACY_LAYERED_AVATAR,
          { characterId: UPDATED_AVATAR, speed: 999 },
        ]) {
          const rejected = await requestJson(avatarUrl, {
            method: 'PUT',
            body: { avatar: badAvatar },
            jar,
          });
          assert.equal(rejected.status, 400);
          assert.equal(ApiErrorSchema.parse(rejected.body).error, 'avatar_invalid');
        }

        const missingBody = await requestJson(avatarUrl, { method: 'PUT', body: {}, jar });
        assert.equal(missingBody.status, 400);
        assert.equal(ApiErrorSchema.parse(missingBody.body).error, 'avatar_invalid');

        for (const extra of [{ speed: 999 }, { radius: 20 }, { abilities: ['fly'] }]) {
          const rejected = await requestJson(avatarUrl, {
            method: 'PUT',
            body: { avatar: UPDATED_AVATAR, ...extra },
            jar,
          });
          assert.equal(rejected.status, 400);
          assert.equal(ApiErrorSchema.parse(rejected.body).error, 'avatar_invalid');
        }

        const anonymous = await requestJson(avatarUrl, {
          method: 'PUT',
          body: { avatar: DEFAULT_AVATAR },
        });
        assert.equal(anonymous.status, 401);
        assert.equal(ApiErrorSchema.parse(anonymous.body).error, 'unauthorized');

        const me = await requestJson(`${server.url}/api/v1/me`, { jar });
        assert.equal(me.status, 200);
        assert.equal(MeResponseSchema.parse(me.body).resident.avatar, UPDATED_AVATAR);
      });
    } finally {
      await server.stop();
    }

    await t.test('服务重启后仍记得镇民选择的骨架化身', async () => {
      const restarted = await startServer(dataDir);
      try {
        const me = await requestJson(`${restarted.url}/api/v1/me`, { jar });
        assert.equal(me.status, 200);
        assert.equal(MeResponseSchema.parse(me.body).resident.avatar, UPDATED_AVATAR);
      } finally {
        await restarted.stop();
      }
    });

    await t.test('已有昵称但未选骨架化身的老镇民重新激活时只需补选骨架化身', async () => {
      const db = new DatabaseSync(join(dataDir, 'town.sqlite3'));
      try {
        db.prepare('UPDATE residents SET avatar_id = NULL WHERE id = ?').run(residentId);
      } finally {
        db.close();
      }
      const regenerated = await runNode(ADMIN_ENTRY, ['regenerate-code', residentId!], env);
      assert.equal(regenerated.code, 0, regenerated.stderr);
      const newCode = /\[admin\] login code: (\S+)/.exec(regenerated.stdout)?.[1];
      assert.ok(newCode);

      const resumed = await startServer(dataDir);
      try {
        const activateUrl = `${resumed.url}/api/v1/auth/activate`;
        const needAvatar = await requestJson(activateUrl, { body: { code: newCode } });
        assert.equal(needAvatar.status, 400);
        assert.equal(ApiErrorSchema.parse(needAvatar.body).error, 'avatar_required');

        const freshJar = new CookieJar();
        const activated = await requestJson(activateUrl, {
          body: { code: newCode, avatar: DEFAULT_AVATAR },
          jar: freshJar,
        });
        assert.equal(activated.status, 200);
        const body = MeResponseSchema.parse(activated.body);
        assert.equal(body.resident.nickname, '阿满');
        assert.equal(body.resident.avatar, DEFAULT_AVATAR);
      } finally {
        await resumed.stop();
      }
    });
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('迁移 0006：schema 5 老镇民升级后旧六列删除、avatar_id 为 NULL、已有会话仍可读并可补选', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'our-town-migrate-0006-'));
  const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: dataDir };
  const residentId = '11111111-1111-4111-8111-111111111111';
  try {
    // 构造停在 schema 5、已用旧六项分层列激活并有登录码的老镇民数据库。
    const db = new DatabaseSync(join(dataDir, 'town.sqlite3'));
    try {
      for (const file of [
        '0001_town_skeleton.sql',
        '0002_accounts_and_sessions.sql',
        '0003_plots_on_map.sql',
        '0004_expand_map_plots.sql',
        '0005_avatar_selection.sql',
      ]) {
        db.exec(await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
      }
      db.exec(
        `CREATE TABLE schema_migrations (
           version INTEGER PRIMARY KEY,
           name TEXT NOT NULL,
           applied_at TEXT NOT NULL
         )`,
      );
      const now = '2026-12-24T00:00:00.000Z';
      const record = db.prepare(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
      );
      record.run(1, '0001_town_skeleton.sql', now);
      record.run(2, '0002_accounts_and_sessions.sql', now);
      record.run(3, '0003_plots_on_map.sql', now);
      record.run(4, '0004_expand_map_plots.sql', now);
      record.run(5, '0005_avatar_selection.sql', now);

      const accountId = '22222222-2222-4222-8222-222222222222';
      db.prepare('INSERT INTO accounts (id, created_at) VALUES (?, ?)').run(accountId, now);
      db.prepare(
        `INSERT INTO residents (
           id, account_id, nickname, created_at,
           avatar_hair_style, avatar_hair_color, avatar_facial_hair,
           avatar_headwear, avatar_outfit, avatar_outfit_color
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        residentId,
        accountId,
        '老镇民',
        now,
        'short',
        'brown',
        'clean',
        'none',
        'gardener',
        'moss',
      );
    } finally {
      db.close();
    }

    const migrated = await runNode(MIGRATE_ENTRY, [], env);
    assert.equal(migrated.code, 0, migrated.stderr);
    assert.match(migrated.stdout, /schema version: 6\b/);
    assert.match(migrated.stdout, /applied: 6\b/);

    const check = new DatabaseSync(join(dataDir, 'town.sqlite3'));
    try {
      const columns = residentColumnNames(check);
      assert.ok(columns.includes('avatar_id'));
      for (const retired of RETIRED_AVATAR_COLUMNS) {
        assert.ok(!columns.includes(retired), `迁移 0006 应删除旧列 ${retired}`);
      }
      const row = check
        .prepare('SELECT nickname, avatar_id AS avatarId FROM residents WHERE id = ?')
        .get(residentId) as { nickname: string; avatarId: string | null } | undefined;
      assert.equal(row?.nickname, '老镇民');
      assert.equal(row?.avatarId, null);
    } finally {
      check.close();
    }

    const regenerated = await runNode(ADMIN_ENTRY, ['regenerate-code', residentId], env);
    assert.equal(regenerated.code, 0, regenerated.stderr);
    const code = /\[admin\] login code: (\S+)/.exec(regenerated.stdout)?.[1];
    assert.ok(code);

    const server = await startServer(dataDir);
    try {
      // 迁移后 avatar_id 为 NULL 的老镇民重新激活时必须补选骨架化身。
      const needAvatar = await requestJson(`${server.url}/api/v1/auth/activate`, {
        body: { code },
      });
      assert.equal(needAvatar.status, 400);
      assert.equal(ApiErrorSchema.parse(needAvatar.body).error, 'avatar_required');

      const jar = new CookieJar();
      const activated = await requestJson(`${server.url}/api/v1/auth/activate`, {
        body: { code, avatar: 'lowpoly-fisher-01' },
        jar,
      });
      assert.equal(activated.status, 200);
      const body = MeResponseSchema.parse(activated.body);
      assert.equal(body.resident.nickname, '老镇民');
      assert.equal(body.resident.avatar, 'lowpoly-fisher-01');
    } finally {
      await server.stop();
    }

    // 也验证已有会话（未重新激活）读取 /api/v1/me 时返回 avatar: null，供前端强制补选后 PUT。
    const db2 = new DatabaseSync(join(dataDir, 'town.sqlite3'));
    try {
      db2.prepare('UPDATE residents SET avatar_id = NULL WHERE id = ?').run(residentId);
    } finally {
      db2.close();
    }
    const server2 = await startServer(dataDir);
    try {
      const regen2 = await runNode(ADMIN_ENTRY, ['regenerate-code', residentId], env);
      assert.equal(regen2.code, 0, regen2.stderr);
      const code2 = /\[admin\] login code: (\S+)/.exec(regen2.stdout)?.[1];
      assert.ok(code2);
      const jar2 = new CookieJar();
      // 先用有效化身激活拿到会话，再模拟迁移前已存在的会话 + avatar_id IS NULL。
      const act2 = await requestJson(`${server2.url}/api/v1/auth/activate`, {
        body: { code: code2, avatar: 'lowpoly-hiker-01' },
        jar: jar2,
      });
      assert.equal(act2.status, 200);
      const db3 = new DatabaseSync(join(dataDir, 'town.sqlite3'));
      try {
        db3.prepare('UPDATE residents SET avatar_id = NULL WHERE id = ?').run(residentId);
      } finally {
        db3.close();
      }
      const meNull = await requestJson(`${server2.url}/api/v1/me`, { jar: jar2 });
      assert.equal(meNull.status, 200);
      assert.equal(MeResponseSchema.parse(meNull.body).resident.avatar, null);

      const filled = await requestJson(`${server2.url}/api/v1/me/avatar`, {
        method: 'PUT',
        body: { avatar: 'lowpoly-painter-01' },
        jar: jar2,
      });
      assert.equal(filled.status, 200);
      assert.equal(MeResponseSchema.parse(filled.body).resident.avatar, 'lowpoly-painter-01');
    } finally {
      await server2.stop();
    }
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
