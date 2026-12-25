/**
 * PROTOTYPE (throwaway, #47 exploration): Mounts the real Our Town scene inside a prototype
 * harness so all 5 avatar rendering variants can be A/B tested live with WASD movement.
 *
 * Intentionally binds ONLY WASD (not Arrow keys) so ← / → cleanly cycles variants.
 */
import type { RgbaImage, Stage, TurntableCache } from 'ply2d';
import type { Scene, SceneEntity } from 'ply2d/scene';
import bridgeSpriteUrl from '../../../town-view/assets/library/bridge-01/sprite.png';
import bushSpriteUrl from '../../../town-view/assets/library/bush-02/sprite.png';
import fenceSpriteUrl from '../../../town-view/assets/library/fence-01/sprite.png';
import flowerSpriteUrl from '../../../town-view/assets/library/flower-01/sprite.png';
import groundFrame0Url from '../../../town-view/assets/library/ground-01/ground-0.png';
import groundFrame1Url from '../../../town-view/assets/library/ground-01/ground-1.png';
import groundFrame2Url from '../../../town-view/assets/library/ground-01/ground-2.png';
import groundFrame3Url from '../../../town-view/assets/library/ground-01/ground-3.png';
import house01SpriteUrl from '../../../town-view/assets/library/house-01/sprite.png';
import house02SpriteUrl from '../../../town-view/assets/library/house-02/sprite.png';
import lanternSpriteUrl from '../../../town-view/assets/library/lantern-01/sprite.png';
import mapleSpriteUrl from '../../../town-view/assets/library/maple-01/sprite.png';
import sakuraSpriteUrl from '../../../town-view/assets/library/sakura-01/sprite.png';
import stoneSpriteUrl from '../../../town-view/assets/library/stone-04/sprite.png';
import stoneVoxelUrl from '../../../town-view/assets/library/stone-04/voxel.png';
import toriiSpriteUrl from '../../../town-view/assets/library/torii-01/sprite.png';
import treeSpriteUrl from '../../../town-view/assets/library/tree-04/sprite.png';
import wellSpriteUrl from '../../../town-view/assets/library/well-01/sprite.png';
import {
  MAP_HEIGHT,
  MAP_WIDTH,
  MAX_FRAME_SECONDS,
  TOWN_ASSET_IDS,
  TOWN_INITIAL_CAMERA,
  WATER_FRAME_INTERVAL_MS,
  computeAdaptiveView,
  createFallingLeaves,
  createPlantSway,
  createSpriteCache,
  createTownScene,
  leafViewFromCamera,
  populateTownLayout,
  renderTown,
  snapCameraToTarget,
  type FallingLeaves,
  type PlantSway,
  type TownAssetId,
  type TownPropImages,
} from '@our-town/town-view';
import type { PrototypeVariantInfo, PrototypeVariantKey } from './variants.js';

const MOVE_SPEED_PX = 43;
const MAP_MARGIN = 16;

const GROUND_URLS = [groundFrame0Url, groundFrame1Url, groundFrame2Url, groundFrame3Url];

const SPRITE_URLS: Record<TownAssetId, { sprite: string; voxel?: string }> = {
  'house-01': { sprite: house01SpriteUrl },
  'house-02': { sprite: house02SpriteUrl },
  'torii-01': { sprite: toriiSpriteUrl },
  'sakura-01': { sprite: sakuraSpriteUrl },
  'maple-01': { sprite: mapleSpriteUrl },
  'tree-04': { sprite: treeSpriteUrl },
  'bush-02': { sprite: bushSpriteUrl },
  'well-01': { sprite: wellSpriteUrl },
  'lantern-01': { sprite: lanternSpriteUrl },
  'bridge-01': { sprite: bridgeSpriteUrl },
  'fence-01': { sprite: fenceSpriteUrl },
  'stone-04': { sprite: stoneSpriteUrl, voxel: stoneVoxelUrl },
  'flower-01': { sprite: flowerSpriteUrl },
};

const DIR_BY_OCTANT = [
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
  'north',
  'north-east',
] as const;

export interface PrototypeLiveState {
  variant: PrototypeVariantKey;
  direction: string;
  clip: 'walk' | 'idle' | 'blink';
  frame: number;
  x: number;
  y: number;
}

export interface PrototypeTownHandle {
  ready: Promise<void>;
  setVariant(variant: PrototypeVariantInfo): void;
  setFacing(direction: string): void;
  triggerBlink(): void;
  dispose(): void;
}

async function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => { resolve(img); };
    img.onerror = () => { reject(new Error(`Failed to load image: ${url}`)); };
    img.src = url;
  });
}

async function loadRgba(url: string): Promise<RgbaImage> {
  const img = await loadImageElement(url);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable');
  ctx.drawImage(img, 0, 0);
  const id = ctx.getImageData(0, 0, c.width, c.height);
  return { width: c.width, height: c.height, data: id.data };
}

function cropFrame(atlas: RgbaImage, cellW: number, cellH: number, row: number, col: number): RgbaImage {
  const data = new Uint8ClampedArray(cellW * cellH * 4);
  const sx0 = col * cellW;
  const sy0 = row * cellH;
  for (let y = 0; y < cellH; y++) {
    const src = ((sy0 + y) * atlas.width + sx0) * 4;
    const dst = y * cellW * 4;
    data.set(atlas.data.subarray(src, src + cellW * 4), dst);
  }
  return { width: cellW, height: cellH, data };
}

function scaleNearest(src: RgbaImage, scale: number): RgbaImage {
  if (scale === 1) return src;
  const w = Math.max(1, Math.round(src.width * scale));
  const h = Math.max(1, Math.round(src.height * scale));
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(src.height - 1, Math.floor(y / scale));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(src.width - 1, Math.floor(x / scale));
      const si = (sy * src.width + sx) * 4;
      const di = (y * w + x) * 4;
      data[di] = src.data[si] ?? 0;
      data[di + 1] = src.data[si + 1] ?? 0;
      data[di + 2] = src.data[si + 2] ?? 0;
      data[di + 3] = src.data[si + 3] ?? 0;
    }
  }
  return { width: w, height: h, data };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}

function dirFromVelocity(vx: number, vy: number): string | undefined {
  if (vx === 0 && vy === 0) return undefined;
  const oct = Math.round(Math.atan2(vy, vx) / (Math.PI / 4));
  return DIR_BY_OCTANT[((oct % 8) + 8) % 8];
}

export function mountPrototypeTown(
  canvas: HTMLCanvasElement,
  initialVariant: PrototypeVariantInfo,
  onState: (state: PrototypeLiveState) => void,
): PrototypeTownHandle {
  let disposed = false;
  let rafId = 0;
  let activeVariant = initialVariant;
  let scene: Scene | undefined;
  let sway: PlantSway | undefined;
  let leaves: FallingLeaves | undefined;
  let sprites: Record<TownAssetId, TownPropImages> | undefined;
  let view = computeAdaptiveView(window.innerWidth, window.innerHeight);

  // Offscreen stage buffer (used when upscaling 1x town -> 2x display canvas for Variant D)
  const stageCanvas = document.createElement('canvas');
  const stageCtx = stageCanvas.getContext('2d');
  let stageImageData: ImageData | undefined;

  const keys = new Set<string>();
  const onKeyDown = (e: KeyboardEvent): void => {
    const k = e.key.toLowerCase();
    if (k === 'w' || k === 'a' || k === 's' || k === 'd') keys.add(k);
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    const k = e.key.toLowerCase();
    keys.delete(k);
  };
  const onBlur = (): void => { keys.clear(); };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  const player = {
    x: TOWN_INITIAL_CAMERA.x - 16,
    y: TOWN_INITIAL_CAMERA.y + 4,
    direction: 'south',
    clip: 'idle' as 'walk' | 'idle' | 'blink',
    frame: 0,
  };
  let walkPhase = 0;
  let idlePhase = 0;
  let blinkTimerMs = 0;
  let blinkRemainingMs = 0;
  let playerEntity: SceneEntity | undefined;
  let lastReportedKey = '';

  const atlasCache = new Map<string, { rgba: RgbaImage; img: HTMLImageElement }>();
  const spriteFrameCache = new Map<string, TurntableCache>();

  const loadVariantAtlas = async (v: PrototypeVariantInfo): Promise<void> => {
    if (atlasCache.has(v.atlasUrl)) return;
    const [rgba, img] = await Promise.all([loadRgba(v.atlasUrl), loadImageElement(v.atlasUrl)]);
    atlasCache.set(v.atlasUrl, { rgba, img });
  };

  const getPlayerCache = (v: PrototypeVariantInfo, dir: string, col: number): TurntableCache | undefined => {
    const loaded = atlasCache.get(v.atlasUrl);
    if (!loaded) return undefined;
    const key = `${v.key}:${dir}:${col}`;
    const cached = spriteFrameCache.get(key);
    if (cached) return cached;
    const row = Math.max(0, v.manifest.directions.indexOf(dir));
    const raw = cropFrame(loaded.rgba, v.manifest.cell.w, v.manifest.cell.h, row, col);
    const scaled = scaleNearest(raw, v.manifest.worldScale);
    const cache = createSpriteCache(scaled, {
      anchorX: Math.floor(v.manifest.anchor.x * v.manifest.worldScale),
      anchorY: Math.floor(v.manifest.anchor.y * v.manifest.worldScale),
    });
    spriteFrameCache.set(key, cache);
    return cache;
  };

  const syncCanvasDimensions = (): void => {
    const hi = activeVariant.manifest.hiResFactor;
    view = computeAdaptiveView(window.innerWidth, window.innerHeight);
    canvas.style.width = `${view.cssWidth}px`;
    canvas.style.height = `${view.cssHeight}px`;
    const targetW = view.logicalWidth * hi;
    const targetH = view.logicalHeight * hi;
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    if (stageCanvas.width !== view.logicalWidth || stageCanvas.height !== view.logicalHeight) {
      stageCanvas.width = view.logicalWidth;
      stageCanvas.height = view.logicalHeight;
      stageImageData = undefined;
    }
  };

  const syncEntityAttachment = (): void => {
    if (!scene) return;
    const hi = activeVariant.manifest.hiResFactor;
    if (hi > 1) {
      if (playerEntity) {
        scene.remove('proto-player');
        playerEntity = undefined;
      }
      return;
    }
    const cache = getPlayerCache(activeVariant, player.direction, player.frame);
    if (!cache) return;
    if (!playerEntity) {
      playerEntity = scene.add({
        id: 'proto-player',
        cache,
        x: player.x,
        y: player.y,
        z: 0,
        shadow: false,
      });
    } else {
      playerEntity.cache = cache;
      playerEntity.x = player.x;
      playerEntity.y = player.y;
    }
  };

  const rebuildScene = (): void => {
    if (!sprites) return;
    syncCanvasDimensions();
    scene = createTownScene(view.logicalWidth, view.logicalHeight);
    populateTownLayout(scene, sprites);
    sway = createPlantSway(scene, sprites);
    playerEntity = undefined;
    syncEntityAttachment();
    snapCameraToTarget(scene.camera, player.x, player.y);
  };

  const onResize = (): void => {
    if (disposed || !sprites) return;
    const next = computeAdaptiveView(window.innerWidth, window.innerHeight);
    if (scene && scene.stage.aw === next.logicalWidth && scene.stage.ah === next.logicalHeight) {
      syncCanvasDimensions();
    } else {
      rebuildScene();
    }
  };
  window.addEventListener('resize', onResize);

  const presentStage = (stage: Stage, currentScene: Scene): void => {
    const ctx = canvas.getContext('2d');
    if (!ctx || !stageCtx) return;
    if (!stageImageData || stageImageData.width !== stage.aw || stageImageData.height !== stage.ah) {
      stageImageData = stageCtx.createImageData(stage.aw, stage.ah);
    }
    const src = new Uint8ClampedArray(stage.buf32.buffer, stage.buf32.byteOffset, stage.aw * stage.ah * 4);
    stageImageData.data.set(src);
    stageCtx.putImageData(stageImageData, 0, 0);

    const hi = activeVariant.manifest.hiResFactor;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(stageCanvas, 0, 0, stage.aw, stage.ah, 0, 0, canvas.width, canvas.height);

    // HD-2D 2x overlay: draw Variant D's native 48x64 sprite at 1:1 on the 2x display canvas!
    if (hi > 1) {
      const loaded = atlasCache.get(activeVariant.atlasUrl);
      if (loaded) {
        const m = activeVariant.manifest;
        const row = Math.max(0, m.directions.indexOf(player.direction));
        const q = currentScene.camera.quantizedOrigin(stage.aw, stage.ah, 1);
        const screenFootX = (player.x + q.originX) * hi;
        const screenFootY = (player.y * currentScene.camera.squash + q.originY) * hi;
        const drawX = Math.round(screenFootX - m.anchor.x);
        const drawY = Math.round(screenFootY - m.anchor.y);
        ctx.drawImage(
          loaded.img,
          player.frame * m.cell.w,
          row * m.cell.h,
          m.cell.w,
          m.cell.h,
          drawX,
          drawY,
          m.cell.w,
          m.cell.h,
        );
      }
    }
  };

  const ready = (async (): Promise<void> => {
    const [groundFrames, spriteEntries] = await Promise.all([
      Promise.all(GROUND_URLS.map((u) => loadRgba(u).catch(() => undefined))),
      Promise.all(
        TOWN_ASSET_IDS.map(async (asset) => {
          const u = SPRITE_URLS[asset];
          const [sprite, voxel] = await Promise.all([
            loadRgba(u.sprite),
            u.voxel ? loadRgba(u.voxel).catch(() => undefined) : Promise.resolve(undefined),
          ]);
          const img: TownPropImages = {
            volumeSource: u.voxel ? 'four-view' : 'sprite',
            sprite,
            voxel,
          };
          return [asset, img] as const;
        }),
      ),
      loadVariantAtlas(activeVariant),
    ]);
    if (disposed) return;

    const validGrounds = groundFrames.filter((g): g is RgbaImage => g !== undefined);
    sprites = Object.fromEntries(spriteEntries) as Record<TownAssetId, TownPropImages>;
    rebuildScene();
    if (!scene) return;
    leaves = createFallingLeaves(leafViewFromCamera(scene));

    let currentGround = 0;
    let lastTimeMs = 0;
    let elapsed = 0;
    let nextWaterMs = performance.now() + WATER_FRAME_INTERVAL_MS;

    const tick = (nowMs: number): void => {
      if (disposed || !scene) return;
      const dt = lastTimeMs === 0 ? 0 : Math.min((nowMs - lastTimeMs) / 1000, MAX_FRAME_SECONDS);
      lastTimeMs = nowMs;
      elapsed += dt;

      const dirX = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
      const dirY = (keys.has('s') ? 1 : 0) - (keys.has('w') ? 1 : 0);
      const len = Math.hypot(dirX, dirY);
      let moving = false;
      if (len > 0) {
        const svx = (dirX / len) * MOVE_SPEED_PX;
        const svy = (dirY / len) * MOVE_SPEED_PX;
        const nx = clamp(player.x + svx * dt, MAP_MARGIN, MAP_WIDTH - MAP_MARGIN);
        const ny = clamp(player.y + (svy / scene.camera.squash) * dt, MAP_MARGIN, MAP_HEIGHT - MAP_MARGIN);
        const vx = dt > 0 ? (nx - player.x) / dt : 0;
        const vy = dt > 0 ? (ny - player.y) / dt : 0;
        player.x = nx;
        player.y = ny;
        const d = dirFromVelocity(vx, vy * scene.camera.squash);
        if (d) {
          player.direction = d;
          moving = true;
        }
      }

      const clips = activeVariant.manifest.clips;
      if (moving) {
        walkPhase = (walkPhase + dt * clips.walk.fps) % clips.walk.count;
        idlePhase = 0;
        blinkTimerMs = 0;
        blinkRemainingMs = 0;
        player.clip = 'walk';
        player.frame = clips.walk.start + Math.floor(walkPhase);
      } else if (clips.idle) {
        walkPhase = 0;
        idlePhase = (idlePhase + dt * clips.idle.fps) % clips.idle.count;
        if (clips.blink) {
          if (blinkRemainingMs > 0) {
            blinkRemainingMs = Math.max(0, blinkRemainingMs - dt * 1000);
            player.clip = 'blink';
            player.frame = clips.blink.col;
          } else {
            blinkTimerMs += dt * 1000;
            if (blinkTimerMs >= clips.blink.intervalMs) {
              blinkTimerMs = 0;
              blinkRemainingMs = clips.blink.durationMs;
              player.clip = 'blink';
              player.frame = clips.blink.col;
            } else {
              player.clip = 'idle';
              player.frame = clips.idle.start + Math.floor(idlePhase);
            }
          }
        } else {
          player.clip = 'idle';
          player.frame = clips.idle.start + Math.floor(idlePhase);
        }
      } else {
        walkPhase = 0;
        player.clip = 'idle';
        player.frame = 0;
      }

      syncEntityAttachment();
      snapCameraToTarget(scene.camera, player.x, player.y);
      sway?.step(elapsed, dt);
      leaves?.step(dt, leafViewFromCamera(scene));
      if (nowMs >= nextWaterMs) {
        currentGround = validGrounds.length > 0 ? (currentGround + 1) % validGrounds.length : 0;
        nextWaterMs = nowMs + WATER_FRAME_INTERVAL_MS;
      }

      renderTown(
        scene,
        validGrounds.length > 0 ? validGrounds[currentGround] : undefined,
        leaves,
      );
      presentStage(scene.stage, scene);

      const reportKey = `${activeVariant.key}|${player.direction}|${player.clip}|${player.frame}`;
      if (reportKey !== lastReportedKey) {
        lastReportedKey = reportKey;
        onState({
          variant: activeVariant.key,
          direction: player.direction,
          clip: player.clip,
          frame: player.frame,
          x: Math.round(player.x),
          y: Math.round(player.y),
        });
      }

      rafId = window.requestAnimationFrame(tick);
    };

    canvas.dataset.prototypeReady = 'true';
    rafId = window.requestAnimationFrame(tick);
  })();

  return {
    ready,
    setVariant(variant: PrototypeVariantInfo): void {
      activeVariant = variant;
      void loadVariantAtlas(variant).then(() => {
        if (disposed || activeVariant.key !== variant.key) return;
        syncCanvasDimensions();
        if (!variant.manifest.clips.idle) {
          player.frame = 0;
        }
        syncEntityAttachment();
        lastReportedKey = '';
      });
    },
    setFacing(direction: string): void {
      player.direction = direction;
      lastReportedKey = '';
    },
    triggerBlink(): void {
      const b = activeVariant.manifest.clips.blink;
      if (b) {
        blinkTimerMs = 0;
        blinkRemainingMs = Math.max(260, b.durationMs);
        lastReportedKey = '';
      }
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onResize);
      delete canvas.dataset.prototypeReady;
    },
  };
}
