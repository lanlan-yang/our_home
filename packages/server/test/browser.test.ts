import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { ADMIN_ENTRY, MIGRATE_ENTRY, runNode, startServer } from './harness.js';

/**
 * 真实浏览器端到端测试：使用系统已安装的 Chrome（playwright-core，不下载浏览器），
 * 从真实登录页完成“创建—激活—刷新页面后保持身份”，并检查小镇画布、本地玩家化身的
 * 显示尺寸、走路动画与屏幕像素稳定性，以及 Cookie 对脚本不可见。
 */

const VITE_BIN = fileURLToPath(new URL('../../../node_modules/vite/bin/vite.js', import.meta.url));
const WEB_ROOT = fileURLToPath(new URL('../../web', import.meta.url));
const AVATAR_ATLAS_PATH = new URL(
  '../../town-view/assets/characters/lowpoly-gardener-01/atlas.png',
  import.meta.url,
);

interface AvatarMatch {
  row: number;
  column: number;
  originX: number;
  originY: number;
  width: number;
  height: number;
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
    // 固定 1440×900 窗口：自适应视图落在 480×300 @ 3x，正好铺满整个视口。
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

    // 激活成功后显示当前镇民与就绪的全屏自适应小镇画布，不再出现 CSS 网格地块占位。
    await page.locator('.identity strong').waitFor();
    assert.equal(await page.locator('.identity strong').textContent(), '溪溪');
    await page.locator('#scene[data-scene-ready="true"]').waitFor({ timeout: 30_000 });
    assert.equal(await page.locator('.plot').count(), 0);
    assert.equal(await page.locator('.town__ground').count(), 0);
    assert.equal(await page.locator('.town-hud').count(), 1);

    // 1440×900 窗口下自适应视图为 480×300 @ 3x：画布 CSS 尺寸正好铺满整个视口，内部按逻辑分辨率绘制。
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
      rectTop: number;
      rectBottom: number;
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
        rectTop: rect.top,
        rectBottom: rect.bottom,
        imageRendering: getComputedStyle(canvas).imageRendering,
      };
    })()`)) as CanvasInfo;
    assert.equal(canvasInfo.width, 480);
    assert.equal(canvasInfo.height, 300);
    assert.equal(canvasInfo.cssWidth, '1440px');
    assert.equal(canvasInfo.cssHeight, '900px');
    // 内容盒也必须正好是整数倍，边框或内边距会把 3 倍缩放压成非整数缩放。
    assert.equal(canvasInfo.clientWidth, 1440);
    assert.equal(canvasInfo.clientHeight, 900);
    assert.equal(canvasInfo.rectWidth, 1440);
    assert.equal(canvasInfo.rectHeight, 900);
    // 画布必须正好铺满整个视口，不留页边距与页头。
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

    // 本地玩家化身应真实绘制在初始画面里：用图集朝南第 1 帧逐像素匹配精灵左上角，
    // 同时检查 0.5 倍渲染后的尺寸（缩略后约 10×26，明显小于 72px 高的房屋；原尺寸 51px 会超出上限）。
    const avatarAtlasBase64 = (await readFile(AVATAR_ATLAS_PATH)).toString('base64');
    const initialAvatar = (await page.evaluate(`(async () => {
      const atlas = new Image();
      atlas.src = "data:image/png;base64,${avatarAtlasBase64}";
      await atlas.decode();
      const atlasCanvas = document.createElement("canvas");
      atlasCanvas.width = atlas.width;
      atlasCanvas.height = atlas.height;
      const atlasCtx = atlasCanvas.getContext("2d");
      if (atlasCtx === null) throw new Error("无法创建图集画布");
      atlasCtx.drawImage(atlas, 0, 0);
      const atlasPixels = atlasCtx.getImageData(0, 0, atlas.width, atlas.height).data;
      const frames = [];
      for (let row = 0; row < 8; row += 1) {
        for (let column = 0; column < 8; column += 1) {
          const pixels = [];
          let minX = 24;
          let minY = 32;
          let maxX = -1;
          let maxY = -1;
          let hairMinX = 24;
          let hairMinY = 32;
          let hairMaxX = -1;
          let hairMaxY = -1;
          for (let y = 0; y < 32; y += 1) {
            for (let x = 0; x < 24; x += 1) {
              const sourceX = column * 48 + x * 2;
              const sourceY = row * 64 + y * 2;
              const index = (sourceY * atlas.width + sourceX) * 4;
              if (atlasPixels[index + 3] !== 0) {
                const r = atlasPixels[index];
                const g = atlasPixels[index + 1];
                const b = atlasPixels[index + 2];
                pixels.push([x, y, r, g, b]);
                minX = Math.min(minX, x);
                maxX = Math.max(maxX, x);
                minY = Math.min(minY, y);
                maxY = Math.max(maxY, y);
                // 发色描边 (58,32,20) 在小镇与地面素材中唯一，用来在任意朝向/位置先粗定位化身。
                if (r === 58 && g === 32 && b === 20) {
                  hairMinX = Math.min(hairMinX, x);
                  hairMinY = Math.min(hairMinY, y);
                  hairMaxX = Math.max(hairMaxX, x);
                  hairMaxY = Math.max(hairMaxY, y);
                }
              }
            }
          }
          frames.push({
            row,
            column,
            pixels,
            width: maxX - minX + 1,
            height: maxY - minY + 1,
            hairMinX,
            hairMinY,
            hairWidth: hairMaxX - hairMinX + 1,
            hairHeight: hairMaxY - hairMinY + 1,
          });
        }
      }
      const readCanvas = () => {
        const canvas = document.querySelector("#scene");
        if (canvas === null) throw new Error("找不到小镇画布");
        const ctx = canvas.getContext("2d");
        if (ctx === null) throw new Error("画布没有 2D 上下文");
        return {
          width: canvas.width,
          height: canvas.height,
          data: ctx.getImageData(0, 0, canvas.width, canvas.height).data,
        };
      };
      const matchAt = (canvas, originX, originY) => {
        for (const frame of frames) {
          let matched = true;
          for (const pixel of frame.pixels) {
            const index = ((originY + pixel[1]) * canvas.width + originX + pixel[0]) * 4;
            if (
              canvas.data[index] !== pixel[2] ||
              canvas.data[index + 1] !== pixel[3] ||
              canvas.data[index + 2] !== pixel[4]
            ) {
              matched = false;
              break;
            }
          }
          if (matched) {
            return {
              row: frame.row,
              column: frame.column,
              originX,
              originY,
              width: frame.width,
              height: frame.height,
            };
          }
        }
        return null;
      };
      const locateAvatar = () => {
        const canvas = readCanvas();
        let hairMinX = canvas.width;
        let hairMinY = canvas.height;
        let hairMaxX = -1;
        let hairMaxY = -1;
        for (let y = 0; y < canvas.height; y += 1) {
          for (let x = 0; x < canvas.width; x += 1) {
            const index = (y * canvas.width + x) * 4;
            if (
              canvas.data[index] === 58 &&
              canvas.data[index + 1] === 32 &&
              canvas.data[index + 2] === 20
            ) {
              hairMinX = Math.min(hairMinX, x);
              hairMinY = Math.min(hairMinY, y);
              hairMaxX = Math.max(hairMaxX, x);
              hairMaxY = Math.max(hairMaxY, y);
            }
          }
        }
        if (hairMaxX < 0) return null;
        const hairWidth = hairMaxX - hairMinX + 1;
        const hairHeight = hairMaxY - hairMinY + 1;
        for (const frame of frames) {
          if (frame.hairWidth !== hairWidth || frame.hairHeight !== hairHeight) continue;
          const originX = hairMinX - frame.hairMinX;
          const originY = hairMinY - frame.hairMinY;
          const matched = matchAt(canvas, originX, originY);
          if (matched !== null) return matched;
        }
        return null;
      };
      window.__locateAvatar = () => {
        const matched = locateAvatar();
        if (matched !== null) {
          window.__avatarHomeOrigin = { x: matched.originX, y: matched.originY };
        }
        return matched;
      };
      window.__findAvatar = (searchAroundHome) => {
        const canvas = readCanvas();
        const home = window.__avatarHomeOrigin;
        const foundHome = matchAt(canvas, home.x, home.y);
        if (foundHome !== null) return foundHome;
        if (!searchAroundHome) return null;
        for (let dy = -2; dy <= 2; dy += 1) {
          for (let dx = -2; dx <= 2; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            const found = matchAt(canvas, home.x + dx, home.y + dy);
            if (found !== null) return found;
          }
        }
        return null;
      };
      return window.__locateAvatar();
    })()`)) as AvatarMatch | null;
    assert.ok(initialAvatar !== null, '初始画面应能看到本地玩家化身');
    assert.equal(initialAvatar.row, 0);
    assert.equal(initialAvatar.column, 0);
    assert.ok(
      initialAvatar.width >= 9 && initialAvatar.width <= 12,
      `化身宽度应约为 10px，实际 ${String(initialAvatar.width)}`,
    );
    assert.ok(
      initialAvatar.height >= 20 && initialAvatar.height <= 32,
      `化身高度应约为 26px（约房屋三分之一），实际 ${String(initialAvatar.height)}`,
    );

    // 走路动画与防抖：在主街初始位置按住 D 连续采样约 0.7 秒，应看到朝东行的多个走路帧，
    // 且化身精灵左上角始终固定在同一个屏幕像素（相机对齐像素网格，不能来回抖 1px）。
    await page.keyboard.down('d');
    const walkSamples = (await page.evaluate(`new Promise((resolve) => {
      const samples = [];
      const started = performance.now();
      const tick = () => {
        samples.push(window.__findAvatar(true));
        if (performance.now() - started >= 700) {
          resolve(samples);
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    })`)) as Array<AvatarMatch | null>;
    await page.keyboard.up('d');
    await page.waitForTimeout(120);
    const missingAvatarFrames = walkSamples.filter((sample) => sample === null).length;
    assert.equal(missingAvatarFrames, 0, `走路期间每一帧都应匹配到化身，缺失 ${String(missingAvatarFrames)} 帧`);
    const walkingAvatars = walkSamples.filter((sample): sample is AvatarMatch => sample !== null);
    const eastFrames = walkingAvatars.filter((sample) => sample.row === 2);
    assert.ok(eastFrames.length >= 5, `按住 D 应切到朝东行走行，命中帧数只有 ${String(eastFrames.length)}`);
    assert.ok(
      new Set(eastFrames.map((sample) => sample.column)).size >= 2,
      '走路期间应在不同帧列之间切换，不能停在单帧',
    );
    for (const sample of walkingAvatars) {
      assert.equal(
        sample.originX,
        initialAvatar.originX,
        '走路时化身屏幕横坐标应固定，不应左右抖动',
      );
      assert.equal(
        sample.originY,
        initialAvatar.originY,
        '走路时化身屏幕纵坐标应固定，不应上下抖动',
      );
    }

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
    // 松手后等动画循环再画出一帧，确保读到的是平移后的画面。
    await page.waitForTimeout(120);
    const afterPan = await readCanvasPixels();
    // 溪水切帧只会改动少量水面像素；整屏大幅变化说明相机确实平移了。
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
