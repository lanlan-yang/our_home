import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright-core';
import { ADMIN_ENTRY, MIGRATE_ENTRY, runNode, startServer } from './harness.js';

/**
 * 真实浏览器端到端测试：使用系统已安装的 Chrome（playwright-core，不下载浏览器），
 * 从真实登录页完成“登录码—昵称—化身选择”的首次激活，检查“我的形象”改选、刷新后保持、
 * 预览与小镇运行渲染逐像素一致、手机尺寸可区分保障项与非法更新被拒绝，以及小镇画布、
 * 水面切帧、镜头跟随和 Cookie 对脚本不可见。
 */

const VITE_BIN = fileURLToPath(new URL('../../../node_modules/vite/bin/vite.js', import.meta.url));
const WEB_ROOT = fileURLToPath(new URL('../../web', import.meta.url));

/** 浏览器端辅助函数：读取预览画布哈希并与小镇画布中的分层化身逐像素比对。 */
const AVATAR_TEST_HELPERS = `
window.__avatarTest = {
  previewCanvas() {
    return document.querySelector('[data-avatar-preview]');
  },
  previewHash() {
    const canvas = this.previewCanvas();
    if (!canvas) return null;
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let hash = 2166136261;
    for (let i = 0; i < data.length; i += 1) {
      hash ^= data[i];
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16);
  },
  previewOpaqueCount() {
    const canvas = this.previewCanvas();
    if (!canvas) return 0;
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] !== 0) count += 1;
    }
    return count;
  },
  matchCurrentPreview() {
    const preview = this.previewCanvas();
    const scene = document.querySelector('#scene');
    if (!preview || !scene) return { matched: false, error: 'missing canvas' };
    const p = preview.getContext('2d').getImageData(0, 0, preview.width, preview.height);
    const sw = scene.width;
    const sh = scene.height;
    const s = scene.getContext('2d').getImageData(0, 0, sw, sh);
    // 运行时渲染缩放 0.5：40×56 图缩为 20×28，锚点 (20,55) 缩为 (10,27)。
    const scale = 0.5;
    const tw = Math.round(preview.width * scale);
    const th = Math.round(preview.height * scale);
    const anchorX = Math.floor((preview.width >> 1) * scale);
    const anchorY = Math.floor((preview.height - 1) * scale);
    const pass = (dx, dy) => {
      let opaque = 0;
      let mismatches = 0;
      let sample = null;
      const originX = Math.round(sw / 2) - anchorX + dx;
      const originY = Math.round(sh / 2) - anchorY + dy;
      for (let y = 0; y < th; y += 1) {
        for (let x = 0; x < tw; x += 1) {
          const sourceX = Math.min(preview.width - 1, Math.floor(x / scale));
          const sourceY = Math.min(preview.height - 1, Math.floor(y / scale));
          const pi = (sourceY * preview.width + sourceX) * 4;
          if (p.data[pi + 3] === 0) continue;
          opaque += 1;
          const tx = originX + x;
          const ty = originY + y;
          if (tx < 0 || tx >= sw || ty < 0 || ty >= sh) {
            mismatches += 1;
            continue;
          }
          const si = (ty * sw + tx) * 4;
          if (
            s.data[si] !== p.data[pi] ||
            s.data[si + 1] !== p.data[pi + 1] ||
            s.data[si + 2] !== p.data[pi + 2]
          ) {
            mismatches += 1;
            if (sample === null) {
              sample = {
                x, y, tx, ty,
                expected: [p.data[pi], p.data[pi + 1], p.data[pi + 2], p.data[pi + 3]],
                actual: [s.data[si], s.data[si + 1], s.data[si + 2], s.data[si + 3]],
              };
            }
          }
        }
      }
      return { opaque, mismatches, dx, dy, sample };
    };
    let best = null;
    // 相机贴地图上边或侧边时会被边界夹住，化身不会正好落在画布正中，因此在中部 ±48 像素内找落点。
    for (let dy = -48; dy <= 48; dy += 1) {
      for (let dx = -48; dx <= 48; dx += 1) {
        const result = pass(dx, dy);
        if (result.mismatches === 0) {
          return { matched: true, opaque: result.opaque, dx, dy };
        }
        if (best === null || result.mismatches < best.mismatches) best = result;
      }
    }
    return { matched: false, ...best };
  },
};
`;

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
      child = spawn(process.execPath, [VITE_BIN, '--port', String(port), '--strictPort'], {
        cwd: WEB_ROOT,
        env: { ...process.env, SERVER_ORIGIN: serverOrigin },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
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

/** 在页面上点击指定标签的化身选项，并等待预览画布重绘出不同的像素哈希。 */
async function clickOptionAndWaitPreview(page: Page, label: string): Promise<string> {
  const before = (await page.evaluate('window.__avatarTest.previewHash()')) as string | null;
  await page.getByRole('button', { name: label, exact: true }).click();
  await page.waitForFunction(
    `(() => {
      const h = window.__avatarTest.previewHash();
      return h !== null && h !== ${JSON.stringify(before)} && window.__avatarTest.previewOpaqueCount() > 0;
    })()`,
    undefined,
    { timeout: 5000 },
  );
  return (await page.evaluate('window.__avatarTest.previewHash()')) as string;
}

/** 等待预览画布至少画出不透明像素。 */
async function waitPreviewReady(page: Page): Promise<void> {
  await page.waitForFunction(
    'window.__avatarTest.previewOpaqueCount() > 100',
    undefined,
    { timeout: 5000 },
  );
}

test('真实浏览器：首次激活选化身、“我的形象”持久保存且预览与运行渲染一致', { timeout: 180_000 }, async () => {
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
    // 固定 1440×900 窗口：自适应视图落在 480×300 @ 3x，正好铺满整个视口。
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.addInitScript({ content: AVATAR_TEST_HELPERS });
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

    // 第一次只提交登录码：首次激活必须设置昵称并完成化身选择。
    await page.fill('#login-code', code);
    await page.getByRole('button', { name: '使用登录码进入', exact: true }).click();
    await page.locator('#login-nickname').waitFor();
    await page.locator('[data-avatar-preview]').waitFor();
    await page.fill('#login-nickname', '溪溪');
    await waitPreviewReady(page);

    // 在首次激活页选一套特征明显的分层化身，并记录预览哈希。
    await clickOptionAndWaitPreview(page, '及肩长发');
    await clickOptionAndWaitPreview(page, '亚麻褐');
    await clickOptionAndWaitPreview(page, '络腮胡');
    await clickOptionAndWaitPreview(page, '兔耳发箍');
    await clickOptionAndWaitPreview(page, '茶客长衫');
    const initialAvatarHash = await clickOptionAndWaitPreview(page, '紫褐');
    await page.getByRole('button', { name: '完成激活', exact: true }).click();

    // 激活成功后显示当前镇民与就绪的全屏自适应小镇画布，不再出现 CSS 网格地块占位。
    await page.locator('.identity strong').waitFor();
    assert.equal(await page.locator('.identity strong').textContent(), '溪溪');
    await page.locator('#scene[data-scene-ready="true"]').waitFor({ timeout: 30_000 });
    assert.equal(await page.locator('.plot').count(), 0);
    assert.equal(await page.locator('.town__ground').count(), 0);
    assert.equal(await page.locator('.town-hud').count(), 1);

    // 1440×900 窗口下自适应视图为 480×300 @ 3x：画布 CSS 尺寸正好铺满整个视口，内部按逻辑分辨率绘制。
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
      rectTop: number;
      rectBottom: number;
      imageRendering: string;
    }
    const canvasInfo = (await page.evaluate(`(() => {
      const canvas = document.querySelector('#scene');
      if (canvas === null) throw new Error('找不到小镇画布');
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
        rectTop: rect.top,
        rectBottom: rect.bottom,
        imageRendering: getComputedStyle(canvas).imageRendering,
      };
    })()`)) as CanvasInfo;
    assert.equal(canvasInfo.width, 480);
    assert.equal(canvasInfo.height, 300);
    assert.equal(canvasInfo.cssWidth, '1440px');
    assert.equal(canvasInfo.cssHeight, '900px');
    assert.equal(canvasInfo.clientWidth, 1440);
    assert.equal(canvasInfo.clientHeight, 900);
    assert.equal(canvasInfo.rectWidth, 1440);
    assert.equal(canvasInfo.rectHeight, 900);
    assert.equal(canvasInfo.rectLeft, 0);
    assert.equal(canvasInfo.rectRight, 1440);
    assert.equal(canvasInfo.rectTop, 0);
    assert.equal(canvasInfo.rectBottom, 900);
    assert.equal(canvasInfo.imageRendering, 'pixelated');

    // 缩放视口到 1920×1080：自适应视图切到 480×270 @ 4x，仍铺满整个视口；缩回后恢复 480×300 @ 3x。
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForFunction(
      `(() => {
        const canvas = document.querySelector('#scene');
        return canvas !== null && canvas.width === 480 && canvas.height === 270 &&
          canvas.style.width === '1920px' && canvas.style.height === '1080px';
      })()`,
      undefined,
      { timeout: 5000 },
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForFunction(
      `(() => {
        const canvas = document.querySelector('#scene');
        return canvas !== null && canvas.width === 480 && canvas.height === 300 &&
          canvas.style.width === '1440px' && canvas.style.height === '900px';
      })()`,
      undefined,
      { timeout: 5000 },
    );

    // 打开“我的形象”：预览与激活时选择的化身为同一套图，且小镇运行渲染与预览逐像素一致。
    await page.getByRole('button', { name: '我的形象', exact: true }).click();
    await page.locator('[role="dialog"][aria-label="我的形象"]').waitFor();
    await page.waitForFunction(
      `(() => {
        const t = window.__avatarTest;
        return t.previewHash() === ${JSON.stringify(initialAvatarHash)} && t.previewOpaqueCount() > 100;
      })()`,
      undefined,
      { timeout: 5000 },
    );
    const initialMatch = (await page.evaluate('window.__avatarTest.matchCurrentPreview()')) as {
      matched: boolean;
      opaque?: number;
      mismatches?: number;
    };
    assert.equal(
      initialMatch.matched,
      true,
      `小镇画布里的化身应与预览逐像素一致，实际 ${JSON.stringify(initialMatch)}`,
    );
    assert.ok((initialMatch.opaque ?? 0) > 100, '预览应包含完整的化身像素');

    // 在“我的形象”改选发型、胡须与衣服主色，保存后运行渲染立即换成新形象。
    await clickOptionAndWaitPreview(page, '高丸子头');
    await clickOptionAndWaitPreview(page, '胡茬');
    const updatedAvatarHash = await clickOptionAndWaitPreview(page, '藏青');
    assert.notEqual(updatedAvatarHash, initialAvatarHash);

    // 浏览器内提交非法更新：未知目录项与夹带速度字段都被服务端拒绝，不改动已保存形象。
    const invalidUpdate = (await page.evaluate(`(async () => {
      const invalidPayloads = [
        { hairStyle: 'mohawk', hairColor: 'flax', facialHair: 'stubble', headwear: 'bunny-ears', outfit: 'tea', outfitColor: 'navy' },
        { hairStyle: 'bun', hairColor: 'flax', facialHair: 'stubble', headwear: 'bunny-ears', outfit: 'tea', outfitColor: 'navy', speed: 999 },
      ];
      const results = [];
      for (const avatar of invalidPayloads) {
        const response = await fetch('/api/v1/me/avatar', {
          method: 'PUT',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify({ avatar }),
        });
        results.push({ status: response.status, body: await response.json() });
      }
      return results;
    })()`)) as Array<{ status: number; body: { error: string } }>;
    for (const result of invalidUpdate) {
      assert.equal(result.status, 400);
      assert.equal(result.body.error, 'avatar_invalid');
    }

    await page.getByRole('button', { name: '保存形象', exact: true }).click();
    await page.locator('[role="dialog"][aria-label="我的形象"]').waitFor({ state: 'detached' });

    // 重新打开“我的形象”：预览与小镇运行渲染都已经是保存后的新形象。
    await page.getByRole('button', { name: '我的形象', exact: true }).click();
    await page.locator('[role="dialog"][aria-label="我的形象"]').waitFor();
    await page.waitForFunction(
      `(() => {
        const t = window.__avatarTest;
        return t.previewHash() === ${JSON.stringify(updatedAvatarHash)} && t.previewOpaqueCount() > 100;
      })()`,
      undefined,
      { timeout: 5000 },
    );
    const updatedMatch = (await page.evaluate('window.__avatarTest.matchCurrentPreview()')) as {
      matched: boolean;
      opaque?: number;
      mismatches?: number;
    };
    assert.equal(
      updatedMatch.matched,
      true,
      `保存后小镇画布应与新预览逐像素一致，实际 ${JSON.stringify(updatedMatch)}`,
    );
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    await page.locator('[role="dialog"][aria-label="我的形象"]').waitFor({ state: 'detached' });

    // 读取画布指定区域的像素快照；比较前后快照里颜色发生变化的像素数。
    const readCanvasRegion = (x: number, y: number, width: number, height: number): Promise<number[]> =>
      page.evaluate(`(() => {
        const canvas = document.querySelector('#scene');
        if (canvas === null) throw new Error('找不到小镇画布');
        const ctx = canvas.getContext('2d');
        if (ctx === null) throw new Error('画布没有 2D 上下文');
        return Array.from(ctx.getImageData(${String(x)}, ${String(y)}, ${String(width)}, ${String(height)}).data);
      })()`) as Promise<number[]>;
    const readCanvasPixels = (): Promise<number[]> => readCanvasRegion(0, 0, 480, 300);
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
    // 按红绿蓝三通道条件统计画布像素数（忽略透明度），用来识别屋顶、木料、樱花、枫叶与溪水。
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
    // 溪水判据：蓝通道明显高于红通道的青蓝色，避开草地、石板与木料。
    const isStreamWater = (red: number, _green: number, blue: number): boolean =>
      blue >= 140 && blue - red >= 100;

    // 初始画面：东岸北部主街西段应同时看到两栋房屋的屋顶与木料、溪水，且不露兜底底色。
    const initialPixels = await readCanvasPixels();
    assert.equal(countBackgroundPixels(initialPixels), 0, '初始画面不应露出兜底底色');
    // 青灰瓦顶：偏暗的青蓝/青灰色，红色明显低于蓝绿，避开溪水与草地。
    const roofPixels = countRgbaPixels(
      initialPixels,
      (red, green, blue) =>
        red >= 40 && red < 110 && green >= 70 && green < 150 && blue >= 85 && blue < 160 && blue >= green,
    );
    // 深棕木料：红高于绿、绿又略高于蓝，覆盖木屋立面、门窗与栅栏。
    const woodPixels = countRgbaPixels(
      initialPixels,
      (red, green, blue) =>
        red >= 70 && red <= 170 && green >= 20 && green <= 100 && blue <= 80 && red - green >= 30 && green - blue >= 5,
    );
    const initialWaterPixels = countRgbaPixels(initialPixels, isStreamWater);
    assert.ok(roofPixels > 500, `初始画面应能看到瓦顶房屋，青灰瓦片像素只有 ${String(roofPixels)}`);
    assert.ok(woodPixels > 800, `初始画面应能看到木屋与木料，深棕像素只有 ${String(woodPixels)}`);
    assert.ok(initialWaterPixels > 400, `初始画面左缘应能看到溪水，蓝绿像素只有 ${String(initialWaterPixels)}`);

    // 初始画面里溪水在画面偏左区域；连续采样约 2 秒，确认四帧水面在切帧流动。
    const readWaterWindow = (): Promise<number[]> => readCanvasRegion(44, 30, 44, 75);
    const waterBaseline = await readWaterWindow();
    let maxWaterChanged = 0;
    const waterDeadline = Date.now() + 2000;
    while (Date.now() < waterDeadline && maxWaterChanged <= 15) {
      await page.waitForTimeout(40);
      const sample = await readWaterWindow();
      maxWaterChanged = Math.max(maxWaterChanged, countChangedPixels(waterBaseline, sample));
    }
    assert.ok(maxWaterChanged > 15, '溪水应在四帧之间循环切帧，画面里的水面应发生变化');

    // 初始相机贴在东岸右缘，按 A 往西走：镜头跟随化身，按住约半秒后地面应大幅位移，画布像素明显变化。
    const beforePan = await readCanvasPixels();
    await page.keyboard.down('a');
    await page.waitForTimeout(500);
    await page.keyboard.up('a');
    await page.waitForTimeout(120);
    const afterPan = await readCanvasPixels();
    assert.ok(
      countChangedPixels(beforePan, afterPan) > 3000,
      '按 A 后画布像素应有大幅变化，说明相机已平移',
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
    // 樱花粉：高红、高蓝、红明显压过绿，和东岸粉白花瓣的暖粉色一致。
    const sakuraPixels = countRgbaPixels(
      southEastPixels,
      (red, green, blue) => red > 220 && blue > 150 && red - green > 30,
    );
    assert.ok(sakuraPixels > 500, `东南角应能看到樱花道，粉色像素只有 ${String(sakuraPixels)}`);

    // 再按住 A 往西走到西岸枫林（约 6.7 秒，补偿前面 0.7 秒东移）：橙红枫叶应出现成片像素，且不露兜底底色。
    await page.keyboard.down('a');
    await page.waitForTimeout(6700);
    await page.keyboard.up('a');
    await page.waitForTimeout(150);
    const westPixels = await readCanvasPixels();
    assert.equal(countBackgroundPixels(westPixels), 0, '西岸画面不应露出兜底底色');
    // 枫叶橙红：红高、蓝低、红远高于蓝，绿落在橙红过渡区间。
    const maplePixels = countRgbaPixels(
      westPixels,
      (red, green, blue) => red > 180 && green > 40 && green < 150 && blue < 90 && red - blue > 110,
    );
    assert.ok(maplePixels > 500, `西岸应能看到枫林，橙红像素只有 ${String(maplePixels)}`);

    // 前端脚本读不到会话 Cookie；浏览器中的两枚令牌都带 HttpOnly 与 Secure。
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

    // 刷新页面后仍以同一身份与同一化身形象可见，画布重新就绪，仍无旧地块占位。
    await page.reload();
    await page.locator('.identity strong').waitFor();
    assert.equal(await page.locator('.identity strong').textContent(), '溪溪');
    await page.locator('#scene[data-scene-ready="true"]').waitFor({ timeout: 30_000 });
    assert.equal(await page.locator('#scene').count(), 1);
    assert.equal(await page.locator('.plot').count(), 0);
    await page.getByRole('button', { name: '我的形象', exact: true }).click();
    await page.locator('[role="dialog"][aria-label="我的形象"]').waitFor();
    await page.waitForFunction(
      `(() => {
        const t = window.__avatarTest;
        return t.previewHash() === ${JSON.stringify(updatedAvatarHash)} && t.previewOpaqueCount() > 100;
      })()`,
      undefined,
      { timeout: 5000 },
    );
    // 保存过的选项在刷新后仍处于选中状态。
    assert.equal(
      await page.locator('[data-field="hairStyle"][data-option="bun"]').getAttribute('aria-pressed'),
      'true',
    );
    assert.equal(
      await page.locator('[data-field="facialHair"][data-option="stubble"]').getAttribute('aria-pressed'),
      'true',
    );
    assert.equal(
      await page.locator('[data-field="outfitColor"][data-option="navy"]').getAttribute('aria-pressed'),
      'true',
    );
    const persistedMatch = (await page.evaluate('window.__avatarTest.matchCurrentPreview()')) as {
      matched: boolean;
    };
    assert.equal(persistedMatch.matched, true, '刷新后运行渲染仍与保存的化身预览一致');

    // 手机尺寸：预览与选项都完整可见，并能区分短发/长发/发髻以及无胡须/胡茬/络腮胡。
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    await page.locator('[role="dialog"][aria-label="我的形象"]').waitFor({ state: 'detached' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(
      `(() => {
        const canvas = document.querySelector('#scene');
        return canvas !== null && canvas.width === 390 && canvas.height === 844;
      })()`,
      undefined,
      { timeout: 5000 },
    );
    await page.getByRole('button', { name: '我的形象', exact: true }).click();
    await page.locator('[role="dialog"][aria-label="我的形象"]').waitFor();
    await waitPreviewReady(page);
    interface MobilePanelInfo {
      innerWidth: number;
      previewWidth: number;
      previewHeight: number;
      previewLeft: number;
      previewRight: number;
      panelLeft: number;
      panelRight: number;
      scrollWidth: number;
      imageRendering: string;
    }
    const mobileInfo = (await page.evaluate(`(() => {
      const preview = document.querySelector('[data-avatar-preview]');
      const panel = document.querySelector('.avatar-panel');
      if (preview === null || panel === null) throw new Error('找不到化身预览或面板');
      const previewRect = preview.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      return {
        innerWidth: window.innerWidth,
        previewWidth: previewRect.width,
        previewHeight: previewRect.height,
        previewLeft: previewRect.left,
        previewRight: previewRect.right,
        panelLeft: panelRect.left,
        panelRight: panelRect.right,
        scrollWidth: document.documentElement.scrollWidth,
        imageRendering: getComputedStyle(preview).imageRendering,
      };
    })()`)) as MobilePanelInfo;
    assert.equal(mobileInfo.innerWidth, 390);
    assert.ok(mobileInfo.previewWidth >= 120, `手机预览宽度应至少 120px，实际 ${String(mobileInfo.previewWidth)}`);
    assert.ok(mobileInfo.previewHeight >= 160, `手机预览高度应至少 160px，实际 ${String(mobileInfo.previewHeight)}`);
    assert.ok(mobileInfo.previewLeft >= 0 && mobileInfo.previewRight <= mobileInfo.innerWidth, '手机预览应完整在视口内');
    assert.ok(mobileInfo.panelLeft >= 0 && mobileInfo.panelRight <= mobileInfo.innerWidth, '手机面板不应横向溢出');
    assert.ok(mobileInfo.scrollWidth <= mobileInfo.innerWidth, '手机页面不应出现横向滚动溢出');
    assert.equal(mobileInfo.imageRendering, 'pixelated');

    const hairHashes = new Set<string>();
    hairHashes.add(await clickOptionAndWaitPreview(page, '利落短发'));
    hairHashes.add(await clickOptionAndWaitPreview(page, '及肩长发'));
    hairHashes.add(await clickOptionAndWaitPreview(page, '高丸子头'));
    assert.equal(hairHashes.size, 3, '手机尺寸下短发/长发/发髻的预览应能区分');

    const facialHairHashes = new Set<string>();
    facialHairHashes.add(await clickOptionAndWaitPreview(page, '无胡须'));
    facialHairHashes.add(await clickOptionAndWaitPreview(page, '胡茬'));
    facialHairHashes.add(await clickOptionAndWaitPreview(page, '络腮胡'));
    assert.equal(facialHairHashes.size, 3, '手机尺寸下无胡须/胡茬/明显胡须的预览应能区分');

    // 激活、改选、刷新、手机操作全程不允许有未捕获的页面异常。
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser?.close();
    await vite?.stop();
    await server?.stop();
    await rm(dataDir, { recursive: true, force: true });
  }
});
