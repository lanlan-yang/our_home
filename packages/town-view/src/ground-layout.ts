/**
 * 俯视小镇地面底图的排版坐标：溪流、石板主街、石板广场、集市广场、池塘、土路与桥位。
 * 单位都是地图像素（1536×864，瓦片 16），与烘焙好的 ground-01 底图一致，
 * 排版表与测试直接引用这里的常量来对齐道路、溪流、广场、池塘与桥位，不再另抄一份坐标。
 *
 * 分区按溪流分成东岸与西岸：溪流从地图北边缘偏东斜穿到南边缘偏西，
 * 东岸北部是拉长后的石板主街，主街西端是石板广场，往东南接集市广场；
 * 东岸南部一条樱花道往东南去鸟居，西岸是枫林小径与独立池塘。
 * 木桥是唯一的过河点：48×16（3×1 格）的桥面横跨溪流，东桥头接石板广场的土路。
 */

/** 地图像素坐标。 */
export interface GroundPoint {
  /** 世界横坐标（地图像素列）。 */
  x: number;
  /** 世界纵坐标（地图像素行）。 */
  y: number;
}

/** 一条有宽度的折线：溪流和土路都用它描述。 */
export interface GroundStroke {
  /** 折线的像素宽度（横跨折线方向）。 */
  width: number;
  /** 折线的顶点序列，按绘制顺序排列。 */
  points: GroundPoint[];
}

/** 轴对齐矩形，`x` / `y` 是左上角。 */
export interface GroundRect {
  /** 左上角横坐标（像素）。 */
  x: number;
  /** 左上角纵坐标（像素）。 */
  y: number;
  /** 矩形宽度（像素）。 */
  width: number;
  /** 矩形高度（像素）。 */
  height: number;
}

/** 椭圆：池塘按中心与长短半轴描述。 */
export interface GroundEllipse {
  /** 椭圆中心横坐标（像素）。 */
  cx: number;
  /** 椭圆中心纵坐标（像素）。 */
  cy: number;
  /** 横向半轴（像素）。 */
  rx: number;
  /** 纵向半轴（像素）。 */
  ry: number;
}

/**
 * 溪流：北边缘 → 南边缘的斜向折线，宽 40 像素（2.5 格），
 * 两岸各 6 像素岸线。折线整体偏西，把地图切成东岸（镇子、广场与樱花道）和西岸（枫林与池塘）。
 */
export const STREAM = {
  width: 40,
  bankWidth: 6,
  points: [
    { x: 832, y: 0 },
    { x: 816, y: 128 },
    { x: 784, y: 288 },
    { x: 736, y: 480 },
    { x: 688, y: 672 },
    { x: 656, y: 864 },
  ],
} satisfies GroundStroke & { bankWidth: number };

/**
 * 石板主街：东岸北部一条东西向的三格宽街道，房子沿街南北两侧排。
 * 西端从石板广场东缘起，一直延伸到地图东侧，比旧地图的 320 像素明显拉长。
 */
export const MAIN_STREET: GroundRect = { x: 864, y: 96, width: 480, height: 48 };

/** 石板广场：主街西端的岔路口，往南接土路去木桥，往东南接集市广场。 */
export const PLAZA: GroundRect = { x: 864, y: 80, width: 64, height: 144 };

/** 集市广场：石板广场东南侧更大的开阔铺装空地，为后续摊位预留空间。 */
export const MARKET_PLAZA: GroundRect = { x: 944, y: 240, width: 240, height: 176 };

/**
 * 池塘：西岸南侧的独立静水水面，不与溪流连通、不增加过河点。
 * `bankWidth` 是岸线总宽度（像素），水面与岸线的轮廓由程序化噪声自然摆动。
 */
export const POND = {
  cx: 384,
  cy: 688,
  rx: 96,
  ry: 64,
  bankWidth: 10,
} satisfies GroundEllipse & { bankWidth: number };

/** 木桥：48×16 的桥面横跨溪流，`x` / `y` 是桥面左上角；精灵按底边中心 `(774,336)` 落地。 */
export const BRIDGE: GroundRect = { x: 750, y: 320, width: 48, height: 16 };

/** 东岸：石板广场 → 北桥头的土路，末端伸进桥面范围内，铺桥时不会露缝。 */
export const BRIDGE_APPROACH: GroundStroke = {
  width: 24,
  points: [
    { x: 896, y: 224 },
    { x: 864, y: 264 },
    { x: 798, y: 330 },
  ],
};

/** 西岸：南桥头 → 枫林的小径，起点也在桥面范围内，往西南绕过池塘北侧。 */
export const MAPLE_TRAIL: GroundStroke = {
  width: 24,
  points: [
    { x: 750, y: 330 },
    { x: 704, y: 384 },
    { x: 648, y: 456 },
    { x: 592, y: 528 },
    { x: 548, y: 608 },
  ],
};

/** 东岸：主街 → 东南鸟居方向的樱花道。 */
export const SAKURA_PATH: GroundStroke = {
  width: 24,
  points: [
    { x: 1168, y: 144 },
    { x: 1232, y: 288 },
    { x: 1272, y: 432 },
    { x: 1288, y: 576 },
    { x: 1264, y: 704 },
  ],
};

/** 东岸：石板广场 → 集市广场的联络土路，两端都伸进铺装范围，铺装时不会露缝。 */
export const MARKET_ROAD: GroundStroke = {
  width: 24,
  points: [
    { x: 904, y: 216 },
    { x: 1008, y: 280 },
  ],
};

/** 全部土路，烘焙时按同一套处理参数依次画。 */
export const DIRT_PATHS: GroundStroke[] = [
  BRIDGE_APPROACH,
  MAPLE_TRAIL,
  SAKURA_PATH,
  MARKET_ROAD,
];

/**
 * 判断点是否落在池塘范围内：`margin` 为在长短半轴外再扩出的像素，
 * 传 `POND.bankWidth` 时包含岸线，用于避免精灵与地块压到水面或岸线。
 */
export function insidePond(x: number, y: number, margin = 0): boolean {
  const dx = x + 0.5 - POND.cx;
  const dy = y + 0.5 - POND.cy;
  const rx = POND.rx + margin;
  const ry = POND.ry + margin;
  return (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1;
}

/** 点到线段的距离，用来判断像素离溪流中心线或土路中线有多远。 */
export function distanceToSegment(
  x: number,
  y: number,
  from: GroundPoint,
  to: GroundPoint,
): number {
  // 线段向量与起点到查询点的向量。
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  // 退化成一个点时直接算欧氏距离，避免除零。
  if (lengthSquared === 0) return Math.hypot(x - from.x, y - from.y);
  // 把查询点投影到线段上，t 夹在 0–1 之间即最近点落在线段内。
  const t = Math.max(0, Math.min(1, ((x - from.x) * dx + (y - from.y) * dy) / lengthSquared));
  return Math.hypot(x - (from.x + dx * t), y - (from.y + dy * t));
}

/** 点到折线的最短距离，用来判断像素落在溪流、岸线还是土路上。 */
export function distanceToPolyline(x: number, y: number, points: GroundPoint[]): number {
  let best = Infinity;
  // 逐段求距离取最小值；单点折线没有线段，返回无穷大由调用方兜底。
  for (let i = 0; i < points.length - 1; i++) {
    // 折线顶点由常量表写死，索引 i 与 i+1 一定存在。
    const distance = distanceToSegment(x, y, points[i]!, points[i + 1]!);
    if (distance < best) best = distance;
  }
  return best;
}

/** 点到折线的取样结果：距离、沿流向的里程、在折线哪一侧。 */
export interface PolylineSample {
  /** 到折线的最短距离（像素）。 */
  distance: number;
  /** 从折线起点算起的里程（像素），用来给水纹定相位。 */
  along: number;
  /** 点在折线的哪一侧：+1 / -1，用来算出横跨方向的偏移。 */
  side: number;
}

/**
 * 逐点取样折线：取最近线段上的投影，给出距离、里程与所在侧。
 * 水面的波纹要沿流向排相位、沿横跨方向摆动，光有距离不够，所以单独实现一份。
 */
export function samplePolyline(x: number, y: number, points: GroundPoint[]): PolylineSample {
  // 最近距离、对应里程与所在侧；没有线段时保持初始值。
  let distance = Infinity;
  let along = 0;
  let side = 1;
  // 沿折线累计的里程，用来把各段投影换算成从起点算起的里程。
  let travelled = 0;
  for (let i = 0; i < points.length - 1; i++) {
    // 折线顶点由调用方保证成对存在，索引 i 与 i+1 一定有效。
    const from = points[i]!;
    const to = points[i + 1]!;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    const lengthSquared = dx * dx + dy * dy;
    // 查询点投影到线段上的参数，夹在 0–1 之间即最近点落在线段内。
    const t =
      lengthSquared === 0
        ? 0
        : Math.max(0, Math.min(1, ((x - from.x) * dx + (y - from.y) * dy) / lengthSquared));
    const nearestX = from.x + dx * t;
    const nearestY = from.y + dy * t;
    const current = Math.hypot(x - nearestX, y - nearestY);
    if (current < distance) {
      distance = current;
      along = travelled + length * t;
      // 叉积符号判断查询点在折线的哪一侧。
      side = dx * (y - from.y) - dy * (x - from.x) < 0 ? -1 : 1;
    }
    travelled += length;
  }
  return { distance, along, side };
}

/** 折线在某个 y 上的中心 x：只用于校对桥位这种跨溪位置，超出折线范围时返回端点。 */
export function streamCenterXAt(y: number): number {
  const points = STREAM.points;
  // 查询点在地图上方或下方时直接取北端、南端中心。
  const first = points[0]!;
  if (y <= first.y) return first.x;
  for (let i = 0; i < points.length - 1; i++) {
    // 相邻两个顶点组成一段折线，索引由循环边界保证有效。
    const from = points[i]!;
    const to = points[i + 1]!;
    // 找到纵向包住 y 的那一段折线，按比例线性插值出中心 x。
    if (y >= from.y && y <= to.y) {
      const t = (y - from.y) / (to.y - from.y);
      return from.x + (to.x - from.x) * t;
    }
  }
  return points[points.length - 1]!.x;
}

/** 矩形是否包含某个像素；用于石板主街、石板广场与集市广场的逐个像素判定。 */
export function rectContains(rect: GroundRect, x: number, y: number): boolean {
  return x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
}
