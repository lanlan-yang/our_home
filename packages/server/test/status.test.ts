import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { MIGRATE_ENTRY, STATUS_ENTRY, runNode, startServer } from './harness.js';

/** 状态命令只输出一行 JSON；取最后一行，避免 Node 实验性警告混入 stdout/stderr 时干扰解析。 */
function parseLastJsonLine(text: string): Record<string, any> {
  const lines = text.trim().split(/\r?\n/);
  return JSON.parse(lines[lines.length - 1] ?? '{}') as Record<string, any>;
}

test('运行状态命令：健康时返回 ok，服务不可用或未迁移时降级并非零退出', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'our-town-status-'));
  const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: dataDir };
  try {
    // 未迁移：数据库结构版本为 0，与代码期望不符。
    const unmigrated = await runNode(STATUS_ENTRY, ['--json'], { ...env, PORT: '1' });
    assert.equal(unmigrated.code, 1);
    const unmigratedReport = parseLastJsonLine(unmigrated.stdout);
    assert.equal(unmigratedReport.status, 'degraded');
    assert.equal(unmigratedReport.persistence.compatible, false);
    assert.equal(unmigratedReport.persistence.schemaVersion, 0);

    const migrated = await runNode(MIGRATE_ENTRY, [], env);
    assert.equal(migrated.code, 0, migrated.stderr);

    const server = await startServer(dataDir);
    const port = new URL(server.url).port;
    try {
      const healthy = await runNode(STATUS_ENTRY, ['--json'], { ...env, PORT: port });
      assert.equal(healthy.code, 0, healthy.stderr);
      const report = parseLastJsonLine(healthy.stdout);
      assert.equal(report.status, 'ok');
      // 开发仓库里没有发布包根目录的 release.json。
      assert.equal(report.release, null);
      assert.deepEqual(report.health, { reachable: true, status: 'ok', persistence: 'ready' });
      assert.deepEqual(report.persistence, {
        reachable: true,
        schemaVersion: 3,
        expectedSchemaVersion: 3,
        compatible: true,
      });
    } finally {
      await server.stop();
    }

    // 服务进程停止后健康检查不可达，状态命令降级并非零退出。
    const down = await runNode(STATUS_ENTRY, ['--json'], { ...env, PORT: port });
    assert.equal(down.code, 1);
    const downReport = parseLastJsonLine(down.stdout);
    assert.equal(downReport.status, 'degraded');
    assert.deepEqual(downReport.health, { reachable: false });

    const human = await runNode(STATUS_ENTRY, [], { ...env, PORT: port });
    assert.equal(human.code, 1);
    assert.match(human.stdout, /\[status\] health: unreachable/);
    assert.match(human.stdout, /\[status\] overall: degraded/);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
