// PROTOTYPE: Three avatar identity systems on the selected nature town.
// Throwaway from day one; no persistence or production assets.
import { createVolume, packRgba } from "ply2d";
import { createScene } from "ply2d/scene";
import "./style.css";

const PIXEL_SCALE = 3;
const LOGICAL_HEIGHT = 240;
const NAV_CELL = 20;
const CAMERA_SQUASH = 0.68;
const PLAYER_RADIUS = 7;

const HOUSE_COLORS = [
  { wall: [215, 184, 137], roof: [153, 78, 67] },
  { wall: [208, 196, 158], roof: [78, 119, 109] },
  { wall: [216, 173, 139], roof: [113, 87, 128] },
  { wall: [190, 202, 157], roof: [150, 91, 58] },
  { wall: [207, 177, 146], roof: [74, 102, 137] },
  { wall: [215, 194, 145], roof: [131, 78, 68] },
  { wall: [198, 197, 159], roof: [89, 116, 83] },
  { wall: [218, 185, 151], roof: [131, 91, 116] },
  { wall: [195, 192, 152], roof: [101, 108, 142] },
  { wall: [217, 180, 139], roof: [143, 78, 61] },
];

const BOT_SPECS = [
  { name: "小满", color: [240, 121, 92] },
  { name: "阿岚", color: [82, 153, 191] },
  { name: "木木", color: [221, 173, 75] },
  { name: "团子", color: [185, 120, 191] },
  { name: "山茶", color: [112, 171, 104] },
  { name: "十七", color: [217, 134, 78] },
  { name: "可乐", color: [105, 184, 176] },
  { name: "阿鲤", color: [206, 91, 127] },
];

const AVATAR_FEATURES = [
  { hairStyle: 0, hairColor: [88, 55, 39], facialHair: 0 },
  { hairStyle: 1, hairColor: [48, 43, 41], facialHair: 1 },
  { hairStyle: 2, hairColor: [103, 69, 46], facialHair: 2 },
  { hairStyle: 3, hairColor: [57, 42, 38], facialHair: 3 },
  { hairStyle: 4, hairColor: [62, 48, 42], facialHair: 4 },
  { hairStyle: 5, hairColor: [42, 40, 39], facialHair: 5 },
  { hairStyle: 6, hairColor: [111, 72, 48], facialHair: 0 },
  { hairStyle: 7, hairColor: [75, 51, 43], facialHair: 6 },
];

const AVATAR_BASE_TRAITS = [
  "齐肩棕发 · 无胡须",
  "侧分短发 · 胡茬",
  "丸子头 · 小胡子",
  "蓬松卷发 · 大胡子",
  "短马尾 · 山羊胡",
  "寸头 · 络腮胡",
  "长发 · 无胡须",
  "短卷发 · 八字胡",
];

const HEADWEAR_TRAITS = [
  "草帽",
  "兔耳",
  "花冠",
  "耳机",
  "鸭舌帽",
  "蝴蝶结",
  "渔夫帽",
  "嫩芽",
];

const OUTFIT_TRAITS = [
  "园丁围裙",
  "渔夫背篓",
  "画家贝雷帽",
  "旅人背包",
  "茶客长衫",
  "厨师高帽",
  "乐手耳机",
  "采花篮",
];

const AVATAR_STYLES = {
  A: {
    label: "A · 细节基础",
    tag: "A",
    title: "先看清发型、胡须和脸",
    copy: "人物不再只是色块：每人都能看见不同发型、发色、胡须和脸部；衣服主色只做辅助识别。",
    chips: ["8 种发型", "6 种胡须", "可见发色", "衣服主色辅助"],
    traits: AVATAR_BASE_TRAITS,
    playerTrait: "侧分短发 · 无胡须（玩家）",
  },
  B: {
    label: "B · 基础 + 头饰",
    tag: "B",
    title: "细节人物再加独特头饰",
    copy: "保留发型、发色和胡须，再加入草帽、兔耳、花冠、耳机、鸭舌帽等头顶剪影；细节与辨识同时存在。",
    chips: ["发型胡须", "独特头饰", "头顶剪影", "颜色辅助"],
    traits: HEADWEAR_TRAITS,
    playerTrait: "侧分短发 · 无胡须 + 小旗帽（玩家）",
  },
  C: {
    label: "C · 基础 + 头饰 + 服装",
    tag: "C",
    title: "细节、头饰、服装和小道具全部叠加",
    copy: "在可见发型与胡须上继续叠加头饰、围裙、背包、工具和服装剪影，形成完整的小镇角色。",
    chips: ["发型胡须", "头饰叠加", "服装剪影", "小道具"],
    traits: OUTFIT_TRAITS,
    playerTrait: "侧分短发 · 无胡须 + 小旗帽 + 向导（玩家）",
  },
};

const LAYOUTS = createNatureLayouts();

const TERRAIN = [
  { rgba: [111, 145, 89], packed: packRgba(111, 145, 89) },
  { rgba: [108, 142, 87], packed: packRgba(108, 142, 87) },
  { rgba: [211, 198, 158], packed: packRgba(211, 198, 158) },
  { rgba: [185, 186, 152], packed: packRgba(185, 186, 152) },
  { rgba: [121, 156, 98], packed: packRgba(121, 156, 98) },
  { rgba: [106, 172, 181], packed: packRgba(106, 172, 181) },
  { rgba: [137, 197, 200], packed: packRgba(137, 197, 200) },
  { rgba: [196, 179, 132], packed: packRgba(196, 179, 132) },
  { rgba: [112, 155, 101], packed: packRgba(112, 155, 101) },
  { rgba: [151, 188, 112], packed: packRgba(151, 188, 112) },
  { rgba: [151, 108, 69], packed: packRgba(151, 108, 69) },
  { rgba: [237, 202, 83], packed: packRgba(237, 202, 83) },
  { rgba: [231, 134, 155], packed: packRgba(231, 134, 155) },
  { rgba: [180, 128, 202], packed: packRgba(180, 128, 202) },
  { rgba: [241, 231, 205], packed: packRgba(241, 231, 205) },
  { rgba: [207, 143, 110], packed: packRgba(207, 143, 110) },
  { rgba: [119, 82, 55], packed: packRgba(119, 82, 55) },
];

const app = document.querySelector("#app");
const variantLabel = document.querySelector("#variant-label");
const toastElement = document.querySelector("#toast");
const order = ["A", "B", "C"];
let currentVariant = normalizeVariant(new URLSearchParams(location.search).get("variant"));
let cleanupCurrent = null;
let toastTimer = 0;
let resizeTimer = 0;

function createLayouts() {
  const ringHouses = [
    [317, 150],
    [480, 88],
    [643, 150],
    [702, 258],
    [702, 382],
    [643, 490],
    [480, 552],
    [317, 490],
    [258, 382],
    [258, 258],
  ].map(([x, y], index) => ({
    x,
    y,
    angle: Math.atan2(-(480 - x), 320 - y),
    variant: index,
  }));

  const safeHouses = (items) =>
    items.map(([x, y, faceX, faceY, variant], index) => ({
      x,
      y,
      angle:
        faceX === undefined
          ? 0
          : Math.atan2(-(faceX - x), faceY - y),
      variant: variant ?? index % HOUSE_COLORS.length,
    }));

  return {
    A: {
      key: "A",
      label: "A · 环广场",
      title: "一圈小屋围着中央喷泉",
      copy: "中心明确、环路连续，所有住宅围绕公共广场；斜向短路把人送回中心。",
      chips: ["中央喷泉", "环形主路", "10 间环绕小屋", "东南小池塘"],
      world: { w: 960, h: 640 },
      spawn: { x: 480, y: 405 },
      shapes: [
        { kind: "plaza", type: "circle", x: 480, y: 320, r: 90 },
        { kind: "road", type: "ring", x: 480, y: 320, inner: 132, outer: 176 },
        ...[-135, -45, 45, 135].map((degrees) => {
          const radians = (degrees * Math.PI) / 180;
          const length = 145;
          return {
            kind: "road",
            type: "segment",
            ax: 480,
            ay: 320,
            bx: 480 + Math.cos(radians) * length,
            by: 320 + Math.sin(radians) * length,
            width: 28,
          };
        }),
        { kind: "garden", type: "circle", x: 785, y: 470, r: 62 },
      ],
      ponds: [{ x: 785, y: 470, r: 43 }],
      houses: ringHouses,
      landmarks: [
        { kind: "fountain", x: 480, y: 320, radius: 16, blocking: true },
        { kind: "bench", x: 441, y: 355, radius: 7, blocking: true, angle: 0.3 },
        { kind: "bench", x: 522, y: 352, radius: 7, blocking: true, angle: -0.3 },
      ],
      trees: [
        [70, 80],
        [190, 55],
        [385, 48],
        [585, 48],
        [895, 70],
        [65, 230],
        [72, 555],
        [230, 600],
        [380, 602],
        [590, 602],
        [895, 595],
        [900, 340],
        [850, 160],
        [110, 330],
      ].map(([x, y]) => ({ x, y })),
    },
    B: {
      key: "B",
      label: "B · 主街村落",
      title: "一条主街串起两排小屋",
      copy: "方向最直接：东西主街贯穿，中央广场相遇，南北短巷连接住宅，走散后容易找回主街。",
      chips: ["东西主街", "中央广场", "北五南五地块", "钟楼地标"],
      world: { w: 1080, h: 580 },
      spawn: { x: 540, y: 350 },
      shapes: [
        { kind: "plaza", type: "rect", x: 540, y: 295, w: 220, h: 150 },
        { kind: "road", type: "rect", x: 540, y: 295, w: 1000, h: 68 },
        ...[160, 350, 540, 730, 920].flatMap((x) => [
          { kind: "road", type: "rect", x, y: 215, w: 28, h: 200 },
          { kind: "road", type: "rect", x, y: 390, w: 28, h: 190 },
        ]),
        { kind: "garden", type: "circle", x: 85, y: 465, r: 52 },
      ],
      ponds: [{ x: 85, y: 465, r: 30 }],
      houses: safeHouses([
        [160, 130, 540, 295, 0],
        [350, 115, 540, 295, 1],
        [540, 115, 540, 295, 2],
        [730, 115, 540, 295, 3],
        [920, 135, 540, 295, 4],
        [160, 470, 540, 295, 5],
        [350, 475, 540, 295, 6],
        [540, 475, 540, 295, 7],
        [730, 475, 540, 295, 8],
        [920, 465, 540, 295, 9],
      ]),
      landmarks: [
        { kind: "clock", x: 650, y: 250, radius: 12, blocking: true, angle: 0 },
        { kind: "bench", x: 600, y: 350, radius: 7, blocking: true, angle: Math.PI },
        { kind: "bench", x: 475, y: 246, radius: 7, blocking: true, angle: 0 },
      ],
      trees: [
        [60, 80],
        [255, 65],
        [440, 65],
        [635, 65],
        [825, 65],
        [1015, 80],
        [60, 210],
        [1030, 220],
        [250, 545],
        [440, 548],
        [640, 548],
        [830, 548],
        [1010, 530],
        [70, 360],
        [1015, 360],
      ].map(([x, y]) => ({ x, y })),
    },
    C: {
      key: "C",
      label: "C · 三口袋公园",
      title: "三个小公园散落成邻里",
      copy: "没有唯一的中心：三组小屋围绕西北、东北和南侧三个口袋公园，路径分叉，探索感更强。",
      chips: ["三个口袋公园", "三组邻里", "两池一南池", "分叉路径"],
      world: { w: 1000, h: 700 },
      spawn: { x: 500, y: 540 },
      shapes: [
        { kind: "plaza", type: "circle", x: 230, y: 180, r: 70 },
        { kind: "plaza", type: "circle", x: 770, y: 180, r: 70 },
        { kind: "plaza", type: "circle", x: 500, y: 500, r: 76 },
        { kind: "road", type: "segment", ax: 230, ay: 180, bx: 770, by: 180, width: 38 },
        { kind: "road", type: "segment", ax: 230, ay: 180, bx: 500, by: 500, width: 38 },
        { kind: "road", type: "segment", ax: 770, ay: 180, bx: 500, by: 500, width: 38 },
        { kind: "garden", type: "circle", x: 160, y: 250, r: 43 },
        { kind: "garden", type: "circle", x: 850, y: 250, r: 43 },
        { kind: "garden", type: "circle", x: 500, y: 620, r: 44 },
      ],
      ponds: [
        { x: 160, y: 250, r: 22 },
        { x: 850, y: 250, r: 22 },
        { x: 500, y: 620, r: 22 },
      ],
      houses: safeHouses([
        [95, 105, 230, 180, 0],
        [210, 60, 230, 180, 1],
        [365, 105, 230, 180, 2],
        [635, 105, 770, 180, 3],
        [790, 60, 770, 180, 4],
        [915, 120, 770, 180, 5],
        [630, 250, 770, 180, 6],
        [355, 600, 500, 500, 7],
        [645, 600, 500, 500, 8],
        [810, 520, 500, 500, 9],
      ]),
      landmarks: [
        { kind: "fountain", x: 230, y: 180, radius: 14, blocking: true },
        { kind: "flowerbed", x: 770, y: 180, radius: 12, blocking: true, angle: 0.2 },
        { kind: "bench", x: 275, y: 218, radius: 7, blocking: true, angle: 0.6 },
        { kind: "bench", x: 725, y: 218, radius: 7, blocking: true, angle: -0.6 },
        { kind: "bench", x: 555, y: 470, radius: 7, blocking: true, angle: -0.4 },
      ],
      trees: [
        [48, 70],
        [492, 48],
        [952, 72],
        [52, 365],
        [945, 390],
        [90, 555],
        [920, 620],
        [270, 660],
        [730, 660],
        [260, 345],
        [740, 355],
        [410, 320],
      ].map(([x, y]) => ({ x, y })),
    },
  };
}

function createNatureLayouts() {
  const flower = (x, y, r, palette, seed) => ({
    kind: "flower",
    type: "circle",
    x,
    y,
    r,
    palette,
    seed,
  });
  const rice = (x, y, w, h) => ({
    kind: "rice",
    type: "rect",
    x,
    y,
    w,
    h,
  });
  const house = ([x, y, faceX, faceY, variant]) => ({
    x,
    y,
    angle:
      faceX === undefined
        ? 0
        : Math.atan2(-(faceX - x), faceY - y),
    variant: variant ?? 0,
  });
  const tree = (x, y, type = 0) => ({ x, y, type });

  return {
    A: {
      key: "A",
      label: "A · 溪畔花田",
      title: "溪水斜穿花田，小屋散落两岸",
      copy: "西岸花海、东岸稻田和树荫小屋，两座木桥把两片生活串在一起。",
      chips: ["蜿蜒小溪", "双木桥", "西岸花海", "东岸稻田", "风车小屋"],
      world: { w: 960, h: 640 },
      spawn: { x: 480, y: 445 },
      waters: [
        {
          type: "polyline",
          points: [
            [-30, 145],
            [200, 145],
            [300, 260],
            [480, 310],
            [640, 465],
            [990, 480],
          ],
          width: 52,
        },
      ],
      bridges: [
        { x: 200, y: 145, w: 34, h: 74 },
        { x: 650, y: 465, w: 34, h: 76 },
      ],
      shapes: [
        { kind: "plaza", type: "circle", x: 480, y: 445, r: 42 },
        rice(610, 185, 145, 90),
        rice(790, 335, 150, 110),
        flower(145, 385, 118, [12, 13, 14, 11, 12, 14, 11, 15], 1),
        flower(820, 225, 72, [11, 14, 12, 11, 15], 2),
        flower(600, 555, 68, [13, 12, 14, 11, 15], 3),
        { kind: "road", type: "segment", ax: 200, ay: 285, bx: 200, by: 82, width: 24 },
        { kind: "road", type: "segment", ax: 200, ay: 285, bx: 480, by: 445, width: 24 },
        { kind: "road", type: "segment", ax: 650, ay: 390, bx: 650, by: 555, width: 24 },
        { kind: "road", type: "segment", ax: 480, ay: 445, bx: 650, by: 390, width: 22 },
        { kind: "road", type: "segment", ax: 650, ay: 555, bx: 900, by: 555, width: 22 },
        { kind: "road", type: "segment", ax: 200, ay: 82, bx: 520, by: 135, width: 18 },
        { kind: "road", type: "segment", ax: 520, ay: 135, bx: 880, by: 145, width: 18 },
        { kind: "road", type: "segment", ax: 200, ay: 285, bx: 105, by: 530, width: 20 },
      ],
      houses: [
        [105, 95, 210, 180, 0],
        [350, 78, 300, 230, 1],
        [545, 92, 480, 300, 2],
        [760, 85, 650, 300, 3],
        [910, 120, 820, 225, 4],
        [100, 550, 200, 300, 5],
        [310, 565, 350, 420, 6],
        [475, 575, 480, 445, 7],
        [760, 590, 650, 500, 8],
        [910, 560, 820, 450, 9],
      ].map(house),
      landmarks: [
        { kind: "windmill", x: 690, y: 235, radius: 13, blocking: true, angle: 0 },
        { kind: "pavilion", x: 530, y: 492, radius: 12, blocking: true, angle: 0.2 },
        { kind: "bench", x: 430, y: 408, radius: 6, blocking: true, angle: 0.4 },
        { kind: "bench", x: 820, y: 455, radius: 6, blocking: true, angle: -0.2 },
        { kind: "rock", x: 492, y: 487, radius: 7, blocking: true, angle: 0.6 },
        { kind: "reeds", x: 448, y: 339, radius: 5, blocking: true, angle: 0 },
        { kind: "reeds", x: 792, y: 444, radius: 5, blocking: true, angle: 1.2 },
        { kind: "lantern", x: 392, y: 447, radius: 4, blocking: true, angle: 0 },
        { kind: "lantern", x: 720, y: 402, radius: 4, blocking: true, angle: 0 },
      ],
      trees: [
        tree(48, 58, 0),
        tree(182, 48, 1),
        tree(285, 88, 2),
        tree(438, 48, 0),
        tree(640, 45, 1),
        tree(815, 43, 0),
        tree(952, 70, 2),
        tree(45, 260, 2),
        tree(42, 470, 0),
        tree(40, 610, 1),
        tree(210, 625, 0),
        tree(382, 625, 2),
        tree(608, 635, 0),
        tree(825, 635, 1),
        tree(950, 615, 2),
        tree(520, 205, 1),
        tree(735, 165, 2),
        tree(905, 285, 0),
        tree(260, 380, 0),
        tree(910, 405, 1),
        tree(688, 570, 0),
        tree(285, 330, 2),
        tree(755, 338, 0),
      ],
    },
    B: {
      key: "B",
      label: "B · 稻田林屋",
      title: "稻田与树林夹着一条溪流",
      copy: "北岸是成片稻田和藏在树边的房子，南岸是花地与休憩亭；溪流平缓，木桥连接田间生活。",
      chips: ["三块稻田", "林间小屋", "三座木桥", "南岸花地", "风车与水亭"],
      world: { w: 1040, h: 700 },
      spawn: { x: 520, y: 480 },
      waters: [
        {
          type: "polyline",
          points: [
            [-30, 320],
            [170, 320],
            [310, 380],
            [520, 350],
            [700, 400],
            [1070, 375],
          ],
          width: 56,
        },
      ],
      bridges: [
        { x: 180, y: 320, w: 34, h: 80 },
        { x: 570, y: 365, w: 34, h: 84 },
        { x: 880, y: 390, w: 34, h: 80 },
      ],
      shapes: [
        { kind: "plaza", type: "circle", x: 520, y: 480, r: 42 },
        rice(330, 190, 220, 125),
        rice(600, 180, 160, 114),
        rice(845, 205, 160, 125),
        flower(175, 490, 105, [12, 11, 14, 15, 12, 13], 4),
        flower(710, 515, 110, [13, 14, 12, 11, 15], 5),
        { kind: "road", type: "segment", ax: 180, ay: 270, bx: 570, by: 270, width: 22 },
        { kind: "road", type: "segment", ax: 570, ay: 270, bx: 880, by: 270, width: 22 },
        { kind: "road", type: "segment", ax: 570, ay: 270, bx: 570, by: 440, width: 24 },
        { kind: "road", type: "segment", ax: 520, ay: 480, bx: 570, by: 440, width: 22 },
        { kind: "road", type: "segment", ax: 180, ay: 370, bx: 180, by: 540, width: 22 },
        { kind: "road", type: "segment", ax: 180, ay: 540, bx: 520, by: 480, width: 20 },
        { kind: "road", type: "segment", ax: 570, ay: 440, bx: 880, by: 445, width: 20 },
        { kind: "road", type: "segment", ax: 880, ay: 270, bx: 880, by: 440, width: 22 },
      ],
      houses: [
        [90, 95, 180, 190, 0],
        [270, 65, 330, 190, 1],
        [520, 60, 570, 270, 2],
        [750, 65, 710, 180, 3],
        [960, 75, 880, 210, 4],
        [100, 570, 180, 450, 5],
        [310, 595, 360, 460, 6],
        [520, 590, 520, 480, 7],
        [760, 595, 710, 515, 8],
        [950, 570, 880, 450, 9],
      ].map(house),
      landmarks: [
        { kind: "windmill", x: 610, y: 288, radius: 13, blocking: true, angle: 0 },
        { kind: "pavilion", x: 445, y: 455, radius: 12, blocking: true, angle: -0.2 },
        { kind: "bench", x: 390, y: 505, radius: 6, blocking: true, angle: 0.3 },
        { kind: "bench", x: 790, y: 455, radius: 6, blocking: true, angle: -0.3 },
        { kind: "reeds", x: 330, y: 390, radius: 5, blocking: true, angle: 0.4 },
        { kind: "reeds", x: 730, y: 420, radius: 5, blocking: true, angle: 0 },
        { kind: "rock", x: 950, y: 430, radius: 7, blocking: true, angle: 0.5 },
        { kind: "lantern", x: 500, y: 440, radius: 4, blocking: true, angle: 0 },
        { kind: "lantern", x: 650, y: 470, radius: 4, blocking: true, angle: 0 },
      ],
      trees: [
        tree(45, 68, 2),
        tree(180, 55, 1),
        tree(390, 52, 0),
        tree(625, 55, 1),
        tree(845, 50, 2),
        tree(1010, 75, 0),
        tree(45, 200, 0),
        tree(1015, 235, 1),
        tree(45, 420, 1),
        tree(55, 635, 2),
        tree(220, 640, 0),
        tree(405, 640, 1),
        tree(625, 645, 2),
        tree(850, 642, 0),
        tree(1010, 620, 2),
        tree(460, 95, 0),
        tree(690, 85, 2),
        tree(885, 95, 1),
        tree(285, 330, 0),
        tree(470, 325, 2),
        tree(770, 295, 0),
        tree(965, 330, 1),
        tree(385, 430, 1),
        tree(850, 535, 2),
      ],
    },
    C: {
      key: "C",
      label: "C · 花海溪湾",
      title: "溪水绕出几个缓弯，小屋藏在花海里",
      copy: "大片花海占主导，溪湾、两个池塘和三座木桥把零散小屋串起来，更适合慢慢走。",
      chips: ["四处花海", "三个溪湾", "两座池塘", "三座木桥", "风车与休憩亭"],
      world: { w: 1000, h: 720 },
      spawn: { x: 520, y: 430 },
      waters: [
        {
          type: "polyline",
          points: [
            [-30, 150],
            [180, 150],
            [280, 230],
            [430, 230],
            [500, 310],
            [660, 310],
            [740, 230],
            [880, 230],
            [1030, 150],
          ],
          width: 48,
        },
        { type: "circle", x: 240, y: 560, r: 40 },
        { type: "circle", x: 800, y: 570, r: 44 },
      ],
      bridges: [
        { x: 180, y: 150, w: 34, h: 76 },
        { x: 500, y: 310, w: 34, h: 76 },
        { x: 810, y: 230, w: 34, h: 76 },
      ],
      shapes: [
        { kind: "plaza", type: "circle", x: 520, y: 560, r: 44 },
        rice(72, 90, 112, 82),
        rice(932, 92, 116, 90),
        flower(180, 500, 135, [13, 12, 14, 11, 15, 13, 12], 6),
        flower(520, 95, 140, [11, 12, 15, 11, 14, 12], 7),
        flower(800, 500, 145, [14, 15, 12, 13, 11], 8),
        flower(520, 612, 74, [11, 14, 12, 15], 9),
        { kind: "road", type: "segment", ax: 180, ay: 105, bx: 340, by: 110, width: 20 },
        { kind: "road", type: "segment", ax: 340, ay: 110, bx: 520, by: 88, width: 20 },
        { kind: "road", type: "segment", ax: 520, ay: 88, bx: 700, by: 115, width: 20 },
        { kind: "road", type: "segment", ax: 700, ay: 115, bx: 810, by: 185, width: 20 },
        { kind: "road", type: "segment", ax: 500, ay: 355, bx: 520, by: 560, width: 24 },
        { kind: "road", type: "segment", ax: 520, ay: 560, bx: 240, by: 545, width: 22 },
        { kind: "road", type: "segment", ax: 240, ay: 545, bx: 80, by: 600, width: 20 },
        { kind: "road", type: "segment", ax: 520, ay: 560, bx: 800, by: 555, width: 22 },
        { kind: "road", type: "segment", ax: 800, ay: 555, bx: 910, by: 605, width: 20 },
        { kind: "road", type: "segment", ax: 180, ay: 195, bx: 80, by: 280, width: 20 },
      ],
      houses: [
        [80, 280, 180, 230, 0],
        [330, 65, 380, 115, 1],
        [640, 65, 560, 120, 2],
        [700, 105, 740, 230, 3],
        [940, 300, 880, 230, 4],
        [70, 640, 180, 520, 5],
        [280, 655, 320, 560, 6],
        [500, 650, 520, 580, 7],
        [720, 655, 800, 560, 8],
        [910, 620, 820, 550, 9],
      ].map(house),
      landmarks: [
        { kind: "pavilion", x: 565, y: 610, radius: 12, blocking: true, angle: 0.1 },
        { kind: "windmill", x: 115, y: 425, radius: 13, blocking: true, angle: 0 },
        { kind: "bench", x: 430, y: 520, radius: 6, blocking: true, angle: 0.2 },
        { kind: "bench", x: 610, y: 515, radius: 6, blocking: true, angle: -0.2 },
        { kind: "bench", x: 885, y: 450, radius: 6, blocking: true, angle: 0.3 },
        { kind: "reeds", x: 245, y: 520, radius: 5, blocking: true, angle: 0 },
        { kind: "reeds", x: 765, y: 540, radius: 5, blocking: true, angle: 0.8 },
        { kind: "rock", x: 475, y: 340, radius: 7, blocking: true, angle: 0.5 },
        { kind: "rock", x: 860, y: 285, radius: 7, blocking: true, angle: 0 },
        { kind: "lantern", x: 470, y: 570, radius: 4, blocking: true, angle: 0 },
        { kind: "lantern", x: 850, y: 520, radius: 4, blocking: true, angle: 0 },
      ],
      trees: [
        tree(42, 52, 2),
        tree(170, 55, 1),
        tree(470, 48, 0),
        tree(585, 45, 1),
        tree(810, 55, 2),
        tree(965, 245, 1),
        tree(42, 390, 0),
        tree(42, 555, 1),
        tree(150, 675, 2),
        tree(390, 690, 0),
        tree(610, 690, 1),
        tree(835, 680, 2),
        tree(960, 570, 0),
        tree(250, 345, 1),
        tree(390, 300, 0),
        tree(610, 210, 2),
        tree(900, 380, 1),
        tree(650, 470, 0),
        tree(350, 480, 2),
        tree(130, 180, 0),
        tree(925, 195, 2),
        tree(735, 360, 1),
      ],
    },
  };
}

function buildIdentityRoster(styleKey) {
  const style = AVATAR_STYLES[styleKey];
  const entries = [
    ...BOT_SPECS.map((bot, index) => ({
      name: bot.name,
      color: bot.color,
      trait:
        styleKey === "A"
          ? AVATAR_BASE_TRAITS[index]
          : styleKey === "B"
            ? `${AVATAR_BASE_TRAITS[index]} · ${HEADWEAR_TRAITS[index]}`
            : `${AVATAR_BASE_TRAITS[index]} · ${HEADWEAR_TRAITS[index]} · ${OUTFIT_TRAITS[index]}`,
    })),
    {
      name: "你",
      color: [246, 210, 99],
      trait: style.playerTrait,
    },
  ];
  const extraClass = styleKey === "B" ? "is-hat" : styleKey === "C" ? "is-outfit" : "";
  return `
    <details class="identity-roster" ${window.innerWidth >= 980 ? "open" : ""}>
      <summary>身份对照表 · 9 人</summary>
      <canvas class="identity-lineup" aria-label="九人头像细节对照"></canvas>
      <div class="identity-roster-list">
        ${entries
          .map(
            (entry) => `
              <div class="identity-card ${extraClass}">
                <span class="identity-dot" style="--avatar-color:rgb(${entry.color.join(",")})"></span>
                <span>
                  <b>${entry.name}</b>
                  <small>${entry.trait}</small>
                </span>
              </div>
            `,
          )
          .join("")}
      </div>
    </details>
  `;
}

function renderIdentityLineup(canvas, styleKey) {
  if (!canvas) return;
  const stageWidth = 300;
  const stageHeight = 58;
  const scale = 3;
  canvas.width = stageWidth * scale;
  canvas.height = stageHeight * scale;
  const context = canvas.getContext("2d", { alpha: false });
  const scene = createScene(stageWidth, stageHeight, {
    background: packRgba(111, 145, 89),
    squash: 0.42,
    lift: 1,
    outline: true,
    shadows: true,
    outlineOpts: {
      outlineCol: packRgba(23, 28, 27),
      creaseCol: packRgba(49, 54, 50),
      creaseDepth: 2.2,
    },
  });
  scene.camera.x = 150;
  scene.camera.y = 26;
  const volumes = [
    ...BOT_SPECS.map((spec, index) =>
      createAvatarVolume(spec.color, styleKey, index, false),
    ),
    createAvatarVolume([246, 210, 99], styleKey, 8, true),
  ];
  volumes.forEach((volume, index) => {
    scene.add({
      id: `lineup-${index}`,
      volume,
      x: 18 + index * 33,
      y: 31,
      z: 0,
      yaw: 0,
      radius: 6,
      shadow: true,
    });
  });
  const q = scene.render({ scale });
  const offscreen = document.createElement("canvas");
  offscreen.width = stageWidth;
  offscreen.height = stageHeight;
  const offscreenContext = offscreen.getContext("2d", { alpha: false });
  const image = offscreenContext.createImageData(stageWidth, stageHeight);
  image.data.set(new Uint8ClampedArray(scene.stage.buf32.buffer));
  offscreenContext.putImageData(image, 0, 0);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.imageSmoothingEnabled = false;
  context.fillStyle = "#416047";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(
    offscreen,
    0,
    0,
    stageWidth,
    stageHeight,
    q.offsetX,
    q.offsetY,
    stageWidth * scale,
    stageHeight * scale,
  );
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.font = '700 4.4px "Cascadia Mono", Consolas, monospace';
  context.textAlign = "center";
  context.textBaseline = "bottom";
  [...BOT_SPECS.map((spec) => spec.name), "你"].forEach((name, index) => {
    const x = 18 + index * 33 + q.offsetX / scale;
    const y = 55 + q.offsetY / scale;
    context.lineWidth = 1.2;
    context.strokeStyle = "rgba(10, 16, 13, 0.9)";
    context.strokeText(name, x, y);
    context.fillStyle = index === 8 ? "#fff1a8" : "#f8f2df";
    context.fillText(name, x, y);
  });
}

function normalizeVariant(value) {
  const key = String(value ?? "A").toUpperCase();
  return order.includes(key) ? key : "A";
}

function setVariant(key, updateUrl = true) {
  currentVariant = normalizeVariant(key);
  if (updateUrl) {
    const url = new URL(location.href);
    url.searchParams.set("variant", currentVariant);
    history.replaceState(null, "", url);
  }
  variantLabel.textContent = AVATAR_STYLES[currentVariant].label;
  mountCurrentLayout();
}

function cycleVariant(step) {
  const index = order.indexOf(currentVariant);
  setVariant(order[(index + step + order.length) % order.length]);
}

document.querySelector("#prev-variant").addEventListener("click", () => cycleVariant(-1));
document.querySelector("#next-variant").addEventListener("click", () => cycleVariant(1));
window.addEventListener("keydown", (event) => {
  if (
    event.target instanceof HTMLElement &&
    event.target.matches("input, textarea, select, [contenteditable]")
  ) {
    return;
  }
  if (event.key === "ArrowLeft") {
    event.preventDefault();
    cycleVariant(-1);
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    cycleVariant(1);
  }
});
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(mountCurrentLayout, 180);
});

function mountCurrentLayout() {
  cleanupCurrent?.();
  cleanupCurrent = null;
  const layout = LAYOUTS.A;
  const styleKey = currentVariant;
  const meta = AVATAR_STYLES[styleKey];

  app.innerHTML = `
    <canvas class="map-canvas" aria-label="像素小镇地图原型"></canvas>
    <div class="prototype-tag">PROTOTYPE · 地图 ${meta.key}</div>
    <section class="brief">
      <span>${meta.label}</span>
      <strong>${meta.title}</strong>
      <p>${meta.copy}</p>
      <div class="chips">${meta.chips.map((chip) => `<b>${chip}</b>`).join("")}</div>
    </section>
    <section class="metrics">
      <div><span>FPS</span><b id="map-fps">--</b></div>
      <div><span>视口</span><b id="map-viewport">--</b></div>
      <div><span>逻辑画布</span><b id="map-logical">--</b></div>
      <div><span>实体</span><b id="map-entities">--</b></div>
      <div><span>渲染</span><b id="map-renderer">2.5D</b></div>
      <div><span>导航</span><b id="map-nav">--</b></div>
    </section>
    <div class="map-actions">
      <button type="button" data-action="renderer">切到普通 2D</button>
      <button type="button" data-action="nav-grid">显示导航网格</button>
    </div>
    <canvas class="mini-map" aria-label="小镇全图小地图"></canvas>
    <div class="joystick">
      <div class="joystick-ring">
        <div class="joystick-thumb"></div>
      </div>
      <small>摇杆移动 · 点地板走路</small>
    </div>
    <details class="state-peek">
      <summary>STATUS · 当前地图与路径</summary>
      <pre></pre>
    </details>
  `;

  const canvas = app.querySelector(".map-canvas");
  const fpsElement = app.querySelector("#map-fps");
  const viewportElement = app.querySelector("#map-viewport");
  const logicalElement = app.querySelector("#map-logical");
  const entitiesElement = app.querySelector("#map-entities");
  const rendererElement = app.querySelector("#map-renderer");
  const navElement = app.querySelector("#map-nav");
  const rendererButton = app.querySelector('[data-action="renderer"]');
  const navButton = app.querySelector('[data-action="nav-grid"]');
  const statePre = app.querySelector(".state-peek pre");

  app.querySelector(".prototype-tag").textContent = `PROTOTYPE · 化身 ${styleKey}`;
  app.querySelector(".brief").insertAdjacentHTML(
    "afterend",
    buildIdentityRoster(styleKey),
  );
  renderIdentityLineup(app.querySelector(".identity-lineup"), styleKey);
  canvas.setAttribute("aria-label", "化身身份表达原型");

  const runtime = createMapRuntime(canvas, layout, {
    miniMapCanvas: app.querySelector(".mini-map"),
    avatarStyle: styleKey,
    onInvalidTarget: () => showToast("那里走不过去，已寻找最近的可达位置"),
  });
  const keyboard = createKeyboard();
  const joystick = createJoystick(app.querySelector(".joystick"));

  rendererButton.addEventListener("click", () => {
    runtime.toggleRenderer();
    updateControls();
  });
  navButton.addEventListener("click", () => {
    runtime.toggleNavOverlay();
    updateControls();
  });

  function updateControls() {
    const is2d = runtime.rendererMode() === "2d";
    rendererButton.textContent = is2d ? "回到 Ply2D 2.5D" : "切到普通 2D";
    rendererButton.classList.toggle("is-active", is2d);
    rendererElement.textContent = is2d ? "普通 2D" : "Ply2D 2.5D";
    navButton.textContent = runtime.navVisible() ? "隐藏导航网格" : "显示导航网格";
    navButton.classList.toggle("is-active", runtime.navVisible());
  }

  updateControls();
  const stopLoop = startLoop({
    update: (dt) => runtime.update(dt, keyboard.read(), joystick.read()),
    draw: () => runtime.draw(),
    report: (_now, fps) => {
      runtime.setFps(fps);
      const metrics = runtime.metrics();
      fpsElement.textContent = String(metrics.fps);
      viewportElement.textContent = metrics.viewport;
      logicalElement.textContent = metrics.logical;
      entitiesElement.textContent = String(metrics.entities);
      navElement.textContent = `${metrics.gridCols}×${metrics.gridRows}`;
      statePre.textContent = JSON.stringify(runtime.snapshot(), null, 2);
    },
  });

  cleanupCurrent = () => {
    stopLoop();
    keyboard.destroy();
    joystick.destroy();
    runtime.destroy();
    app.innerHTML = "";
  };
}

function startLoop({ update, draw, report }) {
  let previous = performance.now();
  let reportAt = previous;
  let frameHandle = 0;
  let stopped = false;
  let frames = 0;
  let lastFps = 0;

  const tick = (now) => {
    if (stopped) return;
    const dt = Math.min(0.05, Math.max(0, (now - previous) / 1000));
    previous = now;
    update(dt);
    draw();
    frames += 1;
    if (now - reportAt >= 500) {
      lastFps = Math.round((frames * 1000) / (now - reportAt));
      frames = 0;
      reportAt = now;
    }
    reportWithFps(now, lastFps);
    frameHandle = requestAnimationFrame(tick);
  };
  const reportWithFps = (now, fps) => report(now, fps);
  frameHandle = requestAnimationFrame(tick);
  return () => {
    stopped = true;
    cancelAnimationFrame(frameHandle);
  };
}

function createKeyboard() {
  const controller = new AbortController();
  const keys = new Set();
  window.addEventListener(
    "keydown",
    (event) => {
      if (
        event.target instanceof HTMLElement &&
        event.target.matches("input, textarea, select, [contenteditable]")
      ) {
        return;
      }
      if (
        ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(
          event.code,
        )
      ) {
        keys.add(event.code);
        if (event.code.startsWith("Arrow")) event.preventDefault();
      }
    },
    { signal: controller.signal },
  );
  window.addEventListener("keyup", (event) => keys.delete(event.code), {
    signal: controller.signal,
  });
  window.addEventListener("blur", () => keys.clear(), { signal: controller.signal });
  return {
    read() {
      const x =
        (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) -
        (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
      const y =
        (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0) -
        (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0);
      const length = Math.hypot(x, y);
      return length > 0 ? { x: x / length, y: y / length } : { x: 0, y: 0 };
    },
    destroy() {
      controller.abort();
      keys.clear();
    },
  };
}

function createJoystick(root) {
  const ring = root.querySelector(".joystick-ring");
  const thumb = root.querySelector(".joystick-thumb");
  const controller = new AbortController();
  let pointerId = null;
  let vector = { x: 0, y: 0 };

  const update = (event) => {
    if (event.pointerId !== pointerId) return;
    const rect = ring.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const max = rect.width * 0.34;
    let dx = event.clientX - cx;
    let dy = event.clientY - cy;
    const length = Math.hypot(dx, dy);
    if (length > max) {
      dx = (dx / length) * max;
      dy = (dy / length) * max;
    }
    thumb.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    vector = { x: dx / max, y: dy / max };
  };
  const release = (event) => {
    if (pointerId !== null && event.pointerId !== pointerId) return;
    pointerId = null;
    vector = { x: 0, y: 0 };
    thumb.style.transform = "translate(-50%, -50%)";
  };
  ring.addEventListener(
    "pointerdown",
    (event) => {
      pointerId = event.pointerId;
      try {
        ring.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic test pointers have no active capture.
      }
      update(event);
      event.preventDefault();
    },
    { signal: controller.signal },
  );
  ring.addEventListener("pointermove", update, { signal: controller.signal });
  ring.addEventListener("pointerup", release, { signal: controller.signal });
  ring.addEventListener("pointercancel", release, { signal: controller.signal });
  return {
    read: () => vector,
    destroy() {
      controller.abort();
      thumb.style.transform = "translate(-50%, -50%)";
    },
  };
}

function createMapRuntime(canvas, layout, callbacks) {
  const context = canvas.getContext("2d", { alpha: false });
  let cssWidth = 1;
  let cssHeight = 1;
  let logicalWidth = 160;
  let logicalHeight = LOGICAL_HEIGHT;
  let renderMode = "p2d";
  let navOverlay = false;
  let fps = 0;
  let destroyed = false;
  let frameHandle = 0;
  let lastDraw = 0;

  const grid = buildNavGrid(layout);
  const navCellCount = grid.walkable.reduce((sum, value) => sum + value, 0);
  const miniMap = createMiniMap(callbacks.miniMapCanvas, layout);
  const player = {
    x: layout.spawn.x,
    y: layout.spawn.y,
    vx: 0,
    vy: 0,
    yaw: 0,
    path: null,
    pathIndex: 0,
    target: null,
  };
  const cam = { x: player.x, y: player.y };
  const bots = createBots(layout, grid);
  const volumes = createMapVolumes(callbacks.avatarStyle);
  let scene = null;
  let offscreen = null;
  let offscreenContext = null;
  let imageData = null;

  const setupRenderer = () => {
    scene = createScene(logicalWidth, logicalHeight, {
      background: packRgba(104, 135, 83),
      squash: CAMERA_SQUASH,
      lift: 1,
      outline: true,
      shadows: true,
      outlineOpts: {
        outlineCol: packRgba(23, 28, 27),
        creaseCol: packRgba(49, 54, 50),
        creaseDepth: 2.2,
      },
    });
    offscreen = document.createElement("canvas");
    offscreen.width = logicalWidth;
    offscreen.height = logicalHeight;
    offscreenContext = offscreen.getContext("2d", { alpha: false });
    imageData = offscreenContext.createImageData(logicalWidth, logicalHeight);
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    cssWidth = Math.max(1, rect.width);
    cssHeight = Math.max(1, rect.height);
    logicalWidth = Math.max(140, Math.round((LOGICAL_HEIGHT * cssWidth) / cssHeight));
    logicalHeight = LOGICAL_HEIGHT;
    canvas.width = logicalWidth * PIXEL_SCALE;
    canvas.height = logicalHeight * PIXEL_SCALE;
    context.imageSmoothingEnabled = false;
    setupRenderer();
  };

  const syncCamera = () => {
    if (!scene) return;
    scene.camera.x = cam.x;
    scene.camera.y = cam.y;
    scene.camera.vx = 0;
    scene.camera.vy = 0;
  };
  resize();

  const viewWorldSpan = () => ({
    width: logicalWidth,
    height: logicalHeight / CAMERA_SQUASH,
  });

  const clampCamera = () => {
    const span = viewWorldSpan();
    cam.x = clamp(
      cam.x,
      Math.min(layout.world.w / 2, span.width / 2),
      Math.max(layout.world.w / 2, layout.world.w - span.width / 2),
    );
    cam.y = clamp(
      cam.y,
      Math.min(layout.world.h / 2, span.height / 2),
      Math.max(layout.world.h / 2, layout.world.h - span.height / 2),
    );
  };

  const screenToWorld = (clientX, clientY) => {
    const rect = canvas.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }
    const sx = ((clientX - rect.left) / rect.width) * logicalWidth;
    const sy = ((clientY - rect.top) / rect.height) * logicalHeight;
    return {
      x: sx - logicalWidth / 2 + cam.x,
      y: (sy - logicalHeight / 2) / CAMERA_SQUASH + cam.y,
    };
  };

  const pointerController = new AbortController();
  canvas.addEventListener(
    "pointerdown",
    (event) => {
      const world = screenToWorld(event.clientX, event.clientY);
      if (!world) return;
      const target = nearestWalkable(grid, world.x, world.y, 5);
      if (!target) {
        callbacks.onInvalidTarget?.();
        return;
      }
      const path = findPath(layout, grid, player.x, player.y, target.x, target.y);
      if (!path) {
        callbacks.onInvalidTarget?.();
        return;
      }
      player.path = path;
      player.pathIndex = 0;
      player.target = { x: target.x, y: target.y };
      event.preventDefault();
    },
    { signal: pointerController.signal },
  );

  const update = (dt, keyboard, joystick) => {
    const stickLength = Math.hypot(joystick.x, joystick.y);
    const direct =
      stickLength > 0.14 && !(keyboard.x === 0 && keyboard.y === 0)
        ? { x: joystick.x, y: joystick.y }
        : stickLength > 0.14
          ? { x: joystick.x, y: joystick.y }
          : keyboard;
    const hasDirect = Math.hypot(direct.x, direct.y) > 0.08;

    let ix = direct.x;
    let iy = direct.y;
    if (hasDirect) {
      player.path = null;
      player.target = null;
    } else if (player.path) {
      const waypoint = player.path[player.pathIndex];
      if (!waypoint) {
        player.path = null;
        player.target = null;
      } else {
        const dx = waypoint.x - player.x;
        const dy = waypoint.y - player.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 4.5) {
          player.pathIndex += 1;
          if (player.pathIndex >= player.path.length) {
            player.path = null;
            player.target = null;
          }
        } else {
          ix = dx / distance;
          iy = dy / distance;
        }
      }
    }

    const speed = player.path ? 74 : 94;
    const desiredVx = ix * speed;
    const desiredVy = iy * speed;
    const response = Math.min(1, dt * 10);
    player.vx += (desiredVx - player.vx) * response;
    player.vy += (desiredVy - player.vy) * response;
    if (Math.hypot(player.vx, player.vy) > 2) {
      player.yaw = Math.atan2(player.vy, player.vx);
    }
    if (!moveEntity(layout, player, player.vx * dt, player.vy * dt, PLAYER_RADIUS)) {
      player.vx = 0;
      player.vy = 0;
      player.path = null;
      player.target = null;
    }

    const follow = Math.min(1, dt * 5.2);
    cam.x += (player.x - cam.x) * follow;
    cam.y += (player.y - cam.y) * follow;
    clampCamera();

    updateBots(bots, dt, layout, grid);
  };

  const updateBots = (items, dt, mapLayout, navGrid) => {
    for (const bot of items) {
      if (!bot.path || bot.pathIndex >= bot.path.length) {
        bot.timer -= dt;
        if (bot.timer > 0) {
          bot.vx *= Math.exp(-dt * 5);
          bot.vy *= Math.exp(-dt * 5);
          continue;
        }
        const target = randomWalkableCell(navGrid, bot.seed, bot.x, bot.y, 260);
        bot.seed = (bot.seed * 1664525 + 1013904223) >>> 0;
        const path = findPath(mapLayout, navGrid, bot.x, bot.y, target.x, target.y);
        if (path?.length) {
          bot.path = path;
          bot.pathIndex = 0;
        }
        bot.timer = 1.5 + (bot.seed % 40) / 10;
        continue;
      }
      const waypoint = bot.path[bot.pathIndex];
      const dx = waypoint.x - bot.x;
      const dy = waypoint.y - bot.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 5) {
        bot.pathIndex += 1;
        if (bot.pathIndex >= bot.path.length) {
          bot.path = null;
          bot.timer = 1.1 + (bot.seed % 33) / 10;
        }
        continue;
      }
      const speed = 24 + (bot.seed % 13);
      const desiredVx = (dx / distance) * speed;
      const desiredVy = (dy / distance) * speed;
      bot.vx += (desiredVx - bot.vx) * Math.min(1, dt * 5);
      bot.vy += (desiredVy - bot.vy) * Math.min(1, dt * 5);
      bot.yaw = Math.atan2(bot.vy, bot.vx);
      if (!moveEntity(mapLayout, bot, bot.vx * dt, bot.vy * dt, 6)) {
        bot.path = null;
        bot.timer = 1;
      }
    }
  };

  const draw = (now) => {
    if (destroyed) return;
    let offsetX = 0;
    let offsetY = 0;

    if (renderMode === "p2d") {
      syncCamera();
      scene.clear();
      for (const house of layout.houses) {
        const volume = volumes.houses[house.variant % volumes.houses.length];
        scene.add({
          id: `house-${house.x}-${house.y}`,
          volume,
          x: house.x,
          y: house.y,
          z: 0,
          yaw: house.angle,
          radius: 18,
          shadow: true,
        });
      }
      for (const tree of layout.trees) {
        scene.add({
          id: `tree-${tree.x}-${tree.y}`,
          volume: volumes.trees[tree.type % volumes.trees.length],
          x: tree.x,
          y: tree.y,
          z: 0,
          radius: 8,
          shadow: true,
        });
      }
      for (const landmark of layout.landmarks) {
        scene.add({
          id: `landmark-${landmark.kind}-${landmark.x}-${landmark.y}`,
          volume: volumes.landmarks[landmark.kind],
          x: landmark.x,
          y: landmark.y,
          z: 0,
          yaw: landmark.angle ?? 0,
          radius: landmark.radius,
          shadow: true,
        });
      }
      bots.forEach((bot, index) => {
        scene.add({
          id: `bot-${index}`,
          volume: volumes.avatars[index % volumes.avatars.length],
          x: bot.x,
          y: bot.y,
          z: 0,
          yaw: bot.yaw + Math.PI * 0.5,
          radius: 5,
          shadow: true,
        });
      });
      scene.add({
        id: "player",
        volume: volumes.player,
        x: player.x,
        y: player.y,
        z: 0,
        yaw: player.yaw + Math.PI * 0.5,
        radius: 5,
        shadow: true,
      });
      const q = scene.render({
        scale: PIXEL_SCALE,
        onBeforeEntities: (stage) => paintP2dGround(stage, layout, cam, now),
      });
      offsetX = q.offsetX;
      offsetY = q.offsetY;
      const pixels = new Uint8ClampedArray(scene.stage.buf32.buffer);
      imageData.data.set(pixels);
      offscreenContext.putImageData(imageData, 0, 0);
    } else {
      paintFallbackScene(
        offscreenContext,
        imageData,
        layout,
        cam,
        player,
        bots,
        volumes,
        callbacks.avatarStyle,
        now,
      );
    }

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.imageSmoothingEnabled = false;
    context.fillStyle = "#17201c";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
      offscreen,
      0,
      0,
      logicalWidth,
      logicalHeight,
      offsetX,
      offsetY,
      logicalWidth * PIXEL_SCALE,
      logicalHeight * PIXEL_SCALE,
    );
    context.setTransform(PIXEL_SCALE, 0, 0, PIXEL_SCALE, 0, 0);
    const qx = offsetX / PIXEL_SCALE;
    const qy = offsetY / PIXEL_SCALE;
    drawWorldOverlays(context, layout, cam, player, bots, grid, qx, qy, navOverlay);
    miniMap?.draw(
      player,
      bots,
      cam,
      logicalWidth,
      logicalHeight / CAMERA_SQUASH,
    );
  };

  const tick = (now) => {
    if (destroyed) return;
    if (now - lastDraw >= 32) {
      draw(now);
      lastDraw = now;
    }
    frameHandle = requestAnimationFrame(tick);
  };
  frameHandle = requestAnimationFrame(tick);

  return {
    update,
    draw,
    metrics() {
      return {
        fps,
        viewport: `${Math.round(cssWidth)}×${Math.round(cssHeight)}`,
        logical: `${logicalWidth}×${logicalHeight}`,
        entities:
          layout.houses.length +
          layout.trees.length +
          layout.landmarks.length +
          bots.length +
          1,
        gridCols: grid.cols,
        gridRows: grid.rows,
      };
    },
    setFps(value) {
      fps = value;
    },
    rendererMode() {
      return renderMode;
    },
    toggleRenderer() {
      renderMode = renderMode === "p2d" ? "2d" : "p2d";
    },
    navVisible() {
      return navOverlay;
    },
    toggleNavOverlay() {
      navOverlay = !navOverlay;
    },
    snapshot() {
      return {
        layout: layout.key,
        avatarStyle: callbacks.avatarStyle,
        renderer: renderMode,
        logical: {
          width: logicalWidth,
          height: logicalHeight,
        },
        player: {
          x: Number(player.x.toFixed(1)),
          y: Number(player.y.toFixed(1)),
        },
        camera: {
          x: Number(cam.x.toFixed(1)),
          y: Number(cam.y.toFixed(1)),
        },
        hasPath: Boolean(player.path),
        pathLength: player.path?.length ?? 0,
        pathIndex: player.pathIndex,
        target: player.target
          ? {
              x: Number(player.target.x.toFixed(1)),
              y: Number(player.target.y.toFixed(1)),
            }
          : null,
        nav: {
          cellSize: NAV_CELL,
          cols: grid.cols,
          rows: grid.rows,
          walkableCells: navCellCount,
          blockedCells: grid.cols * grid.rows - navCellCount,
          overlay: navOverlay,
        },
        bots: bots.map((bot) => ({
          name: bot.name,
          x: Number(bot.x.toFixed(1)),
          y: Number(bot.y.toFixed(1)),
          moving: Boolean(bot.path),
        })),
      };
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(frameHandle);
      pointerController.abort();
    },
  };
}

function createBots(layout, grid) {
  const offsets = [
    [-58, -24],
    [54, -38],
    [-78, 42],
    [76, 34],
    [-22, 64],
    [108, 74],
    [-118, 72],
    [18, -78],
  ];
  return BOT_SPECS.map((spec, index) => {
    const rawX = layout.spawn.x + offsets[index][0];
    const rawY = layout.spawn.y + offsets[index][1];
    const start =
      nearestWalkable(grid, rawX, rawY, 7) ??
      nearestWalkable(grid, layout.spawn.x, layout.spawn.y, 7);
    return {
      ...spec,
      x: start.x,
      y: start.y,
      vx: 0,
      vy: 0,
      yaw: 0,
      path: null,
      pathIndex: 0,
      timer: 0.3 + index * 0.46,
      seed: 71 + index * 131,
      bubble: index === 0 && layout.key !== "C" ? "今天走哪边？" : "",
    };
  });
}

function createMiniMap(canvas, layout) {
  if (!canvas) return null;
  const width = 180;
  const height = Math.round((width * layout.world.h) / layout.world.w);
  canvas.width = width;
  canvas.height = height;
  canvas.style.aspectRatio = `${layout.world.w} / ${layout.world.h}`;
  const context = canvas.getContext("2d");
  const base = context.createImageData(width, height);
  for (let py = 0; py < height; py += 1) {
    const worldY = ((py + 0.5) / height) * layout.world.h;
    for (let px = 0; px < width; px += 1) {
      const worldX = ((px + 0.5) / width) * layout.world.w;
      const color = TERRAIN[terrainIndex(layout, worldX, worldY, 0)].rgba;
      const offset = (py * width + px) * 4;
      base.data[offset] = color[0];
      base.data[offset + 1] = color[1];
      base.data[offset + 2] = color[2];
      base.data[offset + 3] = 255;
    }
  }
  return {
    draw(player, bots, camera, viewWidth, viewHeight) {
      context.putImageData(base, 0, 0);
      const sx = width / layout.world.w;
      const sy = height / layout.world.h;
      for (const house of layout.houses) {
        const palette = HOUSE_COLORS[house.variant % HOUSE_COLORS.length];
        context.fillStyle = `rgb(${palette.roof.join(",")})`;
        context.fillRect(
          Math.round(house.x * sx - 2),
          Math.round(house.y * sy - 2),
          4,
          3,
        );
      }
      for (const landmark of layout.landmarks) {
        context.fillStyle =
          landmark.kind === "windmill" || landmark.kind === "pavilion"
            ? "#fff0b2"
            : "#e8dfbd";
        context.fillRect(
          Math.round(landmark.x * sx - 1),
          Math.round(landmark.y * sy - 1),
          2,
          2,
        );
      }
      context.fillStyle = "#e98d78";
      for (const bot of bots) {
        context.fillRect(Math.round(bot.x * sx), Math.round(bot.y * sy), 2, 2);
      }
      context.strokeStyle = "rgba(255,255,255,0.42)";
      context.lineWidth = 1;
      context.strokeRect(
        Math.round((camera.x - viewWidth / 2) * sx) + 0.5,
        Math.round((camera.y - viewHeight / 2) * sy) + 0.5,
        Math.max(4, Math.round(viewWidth * sx)),
        Math.max(4, Math.round(viewHeight * sy)),
      );
      context.fillStyle = "#fff4a8";
      context.fillRect(
        Math.round(player.x * sx - 2),
        Math.round(player.y * sy - 2),
        4,
        4,
      );
    },
  };
}

function createMapVolumes(avatarStyle = "A") {
  const houses = HOUSE_COLORS.map((colors, index) =>
    createHouseVolume(colors.wall, colors.roof, index),
  );
  const trees = [
    createTreeVolume(0),
    createTreeVolume(1),
    createTreeVolume(2),
    createTreeVolume(3),
  ];
  const avatars = BOT_SPECS.map((spec, index) =>
    createAvatarVolume(spec.color, avatarStyle, index, false),
  );
  return {
    houses,
    trees,
    avatars,
    player: createAvatarVolume([246, 210, 99], avatarStyle, 8, true),
    landmarks: {
      fountain: createFountainVolume(),
      clock: createClockVolume(),
      flowerbed: createFlowerbedVolume(),
      bench: createBenchVolume(),
      windmill: createWindmillVolume(),
      pavilion: createPavilionVolume(),
      reeds: createReedsVolume(),
      rock: createRockVolume(),
      lantern: createLanternVolume(),
    },
  };
}

function createHouseVolume(wall, roof, variant) {
  const w = 32;
  const l = 24;
  const h = 25;
  const builder = createVolume(w, l, h, {
    name: `map-house-${variant}`,
    pivot: [w / 2, l / 2, 0],
  });
  builder
    .fillBox(4, 4, 1, 27, 19, 12, wall)
    .fillBox(2, 2, 11, 29, 21, 16, roof)
    .fillBox(4, 4, 16, 27, 19, 20, roof)
    .fillBox(13, 20, 2, 18, 22, 8, [86, 62, 47])
    .fillBox(7, 20, 7, 11, 21, 10, [244, 207, 105])
    .fillBox(20, 20, 7, 24, 21, 10, [244, 207, 105])
    .fillBox(14, 7, 21, 18, 16, 23, roof);
  return builder.build({ normals: true, name: `map-house-${variant}` });
}

function createTreeVolume(kind) {
  const w = 14;
  const l = 14;
  const h = kind === 2 ? 27 : 24;
  const builder = createVolume(w, l, h, {
    name: `map-tree-${kind}`,
    pivot: [w / 2, l / 2, 0],
  });
  builder.fillBox(5, 5, 0, 8, 8, 10, [92, 69, 46]);
  if (kind === 2) {
    builder
      .fillBox(3, 3, 7, 10, 10, 13, [35, 92, 65])
      .fillBox(2, 4, 12, 11, 9, 17, [39, 102, 70])
      .fillBox(4, 2, 12, 9, 11, 18, [39, 102, 70])
      .fillBox(4, 4, 17, 9, 9, 22, [47, 116, 78])
      .fillBox(5, 5, 22, 8, 8, 26, [58, 130, 86]);
  } else {
    const canopy =
      kind === 1 ? [221, 137, 166] : kind === 3 ? [209, 166, 74] : [54, 111, 67];
    const highlight =
      kind === 1 ? [246, 191, 202] : kind === 3 ? [235, 203, 112] : [84, 143, 82];
    builder
      .fillBox(2, 2, 8, 11, 11, 16, canopy)
      .fillBox(1, 4, 11, 12, 9, 18, canopy)
      .fillBox(4, 1, 12, 9, 12, 19, canopy)
      .fillBox(4, 4, 19, 9, 9, 22, highlight);
  }
  return builder.build({ normals: true, name: `map-tree-${kind}` });
}

function createAvatarVolume(color, style = "A", index = 0, isPlayer = false) {
  const w = 12;
  const l = 12;
  const h = 24;
  const cx = 6;
  const cy = 6;
  const builder = createVolume(w, l, h, {
    name: `map-avatar-${style}-${index}`,
    pivot: [w / 2, l / 2, 0],
  });

  // Shared compact base body, expanded only where a silhouette needs room.
  builder
    .fillBox(cx - 3, cy - 2, 0, cx - 3, cy - 1, 2, [54, 52, 50])
    .fillBox(cx + 2, cy - 1, 0, cx + 2, cy, 2, [54, 52, 50])
    .fillBox(cx - 2, cy - 2, 2, cx + 2, cy + 2, 8, color)
    .fillBox(cx - 4, cy - 1, 3, cx - 3, cy + 1, 7, [78, 72, 64])
    .fillBox(cx + 3, cy - 1, 3, cx + 4, cy + 1, 7, [78, 72, 64])
    .fillBox(cx - 2, cy - 2, 8, cx + 2, cy + 2, 12, [231, 191, 149])
    .fillBox(cx, cy + 3, 9, cx, cy + 3, 9, [221, 174, 136])
    .fillBox(cx - 1, cy + 2, 10, cx - 1, cy + 2, 10, [42, 44, 45])
    .fillBox(cx + 1, cy + 2, 10, cx + 1, cy + 2, 10, [42, 44, 45]);

  const hat = (kind, brimColor = [236, 204, 104]) => {
    if (kind === 0) {
      builder
        .fillBox(cx - 4, cy - 4, 13, cx + 4, cy + 4, 13, brimColor)
        .fillBox(cx - 2, cy - 2, 14, cx + 2, cy + 2, 16, brimColor)
        .fillBox(cx - 2, cy + 2, 14, cx + 2, cy + 2, 14, [157, 101, 61]);
    } else if (kind === 1) {
      builder
        .fillBox(cx - 2, cy - 1, 13, cx - 1, cy, 18, [247, 235, 231])
        .fillBox(cx + 1, cy - 1, 13, cx + 2, cy, 18, [247, 235, 231])
        .fillBox(cx - 2, cy, 14, cx - 2, cy, 17, [238, 152, 177])
        .fillBox(cx + 2, cy, 14, cx + 2, cy, 17, [238, 152, 177]);
    } else if (kind === 2) {
      builder
        .fillBox(cx - 2, cy - 1, 14, cx + 2, cy + 1, 16, [242, 154, 176])
        .fillBox(cx, cy, 15, cx, cy, 15, [247, 212, 93])
        .fillBox(cx - 3, cy, 15, cx - 3, cy + 1, 16, [242, 154, 176])
        .fillBox(cx + 3, cy, 15, cx + 3, cy + 1, 16, [242, 154, 176]);
    } else if (kind === 3) {
      builder
        .fillBox(cx - 4, cy - 1, 9, cx - 4, cy, 12, [53, 69, 79])
        .fillBox(cx + 4, cy - 1, 9, cx + 4, cy, 12, [53, 69, 79])
        .fillBox(cx - 3, cy - 1, 13, cx + 3, cy, 13, [53, 69, 79])
        .fillBox(cx - 2, cy - 2, 14, cx + 2, cy + 1, 14, [83, 127, 152]);
    } else if (kind === 4) {
      builder
        .fillBox(cx - 3, cy - 2, 13, cx + 3, cy + 1, 14, [67, 114, 151])
        .fillBox(cx - 2, cy + 2, 13, cx + 2, cy + 3, 13, [50, 91, 128]);
    } else if (kind === 5) {
      builder
        .fillBox(cx - 3, cy - 1, 14, cx - 1, cy, 15, [232, 128, 167])
        .fillBox(cx + 1, cy - 1, 14, cx + 3, cy, 15, [232, 128, 167])
        .fillBox(cx, cy - 1, 14, cx, cy, 15, [250, 218, 134]);
    } else if (kind === 6) {
      builder
        .fillBox(cx - 4, cy - 4, 13, cx + 4, cy + 4, 13, [93, 161, 165])
        .fillBox(cx - 2, cy - 2, 14, cx + 2, cy + 2, 16, [68, 132, 144])
        .fillBox(cx - 3, cy - 3, 17, cx + 3, cy + 3, 17, [102, 173, 170]);
    } else if (kind === 7) {
      builder
        .fillBox(cx, cy, 13, cx, cy, 16, [69, 133, 76])
        .fillBox(cx - 2, cy, 15, cx - 1, cy + 1, 17, [112, 174, 100])
        .fillBox(cx + 1, cy, 15, cx + 2, cy + 1, 17, [112, 174, 100]);
    } else {
      builder
        .fillBox(cx - 3, cy - 2, 13, cx + 3, cy + 1, 14, [226, 190, 85])
        .fillBox(cx - 2, cy + 2, 13, cx + 2, cy + 3, 13, [177, 137, 55])
        .fillBox(cx + 4, cy, 10, cx + 4, cy, 19, [119, 78, 53])
        .fillBox(cx + 4, cy, 17, cx + 5, cy + 1, 19, [245, 216, 100]);
    }
  };

  const feature =
    index === 8
      ? { hairStyle: 1, hairColor: [62, 47, 40], facialHair: 0 }
      : AVATAR_FEATURES[index % AVATAR_FEATURES.length];
  const hairColor = feature.hairColor;
  const hairStyle = feature.hairStyle;
  builder.fillBox(cx - 2, cy - 2, 12, cx + 2, cy + 2, 13, hairColor);
  if (hairStyle === 0) {
    builder
      .fillBox(cx - 3, cy - 2, 7, cx - 3, cy + 1, 12, hairColor)
      .fillBox(cx + 3, cy - 2, 7, cx + 3, cy + 1, 12, hairColor)
      .fillBox(cx - 2, cy - 3, 7, cx + 2, cy - 3, 12, hairColor);
  } else if (hairStyle === 1) {
    builder
      .fillBox(cx - 3, cy - 1, 9, cx - 3, cy + 1, 12, hairColor)
      .fillBox(cx + 3, cy - 1, 9, cx + 3, cy + 1, 12, hairColor)
      .fillBox(cx - 2, cy + 2, 12, cx + 1, cy + 2, 13, hairColor);
  } else if (hairStyle === 2) {
    builder
      .fillBox(cx - 1, cy - 3, 13, cx + 1, cy - 1, 15, hairColor)
      .fillBox(cx - 3, cy - 1, 10, cx - 3, cy + 1, 12, hairColor)
      .fillBox(cx + 3, cy - 1, 10, cx + 3, cy + 1, 12, hairColor);
  } else if (hairStyle === 3) {
    builder
      .fillBox(cx - 3, cy - 2, 9, cx - 3, cy + 1, 13, hairColor)
      .fillBox(cx + 3, cy - 2, 9, cx + 3, cy + 1, 13, hairColor)
      .fillBox(cx - 2, cy - 3, 10, cx + 2, cy - 3, 13, hairColor)
      .fillBox(cx - 1, cy - 2, 13, cx - 1, cy + 1, 14, hairColor)
      .fillBox(cx + 1, cy - 2, 13, cx + 1, cy + 1, 14, hairColor);
  } else if (hairStyle === 4) {
    builder
      .fillBox(cx - 1, cy - 4, 7, cx + 1, cy - 3, 13, hairColor)
      .fillBox(cx - 1, cy - 3, 10, cx + 1, cy - 3, 10, [218, 145, 89]);
  } else if (hairStyle === 5) {
    builder
      .fillBox(cx - 2, cy - 2, 12, cx + 2, cy + 2, 12, hairColor)
      .fillBox(cx - 3, cy - 1, 11, cx - 3, cy + 1, 11, hairColor)
      .fillBox(cx + 3, cy - 1, 11, cx + 3, cy + 1, 11, hairColor);
  } else if (hairStyle === 6) {
    builder
      .fillBox(cx - 3, cy - 2, 3, cx - 3, cy + 1, 12, hairColor)
      .fillBox(cx + 3, cy - 2, 3, cx + 3, cy + 1, 12, hairColor)
      .fillBox(cx - 2, cy - 3, 3, cx + 2, cy - 3, 12, hairColor);
  } else {
    builder
      .fillBox(cx - 3, cy - 2, 10, cx - 3, cy + 1, 13, hairColor)
      .fillBox(cx + 3, cy - 2, 10, cx + 3, cy + 1, 13, hairColor)
      .fillBox(cx - 1, cy - 2, 13, cx - 1, cy + 1, 14, hairColor)
      .fillBox(cx + 1, cy - 2, 13, cx + 1, cy + 1, 14, hairColor);
  }

  const facialHair = index === 8 ? 0 : feature.facialHair;
  if (facialHair === 1) {
    builder.fillBox(cx - 2, cy + 2, 8, cx + 2, cy + 2, 8, [111, 84, 68]);
  } else if (facialHair === 2) {
    builder
      .fillBox(cx - 1, cy + 2, 9, cx + 1, cy + 2, 9, hairColor)
      .fillBox(cx, cy + 2, 8, cx, cy + 2, 8, hairColor);
  } else if (facialHair === 3) {
    builder
      .fillBox(cx - 2, cy + 2, 8, cx + 2, cy + 2, 9, hairColor)
      .fillBox(cx - 2, cy + 2, 10, cx - 2, cy + 2, 10, hairColor)
      .fillBox(cx + 2, cy + 2, 10, cx + 2, cy + 2, 10, hairColor);
  } else if (facialHair === 4) {
    builder
      .fillBox(cx - 1, cy + 2, 9, cx + 1, cy + 2, 9, hairColor)
      .fillBox(cx - 1, cy + 2, 7, cx + 1, cy + 2, 8, hairColor);
  } else if (facialHair === 5) {
    builder
      .fillBox(cx - 2, cy + 2, 7, cx + 2, cy + 2, 9, hairColor)
      .fillBox(cx - 2, cy + 2, 8, cx - 2, cy + 2, 10, hairColor)
      .fillBox(cx + 2, cy + 2, 8, cx + 2, cy + 2, 10, hairColor);
  } else if (facialHair === 6) {
    builder
      .fillBox(cx - 2, cy + 2, 9, cx + 2, cy + 2, 9, hairColor)
      .fillBox(cx - 2, cy + 2, 8, cx - 2, cy + 2, 8, hairColor)
      .fillBox(cx + 2, cy + 2, 8, cx + 2, cy + 2, 8, hairColor);
  }

  if (style === "A") {
    builder.fillBox(cx - 1, cy + 2, 5, cx + 1, cy + 2, 6, [247, 238, 210]);
  } else if (style === "B") {
    hat(index);
  } else {
    if (index === 0) {
      builder
        .fillBox(cx - 2, cy + 2, 3, cx + 2, cy + 2, 7, [94, 139, 78])
        .fillBox(cx + 3, cy - 1, 2, cx + 5, cy + 1, 5, [84, 143, 154]);
      hat(0);
    } else if (index === 1) {
      builder
        .fillBox(cx - 2, cy + 2, 3, cx + 2, cy + 2, 7, [61, 119, 137])
        .fillBox(cx + 4, cy + 1, 5, cx + 4, cy + 1, 20, [112, 78, 54])
        .fillBox(cx + 4, cy + 1, 20, cx + 5, cy + 2, 21, [224, 217, 183]);
      hat(6);
    } else if (index === 2) {
      builder
        .fillBox(cx - 2, cy + 2, 3, cx + 2, cy + 2, 8, [235, 220, 188])
        .fillBox(cx + 5, cy, 4, cx + 3, cy + 2, 6, [205, 151, 81]);
      hat(4);
    } else if (index === 3) {
      builder
        .fillBox(cx - 3, cy - 4, 3, cx + 3, cy - 3, 9, [131, 88, 59])
        .fillBox(cx + 4, cy + 1, 0, cx + 4, cy + 1, 13, [116, 82, 55]);
      hat(4);
    } else if (index === 4) {
      builder
        .fillBox(cx - 3, cy - 2, 12, cx + 3, cy + 2, 13, [81, 59, 82])
        .fillBox(cx - 2, cy - 2, 2, cx + 2, cy + 2, 8, [122, 82, 126]);
      hat(5);
    } else if (index === 5) {
      builder
        .fillBox(cx - 2, cy + 2, 3, cx + 2, cy + 2, 8, [240, 234, 215])
        .fillBox(cx - 3, cy - 2, 14, cx + 3, cy + 1, 18, [244, 240, 226])
        .fillBox(cx - 2, cy - 2, 13, cx + 2, cy + 1, 13, [224, 219, 203]);
    } else if (index === 6) {
      builder
        .fillBox(cx - 2, cy + 2, 3, cx + 2, cy + 2, 7, [82, 79, 101])
        .fillBox(cx - 5, cy + 1, 4, cx - 3, cy + 2, 8, [181, 113, 63])
        .fillBox(cx - 4, cy + 1, 8, cx - 4, cy + 1, 15, [116, 78, 52]);
      hat(3);
    } else if (index === 7) {
      builder
        .fillBox(cx - 2, cy + 2, 3, cx + 2, cy + 2, 7, [218, 150, 166])
        .fillBox(cx + 4, cy + 1, 2, cx + 5, cy + 2, 6, [156, 109, 68])
        .fillBox(cx + 4, cy + 1, 6, cx + 5, cy + 2, 7, [235, 195, 92]);
      hat(2);
    } else {
      builder
        .fillBox(cx - 3, cy - 4, 3, cx + 3, cy - 3, 9, [131, 88, 59])
        .fillBox(cx - 2, cy + 2, 8, cx + 2, cy + 2, 9, [245, 222, 122]);
      hat(8);
    }
  }

  return builder.build({
    normals: true,
    name: `map-avatar-${style}-${index}-${isPlayer ? "player" : "bot"}`,
  });
}

function createFountainVolume() {
  const w = 22;
  const l = 22;
  const h = 18;
  const builder = createVolume(w, l, h, {
    name: "map-fountain",
    pivot: [w / 2, l / 2, 0],
  });
  builder
    .fillBox(2, 2, 0, 19, 19, 4, [176, 170, 150])
    .fillBox(4, 4, 4, 17, 17, 5, [111, 180, 188])
    .fillBox(9, 9, 5, 12, 12, 12, [199, 195, 178])
    .fillBox(8, 8, 12, 13, 13, 14, [151, 211, 214])
    .fillBox(10, 6, 10, 11, 9, 11, [162, 219, 221])
    .fillBox(10, 13, 10, 11, 16, 11, [162, 219, 221]);
  return builder.build({ normals: true, name: "map-fountain" });
}

function createClockVolume() {
  const w = 15;
  const l = 13;
  const h = 34;
  const builder = createVolume(w, l, h, {
    name: "map-clock",
    pivot: [w / 2, l / 2, 0],
  });
  builder
    .fillBox(2, 2, 0, 12, 10, 5, [126, 108, 86])
    .fillBox(3, 3, 5, 11, 9, 25, [205, 188, 151])
    .fillBox(2, 2, 24, 12, 10, 29, [129, 72, 61])
    .fillBox(5, 9, 27, 9, 10, 31, [239, 220, 159])
    .fillBox(6, 10, 28, 8, 10, 30, [62, 70, 67])
    .fillBox(4, 8, 31, 10, 10, 33, [111, 65, 54]);
  return builder.build({ normals: true, name: "map-clock" });
}

function createFlowerbedVolume() {
  const w = 20;
  const l = 16;
  const h = 7;
  const builder = createVolume(w, l, h, {
    name: "map-flowerbed",
    pivot: [w / 2, l / 2, 0],
  });
  builder
    .fillBox(1, 1, 0, 18, 14, 2, [121, 82, 61])
    .fillBox(3, 3, 2, 16, 12, 3, [73, 125, 70])
    .fillBox(5, 5, 4, 6, 6, 6, [236, 145, 120])
    .fillBox(10, 4, 4, 11, 5, 6, [239, 205, 101])
    .fillBox(14, 8, 4, 15, 9, 6, [194, 126, 190])
    .fillBox(7, 10, 4, 8, 11, 6, [239, 218, 173]);
  return builder.build({ normals: true, name: "map-flowerbed" });
}

function createBenchVolume() {
  const w = 18;
  const l = 8;
  const h = 8;
  const builder = createVolume(w, l, h, {
    name: "map-bench",
    pivot: [w / 2, l / 2, 0],
  });
  builder
    .fillBox(1, 2, 3, 16, 5, 4, [165, 112, 72])
    .fillBox(1, 5, 4, 16, 6, 7, [128, 87, 57])
    .fillBox(2, 2, 0, 3, 3, 3, [69, 67, 60])
    .fillBox(14, 2, 0, 15, 3, 3, [69, 67, 60])
    .fillBox(2, 5, 0, 3, 6, 3, [69, 67, 60])
    .fillBox(14, 5, 0, 15, 6, 3, [69, 67, 60]);
  return builder.build({ normals: true, name: "map-bench" });
}

function createWindmillVolume() {
  const w = 27;
  const l = 17;
  const h = 38;
  const builder = createVolume(w, l, h, {
    name: "map-windmill",
    pivot: [w / 2, l / 2, 0],
  });
  builder
    .fillBox(8, 5, 0, 18, 12, 8, [160, 153, 135])
    .fillBox(7, 5, 8, 19, 12, 24, [224, 207, 168])
    .fillBox(6, 4, 23, 20, 13, 27, [143, 79, 62])
    .fillBox(2, 8, 19, 24, 9, 21, [113, 79, 54])
    .fillBox(12, 2, 11, 14, 15, 35, [113, 79, 54])
    .fillBox(9, 8, 27, 17, 9, 29, [239, 218, 151])
    .fillBox(10, 9, 30, 16, 9, 31, [116, 89, 65]);
  return builder.build({ normals: true, name: "map-windmill" });
}

function createPavilionVolume() {
  const w = 25;
  const l = 20;
  const h = 27;
  const builder = createVolume(w, l, h, {
    name: "map-pavilion",
    pivot: [w / 2, l / 2, 0],
  });
  builder
    .fillBox(2, 2, 0, 22, 17, 2, [170, 122, 81])
    .fillBox(3, 3, 2, 5, 16, 16, [118, 78, 54])
    .fillBox(19, 3, 2, 21, 16, 16, [118, 78, 54])
    .fillBox(1, 2, 16, 23, 17, 19, [126, 72, 61])
    .fillBox(4, 4, 19, 20, 15, 22, [144, 82, 65])
    .fillBox(8, 7, 22, 16, 12, 25, [156, 91, 70])
    .fillBox(11, 9, 25, 13, 10, 26, [195, 124, 80]);
  return builder.build({ normals: true, name: "map-pavilion" });
}

function createReedsVolume() {
  const w = 11;
  const l = 11;
  const h = 17;
  const builder = createVolume(w, l, h, {
    name: "map-reeds",
    pivot: [w / 2, l / 2, 0],
  });
  builder
    .fillBox(2, 3, 0, 2, 3, 14, [74, 119, 67])
    .fillBox(4, 5, 0, 4, 5, 16, [89, 136, 73])
    .fillBox(7, 2, 0, 7, 2, 13, [78, 124, 69])
    .fillBox(8, 7, 0, 8, 7, 15, [97, 143, 76])
    .fillBox(4, 5, 14, 4, 5, 16, [157, 111, 73])
    .fillBox(8, 7, 13, 8, 7, 15, [173, 124, 82]);
  return builder.build({ normals: true, name: "map-reeds" });
}

function createRockVolume() {
  const w = 12;
  const l = 9;
  const h = 8;
  const builder = createVolume(w, l, h, {
    name: "map-rock",
    pivot: [w / 2, l / 2, 0],
  });
  builder
    .fillBox(2, 2, 0, 9, 6, 4, [131, 137, 128])
    .fillBox(3, 1, 4, 8, 7, 6, [156, 162, 149])
    .fillBox(5, 2, 6, 7, 5, 7, [181, 184, 168]);
  return builder.build({ normals: true, name: "map-rock" });
}

function createLanternVolume() {
  const w = 7;
  const l = 7;
  const h = 17;
  const builder = createVolume(w, l, h, {
    name: "map-lantern",
    pivot: [w / 2, l / 2, 0],
  });
  builder
    .fillBox(3, 3, 0, 3, 3, 12, [89, 78, 63])
    .fillBox(2, 2, 11, 4, 4, 15, [238, 203, 106])
    .fillBox(3, 3, 15, 3, 3, 16, [255, 231, 156]);
  return builder.build({ normals: true, name: "map-lantern" });
}

function buildNavGrid(layout) {
  const cols = Math.floor(layout.world.w / NAV_CELL);
  const rows = Math.floor(layout.world.h / NAV_CELL);
  const walkable = new Uint8Array(cols * rows);
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x = (col + 0.5) * NAV_CELL;
      const y = (row + 0.5) * NAV_CELL;
      walkable[row * cols + col] = isBlocked(layout, x, y, 8) ? 0 : 1;
    }
  }
  return { cols, rows, walkable };
}

function isBlocked(layout, x, y, radius = 0) {
  if (
    x < 18 + radius ||
    y < 18 + radius ||
    x > layout.world.w - 18 - radius ||
    y > layout.world.h - 18 - radius
  ) {
    return true;
  }
  for (const house of layout.houses) {
    const dx = x - house.x;
    const dy = y - house.y;
    const cos = Math.cos(-house.angle);
    const sin = Math.sin(-house.angle);
    const localX = cos * dx - sin * dy;
    const localY = sin * dx + cos * dy;
    if (Math.abs(localX) < 31 + radius && Math.abs(localY) < 21 + radius) {
      return true;
    }
  }
  for (const tree of layout.trees) {
    if (Math.hypot(x - tree.x, y - tree.y) < 9 + radius) return true;
  }
  for (const landmark of layout.landmarks) {
    if (
      landmark.blocking &&
      Math.hypot(x - landmark.x, y - landmark.y) < landmark.radius + radius
    ) {
      return true;
    }
  }
  if (!isBridgeAt(layout, x, y) && isWaterAt(layout, x, y, radius)) {
    return true;
  }
  const terrain = terrainIndex(layout, x, y, 0);
  if (terrain === 8 || terrain === 9) {
    return true;
  }
  if (terrain !== 2 && terrain !== 3 && terrain !== 10) {
    for (const shape of layout.shapes) {
      if (
        shape.kind === "rice" &&
        shape.type === "rect" &&
        Math.abs(x - shape.x) <= shape.w / 2 + radius &&
        Math.abs(y - shape.y) <= shape.h / 2 + radius
      ) {
        return true;
      }
    }
  }
  return false;
}

function moveEntity(layout, entity, dx, dy, radius) {
  let moved = false;
  if (!isBlocked(layout, entity.x + dx, entity.y, radius)) {
    entity.x += dx;
    moved = true;
  } else {
    entity.vx = 0;
  }
  if (!isBlocked(layout, entity.x, entity.y + dy, radius)) {
    entity.y += dy;
    moved = true;
  } else {
    entity.vy = 0;
  }
  return moved;
}

function nearestWalkable(grid, x, y, maxCells = 5) {
  let best = null;
  let bestDistance = Infinity;
  for (let row = 0; row < grid.rows; row += 1) {
    for (let col = 0; col < grid.cols; col += 1) {
      if (!grid.walkable[row * grid.cols + col]) continue;
      const wx = (col + 0.5) * NAV_CELL;
      const wy = (row + 0.5) * NAV_CELL;
      const distance = Math.hypot(wx - x, wy - y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = { col, row, x: wx, y: wy };
      }
    }
  }
  if (!best || bestDistance > maxCells * NAV_CELL) return null;
  return best;
}

function randomWalkableCell(grid, seed, x, y, maxDistance) {
  let best = { x, y };
  let bestScore = -Infinity;
  for (let row = 0; row < grid.rows; row += 1) {
    for (let col = 0; col < grid.cols; col += 1) {
      if (!grid.walkable[row * grid.cols + col]) continue;
      const wx = (col + 0.5) * NAV_CELL;
      const wy = (row + 0.5) * NAV_CELL;
      const distance = Math.hypot(wx - x, wy - y);
      if (distance < 70 || distance > maxDistance) continue;
      const hash = Math.abs(Math.sin(col * 17.31 + row * 43.17 + seed * 0.013));
      if (hash > bestScore) {
        bestScore = hash;
        best = { x: wx, y: wy, col, row };
      }
    }
  }
  return best;
}

function findPath(layout, grid, startX, startY, targetX, targetY) {
  const start = nearestWalkable(grid, startX, startY, 5);
  const goal = nearestWalkable(grid, targetX, targetY, 4);
  if (!start || !goal) return null;
  const startIndex = start.row * grid.cols + start.col;
  const goalIndex = goal.row * grid.cols + goal.col;
  if (startIndex === goalIndex) {
    return [{ x: goal.x, y: goal.y }];
  }

  const total = grid.cols * grid.rows;
  const distance = new Float32Array(total);
  distance.fill(Infinity);
  const cameFrom = new Int32Array(total);
  cameFrom.fill(-1);
  const closed = new Uint8Array(total);
  const heap = new MinHeap();
  distance[startIndex] = 0;
  heap.push(startIndex, heuristic(start.col, start.row, goal.col, goal.row));

  while (heap.size > 0) {
    const current = heap.pop();
    if (closed[current]) continue;
    if (current === goalIndex) break;
    closed[current] = 1;
    const col = current % grid.cols;
    const row = Math.floor(current / grid.cols);
    for (let dr = -1; dr <= 1; dr += 1) {
      for (let dc = -1; dc <= 1; dc += 1) {
        if (dr === 0 && dc === 0) continue;
        const nc = col + dc;
        const nr = row + dr;
        if (nc < 0 || nr < 0 || nc >= grid.cols || nr >= grid.rows) continue;
        const next = nr * grid.cols + nc;
        if (!grid.walkable[next] || closed[next]) continue;
        if (dc !== 0 && dr !== 0) {
          const sideA = row * grid.cols + nc;
          const sideB = nr * grid.cols + col;
          if (!grid.walkable[sideA] || !grid.walkable[sideB]) continue;
        }
        const step = dc !== 0 && dr !== 0 ? Math.SQRT2 : 1;
        const candidate = distance[current] + step;
        if (candidate < distance[next]) {
          distance[next] = candidate;
          cameFrom[next] = current;
          heap.push(next, candidate + heuristic(nc, nr, goal.col, goal.row));
        }
      }
    }
  }

  if (cameFrom[goalIndex] === -1) return null;
  const cells = [];
  let cursor = goalIndex;
  while (cursor !== startIndex && cursor !== -1) {
    const col = cursor % grid.cols;
    const row = Math.floor(cursor / grid.cols);
    cells.push({ x: (col + 0.5) * NAV_CELL, y: (row + 0.5) * NAV_CELL });
    cursor = cameFrom[cursor];
  }
  cells.reverse();
  return smoothPath(layout, cells);
}

function smoothPath(layout, cells) {
  if (cells.length <= 2) return cells;
  const result = [];
  let anchor = cells[0];
  result.push(anchor);
  let index = 1;
  while (index < cells.length) {
    let farthest = index;
    for (let candidate = cells.length - 1; candidate > index; candidate -= 1) {
      if (lineWalkable(layout, anchor.x, anchor.y, cells[candidate].x, cells[candidate].y, 7)) {
        farthest = candidate;
        break;
      }
    }
    anchor = cells[farthest];
    result.push(anchor);
    index = farthest + 1;
  }
  return result;
}

function lineWalkable(layout, ax, ay, bx, by, radius) {
  const distance = Math.hypot(bx - ax, by - ay);
  const steps = Math.max(1, Math.ceil(distance / 5));
  for (let step = 1; step <= steps; step += 1) {
    const t = step / steps;
    const x = ax + (bx - ax) * t;
    const y = ay + (by - ay) * t;
    if (isBlocked(layout, x, y, radius)) return false;
  }
  return true;
}

function heuristic(cx, cy, gx, gy) {
  const dx = Math.abs(cx - gx);
  const dy = Math.abs(cy - gy);
  return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
}

class MinHeap {
  constructor() {
    this.items = [];
  }
  get size() {
    return this.items.length;
  }
  push(index, priority) {
    const item = { index, priority };
    this.items.push(item);
    let cursor = this.items.length - 1;
    while (cursor > 0) {
      const parent = Math.floor((cursor - 1) / 2);
      if (this.items[parent].priority <= item.priority) break;
      this.items[cursor] = this.items[parent];
      cursor = parent;
    }
    this.items[cursor] = item;
  }
  pop() {
    if (this.items.length === 0) return -1;
    const root = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0) {
      let cursor = 0;
      while (true) {
        const left = cursor * 2 + 1;
        const right = left + 1;
        if (left >= this.items.length) break;
        let child = left;
        if (
          right < this.items.length &&
          this.items[right].priority < this.items[left].priority
        ) {
          child = right;
        }
        if (this.items[child].priority >= last.priority) break;
        this.items[cursor] = this.items[child];
        cursor = child;
      }
      this.items[cursor] = last;
    }
    return root.index;
  }
}

function terrainIndex(layout, x, y, time = 0) {
  if (isBridgeAt(layout, x, y)) {
    return Math.floor((x + y) / 5) % 3 === 0 ? 16 : 10;
  }
  if (isWaterAt(layout, x, y)) {
    const wave =
      Math.sin(x * 0.11 + y * 0.07 + time * 0.002) +
      Math.sin(x * 0.045 - y * 0.13 + time * 0.0013);
    return wave > 0.78 ? 6 : 5;
  }
  let result = (Math.floor(x / 64) + Math.floor(y / 64)) % 2 === 0 ? 0 : 1;
  let bestPriority = 0;
  for (const shape of layout.shapes) {
    if (!shapeContains(shape, x, y)) continue;
    let priority = 0;
    let candidate = result;
    if (shape.kind === "plaza") {
      priority = 6;
      candidate = 3;
    } else if (shape.kind === "road") {
      priority = 5;
      candidate = 2;
    } else if (shape.kind === "rice") {
      priority = 4;
      candidate = Math.floor((y + shape.x * 0.013) / 6) % 2 === 0 ? 8 : 9;
    } else if (shape.kind === "flower") {
      priority = 3;
      const cellX = Math.floor((x + shape.seed * 11) / 3);
      const cellY = Math.floor((y + shape.seed * 7) / 3);
      const hash = fract(
        Math.sin(cellX * 12.9898 + cellY * 78.233 + shape.seed * 4.1) * 43758.5453,
      );
      candidate =
        hash < 0.3
          ? 4
          : shape.palette[Math.floor(hash * shape.palette.length) % shape.palette.length];
    } else if (shape.kind === "garden") {
      priority = 2;
      candidate = 4;
    }
    if (priority > bestPriority) {
      bestPriority = priority;
      result = candidate;
    }
  }
  if (bestPriority < 5) {
    const bankDistance = distanceToWater(layout, x, y);
    if (bankDistance > 0 && bankDistance <= 7) return 7;
  }
  return result;
}

function isBridgeAt(layout, x, y) {
  for (const bridge of layout.bridges ?? []) {
    if (
      Math.abs(x - bridge.x) <= bridge.w / 2 &&
      Math.abs(y - bridge.y) <= bridge.h / 2
    ) {
      return true;
    }
  }
  return false;
}

function isWaterAt(layout, x, y, radius = 0) {
  for (const water of layout.waters ?? []) {
    if (water.type === "circle") {
      if (Math.hypot(x - water.x, y - water.y) <= water.r + radius) return true;
    } else if (water.type === "polyline") {
      for (let index = 1; index < water.points.length; index += 1) {
        const [ax, ay] = water.points[index - 1];
        const [bx, by] = water.points[index];
        if (distanceToSegment(x, y, ax, ay, bx, by) <= water.width / 2 + radius) {
          return true;
        }
      }
    }
  }
  for (const pond of layout.ponds ?? []) {
    if (Math.hypot(x - pond.x, y - pond.y) <= pond.r + radius) return true;
  }
  return false;
}

function distanceToWater(layout, x, y) {
  let minimum = Infinity;
  for (const water of layout.waters ?? []) {
    if (water.type === "circle") {
      minimum = Math.min(minimum, Math.hypot(x - water.x, y - water.y) - water.r);
    } else if (water.type === "polyline") {
      for (let index = 1; index < water.points.length; index += 1) {
        const [ax, ay] = water.points[index - 1];
        const [bx, by] = water.points[index];
        minimum = Math.min(
          minimum,
          distanceToSegment(x, y, ax, ay, bx, by) - water.width / 2,
        );
      }
    }
  }
  for (const pond of layout.ponds ?? []) {
    minimum = Math.min(minimum, Math.hypot(x - pond.x, y - pond.y) - pond.r);
  }
  return minimum;
}

function fract(value) {
  return value - Math.floor(value);
}

function shapeContains(shape, x, y) {
  if (shape.type === "rect") {
    return (
      Math.abs(x - shape.x) <= shape.w / 2 &&
      Math.abs(y - shape.y) <= shape.h / 2
    );
  }
  if (shape.type === "circle") {
    return Math.hypot(x - shape.x, y - shape.y) <= shape.r;
  }
  if (shape.type === "ring") {
    const distance = Math.hypot(x - shape.x, y - shape.y);
    return distance >= shape.inner && distance <= shape.outer;
  }
  if (shape.type === "segment") {
    return distanceToSegment(x, y, shape.ax, shape.ay, shape.bx, shape.by) <= shape.width / 2;
  }
  return false;
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / lengthSquared, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function paintP2dGround(stage, layout, camera, time = 0) {
  const aw = stage.aw;
  const ah = stage.ah;
  for (let sy = 0; sy < ah; sy += 1) {
    const worldY = (sy - ah / 2) / CAMERA_SQUASH + camera.y;
    const row = sy * aw;
    for (let sx = 0; sx < aw; sx += 1) {
      const worldX = sx - aw / 2 + camera.x;
      stage.buf32[row + sx] = TERRAIN[terrainIndex(layout, worldX, worldY, time)].packed;
    }
  }
}

function paintFallbackScene(
  offscreenContext,
  imageData,
  layout,
  camera,
  player,
  bots,
  volumes,
  avatarStyle = "A",
  time = 0,
) {
  const width = imageData.width;
  const height = imageData.height;
  const data = imageData.data;
  for (let sy = 0; sy < height; sy += 1) {
    const worldY = (sy - height / 2) / CAMERA_SQUASH + camera.y;
    for (let sx = 0; sx < width; sx += 1) {
      const worldX = sx - width / 2 + camera.x;
      const color = TERRAIN[terrainIndex(layout, worldX, worldY, time)].rgba;
      const offset = (sy * width + sx) * 4;
      data[offset] = color[0];
      data[offset + 1] = color[1];
      data[offset + 2] = color[2];
      data[offset + 3] = 255;
    }
  }
  offscreenContext.putImageData(imageData, 0, 0);

  const project = (x, y, z = 0) => ({
    x: width / 2 + (x - camera.x),
    y: height / 2 + (y - camera.y) * CAMERA_SQUASH - z,
  });
  const entities = [
    ...layout.houses.map((value, index) => ({ kind: "house", y: value.y, value, index })),
    ...layout.trees.map((value, index) => ({ kind: "tree", y: value.y, value, index })),
    ...layout.landmarks.map((value, index) => ({ kind: "landmark", y: value.y, value, index })),
    ...bots.map((value, index) => ({ kind: "bot", y: value.y, value, index })),
    { kind: "player", y: player.y, value: player, index: 0 },
  ].sort((a, b) => a.y - b.y);

  for (const item of entities) {
    const projected = project(item.value.x, item.value.y, 0);
    if (
      projected.x < -50 ||
      projected.x > width + 50 ||
      projected.y < -50 ||
      projected.y > height + 60
    ) {
      continue;
    }
    if (item.kind === "house") drawFallbackHouse(offscreenContext, projected, item.value, item.index);
    if (item.kind === "tree") drawFallbackTree(offscreenContext, projected, item.value);
    if (item.kind === "landmark") drawFallbackLandmark(offscreenContext, projected, item.value);
    if (item.kind === "bot") {
      drawFallbackAvatar(
        offscreenContext,
        projected,
        item.value.color,
        false,
        avatarStyle,
        item.index,
      );
    }
    if (item.kind === "player") {
      drawFallbackAvatar(
        offscreenContext,
        projected,
        [246, 210, 99],
        true,
        avatarStyle,
        8,
      );
    }
  }
}

function drawFallbackHouse(context, point, house, index) {
  const palette = HOUSE_COLORS[house.variant % HOUSE_COLORS.length];
  context.fillStyle = "rgba(18, 28, 22, 0.3)";
  context.beginPath();
  context.ellipse(point.x + 3, point.y + 2, 20, 10, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = `rgb(${palette.wall.join(",")})`;
  context.fillRect(Math.round(point.x - 16), Math.round(point.y - 12), 32, 14);
  context.fillStyle = `rgb(${palette.roof.join(",")})`;
  context.beginPath();
  context.moveTo(Math.round(point.x - 19), Math.round(point.y - 12));
  context.lineTo(Math.round(point.x), Math.round(point.y - 25));
  context.lineTo(Math.round(point.x + 19), Math.round(point.y - 12));
  context.closePath();
  context.fill();
  context.fillStyle = "#5d4839";
  context.fillRect(Math.round(point.x - 3), Math.round(point.y - 8), 6, 9);
  context.fillStyle = "#f3d476";
  context.fillRect(Math.round(point.x + 8), Math.round(point.y - 10), 4, 4);
}

function drawFallbackTree(context, point, tree) {
  context.fillStyle = "rgba(18, 28, 22, 0.26)";
  context.beginPath();
  context.ellipse(point.x + 2, point.y + 1, 8, 4, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#624a34";
  context.fillRect(Math.round(point.x - 1), Math.round(point.y - 9), 3, 9);
  if (tree.type === 2) {
    context.fillStyle = "#285d42";
    context.beginPath();
    context.moveTo(point.x, point.y - 24);
    context.lineTo(point.x + 8, point.y - 8);
    context.lineTo(point.x - 8, point.y - 8);
    context.closePath();
    context.fill();
    context.fillStyle = "#377a55";
    context.beginPath();
    context.moveTo(point.x, point.y - 20);
    context.lineTo(point.x + 6, point.y - 11);
    context.lineTo(point.x - 6, point.y - 11);
    context.closePath();
    context.fill();
  } else {
    context.fillStyle =
      tree.type === 1 ? "#dd89a6" : tree.type === 3 ? "#d1a64a" : "#3d7649";
    context.beginPath();
    context.arc(point.x, point.y - 13, 7, 0, Math.PI * 2);
    context.fill();
    context.fillStyle =
      tree.type === 1
        ? "rgba(255, 205, 215, 0.42)"
        : tree.type === 3
          ? "rgba(248, 222, 137, 0.38)"
          : "rgba(190, 219, 130, 0.35)";
    context.beginPath();
    context.arc(point.x - 2, point.y - 15, 2.4, 0, Math.PI * 2);
    context.fill();
  }
}

function drawFallbackLandmark(context, point, landmark) {
  if (landmark.kind === "fountain") {
    context.fillStyle = "#bcb7a3";
    context.beginPath();
    context.ellipse(point.x, point.y, 12, 6, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#75c0c7";
    context.beginPath();
    context.ellipse(point.x, point.y - 1, 8, 4, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#d6d2be";
    context.fillRect(Math.round(point.x - 1), Math.round(point.y - 12), 3, 12);
  } else if (landmark.kind === "clock") {
    context.fillStyle = "#c9b995";
    context.fillRect(Math.round(point.x - 6), Math.round(point.y - 29), 12, 29);
    context.fillStyle = "#89534b";
    context.beginPath();
    context.moveTo(point.x - 9, point.y - 29);
    context.lineTo(point.x, point.y - 38);
    context.lineTo(point.x + 9, point.y - 29);
    context.closePath();
    context.fill();
    context.fillStyle = "#f3dfa3";
    context.beginPath();
    context.arc(point.x, point.y - 23, 3.5, 0, Math.PI * 2);
    context.fill();
  } else if (landmark.kind === "flowerbed") {
    context.fillStyle = "#8b6449";
    context.fillRect(Math.round(point.x - 10), Math.round(point.y - 4), 20, 5);
    const colors = ["#e79278", "#efcf65", "#c17fc1", "#f1d8a7"];
    for (let index = 0; index < 4; index += 1) {
      context.fillStyle = colors[index];
      context.fillRect(Math.round(point.x - 7 + index * 4), Math.round(point.y - 7), 3, 3);
    }
  } else if (landmark.kind === "bench") {
    context.fillStyle = "#a86f47";
    context.fillRect(Math.round(point.x - 9), Math.round(point.y - 6), 18, 4);
    context.fillStyle = "#6c665b";
    context.fillRect(Math.round(point.x - 7), Math.round(point.y - 2), 2, 4);
    context.fillRect(Math.round(point.x + 5), Math.round(point.y - 2), 2, 4);
  } else if (landmark.kind === "windmill") {
    context.fillStyle = "#e0cfaa";
    context.fillRect(Math.round(point.x - 5), Math.round(point.y - 24), 10, 24);
    context.fillStyle = "#8f4f3e";
    context.beginPath();
    context.moveTo(point.x - 7, point.y - 24);
    context.lineTo(point.x, point.y - 31);
    context.lineTo(point.x + 7, point.y - 24);
    context.closePath();
    context.fill();
    context.strokeStyle = "#72543a";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(point.x - 11, point.y - 17);
    context.lineTo(point.x + 11, point.y - 17);
    context.moveTo(point.x, point.y - 28);
    context.lineTo(point.x, point.y - 6);
    context.stroke();
  } else if (landmark.kind === "pavilion") {
    context.fillStyle = "#b47d52";
    context.fillRect(Math.round(point.x - 12), Math.round(point.y - 4), 24, 5);
    context.fillStyle = "#755039";
    context.fillRect(Math.round(point.x - 10), Math.round(point.y - 17), 3, 14);
    context.fillRect(Math.round(point.x + 7), Math.round(point.y - 17), 3, 14);
    context.fillStyle = "#825047";
    context.beginPath();
    context.moveTo(point.x - 14, point.y - 17);
    context.lineTo(point.x, point.y - 25);
    context.lineTo(point.x + 14, point.y - 17);
    context.closePath();
    context.fill();
  } else if (landmark.kind === "reeds") {
    context.strokeStyle = "#55794f";
    context.lineWidth = 1.5;
    for (let index = -2; index <= 2; index += 1) {
      context.beginPath();
      context.moveTo(point.x + index * 2, point.y);
      context.lineTo(point.x + index * 2, point.y - 10 - Math.abs(index));
      context.stroke();
    }
    context.fillStyle = "#a36c47";
    context.fillRect(Math.round(point.x - 3), Math.round(point.y - 12), 3, 3);
  } else if (landmark.kind === "rock") {
    context.fillStyle = "#8c9287";
    context.beginPath();
    context.ellipse(point.x, point.y - 2, 7, 5, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#b0b3a3";
    context.beginPath();
    context.ellipse(point.x - 2, point.y - 4, 3, 2, 0, 0, Math.PI * 2);
    context.fill();
  } else if (landmark.kind === "lantern") {
    context.fillStyle = "#655a49";
    context.fillRect(Math.round(point.x - 1), Math.round(point.y - 12), 2, 12);
    context.fillStyle = "#efcc6b";
    context.fillRect(Math.round(point.x - 3), Math.round(point.y - 16), 6, 5);
  }
}

function drawFallbackAvatar(
  context,
  point,
  color,
  isPlayer,
  style = "A",
  index = 0,
) {
  const x = Math.round(point.x);
  const y = Math.round(point.y);
  context.fillStyle = "rgba(18, 29, 22, 0.3)";
  context.beginPath();
  context.ellipse(x, y + 1, 6, 3, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = isPlayer ? "#fff2aa" : "rgba(20, 27, 24, 0.55)";
  context.fillRect(x - 5, y - 13, 11, 15);
  context.fillStyle = `rgb(${color.join(",")})`;
  context.fillRect(x - 4, y - 12, 9, 10);
  context.fillStyle = "#4a4740";
  context.fillRect(x - 4, y - 3, 3, 4);
  context.fillRect(x + 2, y - 3, 3, 4);
  context.fillStyle = "#e8b990";
  context.fillRect(x - 4, y - 19, 9, 8);
  const feature =
    index === 8
      ? { hairStyle: 1, hairColor: [62, 47, 40], facialHair: 0 }
      : AVATAR_FEATURES[index % AVATAR_FEATURES.length];
  drawFallbackHair(context, x, y, feature.hairStyle, feature.hairColor);
  context.fillStyle = "#26312e";
  context.fillRect(x - 2, y - 16, 1, 1);
  context.fillRect(x + 2, y - 16, 1, 1);
  drawFallbackBeard(context, x, y, feature.facialHair, feature.hairColor);

  if (style === "A") {
    context.fillStyle = "#f7eed2";
    context.fillRect(x - 2, y - 9, 5, 2);
    return;
  }

  if (style === "C") {
    if (index === 0) {
      context.fillStyle = "#5e8b4e";
      context.fillRect(x - 2, y - 11, 5, 8);
      context.fillStyle = "#548f9a";
      context.fillRect(x + 6, y - 5, 3, 5);
    } else if (index === 1) {
      context.fillStyle = "#3d7789";
      context.fillRect(x - 4, y - 11, 9, 4);
      context.strokeStyle = "#705036";
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(x + 6, y - 1);
      context.lineTo(x + 7, y - 24);
      context.stroke();
    } else if (index === 2) {
      context.fillStyle = "#ebdcb8";
      context.fillRect(x - 4, y - 11, 9, 8);
      context.fillStyle = "#cd9751";
      context.fillRect(x + 6, y - 6, 3, 4);
    } else if (index === 3) {
      context.fillStyle = "#83583b";
      context.fillRect(x - 8, y - 11, 4, 8);
      context.strokeStyle = "#745236";
      context.beginPath();
      context.moveTo(x + 6, y - 1);
      context.lineTo(x + 6, y - 17);
      context.stroke();
    } else if (index === 4) {
      context.fillStyle = "#7a527e";
      context.fillRect(x - 5, y - 12, 11, 11);
      context.fillStyle = "#e9d8b8";
      context.fillRect(x - 1, y - 11, 2, 9);
    } else if (index === 5) {
      context.fillStyle = "#f3eee0";
      context.fillRect(x - 2, y - 11, 5, 9);
    } else if (index === 6) {
      context.fillStyle = "#525166";
      context.fillRect(x - 4, y - 11, 9, 4);
      context.fillStyle = "#b5713f";
      context.fillRect(x - 9, y - 7, 5, 6);
      context.fillStyle = "#735137";
      context.fillRect(x - 6, y - 4, 2, 10);
    } else if (index === 7) {
      context.fillStyle = "#da96a6";
      context.fillRect(x - 2, y - 11, 5, 8);
      context.fillStyle = "#9c6d44";
      context.fillRect(x + 6, y - 6, 4, 5);
    } else {
      context.fillStyle = "#83583b";
      context.fillRect(x - 8, y - 11, 4, 9);
      context.fillStyle = "#f5de7a";
      context.fillRect(x - 4, y - 11, 9, 2);
    }
  }
  drawFallbackHeadwear(context, x, y, index);
}

function drawFallbackHair(context, x, y, style, color) {
  context.fillStyle = `rgb(${color.join(",")})`;
  if (style === 0) {
    context.fillRect(x - 5, y - 23, 11, 4);
    context.fillRect(x - 6, y - 19, 3, 10);
    context.fillRect(x + 4, y - 19, 3, 10);
  } else if (style === 1) {
    context.fillRect(x - 5, y - 22, 11, 3);
    context.fillRect(x - 6, y - 19, 3, 5);
    context.fillRect(x + 4, y - 19, 3, 5);
    context.fillRect(x - 4, y - 20, 7, 3);
  } else if (style === 2) {
    context.fillRect(x - 5, y - 22, 11, 3);
    context.fillRect(x - 6, y - 19, 3, 5);
    context.fillRect(x + 4, y - 19, 3, 5);
    context.fillRect(x - 3, y - 29, 7, 7);
  } else if (style === 3) {
    context.fillRect(x - 6, y - 24, 13, 5);
    context.fillRect(x - 7, y - 20, 4, 7);
    context.fillRect(x + 4, y - 20, 4, 7);
    context.fillRect(x - 4, y - 27, 4, 4);
    context.fillRect(x + 1, y - 27, 4, 4);
  } else if (style === 4) {
    context.fillRect(x - 5, y - 22, 11, 3);
    context.fillRect(x - 9, y - 20, 4, 11);
    context.fillRect(x - 6, y - 19, 2, 5);
  } else if (style === 5) {
    context.fillRect(x - 4, y - 21, 9, 2);
    context.fillRect(x - 5, y - 19, 2, 4);
    context.fillRect(x + 4, y - 19, 2, 4);
  } else if (style === 6) {
    context.fillRect(x - 5, y - 23, 11, 4);
    context.fillRect(x - 6, y - 19, 3, 14);
    context.fillRect(x + 4, y - 19, 3, 14);
  } else {
    context.fillRect(x - 5, y - 23, 11, 4);
    context.fillRect(x - 7, y - 21, 3, 7);
    context.fillRect(x + 5, y - 21, 3, 7);
    context.fillRect(x - 3, y - 25, 3, 3);
    context.fillRect(x + 1, y - 25, 3, 3);
  }
}

function drawFallbackBeard(context, x, y, kind, color) {
  if (kind === 0) return;
  context.fillStyle =
    kind === 1 ? "rgba(83, 67, 58, 0.72)" : `rgb(${color.join(",")})`;
  if (kind === 1) {
    context.fillRect(x - 3, y - 13, 7, 2);
  } else if (kind === 2) {
    context.fillRect(x - 2, y - 14, 5, 2);
    context.fillRect(x - 1, y - 12, 2, 2);
  } else if (kind === 3) {
    context.fillRect(x - 4, y - 15, 9, 3);
    context.fillRect(x - 3, y - 12, 7, 3);
    context.fillRect(x - 4, y - 18, 1, 5);
    context.fillRect(x + 4, y - 18, 1, 5);
  } else if (kind === 4) {
    context.fillRect(x - 2, y - 14, 5, 2);
    context.fillRect(x - 1, y - 12, 3, 3);
  } else if (kind === 5) {
    context.fillRect(x - 4, y - 15, 9, 4);
    context.fillRect(x - 3, y - 11, 7, 3);
    context.fillRect(x - 4, y - 18, 1, 5);
    context.fillRect(x + 4, y - 18, 1, 5);
  } else {
    context.fillRect(x - 4, y - 14, 9, 2);
    context.fillRect(x - 4, y - 13, 2, 3);
    context.fillRect(x + 3, y - 13, 2, 3);
  }
}

function drawFallbackHeadwear(context, x, y, kind) {
  if (kind === 0) {
    context.fillStyle = "#eacc71";
    context.fillRect(x - 8, y - 22, 17, 3);
    context.fillRect(x - 4, y - 26, 9, 5);
    context.fillStyle = "#a2673f";
    context.fillRect(x - 4, y - 23, 9, 2);
  } else if (kind === 1) {
    context.fillStyle = "#f7ebe7";
    context.fillRect(x - 4, y - 29, 3, 8);
    context.fillRect(x + 2, y - 29, 3, 8);
    context.fillStyle = "#ee98b1";
    context.fillRect(x - 3, y - 28, 1, 6);
    context.fillRect(x + 3, y - 28, 1, 6);
  } else if (kind === 2) {
    context.fillStyle = "#f29ab0";
    context.fillRect(x - 3, y - 25, 2, 4);
    context.fillRect(x + 2, y - 25, 2, 4);
    context.fillRect(x - 1, y - 24, 3, 3);
    context.fillStyle = "#f4d45d";
    context.fillRect(x, y - 24, 1, 1);
  } else if (kind === 3) {
    context.strokeStyle = "#35454f";
    context.lineWidth = 2;
    context.beginPath();
    context.arc(x, y - 18, 7, Math.PI, 0);
    context.stroke();
    context.fillStyle = "#35454f";
    context.fillRect(x - 8, y - 19, 3, 6);
    context.fillRect(x + 6, y - 19, 3, 6);
  } else if (kind === 4 || kind === 8) {
    context.fillStyle = kind === 8 ? "#e2be55" : "#437297";
    context.fillRect(x - 5, y - 25, 11, 4);
    context.fillRect(x - 3, y - 27, 7, 3);
    context.fillRect(x - 5, y - 21, 11, 2);
    if (kind === 8) {
      context.fillStyle = "#775038";
      context.fillRect(x + 7, y - 30, 1, 12);
      context.fillStyle = "#f5d864";
      context.fillRect(x + 8, y - 30, 5, 3);
    }
  } else if (kind === 5) {
    context.fillStyle = "#e880a7";
    context.fillRect(x - 6, y - 26, 5, 4);
    context.fillRect(x + 2, y - 26, 5, 4);
    context.fillStyle = "#f4d985";
    context.fillRect(x - 1, y - 25, 3, 3);
  } else if (kind === 6) {
    context.fillStyle = "#5da1a5";
    context.fillRect(x - 8, y - 22, 17, 3);
    context.fillRect(x - 4, y - 27, 9, 5);
    context.fillRect(x - 3, y - 28, 7, 2);
    context.fillStyle = "#448491";
    context.fillRect(x - 4, y - 23, 9, 2);
  } else if (kind === 7) {
    context.fillStyle = "#45854c";
    context.fillRect(x, y - 27, 2, 7);
    context.fillStyle = "#70ae64";
    context.fillRect(x - 4, y - 28, 4, 3);
    context.fillRect(x + 2, y - 28, 4, 3);
  }
}

function drawWorldOverlays(
  context,
  layout,
  camera,
  player,
  bots,
  grid,
  offsetX,
  offsetY,
  showNav,
) {
  const width = context.canvas.width / PIXEL_SCALE;
  const height = context.canvas.height / PIXEL_SCALE;
  const project = (x, y, z = 0) => ({
    x: width / 2 + (x - camera.x) + offsetX,
    y: height / 2 + (y - camera.y) * CAMERA_SQUASH - z + offsetY,
  });

  if (showNav) {
    for (let row = 0; row < grid.rows; row += 1) {
      for (let col = 0; col < grid.cols; col += 1) {
        const point = project(col * NAV_CELL, row * NAV_CELL);
        if (point.x < -NAV_CELL || point.x > width + NAV_CELL || point.y < -NAV_CELL || point.y > height + NAV_CELL) {
          continue;
        }
        const walkable = grid.walkable[row * grid.cols + col] === 1;
        context.fillStyle = walkable
          ? "rgba(91, 195, 124, 0.18)"
          : "rgba(235, 93, 82, 0.26)";
        context.fillRect(
          Math.round(point.x),
          Math.round(point.y),
          NAV_CELL - 1,
          Math.max(1, Math.round(NAV_CELL * CAMERA_SQUASH) - 1),
        );
      }
    }
  }

  if (player.path) {
    context.save();
    context.strokeStyle = "#fff0a5";
    context.fillStyle = "#fff0a5";
    context.lineWidth = 1.2;
    context.setLineDash([3, 3]);
    context.beginPath();
    const start = project(player.x, player.y);
    context.moveTo(start.x, start.y);
    for (let index = player.pathIndex; index < player.path.length; index += 1) {
      const point = project(player.path[index].x, player.path[index].y);
      context.lineTo(point.x, point.y);
    }
    context.stroke();
    context.setLineDash([]);
    if (player.target) {
      const target = project(player.target.x, player.target.y);
      context.beginPath();
      context.arc(target.x, target.y, 4, 0, Math.PI * 2);
      context.stroke();
    }
    context.restore();
  }

  for (const bot of bots) {
    const point = project(bot.x, bot.y, 31);
    if (bot.bubble) drawSpeechBubble(context, point.x, point.y - 8, bot.bubble);
    drawName(context, point.x, point.y - 1, bot.name, false);
  }
  const playerPoint = project(player.x, player.y, 31);
  drawName(context, playerPoint.x, playerPoint.y - 1, "你", true);
}

function drawName(context, x, y, name, isPlayer) {
  context.font = '700 5px "Cascadia Mono", Consolas, monospace';
  context.textAlign = "center";
  context.textBaseline = "bottom";
  context.lineWidth = 1.25;
  context.strokeStyle = "rgba(13, 21, 18, 0.88)";
  context.strokeText(name, Math.round(x), Math.round(y));
  context.fillStyle = isPlayer ? "#fff1a8" : "#f8f2df";
  context.fillText(name, Math.round(x), Math.round(y));
}

function drawSpeechBubble(context, x, y, text) {
  context.font = '700 5px "Cascadia Mono", Consolas, monospace';
  const width = Math.max(22, context.measureText(text).width + 7);
  const left = Math.round(x - width / 2);
  const top = Math.round(y - 8);
  context.fillStyle = "rgba(19, 28, 24, 0.34)";
  context.fillRect(left + 1, top + 2, width, 8);
  context.fillStyle = "#fff4cf";
  context.fillRect(left, top, width, 8);
  context.beginPath();
  context.moveTo(Math.round(x - 2), top + 8);
  context.lineTo(Math.round(x), top + 11);
  context.lineTo(Math.round(x + 3), top + 8);
  context.closePath();
  context.fill();
  context.fillStyle = "#27332f";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, Math.round(x), top + 4);
}

function showToast(message) {
  clearTimeout(toastTimer);
  toastElement.textContent = message;
  toastElement.classList.add("is-visible");
  toastTimer = window.setTimeout(() => toastElement.classList.remove("is-visible"), 2000);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

const initialUrl = new URL(location.href);
if (!initialUrl.searchParams.has("variant")) {
  initialUrl.searchParams.set("variant", currentVariant);
  history.replaceState(null, "", initialUrl);
}
variantLabel.textContent = AVATAR_STYLES[currentVariant].label;
mountCurrentLayout();
