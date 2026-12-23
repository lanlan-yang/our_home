/**
 * 程序化地面作画：草地、溪流与岸线全部由坐标哈希与噪声生成，不依赖任何外部材质。
 *
 * 草地的画法参考 SLYNYRD Pixelblog 43：底纹只负责大块明暗，真正的「草丛感」来自
 * 成簇的短笔触——1 像素宽、2–3 像素高的草叶，底端落进底纹、叶尖提亮，密处成簇。
 * 水面参考河流像素画的通用做法：水色按离岸远近分三档、外圈留一圈深色硬边，
 * 内部用单像素宽的波浪线断断续续排出流向，亮线下方压两像素暗影，波峰上点白色波光。
 * 帧与帧之间只移动内部波纹，外圈完全不动。
 */
import type { RgbaImage } from "ply2d";
import type { RgbColor } from "./color.ts";
import { hash2, valueNoise } from "./noise.ts";
import { samplePolyline, type GroundPoint } from "./ground-layout.ts";

/** 草地七档绿：0 最深（草叶根部、斑块阴影），6 最亮（叶尖）。取值按整图 key-art-03 的草地亮度分位抽。 */
const GRASS_TONES: RgbColor[] = [
  { r: 87, g: 118, b: 30 },
  { r: 118, g: 146, b: 29 },
  { r: 138, g: 162, b: 28 },
  { r: 157, g: 175, b: 26 },
  { r: 171, g: 185, b: 26 },
  { r: 184, g: 194, b: 27 },
  { r: 199, g: 209, b: 34 },
];

/** 小花四色：白、金、天蓝、淡粉，都是 1 像素的点，靠数量而不是尺寸才看得出是花。 */
const FLOWER_COLORS: RgbColor[] = [
  { r: 242, g: 244, b: 226 },
  { r: 248, g: 214, b: 96 },
  { r: 152, g: 190, b: 228 },
  { r: 240, g: 170, b: 190 },
];

/** 溪水：深处、中间、岸边硬边、波光亮线、亮线下暗影、白波光。取值按整图 key-art-03 的水面亮度分位抽。 */
export const WATER_COLORS = {
  deep: { r: 20, g: 155, b: 179 },
  mid: { r: 22, g: 169, b: 189 },
  rim: { r: 37, g: 74, b: 84 },
  wave: { r: 68, g: 202, b: 220 },
  waveShadow: { r: 27, g: 134, b: 160 },
  sparkle: { r: 220, g: 241, b: 248 },
} satisfies Record<string, RgbColor>;

/** 岸线沙土：贴水湿沙、干沙、亮沙、与草地交界的暗线。 */
export const BANK_COLORS = {
  wet: { r: 120, g: 110, b: 88 },
  sand: { r: 142, g: 132, b: 104 },
  light: { r: 166, g: 156, b: 128 },
  dark: { r: 98, g: 90, b: 74 },
} satisfies Record<string, RgbColor>;

/** 岸上碎石的深浅两档。 */
const PEBBLE_COLORS: RgbColor[] = [
  { r: 120, g: 118, b: 112 },
  { r: 164, g: 162, b: 154 },
];

/** 草叶笔触的网格：每格最多出一根草叶，格内抖动落点，密而不乱。 */
const BLADE_CELL = 4;

/** 单格出草叶的概率。 */
const BLADE_CHANCE = 0.5;

/** 草簇的网格与概率：草簇比单根草叶更高更亮，是「成簇」的来源。 */
const TUFT_CELL = 16;
const TUFT_CHANCE = 0.55;

/** 波纹段的长度：每帧推进「段长 / 帧数」，若干帧正好走完一段，循环时无缝接上。 */
const WAVE_SEGMENT = 14;

/** 把像素写进图像，alpha 固定不透明。 */
function writePixel(image: RgbaImage, x: number, y: number, color: RgbColor): void {
  const dst = (y * image.width + x) * 4;
  image.data[dst] = color.r;
  image.data[dst + 1] = color.g;
  image.data[dst + 2] = color.b;
  image.data[dst + 3] = 255;
}

/** 按包围盒逐像素回调，超出图像范围的部分裁掉。 */
export function forEachPixel(
  image: RgbaImage,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  visit: (x: number, y: number) => void,
): void {
  const x0 = Math.max(0, Math.floor(minX));
  const y0 = Math.max(0, Math.floor(minY));
  const x1 = Math.min(image.width - 1, Math.ceil(maxX));
  const y1 = Math.min(image.height - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) visit(x, y);
  }
}

/** 把色调档夹在草色的合法区间里。 */
function clampTone(index: number): number {
  return index < 0 ? 0 : index > GRASS_TONES.length - 1 ? GRASS_TONES.length - 1 : index;
}

/**
 * 画一根草叶：从 `(x, y)` 向上长 `height` 像素，`lean` 只作用在叶尖那一像素。
 * 整根笔触是同一种绿（叶尖高一档），一根草叶就是一条实心笔画；
 * 逐像素换色的话，放大后只会看到一串杂色点，也就是「雪花」。
 */
function drawBlade(
  image: RgbaImage,
  x: number,
  y: number,
  height: number,
  lean: number,
  shaftTone: number,
  tipTone: number,
): void {
  for (let i = 0; i < height; i++) {
    const px = x + (i === height - 1 ? lean : 0);
    const py = y - i;
    if (px < 0 || py < 0 || px >= image.width || py >= image.height) continue;
    writePixel(image, px, py, GRASS_TONES[clampTone(i === height - 1 ? tipTone : shaftTone)]!);
  }
}

/** 在草簇底下压一小片暗色，让草叶有「从草里长出来」的根，而不是浮在草地上。 */
function drawBladeShadow(image: RgbaImage, x: number, y: number, tone: number): void {
  for (let dy = 0; dy <= 1; dy++) {
    for (let dx = -1; dx <= 2; dx++) {
      const px = x + dx;
      const py = y + dy;
      if (px < 0 || py < 0 || px >= image.width || py >= image.height) continue;
      writePixel(image, px, py, GRASS_TONES[clampTone(tone)]!);
    }
  }
}

/**
 * 铺一整片草地：先按两档噪声铺大块明暗底纹，再撒单根草叶、成簇的草团与压在亮斑里的暗色草叶，
 * 最后按噪声密度撒小花。整片草地只有 GRASS_TONES 与 FLOWER_COLORS 里的颜色。
 */
export function paintGrass(image: RgbaImage): void {
  const { width, height } = image;
  const tones = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // 粗网格给大块起伏，细网格补一层弱起伏；量化后是一片片柔和的明暗斑块。
      const macro = valueNoise(x, y, 46, 3);
      const meso = valueNoise(x, y, 12, 4);
      const index = clampTone(Math.round(3 + (macro * 0.55 + meso * 0.45 - 0.5) * 3.8));
      tones[y * width + x] = index;
      writePixel(image, x, y, GRASS_TONES[index]!);
    }
  }

  // 单根草叶：每格最多一根，2–3 像素高，比所在底色亮一档、叶尖再亮一档；
  // 同一根笔触只用一个色，放大看才是一条草，而不是一串杂色点。
  const cellsX = Math.ceil(width / BLADE_CELL) + 1;
  const cellsY = Math.ceil(height / BLADE_CELL) + 1;
  for (let cy = 0; cy < cellsY; cy++) {
    for (let cx = 0; cx < cellsX; cx++) {
      if (hash2(cx, cy, 31) >= BLADE_CHANCE) continue;
      const x = cx * BLADE_CELL + Math.floor(hash2(cx, cy, 32) * BLADE_CELL);
      const y = cy * BLADE_CELL + Math.floor(hash2(cx, cy, 33) * BLADE_CELL);
      if (x >= width || y < 1 || y >= height) continue;
      const baseTone = tones[y * width + x]!;
      const bladeHeight = hash2(cx, cy, 34) < 0.25 ? 3 : 2;
      const leanRoll = hash2(cx, cy, 35);
      const lean = leanRoll < 0.25 ? -1 : leanRoll < 0.5 ? 1 : 0;
      const shaft = baseTone + 1;
      drawBlade(image, x, y, bladeHeight, lean, shaft, shaft + (bladeHeight > 2 ? 2 : 1));
    }
  }

  // 草簇：一片暗根上并排几根更高的草叶，中间高两边矮，是「成簇」的视觉重心。
  const tuftsX = Math.ceil(width / TUFT_CELL) + 1;
  const tuftsY = Math.ceil(height / TUFT_CELL) + 1;
  for (let cy = 0; cy < tuftsY; cy++) {
    for (let cx = 0; cx < tuftsX; cx++) {
      if (hash2(cx, cy, 41) >= TUFT_CHANCE) continue;
      const baseX = cx * TUFT_CELL + 4 + Math.floor(hash2(cx, cy, 42) * (TUFT_CELL - 8));
      const baseY = cy * TUFT_CELL + 6 + Math.floor(hash2(cx, cy, 43) * (TUFT_CELL - 8));
      if (baseY < 5 || baseX < 5 || baseX >= width - 5 || baseY >= height) continue;
      const baseTone = tones[baseY * width + baseX]!;
      drawBladeShadow(image, baseX, baseY, baseTone - 2);
      const count = 3 + Math.floor(hash2(cx, cy, 44) * 3);
      for (let i = 0; i < count; i++) {
        const offset = i - (count - 1) / 2;
        const x = baseX + Math.round(offset * 2.4) + Math.floor(hash2(cx * 9 + i, cy, 45) * 3) - 1;
        const y = baseY - Math.floor(hash2(cx * 9 + i, cy, 46) * 2);
        const bladeHeight = 3 + Math.round((2 - Math.abs(offset)) * 0.8);
        const lean = offset < 0 ? -1 : offset > 0 ? 1 : 0;
        const shaft = baseTone + 2 + (Math.abs(offset) < 1 ? 1 : 0);
        drawBlade(image, x, y, bladeHeight, lean, shaft, shaft + 1);
      }
    }
  }

  // 暗处的草叶：比底色暗两档的短笔，压在亮斑里打断均匀，也当草丛投下的阴影。
  for (let cy = 0; cy < Math.ceil(height / 7) + 1; cy++) {
    for (let cx = 0; cx < Math.ceil(width / 7) + 1; cx++) {
      if (hash2(cx, cy, 51) > 0.38) continue;
      const x = cx * 7 + Math.floor(hash2(cx, cy, 52) * 7);
      const y = cy * 7 + Math.floor(hash2(cx, cy, 53) * 7);
      if (x >= width || y < 2 || y >= height) continue;
      const baseTone = tones[y * width + x]!;
      const lean = hash2(cx, cy, 55) < 0.5 ? -1 : 1;
      const darkTone = baseTone - 2;
      drawBlade(image, x, y, hash2(cx, cy, 56) < 0.3 ? 3 : 2, lean, darkTone, darkTone);
    }
  }

  // 小花：低频噪声决定花丛长在哪一带，一丛 3–6 朵同色小花，成片而不是均匀的棋盘。
  for (let cy = 0; cy < Math.ceil(height / 26) + 1; cy++) {
    for (let cx = 0; cx < Math.ceil(width / 26) + 1; cx++) {
      const centerX = cx * 26 + Math.floor(hash2(cx, cy, 61) * 26);
      const centerY = cy * 26 + Math.floor(hash2(cx, cy, 62) * 26);
      if (centerX >= width || centerY >= height) continue;
      if (valueNoise(centerX, centerY, 78, 63) < 0.58) continue;
      if (hash2(cx, cy, 64) > 0.62) continue;
      const colorRoll = hash2(cx, cy, 65);
      const color =
        FLOWER_COLORS[colorRoll < 0.56 ? 0 : colorRoll < 0.8 ? 1 : colorRoll < 0.92 ? 2 : 3]!;
      const count = 3 + Math.floor(hash2(cx, cy, 66) * 4);
      for (let i = 0; i < count; i++) {
        const fx = centerX + Math.floor(hash2(cx * 5 + i, cy, 67) * 13) - 6;
        const fy = centerY + Math.floor(hash2(cx * 5 + i, cy, 68) * 11) - 5;
        if (fx < 0 || fy < 1 || fx >= width || fy >= height) continue;
        writePixel(image, fx, fy, color);
      }
    }
  }
}

/** 一条溪流的作画参数：几何沿用 ground-layout 里的折线。 */
export interface StreamPaint {
  points: GroundPoint[];
  /** 水面宽度（像素）。 */
  width: number;
  /** 单侧岸线宽度（像素）。 */
  bankWidth: number;
}

/**
 * 画一帧溪流：水色按离岸远近分档、外圈压深色硬边，内部叠沿流向移动的波浪线与波光，
 * 岸线是湿沙到干沙的过渡，撒少量碎石。`frame` 只影响内部波纹，水岸轮廓每帧完全一致。
 */
export function paintStream(
  image: RgbaImage,
  stream: StreamPaint,
  frame = 0,
  frameCount = 1,
): void {
  const half = stream.width / 2;
  const outer = half + stream.bankWidth;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of stream.points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  // 每帧把波纹整体往下游推「段长 / 帧数」，走完 `frameCount` 帧正好一段，循环播放时接缝无跳变。
  const drift = (frame / Math.max(1, frameCount)) * WAVE_SEGMENT;

  forEachPixel(image, minX - outer - 2, minY - outer - 2, maxX + outer + 2, maxY + outer + 2, (x, y) => {
    const sample = samplePolyline(x + 0.5, y + 0.5, stream.points);
    if (sample.distance > outer + 1) return;
    const { along } = sample;
    // 岸线内缘随流向缓慢摆动，水边不是一条尺子画出来的直边；摆动最多让水面略超名义半宽约 0.3 像素，
    // 仍在桥面覆盖余量内，桥面永远盖得住水面。
    const wobble = (valueNoise(0, along, 26, 41) - 0.5) * 3;
    const edge = half - 1.2 + wobble;
    // 岸宽也跟着流向变窄变宽（三到六像素），否则岸线会像一条等宽的木板。
    const bankWidth = stream.bankWidth * (0.55 + 0.45 * valueNoise(0, along, 41, 42));
    const cross = sample.side * sample.distance;

    if (sample.distance <= edge) {
      paintWaterPixel(image, x, y, sample.distance, along, cross, edge, drift);
      return;
    }
    const bankOuter = edge + bankWidth;
    if (sample.distance > bankOuter) return;
    // 岸的外侧留一条锯齿状的缺口，让底下已经画好的草地与草叶露出来，
    // 岸线就不会是一条平直的沙边，而是草从岸边探出来。
    if (sample.distance > bankOuter - 1.6 && hash2(Math.floor(x / 2), Math.floor(y / 2), 91) < 0.5) {
      return;
    }
    paintBankPixel(image, x, y, sample.distance, edge, bankOuter);
  });
}

/** 池塘的作画参数：几何沿用 ground-layout 里的椭圆。 */
export interface PondPaint {
  /** 椭圆中心横坐标（像素）。 */
  cx: number;
  /** 椭圆中心纵坐标（像素）。 */
  cy: number;
  /** 横向半轴（像素）。 */
  rx: number;
  /** 纵向半轴（像素）。 */
  ry: number;
  /** 单侧岸线宽度（像素）。 */
  bankWidth: number;
}

/**
 * 画一帧池塘：与溪流共用同一套水色、岸线色与波纹画法，边缘按噪声缓慢起伏形成自然岸线。
 * `frame` 只影响内部波纹，水岸轮廓每帧完全一致。
 */
export function paintPond(
  image: RgbaImage,
  pond: PondPaint,
  frame = 0,
  frameCount = 1,
): void {
  const margin = pond.bankWidth + 6;
  const drift = (frame / Math.max(1, frameCount)) * WAVE_SEGMENT;
  // 归一化半径到像素距离的局部比例：椭圆四角的岸线宽度更接近名义像素宽度。
  const minRadius = Math.min(pond.rx, pond.ry);
  forEachPixel(
    image,
    pond.cx - pond.rx - margin,
    pond.cy - pond.ry - margin,
    pond.cx + pond.rx + margin,
    pond.cy + pond.ry + margin,
    (x, y) => {
      const dx = x + 0.5 - pond.cx;
      const dy = y + 0.5 - pond.cy;
      const r = Math.hypot(dx / pond.rx, dy / pond.ry);
      // 岸线内侧随位置缓慢摆动，过渡自然，不出现尺子画出的椭圆硬边。
      const wobble =
        (valueNoise(x, y, 34, 95) - 0.5) * 0.12 + (valueNoise(x, y, 13, 96) - 0.5) * 0.05;
      const edge = 1 + wobble;
      const gradient = Math.hypot(dx / (pond.rx * pond.rx), dy / (pond.ry * pond.ry));
      // 沿椭圆法线方向把归一化半径换算成像素距离；中心附近退化时退回短半轴。
      const localScale = gradient > 1e-9 ? Math.max(r, 1e-6) / gradient : minRadius;
      const edgePx = edge * localScale;
      const pixelRadius = r * localScale;
      if (r <= edge) {
        paintWaterPixel(image, x, y, pixelRadius, dx, dy + dx * 0.12, edgePx, drift);
        return;
      }
      const fromWater = pixelRadius - edgePx;
      if (fromWater > pond.bankWidth) return;
      // 岸线外缘留出锯齿缺口，让底下的草地与草叶露出来。
      if (fromWater > pond.bankWidth - 1.6 && hash2(Math.floor(x / 2), Math.floor(y / 2), 91) < 0.5) {
        return;
      }
      paintBankPixel(image, x, y, edgePx + fromWater, edgePx, edgePx + pond.bankWidth);
    },
  );
}

/**
 * 水中的一个像素：底色只分「中间水色」与「深处的暗水」两档，深浅交界用二维噪声拖成不规则形状；
 * 岸脚压一圈暗水当作岸影，再叠一层沿流向排开的短波纹。
 */
function paintWaterPixel(
  image: RgbaImage,
  x: number,
  y: number,
  distance: number,
  along: number,
  cross: number,
  edge: number,
  drift: number,
): void {
  if (distance > edge - 1.1) {
    writePixel(image, x, y, WATER_COLORS.rim);
    return;
  }
  // 深浅只由二维噪声决定，且两档色差很小，水面才不是「三条与岸线平行的长色带」。
  const body = valueNoise(along * 0.5, cross, 26, 43);
  let color: RgbColor = body > 0.52 ? WATER_COLORS.deep : WATER_COLORS.mid;
  // 岸脚三到五像素压暗，宽度随流向变，读作岸影。
  const shadowWidth = 2.5 + valueNoise(0, along, 22, 44) * 3;
  if (edge - distance < shadowWidth) color = WATER_COLORS.deep;

  // 波纹：沿流向拉出的细亮线，横向每 6 像素一条，线本身随流向缓慢摆动；
  // 每条线再切成 4–8 像素的短笔、留出不等的断口，整段随帧向下游平移，看上去就是水在流。
  const band = cross + 2.4 * Math.sin(along / 17) + 0.9 * Math.sin(along / 5.3);
  const line = Math.floor((band + 160) / 6);
  const linePhase = band + 160 - line * 6;
  const travelled = along - drift;
  const segment = Math.floor(travelled / WAVE_SEGMENT);
  const segmentPhase = travelled - segment * WAVE_SEGMENT;
  const dashDrawn =
    hash2(line, segment, 81) < 0.5 &&
    segmentPhase < 4 + Math.floor(hash2(line, segment, 82) * 5);
  if (dashDrawn && distance < edge - 2) {
    if (linePhase < 1.2) {
      color = hash2(line, segment, 84) < 0.25 ? WATER_COLORS.sparkle : WATER_COLORS.wave;
    } else if (linePhase < 2.2) {
      // 亮线下游侧压一像素暗影，波纹才有厚度，而不是浮在面上的白线。
      color = WATER_COLORS.waveShadow;
    }
  }
  writePixel(image, x, y, color);
}

/** 岸线的一个像素：贴水是湿沙，往外是干沙，最后一像素压暗，再撒少量碎石。 */
function paintBankPixel(
  image: RgbaImage,
  x: number,
  y: number,
  distance: number,
  edge: number,
  bankOuter: number,
): void {
  const fromWater = distance - edge;
  let color: RgbColor;
  if (fromWater < 2) color = BANK_COLORS.wet;
  else if (distance > bankOuter - 1.2) color = BANK_COLORS.dark;
  else {
    // 干沙的深浅用噪声铺开，逐像素哈希只会把岸线染成一片颗粒。
    const patch = valueNoise(x, y, 8, 77);
    color = patch > 0.58 ? BANK_COLORS.light : patch < 0.42 ? BANK_COLORS.wet : BANK_COLORS.sand;
  }

  // 碎石：6×6 网格里挑格子摆 2–3 像素宽的圆石，上亮下暗，底边再压一像素影子。
  if (fromWater >= 1) {
    const cellX = Math.floor(x / 6);
    const cellY = Math.floor(y / 6);
    if (hash2(cellX, cellY, 72) < 0.46) {
      const width = hash2(cellX, cellY, 75) < 0.4 ? 3 : 2;
      const offsetX = Math.floor(hash2(cellX, cellY, 73) * (6 - width));
      const offsetY = Math.floor(hash2(cellX, cellY, 74) * 3);
      const localX = x - cellX * 6 - offsetX;
      const localY = y - cellY * 6 - offsetY;
      if (localX >= 0 && localX < width) {
        if (localY === 0) color = PEBBLE_COLORS[1]!;
        else if (localY === 1) color = PEBBLE_COLORS[0]!;
        else if (localY === 2) color = BANK_COLORS.dark;
      }
    }
  }
  writePixel(image, x, y, color);
}
