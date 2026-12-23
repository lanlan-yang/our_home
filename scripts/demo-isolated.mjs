#!/usr/bin/env node
/**
 * 隔离环境发布 / 健康检查 / 回滚演示：
 *   在临时目录里模拟共享主机的 /opt、/var/lib、/etc 布局，用真实发布包走完整发布管理命令。
 *   不使用 systemd（用本地服务模式拉起同一份 Node 入口），适合本地 Windows 与 Linux CI 重复执行。
 *
 * 覆盖：AI 制品解包运行（不安装依赖、不构建）→ 健康检查与状态 → 原子链接切换 →
 *       兼容回滚 → 结构升级后拒绝不兼容回滚 → 保留最近 5 个发布。
 */
import { spawnSync } from 'node:child_process';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  deriveArtifact,
  getFreeLoopbackPort,
  readArtifactManifest,
  removeTreeWritable,
} from './lib/release-fixture.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RELEASE_SCRIPT = join(REPO_ROOT, 'deploy', 'ourtown-release.mjs');

/** 演示用轻量断言：失败时抛出带中文描述的异常，由外层打印 FAILED 并以非零退出。 */
function assert(condition, message) {
  if (!condition) {
    throw new Error(`assertion failed: ${message}`);
  }
}

/** 解析演示脚本参数：`--artifact` 指定发布包，`--keep` 保留临时工作区便于排查。 */
function parseCliArgs(argv) {
  const flags = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) {
      continue;
    }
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
  }
  return flags;
}

/** 读取当前发布清单：Linux 经 current symlink 解析，Windows 演示模式读 current 指针文件。 */
function readCurrentManifest(rootDir) {
  const currentPath = join(rootDir, 'current');
  const stats = lstatSync(currentPath);
  if (process.platform === 'win32' && stats.isFile()) {
    // Windows 隔离演示用指针文件记录当前发布 id。
    const releaseId = readFileSync(currentPath, 'utf8').trim();
    return JSON.parse(readFileSync(join(rootDir, 'releases', releaseId, 'release.json'), 'utf8'));
  }
  return JSON.parse(readFileSync(join(currentPath, 'release.json'), 'utf8'));
}

/** 演示进程可能复用重启前的连接池；带少量重试并关闭长连接，只验证最终 HTTP 结果。 */
async function fetchJsonWithRetry(url) {
  let lastError;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { connection: 'close' } });
      return { status: response.status, body: await response.json() };
    } catch (error) {
      lastError = error;
      await sleep(200);
    }
  }
  const cause =
    lastError && typeof lastError === 'object' && 'cause' in lastError
      ? String(lastError.cause)
      : String(lastError);
  throw new Error(`fetch ${url} failed: ${lastError?.message ?? 'unknown error'} (${cause})`);
}

/** 演示主流程：发布 A/B -> 兼容回滚 -> 结构版本升级 -> 拒绝不兼容回滚 -> 保留 5 个发布。 */
async function main() {
  const flags = parseCliArgs(process.argv.slice(2));
  if (flags.get('help') === true || !flags.has('artifact')) {
    console.log('用法：node scripts/demo-isolated.mjs --artifact <our-town-<release>.tar.gz> [--keep]');
    process.exitCode = flags.get('help') === true ? 0 : 1;
    return;
  }
  const artifactA = resolve(String(flags.get('artifact')));
  const keepWorkspace = flags.get('keep') === true;

  const workspace = mkdtempSync(join(tmpdir(), 'our-town-isolated-'));
  const rootDir = join(workspace, 'opt');
  const dataDir = join(workspace, 'var-lib');
  const etcDir = join(workspace, 'etc');
  const envFile = join(etcDir, 'our-town.env');
  mkdirSync(etcDir, { recursive: true });
  const port = await getFreeLoopbackPort();
  writeFileSync(
    envFile,
    [
      'NODE_ENV=production',
      `DATA_DIR=${dataDir}`,
      'HOST=127.0.0.1',
      `PORT=${String(port)}`,
      '',
    ].join('\n'),
    'utf8',
  );
  const demoEnv = {
    ...process.env,
    OURTOWN_ROOT: rootDir,
    OURTOWN_ENV_FILE: envFile,
    OURTOWN_SERVICE: 'local',
    OURTOWN_SERVICE_USER: '',
    OURTOWN_HEALTH_TIMEOUT_MS: '20000',
  };

  const runRelease = (args) =>
    spawnSync(process.execPath, [RELEASE_SCRIPT, ...args], {
      cwd: REPO_ROOT,
      env: demoEnv,
      encoding: 'utf8',
    });
  const expectOk = (args, description) => {
    const result = runRelease(args);
    if (result.stdout) {
      process.stdout.write(result.stdout);
    }
    if (result.stderr) {
      process.stderr.write(result.stderr);
    }
    assert(result.status === 0, `${description} failed with exit code ${String(result.status)}`);
    return result;
  };
  const expectFail = (args, description) => {
    const result = runRelease(args);
    if (result.stdout) {
      process.stdout.write(result.stdout);
    }
    if (result.stderr) {
      process.stderr.write(result.stderr);
    }
    assert(result.status !== 0, `${description} should have failed`);
    return result;
  };
  const readStatus = (description) => {
    const result = expectOk(['status', '--json'], description);
    const lines = result.stdout.trim().split(/\r?\n/);
    return JSON.parse(lines[lines.length - 1]);
  };
  /** 校验当前发布指向、状态命令 JSON、最小健康检查响应与小镇 API，确保解包后真的可运行。 */
  const assertHealthy = async (expectedReleaseId, expectedSchema) => {
    const manifest = readCurrentManifest(rootDir);
    assert(
      manifest.releaseId === expectedReleaseId,
      `current manifest should be ${expectedReleaseId}, got ${manifest.releaseId}`,
    );
    // 当前版本必须指向 releases 下的不可变目录：Linux 用 symlink，Windows 隔离演示用指针文件。
    const currentLink = join(rootDir, 'current');
    const currentStats = lstatSync(currentLink);
    if (process.platform === 'win32' && currentStats.isFile()) {
      assert(
        readFileSync(currentLink, 'utf8').trim() === expectedReleaseId,
        `current pointer should be ${expectedReleaseId}`,
      );
    } else {
      assert(currentStats.isSymbolicLink(), 'current must be a symlink');
      assert(
        readlinkSync(currentLink).includes(expectedReleaseId),
        `current link target should include ${expectedReleaseId}`,
      );
    }
    const status = readStatus(`status after ${expectedReleaseId}`);
    assert(status.status === 'ok', `status should be ok: ${JSON.stringify(status)}`);
    assert(status.current === expectedReleaseId, 'status current should match active release');
    assert(
      status.release && status.release.releaseId === expectedReleaseId,
      'release manifest in status should match active release',
    );
    assert(status.check.status === 'ok', 'release status check should be ok');
    assert(status.check.health.reachable === true, 'health should be reachable');
    assert(status.check.health.status === 'ok', 'health.status should be ok');
    assert(status.check.health.persistence === 'ready', 'health.persistence should be ready');
    assert(
      status.check.persistence.schemaVersion === expectedSchema,
      `schema should be ${String(expectedSchema)}, got ${String(status.check.persistence.schemaVersion)}`,
    );

    const health = await fetchJsonWithRetry(`http://127.0.0.1:${String(port)}/healthz`);
    assert(
      health.body.status === 'ok' && health.body.persistence === 'ready',
      `minimal health response mismatch: ${JSON.stringify(health.body)}`,
    );
    const townResponse = await fetchJsonWithRetry(`http://127.0.0.1:${String(port)}/api/v1/town`);
    assert(townResponse.status === 200, `town API should return 200, got ${String(townResponse.status)}`);
    assert(
      townResponse.body.town && townResponse.body.town.plots.length === 16,
      'town should expose 16 preset plots',
    );
    return status;
  };

  try {
    console.log(`[demo] isolated workspace: ${workspace}`);
    console.log(`[demo] loopback port: ${String(port)}`);
    const manifestA = readArtifactManifest(artifactA);
    const idA = manifestA.releaseId;
    const baseSchema = manifestA.schemaVersion;
    const upgradedSchema = baseSchema + 1;
    console.log(`[demo] artifact A: ${idA} (schema ${String(baseSchema)})`);

    // 1. 首次发布：解包、显式迁移、切链接、启动并做最小健康检查。
    expectOk(['deploy', artifactA], 'deploy A');
    await assertHealthy(idA, baseSchema);
    console.log(`[demo] PASS: deploy ${idA} unpacked and healthy without npm install/build`);

    // 2. 第二份不可变制品（同一结构版本）发布。
    const artifactB = join(workspace, 'artifact-b.tar.gz');
    const manifestB = deriveArtifact(artifactA, artifactB, (manifest) => ({
      ...manifest,
      releaseId: `${idA}-next`,
      builtAt: new Date().toISOString(),
    }));
    const idB = manifestB.releaseId;
    expectOk(['deploy', artifactB], 'deploy B');
    await assertHealthy(idB, baseSchema);
    console.log(`[demo] PASS: deploy ${idB}`);

    // 3. 兼容回滚：不指定目标时自动回到上一个发布。
    expectOk(['rollback'], 'rollback to previous release');
    await assertHealthy(idA, baseSchema);
    console.log(`[demo] PASS: rollback to compatible previous release ${idA}`);

    // 4. 模拟一次带数据库迁移的结构升级（版本号比当前仓库迁移多 1）。
    const artifactC = join(workspace, 'artifact-c.tar.gz');
    const upgradeMigration = `${String(upgradedSchema).padStart(4, '0')}_demo_marker.sql`;
    const manifestC = deriveArtifact(artifactA, artifactC, (manifest, dir) => {
      const migrationDir = join(dir, 'packages', 'server', 'migrations');
      writeFileSync(
        join(migrationDir, upgradeMigration),
        'CREATE TABLE demo_marker (id INTEGER PRIMARY KEY, note TEXT);\n',
        'utf8',
      );
      return {
        ...manifest,
        releaseId: `${idA}-schema${String(upgradedSchema)}`,
        builtAt: new Date().toISOString(),
        schemaVersion: upgradedSchema,
      };
    });
    const idC = manifestC.releaseId;
    expectOk(['deploy', artifactC], `deploy schema ${String(upgradedSchema)} release`);
    await assertHealthy(idC, upgradedSchema);
    console.log(
      `[demo] PASS: deploy ${idC} with explicit migration to schema ${String(upgradedSchema)}`,
    );

    // 5. 拒绝不兼容回滚：数据库结构已升级，旧发布只兼容上一版结构。
    const refused = expectFail(['rollback', idB], 'incompatible rollback');
    assert(
      `${refused.stdout}\n${refused.stderr}`.includes('incompatible rollback'),
      'incompatible rollback should explain the schema mismatch',
    );
    await assertHealthy(idC, upgradedSchema);
    console.log(`[demo] PASS: incompatible rollback to ${idB} refused, current remains ${idC}`);

    // 6. 保留最近 5 个发布：塞入 5 个旧发布后部署 D，最老的发布被清理。
    const releasesDir = join(rootDir, 'releases');
    for (const [index, oldId] of ['old-1', 'old-2', 'old-3', 'old-4', 'old-5'].entries()) {
      const oldDir = join(releasesDir, oldId);
      mkdirSync(oldDir, { recursive: true });
      writeFileSync(
        join(oldDir, 'release.json'),
        `${JSON.stringify(
          {
            releaseId: oldId,
            commit: 'old',
            builtAt: '2020-01-01T00:00:00.000Z',
            schemaVersion: baseSchema,
            format: 1,
          },
          null,
          2,
        )}\n`,
        'utf8',
      );
      const stamp = new Date(Date.UTC(2020, 0, 1 + index, 0, 0, 0));
      utimesSync(oldDir, stamp, stamp);
    }
    const artifactD = join(workspace, 'artifact-d.tar.gz');
    const manifestD = deriveArtifact(artifactC, artifactD, (manifest) => ({
      ...manifest,
      releaseId: `${idA}-schema${String(upgradedSchema)}-next`,
      builtAt: new Date().toISOString(),
    }));
    const idD = manifestD.releaseId;
    expectOk(['deploy', artifactD], 'deploy D');
    await assertHealthy(idD, upgradedSchema);
    const listResult = expectOk(['list', '--json'], 'list releases');
    const listLines = listResult.stdout.trim().split(/\r?\n/);
    const listed = JSON.parse(listLines[listLines.length - 1]);
    const kept = listed.releases.map((entry) => entry.releaseId);
    assert(kept.length === 5, `should keep 5 releases, got ${String(kept.length)}: ${kept.join(', ')}`);
    assert(kept.includes(idD), 'current release must be kept');
    assert(kept.includes('old-5'), 'newest old release should be within the kept 5');
    assert(!kept.includes('old-1'), 'oldest release should be pruned');
    console.log(`[demo] PASS: retention keeps 5 releases (${kept.join(', ')})`);

    console.log(`[demo] PASS: all isolated release baseline checks succeeded for ${idD}`);
  } finally {
    // 停止隔离演示用的本地服务进程。
    const pidFile = join(rootDir, 'run', 'server.pid');
    try {
      const pid = Number.parseInt(readFileSync(pidFile, 'utf8').trim(), 10);
      if (Number.isInteger(pid) && pid > 0) {
        process.kill(pid, 'SIGTERM');
        for (let attempt = 0; attempt < 30; attempt += 1) {
          try {
            process.kill(pid, 0);
          } catch {
            break;
          }
          await sleep(100);
        }
      }
    } catch {
      // 服务可能尚未启动或已退出；清理阶段不再抛错。
    }
    if (keepWorkspace) {
      console.log(`[demo] kept workspace: ${workspace}`);
    } else {
      removeTreeWritable(workspace);
    }
  }
}

try {
  await main();
} catch (error) {
  console.error(`[demo] FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
