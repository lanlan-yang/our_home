import "ply2d/style.css";
import type { RgbaImage } from "ply2d";
import groundFrame0Url from "../assets/library/ground-01/ground-0.png";
import groundFrame1Url from "../assets/library/ground-01/ground-1.png";
import groundFrame2Url from "../assets/library/ground-01/ground-2.png";
import groundFrame3Url from "../assets/library/ground-01/ground-3.png";
import { stepCameraPan } from "./camera";
import { createStagePresenter, loadRgbaImage } from "./canvas";
import {
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  MAX_FRAME_SECONDS,
  WATER_FRAME_INTERVAL_MS,
} from "./constants";
import { computeDisplaySize } from "./display";
import { attachKeyboardPanInput, type KeyboardPanInput } from "./input";
import { createTownScene, renderTown } from "./scene";

/** 地面底图的四帧：草地、石板与岸线逐像素相同，只有水面波纹相位不同。 */
const GROUND_FRAME_URLS = [
  groundFrame0Url,
  groundFrame1Url,
  groundFrame2Url,
  groundFrame3Url,
];

/** 挂载句柄：`ready` 在首帧画完并打上就绪标记后完成，卸载时调 `dispose` 清理全部监听与动画。 */
export interface TownViewHandle {
  /** 首帧绘制完成（`data-scene-ready="true"` 已写入）时兑现；致命错误时拒绝。 */
  ready: Promise<void>;
  /** 停止动画循环、移除窗口监听、清掉就绪标记，供 React 卸载时调用。 */
  dispose(): void;
}

/** 按窗口可用区域把画布的 CSS 显示尺寸设成锐利的整数倍；窗口太小时才等比缩小。 */
function applyDisplaySize(canvas: HTMLCanvasElement): void {
  // 宽度还要受画布所在容器限制：页面左右内边距不能算进可用宽度，否则 4 倍画布会横向溢出。
  const containerWidth = canvas.parentElement?.clientWidth ?? 0;
  const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
  const availableWidth = containerWidth > 0 ? Math.min(viewportWidth, containerWidth) : viewportWidth;
  // 高度按视口可用高度（扣掉滚动条），页面内容超出时正常纵向滚动。
  const viewportHeight = document.documentElement.clientHeight || window.innerHeight;
  const { width, height } = computeDisplaySize(availableWidth, viewportHeight);
  // 只改 CSS 尺寸，内部像素始终锁定 320×180，配合 pixelated 渲染保持像素锐利。
  canvas.style.width = `${String(width)}px`;
  canvas.style.height = `${String(height)}px`;
}

/**
 * 把俯视小镇挂到页面画布上：锁定内部像素 320×180、加载四帧地面底图、
 * 接上 WASD/方向键平移与每帧合成展示，并返回可卸载的句柄。
 */
export function mountTownView(canvas: HTMLCanvasElement): TownViewHandle {
  // 卸载标记：异步加载期间组件被卸载时，后续步骤据此提前退出。
  let disposed = false;
  // 当前动画帧 id，卸载时用 cancelAnimationFrame 停掉循环。
  let rafId = 0;
  // 键盘输入句柄，创建后保存以便卸载时移除监听。
  let panInput: KeyboardPanInput | undefined;

  // 页面画布的内部像素固定为逻辑画布尺寸。
  canvas.width = LOGICAL_WIDTH;
  canvas.height = LOGICAL_HEIGHT;
  applyDisplaySize(canvas);
  // 窗口尺寸变化时重新选择整数显示倍数，保证始终按窗口大小清晰显示。
  const onResize = (): void => {
    applyDisplaySize(canvas);
  };
  window.addEventListener("resize", onResize);

  const ready = (async (): Promise<void> => {
    // 四帧地面底图逐帧加载：某一帧失败就跳过该帧，四帧全失败时场景退回兜底草色。
    const frames: RgbaImage[] = [];
    for (const url of GROUND_FRAME_URLS) {
      try {
        frames.push(await loadRgbaImage(url));
      } catch (error) {
        console.warn("地面底图有一帧加载失败，跳过该帧", error);
      }
    }
    // 加载期间组件已经卸载：不再挂输入、不再启动动画，也不写就绪标记。
    if (disposed) return;

    // 建场景骨架（320×180、squash 0.97、相机边界卡在地图内）。
    const scene = createTownScene();
    // 先创建把 stage 像素写回页面画布的函数；没有 2D 上下文会在这里拒绝 ready。
    const present = createStagePresenter(canvas);
    // 再接上键盘平移输入，失焦/指针离开时自动清空按键。
    const keyboard = attachKeyboardPanInput();
    panInput = keyboard;

    // 当前显示的水面帧序号，0–3 循环。
    let currentFrame = 0;
    // 合成当前帧并展示到页面画布：没有加载到任何地面帧时传 undefined 走兜底草色。
    const drawFrame = (): void => {
      renderTown(scene, frames.length > 0 ? frames[currentFrame % frames.length] : undefined);
      present(scene.stage);
    };

    // 先画首帧并标记就绪，端到端测试以此等待画布可用。
    drawFrame();
    canvas.dataset.sceneReady = "true";

    // 上一次动画回调的时间戳（毫秒），首帧为 0 表示还没开始计时。
    let lastTimeMs = 0;
    // 下一次切水面帧的时间点，从启动后 140ms 开始。
    let nextWaterSwitchMs = performance.now() + WATER_FRAME_INTERVAL_MS;
    const animate = (nowMs: number): void => {
      // 已卸载就不再继续请求下一帧。
      if (disposed) return;
      // 单帧步进上限 0.1 秒：切回标签页时不让相机一下跳出很远。
      const dt =
        lastTimeMs === 0 ? 0 : Math.min((nowMs - lastTimeMs) / 1000, MAX_FRAME_SECONDS);
      lastTimeMs = nowMs;
      // 场景合成内部按 camera.quantizedOrigin 取整，亚像素的相机位置不会落到画布上。
      stepCameraPan(scene.camera, keyboard.input, dt);
      // 到点就切到下一张水面帧；四帧循环，草地与岸线逐像素不动。
      if (nowMs >= nextWaterSwitchMs) {
        currentFrame = frames.length > 0 ? (currentFrame + 1) % frames.length : 0;
        nextWaterSwitchMs = nowMs + WATER_FRAME_INTERVAL_MS;
      }
      drawFrame();
      rafId = window.requestAnimationFrame(animate);
    };
    rafId = window.requestAnimationFrame(animate);
  })();

  return {
    ready,
    dispose() {
      // 重复卸载直接忽略，保证清理逻辑只执行一次。
      if (disposed) return;
      disposed = true;
      // 停掉动画循环并移除窗口缩放监听。
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      // 移除键盘、失焦、指针离开与可见性监听。
      panInput?.dispose();
      // 清掉就绪标记，避免卸载后的画布仍被当作可用。
      delete canvas.dataset.sceneReady;
    },
  };
}
