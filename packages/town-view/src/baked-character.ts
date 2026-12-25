/**
 * 骨架化身（低模烘焙）的清单解析、图集切帧、八向选择与走路动画步进。
 * 这里只做数据校验、像素切片与状态推进，不依赖浏览器，也不碰场景；渲染进逻辑画布见 avatar-runtime.ts。
 */
import type { RgbaImage } from "ply2d";

/** 烘焙帧表固定的八向顺序：从朝南开始逆时针排，与 character.json 的 directions 对应。 */
export const BAKED_CHARACTER_DIRECTIONS = [
  "south",
  "south-east",
  "east",
  "north-east",
  "north",
  "north-west",
  "west",
  "south-west",
] as const;

/** 八向朝向的联合类型。 */
export type BakedCharacterDirection = (typeof BAKED_CHARACTER_DIRECTIONS)[number];

/** 按屏幕坐标角度从 0 开始顺时针排列的方向（y 向下）：用于把任意速度向量归到最近的八向之一。 */
const DIRECTION_BY_OCTANT: readonly BakedCharacterDirection[] = [
  "east",
  "south-east",
  "south",
  "south-west",
  "west",
  "north-west",
  "north",
  "north-east",
];

/** 低于这个地面速度（世界像素/秒）就视为停下，停下回到第 1 帧。 */
export const BAKED_CHARACTER_STOP_SPEED_PX_PER_SEC = 0.01;

/** 单帧逻辑画布尺寸（像素）。 */
export interface BakedCharacterCellSize {
  /** 单帧宽度（像素）。 */
  w: number;
  /** 单帧高度（像素）。 */
  h: number;
}

/** 脚下站位锚点：相对单帧左上角的像素偏移。 */
export interface BakedCharacterAnchor {
  /** 锚点横坐标（像素列）。 */
  x: number;
  /** 锚点纵坐标（像素行，可取小数，渲染时按整数像素对齐）。 */
  y: number;
}

/** 帧表网格：列是走路帧，行是朝向。 */
export interface BakedCharacterGrid {
  /** 每行帧数，必须等于 frames。 */
  columns: number;
  /** 行数，必须等于 directions 数量。 */
  rows: number;
}

/** character.json 解析后的骨架化身清单。 */
export interface BakedCharacterManifest {
  /** 化身 id，与素材目录名一致。 */
  id: string;
  /** 展示名。 */
  displayName: string;
  /** 图集文件名，相对化身素材目录。 */
  atlas: string;
  /** 源规格脚本路径，可缺省。 */
  source?: string;
  /** 单帧画布尺寸。 */
  cell: BakedCharacterCellSize;
  /** 脚下站位锚点。 */
  anchor: BakedCharacterAnchor;
  /** 帧表网格。 */
  grid: BakedCharacterGrid;
  /** 行顺序的八向列表。 */
  directions: readonly BakedCharacterDirection[];
  /** 每个朝向的走路帧数。 */
  frames: number;
  /** 地面速度等于 speedPxPerSec 时的播放帧率。 */
  fps: number;
  /** 动画匹配的地面速度（世界像素/秒），用来换算步频。 */
  speedPxPerSec: number;
  /** 描边颜色 [r, g, b]，可缺省。 */
  outlineColor?: readonly [number, number, number];
  /** 部件数量，可缺省。 */
  partCount?: number;
  /** 骨骼数量，可缺省。 */
  boneCount?: number;
}

/** 已解析清单与已解码图集组成的可渲染骨架化身。 */
export interface BakedCharacter {
  /** 校验并解析后的清单。 */
  readonly manifest: BakedCharacterManifest;
  /** 整张帧表图集，尺寸必须等于 cell × grid。 */
  readonly atlas: RgbaImage;
}

/** 帧表里一格的位置与尺寸。 */
export interface BakedCharacterCellRect {
  /** 格左上角横坐标（像素列）。 */
  x: number;
  /** 格左上角纵坐标（像素行）。 */
  y: number;
  /** 格宽度（像素）。 */
  w: number;
  /** 格高度（像素）。 */
  h: number;
}

/** 清单格式错误时抛出统一前缀的 RangeError，方便定位坏在哪一项。 */
function failManifest(message: string): never {
  throw new RangeError(`character.json 格式错误：${message}`);
}

/** 把未知值收窄成普通对象；数组和 null 都不算。 */
function requireRecord(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    failManifest(`${field} 必须是对象`);
  }
  return value as Record<string, unknown>;
}

/** 读一个非空字符串字段。 */
function requireString(record: Record<string, unknown>, field: string): string {
  const value = record[field];
  if (typeof value !== "string" || value.length === 0) {
    failManifest(`${field} 必须是非空字符串`);
  }
  return value;
}

/** 读一个有限数字字段。 */
function requireFiniteNumber(record: Record<string, unknown>, field: string): number {
  const value = record[field];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    failManifest(`${field} 必须是有限数字`);
  }
  return value;
}

/** 读一个正整数（宽高、帧数、网格行列）。 */
function requirePositiveInteger(record: Record<string, unknown>, field: string): number {
  const value = requireFiniteNumber(record, field);
  if (!Number.isInteger(value) || value <= 0) {
    failManifest(`${field} 必须是正整数`);
  }
  return value;
}

/** 读一个非负整数字段（部件数、骨骼数）。 */
function requireNonNegativeInteger(record: Record<string, unknown>, field: string): number {
  const value = requireFiniteNumber(record, field);
  if (!Number.isInteger(value) || value < 0) {
    failManifest(`${field} 必须是非负整数`);
  }
  return value;
}

/** 解析方向列表：必须正好是八向各一次，允许任意行顺序。 */
function parseDirections(raw: unknown): BakedCharacterDirection[] {
  if (!Array.isArray(raw)) failManifest("directions 必须是数组");
  const directions: BakedCharacterDirection[] = [];
  for (const item of raw) {
    if (
      typeof item !== "string" ||
      !(BAKED_CHARACTER_DIRECTIONS as readonly string[]).includes(item)
    ) {
      failManifest(`directions 里有无法识别的朝向 ${String(item)}`);
    }
    directions.push(item as BakedCharacterDirection);
  }
  if (directions.length !== BAKED_CHARACTER_DIRECTIONS.length) {
    failManifest(`directions 必须正好覆盖 ${BAKED_CHARACTER_DIRECTIONS.length} 个朝向`);
  }
  if (new Set(directions).size !== directions.length) {
    failManifest("directions 不能有重复朝向");
  }
  return directions;
}

/** 解析可缺省的描边颜色。 */
function parseOutlineColor(raw: unknown): readonly [number, number, number] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length !== 3) {
    failManifest("outlineColor 必须是长度 3 的数组");
  }
  const channels = raw.map((value) => {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 255) {
      failManifest("outlineColor 每个分量必须是 0–255 的整数");
    }
    return value;
  });
  return [channels[0]!, channels[1]!, channels[2]!];
}

/**
 * 校验并解析 character.json 的内容：宽高、锚点、网格、方向、帧率与地面速度都必须自洽，
 * 否则抛 RangeError；返回的清单可直接驱动切帧与动画步进。
 */
export function parseBakedCharacterManifest(raw: unknown): BakedCharacterManifest {
  const record = requireRecord(raw, "清单");
  const id = requireString(record, "id");
  const displayName = requireString(record, "displayName");
  const atlas = requireString(record, "atlas");

  const cellRecord = requireRecord(record.cell, "cell");
  const cell: BakedCharacterCellSize = {
    w: requirePositiveInteger(cellRecord, "w"),
    h: requirePositiveInteger(cellRecord, "h"),
  };
  const anchorRecord = requireRecord(record.anchor, "anchor");
  const anchor: BakedCharacterAnchor = {
    x: requireFiniteNumber(anchorRecord, "x"),
    y: requireFiniteNumber(anchorRecord, "y"),
  };
  // 锚点必须落在单帧画布内，否则切出来的精灵对齐不到站立脚点。
  if (anchor.x < 0 || anchor.x > cell.w || anchor.y < 0 || anchor.y > cell.h) {
    failManifest("anchor 必须落在 cell 画布范围内");
  }

  const gridRecord = requireRecord(record.grid, "grid");
  const grid: BakedCharacterGrid = {
    columns: requirePositiveInteger(gridRecord, "columns"),
    rows: requirePositiveInteger(gridRecord, "rows"),
  };
  const directions = parseDirections(record.directions);
  const frames = requirePositiveInteger(record, "frames");
  if (grid.columns !== frames) failManifest("grid.columns 必须等于 frames");
  if (grid.rows !== directions.length) failManifest("grid.rows 必须等于 directions 数量");

  const fps = requireFiniteNumber(record, "fps");
  if (fps <= 0) failManifest("fps 必须大于 0");
  const speedPxPerSec = requireFiniteNumber(record, "speedPxPerSec");
  if (speedPxPerSec <= 0) failManifest("speedPxPerSec 必须大于 0");

  const source = record.source === undefined ? undefined : requireString(record, "source");
  const outlineColor = parseOutlineColor(record.outlineColor);
  const partCount =
    record.partCount === undefined ? undefined : requireNonNegativeInteger(record, "partCount");
  const boneCount =
    record.boneCount === undefined ? undefined : requireNonNegativeInteger(record, "boneCount");

  return {
    id,
    displayName,
    atlas,
    cell,
    anchor,
    grid,
    directions,
    frames,
    fps,
    speedPxPerSec,
    ...(source === undefined ? {} : { source }),
    ...(outlineColor === undefined ? {} : { outlineColor }),
    ...(partCount === undefined ? {} : { partCount }),
    ...(boneCount === undefined ? {} : { boneCount }),
  };
}

/**
 * 校验图集尺寸是否正好等于单帧尺寸乘网格行列，并和解析后的清单组成可渲染骨架化身。
 * 用来挡住 atlas 与 character.json 不配套的情况。
 */
export function createBakedCharacter(manifestRaw: unknown, atlas: RgbaImage): BakedCharacter {
  const manifest = parseBakedCharacterManifest(manifestRaw);
  const expectedWidth = manifest.cell.w * manifest.grid.columns;
  const expectedHeight = manifest.cell.h * manifest.grid.rows;
  if (atlas.width !== expectedWidth || atlas.height !== expectedHeight) {
    throw new RangeError(
      `骨架化身 ${manifest.id} 的图集尺寸应为 ${expectedWidth}x${expectedHeight}，收到 ${atlas.width}x${atlas.height}`,
    );
  }
  return { manifest, atlas };
}

/**
 * 校验并返回渲染缩放；缺省为 1，非正数或非有限数字直接拒绝。
 * 场景渲染与头顶布局共用同一规则。
 */
export function resolveAvatarScale(scale: number | undefined): number {
  const resolved = scale ?? 1;
  if (!Number.isFinite(resolved) || resolved <= 0) {
    throw new RangeError(`化身渲染缩放必须是正数，收到 ${String(scale)}`);
  }
  return resolved;
}

/** 按最近邻缩放像素图：保持像素边缘清晰，透明像素原样保留。 */
export function scaleRgbaImage(image: RgbaImage, scale: number): RgbaImage {
  if (scale === 1) return image;
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sourceY = Math.min(image.height - 1, Math.floor(y / scale));
    for (let x = 0; x < width; x++) {
      const sourceX = Math.min(image.width - 1, Math.floor(x / scale));
      const source = (sourceY * image.width + sourceX) * 4;
      const target = (y * width + x) * 4;
      data[target] = image.data[source] ?? 0;
      data[target + 1] = image.data[source + 1] ?? 0;
      data[target + 2] = image.data[source + 2] ?? 0;
      data[target + 3] = image.data[source + 3] ?? 0;
    }
  }
  return { width, height, data };
}

/** 缩放锚点：与像素采样同向向下取整，保证缩放后脚底仍对齐站位点像素。 */
export function scaleAnchor(value: number, scale: number): number {
  return Math.floor(value * scale);
}

/** 校验速度分量必须是有限数字；方向选择与步进共用这条约定。 */
function assertFiniteVelocity(vx: number, vy: number): void {
  if (!Number.isFinite(vx) || !Number.isFinite(vy)) {
    throw new RangeError("速度分量必须是有限数字");
  }
}

/** 校验步进入参：时间必须是非负有限数字、速度分量必须有限，供走路动画步进与预览校验入参。 */
export function assertWalkStepInput(dtSeconds: number, vx: number, vy: number): void {
  if (!Number.isFinite(dtSeconds) || dtSeconds < 0) {
    throw new RangeError(`步进时间必须是非负有限数字，收到 ${dtSeconds}`);
  }
  assertFiniteVelocity(vx, vy);
}

/**
 * 把地面速度向量归到最近的八向之一：零向量返回 undefined，斜向会落到四个斜向朝向。
 * 八向按 45° 等分：正右/下/左/上分别落在东/南/西/北四个正向扇区的中央。
 */
export function bakedCharacterDirectionFromVelocity(
  vx: number,
  vy: number,
): BakedCharacterDirection | undefined {
  assertFiniteVelocity(vx, vy);
  if (vx === 0 && vy === 0) return undefined;
  // 屏幕坐标 y 向下：atan2 得到的角度从右方开始顺时针增大，正好对应 DIRECTION_BY_OCTANT 的顺序。
  const octant = Math.round(Math.atan2(vy, vx) / (Math.PI / 4));
  const index = ((octant % DIRECTION_BY_OCTANT.length) + DIRECTION_BY_OCTANT.length) % DIRECTION_BY_OCTANT.length;
  return DIRECTION_BY_OCTANT[index]!;
}

/** 算某个朝向某一帧在图集里的格子位置；方向不在清单里或帧号越界时抛 RangeError。 */
export function bakedCharacterCellRect(
  manifest: BakedCharacterManifest,
  direction: BakedCharacterDirection,
  frame: number,
): BakedCharacterCellRect {
  const row = manifest.directions.indexOf(direction);
  if (row < 0) throw new RangeError(`骨架化身 ${manifest.id} 没有朝向 ${direction}`);
  if (!Number.isInteger(frame) || frame < 0 || frame >= manifest.frames) {
    throw new RangeError(`帧号必须落在 0–${manifest.frames - 1}，收到 ${frame}`);
  }
  return {
    x: frame * manifest.cell.w,
    y: row * manifest.cell.h,
    w: manifest.cell.w,
    h: manifest.cell.h,
  };
}

/** 从整张图集里裁出一帧独立的 RGBA 像素图，方便直接烘焙成精灵缓存。 */
export function extractBakedCharacterFrame(
  atlas: RgbaImage,
  manifest: BakedCharacterManifest,
  direction: BakedCharacterDirection,
  frame: number,
): RgbaImage {
  const rect = bakedCharacterCellRect(manifest, direction, frame);
  if (rect.x + rect.w > atlas.width || rect.y + rect.h > atlas.height) {
    throw new RangeError(
      `骨架化身 ${manifest.id} 的图集尺寸 ${atlas.width}x${atlas.height} 放不下 ${direction} 第 ${frame} 帧`,
    );
  }
  const data = new Uint8ClampedArray(rect.w * rect.h * 4);
  // 逐行把图集里的这一格拷进新数组，透明像素原样保留。
  for (let y = 0; y < rect.h; y++) {
    const sourceStart = ((rect.y + y) * atlas.width + rect.x) * 4;
    const targetStart = y * rect.w * 4;
    data.set(atlas.data.subarray(sourceStart, sourceStart + rect.w * 4), targetStart);
  }
  return { width: rect.w, height: rect.h, data };
}

/** 走路动画当前状态：朝向、列号、是否移动与步频倍率。 */
export interface BakedCharacterAnimatorState {
  /** 当前朝向；停下后保持最后朝向。 */
  direction: BakedCharacterDirection;
  /** 当前帧列号（0 起，0 即第 1 帧）；停下回到 0。 */
  frame: number;
  /** 当前这一帧是否在移动。 */
  moving: boolean;
  /** 步频倍率：实际播放帧率 = 清单 fps × playbackRate，停下为 0。 */
  playbackRate: number;
}

/** 走路动画步进器：按每帧地面速度更新朝向与帧列，不直接碰渲染。 */
export interface BakedCharacterAnimator {
  /** 只读的当前状态，字段随 step 原地更新。 */
  readonly state: Readonly<BakedCharacterAnimatorState>;
  /** 按这一帧的地面速度（世界像素/秒）步进 dt 秒。 */
  step(dtSeconds: number, vx: number, vy: number): void;
}

/**
 * 建一个走路动画步进器：速度非零时按八向选朝向，并按「实际速度 / 清单速度」缩放步频，
 * 让脚底每帧位移始终等于烘焙时的步幅、不滑步；速度归零时方向保持、帧列回到第 1 帧。
 */
export function createBakedCharacterAnimator(
  manifest: BakedCharacterManifest,
  initialDirection: BakedCharacterDirection = "south",
): BakedCharacterAnimator {
  // 内部相位以「帧」为单位累计，只在移动时推进，停下清零。
  let phase = 0;
  const state: BakedCharacterAnimatorState = {
    direction: initialDirection,
    frame: 0,
    moving: false,
    playbackRate: 0,
  };

  return {
    state,
    step(dtSeconds: number, vx: number, vy: number): void {
      assertWalkStepInput(dtSeconds, vx, vy);
      const speed = Math.hypot(vx, vy);
      // 速度低于阈值视为停下：方向保留，帧列与相位回到起点。
      if (speed <= BAKED_CHARACTER_STOP_SPEED_PX_PER_SEC) {
        phase = 0;
        state.frame = 0;
        state.moving = false;
        state.playbackRate = 0;
        return;
      }
      // 零向量已排除，这里一定能归到八向之一。
      state.direction = bakedCharacterDirectionFromVelocity(vx, vy)!;
      state.moving = true;
      // 地面速度与清单速度的比值就是步频倍率：速度 43 时正好 11 帧/秒。
      state.playbackRate = speed / manifest.speedPxPerSec;
      phase = (phase + dtSeconds * manifest.fps * state.playbackRate) % manifest.frames;
      state.frame = Math.floor(phase);
    },
  };
}
