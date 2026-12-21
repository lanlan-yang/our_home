#!/usr/bin/env node
/**
 * 小镇发布管理命令（服务器端唯一入口）：
 *   deploy   校验并解包不可变制品 -> 显式迁移 -> 原子切换 current 链接 -> 重启服务 -> 最小健康检查 -> 清理旧发布
 *   rollback 在结构兼容的发布之间切换 current 链接并重启（不兼容会拒绝）
 *   status   输出当前发布、健康检查与数据库结构兼容性
 *   list     列出保留的发布
 *
 * 服务器不执行 npm install，也不执行生产构建；所有可变状态都在发布目录之外（ADR-0005）。
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const USAGE = `用法：
  ourtown-release deploy <artifact.tar.gz> [--sha256 <hex>]
  ourtown-release rollback [<releaseId>]
  ourtown-release status [--json]
  ourtown-release list [--json]

通用参数：
  --root <dir>            发布根目录（默认 /opt/our-town，或环境变量 OURTOWN_ROOT）
  --env-file <path>       生产环境文件（默认 /etc/our-town/our-town.env，或 OURTOWN_ENV_FILE）
  --service <mode>        systemd（默认）| local（隔离环境演示）| none
  --keep <n>              保留最近 n 个发布（默认 5，或 OURTOWN_RELEASES_KEEP）
  --json                  机器可读输出（status / list）
`;

const RELEASE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function parseArgs(argv) {
  /** @type {Map<string, string | boolean>} */
  const flags = new Map();
  const positionals = [];
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--') {
      positionals.push(...argv.slice(index + 1));
      break;
    }
    if (token.startsWith('--')) {
      const equals = token.indexOf('=');
      if (equals !== -1) {
        flags.set(token.slice(2, equals), token.slice(equals + 1));
        continue;
      }
      const next = argv[index + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags.set(token.slice(2), next);
        index += 1;
      } else {
        flags.set(token.slice(2), true);
      }
      continue;
    }
    positionals.push(token);
  }
  return { flags, positionals };
}

function resolveOptions(flags) {
  const keepRaw = flags.has('keep')
    ? String(flags.get('keep'))
    : process.env.OURTOWN_RELEASES_KEEP ?? '5';
  const keep = Number.parseInt(keepRaw, 10);
  if (!Number.isInteger(keep) || keep < 1) {
    throw new Error(`invalid --keep value: ${keepRaw}`);
  }
  const timeoutRaw = flags.has('health-timeout-ms')
    ? String(flags.get('health-timeout-ms'))
    : process.env.OURTOWN_HEALTH_TIMEOUT_MS ?? '15000';
  const healthTimeoutMs = Number.parseInt(timeoutRaw, 10);
  if (!Number.isInteger(healthTimeoutMs) || healthTimeoutMs < 100) {
    throw new Error(`invalid health timeout: ${timeoutRaw}`);
  }
  const service = flags.has('service')
    ? String(flags.get('service'))
    : process.env.OURTOWN_SERVICE ?? 'systemd';
  if (!['systemd', 'local', 'none'].includes(service)) {
    throw new Error(`invalid --service mode: ${service}`);
  }
  return {
    root: resolve(
      flags.has('root') ? String(flags.get('root')) : process.env.OURTOWN_ROOT ?? '/opt/our-town',
    ),
    envFile: resolve(
      flags.has('env-file')
        ? String(flags.get('env-file'))
        : process.env.OURTOWN_ENV_FILE ?? '/etc/our-town/our-town.env',
    ),
    service,
    serviceName: process.env.OURTOWN_SERVICE_NAME ?? 'our-town',
    serviceUser: flags.has('service-user')
      ? String(flags.get('service-user'))
      : process.env.OURTOWN_SERVICE_USER ?? 'ourtown',
    keep,
    healthUrl: flags.has('health-url')
      ? String(flags.get('health-url'))
      : process.env.OURTOWN_HEALTH_URL,
    healthTimeoutMs,
    sha256: flags.has('sha256') ? String(flags.get('sha256')) : undefined,
    json: flags.get('json') === true,
  };
}

/** 读取 KEY=VALUE 环境文件；支持注释、空行、export 前缀与成对引号。 */
function readEnvFile(path) {
  if (!existsSync(path)) {
    throw new Error(`environment file not found: ${path}`);
  }
  /** @type {Record<string, string>} */
  const result = {};
  for (const rawLine of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) {
      continue;
    }
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (match === null) {
      continue;
    }
    let value = match[2].trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    result[match[1]] = value;
  }
  return result;
}

/**
 * 以 root 运行且配置了服务用户时，迁移与状态检查要降权到 ourtown 执行，
 * 避免在数据目录里留下 root 所有的 SQLite 文件。
 */
function resolveRunner(serviceUser) {
  if (process.platform === 'win32' || !serviceUser) {
    return null;
  }
  if (typeof process.getuid !== 'function' || process.getuid() !== 0) {
    return null;
  }
  const check = spawnSync('id', ['-u', serviceUser], { stdio: 'ignore' });
  if (check.status !== 0) {
    throw new Error(
      `service user not found: ${serviceUser}; run deploy/install-host.sh first or set OURTOWN_SERVICE_USER`,
    );
  }
  return serviceUser;
}

function runPrivileged(command, args, options, runner) {
  if (runner !== null) {
    return spawnSync('runuser', ['-u', runner, '--', command, ...args], options);
  }
  return spawnSync(command, args, options);
}

function ensureRootDirs(root) {
  mkdirSync(join(root, 'releases'), { recursive: true });
}

function readManifest(dir) {
  const file = join(dir, 'release.json');
  if (!existsSync(file)) {
    throw new Error(`release manifest missing: ${file}`);
  }
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new Error(`release manifest is not valid JSON: ${file}`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`release manifest has invalid shape: ${file}`);
  }
  if (typeof raw.releaseId !== 'string' || !RELEASE_ID_PATTERN.test(raw.releaseId)) {
    throw new Error(`release manifest has invalid releaseId: ${String(raw.releaseId)}`);
  }
  if (!Number.isInteger(raw.schemaVersion) || raw.schemaVersion < 1) {
    throw new Error(`release manifest has invalid schemaVersion: ${String(raw.schemaVersion)}`);
  }
  return raw;
}

function readManifestSafe(dir) {
  try {
    return readManifest(dir);
  } catch {
    return null;
  }
}

/** 按目录 mtime 从新到旧列出发布；隐藏目录（解包中的临时目录）不参与。 */
function listReleases(root) {
  const releasesDir = join(root, 'releases');
  if (!existsSync(releasesDir)) {
    return [];
  }
  return readdirSync(releasesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => {
      const dir = join(releasesDir, entry.name);
      let mtimeMs = 0;
      try {
        mtimeMs = statSync(dir).mtimeMs;
      } catch {
        mtimeMs = 0;
      }
      return { releaseId: entry.name, dir, mtimeMs };
    })
    .sort((left, right) => right.mtimeMs - left.mtimeMs || right.releaseId.localeCompare(left.releaseId));
}

function readCurrentReleaseId(root) {
  const currentPath = join(root, 'current');
  if (!existsSync(currentPath)) {
    return null;
  }
  if (process.platform === 'win32') {
    // Windows 隔离演示兼容两种形态：指针文件（默认）或旧版本留下的目录链接。
    try {
      const stats = lstatSync(currentPath);
      if (stats.isFile()) {
        const value = readFileSync(currentPath, 'utf8').trim();
        return RELEASE_ID_PATTERN.test(value) ? value : null;
      }
      if (stats.isSymbolicLink()) {
        return basename(realpathSync(currentPath));
      }
      return null;
    } catch {
      return null;
    }
  }
  try {
    return basename(realpathSync(currentPath));
  } catch {
    return null;
  }
}

function removeLink(path) {
  try {
    unlinkSync(path);
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return;
    }
    throw error;
  }
}

/** 原子切换 current：生产 Linux 用相对 symlink + rename；Windows 隔离演示用指针文件。 */
function switchCurrent(root, releaseId) {
  const currentPath = join(root, 'current');
  const tempPath = join(root, `.current-${process.pid}-${Date.now()}`);
  if (process.platform === 'win32') {
    // Windows 只在本地隔离演示/测试中使用，用指针文件避免 symlink 权限差异；生产路径不走这里。
    writeFileSync(tempPath, `${releaseId}\n`, 'utf8');
    try {
      renameSync(tempPath, currentPath);
    } catch (error) {
      removeLink(currentPath);
      renameSync(tempPath, currentPath);
    }
    return;
  }
  try {
    // 相对链接让整个根目录可以整体迁移；POSIX rename 覆盖旧 symlink 是原子操作。
    symlinkSync(join('releases', releaseId), tempPath, 'dir');
    renameSync(tempPath, currentPath);
  } catch (error) {
    removeLink(tempPath);
    throw error;
  }
}

/** 把发布目录设为只读（POSIX）：目录 0555，文件 0444；保留可执行位。 */
function makeImmutable(dir) {
  if (process.platform === 'win32') {
    return;
  }
  const walk = (target) => {
    const stats = lstatSync(target);
    if (stats.isDirectory()) {
      for (const name of readdirSync(target)) {
        walk(join(target, name));
      }
      chmodSync(target, 0o555);
    } else if (stats.isFile()) {
      chmodSync(target, stats.mode & 0o111 ? 0o555 : 0o444);
    }
  };
  walk(dir);
}

function makeWritable(dir) {
  if (process.platform === 'win32') {
    return;
  }
  try {
    const stats = lstatSync(dir);
    if (stats.isDirectory()) {
      chmodSync(dir, 0o755);
      for (const name of readdirSync(dir)) {
        makeWritable(join(dir, name));
      }
    } else if (stats.isFile()) {
      chmodSync(dir, stats.mode & 0o111 ? 0o755 : 0o644);
    }
  } catch {
    // 清理旧发布时尽力恢复写权限即可。
  }
}

function removeReleaseDir(dir) {
  // 发布目录是不可变的只读目录；删除旧版本前先恢复写权限（非 root 演示环境需要）。
  makeWritable(dir);
  rmSync(dir, { recursive: true, force: true });
}

function extractArtifact(artifactPath, destination) {
  const result = spawnSync('tar', ['-xzf', artifactPath, '-C', destination], {
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  if (result.error) {
    throw new Error(`failed to run tar: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`failed to unpack artifact (tar exit code ${String(result.status)})`);
  }
}

function verifyArtifactSha(artifactPath, explicitSha) {
  let expected = explicitSha;
  if (expected === undefined) {
    const sidecar = `${artifactPath}.sha256`;
    if (existsSync(sidecar)) {
      const first = readFileSync(sidecar, 'utf8').trim().split(/\s+/)[0];
      if (first) {
        expected = first;
      }
    }
  }
  if (expected === undefined) {
    console.log('[release] no sha256 metadata found; skipping artifact integrity check');
    return;
  }
  const actual = createHash('sha256').update(readFileSync(artifactPath)).digest('hex');
  if (actual.toLowerCase() !== expected.toLowerCase()) {
    throw new Error(`artifact sha256 mismatch: expected ${expected}, got ${actual}`);
  }
  console.log(`[release] sha256 verified: ${actual}`);
}

/** 只读查询数据库中的结构版本；不存在或未迁移时返回 0。 */
function readDbSchemaVersion(dataDir, childEnv, runner) {
  const dbPath = join(dataDir, 'town.sqlite3');
  if (!existsSync(dbPath)) {
    return 0;
  }
  const code = `
    import { DatabaseSync } from 'node:sqlite';
    const db = new DatabaseSync(process.env.OURTOWN_SCHEMA_DB_PATH);
    let schemaVersion = 0;
    try {
      const row = db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get();
      schemaVersion = row && typeof row.version === 'number' ? row.version : 0;
    } catch {
      schemaVersion = 0;
    }
    db.close();
    console.log(JSON.stringify({ schemaVersion }));
  `;
  const result = runPrivileged(
    process.execPath,
    ['--experimental-sqlite', '--input-type=module', '-e', code],
    {
      env: { ...childEnv, OURTOWN_SCHEMA_DB_PATH: dbPath },
      encoding: 'utf8',
    },
    runner,
  );
  if (result.status !== 0) {
    throw new Error(`failed to read database schema version: ${String(result.stderr).trim()}`);
  }
  const lines = String(result.stdout).trim().split(/\r?\n/);
  const parsed = JSON.parse(lines[lines.length - 1] ?? '{}');
  return typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : 0;
}

function buildHealthUrl(envFileValues, configuredUrl) {
  if (configuredUrl) {
    return configuredUrl;
  }
  const host = envFileValues.HOST && envFileValues.HOST !== '' ? envFileValues.HOST : '127.0.0.1';
  const port = envFileValues.PORT && envFileValues.PORT !== '' ? envFileValues.PORT : '8787';
  const probeHost = host === '0.0.0.0' ? '127.0.0.1' : host === '::' ? '::1' : host;
  const formattedHost = probeHost.includes(':') ? `[${probeHost}]` : probeHost;
  return `http://${formattedHost}:${port}/healthz`;
}

async function waitHealthy(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastProblem = 'no response';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(1_000),
      });
      const body = await response.json();
      if (response.status === 200 && body && body.status === 'ok' && body.persistence === 'ready') {
        return body;
      }
      lastProblem = `HTTP ${String(response.status)} ${JSON.stringify(body)}`;
    } catch (error) {
      lastProblem = error instanceof Error ? error.message : String(error);
    }
    await sleep(200);
  }
  throw new Error(`health check not ready at ${url} after ${String(timeoutMs)}ms: ${lastProblem}`);
}

async function stopLocalService(root) {
  const pidFile = join(root, 'run', 'server.pid');
  if (!existsSync(pidFile)) {
    return;
  }
  const raw = readFileSync(pidFile, 'utf8').trim();
  const pid = Number.parseInt(raw, 10);
  rmSync(pidFile, { force: true });
  if (!Number.isInteger(pid) || pid <= 0) {
    return;
  }
  try {
    // POSIX 上先发 SIGTERM 让服务优雅关库；Windows 隔离演示直接终止（不支持 POSIX 信号语义）。
    process.kill(pid, process.platform === 'win32' ? 'SIGKILL' : 'SIGTERM');
  } catch (error) {
    if (error && error.code === 'ESRCH') {
      return;
    }
    throw error;
  }
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      if (error && error.code === 'ESRCH') {
        return;
      }
      throw error;
    }
    await sleep(100);
  }
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // 进程已经退出或无法再发信号，交给后续健康检查判断。
  }
}

function startLocalService(root, releaseDir, childEnv) {
  const runDir = join(root, 'run');
  mkdirSync(runDir, { recursive: true });
  const logFd = openSync(join(runDir, 'server.log'), 'a');
  try {
    // 隔离演示模式：按 systemd 的启动参数直接拉起当前发布里的服务端进程。
    const child = spawn(
      process.execPath,
      ['--experimental-sqlite', join(releaseDir, 'packages/server/dist/index.js')],
      {
        cwd: releaseDir,
        env: childEnv,
        detached: true,
        stdio: ['ignore', logFd, logFd],
      },
    );
    child.unref();
    if (child.pid === undefined) {
      throw new Error('failed to start local server process');
    }
    writeFileSync(join(runDir, 'server.pid'), `${String(child.pid)}\n`);
  } finally {
    closeSync(logFd);
  }
}

async function restartService(options, root, childEnv, releaseDir) {
  if (options.service === 'none') {
    return;
  }
  if (options.service === 'systemd') {
    const result = spawnSync('systemctl', ['restart', options.serviceName], {
      stdio: 'inherit',
    });
    if (result.error) {
      throw new Error(`failed to run systemctl: ${result.error.message}`);
    }
    if (result.status !== 0) {
      throw new Error(
        `systemctl restart ${options.serviceName} failed with exit code ${String(result.status)}`,
      );
    }
    return;
  }
  // local 模式仅用于隔离环境演示：不用 systemd，直接重启本目录里的 Node 进程。
  await stopLocalService(root);
  startLocalService(root, releaseDir, childEnv);
}

function pruneReleases(root, keep, currentId) {
  const releases = listReleases(root);
  const removed = [];
  for (const [index, entry] of releases.entries()) {
    if (entry.releaseId === currentId || index < keep) {
      continue;
    }
    removeReleaseDir(entry.dir);
    removed.push(entry.releaseId);
  }
  if (removed.length > 0) {
    console.log(`[release] pruned old releases: ${removed.join(', ')}`);
  }
  return removed;
}

async function deployCommand(parsed, options) {
  const artifactArg = parsed.positionals[1];
  if (!artifactArg) {
    throw new Error(`deploy requires an artifact path\n\n${USAGE}`);
  }
  const artifactPath = resolve(artifactArg);
  if (!existsSync(artifactPath)) {
    throw new Error(`artifact not found: ${artifactPath}`);
  }

  const fileEnv = readEnvFile(options.envFile);
  if (!fileEnv.DATA_DIR) {
    throw new Error(`DATA_DIR is missing in environment file: ${options.envFile}`);
  }
  const childEnv = { ...process.env, ...fileEnv };
  const runner = resolveRunner(options.serviceUser);
  const healthUrl = buildHealthUrl(fileEnv, options.healthUrl);

  ensureRootDirs(options.root);
  verifyArtifactSha(artifactPath, options.sha256);

  const releasesDir = join(options.root, 'releases');
  const incomingDir = join(releasesDir, `.incoming-${process.pid}-${Date.now()}`);
  mkdirSync(incomingDir, { recursive: true });
  let finalized = false;
  try {
    extractArtifact(artifactPath, incomingDir);
    const manifest = readManifest(incomingDir);
    const finalDir = join(releasesDir, manifest.releaseId);
    if (existsSync(finalDir)) {
      throw new Error(`release already exists and is immutable: ${manifest.releaseId}`);
    }

    // 显式迁移：直接运行新发布包内的迁移 CLI，服务器上不安装依赖也不构建。
    const migrateEntry = join(incomingDir, 'packages/server/dist/cli/migrate.js');
    if (!existsSync(migrateEntry)) {
      throw new Error('artifact is missing packages/server/dist/cli/migrate.js');
    }
    console.log(`[release] migrating database for ${manifest.releaseId}`);
    const migrateResult = runPrivileged(
      process.execPath,
      ['--experimental-sqlite', migrateEntry],
      { cwd: incomingDir, env: childEnv, stdio: 'inherit' },
      runner,
    );
    if (migrateResult.status !== 0) {
      throw new Error(`migration failed with exit code ${String(migrateResult.status)}`);
    }
    const databaseSchema = readDbSchemaVersion(fileEnv.DATA_DIR, childEnv, runner);
    if (databaseSchema !== manifest.schemaVersion) {
      throw new Error(
        `schema version mismatch after migration: database=${String(databaseSchema)}, release=${String(manifest.schemaVersion)}`,
      );
    }

    // 迁移成功后才把解包目录定名到最终 release 路径并设为只读。
    renameSync(incomingDir, finalDir);
    finalized = true;
    makeImmutable(finalDir);

    const previousId = readCurrentReleaseId(options.root);
    switchCurrent(options.root, manifest.releaseId);
    console.log(`[release] current -> ${manifest.releaseId} (previous: ${previousId ?? 'none'})`);

    await restartService(options, options.root, childEnv, finalDir);
    await waitHealthy(healthUrl, options.healthTimeoutMs);
    console.log(`[release] health check passed: ${healthUrl}`);

    pruneReleases(options.root, options.keep, manifest.releaseId);
    console.log(`[release] deployed ${manifest.releaseId}`);
  } finally {
    if (!finalized) {
      rmSync(incomingDir, { recursive: true, force: true });
    }
  }
}

async function rollbackCommand(parsed, options) {
  const fileEnv = readEnvFile(options.envFile);
  if (!fileEnv.DATA_DIR) {
    throw new Error(`DATA_DIR is missing in environment file: ${options.envFile}`);
  }
  const childEnv = { ...process.env, ...fileEnv };
  const runner = resolveRunner(options.serviceUser);
  const healthUrl = buildHealthUrl(fileEnv, options.healthUrl);

  const currentId = readCurrentReleaseId(options.root);
  if (currentId === null) {
    throw new Error(`no current release under ${options.root}`);
  }
  let targetId = parsed.positionals[1];
  if (!targetId) {
    // 未指定目标时回滚到部署顺序中的上一个发布（按目录 mtime 排列）。
    const releases = listReleases(options.root);
    const currentIndex = releases.findIndex((entry) => entry.releaseId === currentId);
    const previous = currentIndex >= 0 ? releases[currentIndex + 1] : undefined;
    if (previous === undefined) {
      throw new Error(`no previous release to roll back from ${currentId}`);
    }
    targetId = previous.releaseId;
  }
  if (targetId === currentId) {
    throw new Error(`release ${targetId} is already current`);
  }
  const targetDir = join(options.root, 'releases', targetId);
  if (!existsSync(targetDir)) {
    throw new Error(`release not found: ${targetId}`);
  }
  const manifest = readManifest(targetDir);
  if (manifest.releaseId !== targetId) {
    throw new Error(
      `release manifest mismatch: directory=${targetId}, manifest=${manifest.releaseId}`,
    );
  }

  // 兼容性判定：服务端启动要求数据库结构版本与代码期望完全一致；
  // 数据库已被更新版本迁移过时，回滚到旧结构会拒绝启动，因此在这里提前拒绝。
  const databaseSchema = readDbSchemaVersion(fileEnv.DATA_DIR, childEnv, runner);
  if (manifest.schemaVersion !== databaseSchema) {
    throw new Error(
      `incompatible rollback: release ${targetId} expects schema ${String(manifest.schemaVersion)}, database is at ${String(databaseSchema)}`,
    );
  }

  switchCurrent(options.root, targetId);
  console.log(`[release] current -> ${targetId} (rolled back from ${currentId})`);
  await restartService(options, options.root, childEnv, targetDir);
  await waitHealthy(healthUrl, options.healthTimeoutMs);
  console.log(`[release] health check passed after rollback: ${healthUrl}`);
  console.log(`[release] rolled back to ${targetId}`);
}

async function runStatusCli(options, releaseDir, childEnv, runner) {
  const statusEntry = join(releaseDir, 'packages/server/dist/cli/status.js');
  if (!existsSync(statusEntry)) {
    return { ok: false, report: null, error: 'status CLI missing in release' };
  }
  const result = runPrivileged(
    process.execPath,
    ['--experimental-sqlite', statusEntry, '--json'],
    { cwd: releaseDir, env: childEnv, encoding: 'utf8' },
    runner,
  );
  const lines = String(result.stdout ?? '').trim().split(/\r?\n/);
  const lastLine = lines[lines.length - 1] ?? '';
  try {
    const report = JSON.parse(lastLine);
    return { ok: result.status === 0 && report.status === 'ok', report, error: null };
  } catch {
    return {
      ok: false,
      report: null,
      error: String(result.stderr ?? '').trim() || 'status CLI produced no JSON',
    };
  }
}

async function statusCommand(_parsed, options) {
  const fileEnv = readEnvFile(options.envFile);
  if (!fileEnv.DATA_DIR) {
    throw new Error(`DATA_DIR is missing in environment file: ${options.envFile}`);
  }
  const childEnv = { ...process.env, ...fileEnv };
  const runner = resolveRunner(options.serviceUser);
  const currentId = readCurrentReleaseId(options.root);
  const releases = listReleases(options.root);
  const currentDir = currentId === null ? null : join(options.root, 'releases', currentId);
  const manifest = currentDir === null ? null : readManifestSafe(currentDir);
  const cliResult =
    currentDir === null
      ? { ok: false, report: null, error: 'no current release' }
      : await runStatusCli(options, currentDir, childEnv, runner);

  const overall = currentId !== null && cliResult.ok ? 'ok' : 'degraded';
  if (options.json) {
    console.log(
      JSON.stringify({
        status: overall,
        current: currentId,
        release: manifest,
        releases: releases.map((entry) => entry.releaseId),
        check: cliResult.report,
        ...(cliResult.error ? { error: cliResult.error } : {}),
      }),
    );
  } else {
    console.log(`[status] current: ${currentId ?? 'none'}`);
    console.log(`[status] releases kept: ${String(releases.length)}`);
    if (cliResult.report) {
      const report = cliResult.report;
      console.log(
        `[status] health: ${
          report.health && report.health.reachable
            ? `${String(report.health.status)} (persistence ${String(report.health.persistence)})`
            : 'unreachable'
        }`,
      );
      console.log(
        `[status] schema: ${String(report.persistence.schemaVersion)}/${String(report.persistence.expectedSchemaVersion)} ${
          report.persistence.compatible ? 'compatible' : 'incompatible'
        }`,
      );
    } else {
      console.log(`[status] check failed: ${cliResult.error ?? 'unknown error'}`);
    }
    console.log(`[status] overall: ${overall}`);
  }
  if (overall !== 'ok') {
    process.exitCode = 1;
  }
}

function listCommand(_parsed, options) {
  const currentId = readCurrentReleaseId(options.root);
  const releases = listReleases(options.root).map((entry) => ({
    releaseId: entry.releaseId,
    current: entry.releaseId === currentId,
    mtime: new Date(entry.mtimeMs).toISOString(),
    manifest: readManifestSafe(entry.dir),
  }));
  if (options.json) {
    console.log(JSON.stringify({ current: currentId, releases }));
    return;
  }
  if (releases.length === 0) {
    console.log('[release] no releases');
    return;
  }
  for (const entry of releases) {
    const schema =
      entry.manifest && typeof entry.manifest.schemaVersion === 'number'
        ? ` schema=${String(entry.manifest.schemaVersion)}`
        : '';
    console.log(`${entry.current ? '*' : ' '} ${entry.releaseId}${schema}`);
  }
}

async function main(argv) {
  const parsed = parseArgs(argv);
  const command = parsed.positionals[0];
  if (command === undefined || command === 'help' || parsed.flags.get('help') === true) {
    console.log(USAGE);
    return;
  }
  const options = resolveOptions(parsed.flags);
  switch (command) {
    case 'deploy':
      await deployCommand(parsed, options);
      break;
    case 'rollback':
      await rollbackCommand(parsed, options);
      break;
    case 'status':
      await statusCommand(parsed, options);
      break;
    case 'list':
      listCommand(parsed, options);
      break;
    default:
      throw new Error(`unknown command: ${command}\n\n${USAGE}`);
  }
}

main(process.argv.slice(2)).catch((error) => {
  console.error(`[release] failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
