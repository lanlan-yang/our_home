import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readArtifactManifest, removeTreeWritable } from '../lib/release-fixture.mjs';

/**
 * 发布基线端到端测试：真实调用打包脚本生成不可变制品，
 * 再在隔离目录运行真实发布 / 回滚 / 状态命令（本地服务模式，不需要 systemd 或 root）。
 */

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('不可变发布包：只含构建产物与生产依赖，隔离环境完成发布、健康检查与回滚', { timeout: 300_000 }, () => {
  const outDir = mkdtempSync(join(tmpdir(), 'our-town-artifact-'));
  try {
    const packageResult = spawnSync(
      process.execPath,
      [
        'scripts/package-release.mjs',
        '--release-id',
        'ci-test-a',
        '--out-dir',
        outDir,
      ],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    );
    assert.equal(
      packageResult.status,
      0,
      `package-release failed:\n${packageResult.stdout}\n${packageResult.stderr}`,
    );
    const artifact = join(outDir, 'our-town-ci-test-a.tar.gz');
    assert.ok(existsSync(artifact), 'artifact should exist');

    // 校验文件与包内清单一致。
    const digest = readFileSync(`${artifact}.sha256`, 'utf8').trim().split(/\s+/)[0];
    assert.match(digest, /^[0-9a-f]{64}$/);
    const manifest = readArtifactManifest(artifact);
    assert.equal(manifest.releaseId, 'ci-test-a');
    assert.equal(manifest.schemaVersion, 6);
    assert.equal(manifest.format, 1);

    // 制品内容：包含 dist、migrations 与生产依赖，不包含源码和开发依赖。
    const listing = spawnSync('tar', ['-tzf', artifact], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    assert.equal(listing.status, 0, listing.stderr);
    const entries = listing.stdout.split(/\r?\n/);
    assert.ok(entries.includes('release.json'));
    assert.ok(entries.includes('packages/server/dist/cli/migrate.js'));
    assert.ok(entries.includes('packages/server/dist/cli/status.js'));
    assert.ok(entries.includes('packages/server/dist/cli/schema.js'));
    assert.ok(entries.includes('packages/server/migrations/0002_accounts_and_sessions.sql'));
    assert.ok(entries.includes('packages/server/migrations/0003_plots_on_map.sql'));
    assert.ok(entries.includes('packages/server/migrations/0004_expand_map_plots.sql'));
    assert.ok(entries.includes('packages/server/migrations/0005_avatar_selection.sql'));
    assert.ok(entries.includes('packages/server/migrations/0006_baked_avatar.sql'));
    assert.ok(entries.includes('packages/web/dist/index.html'));
    assert.ok(entries.includes('node_modules/fastify/package.json'));
    assert.ok(entries.includes('node_modules/@our-town/protocol/dist/index.js'));
    for (const forbidden of [
      'node_modules/typescript/package.json',
      'node_modules/playwright-core/package.json',
      'node_modules/tsx/package.json',
      'node_modules/vite/package.json',
      'packages/server/src/index.ts',
    ]) {
      assert.ok(!entries.includes(forbidden), `artifact must not contain ${forbidden}`);
    }

    // 隔离环境：部署 A -> 部署 B -> 兼容回滚 -> 结构版本升级 -> 拒绝不兼容回滚 -> 保留 5 个发布。
    const demoResult = spawnSync(
      process.execPath,
      ['scripts/demo-isolated.mjs', '--artifact', artifact],
      { cwd: REPO_ROOT, encoding: 'utf8', timeout: 280_000 },
    );
    assert.equal(
      demoResult.status,
      0,
      `demo-isolated failed:\n${demoResult.stdout}\n${demoResult.stderr}`,
    );
    for (const expected of [
      'PASS: deploy ci-test-a unpacked and healthy without npm install/build',
      'PASS: rollback to compatible previous release',
      'PASS: incompatible rollback',
      'PASS: retention keeps 5 releases',
      'PASS: all isolated release baseline checks succeeded',
    ]) {
      assert.ok(demoResult.stdout.includes(expected), `demo output missing: ${expected}`);
    }
  } finally {
    removeTreeWritable(outDir);
  }
});

test('部署拒绝摘要不匹配的制品，且不会写入任何发布或切换 current', () => {
  const workDir = mkdtempSync(join(tmpdir(), 'our-town-sha-'));
  try {
    const artifact = join(workDir, 'fake.tar.gz');
    // 只需要一个真实文件；摘要校验发生在解包之前。
    writeFileSync(artifact, 'not-a-real-release', 'utf8');
    const envFile = join(workDir, 'our-town.env');
    writeFileSync(
      envFile,
      ['NODE_ENV=production', `DATA_DIR=${join(workDir, 'data')}`, 'HOST=127.0.0.1', 'PORT=18787', ''].join(
        '\n',
      ),
      'utf8',
    );
    const rootDir = join(workDir, 'opt');
    const result = spawnSync(
      process.execPath,
      [
        'deploy/ourtown-release.mjs',
        'deploy',
        artifact,
        '--root',
        rootDir,
        '--env-file',
        envFile,
        '--service',
        'none',
        '--sha256',
        '0'.repeat(64),
      ],
      {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        env: { ...process.env, OURTOWN_SERVICE_USER: '' },
      },
    );
    assert.notEqual(result.status, 0);
    assert.match(`${result.stdout}\n${result.stderr}`, /sha256 mismatch/);
    assert.ok(!existsSync(join(rootDir, 'current')), 'current must not be created');
    assert.deepEqual(readdirSync(join(rootDir, 'releases')), []);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('部署在缺少摘要元数据时拒绝继续（fail-closed）', () => {
  const workDir = mkdtempSync(join(tmpdir(), 'our-town-nosha-'));
  try {
    const artifact = join(workDir, 'fake.tar.gz');
    writeFileSync(artifact, 'not-a-real-release', 'utf8');
    const envFile = join(workDir, 'our-town.env');
    writeFileSync(
      envFile,
      ['NODE_ENV=production', `DATA_DIR=${join(workDir, 'data')}`, 'HOST=127.0.0.1', 'PORT=18787', ''].join(
        '\n',
      ),
      'utf8',
    );
    const rootDir = join(workDir, 'opt');
    const result = spawnSync(
      process.execPath,
      [
        'deploy/ourtown-release.mjs',
        'deploy',
        artifact,
        '--root',
        rootDir,
        '--env-file',
        envFile,
        '--service',
        'none',
      ],
      {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        env: { ...process.env, OURTOWN_SERVICE_USER: '' },
      },
    );
    assert.notEqual(result.status, 0);
    assert.match(`${result.stdout}\n${result.stderr}`, /sha256 metadata missing/);
    assert.ok(!existsSync(join(rootDir, 'current')), 'current must not be created');
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});
