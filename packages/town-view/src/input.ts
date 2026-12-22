import type { TownPanInput } from "./camera";

/** 键位映射：WASD 与方向键都落到同一个四向状态；用 event.code 避开输入法与大小写。 */
const KEY_BINDINGS: Record<string, keyof TownPanInput> = {
  KeyA: "left",
  ArrowLeft: "left",
  KeyD: "right",
  ArrowRight: "right",
  KeyW: "up",
  ArrowUp: "up",
  KeyS: "down",
  ArrowDown: "down",
};

/** 判断键盘事件是否来自可编辑控件（输入框、文本域、下拉框或可编辑区域）。 */
function isEditableTarget(target: EventTarget | null): boolean {
  // 只处理元素节点；文本节点、window、document 等不算可编辑控件。
  if (!(target instanceof HTMLElement)) return false;
  // contentEditable 区域与表单输入控件都应交还默认输入行为，不拿去平移相机。
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

/** 键盘平移输入的句柄：读 `input` 得到当前按下的方向，卸载页面时调 `dispose`。 */
export interface KeyboardPanInput {
  /** 当前按键状态；入口每帧把同一对象交给相机步进函数读取。 */
  input: TownPanInput;
  /** 卸载页面时移除全部事件监听，防止旧页面继续吃掉方向键。 */
  dispose(): void;
}

/**
 * 把 WASD 与方向键接到一个可变的四向状态上。窗口失焦、指针离开窗口或切到别的标签页时
 * 清空按键状态，避免回来时相机还朝着旧方向滑动。
 */
export function attachKeyboardPanInput(): KeyboardPanInput {
  // 四个方向初始都未按下，和 camera 模块的 NO_PAN_INPUT 保持同一形状。
  const input: TownPanInput = { left: false, right: false, up: false, down: false };

  // 按下方向键或 WASD：置位对应方向，并只拦下方向键的页面滚动。
  const onKeyDown = (event: KeyboardEvent): void => {
    const direction = KEY_BINDINGS[event.code];
    // 不认识的按键原样放行，不影响浏览器快捷键。
    if (!direction) return;
    // 带 Ctrl / Meta / Alt 的组合键（如 Ctrl+S、Ctrl+D）交给浏览器；输入控件里的按键也放行。
    if (event.ctrlKey || event.metaKey || event.altKey || isEditableTarget(event.target)) return;
    input[direction] = true;
    // 方向键默认会滚动页面，按住方向键逛地图时不该带动页面；WASD 不滚动，无需阻止默认行为。
    if (event.code.startsWith("Arrow")) event.preventDefault();
  };

  // 松开按键：把对应方向清零。
  const onKeyUp = (event: KeyboardEvent): void => {
    const direction = KEY_BINDINGS[event.code];
    if (!direction) return;
    input[direction] = false;
  };

  // 失焦或切走时一次性清空四个方向，避免 keyup 丢失导致相机一直漂移。
  const clear = (): void => {
    input.left = false;
    input.right = false;
    input.up = false;
    input.down = false;
  };

  // 标签页被切到后台时也清空，回来时不会还残留旧方向。
  const onVisibilityChange = (): void => {
    if (document.hidden) clear();
  };

  // 键盘事件挂 window，鼠标离开文档与可见性变化挂 document。
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", clear);
  document.addEventListener("mouseleave", clear);
  document.addEventListener("visibilitychange", onVisibilityChange);

  return {
    input,
    dispose() {
      // 逐项移除与上面完全对应的监听函数。
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", clear);
      document.removeEventListener("mouseleave", clear);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    },
  };
}
