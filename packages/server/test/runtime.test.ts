import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  DEFAULT_PLOTS,
  PLOT_COUNT,
  TOWN_ID,
  TOWN_NAME,
  plotIdForIndex,
} from '@our-town/simulation';
import {
  HealthResponseSchema,
  TOWN_MAP,
  TownResponseSchema,
  type TownResponse,
} from '@our-town/protocol';
import { buildApp } from '../src/app.js';
import { DbClient } from '../src/db/client.js';
import {
  MIGRATE_ENTRY,
  SERVER_ENTRY,
  runNode,
  startServer,
} from './harness.js';

/**
 * 运行系统测试：从 HTTP 进入真实的 Fastify 进程与真实的临时 SQLite 数据目录，
 * 不 mock Repository、handler 或数据库；只通过外部可观察行为验收本票闭环。
 */

test('干净数据目录：显式迁移幂等，进程可服务，小镇空壳持久一致', async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'our-town-'));
  const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: dataDir };

  try {
    await t.test('显式迁移可以重复执行且不产生重复实体', async () => {
      const first = await runNode(MIGRATE_ENTRY, [], env);
      assert.equal(first.code, 0, first.stderr);
      assert.match(first.stdout, /schema version: 6\b/);
      assert.match(first.stdout, /applied: 1, 2, 3, 4, 5, 6\b/);

      const second = await runNode(MIGRATE_ENTRY, [], env);
      assert.equal(second.code, 0, second.stderr);
      assert.match(second.stdout, /already up to date/);
    });

    await t.test('健康检查与小镇数据在重启后保持一致', async () => {
      const first = await startServer(dataDir);
      let firstTown: TownResponse;
      try {
        const healthResponse = await fetch(`${first.url}/healthz`);
        assert.equal(healthResponse.status, 200);
        const health = HealthResponseSchema.parse(await healthResponse.json());
        // 公共探针只回两件事，不泄露版本、路径或堆栈。
        assert.deepEqual(health, { status: 'ok', persistence: 'ready' });

        const townResponse = await fetch(`${first.url}/api/v1/town`);
        assert.equal(townResponse.status, 200);
        firstTown = TownResponseSchema.parse(await townResponse.json());
        assert.equal(firstTown.town.name, TOWN_NAME);
        // 协议暴露的地图规格就是俯视地图的 96×54 瓦片 / 1536×864 像素。
        assert.deepEqual(firstTown.town.map, TOWN_MAP);
        assert.deepEqual(firstTown.town.map, {
          tileSize: 16,
          tilesX: 96,
          tilesY: 54,
          width: 1536,
          height: 864,
        });
        assert.equal(firstTown.town.plots.length, PLOT_COUNT);
        assert.equal(firstTown.town.plots.length, 16);
        // 接口读到的 16 个地块与地图对齐的种子数据逐项一致。
        assert.deepEqual(firstTown.town.plots, [...DEFAULT_PLOTS]);
        const plotIds = new Set(firstTown.town.plots.map((plot) => plot.id));
        assert.equal(plotIds.size, PLOT_COUNT);
      } finally {
        await first.stop();
      }

      const second = await startServer(dataDir);
      try {
        const townResponse = await fetch(`${second.url}/api/v1/town`);
        assert.equal(townResponse.status, 200);
        const secondTown = TownResponseSchema.parse(await townResponse.json());
        // 刷新/重启后是同一座小镇：id 与地块集合都不变。
        assert.equal(secondTown.town.id, firstTown.town.id);
        assert.deepEqual(
          secondTown.town.plots.map((plot) => plot.id),
          firstTown.town.plots.map((plot) => plot.id),
        );
      } finally {
        await second.stop();
      }
    });
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('旧 5×2 网格坐标的既有数据库：显式迁移原地更新为地图坐标，重复迁移幂等', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'our-town-legacy-'));
  const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: dataDir };
  try {
    // 手工造一个停在 schema 2、地块仍是旧抽象网格坐标的真实 SQLite 数据目录。
    const db = new DatabaseSync(join(dataDir, 'town.sqlite3'));
    try {
      for (const file of ['0001_town_skeleton.sql', '0002_accounts_and_sessions.sql']) {
        db.exec(await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
      }
      db.exec(
        `CREATE TABLE schema_migrations (
           version INTEGER PRIMARY KEY,
           name TEXT NOT NULL,
           applied_at TEXT NOT NULL
         )`,
      );
      const now = '2026-12-22T00:00:00.000Z';
      const recordMigration = db.prepare(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
      );
      recordMigration.run(1, '0001_town_skeleton.sql', now);
      recordMigration.run(2, '0002_accounts_and_sessions.sql', now);
      db.prepare('INSERT INTO towns (id, name, created_at) VALUES (?, ?, ?)').run(
        TOWN_ID,
        TOWN_NAME,
        now,
      );
      const insertPlot = db.prepare(
        `INSERT INTO plots
           (id, town_id, plot_index, label, x, y, width, height, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (let index = 0; index < 10; index += 1) {
        // 旧布局：5×2 抽象网格，地块 8×6、横向步进 10、纵向步进 9、原点 (4, 6)。
        const column = index % 5;
        const row = Math.floor(index / 5);
        insertPlot.run(
          plotIdForIndex(index),
          TOWN_ID,
          index,
          `第 ${index + 1} 号地块`,
          4 + column * 10,
          6 + row * 9,
          8,
          6,
          now,
        );
      }
    } finally {
      db.close();
    }

    const first = await runNode(MIGRATE_ENTRY, [], env);
    assert.equal(first.code, 0, first.stderr);
    assert.match(first.stdout, /schema version: 6\b/);
    assert.match(first.stdout, /applied: 3, 4, 5, 6\b/);

    const second = await runNode(MIGRATE_ENTRY, [], env);
    assert.equal(second.code, 0, second.stderr);
    assert.match(second.stdout, /already up to date/);

    // 迁移后仍是一座小镇、16 个地块，id 不变，坐标与种子数据一致。
    const check = new DatabaseSync(join(dataDir, 'town.sqlite3'));
    try {
      const townCount = check.prepare('SELECT COUNT(*) AS count FROM towns').get() as {
        count: number;
      };
      const plotCount = check.prepare('SELECT COUNT(*) AS count FROM plots').get() as {
        count: number;
      };
      assert.equal(townCount.count, 1);
      assert.equal(plotCount.count, PLOT_COUNT);
    } finally {
      check.close();
    }
    const migrated = await startServer(dataDir);
    try {
      const response = await fetch(`${migrated.url}/api/v1/town`);
      assert.equal(response.status, 200);
      const town = TownResponseSchema.parse(await response.json());
      assert.deepEqual(town.town.plots, [...DEFAULT_PLOTS]);
    } finally {
      await migrated.stop();
    }
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('旧 64×36 地图的 schema 3 数据库：0004 更新旧 10 个地块坐标并保留 id，新增 6 个地块', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'our-town-schema3-'));
  const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: dataDir };
  // 0003 写入的 10 个旧地图坐标：5×4 瓦片、80×64 像素，左上角对齐瓦片。
  const oldCoords: ReadonlyArray<readonly [number, number]> = [
    [0, 16],
    [864, 256],
    [16, 272],
    [656, 304],
    [176, 352],
    [944, 368],
    [656, 480],
    [176, 512],
    [304, 512],
    [880, 512],
  ];
  try {
    const db = new DatabaseSync(join(dataDir, 'town.sqlite3'));
    try {
      for (const file of [
        '0001_town_skeleton.sql',
        '0002_accounts_and_sessions.sql',
        '0003_plots_on_map.sql',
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
      const now = '2026-12-23T00:00:00.000Z';
      const recordMigration = db.prepare(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
      );
      recordMigration.run(1, '0001_town_skeleton.sql', now);
      recordMigration.run(2, '0002_accounts_and_sessions.sql', now);
      recordMigration.run(3, '0003_plots_on_map.sql', now);
      db.prepare('INSERT INTO towns (id, name, created_at) VALUES (?, ?, ?)').run(
        TOWN_ID,
        TOWN_NAME,
        now,
      );
      const insertPlot = db.prepare(
        `INSERT INTO plots
           (id, town_id, plot_index, label, x, y, width, height, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (let index = 0; index < 10; index += 1) {
        const [x, y] = oldCoords[index]!;
        insertPlot.run(
          plotIdForIndex(index),
          TOWN_ID,
          index,
          `第 ${index + 1} 号地块`,
          x,
          y,
          80,
          64,
          now,
        );
      }
    } finally {
      db.close();
    }

    const first = await runNode(MIGRATE_ENTRY, [], env);
    assert.equal(first.code, 0, first.stderr);
    assert.match(first.stdout, /schema version: 6\b/);
    assert.match(first.stdout, /applied: 4, 5, 6\b/);

    const second = await runNode(MIGRATE_ENTRY, [], env);
    assert.equal(second.code, 0, second.stderr);
    assert.match(second.stdout, /already up to date/);

    // 迁移后仍是一座小镇、16 个地块；旧 10 个地块的 id 原样保留，坐标与种子数据一致。
    const check = new DatabaseSync(join(dataDir, 'town.sqlite3'));
    try {
      const townCount = check.prepare('SELECT COUNT(*) AS count FROM towns').get() as {
        count: number;
      };
      const plotCount = check.prepare('SELECT COUNT(*) AS count FROM plots').get() as {
        count: number;
      };
      assert.equal(townCount.count, 1);
      assert.equal(plotCount.count, 16);
      const rows = check
        .prepare(
          `SELECT id, plot_index AS plotIndex, label, x, y, width, height
             FROM plots
            ORDER BY plot_index`,
        )
        .all() as Array<{
        id: string;
        plotIndex: number;
        label: string;
        x: number;
        y: number;
        width: number;
        height: number;
      }>;
      assert.deepEqual(
        rows.map((row) => ({ ...row })),
        [...DEFAULT_PLOTS],
      );
      for (let index = 0; index < 10; index += 1) {
        assert.equal(rows[index]!.id, plotIdForIndex(index), `旧地块 ${index} 的 id 被改动`);
      }
      for (let index = 10; index < 16; index += 1) {
        assert.equal(rows[index]!.id, plotIdForIndex(index), `新增地块 ${index} 的 id 不稳定`);
      }
    } finally {
      check.close();
    }
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('未迁移的数据目录会拒绝启动，而不是自动迁移', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'our-town-unmigrated-'));
  try {
    const result = await runNode(SERVER_ENTRY, [], { ...process.env, DATA_DIR: dataDir, PORT: '0' });
    assert.equal(result.code, 1);
    assert.match(result.stderr, /npm run db:migrate/);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('持久化不可用时健康检查返回 503，且响应仍只有最小字段', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'our-town-closed-'));
  const db = new DbClient(dataDir);
  // 真实的 DbClient 与真实的 Worker，只是先关掉，模拟持久化不可用。
  await db.close();

  const app = buildApp(db);
  try {
    const response = await app.inject({ method: 'GET', url: '/healthz' });
    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.json(), { status: 'unavailable', persistence: 'unavailable' });
  } finally {
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
