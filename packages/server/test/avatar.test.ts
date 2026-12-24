import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  ApiErrorSchema,
  AvatarSelectionSchema,
  AVATAR_FACIAL_HAIR_IDS,
  AVATAR_HAIR_COLOR_IDS,
  AVATAR_HAIR_STYLE_IDS,
  AVATAR_HEADWEAR_IDS,
  AVATAR_OUTFIT_COLOR_IDS,
  AVATAR_OUTFIT_IDS,
  MeResponseSchema,
  type AvatarSelection,
} from '@our-town/protocol';
import {
  ADMIN_ENTRY,
  CookieJar,
  MIGRATE_ENTRY,
  requestJson,
  runNode,
  startServer,
} from './harness.js';

/** 默认分层化身选择：与 #43 目录默认值一致。 */
const DEFAULT_AVATAR: AvatarSelection = {
  hairStyle: 'short',
  hairColor: 'brown',
  facialHair: 'clean',
  headwear: 'none',
  outfit: 'gardener',
  outfitColor: 'moss',
};

/** 第二套用于验证更新与持久化的完整选择。 */
const UPDATED_AVATAR: AvatarSelection = {
  hairStyle: 'bun',
  hairColor: 'flax',
  facialHair: 'beard',
  headwear: 'bunny-ears',
  outfit: 'tea',
  outfitColor: 'plum',
};

test('协议：化身选择只接受目录内六项，拒绝未知目录项与夹带额外字段', () => {
  assert.deepEqual(AvatarSelectionSchema.parse(DEFAULT_AVATAR), DEFAULT_AVATAR);
  assert.deepEqual(AvatarSelectionSchema.parse(UPDATED_AVATAR), UPDATED_AVATAR);
  assert.equal(Object.keys(AvatarSelectionSchema.shape).length, 6);
  assert.ok(AVATAR_HAIR_STYLE_IDS.length > 0);
  assert.ok(AVATAR_HAIR_COLOR_IDS.length > 0);
  assert.ok(AVATAR_FACIAL_HAIR_IDS.length > 0);
  assert.ok(AVATAR_HEADWEAR_IDS.length > 0);
  assert.ok(AVATAR_OUTFIT_IDS.length > 0);
  assert.ok(AVATAR_OUTFIT_COLOR_IDS.length > 0);

  const invalid: unknown[] = [
    null,
    [],
    { ...DEFAULT_AVATAR, hairStyle: 'mohawk' },
    { ...DEFAULT_AVATAR, hairColor: 'rainbow' },
    { ...DEFAULT_AVATAR, facialHair: 'handlebar' },
    { ...DEFAULT_AVATAR, headwear: 'crown' },
    { ...DEFAULT_AVATAR, outfit: 'wizard' },
    { ...DEFAULT_AVATAR, outfitColor: 'gold' },
    // 服装、头饰与道具不能夹带速度、碰撞半径或能力字段。
    { ...DEFAULT_AVATAR, speed: 999 },
    { ...DEFAULT_AVATAR, radius: 20 },
    { ...DEFAULT_AVATAR, abilities: ['fly'] },
    (() => {
      const missing = { ...DEFAULT_AVATAR } as Partial<AvatarSelection>;
      delete missing.hairStyle;
      return missing;
    })(),
  ];
  for (const candidate of invalid) {
    assert.equal(
      AvatarSelectionSchema.safeParse(candidate).success,
      false,
      `应拒绝非法化身选择 ${JSON.stringify(candidate)}`,
    );
  }
});

test('服务端：首次激活必须选化身，“我的形象”持久保存并拒绝非法输入', async (t) => {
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

      await t.test('首次激活缺昵称、缺化身或未知化身目录项都被拒绝且不消耗登录码', async () => {
        const needNickname = await requestJson(activateUrl, { body: { code } });
        assert.equal(needNickname.status, 400);
        assert.equal(ApiErrorSchema.parse(needNickname.body).error, 'nickname_required');

        const needAvatar = await requestJson(activateUrl, {
          body: { code, nickname: '阿满' },
        });
        assert.equal(needAvatar.status, 400);
        assert.equal(ApiErrorSchema.parse(needAvatar.body).error, 'avatar_required');

        for (const badAvatar of [
          { ...DEFAULT_AVATAR, outfit: 'wizard' },
          { ...DEFAULT_AVATAR, hairColor: 'rainbow' },
          { ...DEFAULT_AVATAR, speed: 999 },
        ]) {
          const rejected = await requestJson(activateUrl, {
            body: { code, nickname: '阿满', avatar: badAvatar },
          });
          assert.equal(rejected.status, 400);
          assert.equal(ApiErrorSchema.parse(rejected.body).error, 'avatar_invalid');
        }
      });

      await t.test('首次激活同时保存昵称与六项化身选择，身份响应只带可选目录项', async () => {
        const activated = await requestJson(activateUrl, {
          body: { code, nickname: '阿满', avatar: DEFAULT_AVATAR },
          jar,
        });
        assert.equal(activated.status, 200);
        const body = MeResponseSchema.parse(activated.body);
        assert.equal(body.resident.id, residentId);
        assert.equal(body.resident.nickname, '阿满');
        assert.deepEqual(body.resident.avatar, DEFAULT_AVATAR);
        // 服装、头饰与道具不影响速度、碰撞半径或能力：响应里只有身份与外观目录项。
        assert.deepEqual(Object.keys(body.resident).sort(), ['avatar', 'id', 'nickname']);
        assert.deepEqual(Object.keys(body.resident.avatar ?? {}).sort(), [
          'facialHair',
          'hairColor',
          'hairStyle',
          'headwear',
          'outfit',
          'outfitColor',
        ]);

        const me = await requestJson(`${server.url}/api/v1/me`, { jar });
        assert.equal(me.status, 200);
        assert.deepEqual(MeResponseSchema.parse(me.body).resident.avatar, DEFAULT_AVATAR);

        // 六项作为持久化列落库，刷新或重启都能读回。
        const db = new DatabaseSync(join(dataDir, 'town.sqlite3'));
        try {
          const row = db
            .prepare(
              `SELECT avatar_hair_style AS hairStyle, avatar_hair_color AS hairColor,
                      avatar_facial_hair AS facialHair, avatar_headwear AS headwear,
                      avatar_outfit AS outfit, avatar_outfit_color AS outfitColor
                 FROM residents WHERE id = ?`,
            )
            .get(residentId) as AvatarSelection | undefined;
          assert.deepEqual({ ...row }, DEFAULT_AVATAR);
        } finally {
          db.close();
        }
      });

      await t.test('“我的形象”可整体更新，跨刷新与服务重启保持；非法更新不改库', async () => {
        const avatarUrl = `${server.url}/api/v1/me/avatar`;
        const updated = await requestJson(avatarUrl, {
          method: 'PUT',
          body: { avatar: UPDATED_AVATAR },
          jar,
        });
        assert.equal(updated.status, 200);
        assert.deepEqual(MeResponseSchema.parse(updated.body).resident.avatar, UPDATED_AVATAR);

        for (const badAvatar of [
          { ...UPDATED_AVATAR, headwear: 'crown' },
          { ...UPDATED_AVATAR, speed: 999 },
          { ...UPDATED_AVATAR, outfitColor: undefined },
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

        const extraTopLevel = await requestJson(avatarUrl, {
          method: 'PUT',
          body: { avatar: UPDATED_AVATAR, speed: 999 },
          jar,
        });
        assert.equal(extraTopLevel.status, 400);
        assert.equal(ApiErrorSchema.parse(extraTopLevel.body).error, 'avatar_invalid');

        const anonymous = await requestJson(avatarUrl, {
          method: 'PUT',
          body: { avatar: DEFAULT_AVATAR },
        });
        assert.equal(anonymous.status, 401);
        assert.equal(ApiErrorSchema.parse(anonymous.body).error, 'unauthorized');

        const me = await requestJson(`${server.url}/api/v1/me`, { jar });
        assert.equal(me.status, 200);
        assert.deepEqual(MeResponseSchema.parse(me.body).resident.avatar, UPDATED_AVATAR);
      });
    } finally {
      await server.stop();
    }

    await t.test('服务重启后仍记得镇民选择的分层化身', async () => {
      const restarted = await startServer(dataDir);
      try {
        const me = await requestJson(`${restarted.url}/api/v1/me`, { jar });
        assert.equal(me.status, 200);
        assert.deepEqual(MeResponseSchema.parse(me.body).resident.avatar, UPDATED_AVATAR);
      } finally {
        await restarted.stop();
      }
    });

    await t.test('已有昵称但未选化身的老镇民重新激活时只需补选化身', async () => {
      // 模拟迁移前只有昵称、六项化身列为 NULL 的镇民。
      const db = new DatabaseSync(join(dataDir, 'town.sqlite3'));
      try {
        db.prepare(
          `UPDATE residents
              SET avatar_hair_style = NULL, avatar_hair_color = NULL, avatar_facial_hair = NULL,
                  avatar_headwear = NULL, avatar_outfit = NULL, avatar_outfit_color = NULL
            WHERE id = ?`,
        ).run(residentId);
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
        assert.deepEqual(body.resident.avatar, DEFAULT_AVATAR);
      } finally {
        await resumed.stop();
      }
    });
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
