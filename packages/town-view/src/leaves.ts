/**
 * 花瓣与枫叶飘落：樱花花瓣和枫叶共用同一套 2D 飘落实现，
 * 贴图、下落速度、横向漂移与摆动幅度全部来自参数表；
 * 落点按溪流分东岸飘粉、西岸飘红，活动范围跟随自适应视野下的相机可见区域。
 * 不引入物理或粒子库：位置按存活时间解析计算，给定时间步进后可预测。
 */
import { packRgba, type RgbaImage, type Stage } from "ply2d";
import type { Scene } from "ply2d/scene";
import { MAP_HEIGHT } from "./constants";
import { streamCenterXAt } from "./ground-layout";

/** 相机可见区域（世界坐标）与逻辑画布尺寸，飘落范围与在场片数都按它算。 */
export interface LeafView {
  /** 逻辑画布宽度（像素）。 */
  width: number;
  /** 逻辑画布高度（像素）。 */
  height: number;
  /** 可见区域左边界（世界横坐标）。 */
  left: number;
  /** 可见区域右边界（世界横坐标）。 */
  right: number;
  /** 可见区域上边界（世界纵坐标）。 */
  top: number;
  /** 可见区域下边界（世界纵坐标）。 */
  bottom: number;
}

/** 从场景相机与逻辑画布换算出当前可见区域；窗口缩放后逻辑尺寸变化会自动反映。 */
export function leafViewFromCamera(scene: Scene): LeafView {
  const width = scene.stage.aw;
  const height = scene.stage.ah;
  const { x, y, squash } = scene.camera;
  return {
    width,
    height,
    left: x - width / 2,
    right: x + width / 2,
    // 屏幕纵向按 squash 压缩，换回世界单位时除以 squash。
    top: y - height / 2 / squash,
    bottom: y + height / 2 / squash,
  };
}

/** 一套飘落贴图的参数：贴图、下落速度、横向漂移、横向摆幅与摆动频率。 */
export interface FallingLeafSpec {
  /** 贴图：透明像素不画，其余像素按 1:1 覆盖到逻辑画布。 */
  texture: RgbaImage;
  /** 下落速度（世界像素/秒，向下为正）。 */
  fallSpeed: number;
  /** 横向漂移速度（世界像素/秒，向东为正）。 */
  driftSpeed: number;
  /** 横向摆动幅度（世界像素）。 */
  swayAmplitude: number;
  /** 横向摆动角频率（弧度/秒）。 */
  swayFrequency: number;
}

/** 花瓣与枫叶两套参数；两者共用同一套飘落步进与绘制实现。 */
export interface FallingLeafSpecs {
  /** 东岸樱花花瓣。 */
  petal: FallingLeafSpec;
  /** 西岸枫叶。 */
  maple: FallingLeafSpec;
}

/** 用字符像素表生成一张小贴图：空格透明，其余字符查调色板。 */
function buildTexture(
  rows: readonly string[],
  palette: Record<string, readonly [number, number, number]>,
): RgbaImage {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const data = new Uint8ClampedArray(width * height * 4);
  // 逐行逐列扫描字符表：命中的字符写对应调色板颜色，空格保持透明。
  for (let y = 0; y < height; y++) {
    const row = rows[y] ?? "";
    for (let x = 0; x < width; x++) {
      const color = palette[row[x] ?? " "];
      // 空格或未定义字符不写像素，保留透明底。
      if (!color) continue;
      const i = (y * width + x) * 4;
      data[i] = color[0];
      data[i + 1] = color[1];
      data[i + 2] = color[2];
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

/** 樱花花瓣三像素菱形：颜色取自定稿整图色板的樱粉与高光粉。 */
const SAKURA_PETAL_TEXTURE = buildTexture([" P ", "PpP", " P "], {
  P: [251, 163, 211],
  p: [251, 212, 235],
});

/** 枫叶三像素菱形加底部叶柄：颜色取自定稿整图色板的枫叶橙红。 */
const MAPLE_LEAF_TEXTURE = buildTexture([" M ", "MmM", " m "], {
  M: [236, 84, 20],
  m: [244, 99, 27],
});

/** 默认参数：花瓣轻慢、枫叶略快，三像素贴图保证动效克制不抢戏。 */
export const DEFAULT_FALLING_LEAF_SPECS: FallingLeafSpecs = {
  petal: {
    texture: SAKURA_PETAL_TEXTURE,
    fallSpeed: 16,
    driftSpeed: 3,
    swayAmplitude: 6,
    swayFrequency: 1.6,
  },
  maple: {
    texture: MAPLE_LEAF_TEXTURE,
    fallSpeed: 21,
    driftSpeed: 2.5,
    swayAmplitude: 8,
    swayFrequency: 1.2,
  },
};

/** 飘落颗粒类型：东岸樱花花瓣或西岸枫叶。 */
export type FallingLeafKind = "petal" | "maple";

/** 一片飘落颗粒的完整状态；位置由存活时间解析计算，给定步进序列可复现。 */
export interface FallingLeaf {
  /** 当前世界横坐标（像素）。 */
  x: number;
  /** 当前世界纵坐标（像素）。 */
  y: number;
  /** 已存活秒数；复位时归零。 */
  age: number;
  /** 当前使用的贴图类型。 */
  kind: FallingLeafKind;
  /** 横向摆动中心（世界横坐标）。 */
  baseX: number;
  /** 初始世界纵坐标。 */
  spawnY: number;
  /** 下落速度倍率（让每片快慢略有不同）。 */
  speedScale: number;
  /** 横向摆幅倍率（让每片摆幅略有不同）。 */
  swayScale: number;
  /** 横向摆动的初相位（弧度）。 */
  phase: number;
}

/** 飘落控制器：维护当前颗粒并按时间步进，出界时复位到视野外。 */
export interface FallingLeaves {
  /** 当前颗粒；数量随视野面积在 12–20 之间浮动。 */
  readonly leaves: readonly FallingLeaf[];
  /** 实际使用的花瓣与枫叶参数（贴图、速度、摆幅）。 */
  readonly specs: FallingLeafSpecs;
  /** 按时间步进；视野变化（窗口缩放、相机移动）时按新视野回收出界颗粒。 */
  step(dtSeconds: number, view: LeafView): void;
}

/** 创建飘落控制器的可选参数：固定种子便于测试复现，也可替换贴图与速度参数。 */
export interface FallingLeavesOptions {
  /** 确定性随机种子；不传时使用默认种子。 */
  seed?: number;
  /** 自定义花瓣/枫叶参数；不传时使用默认三像素贴图与速度。 */
  specs?: FallingLeafSpecs;
}

/** 默认随机种子：固定种子保证同一视野与步进序列得到完全一致的位置。 */
const DEFAULT_LEAF_SEED = 0x40a7c1e5;

/** 基准视野面积对应的每片颗粒占位：480×270 约 14 片，窗口越大颗粒越多。 */
const LEAF_AREA_PER_GRAIN = 9000;
/** 最少跟踪片数：留出从视野上方落入的空档后，屏幕内仍能保持约 12 片以上。 */
const LEAF_MIN_COUNT = 14;
/** 最多跟踪片数：保持克制，不让飘落抢戏。 */
const LEAF_MAX_COUNT = 20;

/** 初始生成时离左右边界留出的余量，避免一开始就贴着边缘。 */
const LEAF_INSIDE_MARGIN = 8;
/** 从视野上方复位时离顶边的最小距离（世界像素）。 */
const LEAF_ABOVE_MIN = 2;
/** 从视野上方复位时额外向上的随机跨度。 */
const LEAF_ABOVE_SPAN = 18;
/** 从视野左右外侧复位时离边缘的最小距离，大于最大摆幅避免立刻跳回画面。 */
const LEAF_SIDE_MIN = 12;
/** 从视野左右外侧复位时的额外随机跨度。 */
const LEAF_SIDE_SPAN = 10;
/** 颗粒超出视野左右这么远就回收到另一侧外面。 */
const LEAF_WRAP_SIDE_LIMIT = 24;
/** 颗粒落出视野底边这么远就回收到视野上方。 */
const LEAF_WRAP_BOTTOM_LIMIT = 12;
/** 颗粒被相机甩到视野上方这么远就回收到视野上方近处。 */
const LEAF_WRAP_TOP_LIMIT = 32;

/** 复位位置：初始在视野内，其余都在视野外，避免在画面中间突然出现颗粒。 */
type LeafResetPlacement = "inside" | "above" | "left" | "right";

/** 确定性伪随机数发生器（mulberry32）：同一 seed 每次生成同一序列。 */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 把世界纵坐标夹到地图范围，供按溪流分东岸/西岸时查询中心线。 */
function clampMapY(y: number): number {
  return Math.max(0, Math.min(MAP_HEIGHT, y));
}

/** 按逻辑画布面积决定在场片数：基准 480×270 约 14 片，始终限制在 14–20 片（屏幕内约 12–20 片）。 */
export function desiredFallingLeafCount(viewWidth: number, viewHeight: number): number {
  const area = Math.max(1, viewWidth) * Math.max(1, viewHeight);
  const count = Math.round(area / LEAF_AREA_PER_GRAIN);
  return Math.max(LEAF_MIN_COUNT, Math.min(LEAF_MAX_COUNT, count));
}

/** 建一片空状态颗粒，随后由 resetLeaf 填入随机参数与位置。 */
function createEmptyLeaf(): FallingLeaf {
  return {
    x: 0,
    y: 0,
    age: 0,
    kind: "petal",
    baseX: 0,
    spawnY: 0,
    speedScale: 1,
    swayScale: 1,
    phase: 0,
  };
}

/**
 * 复位一片颗粒：重掷速度、摆幅与相位，并按落点所在溪流侧决定贴图。
 * 除初始生成外，所有复位点都在当前视野之外（上方或左右外侧），
 * 让颗粒自然飘入画面，而不是在可见区域里突然出现。
 */
function resetLeaf(
  leaf: FallingLeaf,
  view: LeafView,
  random: () => number,
  specs: FallingLeafSpecs,
  placement: LeafResetPlacement,
): void {
  leaf.age = 0;
  leaf.speedScale = 0.85 + random() * 0.3;
  leaf.swayScale = 0.75 + random() * 0.5;
  leaf.phase = random() * Math.PI * 2;

  // 横向可落点范围：初始与上方复位落在视野宽度内，左右复位落在视野外侧。
  // 视野极窄时按比例缩小边距，保证随机点仍落在 [left, right] 内。
  const viewWidth = Math.max(0, view.right - view.left);
  const inset = Math.min(LEAF_INSIDE_MARGIN, viewWidth / 4);
  const innerLeft = view.left + inset;
  const innerSpan = Math.max(0, viewWidth - inset * 2);
  const verticalSpan = Math.max(1, view.bottom - view.top);
  let targetX: number;
  let targetY: number;
  if (placement === "inside") {
    // 初始生成：直接铺在视野内，让首帧就有约 12–20 片在场。
    targetX = innerLeft + random() * innerSpan;
    targetY = view.top + random() * verticalSpan;
  } else if (placement === "above") {
    // 从视野上方复位：整片在顶边之外，随时间自然落入画面。
    targetX = innerLeft + random() * innerSpan;
    targetY = view.top - LEAF_ABOVE_MIN - random() * LEAF_ABOVE_SPAN;
  } else if (placement === "left") {
    // 从视野左侧外复位：落点离左边界留出大于最大摆幅的距离，不会立刻跳进画面。
    targetX = view.left - LEAF_SIDE_MIN - random() * LEAF_SIDE_SPAN;
    targetY = view.top + random() * verticalSpan;
  } else {
    // 从视野右侧外复位：同理落在右边界之外，靠相对风向左飘入画面。
    targetX = view.right + LEAF_SIDE_MIN + random() * LEAF_SIDE_SPAN;
    targetY = view.top + random() * verticalSpan;
  }

  // 东岸（溪流中心线以东）飘粉、西岸飘红；y 超出地图时按端点中心线判断。
  const streamX = streamCenterXAt(clampMapY(targetY));
  leaf.kind = targetX >= streamX ? "petal" : "maple";
  const spec = specs[leaf.kind];
  const sway = spec.swayAmplitude * leaf.swayScale;
  // baseX 是摆动中心：扣掉初相位偏移，让 age=0 时正好落在 targetX。
  leaf.baseX = targetX - sway * Math.sin(leaf.phase);
  leaf.spawnY = targetY;
  leaf.x = targetX;
  leaf.y = targetY;
}

/**
 * 建一套飘落控制器：首帧按当前视野铺开 12–20 片颗粒，
 * 之后每次 step 按解析公式推进位置，并把出界颗粒复位到视野之外。
 */
export function createFallingLeaves(
  view: LeafView,
  options: FallingLeavesOptions = {},
): FallingLeaves {
  const random = createRandom(options.seed ?? DEFAULT_LEAF_SEED);
  const specs = options.specs ?? DEFAULT_FALLING_LEAF_SPECS;
  const leaves: FallingLeaf[] = [];
  const initialCount = desiredFallingLeafCount(view.width, view.height);
  // 初始按当前视野铺开，首帧就有约 12–20 片颗粒在场。
  for (let i = 0; i < initialCount; i++) {
    const leaf = createEmptyLeaf();
    resetLeaf(leaf, view, random, specs, "inside");
    leaves.push(leaf);
  }
  // 上一次步进时的视野中心横坐标，用来判断相机平移方向，从而把出界颗粒放到正确的入场侧。
  let lastCenterX = (view.left + view.right) / 2;

  return {
    leaves,
    specs,
    step(dtSeconds: number, nextView: LeafView): void {
      const desired = desiredFallingLeafCount(nextView.width, nextView.height);
      // 视野缩放改变在场片数：多出的移除，新增的放到视野上方慢慢落入，不在画面中间突然出现。
      while (leaves.length > desired) leaves.pop();
      while (leaves.length < desired) {
        const leaf = createEmptyLeaf();
        resetLeaf(leaf, nextView, random, specs, "above");
        leaves.push(leaf);
      }

      // 负时间步按 0 处理，避免颗粒倒着飞回视野上方。
      const dt = Math.max(0, dtSeconds);
      // 相机横向速度（世界像素/秒）：用于判断颗粒出界后应从哪一侧重新飘入。
      const nextCenterX = (nextView.left + nextView.right) / 2;
      const cameraVx = dt > 0 ? (nextCenterX - lastCenterX) / dt : 0;
      lastCenterX = nextCenterX;

      for (const leaf of leaves) {
        leaf.age += dt;
        const spec = specs[leaf.kind];
        const fall = spec.fallSpeed * leaf.speedScale;
        const drift = spec.driftSpeed * leaf.speedScale;
        const sway = spec.swayAmplitude * leaf.swayScale;
        // 解析公式：纵向下落 + 横向漂移 + 正弦摆动，给定 age 后位置唯一可预测。
        leaf.y = leaf.spawnY + fall * leaf.age;
        leaf.x =
          leaf.baseX +
          drift * leaf.age +
          sway * Math.sin(leaf.phase + spec.swayFrequency * leaf.age);

        // 出界回收：落出底边或离视野上方太远时回到视野上方。
        if (leaf.y > nextView.bottom + LEAF_WRAP_BOTTOM_LIMIT) {
          resetLeaf(leaf, nextView, random, specs, "above");
        } else if (leaf.y < nextView.top - LEAF_WRAP_TOP_LIMIT) {
          resetLeaf(leaf, nextView, random, specs, "above");
        } else if (
          leaf.x < nextView.left - LEAF_WRAP_SIDE_LIMIT ||
          leaf.x > nextView.right + LEAF_WRAP_SIDE_LIMIT
        ) {
          // 横向出界：按相对速度决定从哪侧飘入，避免复位到会继续飘出的一侧反复触发回收。
          // 相对速度向右（>0）就从左侧外进入；向左（<0）就从右侧外进入；几乎静止则从上方落下。
          const relativeVx = drift - cameraVx;
          if (relativeVx > 0.5) {
            resetLeaf(leaf, nextView, random, specs, "left");
          } else if (relativeVx < -0.5) {
            resetLeaf(leaf, nextView, random, specs, "right");
          } else {
            resetLeaf(leaf, nextView, random, specs, "above");
          }
        }
      }
    },
  };
}

/**
 * 把飘落颗粒画进逻辑画布：以颗粒中心对齐世界坐标，横向整像素、纵向按 squash 压缩后取整，
 * 与场景实体使用同一套相机取整规则，相机平移时不会半像素抖动。
 * 只覆盖不透明像素；因为调用方在实体之前绘制，房屋立面与鸟居会自然盖住经过的颗粒。
 */
export function drawFallingLeaves(
  stage: Stage,
  falling: FallingLeaves,
  originX: number,
  originY: number,
  squash: number,
): void {
  for (const leaf of falling.leaves) {
    const { texture } = falling.specs[leaf.kind];
    const centerX = Math.round(originX + leaf.x);
    const centerY = Math.round(originY + leaf.y * squash);
    const left = centerX - (texture.width >> 1);
    const top = centerY - (texture.height >> 1);
    // 逐行逐列把贴图的不透明像素覆盖到逻辑画布上。
    for (let py = 0; py < texture.height; py++) {
      for (let px = 0; px < texture.width; px++) {
        const source = (py * texture.width + px) * 4;
        const alpha = texture.data[source + 3] ?? 0;
        // 透明像素跳过，保留底下的地面或其它颗粒。
        if (alpha === 0) continue;
        const x = left + px;
        const y = top + py;
        // 屏幕外的像素直接跳过，避免越界写入。
        if (x < 0 || x >= stage.aw || y < 0 || y >= stage.ah) continue;
        stage.buf32[y * stage.aw + x] = packRgba(
          texture.data[source] ?? 0,
          texture.data[source + 1] ?? 0,
          texture.data[source + 2] ?? 0,
          alpha,
        );
      }
    }
  }
}
