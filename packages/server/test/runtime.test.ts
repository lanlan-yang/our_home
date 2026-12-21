import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { TOWN_NAME, PLOT_COUNT } from '@our-town/simulation';
import { HealthResponseSchema, TownResponseSchema, type TownResponse } from '@our-town/protocol';
import { buildApp } from '../src/app.js';
import { DbClient } from '../src/db/client.js';

/**
 * 运行系统测试：从 HTTP 进入真实的 Fastify 进程与真实的临时 SQLite 数据目录，
 * 不 mock Repository、handler 或数据库；只通过外部可观察行为验收本票闭环。
 */

const SERVER_ENTRY = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const MIGRATE_ENTRY = fileURLToPath(new URL('../src/cli/migrate.ts', import.meta.url));
const TSX_ARGS = ['--experimental-sqlite', '--import', 'tsx'];

interface CliResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function runNode(entry: string, env: NodeJS.ProcessEnv): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...TSX_ARGS, entry], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code, stdout, stderr });
    });
  });
}

interface RunningServer {
  url: string;
  stop: () => Promise<void>;
}

function startServer(dataDir: string): Promise<RunningServer> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...TSX_ARGS, SERVER_ENTRY], {
      env: { ...process.env, DATA_DIR: dataDir, PORT: '0', HOST: '127.0.0.1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        reject(new Error(`server did not start in time; stderr: ${stderr}`));
      }
    }, 30_000);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      const match = /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(chunk);
      if (match !== null && !settled) {
        settled = true;
        clearTimeout(timer);
        const url = match[1]!;
        resolve({
          url,
          stop: async () => {
            if (child.exitCode !== null) {
              return;
            }
            const closed = new Promise<void>((done) => {
              child.once('close', () => {
                done();
              });
            });
            child.kill();
            await closed;
          },
        });
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(error);
      }
    });
    child.on('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`server exited early with code ${String(code)}; stderr: ${stderr}`));
      }
    });
  });
}

test('干净数据目录：显式迁移幂等，进程可服务，小镇空壳持久一致', async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'our-town-'));
  const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: dataDir };

  try {
    await t.test('显式迁移可以重复执行且不产生重复实体', async () => {
      const first = await runNode(MIGRATE_ENTRY, env);
      assert.equal(first.code, 0, first.stderr);
      assert.match(first.stdout, /schema version: 1\b/);
      assert.match(first.stdout, /applied: 1\b/);

      const second = await runNode(MIGRATE_ENTRY, env);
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
        assert.equal(firstTown.town.plots.length, PLOT_COUNT);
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

test('未迁移的数据目录会拒绝启动，而不是自动迁移', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'our-town-unmigrated-'));
  try {
    const result = await runNode(SERVER_ENTRY, { ...process.env, DATA_DIR: dataDir, PORT: '0' });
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
