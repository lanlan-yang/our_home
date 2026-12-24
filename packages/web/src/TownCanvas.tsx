import { useEffect, useRef } from 'react';
import type { AvatarSelection } from '@our-town/protocol';
import {
  mountTownView,
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  type TownViewHandle,
} from '@our-town/town-view';

/** 嵌入 React 页面的全屏俯视小镇画布：挂载时按窗口自适应启动渲染循环，卸载时清掉监听与动画。 */
export function TownCanvas({ avatar }: { avatar?: AvatarSelection | null }): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handleRef = useRef<TownViewHandle | null>(null);
  // 首次挂载已经用当前化身选择初始化，后续变化才通过句柄热切换，避免重复加载。
  const initialAvatarRef = useRef<AvatarSelection | null | undefined>(avatar);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) {
      return;
    }
    // 挂载交给 @our-town/town-view：全屏自适应视野、加载地面四帧与素材并接上键盘平移。
    const handle =
      avatar == null ? mountTownView(canvas) : mountTownView(canvas, { avatar });
    handleRef.current = handle;
    // 致命挂载错误（例如浏览器没有 2D 画布）只记录并清理监听，不让未处理的 rejection 冒到页面上。
    void handle.ready.catch((error: unknown) => {
      console.error('小镇画布挂载失败', error);
      handle.dispose();
    });
    // 组件卸载或 StrictMode 重放 effect 时停掉动画、移除监听并清理就绪标记。
    return () => {
      handleRef.current = null;
      handle.dispose();
    };
  }, []);

  useEffect(() => {
    if (avatar == null || avatar === initialAvatarRef.current) {
      return;
    }
    initialAvatarRef.current = avatar;
    void handleRef.current?.setAvatarSelection(avatar);
  }, [avatar]);

  return (
    <canvas
      ref={canvasRef}
      id="scene"
      className="ply2d-canvas town__canvas"
      width={LOGICAL_WIDTH}
      height={LOGICAL_HEIGHT}
      aria-label="俯视小镇画布"
    />
  );
}
