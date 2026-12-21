import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { ADMIN_ENTRY, MIGRATE_ENTRY, runNode, startServer } from './harness.js';

/**
 * 真实浏览器端到端测试：使用系统已安装的 Chrome（playwright-core，不下载浏览器），
 * 从真实登录页完成“创建—激活—刷新页面后保持身份”，并检查 Cookie 对脚本不可见。
 */

const VITE_BIN = fileURLToPath(new URL('../../../node_modules/vite/bin/vite.js', import.meta.url));
const WEB_ROOT = fileURLToPath(new URL('../../web', import.meta.url));

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      probe.close(() => {
        resolve(port);
      });
    });
  });
}

interface RunningVite {
  url: string;
  stop: () => Promise<void>;
}

function startVite(port: number, serverOrigin: string): Promise<RunningVite> {
  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(
        process.execPath,
        [VITE_BIN, '--port', String(port), '--strictPort'],
        {
          cwd: WEB_ROOT,
          env: { ...process.env, SERVER_ORIGIN: serverOrigin },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
    } catch (error) {
      reject(error);
      return;
    }
    let output = '';
    let settled = false;
    const stop = async (): Promise<void> => {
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
    };
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        void stop();
        reject(new Error(`vite dev server did not start in time; output: ${output}`));
      }
    }, 30_000);

    const handleOutput = (): void => {
      if (settled) {
        return;
      }
      // Vite 输出带终端样式转义，先剥离再匹配本地地址。
      const plain = output.replace(/\u001b\[[0-9;]*m/g, '');
      const match = /http:\/\/localhost:\d+\//.exec(plain);
      if (match !== null) {
        settled = true;
        clearTimeout(timer);
        resolve({ url: match[0], stop });
      }
    };
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      output += chunk;
      handleOutput();
    });
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      output += chunk;
      handleOutput();
    });
    child.once('error', (error) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(error);
      }
    });
    child.once('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`vite exited early with code ${String(code)}; output: ${output}`));
      }
    });
  });
}

test('真实浏览器：仅用登录码激活、首次设置昵称，刷新后仍保持身份', { timeout: 120_000 }, async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'our-town-browser-'));
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  let vite: RunningVite | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: dataDir };
    const migrated = await runNode(MIGRATE_ENTRY, [], env);
    assert.equal(migrated.code, 0, migrated.stderr);
    const created = await runNode(ADMIN_ENTRY, ['create-resident'], env);
    assert.equal(created.code, 0, created.stderr);
    const code = /\[admin\] login code: (\S+)/.exec(created.stdout)?.[1];
    assert.ok(code, `missing login code in: ${created.stdout}`);

    server = await startServer(dataDir);
    vite = await startVite(await freePort(), server.url);
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--no-sandbox'] });
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(vite.url);

    // 登录页只有登录码输入与一个提交按钮，不存在注册入口。
    await page.locator('#login-code').waitFor();
    assert.equal(await page.locator('form input').count(), 1);
    assert.equal(await page.locator('a, button').filter({ hasText: /注册/ }).count(), 0);

    // 第一次只提交登录码：服务端要求首次设置昵称，界面出现昵称输入。
    await page.fill('#login-code', code);
    await page.getByRole('button', { name: '使用登录码进入' }).click();
    await page.locator('#login-nickname').waitFor();

    await page.fill('#login-nickname', '溪溪');
    await page.getByRole('button', { name: '完成激活' }).click();

    // 激活成功后显示当前镇民与 10 个地块。
    await page.locator('.identity strong').waitFor();
    assert.equal(await page.locator('.identity strong').textContent(), '溪溪');
    await page.locator('.plot').first().waitFor();
    assert.equal(await page.locator('.plot').count(), 10);

    // 前端脚本读不到会话 Cookie；浏览器中的两枚令牌都带 HttpOnly 与 Secure。
    // 用字符串表达式读取，避免服务端测试工程引入 DOM 类型库。
    assert.equal(await page.evaluate('document.cookie'), '');
    const cookies = await context.cookies();
    const sessionCookies = cookies
      .filter((cookie) => cookie.name.startsWith('ourtown_'))
      .sort((left, right) => left.name.localeCompare(right.name));
    assert.deepEqual(
      sessionCookies.map((cookie) => cookie.name),
      ['ourtown_access', 'ourtown_refresh'],
    );
    for (const cookie of sessionCookies) {
      assert.equal(cookie.httpOnly, true);
      assert.equal(cookie.secure, true);
      assert.equal(cookie.sameSite, 'Lax');
    }
    assert.equal(
      sessionCookies.find((cookie) => cookie.name === 'ourtown_refresh')?.path,
      '/api/v1/auth/refresh',
    );

    // 刷新页面后仍以同一身份可见。
    await page.reload();
    await page.locator('.identity strong').waitFor();
    assert.equal(await page.locator('.identity strong').textContent(), '溪溪');
    assert.equal(await page.locator('.plot').count(), 10);
  } finally {
    await browser?.close();
    await vite?.stop();
    await server?.stop();
    await rm(dataDir, { recursive: true, force: true });
  }
});
