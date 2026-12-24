import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';
import {
  AvatarSelectionSchema,
  TOWN_MAP,
  normalizeNickname,
  ResidentSchema,
  TownSchema,
  type AvatarSelection,
  type Resident,
  type Town,
} from '@our-town/protocol';
import { DEFAULT_PLOTS, TOWN_ID, TOWN_NAME } from '@our-town/simulation';
import type {
  ActivateOutcome,
  DbRequestMessage,
  DbResponseMessage,
  DbStatus,
  LoginCodeInput,
  MigrationReport,
  RegenerateLoginCodeOutcome,
  UpdateAvatarOutcome,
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

/** 幂等初始化：唯一小镇与 16 个预设地块，重复执行不产生重复实体。 */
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
  return TownSchema.parse({ id: town.id, name: town.name, map: TOWN_MAP, plots });
}

/** 镇民行里与身份、化身选择相关的列，别名与协议字段保持一致。 */
interface ResidentRow {
  id: string;
  nickname: string | null;
  avatarHairStyle: string | null;
  avatarHairColor: string | null;
  avatarFacialHair: string | null;
  avatarHeadwear: string | null;
  avatarOutfit: string | null;
  avatarOutfitColor: string | null;
}

/** 查询镇民身份时统一选出的列，激活、身份解析与更新化身共用同一份投影。 */
const RESIDENT_SELECT = `r.id AS id, r.nickname AS nickname,
       r.avatar_hair_style AS avatarHairStyle, r.avatar_hair_color AS avatarHairColor,
       r.avatar_facial_hair AS avatarFacialHair, r.avatar_headwear AS avatarHeadwear,
       r.avatar_outfit AS avatarOutfit, r.avatar_outfit_color AS avatarOutfitColor`;

/**
 * 从镇民行恢复已保存的化身选择：六列全 NULL 表示尚未选择，返回 null；
 * 只写了一半或存了目录外选项属于损坏数据，直接抛错而不是悄悄放行。
 */
function parseStoredAvatar(row: ResidentRow): AvatarSelection | null {
  const raw = {
    hairStyle: row.avatarHairStyle,
    hairColor: row.avatarHairColor,
    facialHair: row.avatarFacialHair,
    headwear: row.avatarHeadwear,
    outfit: row.avatarOutfit,
    outfitColor: row.avatarOutfitColor,
  };
  if (Object.values(raw).every((value) => value === null)) {
    return null;
  }
  const parsed = AvatarSelectionSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error('stored resident avatar selection is invalid');
  }
  return parsed.data;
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
  return { outcome: 'ok' };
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
      .prepare(
        `SELECT ${RESIDENT_SELECT} FROM residents r WHERE r.account_id = ?`,
      )
      .get(codeRow.accountId) as ResidentRow | undefined;
    if (residentRow === undefined) {
      result = { outcome: 'invalid_code' };
      return;
    }

    // 先把昵称与化身选择全部校验完，再统一落库；任何一步失败都不提前写库或消耗登录码。
    let nickname = residentRow.nickname;
    let nicknameToSave: string | undefined;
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
      nickname = normalized;
      nicknameToSave = normalized;
    }

    let avatar = parseStoredAvatar(residentRow);
    let avatarToSave: AvatarSelection | undefined;
    if (avatar === null) {
      if (request.avatar === undefined) {
        result = { outcome: 'avatar_required' };
        return;
      }
      const parsedAvatar = AvatarSelectionSchema.safeParse(request.avatar);
      if (!parsedAvatar.success) {
        result = { outcome: 'avatar_invalid' };
        return;
      }
      avatar = parsedAvatar.data;
      avatarToSave = parsedAvatar.data;
    }

    if (nicknameToSave !== undefined) {
      db.prepare('UPDATE residents SET nickname = ? WHERE id = ?').run(
        nicknameToSave,
        residentRow.id,
      );
    }
    if (avatarToSave !== undefined) {
      db.prepare(
        `UPDATE residents
            SET avatar_hair_style = ?, avatar_hair_color = ?, avatar_facial_hair = ?,
                avatar_headwear = ?, avatar_outfit = ?, avatar_outfit_color = ?
          WHERE id = ?`,
      ).run(
        avatarToSave.hairStyle,
        avatarToSave.hairColor,
        avatarToSave.facialHair,
        avatarToSave.headwear,
        avatarToSave.outfit,
        avatarToSave.outfitColor,
        residentRow.id,
      );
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
    for (const [tokenType, token] of [
      ['access', session.accessToken],
      ['refresh', session.refreshToken],
    ] as const) {
      insertToken.run(
        token.id,
        session.id,
        tokenType,
        token.hash,
        session.createdAt,
        token.expiresAt,
      );
    }

    result = {
      outcome: 'ok',
      resident: { id: residentRow.id, nickname, avatar },
    };
  });
  return result;
}

/** 按访问令牌摘要查当前镇民行；令牌未撤销、未过期、所属会话有效且已设昵称时返回。 */
function findResidentByToken(
  db: DatabaseSync,
  tokenHash: string,
  now: string,
): ResidentRow | undefined {
  const row = db
    .prepare(
      `SELECT ${RESIDENT_SELECT}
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
    .get(tokenHash, now, now) as ResidentRow | undefined;
  if (row === undefined || row.nickname === null) {
    return undefined;
  }
  return row;
}

/** 解析访问令牌摘要：令牌未撤销、未过期、所属会话有效时才返回当前镇民。 */
function resolveAccessToken(db: DatabaseSync, tokenHash: string, now: string): Resident | null {
  const row = findResidentByToken(db, tokenHash, now);
  if (row === undefined) {
    return null;
  }
  return ResidentSchema.parse({
    id: row.id,
    nickname: row.nickname,
    avatar: parseStoredAvatar(row),
  });
}

/** 更新当前登录镇民的化身选择：六项整体替换，校验失败或令牌失效都不改库。 */
function updateAvatar(
  db: DatabaseSync,
  request: Extract<DbRequestMessage['request'], { type: 'me:update-avatar' }>,
): UpdateAvatarOutcome {
  const parsed = AvatarSelectionSchema.safeParse(request.avatar);
  if (!parsed.success) {
    return { outcome: 'avatar_invalid' };
  }
  let result: UpdateAvatarOutcome = { outcome: 'unauthorized' };
  inTransaction(db, () => {
    const row = findResidentByToken(db, request.tokenHash, request.now);
    if (row === undefined) {
      return;
    }
    const avatar = parsed.data;
    db.prepare(
      `UPDATE residents
          SET avatar_hair_style = ?, avatar_hair_color = ?, avatar_facial_hair = ?,
              avatar_headwear = ?, avatar_outfit = ?, avatar_outfit_color = ?
        WHERE id = ?`,
    ).run(
      avatar.hairStyle,
      avatar.hairColor,
      avatar.facialHair,
      avatar.headwear,
      avatar.outfit,
      avatar.outfitColor,
      row.id,
    );
    result = {
      outcome: 'ok',
      resident: ResidentSchema.parse({ id: row.id, nickname: row.nickname, avatar }),
    };
  });
  return result;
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
    case 'me:update-avatar':
      return updateAvatar(db, message.request);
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
