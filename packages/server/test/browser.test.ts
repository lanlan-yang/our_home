import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright-core';
import { ADMIN_ENTRY, MIGRATE_ENTRY, runNode, startServer } from './harness.js';

/**
 * 真实浏览器端到端测试：使用系统已安装的 Chrome（playwright-core，不下载浏览器），
 * 从真实登录页完成“登录码—昵称—骨架化身选择”的首次激活，检查“我的形象”改选、
 * 刷新后保持、迁移后 avatar_id 为 NULL 的老镇民强制补选、预览与运行渲染逐像素一致、
 * 8 向走路动画播放、手机尺寸可区分 5 个骨架化身、非法更新被拒绝，
 * 以及小镇画布、水面切帧、镜头跟随和 Cookie 对脚本不可见。
 */

const VITE_BIN = fileURLToPath(new URL('../../../node_modules/vite/bin/vite.js', import.meta.url));
const WEB_ROOT = fileURLToPath(new URL('../../web', import.meta.url));

/** 浏览器端辅助函数：读取预览画布当前帧、校验动画哈希，并与小镇画布里的骨架化身逐像素比对。 */
const AVATAR_TEST_HELPERS = `
window.__avatarTest = {
  previewCanvas() {
    return document.querySelector('[data-avatar-preview]');
  },
  previewMeta() {
    const c = this.previewCanvas();
    if (!c) return null;
    return {
      characterId: c.dataset.characterId ?? null,
      direction: c.dataset.direction ?? null,
      frame: c.dataset.frame ?? null,
      width: c.width,
      height: c.height,
    };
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
  capturePreviewFrame() {
    const canvas = this.previewCanvas();
    if (!canvas) throw new Error('missing preview canvas');
    const img = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    return {
      characterId: canvas.dataset.characterId ?? null,
      direction: canvas.dataset.direction ?? null,
      frame: canvas.dataset.frame ?? null,
      width: canvas.width,
      height: canvas.height,
      data: Array.from(img.data),
    };
  },
  matchFrameInScene(captured, searchRadius = 48) {
    const scene = document.querySelector('#scene');
    if (!captured || !scene) return { matched: false, error: 'missing canvas or frame' };
    const sw = scene.width;
    const sh = scene.height;
    const s = scene.getContext('2d').getImageData(0, 0, sw, sh);
    // 运行时缩放 0.5：48×64 缩为 24×32，锚点 (24, 54.35) 向下取整缩为 (12, 27)。
    const scale = 0.5;
    const tw = Math.round(captured.width * scale);
    const th = Math.round(captured.height * scale);
    const anchorX = Math.floor(24 * scale);
    const anchorY = Math.floor(54.35 * scale);
    const pass = (dx, dy) => {
      let opaque = 0;
      let mismatches = 0;
      let sample = null;
      const originX = Math.round(sw / 2) - anchorX + dx;
      const originY = Math.round(sh / 2) - anchorY + dy;
      for (let y = 0; y < th; y += 1) {
        for (let x = 0; x < tw; x += 1) {
          const sourceX = Math.min(captured.width - 1, Math.floor(x / scale));
          const sourceY = Math.min(captured.height - 1, Math.floor(y / scale));
          const pi = (sourceY * captured.width + sourceX) * 4;
          if (captured.data[pi + 3] === 0) continue;
          opaque += 1;
          const tx = originX + x;
          const ty = originY + y;
          if (tx < 0 || tx >= sw || ty < 0 || ty >= sh) {
            mismatches += 1;
            continue;
          }
          const si = (ty * sw + tx) * 4;
          if (
            s.data[si] !== captured.data[pi] ||
            s.data[si + 1] !== captured.data[pi + 1] ||
            s.data[si + 2] !== captured.data[pi + 2]
          ) {
            mismatches += 1;
            if (sample === null) {
              sample = {
                x, y, tx, ty,
                expected: [captured.data[pi], captured.data[pi + 1], captured.data[pi + 2], captured.data[pi + 3]],
                actual: [s.data[si], s.data[si + 1], s.data[si + 2], s.data[si + 3]],
              };
            }
          }
        }
      }
      return { opaque, mismatches, dx, dy, sample };
    };
    let best = null;
    for (let dy = -searchRadius; dy <= searchRadius; dy += 1) {
      for (let dx = -searchRadius; dx <= searchRadius; dx += 1) {
        const result = pass(dx, dy);
        if (result.mismatches === 0) {
          return { matched: true, opaque: result.opaque, dx, dy };
        }
        if (best === null || result.mismatches < best.mismatches) best = result;
      }
    }
    return { matched: false, ...best };
  },
  matchAnyFrameInScene(frames, searchRadius = 48) {
    for (let i = 0; i < frames.length; i += 1) {
      const result = this.matchFrameInScene(frames[i], searchRadius);
      if (result.matched) {
        return { matched: true, index: i, frame: frames[i].frame, ...result };
      }
    }
    return { matched: false };
  },
};
`;

interface CapturedFrame {
  characterId: string | null;
  direction: string | null;
  frame: string | null;
  width: number;
  height: number;
  data: number[];
}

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

/** 等待预览画布加载并显示指定角色、朝向与帧号（默认第 0 帧）。 */
async function waitAndCapturePreviewFrame(
  page: Page,
  characterId: string,
  direction: string,
  frame = '0',
): Promise<CapturedFrame> {
  await page.waitForFunction(
    `(() => {
      const m = window.__avatarTest.previewMeta();
      return m !== null &&
        m.characterId === ${JSON.stringify(characterId)} &&
        m.direction === ${JSON.stringify(direction)} &&
        m.frame === ${JSON.stringify(frame)} &&
        window.__avatarTest.previewOpaqueCount() > 100;
    })()`,
    undefined,
    { timeout: 5000 },
  );
  return (await page.evaluate('window.__avatarTest.capturePreviewFrame()')) as CapturedFrame;
}

/** 采样当前预览画布在一段时间内播放的不同帧哈希数，确认 8 帧走路循环真的在动。 */
async function collectPreviewHashes(page: Page, durationMs = 700): Promise<Set<string>> {
  const hashes = new Set<string>();
  const deadline = Date.now() + durationMs;
  while (Date.now() < deadline) {
    const hash = (await page.evaluate('window.__avatarTest.previewHash()')) as string | null;
    if (hash !== null) hashes.add(hash);
    await page.waitForTimeout(45);
  }
  return hashes;
}

/** 采集指定角色在指定朝向下的全部 8 帧，供与小镇画布中的走路帧逐像素比对。 */
async function collectWalkFrames(
  page: Page,
  characterId: string,
  direction: string,
  minFrames = 4,
): Promise<CapturedFrame[]> {
  const byFrame = new Map<string, CapturedFrame>();
  const deadline = Date.now() + 2500;
  while (Date.now() < deadline && byFrame.size < 8) {
    const meta = (await page.evaluate('window.__avatarTest.previewMeta()')) as {
      characterId: string | null;
      direction: string | null;
      frame: string | null;
    } | null;
    if (
      meta !== null &&
      meta.characterId === characterId &&
      meta.direction === direction &&
      meta.frame !== null &&
      !byFrame.has(meta.frame)
    ) {
      const captured = (await page.evaluate(
        'window.__avatarTest.capturePreviewFrame()',
      )) as CapturedFrame;
      byFrame.set(meta.frame, captured);
    }
    await page.waitForTimeout(25);
  }
  assert.ok(
    byFrame.size >= minFrames,
    `预览 ${characterId}/${direction} 应播放至少 ${String(minFrames)} 帧，实际 ${String(byFrame.size)}`,
  );
  return [...byFrame.values()];
}

test('真实浏览器：首次激活选骨架化身、“我的形象”持久保存、走路动画与预览一致', { timeout: 180_000 }, async () => {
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
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => {
      pageErrors.push(error.message);
    });
    await page.goto(vite.url);

    // 登录页只有登录码输入与一个提交按钮，不存在注册入口。
    await page.locator('#login-code').waitFor();
    assert.equal(await page.locator('form input').count(), 1);
    assert.equal(await page.locator('a, button').filter({ hasText: /注册/ }).count(), 0);

    // 首次提交登录码：要求设置昵称并选择骨架化身，不再出现旧六项分层控件。
    await page.fill('#login-code', code);
    await page.getByRole('button', { name: '使用登录码进入', exact: true }).click();
    await page.locator('#login-nickname').waitFor();
    await page.locator('[data-avatar-preview]').waitFor();
    assert.equal(await page.locator('[data-avatar-id]').count(), 5);
    assert.equal(await page.locator('[data-field]').count(), 0);
    await page.fill('#login-nickname', '溪溪');

    // 预览画布加载后播放 8 向 × 8 帧走路循环。
    await waitAndCapturePreviewFrame(page, 'lowpoly-gardener-01', 'south', '0');
    const activationHashes = await collectPreviewHashes(page, 700);
    assert.ok(
      activationHashes.size >= 4,
      `首次激活预览应播放走路循环，只采样到 ${String(activationHashes.size)} 个不同帧`,
    );

    // 切换预览朝向到“东”，确认画面跟着切朝向。
    await page.locator('[data-preview-direction="east"]').click();
    await waitAndCapturePreviewFrame(page, 'lowpoly-gardener-01', 'east', '0');

    // 选择烘焙师（非默认角色），切回朝南并记录第 0 帧用于与小镇画布逐像素比对。
    await page.locator('[data-preview-direction="south"]').click();
    await page.locator('[data-avatar-id="lowpoly-baker-01"]').click();
    const bakerSouth0 = await waitAndCapturePreviewFrame(page, 'lowpoly-baker-01', 'south', '0');
    await page.getByRole('button', { name: '完成激活', exact: true }).click();

    // 激活成功后进入全屏自适应小镇画布。
    await page.locator('.identity strong').waitFor();
    assert.equal(await page.locator('.identity strong').textContent(), '溪溪');
    await page.locator('#scene[data-scene-ready="true"]').waitFor({ timeout: 30_000 });
    assert.equal(await page.locator('.plot').count(), 0);
    assert.equal(await page.locator('.town__ground').count(), 0);
    assert.equal(await page.locator('.town-hud').count(), 1);

    // 验证小镇画布里的烘焙师与预览朝南第 0 帧逐像素一致。
    const initialMatch = (await page.evaluate(
      `window.__avatarTest.matchFrameInScene(${JSON.stringify(bakerSouth0)})`,
    )) as { matched: boolean; opaque?: number; mismatches?: number };
    assert.equal(
      initialMatch.matched,
      true,
      `小镇画布里的骨架化身应与预览逐像素一致，实际 ${JSON.stringify(initialMatch)}`,
    );
    assert.ok((initialMatch.opaque ?? 0) > 100, '预览应包含完整的化身像素');

    // 1440×900 窗口下自适应视图为 480×300 @ 3x。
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

    // 缩放视口到 1920×1080：切到 480×270 @ 4x；缩回后恢复 480×300 @ 3x。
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

    // 打开“我的形象”，采集烘焙师朝东的走路帧，用于验证小镇运行时真的播放走路动画。
    await page.getByRole('button', { name: '我的形象', exact: true }).click();
    await page.locator('[role="dialog"][aria-label="我的形象"]').waitFor();
    assert.equal(await page.locator('[data-avatar-id]').count(), 5);
    assert.equal(await page.locator('[data-field]').count(), 0);
    assert.equal(
      await page.locator('[data-avatar-id="lowpoly-baker-01"]').getAttribute('aria-pressed'),
      'true',
    );
    await page.locator('[data-preview-direction="east"]').click();
    const bakerEast0 = await waitAndCapturePreviewFrame(page, 'lowpoly-baker-01', 'east', '0');
    const bakerEastFrames = await collectWalkFrames(page, 'lowpoly-baker-01', 'east', 4);
    const bakerEastMovingFrames = bakerEastFrames.filter((frame) => frame.frame !== '0');
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    await page.locator('[role="dialog"][aria-label="我的形象"]').waitFor({ state: 'detached' });

    // 按住 D 向东走：采样期间小镇画布应渲染朝东的运动走路帧（非第 0 帧），松开后回到朝东第 0 帧。
    await page.keyboard.down('d');
    let sawMovingWalkFrame = false;
    const walkDeadline = Date.now() + 900;
    while (Date.now() < walkDeadline && !sawMovingWalkFrame) {
      await page.waitForTimeout(45);
      const hit = (await page.evaluate(
        `window.__avatarTest.matchAnyFrameInScene(${JSON.stringify(bakerEastMovingFrames)})`,
      )) as { matched: boolean };
      if (hit.matched) sawMovingWalkFrame = true;
    }
    await page.keyboard.up('d');
    await page.waitForTimeout(150);
    assert.equal(sawMovingWalkFrame, true, '按 D 移动期间小镇画布应播放朝东走路帧');
    const bakerEastStopped = (await page.evaluate(
      `window.__avatarTest.matchFrameInScene(${JSON.stringify(bakerEast0)})`,
    )) as { matched: boolean; mismatches?: number };
    assert.equal(
      bakerEastStopped.matched,
      true,
      `松开 D 后应停在朝东第 0 帧并与预览一致，实际 ${JSON.stringify(bakerEastStopped)}`,
    );

    // 打开“我的形象”改选渔夫，先采集其朝东第 0 帧（switchLook 保留朝向）。
    await page.getByRole('button', { name: '我的形象', exact: true }).click();
    await page.locator('[role="dialog"][aria-label="我的形象"]').waitFor();
    await page.locator('[data-avatar-id="lowpoly-fisher-01"]').click();
    await page.locator('[data-preview-direction="east"]').click();
    const fisherEast0 = await waitAndCapturePreviewFrame(page, 'lowpoly-fisher-01', 'east', '0');

    // 浏览器内提交非法更新：未知 id、旧六项分层对象与夹带速度字段都被服务端拒绝。
    const invalidUpdate = (await page.evaluate(`(async () => {
      const invalidPayloads = [
        { avatar: 'ghost-01' },
        { avatar: { hairStyle: 'bun', hairColor: 'flax', facialHair: 'stubble', headwear: 'bunny-ears', outfit: 'tea', outfitColor: 'navy' } },
        { avatar: 'lowpoly-fisher-01', speed: 999 },
      ];
      const results = [];
      for (const payload of invalidPayloads) {
        const response = await fetch('/api/v1/me/avatar', {
          method: 'PUT',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(payload),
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
    await page.waitForTimeout(100);

    // 保存后小镇画布立刻换成渔夫（保持朝东）。
    const fisherMatch = (await page.evaluate(
      `window.__avatarTest.matchFrameInScene(${JSON.stringify(fisherEast0)})`,
    )) as { matched: boolean; mismatches?: number };
    assert.equal(
      fisherMatch.matched,
      true,
      `保存后小镇画布应立即换成渔夫并与预览一致，实际 ${JSON.stringify(fisherMatch)}`,
    );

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
    const countBackgroundPixels = (pixels: number[]): number =>
      countRgbaPixels(pixels, (red, green, blue) => red === 44 && green === 52 && blue === 38);
    const isStreamWater = (red: number, _green: number, blue: number): boolean =>
      blue >= 140 && blue - red >= 100;

    // 初始区域：屋顶、木料与溪水均可见，不露兜底底色。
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
    const initialWaterPixels = countRgbaPixels(initialPixels, isStreamWater);
    assert.ok(roofPixels > 500, `初始画面应能看到瓦顶房屋，青灰瓦片像素只有 ${String(roofPixels)}`);
    assert.ok(woodPixels > 800, `初始画面应能看到木屋与木料，深棕像素只有 ${String(woodPixels)}`);
    assert.ok(initialWaterPixels > 400, `初始画面左缘应能看到溪水，蓝绿像素只有 ${String(initialWaterPixels)}`);

    // 连续采样约 2 秒确认水面四帧流动。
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

    // 按 A 往西走确认相机跟随平移。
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

    // 走到东南角樱花道。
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

    // 再往西走到西岸枫林。
    await page.keyboard.down('a');
    await page.waitForTimeout(6700);
    await page.keyboard.up('a');
    await page.waitForTimeout(150);
    const westPixels = await readCanvasPixels();
    assert.equal(countBackgroundPixels(westPixels), 0, '西岸画面不应露出兜底底色');
    const maplePixels = countRgbaPixels(
      westPixels,
      (red, green, blue) => red > 180 && green > 40 && green < 150 && blue < 90 && red - blue > 110,
    );
    assert.ok(maplePixels > 500, `西岸应能看到枫林，橙红像素只有 ${String(maplePixels)}`);

    // 会话 Cookie 对前端脚本不可见，且具备安全属性。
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

    // 刷新页面：仍以渔夫身份与外观进入小镇，且与预览朝南第 0 帧逐像素一致。
    await page.reload();
    await page.locator('.identity strong').waitFor();
    assert.equal(await page.locator('.identity strong').textContent(), '溪溪');
    await page.locator('#scene[data-scene-ready="true"]').waitFor({ timeout: 30_000 });
    await page.getByRole('button', { name: '我的形象', exact: true }).click();
    await page.locator('[role="dialog"][aria-label="我的形象"]').waitFor();
    assert.equal(
      await page.locator('[data-avatar-id="lowpoly-fisher-01"]').getAttribute('aria-pressed'),
      'true',
    );
    const fisherSouth0 = await waitAndCapturePreviewFrame(page, 'lowpoly-fisher-01', 'south', '0');
    const persistedMatch = (await page.evaluate(
      `window.__avatarTest.matchFrameInScene(${JSON.stringify(fisherSouth0)})`,
    )) as { matched: boolean };
    assert.equal(persistedMatch.matched, true, '刷新后运行渲染仍与保存的渔夫预览一致');

    // 手机尺寸（390×844）：预览播放走路循环，5 个骨架化身全部可区分且无横向溢出。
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
    await waitAndCapturePreviewFrame(page, 'lowpoly-fisher-01', 'south', '0');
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

    const mobileWalkHashes = await collectPreviewHashes(page, 700);
    assert.ok(
      mobileWalkHashes.size >= 4,
      `手机尺寸预览应播放走路循环，只采样到 ${String(mobileWalkHashes.size)} 个不同帧`,
    );

    const catalogIds = [
      'lowpoly-gardener-01',
      'lowpoly-hiker-01',
      'lowpoly-fisher-01',
      'lowpoly-painter-01',
      'lowpoly-baker-01',
    ];
    const characterHashes = new Set<string>();
    for (const id of catalogIds) {
      await page.locator(`[data-avatar-id="${id}"]`).click();
      await waitAndCapturePreviewFrame(page, id, 'south', '0');
      const hash = (await page.evaluate('window.__avatarTest.previewHash()')) as string;
      characterHashes.add(hash);
    }
    assert.equal(characterHashes.size, 5, '手机尺寸下 5 个骨架化身的预览应全部可区分');

    // 模拟迁移后 avatar_id 为 NULL 的老镇民：刷新后强制补选且不能关闭、未选完前不进镇。
    const db = new DatabaseSync(join(dataDir, 'town.sqlite3'));
    try {
      db.prepare('UPDATE residents SET avatar_id = NULL').run();
    } finally {
      db.close();
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    await page.locator('[role="dialog"][aria-label="我的形象"]').waitFor();
    assert.equal(await page.getByRole('button', { name: '关闭', exact: true }).count(), 0);
    assert.equal(await page.locator('#scene').count(), 0);
    await page.locator('[data-avatar-id="lowpoly-painter-01"]').click();
    const painterSouth0 = await waitAndCapturePreviewFrame(page, 'lowpoly-painter-01', 'south', '0');
    await page.getByRole('button', { name: '保存形象', exact: true }).click();
    await page.locator('[role="dialog"][aria-label="我的形象"]').waitFor({ state: 'detached' });
    await page.locator('#scene[data-scene-ready="true"]').waitFor({ timeout: 30_000 });
    const painterMatch = (await page.evaluate(
      `window.__avatarTest.matchFrameInScene(${JSON.stringify(painterSouth0)})`,
    )) as { matched: boolean };
    assert.equal(painterMatch.matched, true, '补选画家后应进入小镇并渲染对应骨架化身');

    assert.deepEqual(pageErrors, []);
  } finally {
    await browser?.close();
    await vite?.stop();
    await server?.stop();
    await rm(dataDir, { recursive: true, force: true });
  }
});
