/**
 * 俯视小镇浏览器侧的画布工具：加载 RGBA 素材、把场景 stage 的像素写回页面 canvas。
 */
import type { RgbaImage, Stage } from "ply2d";

/** 取画布的 2D 上下文；浏览器不支持 canvas 时抛出统一错误。 */
function require2dContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  // 没有 2D 上下文通常说明浏览器不支持 canvas，直接抛错交给上层处理。
  if (!ctx) throw new Error("浏览器不支持 2D 画布");
  return ctx;
}

/** 从 URL 加载 PNG 并解码成 RGBA 像素数据，供地面帧与后续精灵共用。 */
export async function loadRgbaImage(url: string): Promise<RgbaImage> {
  // 用 Image 元素解码浏览器已经支持的 PNG。
  const image = new Image();
  image.src = url;
  await image.decode();

  // 画到离屏 canvas 上，取回按 RGBA 排列的原始像素。
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = require2dContext(canvas);
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { width: canvas.width, height: canvas.height, data: pixels.data };
}

/**
 * 创建一个把 stage 像素写回页面 canvas 的展示函数。
 * 复用同一份 ImageData，逐帧只做像素拷贝，适合动画循环里反复调用；
 * 全屏自适应改变逻辑分辨率时，会按新 stage 尺寸重建 ImageData。
 */
export function createStagePresenter(canvas: HTMLCanvasElement): (stage: Stage) => void {
  const ctx = require2dContext(canvas);
  // 页面画布与逻辑画布同尺寸，先分配一次 ImageData 供每帧复用。
  let image = ctx.createImageData(canvas.width, canvas.height);
  return (stage) => {
    // 自适应窗口改变逻辑分辨率后，画布与 ImageData 都要跟着 stage 尺寸重建。
    if (canvas.width !== stage.aw || canvas.height !== stage.ah) {
      canvas.width = stage.aw;
      canvas.height = stage.ah;
      image = ctx.createImageData(stage.aw, stage.ah);
    } else if (image.width !== stage.aw || image.height !== stage.ah) {
      image = ctx.createImageData(stage.aw, stage.ah);
    }
    // stage.buf32 是 32 位像素缓冲，按字节视图整块拷进 ImageData。
    const pixels = stage.buf32;
    image.data.set(new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength));
    ctx.putImageData(image, 0, 0);
  };
}
