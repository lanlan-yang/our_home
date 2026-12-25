/**
 * PROTOTYPE (throwaway, #47 exploration): Floating bottom-centre variant switcher pill.
 * Cycles variants with ← / → buttons or keyboard arrows and persists `?variant=` in the URL.
 */
import { useEffect } from 'react';
import type { PrototypeVariantInfo, PrototypeVariantKey } from './variants.js';

export function PrototypeSwitcher({
  keys,
  variants,
  current,
  onSelect,
}: {
  keys: readonly PrototypeVariantKey[];
  variants: Record<PrototypeVariantKey, PrototypeVariantInfo>;
  current: PrototypeVariantKey;
  onSelect: (next: PrototypeVariantKey) => void;
}): React.JSX.Element | null {
  if (!import.meta.env.DEV) {
    return null;
  }

  const idx = Math.max(0, keys.indexOf(current));
  const step = (delta: number): void => {
    const nextIdx = (idx + delta + keys.length) % keys.length;
    const nextKey = keys[nextIdx];
    if (nextKey) onSelect(nextKey);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        step(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        step(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => { window.removeEventListener('keydown', onKeyDown); };
  });

  const info = variants[current];

  return (
    <nav className="proto-switcher" aria-label="原型方案切换">
      <button
        type="button"
        className="proto-switcher__btn"
        aria-label="上一个方案"
        onClick={() => { step(-1); }}
      >
        ←
      </button>
      <div className="proto-switcher__label" data-proto-current={current}>
        <span className="proto-switcher__badge">{current}</span>
        <span className="proto-switcher__name">{info.shortLabel}</span>
        <span className="proto-switcher__count">{idx + 1}/{keys.length}</span>
      </div>
      <button
        type="button"
        className="proto-switcher__btn"
        aria-label="下一个方案"
        onClick={() => { step(1); }}
      >
        →
      </button>
    </nav>
  );
}
