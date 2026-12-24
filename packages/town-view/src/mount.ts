import "ply2d/style.css";
import type { RgbaImage } from "ply2d";
import type { Scene } from "ply2d/scene";
import bridgeSpriteUrl from "../assets/library/bridge-01/sprite.png";
import bushSpriteUrl from "../assets/library/bush-02/sprite.png";
import fenceSpriteUrl from "../assets/library/fence-01/sprite.png";
import flowerSpriteUrl from "../assets/library/flower-01/sprite.png";
import groundFrame0Url from "../assets/library/ground-01/ground-0.png";
import groundFrame1Url from "../assets/library/ground-01/ground-1.png";
import groundFrame2Url from "../assets/library/ground-01/ground-2.png";
import groundFrame3Url from "../assets/library/ground-01/ground-3.png";
import house01SpriteUrl from "../assets/library/house-01/sprite.png";
import house02SpriteUrl from "../assets/library/house-02/sprite.png";
import lanternSpriteUrl from "../assets/library/lantern-01/sprite.png";
import mapleSpriteUrl from "../assets/library/maple-01/sprite.png";
import sakuraSpriteUrl from "../assets/library/sakura-01/sprite.png";
import stoneSpriteUrl from "../assets/library/stone-04/sprite.png";
import stoneVoxelUrl from "../assets/library/stone-04/voxel.png";
import toriiSpriteUrl from "../assets/library/torii-01/sprite.png";
import treeSpriteUrl from "../assets/library/tree-04/sprite.png";
import wellSpriteUrl from "../assets/library/well-01/sprite.png";
import { loadAvatarLookWithFallback, type LoadedAvatarLook } from "./avatar-loader";
import { DEFAULT_AVATAR_LOOK, type AvatarLook } from "./avatar-look";
import { createAvatarView, type AvatarView } from "./avatar-runtime";
import type { AvatarSelection } from "./avatar";
import { snapCameraToTarget } from "./camera";
import { createStagePresenter, loadRgbaImage } from "./canvas";
import {
  MAP_HEIGHT,
  MAP_WIDTH,
  MAX_FRAME_SECONDS,
  TOWN_INITIAL_CAMERA,
  WATER_FRAME_INTERVAL_MS,
} from "./constants";
import { computeAdaptiveView } from "./display";
import { attachKeyboardPanInput, type KeyboardPanInput } from "./input";
import { TOWN_ASSET_IDS, type TownAssetId } from "./layout";
import { createFallingLeaves, leafViewFromCamera, type FallingLeaves } from "./leaves";
import type { TownPropImages } from "./props";
import { createTownScene, populateTownLayout, renderTown } from "./scene";
import { createPlantSway, type PlantSway } from "./sway";

/** 本地预览化身的画布移动速度，与 lowpoly-gardener-01 的 speedPxPerSec=43 一致，走路帧率保持 1 倍。 */
const AVATAR_MOVE_SPEED_PX_PER_SEC = 43;

/**
 * 本地预览化身的渲染缩放：帧表原始人物约 51px 高，与 72px 高的房屋接近；
 * 缩到 0.5 后约 26px 高（约 1.6 格），和房屋、树木与路面比例协调。
 */
const AVATAR_RENDER_SCALE = 0.5;

/** 化身离地图边缘的最小间距，避免贴边时身体被画布裁掉。 */
const AVATAR_MAP_MARGIN = 16;

/** 把值夹在 [min, max] 内；化身到地图边缘时用来停住位置。 */
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** 地面底图的四帧：草地、石板与岸线逐像素相同，只有水面波纹相位不同。 */
const GROUND_FRAME_URLS = [
  groundFrame0Url,
  groundFrame1Url,
  groundFrame2Url,
  groundFrame3Url,
];

/** 13 件素材的浏览器资源地址；石头另带体素烘焙版 voxel.png，其余只有单层 sprite.png。 */
const TOWN_SPRITE_URLS: Record<TownAssetId, { sprite: string; voxel?: string }> = {
  "house-01": { sprite: house01SpriteUrl },
  "house-02": { sprite: house02SpriteUrl },
  "torii-01": { sprite: toriiSpriteUrl },
  "sakura-01": { sprite: sakuraSpriteUrl },
  "maple-01": { sprite: mapleSpriteUrl },
  "tree-04": { sprite: treeSpriteUrl },
  "bush-02": { sprite: bushSpriteUrl },
  "well-01": { sprite: wellSpriteUrl },
  "lantern-01": { sprite: lanternSpriteUrl },
  "bridge-01": { sprite: bridgeSpriteUrl },
  "fence-01": { sprite: fenceSpriteUrl },
  "stone-04": { sprite: stoneSpriteUrl, voxel: stoneVoxelUrl },
  "flower-01": { sprite: flowerSpriteUrl },
};

/** 把 13 件素材的单层精灵与石头的体素烘焙版一起加载好，按素材 id 交给排版表使用。 */
async function loadTownSprites(): Promise<Record<TownAssetId, TownPropImages>> {
  const entries = await Promise.all(
    TOWN_ASSET_IDS.map(async (asset) => {
      const urls = TOWN_SPRITE_URLS[asset];
      // 单层与体素两版并行解码；体素版只在有地址时尝试。
      const [sprite, voxel] = await Promise.all([
        loadRgbaImage(urls.sprite),
        urls.voxel
          ? loadRgbaImage(urls.voxel).catch((error: unknown) => {
              // 体素烘焙图读取失败时退回单层精灵，不让一件小道具拖垮整个场景。
              console.warn("体素烘焙图加载失败，退回单层精灵", error);
              return undefined;
            })
          : Promise.resolve(undefined),
      ]);
      const images: TownPropImages = {
        // 素材来源按配置决定（与 manifest 结论一致）：配了体素地址的石头始终记 four-view，
        // 即使体素图读取失败，也由 resolveTownPropSprite 按 voxel 缺失退回单层。
        volumeSource: urls.voxel ? "four-view" : "sprite",
        sprite,
        voxel,
      };
      return [asset, images] as const;
    }),
  );
  return Object.fromEntries(entries) as Record<TownAssetId, TownPropImages>;
}

/** 建好一个完整可渲染的小镇场景：骨架、排版实体与植物微摆控制器一起就位。 */
function buildTownScene(
  width: number,
  height: number,
  sprites: Record<TownAssetId, TownPropImages>,
): { scene: Scene; sway: PlantSway } {
  // 先按逻辑分辨率建相机骨架，再把 13 件素材按坐标表摆进场景。
  const scene = createTownScene(width, height);
  populateTownLayout(scene, sprites);
  // 给植物建立微摆控制器：预烘焙弯曲帧并先挂中立帧。
  const sway = createPlantSway(scene, sprites);
  return { scene, sway };
}

/** 挂载小镇画布时的本地玩家外观选项：传了化身选择就用所选分层化身，否则用默认骨架化身。 */
export interface MountTownViewOptions {
  /** 镇民已保存的分层化身选择；缺省时沿用默认低模骨架化身。 */
  avatar?: AvatarSelection;
}

/** 挂载句柄：`ready` 在首帧画完并打上就绪标记后完成，卸载时调 `dispose` 清理全部监听与动画。 */
export interface TownViewHandle {
  /** 首帧绘制完成（`data-scene-ready="true"` 已写入）时兑现；致命错误时拒绝。 */
  ready: Promise<void>;
  /** 把本地玩家切换为新的分层化身选择；素材未就绪时留到挂载完成后生效。 */
  setAvatarSelection(selection: AvatarSelection): Promise<void>;
  /** 停止动画循环、移除窗口监听、清掉就绪标记，供 React 卸载时调用。 */
  dispose(): void;
}

/**
 * 把俯视小镇挂到页面画布上：按窗口大小算全屏自适应视图（基准视野 480×270、
 * 整数像素缩放、逻辑分辨率随窗口变化）、加载四帧地面底图与素材以及本地玩家化身、
 * 接上 WASD/方向键走动、跟随相机与每帧合成展示，并返回可卸载的句柄。
 */
export function mountTownView(
  canvas: HTMLCanvasElement,
  options: MountTownViewOptions = {},
): TownViewHandle {
  // 卸载标记：异步加载期间组件被卸载时，后续步骤据此提前退出。
  let disposed = false;
  // 当前动画帧 id，卸载时用 cancelAnimationFrame 停掉循环。
  let rafId = 0;
  // 键盘输入句柄，创建后保存以便卸载时移除监听。
  let panInput: KeyboardPanInput | undefined;

  // 当前自适应视图：初始按窗口尺寸算一次，resize 时重新计算。
  let view = computeAdaptiveView(window.innerWidth, window.innerHeight);
  // 当前场景：resize 导致逻辑分辨率变化时重建，保留相机中心世界坐标。
  let scene: Scene | undefined;
  // 素材加载结果：加载完后 resize 重建场景时直接复用，不重复解码 PNG。
  let sprites: Record<TownAssetId, TownPropImages> | undefined;
  // 当前场景的植物微摆控制器；场景重建时一起重建。
  let sway: PlantSway | undefined;
  // 花瓣与枫叶飘落控制器：不依赖场景，窗口缩放后由每帧步进自动跟随新视野。
  let leaves: FallingLeaves | undefined;
  // 已加载的本地玩家外观（传了镇民选择时是分层化身，否则是默认骨架化身，失败时回退分层）。
  let loadedAvatar: LoadedAvatarLook | undefined;
  // 当前期望的本地玩家外观：页面换形象时更新，挂载收尾按它加载。
  let requestedAvatarLook: AvatarLook =
    options.avatar === undefined
      ? DEFAULT_AVATAR_LOOK
      : { kind: "layered", selection: options.avatar };
  // 外观加载序号：连续换形象时只让最后一次加载结果落地。
  let avatarLoadSeq = 0;
  // 当前场景里的本地玩家化身视图；没有可用素材时为空，小镇照常显示。
  let avatarView: AvatarView | undefined;
  // 本地玩家站位点世界坐标：resize 重建场景时保留，镜头始终跟随它。
  const avatarPosition: { x: number; y: number } = {
    x: TOWN_INITIAL_CAMERA.x,
    y: TOWN_INITIAL_CAMERA.y,
  };

  /** 在指定场景里按当前站位点挂上本地玩家化身；素材未就绪时返回 undefined。 */
  const attachAvatar = (targetScene: Scene): AvatarView | undefined => {
    if (!loadedAvatar) return undefined;
    return createAvatarView(targetScene, loadedAvatar.look, loadedAvatar.images, {
      id: "local-player",
      x: avatarPosition.x,
      y: avatarPosition.y,
      scale: AVATAR_RENDER_SCALE,
    });
  };

  /** 按当前窗口更新画布 CSS/内部尺寸；逻辑分辨率变化且素材就绪时重建场景并保留化身位置。 */
  const applyView = (): void => {
    const next = computeAdaptiveView(window.innerWidth, window.innerHeight);
    view = next;
    // CSS 尺寸 = 逻辑尺寸 × 整数倍率，容器居中裁掉不足 scale 像素的溢出。
    canvas.style.width = `${String(next.cssWidth)}px`;
    canvas.style.height = `${String(next.cssHeight)}px`;
    // 内部像素尺寸跟着逻辑分辨率走；尺寸没变就不动，避免清空正在显示的帧。
    if (canvas.width !== next.logicalWidth || canvas.height !== next.logicalHeight) {
      canvas.width = next.logicalWidth;
      canvas.height = next.logicalHeight;
    }
    // 素材还没加载完时由 ready 流程创建第一个场景。
    if (!sprites) return;
    if (!scene) {
      const built = buildTownScene(next.logicalWidth, next.logicalHeight, sprites);
      scene = built.scene;
      sway = built.sway;
      avatarView = attachAvatar(scene);
      if (avatarView) snapCameraToTarget(scene.camera, avatarPosition.x, avatarPosition.y);
      return;
    }
    // 逻辑分辨率没变（只是 CSS 倍率变化）时不需要重建场景。
    if (scene.stage.aw === next.logicalWidth && scene.stage.ah === next.logicalHeight) return;
    // 重建后在新的场景里按原站位点重建化身，镜头重新对准化身。
    const built = buildTownScene(next.logicalWidth, next.logicalHeight, sprites);
    scene = built.scene;
    sway = built.sway;
    avatarView = attachAvatar(scene);
    if (avatarView) snapCameraToTarget(scene.camera, avatarPosition.x, avatarPosition.y);
  };
  applyView();
  // 窗口尺寸变化时重新算自适应视图，保证始终全屏清晰显示。
  const onResize = (): void => {
    if (!disposed) applyView();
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

    // 加载 13 件素材精灵与石头的体素烘焙版，体素图失败时已在加载函数里退回单层。
    sprites = await loadTownSprites();
    // 加载精灵期间也可能已经卸载，同样提前退出。
    if (disposed) return;

    // 加载本地玩家化身：镇民已保存分层化身选择时加载该选择，否则用默认低模骨架化身；
    // 骨架化身失败时由加载函数回退到 #43 分层化身，连分层也失败时只跳过化身，不影响小镇可看。
    const initialAvatarSeq = ++avatarLoadSeq;
    try {
      const loaded = await loadAvatarLookWithFallback(requestedAvatarLook);
      if (initialAvatarSeq === avatarLoadSeq) loadedAvatar = loaded;
    } catch (error) {
      console.warn("化身素材加载失败，跳过本地玩家化身", error);
    }
    // 加载化身期间也可能已经卸载，同样提前退出。
    if (disposed) return;

    // 建场景骨架、排版实体与植物微摆控制器；逻辑分辨率取当前自适应视图，取景范围随窗口大小变化。
    const built = buildTownScene(view.logicalWidth, view.logicalHeight, sprites);
    scene = built.scene;
    sway = built.sway;
    // 化身以站位点加入场景参与 y 深度排序，镜头对准化身所在位置。
    avatarView = attachAvatar(scene);
    if (avatarView) snapCameraToTarget(scene.camera, avatarPosition.x, avatarPosition.y);
    // 首帧按当前视野铺开花瓣与枫叶颗粒；之后每帧按当前相机可见区域步进。
    leaves = createFallingLeaves(leafViewFromCamera(scene));
    // 先创建把 stage 像素写回页面画布的函数；没有 2D 上下文会在这里拒绝 ready。
    const present = createStagePresenter(canvas);
    // 再接上键盘平移输入，失焦/指针离开时自动清空按键。
    const keyboard = attachKeyboardPanInput();
    panInput = keyboard;

    // 当前显示的水面帧序号，0–3 循环。
    let currentFrame = 0;
    // 合成当前帧并展示到页面画布：没有加载到任何地面帧时传 undefined 走兜底草色。
    const drawFrame = (frameScene: Scene): void => {
      renderTown(
        frameScene,
        frames.length > 0 ? frames[currentFrame % frames.length] : undefined,
        leaves,
      );
      present(frameScene.stage);
    };

    /**
     * 按 WASD/方向键步进本地玩家：屏幕空间按 43px/s 归一化移动，纵向除以 squash 折回世界坐标，
     * 把实际位移速度交给化身动画（保证脚不滑步），镜头随后瞬移跟随并按地图边界夹紧。
     */
    const stepAvatar = (frameScene: Scene, dt: number): void => {
      const dirX = Number(keyboard.input.right) - Number(keyboard.input.left);
      const dirY = Number(keyboard.input.down) - Number(keyboard.input.up);
      const length = Math.hypot(dirX, dirY);
      let vx = 0;
      let vy = 0;
      if (length > 0 && avatarView) {
        // 斜向先归一化，保持 43px/s；纵向换算成世界速度后画布上的纵向位移与横向一致。
        const screenVx = (dirX / length) * AVATAR_MOVE_SPEED_PX_PER_SEC;
        const screenVy = (dirY / length) * AVATAR_MOVE_SPEED_PX_PER_SEC;
        const nextX = clamp(
          avatarPosition.x + screenVx * dt,
          AVATAR_MAP_MARGIN,
          MAP_WIDTH - AVATAR_MAP_MARGIN,
        );
        const nextY = clamp(
          avatarPosition.y + (screenVy / frameScene.camera.squash) * dt,
          AVATAR_MAP_MARGIN,
          MAP_HEIGHT - AVATAR_MAP_MARGIN,
        );
        // 贴边被夹住时按实际位移算速度，交给动画归零避免原地踏步。
        vx = dt > 0 ? (nextX - avatarPosition.x) / dt : 0;
        vy = dt > 0 ? (nextY - avatarPosition.y) / dt : 0;
        avatarPosition.x = nextX;
        avatarPosition.y = nextY;
        avatarView.entity.x = nextX;
        avatarView.entity.y = nextY;
      }
      avatarView?.step(dt, vx, vy);
      if (avatarView) snapCameraToTarget(frameScene.camera, avatarPosition.x, avatarPosition.y);
    };

    // 先画首帧并标记就绪，端到端测试以此等待画布可用。
    drawFrame(scene);
    canvas.dataset.sceneReady = "true";

    // 上一次动画回调的时间戳（毫秒），首帧为 0 表示还没开始计时。
    let lastTimeMs = 0;
    // 累计动画时间（秒）：植物微摆按它推进正弦阵风，避免用系统时间导致步进不可复现。
    let elapsedSeconds = 0;
    // 下一次切水面帧的时间点，从启动后 140ms 开始。
    let nextWaterSwitchMs = performance.now() + WATER_FRAME_INTERVAL_MS;
    const animate = (nowMs: number): void => {
      // 已卸载就不再继续请求下一帧；场景尚未建好也直接跳过。
      if (disposed || !scene) return;
      // 单帧步进上限 0.1 秒：切回标签页时不让相机一下跳出很远。
      const dt =
        lastTimeMs === 0 ? 0 : Math.min((nowMs - lastTimeMs) / 1000, MAX_FRAME_SECONDS);
      lastTimeMs = nowMs;
      elapsedSeconds += dt;
      // 本地玩家走动与镜头跟随：场景合成内部按 camera.quantizedOrigin 取整。
      stepAvatar(scene, dt);
      // 植物微摆：推进 ply2d 灵活道具并切到对应预烘焙弯曲帧。
      sway?.step(elapsedSeconds, dt);
      // 花瓣与枫叶飘落：按当前相机可见区域步进，窗口缩放后自动跟随新视野。
      leaves?.step(dt, leafViewFromCamera(scene));
      // 到点就切到下一张水面帧；四帧循环，草地与岸线逐像素不动。
      if (nowMs >= nextWaterSwitchMs) {
        currentFrame = frames.length > 0 ? (currentFrame + 1) % frames.length : 0;
        nextWaterSwitchMs = nowMs + WATER_FRAME_INTERVAL_MS;
      }
      drawFrame(scene);
      rafId = window.requestAnimationFrame(animate);
    };
    rafId = window.requestAnimationFrame(animate);
  })();

  return {
    ready,
    async setAvatarSelection(selection: AvatarSelection): Promise<void> {
      const look: AvatarLook = { kind: "layered", selection };
      requestedAvatarLook = look;
      const seq = ++avatarLoadSeq;
      let loaded: LoadedAvatarLook;
      try {
        loaded = await loadAvatarLookWithFallback(look);
      } catch (error) {
        console.warn("分层化身素材加载失败，保留原外观", error);
        return;
      }
      if (disposed || seq !== avatarLoadSeq) return;
      loadedAvatar = loaded;
      if (avatarView) {
        avatarView.switchLook(loaded.look, loaded.images);
      } else if (scene) {
        avatarView = attachAvatar(scene);
        if (avatarView) snapCameraToTarget(scene.camera, avatarPosition.x, avatarPosition.y);
      }
    },
    dispose() {
      // 重复卸载直接忽略，保证清理逻辑只执行一次。
      if (disposed) return;
      disposed = true;
      // 停掉动画循环并移除窗口缩放监听。
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      // 移除键盘、失焦、指针离开与可见性监听。
      panInput?.dispose();
      // 把本地玩家化身从当前场景移除。
      avatarView?.dispose();
      avatarView = undefined;
      // 清掉就绪标记，避免卸载后的画布仍被当作可用。
      delete canvas.dataset.sceneReady;
    },
  };
}
