/**
 * 骨架化身预览绘制与走路循环播放器：与小镇运行渲染共用同一份 `character.json` / `atlas.png`、
 * 帧裁剪函数与走路动画步进器，保证预览与运行画面一致且在桌面与手机上都播放同一 8 向 × 8 帧循环。
 */
import {
  createBakedCharacterAnimator,
  extractBakedCharacterFrame,
  type BakedCharacter,
  type BakedCharacterDirection,
} from "./baked-character";
import { MAX_FRAME_SECONDS } from "./constants";

/** 八向朝向的中文短标签，供预览方向切换控件复用。 */
export const BAKED_CHARACTER_DIRECTION_LABELS: Readonly<
  Record<BakedCharacterDirection, string>
> = {
  south: "南",
  "south-east": "东南",
  east: "东",
  "north-east": "东北",
  north: "北",
  "north-west": "西北",
  west: "西",
  "south-west": "西南",
};

/** 八向对应的屏幕单位方向向量（y 向下）。 */
const DIRECTION_UNIT_VECTORS: Readonly<
  Record<BakedCharacterDirection, readonly [number, number]>
> = {
  south: [0, 1],
  "south-east": [Math.SQRT1_2, Math.SQRT1_2],
  east: [1, 0],
  "north-east": [Math.SQRT1_2, -Math.SQRT1_2],
  north: [0, -1],
  "north-west": [-Math.SQRT1_2, -Math.SQRT1_2],
  west: [-1, 0],
  "south-west": [-Math.SQRT1_2, Math.SQRT1_2],
};

/** 把目标朝向与速度大小换算成屏幕地面速度向量，供预览驱动与运行一致的走路步进器。 */
export function velocityForDirection(
  direction: BakedCharacterDirection,
  speed: number,
): { vx: number; vy: number } {
  if (!Number.isFinite(speed) || speed <= 0) {
    throw new RangeError(`预览速度必须是正数，收到 ${String(speed)}`);
  }
  const [ux, uy] = DIRECTION_UNIT_VECTORS[direction];
  return { vx: ux * speed, vy: uy * speed };
}

/** 把骨架化身指定朝向与帧列按原始像素写入画布，并同步 data-* 便于检查当前帧。 */
export function drawBakedCharacterFrame(
  canvas: HTMLCanvasElement,
  character: BakedCharacter,
  direction: BakedCharacterDirection,
  frame: number,
): void {
  const image = extractBakedCharacterFrame(
    character.atlas,
    character.manifest,
    direction,
    frame,
  );
  if (canvas.width !== image.width || canvas.height !== image.height) {
    canvas.width = image.width;
    canvas.height = image.height;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("浏览器不支持 2D 画布");
  ctx.putImageData(
    new ImageData(new Uint8ClampedArray(image.data), image.width, image.height),
    0,
    0,
  );
  canvas.dataset.characterId = character.manifest.id;
  canvas.dataset.direction = direction;
  canvas.dataset.frame = String(frame);
}

/** 预览循环初始化选项。 */
export interface BakedCharacterPreviewOptions {
  /** 初始预览朝向，默认朝南。 */
  direction?: BakedCharacterDirection;
}

/** 骨架化身预览循环句柄：支持热切换骨架化身与朝向，卸载时停掉动画帧。 */
export interface BakedCharacterPreviewHandle {
  /** 切换要预览的骨架化身，保持当前朝向。 */
  setCharacter(character: BakedCharacter): void;
  /** 切换预览朝向并立即重绘。 */
  setDirection(direction: BakedCharacterDirection): void;
  /** 停止动画循环。 */
  dispose(): void;
}

/**
 * 在预览画布上播放骨架化身的 8 向 × 8 帧走路循环：
 * 首帧立刻绘制第 0 帧，之后按清单 fps 与 speedPxPerSec 推进帧号，卸载时清理 RAF。
 */
export function mountBakedCharacterPreview(
  canvas: HTMLCanvasElement,
  initialCharacter: BakedCharacter,
  options: BakedCharacterPreviewOptions = {},
): BakedCharacterPreviewHandle {
  let currentCharacter = initialCharacter;
  let currentDirection: BakedCharacterDirection = options.direction ?? "south";
  let animator = createBakedCharacterAnimator(currentCharacter.manifest, currentDirection);
  let lastDrawnKey = "";
  let lastTimeMs = 0;
  let disposed = false;
  let rafId = 0;

  const drawCurrent = (force = false): void => {
    const key = `${currentCharacter.manifest.id}:${animator.state.direction}:${String(animator.state.frame)}`;
    if (!force && key === lastDrawnKey) return;
    lastDrawnKey = key;
    drawBakedCharacterFrame(
      canvas,
      currentCharacter,
      animator.state.direction,
      animator.state.frame,
    );
  };

  drawCurrent(true);

  const animate = (nowMs: number): void => {
    if (disposed) return;
    const dt =
      lastTimeMs === 0 ? 0 : Math.min((nowMs - lastTimeMs) / 1000, MAX_FRAME_SECONDS);
    lastTimeMs = nowMs;
    const { vx, vy } = velocityForDirection(
      currentDirection,
      currentCharacter.manifest.speedPxPerSec,
    );
    animator.step(dt, vx, vy);
    drawCurrent();
    rafId = window.requestAnimationFrame(animate);
  };
  rafId = window.requestAnimationFrame(animate);

  return {
    setCharacter(nextCharacter: BakedCharacter): void {
      if (disposed) return;
      currentCharacter = nextCharacter;
      animator = createBakedCharacterAnimator(currentCharacter.manifest, currentDirection);
      drawCurrent(true);
    },
    setDirection(nextDirection: BakedCharacterDirection): void {
      if (disposed || nextDirection === currentDirection) return;
      currentDirection = nextDirection;
      animator = createBakedCharacterAnimator(currentCharacter.manifest, currentDirection);
      drawCurrent(true);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      window.cancelAnimationFrame(rafId);
    },
  };
}
