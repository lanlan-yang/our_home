// PROTOTYPE: Three structurally different cabin-decoration workflows,
// switchable with ?variant=A|B|C. Throwaway from day one; no persistence.
import { createVolume, packRgba } from "ply2d";
import { createScene } from "ply2d/scene";
import "./style.css";

const STAGE_W = 240;
const STAGE_H = 180;
const PIXEL_SCALE = 3;
const CAMERA = { x: 112, y: 92, squash: 0.72 };
const BOUNDS = { minX: 24, maxX: 200, minY: 50, maxY: 138 };

const CATALOG = [
  {
    key: "rug",
    name: "编织地毯",
    category: "地面",
    color: [176, 83, 72],
    swatch: "#b05348",
    radius: 25,
    blocking: false,
  },
  {
    key: "sofa",
    name: "双人沙发",
    category: "座椅",
    color: [91, 126, 143],
    swatch: "#5b7e8f",
    radius: 19,
    blocking: true,
  },
  {
    key: "table",
    name: "矮木桌",
    category: "桌几",
    color: [151, 104, 68],
    swatch: "#976844",
    radius: 15,
    blocking: true,
  },
  {
    key: "chair",
    name: "软垫椅",
    category: "座椅",
    color: [197, 143, 72],
    swatch: "#c58f48",
    radius: 8,
    blocking: true,
  },
  {
    key: "shelf",
    name: "矮书架",
    category: "收纳",
    color: [124, 93, 65],
    swatch: "#7c5d41",
    radius: 14,
    blocking: true,
  },
  {
    key: "lamp",
    name: "落地灯",
    category: "灯光",
    color: [232, 196, 98],
    swatch: "#e8c462",
    radius: 7,
    blocking: true,
  },
  {
    key: "plant",
    name: "绿植",
    category: "绿植",
    color: [75, 134, 79],
    swatch: "#4b864f",
    radius: 9,
    blocking: true,
  },
];

const CATALOG_BY_KEY = new Map(CATALOG.map((item) => [item.key, item]));
const CATEGORIES = [...new Set(CATALOG.map((item) => item.category))];

const INITIAL_LAYOUT = [
  { key: "rug", x: 102, y: 109, angle: 0 },
  { key: "sofa", x: 78, y: 70, angle: 0 },
  { key: "table", x: 112, y: 99, angle: 0 },
  { key: "chair", x: 145, y: 104, angle: 90 },
  { key: "shelf", x: 181, y: 122, angle: 0 },
  { key: "lamp", x: 184, y: 66, angle: 0 },
  { key: "plant", x: 42, y: 124, angle: 0 },
].map((item, index) => ({ ...item, id: `seed-${index + 1}` }));

const VARIANTS = {
  A: {
    label: "A · 房间优先",
    title: "房间就是编辑器",
    copy: "底部抽屉选家具，点一下加入房间，再拖动、旋转或移除。固定 20 单位网格与 45° 旋转。",
  },
  B: {
    label: "B · 工作台",
    title: "目录、房间、检查器三栏工作台",
    copy: "从左侧选家具，在房间点位置放置；右侧精确查看坐标、角度和碰撞。默认自由摆放，可开启 16 单位网格。",
  },
  C: {
    label: "C · 家具牌盖章",
    title: "先挑一张家具牌，再点房间放下",
    copy: "手机优先的大按钮流程。家具牌 → 点房间盖章 → 直接拖动或用大按钮旋转。固定 20 单位网格与 90° 旋转。",
  },
};

const app = document.querySelector("#app");
const variantLabel = document.querySelector("#variant-label");
const toastElement = document.querySelector("#toast");
const order = ["A", "B", "C"];
let currentVariant = normalizeVariant(new URLSearchParams(location.search).get("variant"));
let cleanupCurrent = null;
let toastTimer = 0;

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
  mountVariant();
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

function mountVariant() {
  cleanupCurrent?.();
  cleanupCurrent = null;
  app.className = "";
  app.innerHTML = "";
  const session = createDecorationSession();
  let destroyRenderer = () => {};
  let unsubscribeState = () => {};
  let unsubscribePeek = () => {};

  if (currentVariant === "A") {
    const mounted = mountVariantA(session);
    destroyRenderer = mounted.destroyRenderer;
    unsubscribeState = mounted.unsubscribe;
    unsubscribePeek = mounted.unsubscribePeek;
  } else if (currentVariant === "B") {
    const mounted = mountVariantB(session);
    destroyRenderer = mounted.destroyRenderer;
    unsubscribeState = mounted.unsubscribe;
    unsubscribePeek = mounted.unsubscribePeek;
  } else {
    const mounted = mountVariantC(session);
    destroyRenderer = mounted.destroyRenderer;
    unsubscribeState = mounted.unsubscribe;
    unsubscribePeek = mounted.unsubscribePeek;
  }

  cleanupCurrent = () => {
    unsubscribeState();
    unsubscribePeek();
    destroyRenderer();
    app.innerHTML = "";
  };
}

function createDecorationSession() {
  const listeners = new Set();
  const state = {
    working: clone(INITIAL_LAYOUT),
    saved: clone(INITIAL_LAYOUT),
    undoStack: [],
    selectedId: null,
    armedKey: null,
    preview: false,
    nextId: 1,
  };

  const emit = () => {
    for (const listener of listeners) listener();
  };

  const selectedItem = () =>
    state.working.find((item) => item.id === state.selectedId) ?? null;

  const dirty = () =>
    JSON.stringify(state.working) !== JSON.stringify(state.saved);

  const pushUndo = () => {
    state.undoStack.push(clone(state.working));
    if (state.undoStack.length > 30) state.undoStack.shift();
  };

  const canPlace = (key, x, y, ignoreId = null) => {
    const definition = CATALOG_BY_KEY.get(key);
    if (!definition) return false;
    const radius = definition.radius;
    if (
      x - radius < BOUNDS.minX ||
      x + radius > BOUNDS.maxX ||
      y - radius < BOUNDS.minY ||
      y + radius > BOUNDS.maxY
    ) {
      return false;
    }
    if (!definition.blocking) return true;
    for (const item of state.working) {
      if (item.id === ignoreId) continue;
      const other = CATALOG_BY_KEY.get(item.key);
      if (!other?.blocking) continue;
      const minimum = radius + other.radius - 2;
      if (Math.hypot(x - item.x, y - item.y) < minimum) return false;
    }
    return true;
  };

  const findFreeSpot = (key) => {
    const step = 8;
    for (let ring = 0; ring < 12; ring += 1) {
      for (let y = 66 + ring * step; y <= 132 - ring * step; y += step) {
        for (let x = 48 + ring * step; x <= 176 - ring * step; x += step) {
          if (canPlace(key, x, y)) return { x, y };
        }
      }
    }
    return null;
  };

  return {
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    selected() {
      return selectedItem();
    },
    visibleItems() {
      return state.preview ? state.saved : state.working;
    },
    dirty,
    canPlace,
    findFreeSpot,
    select(id) {
      if (state.preview || !state.working.some((item) => item.id === id)) return;
      state.selectedId = id;
      state.armedKey = null;
      emit();
    },
    clearSelection() {
      if (state.selectedId === null) return;
      state.selectedId = null;
      emit();
    },
    arm(key) {
      if (state.preview || !CATALOG_BY_KEY.has(key)) return;
      state.armedKey = state.armedKey === key ? null : key;
      state.selectedId = null;
      emit();
    },
    place(key, x, y) {
      if (state.preview || !canPlace(key, x, y)) return null;
      pushUndo();
      const item = { id: `placed-${state.nextId++}`, key, x, y, angle: 0 };
      state.working.push(item);
      state.selectedId = item.id;
      state.armedKey = null;
      emit();
      return item;
    },
    move(id, x, y) {
      const item = state.working.find((candidate) => candidate.id === id);
      if (!item || state.preview || !canPlace(item.key, x, y, id)) return false;
      if (Math.hypot(item.x - x, item.y - y) < 0.01) return true;
      pushUndo();
      item.x = x;
      item.y = y;
      emit();
      return true;
    },
    rotate(id, delta) {
      const item = state.working.find((candidate) => candidate.id === id);
      if (!item || state.preview) return false;
      pushUndo();
      item.angle = normalizeAngle(item.angle + delta);
      emit();
      return true;
    },
    setAngle(id, angle) {
      const item = state.working.find((candidate) => candidate.id === id);
      if (!item || state.preview) return false;
      const normalized = normalizeAngle(angle);
      if (normalizeAngle(item.angle) === normalized) return false;
      pushUndo();
      item.angle = normalized;
      emit();
      return true;
    },
    remove(id) {
      const index = state.working.findIndex((candidate) => candidate.id === id);
      if (index < 0 || state.preview) return false;
      pushUndo();
      state.working.splice(index, 1);
      state.selectedId = null;
      emit();
      return true;
    },
    undo() {
      if (state.preview || state.undoStack.length === 0) return false;
      state.working = state.undoStack.pop();
      if (!state.working.some((item) => item.id === state.selectedId)) {
        state.selectedId = null;
      }
      emit();
      return true;
    },
    discard() {
      if (state.preview) return false;
      state.working = clone(state.saved);
      state.undoStack = [];
      state.selectedId = null;
      state.armedKey = null;
      emit();
      return true;
    },
    save() {
      if (state.preview || !dirty()) return false;
      state.saved = clone(state.working);
      state.undoStack = [];
      emit();
      return true;
    },
    setPreview(preview) {
      state.preview = Boolean(preview);
      state.selectedId = null;
      state.armedKey = null;
      emit();
    },
  };
}

function mountVariantA(session) {
  const meta = VARIANTS.A;
  app.innerHTML = `
    <article class="variant-a">
      <div class="prototype-tag">PROTOTYPE · 小屋布置 A</div>
      <div class="canvas-wrap room-stage">
        <canvas class="room-canvas" aria-label="小屋内部布置画布"></canvas>
      </div>
      <div class="a-top">
        <div class="a-brief">
          <strong>${meta.title}</strong>
          <div class="status-line" id="a-copy">${meta.copy}</div>
          <div class="status-line" id="a-status"></div>
        </div>
        <div class="a-actions">
          <button class="ghost-button" data-action="preview">访客视角</button>
          <button class="ghost-button" data-action="undo">撤销</button>
          <button class="save-button" data-action="save">保存</button>
        </div>
      </div>
      <div class="selection-bar" id="a-selection" hidden>
        <span class="selection-tag" id="a-selected-name"></span>
        <button class="tool-button" data-action="rotate-left">↺ 45°</button>
        <button class="tool-button" data-action="rotate-right">↻ 45°</button>
        <button class="danger-button" data-action="remove">移除</button>
      </div>
      <div class="catalog-drawer" id="a-catalog">
        <div class="drawer-label">点家具即加入<br>再拖到位置</div>
        ${CATALOG.map((item) => furnitureCardHtml(item)).join("")}
      </div>
      <div class="visitor-banner" id="a-visitor-banner" hidden></div>
      <details class="state-peek">
        <summary>STATUS · 当前工作副本</summary>
        <pre></pre>
      </details>
    </article>
  `;

  const root = app.querySelector(".variant-a");
  const canvas = root.querySelector("canvas");
  const status = root.querySelector("#a-status");
  const selectionBar = root.querySelector("#a-selection");
  const selectedName = root.querySelector("#a-selected-name");
  const catalog = root.querySelector("#a-catalog");
  const previewButton = root.querySelector('[data-action="preview"]');
  const undoButton = root.querySelector('[data-action="undo"]');
  const saveButton = root.querySelector('[data-action="save"]');
  const rotateLeft = root.querySelector('[data-action="rotate-left"]');
  const rotateRight = root.querySelector('[data-action="rotate-right"]');
  const removeButton = root.querySelector('[data-action="remove"]');
  const visitorBanner = root.querySelector("#a-visitor-banner");

  const renderer = createRoomRenderer(canvas, session, {
    snapStep: () => 20,
    onInvalid: () => showToast("这里会撞到墙或其他家具，换个位置试试"),
  });
  const unsubscribePeek = attachStatePeek(root, session);

  catalog.addEventListener("click", (event) => {
    const button = event.target.closest("[data-key]");
    if (!button || session.state.preview) return;
    const key = button.dataset.key;
    const spot = session.findFreeSpot(key);
    if (!spot) {
      showToast("房间里没有足够的空位");
      return;
    }
    const item = session.place(key, spot.x, spot.y);
    if (item) {
      showToast(`${CATALOG_BY_KEY.get(key).name} 已加入，拖动它安排位置`);
    }
  });

  previewButton.addEventListener("click", () => {
    session.setPreview(!session.state.preview);
  });
  undoButton.addEventListener("click", () => {
    if (session.undo()) showToast("已撤销上一步");
  });
  saveButton.addEventListener("click", () => {
    if (session.save()) showToast("已保存，访客现在能看到这版布置");
  });
  rotateLeft.addEventListener("click", () => rotateSelected(session, -45));
  rotateRight.addEventListener("click", () => rotateSelected(session, 45));
  removeButton.addEventListener("click", () => {
    const item = session.selected();
    if (item && session.remove(item.id)) showToast("已移除所选家具");
  });

  const update = () => {
    const selected = session.selected();
    const preview = session.state.preview;
    const dirty = session.dirty();
    status.innerHTML = `<strong>${session.state.working.length} 件</strong> 布置 · ${
      dirty ? `<strong>${countChangedItems(session)} 处</strong> 尚未保存` : "已与访客视图一致"
    }`;
    previewButton.textContent = preview ? "返回编辑" : "访客视角";
    undoButton.disabled = preview || session.state.undoStack.length === 0;
    saveButton.disabled = preview || !dirty;
    selectionBar.hidden = preview || !selected;
    if (selected) selectedName.textContent = CATALOG_BY_KEY.get(selected.key).name;
    rotateLeft.disabled = preview || !selected;
    rotateRight.disabled = preview || !selected;
    removeButton.disabled = preview || !selected;
    for (const button of catalog.querySelectorAll("[data-key]")) {
      button.disabled = preview;
      button.classList.toggle("is-selected", selected?.key === button.dataset.key);
    }
    visitorBanner.hidden = !preview;
    visitorBanner.textContent = preview
      ? dirty
        ? `访客视角 · 访客只看到已保存布置；你还有 ${countChangedItems(session)} 处修改未保存`
        : "访客视角 · 当前显示的就是访客看到的已保存布置"
      : "";
  };

  const unsubscribe = session.subscribe(update);
  update();
  return {
    destroyRenderer: () => renderer.destroy(),
    unsubscribe,
    unsubscribePeek,
  };
}

function mountVariantB(session) {
  const meta = VARIANTS.B;
  let snapEnabled = false;
  const groups = CATEGORIES.map(
    (category) => `
      <section class="category-group">
        <h3>${category}</h3>
        <div class="catalog-grid">
          ${CATALOG.filter((item) => item.category === category)
            .map((item) => furnitureCardHtml(item))
            .join("")}
        </div>
      </section>
    `,
  ).join("");

  app.innerHTML = `
    <article class="variant-b">
      <div class="prototype-tag">PROTOTYPE · 小屋布置 B</div>
      <header class="b-header">
        <div class="b-title">
          <strong>${meta.title}</strong>
          <span id="b-status"></span>
        </div>
        <div class="b-header-actions">
          <button class="ghost-button" data-action="preview">访客视角</button>
          <button class="ghost-button" data-action="discard">还原</button>
          <button class="save-button" data-action="save">保存</button>
        </div>
      </header>
      <div class="b-workspace">
        <aside class="b-panel catalog-panel">
          <p class="panel-kicker">Catalog · 选家具后点房间</p>
          ${groups}
        </aside>
        <section class="room-column">
          <div class="canvas-wrap">
            <canvas class="room-canvas" aria-label="小屋内部布置画布"></canvas>
            <div class="visitor-banner" id="b-visitor-banner" hidden></div>
          </div>
          <div class="b-room-toolbar">
            <div class="status-line" id="b-toolbar-status"></div>
            <label class="snap-toggle">
              <input id="b-snap" type="checkbox" />
              16 网格吸附
            </label>
            <button class="icon-step" data-action="undo">撤销</button>
          </div>
        </section>
        <aside class="b-panel inspector-panel is-empty" id="b-inspector">
          <p class="panel-kicker">Inspector</p>
          <div class="inspector-empty" id="b-inspector-empty">
            选择房间里的家具，或从左侧挑一件家具准备放置。
          </div>
          <div id="b-inspector-content" hidden>
            <div class="inspector-card">
              <div class="stat-row"><span>当前对象</span><b id="b-item-name">--</b></div>
              <div class="stat-row"><span>类别</span><b id="b-item-category">--</b></div>
              <div class="stat-row"><span>位置</span><b id="b-item-position">--</b></div>
              <div class="stat-row"><span>占位</span><b id="b-item-blocking">--</b></div>
              <div class="rotation-row">
                <button class="icon-step" data-action="rotate-15-left">−15°</button>
                <input id="b-rotation" type="range" min="0" max="345" step="15" />
                <button class="icon-step" data-action="rotate-15-right">+15°</button>
              </div>
              <div class="stat-row"><span>角度</span><b id="b-item-angle">0°</b></div>
            </div>
            <div class="inspector-card">
              <div class="inspector-buttons">
                <button class="danger-button" data-action="remove">移除</button>
                <button class="ghost-button" data-action="undo-inspector">撤销</button>
                <button class="ghost-button" data-action="discard-inspector">放弃更改</button>
                <button class="save-button" data-action="save-inspector">保存布置</button>
              </div>
            </div>
          </div>
        </aside>
      </div>
      <details class="state-peek">
        <summary>STATUS · 当前工作副本</summary>
        <pre></pre>
      </details>
    </article>
  `;

  const root = app.querySelector(".variant-b");
  const canvas = root.querySelector("canvas");
  const status = root.querySelector("#b-status");
  const toolbarStatus = root.querySelector("#b-toolbar-status");
  const catalog = root.querySelector(".catalog-panel");
  const inspector = root.querySelector("#b-inspector");
  const inspectorEmpty = root.querySelector("#b-inspector-empty");
  const inspectorContent = root.querySelector("#b-inspector-content");
  const itemName = root.querySelector("#b-item-name");
  const itemCategory = root.querySelector("#b-item-category");
  const itemPosition = root.querySelector("#b-item-position");
  const itemBlocking = root.querySelector("#b-item-blocking");
  const rotation = root.querySelector("#b-rotation");
  const itemAngle = root.querySelector("#b-item-angle");
  const snapInput = root.querySelector("#b-snap");
  const previewBanner = root.querySelector("#b-visitor-banner");
  const previewButton = root.querySelector('[data-action="preview"]');
  const discardButton = root.querySelector('[data-action="discard"]');
  const saveButton = root.querySelector('[data-action="save"]');
  const undoButton = root.querySelector('[data-action="undo"]');
  const removeButton = root.querySelector('[data-action="remove"]');
  const rotateLeft = root.querySelector('[data-action="rotate-15-left"]');
  const rotateRight = root.querySelector('[data-action="rotate-15-right"]');
  const saveInspector = root.querySelector('[data-action="save-inspector"]');
  const undoInspector = root.querySelector('[data-action="undo-inspector"]');
  const discardInspector = root.querySelector('[data-action="discard-inspector"]');

  const renderer = createRoomRenderer(canvas, session, {
    snapStep: () => (snapEnabled ? 16 : 0),
    onInvalid: () => showToast("位置被墙或其他家具占用，放置失败"),
  });
  const unsubscribePeek = attachStatePeek(root, session);

  catalog.addEventListener("click", (event) => {
    const button = event.target.closest("[data-key]");
    if (!button || session.state.preview) return;
    const key = button.dataset.key;
    session.arm(key);
    if (session.state.armedKey) {
      showToast(`已拿起 ${CATALOG_BY_KEY.get(key).name}，在房间空位点一下`);
    }
  });
  snapInput.addEventListener("change", () => {
    snapEnabled = snapInput.checked;
    showToast(snapEnabled ? "已开启 16 单位吸附" : "已切换到自由摆放");
  });
  previewButton.addEventListener("click", () => session.setPreview(!session.state.preview));
  discardButton.addEventListener("click", discardChanges);
  saveButton.addEventListener("click", saveChanges);
  saveInspector.addEventListener("click", saveChanges);
  undoButton.addEventListener("click", undoAction);
  undoInspector.addEventListener("click", undoAction);
  discardInspector.addEventListener("click", discardChanges);
  removeButton.addEventListener("click", () => {
    const item = session.selected();
    if (item && session.remove(item.id)) showToast("已移除所选家具");
  });
  rotateLeft.addEventListener("click", () => rotateSelected(session, -15));
  rotateRight.addEventListener("click", () => rotateSelected(session, 15));
  rotation.addEventListener("change", () => {
    const item = session.selected();
    if (item) session.setAngle(item.id, Number(rotation.value));
  });

  function saveChanges() {
    if (session.save()) showToast("已保存，访客现在能看到这版布置");
  }
  function discardChanges() {
    if (session.discard()) showToast("已还原到上一次保存的布置");
  }
  function undoAction() {
    if (session.undo()) showToast("已撤销上一步");
  }

  const update = () => {
    const selected = session.selected();
    const armedKey = session.state.armedKey;
    const preview = session.state.preview;
    const dirty = session.dirty();
    const changed = countChangedItems(session);

    status.textContent = `${session.state.working.length} 件 · ${
      dirty ? `${changed} 处未保存` : "与访客视图一致"
    }`;
    toolbarStatus.innerHTML = preview
      ? "<strong>只读访客视图</strong> · 不显示未保存修改"
      : dirty
        ? `<strong>${changed} 处修改</strong> 仅在保存后对访客可见`
        : "访客看到的就是当前布置";

    previewButton.textContent = preview ? "返回编辑" : "访客视角";
    saveButton.disabled = preview || !dirty;
    saveInspector.disabled = preview || !dirty;
    discardButton.disabled = preview || !dirty;
    undoButton.disabled = preview || session.state.undoStack.length === 0;
    undoInspector.disabled = preview || session.state.undoStack.length === 0;
    discardInspector.disabled = preview || !dirty;
    snapInput.disabled = preview;

    inspector.classList.toggle("is-empty", !preview && !selected && !armedKey);
    inspectorEmpty.hidden = Boolean(selected || armedKey);
    inspectorContent.hidden = !selected;

    if (selected) {
      const definition = CATALOG_BY_KEY.get(selected.key);
      itemName.textContent = definition.name;
      itemCategory.textContent = definition.category;
      itemPosition.textContent = `${selected.x.toFixed(0)}, ${selected.y.toFixed(0)}`;
      itemBlocking.textContent = definition.blocking ? "阻挡通行" : "可穿行 / 可叠放";
      rotation.value = String(normalizeAngle(selected.angle));
      itemAngle.textContent = `${normalizeAngle(selected.angle)}°`;
      rotateLeft.disabled = preview;
      rotateRight.disabled = preview;
      removeButton.disabled = preview;
      rotation.disabled = preview;
    } else {
      rotateLeft.disabled = true;
      rotateRight.disabled = true;
      removeButton.disabled = true;
      rotation.disabled = true;
    }

    for (const button of catalog.querySelectorAll("[data-key]")) {
      const key = button.dataset.key;
      button.disabled = preview;
      button.classList.toggle("is-armed", key === armedKey);
      button.classList.toggle("is-selected", key === selected?.key);
    }

    previewBanner.hidden = !preview;
    previewBanner.textContent = preview
      ? dirty
        ? `访客视角 · 有 ${changed} 处修改尚未保存，访客暂时看不到`
        : "访客视角 · 正在查看已保存布置"
      : "";
  };

  const unsubscribe = session.subscribe(update);
  update();
  return {
    destroyRenderer: () => renderer.destroy(),
    unsubscribe,
    unsubscribePeek,
  };
}

function mountVariantC(session) {
  const meta = VARIANTS.C;
  let activeCategory = "全部";

  app.innerHTML = `
    <article class="variant-c">
      <div class="prototype-tag">PROTOTYPE · 小屋布置 C</div>
      <header class="c-header">
        <div class="c-title">
          <strong>${meta.title}</strong>
          <span id="c-status"></span>
        </div>
        <div class="c-header-actions">
          <button class="ghost-button" data-action="preview">访客视角</button>
          <button class="save-button" data-action="save">保存</button>
        </div>
      </header>
      <div class="canvas-wrap c-room">
        <canvas class="room-canvas" aria-label="小屋内部布置画布"></canvas>
        <div class="visitor-banner" id="c-visitor-banner" hidden></div>
      </div>
      <div class="c-tool-strip">
        <span class="selection-tag" id="c-selection-name">未选中家具</span>
        <div class="c-tool-group">
          <button class="tool-button" data-action="rotate-left">↺ 90°</button>
          <button class="tool-button" data-action="rotate-right">↻ 90°</button>
          <button class="danger-button" data-action="remove">移除</button>
          <button class="tool-button" data-action="undo">撤销</button>
        </div>
      </div>
      <div class="c-deck">
        <div class="category-tabs" id="c-categories"></div>
        <div class="deck-cards" id="c-deck-cards"></div>
        <div class="c-footer-note" id="c-footer-note"></div>
      </div>
      <details class="state-peek">
        <summary>STATUS · 当前工作副本</summary>
        <pre></pre>
      </details>
    </article>
  `;

  const root = app.querySelector(".variant-c");
  const canvas = root.querySelector("canvas");
  const status = root.querySelector("#c-status");
  const selectionName = root.querySelector("#c-selection-name");
  const categoriesElement = root.querySelector("#c-categories");
  const deckCards = root.querySelector("#c-deck-cards");
  const footerNote = root.querySelector("#c-footer-note");
  const previewBanner = root.querySelector("#c-visitor-banner");
  const previewButton = root.querySelector('[data-action="preview"]');
  const saveButton = root.querySelector('[data-action="save"]');
  const rotateLeft = root.querySelector('[data-action="rotate-left"]');
  const rotateRight = root.querySelector('[data-action="rotate-right"]');
  const removeButton = root.querySelector('[data-action="remove"]');
  const undoButton = root.querySelector('[data-action="undo"]');

  const renderer = createRoomRenderer(canvas, session, {
    snapStep: () => 20,
    onInvalid: () => showToast("这里放不下：会碰到墙或其他家具"),
  });
  const unsubscribePeek = attachStatePeek(root, session);

  categoriesElement.addEventListener("click", (event) => {
    const button = event.target.closest("[data-category]");
    if (!button || session.state.preview) return;
    activeCategory = button.dataset.category;
    renderDeck();
  });
  deckCards.addEventListener("click", (event) => {
    const button = event.target.closest("[data-key]");
    if (!button || session.state.preview) return;
    session.arm(button.dataset.key);
  });
  previewButton.addEventListener("click", () => session.setPreview(!session.state.preview));
  saveButton.addEventListener("click", () => {
    if (session.save()) showToast("已保存，访客现在能看到这版布置");
  });
  undoButton.addEventListener("click", () => {
    if (session.undo()) showToast("已撤销上一步");
  });
  rotateLeft.addEventListener("click", () => rotateSelected(session, -90));
  rotateRight.addEventListener("click", () => rotateSelected(session, 90));
  removeButton.addEventListener("click", () => {
    const item = session.selected();
    if (item && session.remove(item.id)) showToast("已移除所选家具");
  });

  function renderDeck() {
    const preview = session.state.preview;
    const armedKey = session.state.armedKey;
    const selected = session.selected();
    const tabs = ["全部", ...CATEGORIES];
    categoriesElement.innerHTML = tabs
      .map(
        (category) =>
          `<button type="button" data-category="${category}" class="${
            category === activeCategory ? "is-active" : ""
          }" ${preview ? "disabled" : ""}>${category}</button>`,
      )
      .join("");
    const items =
      activeCategory === "全部"
        ? CATALOG
        : CATALOG.filter((item) => item.category === activeCategory);
    deckCards.innerHTML = items
      .map((item) =>
        furnitureCardHtml(item, {
          armed: item.key === armedKey,
          selected: item.key === selected?.key,
          disabled: preview,
        }),
      )
      .join("");
  }

  const update = () => {
    const selected = session.selected();
    const armedKey = session.state.armedKey;
    const preview = session.state.preview;
    const dirty = session.dirty();
    const changed = countChangedItems(session);

    status.textContent = `${session.state.working.length} 件 · ${
      dirty ? `${changed} 处未保存` : "已与访客视图一致"
    }`;
    previewButton.textContent = preview ? "返回编辑" : "访客视角";
    saveButton.disabled = preview || !dirty;
    undoButton.disabled = preview || session.state.undoStack.length === 0;
    rotateLeft.disabled = preview || !selected;
    rotateRight.disabled = preview || !selected;
    removeButton.disabled = preview || !selected;
    selectionName.textContent = selected
      ? CATALOG_BY_KEY.get(selected.key).name
      : armedKey
        ? `准备放置：${CATALOG_BY_KEY.get(armedKey).name}`
        : "未选中家具";

    footerNote.textContent = preview
      ? dirty
        ? `访客只看到已保存布置；你还有 ${changed} 处修改未保存`
        : "访客视角：正在查看已保存布置"
      : armedKey
        ? `在房间空位点一下，放下「${CATALOG_BY_KEY.get(armedKey).name}」`
        : selected
          ? "拖动已选家具；用上方大按钮旋转 90° 或移除"
          : "先点一张家具牌，再点房间放置；已放家具可直接拖动";

    previewBanner.hidden = !preview;
    previewBanner.textContent = preview ? footerNote.textContent : "";
    renderDeck();
  };

  const unsubscribe = session.subscribe(update);
  update();
  return {
    destroyRenderer: () => renderer.destroy(),
    unsubscribe,
    unsubscribePeek,
  };
}

function createRoomRenderer(canvas, session, options = {}) {
  const context = canvas.getContext("2d", { alpha: false });
  const scene = createScene(STAGE_W, STAGE_H, {
    background: packRgba(29, 39, 35),
    squash: CAMERA.squash,
    lift: 1,
    outline: true,
    shadows: true,
    outlineOpts: {
      outlineCol: packRgba(23, 28, 27),
      creaseCol: packRgba(49, 54, 50),
      creaseDepth: 2.2,
    },
  });
  scene.camera.snap(CAMERA.x, CAMERA.y);

  const volumes = createFurnitureVolumes();
  const offscreen = document.createElement("canvas");
  offscreen.width = STAGE_W;
  offscreen.height = STAGE_H;
  const offscreenContext = offscreen.getContext("2d", { alpha: false });
  const image = offscreenContext.createImageData(STAGE_W, STAGE_H);
  const pixels = new Uint8ClampedArray(scene.stage.buf32.buffer);

  let cssW = 1;
  let cssH = 1;
  let displayRect = { x: 0, y: 0, w: 1, h: 1 };
  let pointerId = null;
  let drag = null;
  let placementHover = null;
  let frameHandle = 0;
  let lastDraw = 0;
  let destroyed = false;

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    cssW = Math.max(1, rect.width);
    cssH = Math.max(1, rect.height);
    const targetWidth = Math.max(1, Math.round(cssW * PIXEL_SCALE));
    const targetHeight = Math.max(1, Math.round(cssH * PIXEL_SCALE));
    if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
      canvas.width = targetWidth;
      canvas.height = targetHeight;
    }
    const fit = Math.min(cssW / STAGE_W, cssH / STAGE_H);
    const width = STAGE_W * fit;
    const height = STAGE_H * fit;
    displayRect = {
      x: (cssW - width) / 2,
      y: (cssH - height) / 2,
      w: width,
      h: height,
    };
  };

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas.parentElement ?? canvas);
  resize();

  const eventToWorld = (event) => {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (
      x < displayRect.x ||
      x > displayRect.x + displayRect.w ||
      y < displayRect.y ||
      y > displayRect.y + displayRect.h
    ) {
      return null;
    }
    const sx = ((x - displayRect.x) / displayRect.w) * STAGE_W;
    const sy = ((y - displayRect.y) / displayRect.h) * STAGE_H;
    const [wx, wy] = scene.camera.unproject(sx, sy, 0, STAGE_W, STAGE_H);
    return { x: wx, y: wy };
  };

  const snapStep = () => Math.max(0, Number(options.snapStep?.() ?? 0) || 0);
  const snappedPoint = (world, keepInBounds = true) => {
    const step = snapStep();
    let x = step > 0 ? Math.round(world.x / step) * step : world.x;
    let y = step > 0 ? Math.round(world.y / step) * step : world.y;
    if (keepInBounds) {
      x = clamp(x, BOUNDS.minX, BOUNDS.maxX);
      y = clamp(y, BOUNDS.minY, BOUNDS.maxY);
    }
    return { x, y };
  };

  const hitTest = (world) => {
    const items = session
      .visibleItems()
      .map((item) => ({ item, definition: CATALOG_BY_KEY.get(item.key) }))
      .filter(({ definition }) => definition);
    const blocking = items
      .filter(({ definition }) => definition.blocking)
      .sort((a, b) => b.item.y - a.item.y);
    const floor = items
      .filter(({ definition }) => !definition.blocking)
      .sort((a, b) => b.item.y - a.item.y);
    for (const entry of [...blocking, ...floor]) {
      const radius = entry.definition.radius + 3;
      if (Math.hypot(world.x - entry.item.x, world.y - entry.item.y) <= radius) {
        return entry.item;
      }
    }
    return null;
  };

  const placeAt = (key, world) => {
    const point = snappedPoint(world);
    const item = session.place(key, point.x, point.y);
    if (!item) {
      options.onInvalid?.(key, point.x, point.y);
      return false;
    }
    return true;
  };

  const onPointerDown = (event) => {
    if (session.state.preview) return;
    const world = eventToWorld(event);
    if (!world) return;
    const hit = hitTest(world);
    if (hit) {
      session.select(hit.id);
      drag = {
        id: hit.id,
        key: hit.key,
        offsetX: world.x - hit.x,
        offsetY: world.y - hit.y,
        startX: world.x,
        startY: world.y,
        moved: false,
        preview: { x: hit.x, y: hit.y, valid: true },
      };
      pointerId = event.pointerId;
      try {
        canvas.setPointerCapture(pointerId);
      } catch {
        // Synthetic events do not own an active pointer; real pointers capture normally.
      }
      event.preventDefault();
      return;
    }
    if (session.state.armedKey) {
      placeAt(session.state.armedKey, world);
      placementHover = null;
      event.preventDefault();
      return;
    }
    session.clearSelection();
  };

  const onPointerMove = (event) => {
    if (session.state.preview) return;
    const world = eventToWorld(event);
    if (!world) return;
    if (drag && event.pointerId === pointerId) {
      const point = snappedPoint({
        x: world.x - drag.offsetX,
        y: world.y - drag.offsetY,
      });
      const valid = session.canPlace(drag.key, point.x, point.y, drag.id);
      drag.preview = { x: point.x, y: point.y, valid };
      if (Math.hypot(world.x - drag.startX, world.y - drag.startY) > 1.8) {
        drag.moved = true;
      }
      event.preventDefault();
      return;
    }
    if (session.state.armedKey) {
      const point = snappedPoint(world);
      placementHover = {
        key: session.state.armedKey,
        x: point.x,
        y: point.y,
        valid: session.canPlace(session.state.armedKey, point.x, point.y),
      };
    } else {
      placementHover = null;
    }
  };

  const finishDrag = (event) => {
    if (!drag || (pointerId !== null && event.pointerId !== pointerId)) return;
    if (drag.moved) {
      if (drag.preview.valid) {
        session.move(drag.id, drag.preview.x, drag.preview.y);
      } else {
        options.onInvalid?.(drag.key, drag.preview.x, drag.preview.y);
      }
    }
    drag = null;
    pointerId = null;
  };

  const onPointerLeave = () => {
    if (!drag) placementHover = null;
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", finishDrag);
  canvas.addEventListener("pointercancel", finishDrag);
  canvas.addEventListener("pointerleave", onPointerLeave);

  const syncScene = () => {
    scene.clear();
    for (const item of session.visibleItems()) {
      const volume = volumes.get(item.key);
      if (!volume) continue;
      scene.add({
        id: item.id,
        volume,
        x: item.x,
        y: item.y,
        z: 0,
        yaw: (item.angle * Math.PI) / 180,
        radius: CATALOG_BY_KEY.get(item.key).radius,
        shadow: true,
      });
    }
  };

  const deltaTransform = () => {
    const scaleX = canvas.width / cssW;
    const scaleY = canvas.height / cssH;
    context.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  };

  const worldToDisplay = (x, y, z = 0) => {
    const point = scene.camera.project(x, y, z, STAGE_W, STAGE_H);
    return {
      x: displayRect.x + (point.x / STAGE_W) * displayRect.w,
      y: displayRect.y + (point.y / STAGE_H) * displayRect.h,
    };
  };

  const drawFootprint = (x, y, key, color, label = "") => {
    const definition = CATALOG_BY_KEY.get(key);
    if (!definition) return;
    const point = worldToDisplay(x, y, 0);
    const scale = displayRect.w / STAGE_W;
    const radiusX = definition.radius * scale;
    const radiusY = definition.radius * scale * CAMERA.squash;
    context.save();
    context.lineWidth = 1.5;
    context.strokeStyle = color;
    context.fillStyle = `${color}22`;
    context.setLineDash([4, 3]);
    context.beginPath();
    context.ellipse(point.x, point.y, radiusX, radiusY, 0, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    if (label) {
      context.setLineDash([]);
      context.font = '700 9px "Cascadia Mono", Consolas, monospace';
      context.textAlign = "center";
      context.fillStyle = "#f8f3df";
      context.strokeStyle = "rgba(11,16,14,.9)";
      context.lineWidth = 2.5;
      context.strokeText(label, point.x, point.y - radiusY - 5);
      context.fillText(label, point.x, point.y - radiusY - 5);
    }
    context.restore();
  };

  const draw = () => {
    syncScene();
    scene.render({
      onBeforeEntities: (stage) => paintRoomGround(stage),
    });
    image.data.set(pixels);
    offscreenContext.putImageData(image, 0, 0);

    deltaTransform();
    context.imageSmoothingEnabled = false;
    context.fillStyle = "#1f2a26";
    context.fillRect(0, 0, cssW, cssH);
    context.drawImage(
      offscreen,
      0,
      0,
      STAGE_W,
      STAGE_H,
      displayRect.x,
      displayRect.y,
      displayRect.w,
      displayRect.h,
    );

    const selected = session.selected();
    if (!session.state.preview && selected) {
      drawFootprint(
        selected.x,
        selected.y,
        selected.key,
        "#f5df86",
        CATALOG_BY_KEY.get(selected.key).name,
      );
    }

    const ghost = drag
      ? {
          key: drag.key,
          x: drag.preview.x,
          y: drag.preview.y,
          valid: drag.preview.valid,
        }
      : placementHover;
    if (!session.state.preview && ghost) {
      drawFootprint(
        ghost.x,
        ghost.y,
        ghost.key,
        ghost.valid ? "#7be091" : "#ff806d",
        ghost.valid ? "可放置" : "位置冲突",
      );
    }
  };

  const tick = (now) => {
    if (destroyed) return;
    if (now - lastDraw >= 32) {
      draw();
      lastDraw = now;
    }
    frameHandle = requestAnimationFrame(tick);
  };
  frameHandle = requestAnimationFrame(tick);

  return {
    destroy() {
      destroyed = true;
      cancelAnimationFrame(frameHandle);
      resizeObserver.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", finishDrag);
      canvas.removeEventListener("pointercancel", finishDrag);
      canvas.removeEventListener("pointerleave", onPointerLeave);
    },
  };
}

function paintRoomGround(stage) {
  const dark = packRgba(27, 37, 33);
  const wall = packRgba(209, 195, 163);
  const wallShade = packRgba(179, 163, 132);
  const floor = packRgba(184, 143, 100);
  const floorDark = packRgba(150, 110, 75);
  const floorLight = packRgba(199, 160, 113);
  const windowBlue = packRgba(118, 169, 181);
  const windowLight = packRgba(184, 220, 218);
  const frame = packRgba(94, 73, 54);

  fillStageRect(stage, 0, 0, STAGE_W, STAGE_H, dark);
  fillStageRect(stage, 12, 31, 228, 53, wall);
  fillStageRect(stage, 12, 50, 228, 54, wallShade);
  fillStageRect(stage, 20, 52, 220, 132, floor);

  for (let y = 59; y < 132; y += 8) {
    fillStageRect(stage, 20, y, 220, y + 1, floorDark);
    const offset = ((y - 59) / 8) % 2 === 0 ? 0 : 18;
    for (let x = 34 + offset; x < 220; x += 36) {
      fillStageRect(stage, x, y, x + 1, Math.min(y + 8, 132), floorDark);
    }
  }
  for (let x = 28; x < 216; x += 28) {
    fillStageRect(stage, x, 55, x + 12, 57, floorLight);
  }
  fillStageRect(stage, 20, 52, 220, 54, frame);
  fillStageRect(stage, 20, 130, 220, 132, frame);
  fillStageRect(stage, 20, 52, 22, 132, frame);
  fillStageRect(stage, 218, 52, 220, 132, frame);

  fillStageRect(stage, 91, 35, 149, 48, frame);
  fillStageRect(stage, 94, 37, 146, 46, windowBlue);
  fillStageRect(stage, 96, 38, 117, 44, windowLight);
  fillStageRect(stage, 120, 36, 122, 47, frame);
  fillStageRect(stage, 91, 40, 149, 42, frame);

  fillStageRect(stage, 34, 34, 38, 51, frame);
  fillStageRect(stage, 31, 32, 70, 36, frame);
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

function createFurnitureVolumes() {
  const volumes = new Map();
  const build = (name, w, l, h, painter) => {
    const builder = createVolume(w, l, h, {
      name: `prototype-cabin-${name}`,
      pivot: [w / 2, l / 2, 0],
    });
    painter(builder);
    return builder.build({ normals: true, name: `prototype-cabin-${name}` });
  };

  volumes.set(
    "rug",
    build("rug", 40, 28, 2, (builder) => {
      builder
        .fillBox(1, 1, 0, 38, 26, 0, [121, 58, 55])
        .fillBox(3, 3, 1, 36, 24, 1, [186, 91, 78])
        .fillBox(7, 6, 1, 12, 21, 1, [224, 161, 108])
        .fillBox(28, 6, 1, 33, 21, 1, [224, 161, 108])
        .fillBox(15, 10, 1, 24, 17, 1, [215, 132, 92]);
    }),
  );
  volumes.set(
    "sofa",
    build("sofa", 28, 15, 15, (builder) => {
      builder
        .fillBox(1, 2, 1, 26, 12, 6, [68, 91, 105])
        .fillBox(3, 2, 6, 24, 11, 8, [91, 126, 143])
        .fillBox(1, 11, 5, 26, 13, 14, [74, 101, 117])
        .fillBox(0, 2, 5, 2, 12, 11, [72, 96, 110])
        .fillBox(25, 2, 5, 27, 12, 11, [72, 96, 110])
        .fillBox(5, 7, 8, 11, 11, 10, [145, 168, 175])
        .fillBox(17, 7, 8, 23, 11, 10, [145, 168, 175]);
    }),
  );
  volumes.set(
    "table",
    build("table", 20, 16, 13, (builder) => {
      builder
        .fillBox(0, 0, 9, 19, 15, 12, [171, 121, 79])
        .fillBox(2, 2, 10, 17, 13, 12, [198, 151, 101])
        .fillBox(2, 2, 0, 4, 4, 8, [104, 74, 51])
        .fillBox(15, 2, 0, 17, 4, 8, [104, 74, 51])
        .fillBox(2, 11, 0, 4, 13, 8, [104, 74, 51])
        .fillBox(15, 11, 0, 17, 13, 8, [104, 74, 51]);
    }),
  );
  volumes.set(
    "chair",
    build("chair", 11, 11, 14, (builder) => {
      builder
        .fillBox(1, 2, 4, 9, 9, 6, [191, 136, 66])
        .fillBox(2, 3, 7, 8, 8, 7, [222, 174, 97])
        .fillBox(1, 8, 7, 9, 10, 13, [160, 108, 51])
        .fillBox(1, 2, 0, 2, 3, 4, [91, 67, 48])
        .fillBox(8, 2, 0, 9, 3, 4, [91, 67, 48])
        .fillBox(1, 8, 0, 2, 9, 4, [91, 67, 48])
        .fillBox(8, 8, 0, 9, 9, 4, [91, 67, 48]);
    }),
  );
  volumes.set(
    "shelf",
    build("shelf", 23, 10, 23, (builder) => {
      builder
        .fillBox(1, 2, 0, 2, 8, 22, [105, 78, 54])
        .fillBox(20, 2, 0, 21, 8, 22, [105, 78, 54])
        .fillBox(1, 6, 1, 21, 8, 21, [122, 91, 62])
        .fillBox(2, 2, 6, 20, 7, 7, [151, 112, 76])
        .fillBox(2, 2, 13, 20, 7, 14, [151, 112, 76])
        .fillBox(2, 2, 20, 20, 7, 21, [151, 112, 76])
        .fillBox(5, 3, 7, 6, 6, 11, [185, 75, 67])
        .fillBox(8, 3, 8, 9, 6, 12, [76, 124, 141])
        .fillBox(14, 3, 14, 15, 6, 18, [219, 173, 81]);
    }),
  );
  volumes.set(
    "lamp",
    build("lamp", 9, 9, 25, (builder) => {
      builder
        .fillBox(3, 3, 0, 5, 5, 2, [76, 74, 68])
        .fillBox(4, 4, 2, 4, 4, 17, [99, 91, 73])
        .fillBox(2, 2, 15, 6, 6, 23, [236, 202, 108])
        .fillBox(3, 3, 23, 5, 5, 24, [255, 232, 157]);
    }),
  );
  volumes.set(
    "plant",
    build("plant", 13, 13, 21, (builder) => {
      builder
        .fillBox(3, 3, 0, 9, 9, 6, [152, 85, 61])
        .fillBox(4, 4, 1, 8, 8, 5, [192, 111, 77])
        .fillBox(5, 5, 6, 7, 7, 14, [52, 108, 65])
        .fillBox(2, 4, 9, 10, 8, 15, [67, 132, 75])
        .fillBox(4, 2, 11, 8, 10, 18, [78, 148, 84])
        .fillBox(5, 5, 15, 7, 8, 20, [105, 174, 96]);
    }),
  );
  return volumes;
}

function rotateSelected(session, delta) {
  const item = session.selected();
  if (item) session.rotate(item.id, delta);
}

function countChangedItems(session) {
  const savedByKey = new Map(
    session.state.saved.map((item, index) => [
      item.id || `saved-${index}`,
      JSON.stringify(item),
    ]),
  );
  const workingByKey = new Map(
    session.state.working.map((item, index) => [
      item.id || `work-${index}`,
      JSON.stringify(item),
    ]),
  );
  let changed = 0;
  for (const [id, value] of workingByKey) {
    if (savedByKey.get(id) !== value) changed += 1;
  }
  for (const id of savedByKey.keys()) {
    if (!workingByKey.has(id)) changed += 1;
  }
  return changed;
}

function attachStatePeek(root, session) {
  const pre = root.querySelector(".state-peek pre");
  const update = () => {
    const selected = session.selected();
    pre.textContent = JSON.stringify(
      {
        mode: session.state.preview ? "visitor-preview" : "edit",
        selected: selected
          ? {
              id: selected.id,
              key: selected.key,
              x: Number(selected.x.toFixed(1)),
              y: Number(selected.y.toFixed(1)),
              angle: normalizeAngle(selected.angle),
            }
          : null,
        armedKey: session.state.armedKey,
        workingCount: session.state.working.length,
        savedCount: session.state.saved.length,
        dirty: session.dirty(),
        changedItems: countChangedItems(session),
        undoDepth: session.state.undoStack.length,
        working: session.state.working.map((item) => ({
          ...item,
          x: Number(item.x.toFixed(1)),
          y: Number(item.y.toFixed(1)),
          angle: normalizeAngle(item.angle),
        })),
        saved: session.state.saved.map((item) => ({
          ...item,
          x: Number(item.x.toFixed(1)),
          y: Number(item.y.toFixed(1)),
          angle: normalizeAngle(item.angle),
        })),
      },
      null,
      2,
    );
  };
  update();
  return session.subscribe(update);
}

function furnitureCardHtml(item, options = {}) {
  const classes = ["furniture-card"];
  if (options.armed) classes.push("is-armed");
  if (options.selected) classes.push("is-selected");
  return `
    <button
      type="button"
      class="${classes.join(" ")}"
      data-key="${item.key}"
      aria-pressed="${Boolean(options.armed || options.selected)}"
      ${options.disabled ? "disabled" : ""}
    >
      <span class="furniture-swatch" style="background:${item.swatch}"></span>
      <span>${item.name}</span>
      <small>${item.blocking ? `${item.category} · 占位` : `${item.category} · 可叠放`}</small>
    </button>
  `;
}

function showToast(message) {
  clearTimeout(toastTimer);
  toastElement.textContent = message;
  toastElement.classList.add("is-visible");
  toastTimer = window.setTimeout(() => {
    toastElement.classList.remove("is-visible");
  }, 2200);
}

function normalizeAngle(angle) {
  return ((Math.round(angle) % 360) + 360) % 360;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

const initialUrl = new URL(location.href);
if (!initialUrl.searchParams.has("variant")) {
  initialUrl.searchParams.set("variant", currentVariant);
  history.replaceState(null, "", initialUrl);
}
variantLabel.textContent = VARIANTS[currentVariant].label;
mountVariant();
