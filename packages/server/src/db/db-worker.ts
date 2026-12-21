import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';
import { TownSchema, type Town } from '@our-town/protocol';
import { DEFAULT_PLOTS, TOWN_ID, TOWN_NAME } from '@our-town/simulation';
import type {
  DbRequestMessage,
  DbResponseMessage,
  DbStatus,
  MigrationReport,
} from './messages.js';

/**
 * 专用的持久化 Worker：同步的 SQLite 驱动只在这里运行，
 * 10 Hz 世界 tick 所在的主线程永远不直接做数据库 I/O。
 */

const MIGRATIONS_DIR = new URL('../../migrations/', import.meta.url);

interface Migration {
  version: number;
  name: string;
  sql: string;
}

/** 迁移集在进程生命周期内不变，只读一次磁盘，避免健康探针反复扫描目录。 */
let migrationsCache: Migration[] | undefined;

function loadMigrations(): Migration[] {
  if (migrationsCache !== undefined) {
    return migrationsCache;
  }
  migrationsCache = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^\d{4}_.*\.sql$/.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .map((name) => ({
      version: Number.parseInt(name.slice(0, 4), 10),
      name,
      sql: readFileSync(new URL(name, MIGRATIONS_DIR), 'utf8'),
    }));
  return migrationsCache;
}

function expectedSchemaVersion(): number {
  const migrations = loadMigrations();
  return migrations.length === 0 ? 0 : migrations[migrations.length - 1]!.version;
}

function openDatabase(dataDir: string): DatabaseSync {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'town.sqlite3'));
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA synchronous = NORMAL');
  return db;
}

/** 显式事务，任何一步失败都整体回滚，不留下半套结构或半份数据。 */
function inTransaction(db: DatabaseSync, work: () => void): void {
  db.exec('BEGIN IMMEDIATE');
  try {
    work();
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function ensureMigrationsTable(db: DatabaseSync): void {
  db.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version INTEGER PRIMARY KEY,
       name TEXT NOT NULL,
       applied_at TEXT NOT NULL
     )`,
  );
}

function appliedVersions(db: DatabaseSync): number[] {
  const rows = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{
    version: number;
  }>;
  return rows.map((row) => row.version);
}

/** 幂等初始化：唯一小镇与 10 个预设地块，重复执行不产生重复实体。 */
function bootstrapTown(db: DatabaseSync): void {
  const now = new Date().toISOString();
  const insertTown = db.prepare(
    'INSERT OR IGNORE INTO towns (id, name, created_at) VALUES (?, ?, ?)',
  );
  const insertPlot = db.prepare(
    `INSERT OR IGNORE INTO plots
       (id, town_id, plot_index, label, x, y, width, height, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  inTransaction(db, () => {
    insertTown.run(TOWN_ID, TOWN_NAME, now);
    for (const plot of DEFAULT_PLOTS) {
      insertPlot.run(
        plot.id,
        TOWN_ID,
        plot.plotIndex,
        plot.label,
        plot.x,
        plot.y,
        plot.width,
        plot.height,
        now,
      );
    }
  });
}

function migrate(db: DatabaseSync): MigrationReport {
  ensureMigrationsTable(db);
  const migrations = loadMigrations();
  const applied = new Set(appliedVersions(db));
  const record = db.prepare(
    'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
  );
  const appliedVersionsThisRun: number[] = [];

  for (const migration of migrations) {
    if (applied.has(migration.version)) {
      continue;
    }
    inTransaction(db, () => {
      db.exec(migration.sql);
      record.run(migration.version, migration.name, new Date().toISOString());
    });
    appliedVersionsThisRun.push(migration.version);
  }

  bootstrapTown(db);

  // 版本从 schema_migrations 读回，而不是复述期望值：迁移失败或外部改动都能在这里暴露。
  const status_ = status(db);
  return {
    schemaVersion: status_.schemaVersion,
    expectedSchemaVersion: status_.expectedSchemaVersion,
    appliedVersions: appliedVersionsThisRun,
  };
}

function status(db: DatabaseSync): DbStatus {
  db.prepare('SELECT 1').get();
  let schemaVersion = 0;
  try {
    const row = db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as
      | { version: number | null }
      | undefined;
    schemaVersion = row?.version ?? 0;
  } catch {
    schemaVersion = 0;
  }
  return { schemaVersion, expectedSchemaVersion: expectedSchemaVersion() };
}

function readTown(db: DatabaseSync): Town {
  const town = db.prepare('SELECT id, name FROM towns WHERE id = ?').get(TOWN_ID) as
    | { id: string; name: string }
    | undefined;
  if (town === undefined) {
    throw new Error('town is not initialised; run the explicit migration first');
  }
  const plots = db
    .prepare(
      `SELECT id, plot_index AS plotIndex, label, x, y, width, height
         FROM plots
        WHERE town_id = ?
        ORDER BY plot_index`,
    )
    .all(town.id);
  // 协议校验放在持久化边界：坏数据不会以“看起来正常”的形状流到客户端。
  return TownSchema.parse({ id: town.id, name: town.name, plots });
}

function handle(db: DatabaseSync, message: DbRequestMessage): unknown {
  switch (message.request.type) {
    case 'ping':
      return status(db);
    case 'town':
      return readTown(db);
    case 'migrate':
      return migrate(db);
    case 'close':
      db.close();
      return { closed: true };
    default: {
      const exhaustive: never = message.request;
      throw new Error(`unknown database command: ${JSON.stringify(exhaustive)}`);
    }
  }
}

function main(): void {
  const port = parentPort;
  if (port === null) {
    throw new Error('database worker must run as a worker thread');
  }
  const db = openDatabase(workerData.dataDir as string);

  port.on('message', (message: DbRequestMessage) => {
    const reply = (response: DbResponseMessage): void => port.postMessage(response);
    try {
      reply({ id: message.id, ok: true, data: handle(db, message) });
    } catch (error) {
      // 只回传消息文本，堆栈留在服务端日志侧，不越过协议边界。
      reply({
        id: message.id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
}

main();
