import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';
import { NICKNAME_MAX_LENGTH, ResidentSchema, TownSchema, type Resident, type Town } from '@our-town/protocol';
import { DEFAULT_PLOTS, TOWN_ID, TOWN_NAME } from '@our-town/simulation';
import type {
  ActivateOutcome,
  DbRequestMessage,
  DbResponseMessage,
  DbStatus,
  LoginCodeInput,
  MigrationReport,
  RegenerateLoginCodeOutcome,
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

/** 校验并规范化昵称：去首尾空白后必须为 1～20 个用户感知字符，且不含控制字符。 */
function normalizeNickname(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  if ([...trimmed].length > NICKNAME_MAX_LENGTH) {
    return null;
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function insertLoginCode(db: DatabaseSync, accountId: string, code: LoginCodeInput): void {
  db.prepare(
    `INSERT INTO login_codes (id, account_id, code_hash, created_at, expires_at, used_at)
     VALUES (?, ?, ?, ?, ?, NULL)`,
  ).run(code.id, accountId, code.codeHash, code.createdAt, code.expiresAt);
}

/** 管理员预建：账号、镇民（昵称待激活时设置）与第一枚一次性登录码在同一事务里创建。 */
function createResident(
  db: DatabaseSync,
  request: Extract<DbRequestMessage['request'], { type: 'admin:create-resident' }>,
): { accountId: string; residentId: string } {
  inTransaction(db, () => {
    db.prepare('INSERT INTO accounts (id, created_at) VALUES (?, ?)').run(
      request.accountId,
      request.createdAt,
    );
    db.prepare(
      `INSERT INTO residents (id, account_id, nickname, created_at)
       VALUES (?, ?, NULL, ?)`,
    ).run(request.residentId, request.accountId, request.createdAt);
    insertLoginCode(db, request.accountId, request.loginCode);
  });
  return { accountId: request.accountId, residentId: request.residentId };
}

/** 重新生成登录码：使该账号所有未使用的旧码立即失效，再写入新码。 */
function regenerateLoginCode(
  db: DatabaseSync,
  request: Extract<DbRequestMessage['request'], { type: 'admin:regenerate-login-code' }>,
): RegenerateLoginCodeOutcome {
  let accountId: string | undefined;
  inTransaction(db, () => {
    const row = db.prepare('SELECT account_id AS accountId FROM residents WHERE id = ?').get(
      request.residentId,
    ) as { accountId: string } | undefined;
    if (row === undefined) {
      return;
    }
    accountId = row.accountId;
    db.prepare('DELETE FROM login_codes WHERE account_id = ? AND used_at IS NULL').run(
      row.accountId,
    );
    insertLoginCode(db, row.accountId, request.loginCode);
  });
  if (accountId === undefined) {
    return { outcome: 'resident_not_found' };
  }
  return { outcome: 'ok', accountId };
}

/**
 * 激活事务：校验登录码、首次设置唯一昵称、消费登录码并写入初始双令牌会话。
 * 任何一步失败都整体回滚，登录码不会被提前消耗。
 */
function activateAccount(
  db: DatabaseSync,
  request: Extract<DbRequestMessage['request'], { type: 'auth:activate' }>,
): ActivateOutcome {
  let result: ActivateOutcome = { outcome: 'invalid_code' };
  inTransaction(db, () => {
    const codeRow = db
      .prepare(
        `SELECT id, account_id AS accountId, expires_at AS expiresAt, used_at AS usedAt
           FROM login_codes
          WHERE code_hash = ?`,
      )
      .get(request.codeHash) as
      | { id: string; accountId: string; expiresAt: string; usedAt: string | null }
      | undefined;
    // 不存在、已过期与已使用统一视为无效登录码，不向客户端区分原因。
    if (
      codeRow === undefined ||
      codeRow.usedAt !== null ||
      codeRow.expiresAt <= request.now
    ) {
      result = { outcome: 'invalid_code' };
      return;
    }

    const residentRow = db
      .prepare('SELECT id, nickname FROM residents WHERE account_id = ?')
      .get(codeRow.accountId) as { id: string; nickname: string | null } | undefined;
    if (residentRow === undefined) {
      result = { outcome: 'invalid_code' };
      return;
    }

    let nickname = residentRow.nickname;
    if (nickname === null) {
      if (request.nickname === undefined) {
        result = { outcome: 'nickname_required' };
        return;
      }
      const normalized = normalizeNickname(request.nickname);
      if (normalized === null) {
        result = { outcome: 'nickname_invalid' };
        return;
      }
      const taken = db
        .prepare('SELECT 1 AS hit FROM residents WHERE nickname = ?')
        .get(normalized) as { hit: number } | undefined;
      if (taken !== undefined) {
        result = { outcome: 'nickname_taken' };
        return;
      }
      db.prepare('UPDATE residents SET nickname = ? WHERE id = ?').run(normalized, residentRow.id);
      nickname = normalized;
    }

    db.prepare('UPDATE login_codes SET used_at = ? WHERE id = ?').run(request.now, codeRow.id);

    const { session } = request;
    db.prepare(
      `INSERT INTO sessions (id, account_id, created_at, refresh_expires_at, revoked_at)
       VALUES (?, ?, ?, ?, NULL)`,
    ).run(session.id, codeRow.accountId, session.createdAt, session.refreshExpiresAt);

    const insertToken = db.prepare(
      `INSERT INTO session_tokens (id, session_id, token_type, token_hash, created_at, expires_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL)`,
    );
    insertToken.run(
      session.accessToken.id,
      session.id,
      'access',
      session.accessToken.hash,
      session.createdAt,
      session.accessToken.expiresAt,
    );
    insertToken.run(
      session.refreshToken.id,
      session.id,
      'refresh',
      session.refreshToken.hash,
      session.createdAt,
      session.refreshToken.expiresAt,
    );

    result = {
      outcome: 'ok',
      resident: { id: residentRow.id, nickname },
      sessionId: session.id,
    };
  });
  return result;
}

/** 解析访问令牌摘要：令牌未撤销、未过期、所属会话有效时才返回当前镇民。 */
function resolveAccessToken(db: DatabaseSync, tokenHash: string, now: string): Resident | null {
  const row = db
    .prepare(
      `SELECT r.id AS id, r.nickname AS nickname
         FROM session_tokens t
         JOIN sessions s ON s.id = t.session_id
         JOIN residents r ON r.account_id = s.account_id
        WHERE t.token_hash = ?
          AND t.token_type = 'access'
          AND t.revoked_at IS NULL
          AND t.expires_at > ?
          AND s.revoked_at IS NULL
          AND s.refresh_expires_at > ?`,
    )
    .get(tokenHash, now, now) as { id: string; nickname: string | null } | undefined;
  if (row === undefined || row.nickname === null) {
    return null;
  }
  return ResidentSchema.parse({ id: row.id, nickname: row.nickname });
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
    case 'admin:create-resident':
      return createResident(db, message.request);
    case 'admin:regenerate-login-code':
      return regenerateLoginCode(db, message.request);
    case 'auth:activate':
      return activateAccount(db, message.request);
    case 'auth:resolve-access':
      return resolveAccessToken(db, message.request.tokenHash, message.request.now);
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
