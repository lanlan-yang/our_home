// PROTOTYPE: Three structurally different town views and control models,
// switchable with ?variant=A|B|C. Throwaway from day one; no persistence.
import { createVolume, packRgba } from "ply2d";
import { createScene } from "ply2d/scene";
import "./style.css";

const PIXEL_SCALE = 3;
const LOGICAL_HEIGHT = 280;
const WORLD = { w: 960, h: 640 };

const ROADS = [
  { x: 480, y: 320, w: 76, h: 640 },
  { x: 480, y: 320, w: 960, h: 66 },
  { x: 480, y: 106, w: 860, h: 36 },
  { x: 480, y: 536, w: 860, h: 42 },
  { x: 106, y: 322, w: 38, h: 530 },
  { x: 850, y: 322, w: 38, h: 530 },
];

const POND = { x: 512, y: 414, r: 39 };

const HOUSES = [
  { x: 132, y: 106, wall: [215, 184, 137], roof: [153, 78, 67] },
  { x: 304, y: 108, wall: [208, 196, 158], roof: [78, 119, 109] },
  { x: 654, y: 105, wall: [216, 173, 139], roof: [113, 87, 128] },
  { x: 826, y: 110, wall: [190, 202, 157], roof: [150, 91, 58] },
  { x: 136, y: 312, wall: [207, 177, 146], roof: [74, 102, 137] },
  { x: 824, y: 312, wall: [215, 194, 145], roof: [131, 78, 68] },
  { x: 174, y: 544, wall: [198, 197, 159], roof: [89, 116, 83] },
  { x: 354, y: 548, wall: [218, 185, 151], roof: [131, 91, 116] },
  { x: 616, y: 548, wall: [195, 192, 152], roof: [101, 108, 142] },
  { x: 802, y: 546, wall: [217, 180, 139], roof: [143, 78, 61] },
];

const TREES = [
  [48, 78],
  [232, 70],
  [394, 76],
  [564, 76],
  [738, 74],
  [910, 92],
  [58, 228],
  [76, 422],
  [244, 402],
  [284, 238],
  [704, 236],
  [742, 392],
  [910, 442],
  [272, 602],
  [490, 598],
  [704, 606],
  [916, 600],
].map(([x, y]) => ({ x, y }));

const BOT_SPECS = [
  { name: "小满", color: [240, 121, 92], x: 438, y: 278 },
  { name: "阿岚", color: [82, 153, 191], x: 520, y: 266 },
  { name: "木木", color: [221, 173, 75], x: 374, y: 340 },
  { name: "团子", color: [185, 120, 191], x: 588, y: 330 },
  { name: "山茶", color: [112, 171, 104], x: 436, y: 362 },
  { name: "十七", color: [217, 134, 78], x: 692, y: 318 },
  { name: "可乐", color: [105, 184, 176], x: 248, y: 328 },
  { name: "阿鲤", color: [206, 91, 127], x: 716, y: 508 },
];

const VARIANTS = {
  A: {
    label: "A · 固定斜俯视",
    kicker: "A · 固定斜俯视",
    title: "整座小镇像一张桌面模型",
    copy: "相机不动，一眼看见全貌和所有朋友。用点击/触摸目的地测试“指哪走哪”；键盘仍可用 WASD。",
    controls: ["WASD / 方向键", "点击或触摸目的地", "固定相机"],
    camera: "固定全图",
    input: "键盘 / 点击",
  },
  B: {
    label: "B · 跟随俯视",
    kicker: "B · 跟随俯视",
    title: "镜头贴着人物，街道持续展开",
    copy: "更像传统俯视小镇：相机平滑跟随，地图可以更大。左侧摇杆同时支持触摸和鼠标拖动，键盘用 WASD。",
    controls: ["WASD / 方向键", "屏幕摇杆", "相机跟随"],
    camera: "平滑跟随",
    input: "键盘 / 摇杆",
  },
  C: {
    label: "C · Ply2D 2.5D",
    kicker: "C · Ply2D Sprite Stack",
    title: "有厚度的小屋与化身，低分辨率像素画面",
    copy: "直接使用 ply2d 场景、深度排序和轮廓。相机跟随，左侧摇杆或 WASD 移动；这里同时暴露 CPU 渲染和拾取边界。",
    controls: ["WASD / 方向键", "屏幕摇杆", "ply2d 场景"],
    camera: "2.5D 跟随",
    input: "键盘 / 摇杆",
  },
};

const app = document.querySelector("#app");
const canvas = document.querySelector("#scene");
const ctx = canvas.getContext("2d", { alpha: false });
const joystickElement = document.querySelector("#joystick");
const joystickThumb = document.querySelector("#joystick-thumb");
const joystickRing = joystickElement.querySelector(".joystick-ring");

const variantLabel = document.querySelector("#variant-label");
const variantKicker = document.querySelector("#variant-kicker");
const variantTitle = document.querySelector("#variant-title");
const variantCopy = document.querySelector("#variant-copy");
const variantControls = document.querySelector("#variant-controls");
const metricFps = document.querySelector("#metric-fps");
const metricViewport = document.querySelector("#metric-viewport");
const metricLogical = document.querySelector("#metric-logical");
const metricEntities = document.querySelector("#metric-entities");
const metricCamera = document.querySelector("#metric-camera");
const metricInput = document.querySelector("#metric-input");

const order = ["A", "B", "C"];
let currentVariant = normalizeVariant(new URLSearchParams(location.search).get("variant"));
let variantCleanup = null;
let resizeFrame = 0;
let viewport = { cssW: 1, cssH: 1, w: 140, h: LOGICAL_HEIGHT };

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
  variantLabel.textContent = VARIANTS[currentVariant].label;
  mountCurrentVariant();
}

function cycleVariant(step) {
  const index = order.indexOf(currentVariant);
  setVariant(order[(index + step + order.length) % order.length]);
}

document.querySelector("#prev-variant").addEventListener("click", () => cycleVariant(-1));
document.querySelector("#next-variant").addEventListener("click", () => cycleVariant(1));

window.addEventListener("keydown", (event) => {
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    target.matches("input, textarea, select, [contenteditable]")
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
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => mountCurrentVariant());
});

function resizePrimaryCanvas() {
  const rect = app.getBoundingClientRect();
  const cssW = Math.max(1, rect.width);
  const cssH = Math.max(1, rect.height);
  const w = Math.max(140, Math.round((LOGICAL_HEIGHT * cssW) / cssH));
  const h = LOGICAL_HEIGHT;
  viewport = { cssW, cssH, w, h };
  canvas.width = w * PIXEL_SCALE;
  canvas.height = h * PIXEL_SCALE;
  ctx.imageSmoothingEnabled = false;
  ctx.setTransform(PIXEL_SCALE, 0, 0, PIXEL_SCALE, 0, 0);
  metricViewport.textContent = `${Math.round(cssW)}×${Math.round(cssH)}`;
  metricLogical.textContent = `${w}×${h} @${PIXEL_SCALE}×`;
}

function mountCurrentVariant() {
  variantCleanup?.();
  variantCleanup = null;
  resizePrimaryCanvas();
  const meta = VARIANTS[currentVariant];
  variantKicker.textContent = meta.kicker;
  variantTitle.textContent = meta.title;
  variantCopy.textContent = meta.copy;
  variantControls.replaceChildren(
    ...meta.controls.map((label) => {
      const item = document.createElement("b");
      item.textContent = label;
      return item;
    }),
  );
  metricCamera.textContent = meta.camera;
  metricInput.textContent = meta.input;
  metricFps.textContent = "--";

  if (currentVariant === "A") {
    variantCleanup = mountFixedDiorama(viewport);
  } else if (currentVariant === "B") {
    variantCleanup = mountTopDownFollow(viewport);
  } else {
    variantCleanup = mountPly2dFollow(viewport);
  }
}

function createKeyboard() {
  const controller = new AbortController();
  const keys = new Set();
  window.addEventListener(
    "keydown",
    (event) => {
      if (isTypingTarget(event.target)) return;
      if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) {
        keys.add(event.code);
        if (event.code.startsWith("Arrow")) event.preventDefault();
      }
    },
    { signal: controller.signal },
  );
  window.addEventListener(
    "keyup",
    (event) => keys.delete(event.code),
    { signal: controller.signal },
  );
  window.addEventListener(
    "blur",
    () => keys.clear(),
    { signal: controller.signal },
  );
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

function createJoystick(showJoystick) {
  const controller = new AbortController();
  let pointerId = null;
  let vector = { x: 0, y: 0 };
  joystickElement.classList.toggle("is-visible", showJoystick);
  joystickThumb.style.transform = "translate(-50%, -50%)";

  const update = (event) => {
    if (event.pointerId !== pointerId) return;
    const rect = joystickRing.getBoundingClientRect();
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
    joystickThumb.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    vector = { x: dx / max, y: dy / max };
  };

  const release = (event) => {
    if (pointerId !== null && event.pointerId !== pointerId) return;
    pointerId = null;
    vector = { x: 0, y: 0 };
    joystickThumb.style.transform = "translate(-50%, -50%)";
  };

  joystickRing.addEventListener(
    "pointerdown",
    (event) => {
      pointerId = event.pointerId;
      joystickRing.setPointerCapture(event.pointerId);
      update(event);
      event.preventDefault();
    },
    { signal: controller.signal },
  );
  joystickRing.addEventListener("pointermove", update, { signal: controller.signal });
  joystickRing.addEventListener("pointerup", release, { signal: controller.signal });
  joystickRing.addEventListener("pointercancel", release, { signal: controller.signal });

  return {
    read() {
      return vector;
    },
    destroy() {
      controller.abort();
      joystickElement.classList.remove("is-visible");
      joystickThumb.style.transform = "translate(-50%, -50%)";
    },
  };
}

function isTypingTarget(target) {
  return (
    target instanceof HTMLElement &&
    target.matches("input, textarea, select, [contenteditable]")
  );
}

function createPlayer() {
  return {
    x: 424,
    y: 302,
    vx: 0,
    vy: 0,
    yaw: 0,
    target: null,
    bump: 0,
  };
}

function createBots() {
  return BOT_SPECS.map((spec, index) => ({
    ...spec,
    yaw: index % 2 === 0 ? 0.4 : -2.2,
    vx: 0,
    vy: 0,
    tx: spec.x + ((index % 3) - 1) * 50,
    ty: spec.y + ((index % 4) - 1.5) * 34,
    timer: 0.8 + index * 0.21,
    seed: 1709 + index * 97,
    bubble: index === 0 ? "今晚都在呀" : "",
  }));
}

function updateBots(bots, dt) {
  for (const bot of bots) {
    bot.timer -= dt;
    const dx = bot.tx - bot.x;
    const dy = bot.ty - bot.y;
    const distance = Math.hypot(dx, dy);
    if (bot.timer <= 0 || distance < 8) {
      chooseBotTarget(bot);
    }

    const length = Math.max(0.001, Math.hypot(bot.tx - bot.x, bot.ty - bot.y));
    const speed = 25 + (bot.seed % 15);
    const nx = ((bot.tx - bot.x) / length) * speed;
    const ny = ((bot.ty - bot.y) / length) * speed;
    bot.vx += (nx - bot.vx) * Math.min(1, dt * 5);
    bot.vy += (ny - bot.vy) * Math.min(1, dt * 5);
    const moved = moveWithCollision(bot, bot.vx * dt, bot.vy * dt, 7);
    if (!moved) {
      chooseBotTarget(bot);
    }
    if (Math.hypot(bot.vx, bot.vy) > 2) {
      bot.yaw = Math.atan2(bot.vy, bot.vx);
    }
  }
}

function chooseBotTarget(bot) {
  for (let attempt = 0; attempt < 16; attempt += 1) {
    bot.seed = (bot.seed * 1664525 + 1013904223) >>> 0;
    const rx = (bot.seed % 1000) / 1000;
    bot.seed = (bot.seed * 1664525 + 1013904223) >>> 0;
    const ry = (bot.seed % 1000) / 1000;
    const x = 70 + rx * (WORLD.w - 140);
    const y = 70 + ry * (WORLD.h - 140);
    if (!isBlocked(x, y, 10)) {
      bot.tx = x;
      bot.ty = y;
      bot.timer = 3.5 + rx * 4.5;
      return;
    }
  }
  bot.tx = 480;
  bot.ty = 270;
  bot.timer = 2.5;
}

function updatePlayer(player, dt, keyboard, joystick, allowClickTarget = true) {
  const keyVector = keyboard.read();
  const stickVector = joystick.read();
  const stickLength = Math.hypot(stickVector.x, stickVector.y);
  let ix = 0;
  let iy = 0;
  let hasDirectInput = false;

  if (stickLength > 0.12) {
    ix = stickVector.x;
    iy = stickVector.y;
    hasDirectInput = true;
  } else if (Math.hypot(keyVector.x, keyVector.y) > 0.05) {
    ix = keyVector.x;
    iy = keyVector.y;
    hasDirectInput = true;
  }

  if (hasDirectInput) {
    player.target = null;
  } else if (allowClickTarget && player.target) {
    const dx = player.target.x - player.x;
    const dy = player.target.y - player.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 5) {
      player.target = null;
    } else {
      ix = dx / distance;
      iy = dy / distance;
    }
  }

  const desiredSpeed = player.target ? 72 : 94;
  const desiredVx = ix * desiredSpeed;
  const desiredVy = iy * desiredSpeed;
  const response = Math.min(1, dt * 11);
  player.vx += (desiredVx - player.vx) * response;
  player.vy += (desiredVy - player.vy) * response;

  if (Math.hypot(player.vx, player.vy) > 2) {
    player.yaw = Math.atan2(player.vy, player.vx);
  }

  const moved = moveWithCollision(player, player.vx * dt, player.vy * dt, 7);
  if (!moved && player.target) {
    player.target = null;
  }
  player.bump = Math.max(0, player.bump - dt);
}

function moveWithCollision(entity, dx, dy, radius) {
  let moved = false;
  if (!isBlocked(entity.x + dx, entity.y, radius)) {
    entity.x += dx;
    moved = true;
  } else {
    entity.vx = 0;
    entity.bump = 0.18;
  }
  if (!isBlocked(entity.x, entity.y + dy, radius)) {
    entity.y += dy;
    moved = true;
  } else {
    entity.vy = 0;
    entity.bump = 0.18;
  }
  return moved;
}

function isBlocked(x, y, radius = 7) {
  if (x < radius + 12 || y < radius + 12 || x > WORLD.w - radius - 12 || y > WORLD.h - radius - 12) {
    return true;
  }
  for (const house of HOUSES) {
    if (
      Math.abs(x - house.x) < 31 + radius &&
      Math.abs(y - house.y) < 21 + radius
    ) {
      return true;
    }
  }
  if (Math.hypot(x - POND.x, y - POND.y) < POND.r + radius) {
    return true;
  }
  for (const tree of TREES) {
    if (Math.hypot(x - tree.x, y - tree.y) < 9 + radius) {
      return true;
    }
  }
  return false;
}

function startLoop(update, draw) {
  let previous = performance.now();
  let reportAt = previous;
  let frames = 0;
  let frameHandle = 0;
  let stopped = false;

  const tick = (now) => {
    if (stopped) return;
    const dt = Math.min(0.05, Math.max(0, (now - previous) / 1000));
    previous = now;
    update(dt, now);
    draw(now);
    frames += 1;
    if (now - reportAt >= 500) {
      const fps = Math.round((frames * 1000) / (now - reportAt));
      metricFps.textContent = `${fps}`;
      frames = 0;
      reportAt = now;
    }
    frameHandle = requestAnimationFrame(tick);
  };
  frameHandle = requestAnimationFrame(tick);
  return () => {
    stopped = true;
    cancelAnimationFrame(frameHandle);
  };
}

function mountFixedDiorama(viewport) {
  const { w: W, h: H } = viewport;
  const keyboard = createKeyboard();
  const joystick = createJoystick(false);
  const player = createPlayer();
  const bots = createBots();
  const geometry = fixedGeometry(W, H);
  const pointerController = new AbortController();

  const setDestination = (event) => {
    const rect = canvas.getBoundingClientRect();
    const lx = ((event.clientX - rect.left) / rect.width) * W;
    const ly = ((event.clientY - rect.top) / rect.height) * H;
    const worldX = (lx - geometry.ox) / geometry.s;
    const worldY = (ly - geometry.oy) / (geometry.s * geometry.squash);
    if (
      worldX < 12 ||
      worldY < 12 ||
      worldX > WORLD.w - 12 ||
      worldY > WORLD.h - 12 ||
      isBlocked(worldX, worldY, 7)
    ) {
      return;
    }
    player.target = { x: worldX, y: worldY };
  };

  canvas.addEventListener("pointerdown", setDestination, {
    signal: pointerController.signal,
  });
  metricEntities.textContent = String(HOUSES.length + TREES.length + bots.length + 1);

  const stop = startLoop(
    (dt) => {
      updatePlayer(player, dt, keyboard, joystick, true);
      updateBots(bots, dt);
    },
    () => {
      ctx.setTransform(PIXEL_SCALE, 0, 0, PIXEL_SCALE, 0, 0);
      ctx.imageSmoothingEnabled = false;
      drawFixedDiorama(ctx, W, H, geometry, player, bots);
    },
  );

  return () => {
    stop();
    pointerController.abort();
    keyboard.destroy();
    joystick.destroy();
  };
}

function fixedGeometry(W, H) {
  const squash = 0.68;
  const s = Math.min(
    (W - 18) / WORLD.w,
    (H - 38) / (WORLD.h * squash),
  );
  const ox = (W - WORLD.w * s) * 0.5;
  const oy = 18 + Math.max(0, (H - 30 - WORLD.h * s * squash) * 0.5);
  return { s, ox, oy, squash };
}

function fixedProject(x, y, geometry) {
  return {
    x: geometry.ox + x * geometry.s,
    y: geometry.oy + y * geometry.s * geometry.squash,
  };
}

function drawFixedDiorama(context, W, H, geometry, player, bots) {
  const { s, ox, oy, squash } = geometry;
  context.fillStyle = "#486b49";
  context.fillRect(0, 0, W, H);
  context.fillStyle = "#38553d";
  context.fillRect(0, 0, W, 14);
  context.fillRect(0, H - 14, W, 14);

  const worldLeft = ox;
  const worldTop = oy;
  const worldWidth = WORLD.w * s;
  const worldHeight = WORLD.h * s * squash;
  context.fillStyle = "#78905d";
  context.fillRect(worldLeft, worldTop, worldWidth, worldHeight);

  for (let gy = 0; gy < 10; gy += 1) {
    for (let gx = 0; gx < 15; gx += 1) {
      if ((gx + gy) % 3 === 0) {
        context.fillStyle = "rgba(34, 73, 47, 0.12)";
        context.fillRect(
          Math.round(worldLeft + (gx * WORLD.w * 0.067) * s),
          Math.round(worldTop + (gy * WORLD.h * 0.1) * s * squash),
          Math.ceil(17 * s),
          Math.ceil(10 * s),
        );
      }
    }
  }

  for (const road of ROADS) drawFixedWorldRect(context, road, "#d3c69e", geometry);
  drawFixedWorldRect(context, { x: 480, y: 320, w: 72, h: 58 }, "#bcc09c", geometry);

  const pond = fixedProject(POND.x, POND.y, geometry);
  context.fillStyle = "#7eb4b5";
  context.beginPath();
  context.ellipse(pond.x, pond.y, POND.r * s, POND.r * s * squash, 0, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = "#e5dbb8";
  context.lineWidth = 1;
  context.stroke();

  const entities = [
    ...HOUSES.map((value, index) => ({ kind: "house", y: value.y, value, index })),
    ...TREES.map((value, index) => ({ kind: "tree", y: value.y, value, index })),
    ...bots.map((value, index) => ({ kind: "bot", y: value.y, value, index })),
    { kind: "player", y: player.y, value: player, index: 0 },
  ].sort((a, b) => a.y - b.y);

  for (const item of entities) {
    if (item.kind === "house") drawFixedHouse(context, item.value, geometry, item.index);
    if (item.kind === "tree") drawFixedTree(context, item.value, geometry, item.index);
    if (item.kind === "bot") {
      const point = fixedProject(item.value.x, item.value.y, geometry);
      drawAvatar(context, point.x, point.y, item.value.color, false, item.value.bump > 0);
      if (W > 255) drawName(context, point.x, point.y - 17, item.value.name, false);
      if (item.value.bubble && W > 310) {
        drawSpeechBubble(context, point.x, point.y - 25, item.value.bubble);
      }
    }
    if (item.kind === "player") {
      const point = fixedProject(player.x, player.y, geometry);
      drawAvatar(context, point.x, point.y, [246, 210, 99], true, player.bump > 0);
      if (W > 240) drawName(context, point.x, point.y - 17, "你", true);
      if (player.target) {
        const destination = fixedProject(player.target.x, player.target.y, geometry);
        context.strokeStyle = "#fff4b0";
        context.lineWidth = 1;
        context.beginPath();
        context.arc(destination.x, destination.y, 3, 0, Math.PI * 2);
        context.stroke();
      }
    }
  }
}

function drawFixedWorldRect(context, rect, color, geometry) {
  context.fillStyle = color;
  context.fillRect(
    Math.round(geometry.ox + (rect.x - rect.w * 0.5) * geometry.s),
    Math.round(geometry.oy + (rect.y - rect.h * 0.5) * geometry.s * geometry.squash),
    Math.max(1, Math.round(rect.w * geometry.s)),
    Math.max(1, Math.round(rect.h * geometry.s * geometry.squash)),
  );
}

function drawFixedHouse(context, house, geometry, index) {
  const point = fixedProject(house.x, house.y, geometry);
  const s = geometry.s;
  const wallW = Math.max(11, 30 * s);
  const wallH = Math.max(7, 12 * s);
  const roofH = Math.max(5, 9 * s);
  const wall = `rgb(${house.wall.join(",")})`;
  const roof = `rgb(${house.roof.join(",")})`;
  context.fillStyle = "rgba(20, 31, 25, 0.3)";
  context.beginPath();
  context.ellipse(point.x + 2, point.y + 1, wallW * 0.65, wallH * 0.5, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = wall;
  context.fillRect(Math.round(point.x - wallW / 2), Math.round(point.y - wallH), Math.ceil(wallW), Math.ceil(wallH));
  context.fillStyle = roof;
  context.beginPath();
  context.moveTo(Math.round(point.x - wallW * 0.6), Math.round(point.y - wallH));
  context.lineTo(Math.round(point.x - wallW * 0.42), Math.round(point.y - wallH - roofH));
  context.lineTo(Math.round(point.x + wallW * 0.42), Math.round(point.y - wallH - roofH));
  context.lineTo(Math.round(point.x + wallW * 0.6), Math.round(point.y - wallH));
  context.closePath();
  context.fill();
  context.fillStyle = index % 2 === 0 ? "#5e493d" : "#455e61";
  context.fillRect(Math.round(point.x - 2), Math.round(point.y - wallH * 0.62), 4, Math.max(3, Math.round(wallH * 0.62)));
}

function drawFixedTree(context, tree, geometry, index) {
  const point = fixedProject(tree.x, tree.y, geometry);
  const s = geometry.s;
  const trunkH = Math.max(3, 7 * s);
  const crown = Math.max(4, 10 * s);
  context.fillStyle = "#624b35";
  context.fillRect(Math.round(point.x - 1), Math.round(point.y - trunkH), 2, Math.ceil(trunkH));
  context.fillStyle = index % 2 === 0 ? "#2c6745" : "#3d764a";
  context.beginPath();
  context.arc(point.x, point.y - trunkH - crown * 0.35, crown * 0.62, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "rgba(180, 211, 126, 0.35)";
  context.beginPath();
  context.arc(point.x - crown * 0.18, point.y - trunkH - crown * 0.6, crown * 0.25, 0, Math.PI * 2);
  context.fill();
}

function mountTopDownFollow(viewport) {
  const { w: W, h: H } = viewport;
  const keyboard = createKeyboard();
  const joystick = createJoystick(true);
  const player = createPlayer();
  const bots = createBots();
  const camera = { x: player.x, y: player.y };
  metricEntities.textContent = String(HOUSES.length + TREES.length + bots.length + 1);

  const stop = startLoop(
    (dt) => {
      updatePlayer(player, dt, keyboard, joystick, false);
      updateBots(bots, dt);
      const follow = Math.min(1, dt * 5.5);
      camera.x += (player.x - camera.x) * follow;
      camera.y += (player.y - camera.y) * follow;
      camera.x = clamp(camera.x, Math.min(WORLD.w / 2, W / 2), Math.max(WORLD.w / 2, WORLD.w - W / 2));
      camera.y = clamp(camera.y, Math.min(WORLD.h / 2, H / 2), Math.max(WORLD.h / 2, WORLD.h - H / 2));
    },
    () => {
      ctx.setTransform(PIXEL_SCALE, 0, 0, PIXEL_SCALE, 0, 0);
      ctx.imageSmoothingEnabled = false;
      drawTopDown(ctx, W, H, camera, player, bots);
    },
  );

  return () => {
    stop();
    keyboard.destroy();
    joystick.destroy();
  };
}

function drawTopDown(context, W, H, camera, player, bots) {
  const left = camera.x - W / 2;
  const top = camera.y - H / 2;
  context.fillStyle = "#6f8d59";
  context.fillRect(0, 0, W, H);

  const tile = 24;
  const startX = Math.floor(left / tile) * tile;
  const startY = Math.floor(top / tile) * tile;
  for (let y = startY; y < top + H + tile; y += tile) {
    for (let x = startX; x < left + W + tile; x += tile) {
      const tx = Math.floor(x / tile);
      const ty = Math.floor(y / tile);
      context.fillStyle = (tx + ty) % 2 === 0 ? "#789961" : "#73915c";
      context.fillRect(Math.round(x - left), Math.round(y - top), tile, tile);
      if ((tx * 7 + ty * 11) % 13 === 0) {
        context.fillStyle = "rgba(37, 82, 46, 0.18)";
        context.fillRect(Math.round(x - left + 4), Math.round(y - top + 5), 8, 3);
      }
    }
  }

  for (const road of ROADS) {
    context.fillStyle = "#d2c69f";
    context.fillRect(
      Math.round(road.x - road.w * 0.5 - left),
      Math.round(road.y - road.h * 0.5 - top),
      Math.round(road.w),
      Math.round(road.h),
    );
    context.fillStyle = "rgba(104, 94, 68, 0.38)";
    const horizontal = road.w > road.h;
    if (horizontal) {
      for (let x = Math.floor((left - road.w) / 14) * 14; x < left + W + 14; x += 14) {
        if (x > road.x - road.w / 2 && x < road.x + road.w / 2) {
          context.fillRect(Math.round(x - left), Math.round(road.y - top - 1), 7, 2);
        }
      }
    } else {
      for (let y = Math.floor((top - road.h) / 14) * 14; y < top + H + 14; y += 14) {
        if (y > road.y - road.h / 2 && y < road.y + road.h / 2) {
          context.fillRect(Math.round(road.x - left - 1), Math.round(y - top), 2, 7);
        }
      }
    }
  }

  context.fillStyle = "#70aeb3";
  context.beginPath();
  context.arc(POND.x - left, POND.y - top, POND.r, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = "#e7ddbb";
  context.lineWidth = 2;
  context.stroke();

  const visible = [
    ...HOUSES.map((value, index) => ({ kind: "house", y: value.y, value, index })),
    ...TREES.map((value, index) => ({ kind: "tree", y: value.y, value, index })),
    ...bots.map((value, index) => ({ kind: "bot", y: value.y, value, index })),
    { kind: "player", y: player.y, value: player, index: 0 },
  ]
    .filter((item) => valueInView(item.value, left, top, W, H, 50))
    .sort((a, b) => a.y - b.y);

  for (const item of visible) {
    const value = item.value;
    const px = value.x - left;
    const py = value.y - top;
    if (item.kind === "house") drawTopDownHouse(context, px, py, value);
    if (item.kind === "tree") drawTopDownTree(context, px, py, item.index);
    if (item.kind === "bot") {
      drawAvatar(context, px, py, value.color, false, value.bump > 0);
      drawName(context, px, py - 17, value.name, false);
      if (value.bubble) drawSpeechBubble(context, px, py - 25, value.bubble);
    }
    if (item.kind === "player") {
      drawAvatar(context, px, py, [246, 210, 99], true, player.bump > 0);
      drawName(context, px, py - 17, "你", true);
    }
  }

  drawMinimap(context, W, H, camera, player, bots);
}

function valueInView(value, left, top, W, H, margin) {
  return (
    value.x > left - margin &&
    value.x < left + W + margin &&
    value.y > top - margin &&
    value.y < top + H + margin
  );
}

function drawTopDownHouse(context, px, py, house) {
  const width = 31;
  const height = 21;
  context.fillStyle = "rgba(20, 30, 24, 0.28)";
  context.fillRect(Math.round(px - width / 2 + 3), Math.round(py - height + 4), width, height);
  context.fillStyle = `rgb(${house.wall.join(",")})`;
  context.fillRect(Math.round(px - width / 2), Math.round(py - height), width, height);
  context.fillStyle = `rgb(${house.roof.join(",")})`;
  context.beginPath();
  context.moveTo(Math.round(px - width / 2 - 3), Math.round(py - height));
  context.lineTo(Math.round(px), Math.round(py - height - 9));
  context.lineTo(Math.round(px + width / 2 + 3), Math.round(py - height));
  context.closePath();
  context.fill();
  context.fillStyle = "#4f4439";
  context.fillRect(Math.round(px - 2), Math.round(py - 7), 4, 7);
  context.fillStyle = "#f4d777";
  context.fillRect(Math.round(px + 7), Math.round(py - 14), 4, 4);
}

function drawTopDownTree(context, px, py, index) {
  context.fillStyle = "rgba(18, 30, 22, 0.25)";
  context.beginPath();
  context.ellipse(px + 2, py + 1, 7, 4, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#5e4732";
  context.fillRect(Math.round(px - 1), Math.round(py - 8), 3, 8);
  context.fillStyle = index % 2 === 0 ? "#2f6841" : "#3d7748";
  context.beginPath();
  context.arc(px, py - 11, 6.5, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "rgba(191, 220, 128, 0.35)";
  context.beginPath();
  context.arc(px - 2, py - 13, 2.2, 0, Math.PI * 2);
  context.fill();
}

function drawMinimap(context, W, H, camera, player, bots) {
  if (W < 185) return;
  const width = 54;
  const height = 38;
  const x = W - width - 7;
  const y = 7;
  context.fillStyle = "rgba(11, 18, 16, 0.78)";
  context.fillRect(x, y, width, height);
  context.strokeStyle = "rgba(255,255,255,.35)";
  context.lineWidth = 1;
  context.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
  const sx = width / WORLD.w;
  const sy = height / WORLD.h;
  context.fillStyle = "#d1c59f";
  context.fillRect(x + 480 * sx - 2, y + 14 * sy, 4, height - 28 * sy);
  context.fillRect(x + 24 * sx, y + 320 * sy - 2, width - 48 * sx, 4);
  context.fillStyle = "#d5cf72";
  for (const house of HOUSES) {
    context.fillRect(Math.round(x + house.x * sx - 1), Math.round(y + house.y * sy - 1), 3, 2);
  }
  context.fillStyle = "#f4e4a2";
  context.fillRect(Math.round(x + player.x * sx - 1), Math.round(y + player.y * sy - 1), 3, 3);
  context.fillStyle = "#df806b";
  for (const bot of bots) {
    context.fillRect(Math.round(x + bot.x * sx), Math.round(y + bot.y * sy), 2, 2);
  }
  context.strokeStyle = "rgba(255,255,255,.38)";
  context.strokeRect(
    Math.round(x + (camera.x - W / 2) * sx),
    Math.round(y + (camera.y - H / 2) * sy),
    Math.max(3, Math.round(W * sx)),
    Math.max(3, Math.round(H * sy)),
  );
}

function mountPly2dFollow(viewport) {
  const { w: W, h: H } = viewport;
  const keyboard = createKeyboard();
  const joystick = createJoystick(true);
  const player = createPlayer();
  const bots = createBots();

  const scene = createScene(W, H, {
    background: packRgba(104, 137, 86),
    squash: 0.68,
    lift: 1,
    outline: true,
    shadows: true,
    outlineOpts: {
      outlineCol: packRgba(23, 29, 28),
      creaseCol: packRgba(48, 55, 52),
      creaseDepth: 2.4,
    },
  });

  const minX = Math.min(WORLD.w / 2, W / 2);
  const maxX = Math.max(WORLD.w / 2, WORLD.w - W / 2);
  const halfWorldY = H / (2 * scene.camera.squash);
  const minY = Math.min(WORLD.h / 2, halfWorldY);
  const maxY = Math.max(WORLD.h / 2, WORLD.h - halfWorldY);
  scene.camera.bounds = { minX, maxX, minY, maxY };
  scene.camera.snap(player.x, player.y);

  const houseVolumes = HOUSES.map((house, index) =>
    createHouseVolume(house.wall, house.roof, index),
  );
  const treeVolumes = [
    createTreeVolume([45, 99, 62]),
    createTreeVolume([54, 111, 67]),
  ];
  const avatarVolumes = BOT_SPECS.map((spec) => createAvatarVolume(spec.color));
  const playerVolume = createAvatarVolume([246, 210, 99]);

  HOUSES.forEach((house, index) => {
    scene.add({
      id: `house-${index}`,
      volume: houseVolumes[index],
      x: house.x,
      y: house.y,
      z: 0,
      radius: 18,
      shadow: true,
    });
  });
  TREES.forEach((tree, index) => {
    scene.add({
      id: `tree-${index}`,
      volume: treeVolumes[index % treeVolumes.length],
      x: tree.x,
      y: tree.y,
      z: 0,
      radius: 8,
      shadow: true,
    });
  });
  const botEntities = bots.map((bot, index) => {
    const entity = scene.add({
      id: `bot-${index}`,
      volume: avatarVolumes[index],
      x: bot.x,
      y: bot.y,
      z: 0,
      radius: 5,
      shadow: true,
    });
    return { bot, entity };
  });
  const playerEntity = scene.add({
    id: "player",
    volume: playerVolume,
    x: player.x,
    y: player.y,
    z: 0,
    radius: 5,
    shadow: true,
  });

  const offscreen = document.createElement("canvas");
  offscreen.width = W;
  offscreen.height = H;
  const offscreenContext = offscreen.getContext("2d", { alpha: false });
  const image = offscreenContext.createImageData(W, H);
  const pixels = new Uint8ClampedArray(scene.stage.buf32.buffer);

  metricEntities.textContent = String(scene.list().length);

  const stop = startLoop(
    (dt) => {
      updatePlayer(player, dt, keyboard, joystick, false);
      updateBots(bots, dt);
      playerEntity.x = player.x;
      playerEntity.y = player.y;
      playerEntity.yaw = player.yaw + Math.PI * 0.5;
      for (const { bot, entity } of botEntities) {
        entity.x = bot.x;
        entity.y = bot.y;
        entity.yaw = bot.yaw + Math.PI * 0.5;
      }
      scene.camera.follow(player.x, player.y, dt);
    },
    () => {
      let q;
      q = scene.render({
        scale: PIXEL_SCALE,
        onBeforeEntities: (stage) => {
          paintPlyGround(stage, scene.camera);
        },
      });
      image.data.set(pixels);
      offscreenContext.putImageData(image, 0, 0);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = "#17201c";
      ctx.fillRect(0, 0, W * PIXEL_SCALE, H * PIXEL_SCALE);
      ctx.drawImage(
        offscreen,
        0,
        0,
        W,
        H,
        q.offsetX,
        q.offsetY,
        W * PIXEL_SCALE,
        H * PIXEL_SCALE,
      );
      ctx.setTransform(PIXEL_SCALE, 0, 0, PIXEL_SCALE, 0, 0);
      drawPlyLabels(W, H, q, scene, bots, player);
    },
  );

  return () => {
    stop();
    keyboard.destroy();
    joystick.destroy();
  };
}

function createHouseVolume(wall, roof, variant) {
  const w = 32;
  const l = 24;
  const h = 25;
  const builder = createVolume(w, l, h, {
    name: `prototype-house-${variant}`,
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
  return builder.build({ normals: true, name: `prototype-house-${variant}` });
}

function createTreeVolume(canopy) {
  const w = 14;
  const l = 14;
  const h = 24;
  const builder = createVolume(w, l, h, {
    name: "prototype-tree",
    pivot: [w / 2, l / 2, 0],
  });
  builder
    .fillBox(5, 5, 0, 8, 8, 10, [92, 69, 46])
    .fillBox(2, 2, 8, 11, 11, 16, canopy)
    .fillBox(1, 4, 11, 12, 9, 18, canopy)
    .fillBox(4, 1, 12, 9, 12, 19, canopy)
    .fillBox(4, 4, 19, 9, 9, 22, [84, 143, 82]);
  return builder.build({ normals: true, name: "prototype-tree" });
}

function createAvatarVolume(color) {
  const w = 8;
  const l = 8;
  const h = 14;
  const builder = createVolume(w, l, h, {
    name: "prototype-avatar",
    pivot: [w / 2, l / 2, 0],
  });
  builder
    .fillBox(2, 2, 0, 2, 3, 2, [54, 52, 50])
    .fillBox(5, 4, 0, 5, 5, 2, [54, 52, 50])
    .fillBox(2, 2, 2, 5, 5, 8, color)
    .fillBox(2, 3, 8, 5, 5, 12, [231, 191, 149])
    .fillBox(2, 2, 11, 5, 5, 13, [63, 47, 42])
    .fillBox(3, 6, 10, 3, 6, 10, [42, 44, 45])
    .fillBox(5, 6, 10, 5, 6, 10, [42, 44, 45]);
  return builder.build({ normals: true, name: "prototype-avatar" });
}

function paintPlyGround(stage, camera) {
  const grassA = packRgba(118, 149, 92);
  const grassB = packRgba(108, 140, 83);
  for (let y = 0; y < stage.ah; y += 12) {
    for (let x = 0; x < stage.aw; x += 12) {
      if ((Math.floor(x / 12) + Math.floor(y / 12)) % 2 === 0) {
        fillStageRect(stage, x, y, x + 12, y + 12, grassB);
      } else {
        fillStageRect(stage, x, y, x + 12, y + 12, grassA);
      }
    }
  }
  const road = packRgba(210, 197, 156);
  const plaza = packRgba(188, 190, 155);
  for (const item of ROADS) {
    paintWorldRectOnStage(stage, camera, item.x, item.y, item.w, item.h, road);
  }
  paintWorldRectOnStage(stage, camera, 480, 320, 74, 58, plaza);
  paintPondOnStage(stage, camera, POND.x, POND.y, POND.r, packRgba(108, 174, 181));
  paintPondOnStage(stage, camera, POND.x, POND.y, POND.r - 5, packRgba(122, 190, 192));
}

function fillStageRect(stage, x0, y0, x1, y1, color) {
  const left = Math.max(0, Math.floor(x0));
  const top = Math.max(0, Math.floor(y0));
  const right = Math.min(stage.aw, Math.ceil(x1));
  const bottom = Math.min(stage.ah, Math.ceil(y1));
  for (let y = top; y < bottom; y += 1) {
    const row = y * stage.aw;
    for (let x = left; x < right; x += 1) {
      stage.buf32[row + x] = color;
    }
  }
}

function paintWorldRectOnStage(stage, camera, x, y, width, height, color) {
  const center = camera.project(x, y, 0, stage.aw, stage.ah);
  const halfW = width * 0.5;
  const halfH = height * 0.5 * camera.squash;
  fillStageRect(
    stage,
    center.x - halfW,
    center.y - halfH,
    center.x + halfW,
    center.y + halfH,
    color,
  );
}

function paintPondOnStage(stage, camera, x, y, radius, color) {
  const center = camera.project(x, y, 0, stage.aw, stage.ah);
  const rx = radius;
  const ry = radius * camera.squash;
  for (let py = Math.max(0, Math.floor(center.y - ry)); py <= Math.min(stage.ah - 1, Math.ceil(center.y + ry)); py += 1) {
    for (let px = Math.max(0, Math.floor(center.x - rx)); px <= Math.min(stage.aw - 1, Math.ceil(center.x + rx)); px += 1) {
      const nx = (px - center.x) / rx;
      const ny = (py - center.y) / ry;
      if (nx * nx + ny * ny <= 1) {
        stage.buf32[py * stage.aw + px] = color;
      }
    }
  }
}

function drawPlyLabels(W, H, q, scene, bots, player) {
  const offX = q.offsetX / PIXEL_SCALE;
  const offY = q.offsetY / PIXEL_SCALE;
  for (const bot of bots) {
    const projected = scene.camera.project(bot.x, bot.y, 13, W, H);
    const x = projected.x + offX;
    const y = projected.y + offY;
    drawName(ctx, x, y - 1, bot.name, false);
    if (bot.bubble) drawSpeechBubble(ctx, x, y - 9, bot.bubble);
  }
  const projected = scene.camera.project(player.x, player.y, 13, W, H);
  drawName(ctx, projected.x + offX, projected.y + offY - 1, "你", true);
}

function drawAvatar(context, x, y, color, isPlayer, bumped) {
  const sx = Math.round(x);
  const sy = Math.round(y);
  const offset = bumped ? 1 : 0;
  context.fillStyle = "rgba(18, 29, 22, 0.32)";
  context.beginPath();
  context.ellipse(sx + 1, sy + 1, 5, 2.5, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = isPlayer ? "#fff2aa" : "rgba(20, 27, 24, 0.55)";
  context.fillRect(sx - 4, sy - 12 + offset, 9, 13);
  context.fillStyle = `rgb(${color.join(",")})`;
  context.fillRect(sx - 3, sy - 11 + offset, 7, 8);
  context.fillStyle = "#e8b990";
  context.fillRect(sx - 3, sy - 14 + offset, 6, 5);
  context.fillStyle = "#3d312e";
  context.fillRect(sx - 3, sy - 15 + offset, 6, 2);
  context.fillStyle = "#25302e";
  context.fillRect(sx - 2, sy - 12 + offset, 1, 1);
  context.fillRect(sx + 1, sy - 12 + offset, 1, 1);
}

function drawName(context, x, y, name, isPlayer) {
  context.font = '700 5px "Cascadia Mono", Consolas, monospace';
  context.textAlign = "center";
  context.textBaseline = "bottom";
  context.lineWidth = 1.3;
  context.strokeStyle = "rgba(13, 21, 18, 0.86)";
  context.strokeText(name, Math.round(x), Math.round(y));
  context.fillStyle = isPlayer ? "#fff1a8" : "#f8f2df";
  context.fillText(name, Math.round(x), Math.round(y));
}

function drawSpeechBubble(context, x, y, text) {
  context.font = '700 5px "Cascadia Mono", Consolas, monospace';
  const width = Math.max(20, context.measureText(text).width + 7);
  const left = Math.round(x - width / 2);
  const top = Math.round(y - 8);
  context.fillStyle = "rgba(19, 28, 24, 0.34)";
  context.fillRect(left + 1, top + 2, width, 8);
  context.fillStyle = "#fff4cf";
  context.fillRect(left, top, width, 8);
  context.fillStyle = "#fff4cf";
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

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

const initial = new URL(location.href);
if (!initial.searchParams.has("variant")) {
  initial.searchParams.set("variant", currentVariant);
  history.replaceState(null, "", initial);
}
variantLabel.textContent = VARIANTS[currentVariant].label;
mountCurrentVariant();
