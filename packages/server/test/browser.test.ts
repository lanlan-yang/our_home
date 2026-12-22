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
    // 固定一个足够放下 4 倍画布（1280×720）的窗口，校验整数倍清晰显示。
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    // 收集页面未捕获异常，激活与操作画布全程都不允许出现。
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => {
      pageErrors.push(error.message);
    });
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

    // 激活成功后显示当前镇民与就绪的 320×180 小镇画布，不再出现 CSS 网格地块占位。
    await page.locator('.identity strong').waitFor();
    assert.equal(await page.locator('.identity strong').textContent(), '溪溪');
    await page.locator('#scene[data-scene-ready="true"]').waitFor({ timeout: 30_000 });
    assert.equal(await page.locator('.plot').count(), 0);
    assert.equal(await page.locator('.town__ground').count(), 0);

    // 画布内部像素固定 320×180，窗口 1440×900 下按 4 倍显示为 1280×720，且像素边缘锐利。
    // 用字符串表达式读取 DOM，避免服务端测试工程引入 DOM 类型库。
    interface CanvasInfo {
      width: number;
      height: number;
      cssWidth: string;
      cssHeight: string;
      clientWidth: number;
      clientHeight: number;
      rectWidth: number;
      rectHeight: number;
      rectLeft: number;
      rectRight: number;
      imageRendering: string;
    }
    const canvasInfo = (await page.evaluate(`(() => {
      const canvas = document.querySelector('#scene');
      if (canvas === null) {
        throw new Error('找不到小镇画布');
      }
      const rect = canvas.getBoundingClientRect();
      return {
        width: canvas.width,
        height: canvas.height,
        cssWidth: canvas.style.width,
        cssHeight: canvas.style.height,
        clientWidth: canvas.clientWidth,
        clientHeight: canvas.clientHeight,
        rectWidth: rect.width,
        rectHeight: rect.height,
        rectLeft: rect.left,
        rectRight: rect.right,
        imageRendering: getComputedStyle(canvas).imageRendering,
      };
    })()`)) as CanvasInfo;
    assert.equal(canvasInfo.width, 320);
    assert.equal(canvasInfo.height, 180);
    assert.equal(canvasInfo.cssWidth, '1280px');
    assert.equal(canvasInfo.cssHeight, '720px');
    // 内容盒也必须正好是整数倍，边框或内边距会把 320×180 压成非整数缩放。
    assert.equal(canvasInfo.clientWidth, 1280);
    assert.equal(canvasInfo.clientHeight, 720);
    assert.equal(canvasInfo.rectWidth, 1280);
    assert.equal(canvasInfo.rectHeight, 720);
    // 画布必须完整落在页面内容区内，不能因为内边距而横向溢出。
    assert.ok(canvasInfo.rectLeft >= 0, '画布左缘不应溢出视口');
    assert.ok(canvasInfo.rectRight <= 1440, '画布右缘不应溢出视口');
    assert.equal(canvasInfo.imageRendering, 'pixelated');

    // 读取画布指定区域的像素快照；比较前后快照里颜色发生变化的像素数。
    const readCanvasRegion = (x: number, y: number, width: number, height: number): Promise<number[]> =>
      page.evaluate(`(() => {
        const canvas = document.querySelector('#scene');
        if (canvas === null) {
          throw new Error('找不到小镇画布');
        }
        const ctx = canvas.getContext('2d');
        if (ctx === null) {
          throw new Error('画布没有 2D 上下文');
        }
        return Array.from(ctx.getImageData(${String(x)}, ${String(y)}, ${String(width)}, ${String(height)}).data);
      })()`) as Promise<number[]>;
    const readCanvasPixels = (): Promise<number[]> => readCanvasRegion(0, 0, 320, 180);
    const countChangedPixels = (before: number[], after: number[]): number => {
      let changed = 0;
      for (let i = 0; i < before.length; i += 4) {
        if (
          before[i] !== after[i] ||
          before[i + 1] !== after[i + 1] ||
          before[i + 2] !== after[i + 2] ||
          before[i + 3] !== after[i + 3]
        ) {
          changed++;
        }
      }
      return changed;
    };

    // 初始相机画面左缘能看到溪水；连续采样约 2 秒，确认四帧水面在切帧流动。
    // 按 RGBA 四通道条件统计画布像素数，用来识别屋顶、木料、樱花、枫叶与溪水。
    const countRgbaPixels = (
      pixels: number[],
      match: (red: number, green: number, blue: number) => boolean,
    ): number => {
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (match(pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0)) count++;
      }
      return count;
    };
    // 场景兜底底色（packRgba(44, 52, 38)）不该出现在任何一帧里。
    const countBackgroundPixels = (pixels: number[]): number =>
      countRgbaPixels(pixels, (red, green, blue) => red === 44 && green === 52 && blue === 38);

    // 初始画面：东岸北部主街西段应同时看到两栋房屋的屋顶与木料、溪水，且不露兜底底色。
    const initialPixels = await readCanvasPixels();
    assert.equal(countBackgroundPixels(initialPixels), 0, '初始画面不应露出兜底底色');
    const roofPixels = countRgbaPixels(
      initialPixels,
      (red, green, blue) =>
        red >= 40 && red < 110 && green >= 70 && green < 150 && blue >= 85 && blue < 160 && blue >= green,
    );
    const woodPixels = countRgbaPixels(
      initialPixels,
      (red, green, blue) =>
        red >= 70 && red <= 170 && green >= 20 && green <= 100 && blue <= 80 && red - green >= 30 && green - blue >= 5,
    );
    const initialWaterPixels = countRgbaPixels(
      initialPixels,
      (red, _green, blue) => blue >= 140 && blue - red >= 100,
    );
    assert.ok(roofPixels > 500, `初始画面应能看到瓦顶房屋，青灰瓦片像素只有 ${String(roofPixels)}`);
    assert.ok(woodPixels > 800, `初始画面应能看到木屋与木料，深棕像素只有 ${String(woodPixels)}`);
    assert.ok(initialWaterPixels > 400, `初始画面左缘应能看到溪水，蓝绿像素只有 ${String(initialWaterPixels)}`);

    // 初始相机画面左缘能看到溪水；连续采样约 2 秒，确认四帧水面在切帧流动。
    const readWaterWindow = (): Promise<number[]> => readCanvasRegion(0, 0, 14, 60);
    const waterBaseline = await readWaterWindow();
    let maxWaterChanged = 0;
    const waterDeadline = Date.now() + 2000;
    while (Date.now() < waterDeadline && maxWaterChanged <= 15) {
      await page.waitForTimeout(40);
      const sample = await readWaterWindow();
      maxWaterChanged = Math.max(maxWaterChanged, countChangedPixels(waterBaseline, sample));
    }
    assert.ok(maxWaterChanged > 15, '溪水应在四帧之间循环切帧，画面左缘水面应发生变化');

    // 按 D 平移相机：阻尼起速后按住约半秒，地面应大幅位移，画布像素明显变化。
    const beforePan = await readCanvasPixels();
    await page.keyboard.down('d');
    await page.waitForTimeout(500);
    await page.keyboard.up('d');
    // 松手后等动画循环再画出一帧，确保读到的是平移后的画面。
    await page.waitForTimeout(120);
    const afterPan = await readCanvasPixels();
    // 溪水切帧只会改动少量水面像素；整屏大幅变化说明相机确实平移了。
    assert.ok(
      countChangedPixels(beforePan, afterPan) > 3000,
      '按 D 后画布像素应有大幅变化，说明相机已平移',
    );

    // 按住 D+S 走到地图东南角：东岸南部的樱花道应出现成片粉色，且仍不露兜底底色。
    await page.keyboard.down('d');
    await page.keyboard.down('s');
    await page.waitForTimeout(7000);
    await page.keyboard.up('d');
    await page.keyboard.up('s');
    await page.waitForTimeout(150);
    const southEastPixels = await readCanvasPixels();
    assert.equal(countBackgroundPixels(southEastPixels), 0, '东南角画面不应露出兜底底色');
    const sakuraPixels = countRgbaPixels(
      southEastPixels,
      (red, green, blue) => red > 220 && blue > 150 && red - green > 30,
    );
    assert.ok(sakuraPixels > 500, `东南角应能看到樱花道，粉色像素只有 ${String(sakuraPixels)}`);

    // 再按住 A 走到地图西南角：西岸枫林应出现成片橙红，溪流仍可辨认。
    await page.keyboard.down('a');
    await page.waitForTimeout(6000);
    await page.keyboard.up('a');
    await page.waitForTimeout(150);
    const southWestPixels = await readCanvasPixels();
    assert.equal(countBackgroundPixels(southWestPixels), 0, '西南角画面不应露出兜底底色');
    const maplePixels = countRgbaPixels(
      southWestPixels,
      (red, green, blue) => red > 180 && green > 40 && green < 150 && blue < 90 && red - blue > 110,
    );
    assert.ok(maplePixels > 500, `西南角应能看到枫林，橙红像素只有 ${String(maplePixels)}`);
    const streamPixels = countRgbaPixels(
      southWestPixels,
      (red, _green, blue) => blue >= 140 && blue - red >= 100,
    );
    assert.ok(streamPixels > 1000, `西南角溪流蓝绿像素太少：${String(streamPixels)}`);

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

    // 刷新页面后仍以同一身份可见，画布重新就绪，仍无旧地块占位。
    await page.reload();
    await page.locator('.identity strong').waitFor();
    assert.equal(await page.locator('.identity strong').textContent(), '溪溪');
    await page.locator('#scene[data-scene-ready="true"]').waitFor({ timeout: 30_000 });
    assert.equal(await page.locator('#scene').count(), 1);
    assert.equal(await page.locator('.plot').count(), 0);
    // 激活、平移与刷新全程不允许有未捕获的页面异常。
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser?.close();
    await vite?.stop();
    await server?.stop();
    await rm(dataDir, { recursive: true, force: true });
  }
});
