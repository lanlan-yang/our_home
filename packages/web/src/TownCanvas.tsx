import { useEffect, useRef } from 'react';
import { mountTownView, LOGICAL_HEIGHT, LOGICAL_WIDTH } from '@our-town/town-view';

/** 嵌入 React 页面的俯视小镇画布：挂载时启动渲染循环，卸载时清掉监听与动画。 */
export function TownCanvas(): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) {
      return;
    }
    // 挂载交给 @our-town/town-view：内部锁定 320×180、加载地面四帧并接上键盘平移。
    const handle = mountTownView(canvas);
    // 致命挂载错误（例如浏览器没有 2D 画布）只记录并清理监听，不让未处理的 rejection 冒到页面上。
    void handle.ready.catch((error: unknown) => {
      console.error('小镇画布挂载失败', error);
      handle.dispose();
    });
    // 组件卸载或 StrictMode 重放 effect 时停掉动画、移除监听并清理就绪标记。
    return () => {
      handle.dispose();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      id="scene"
      className="ply2d-canvas town__canvas"
      width={LOGICAL_WIDTH}
      height={LOGICAL_HEIGHT}
      aria-label={`${String(LOGICAL_WIDTH)}×${String(LOGICAL_HEIGHT)} 俯视小镇画布`}
    />
  );
}
