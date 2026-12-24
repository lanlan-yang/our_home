/**
 * 分层化身预览绘制：把叠好的 40×56 成品图按原始像素写进预览画布，
 * 页面用最近邻 CSS 放大，保证桌面与手机上的预览与运行渲染是同一套身份特征。
 */
import type { RgbaImage } from "ply2d";
import { AVATAR_CANVAS_HEIGHT, AVATAR_CANVAS_WIDTH } from "./avatar";

/** 把叠层成品图写入预览画布；画布内部尺寸固定为 40×56，由 CSS 做整数倍像素放大。 */
export function drawAvatarPreview(canvas: HTMLCanvasElement, image: RgbaImage): void {
  if (image.width !== AVATAR_CANVAS_WIDTH || image.height !== AVATAR_CANVAS_HEIGHT) {
    throw new RangeError(
      `化身预览画布必须是 ${AVATAR_CANVAS_WIDTH}x${AVATAR_CANVAS_HEIGHT}，收到 ${image.width}x${image.height}`,
    );
  }
  canvas.width = AVATAR_CANVAS_WIDTH;
  canvas.height = AVATAR_CANVAS_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("浏览器不支持 2D 画布");
  // 复制成独立 ImageData 再一次性写入，透明底保留，叠放结果不走任何缩放或滤波。
  ctx.putImageData(
    new ImageData(new Uint8ClampedArray(image.data), AVATAR_CANVAS_WIDTH, AVATAR_CANVAS_HEIGHT),
    0,
    0,
  );
}
