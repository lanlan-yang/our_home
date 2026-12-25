/**
 * PROTOTYPE (throwaway, #47 exploration): Full-viewport Our Town visual comparison page.
 *
 * Route: `/?prototype=avatar&variant=<baseline|A|B|C|D>`
 * Five variants of the #47 town character (`lowpoly-painter-01` reference subject),
 * switchable in-place inside the real town canvas using the bottom-centre pill or ← / → keys.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { PrototypeSwitcher } from './PrototypeSwitcher.js';
import { mountPrototypeTown, type PrototypeLiveState, type PrototypeTownHandle } from './prototypeTownRunner.js';
import {
  PROTOTYPE_VARIANT_KEYS,
  buildPrototypeVariants,
  parsePrototypeVariantKey,
  type PrototypeVariantInfo,
  type PrototypeVariantKey,
} from './variants.js';
import './prototype.css';

const DIR_LABELS: Record<string, string> = {
  south: '南',
  'south-east': '东南',
  east: '东',
  'north-east': '东北',
  north: '北',
  'north-west': '西北',
  west: '西',
  'south-west': '西南',
};

function MagnifiedPreview({
  variant,
  mode,
  direction,
  blinkPulse,
}: {
  variant: PrototypeVariantInfo;
  mode: 'walk' | 'idle';
  direction: string;
  blinkPulse: number;
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let rafId = 0;
    const img = new Image();
    img.src = variant.atlasUrl;

    const start = (loadedImg: HTMLImageElement): void => {
      if (cancelled) return;
      const m = variant.manifest;
      canvas.width = m.cell.w;
      canvas.height = m.cell.h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const row = Math.max(0, m.directions.indexOf(direction));
      const t0 = performance.now();
      const blinkStart = blinkPulse > 0 ? performance.now() : -10000;

      const draw = (now: number): void => {
        if (cancelled) return;
        const elapsed = (now - t0) / 1000;
        let col = 0;
        if (mode === 'walk') {
          col = m.clips.walk.start + (Math.floor(elapsed * m.clips.walk.fps) % m.clips.walk.count);
        } else if (m.clips.idle) {
          const isForcedBlink = blinkPulse > 0 && now - blinkStart < 300;
          const period = m.clips.blink?.intervalMs ?? 3400;
          const dur = m.clips.blink?.durationMs ?? 140;
          const isAutoBlink = Boolean(m.clips.blink) && ((now - t0) % period) > period - dur;
          if ((isForcedBlink || isAutoBlink) && m.clips.blink) {
            col = m.clips.blink.col;
          } else {
            col = m.clips.idle.start + (Math.floor(elapsed * m.clips.idle.fps) % m.clips.idle.count);
          }
        } else {
          col = 0;
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(
          loadedImg,
          col * m.cell.w,
          row * m.cell.h,
          m.cell.w,
          m.cell.h,
          0,
          0,
          m.cell.w,
          m.cell.h,
        );
        rafId = window.requestAnimationFrame(draw);
      };
      rafId = window.requestAnimationFrame(draw);
    };

    if (img.complete && img.naturalWidth > 0) {
      start(img);
    } else {
      img.onload = () => { start(img); };
    }
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [variant, mode, direction, blinkPulse]);

  return <canvas ref={canvasRef} aria-label={`${variant.shortLabel} 放大预览`} />;
}

export function AvatarStylePrototype(): React.JSX.Element {
  const variants = useMemo(() => buildPrototypeVariants(), []);
  const [current, setCurrent] = useState<PrototypeVariantKey>(() =>
    parsePrototypeVariantKey(new URLSearchParams(window.location.search).get('variant')),
  );
  const [previewMode, setPreviewMode] = useState<'walk' | 'idle'>('idle');
  const [previewDir, setPreviewDir] = useState<string>('south');
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [blinkPulse, setBlinkPulse] = useState(0);
  const [liveState, setLiveState] = useState<PrototypeLiveState>({
    variant: current,
    direction: 'south',
    clip: 'idle',
    frame: 0,
    x: 944,
    y: 129,
  });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handleRef = useRef<PrototypeTownHandle | null>(null);

  const selectVariant = (next: PrototypeVariantKey): void => {
    setCurrent(next);
    const params = new URLSearchParams(window.location.search);
    params.set('prototype', 'avatar');
    params.set('variant', next);
    window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handle = mountPrototypeTown(canvas, variants[current], setLiveState);
    handleRef.current = handle;
    void handle.ready.catch((err: unknown) => {
      console.error('原型画布启动失败', err);
    });
    return () => {
      handleRef.current = null;
      handle.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variants]);

  useEffect(() => {
    handleRef.current?.setVariant(variants[current]);
  }, [current, variants]);

  const active = variants[current];
  const baseline = variants.baseline;

  return (
    <main className="proto-screen" aria-label="角色风格探索原型">
      <div className="proto-stage">
        <canvas ref={canvasRef} className="proto-canvas" aria-label="小镇原型画布" />
      </div>

      <section className="proto-hud" aria-label="当前方案状态">
        <p className="proto-hud__eyebrow">PROTOTYPE · #47 人物风格探索</p>
        <h1 className="proto-hud__title">{active.title}</h1>
        <p className="proto-hud__pipeline">{active.pipeline}</p>
        <div className="proto-hud__state">
          <span className="proto-chip">{active.manifest.cell.w}×{active.manifest.cell.h}</span>
          <span className="proto-chip">{DIR_LABELS[liveState.direction] ?? liveState.direction}</span>
          <span className="proto-chip">{liveState.clip} #{liveState.frame}</span>
          <span className="proto-chip">({liveState.x}, {liveState.y})</span>
        </div>
        <p className="proto-hint">WASD 走动 · ← / → 切换方案 · 停下自动呼吸眨眼</p>
      </section>

      {inspectorOpen ? (
        <aside className="proto-inspector" aria-label="对比检视面板">
          <div className="proto-inspector__header">
            <h2 className="proto-inspector__heading">放大 A/B 对比（草地底）</h2>
            <button
              type="button"
              className="proto-toggle"
              onClick={() => { setInspectorOpen(false); }}
            >
              收起
            </button>
          </div>

          <div className="proto-compare">
            <div className="proto-preview-box">
              <MagnifiedPreview variant={baseline} mode={previewMode} direction={previewDir} blinkPulse={0} />
              <span className="proto-preview-box__cap">现状 0.5×</span>
            </div>
            <div className="proto-preview-box">
              <MagnifiedPreview variant={active} mode={previewMode} direction={previewDir} blinkPulse={blinkPulse} />
              <span className="proto-preview-box__cap">{active.key}</span>
            </div>
          </div>

          <div className="proto-controls">
            <button
              type="button"
              className={`proto-btn${previewMode === 'walk' ? ' proto-btn--active' : ''}`}
              onClick={() => { setPreviewMode('walk'); }}
            >
              走路
            </button>
            <button
              type="button"
              className={`proto-btn${previewMode === 'idle' ? ' proto-btn--active' : ''}`}
              onClick={() => { setPreviewMode('idle'); }}
            >
              待机
            </button>
            <button
              type="button"
              className="proto-btn"
              disabled={!active.manifest.clips.blink}
              onClick={() => {
                setPreviewMode('idle');
                setBlinkPulse((n) => n + 1);
                handleRef.current?.triggerBlink();
              }}
            >
              眨眼一次
            </button>
          </div>

          <div className="proto-dirs">
            {active.manifest.directions.map((d) => (
              <button
                key={d}
                type="button"
                className={`proto-btn${previewDir === d ? ' proto-btn--active' : ''}`}
                onClick={() => {
                  setPreviewDir(d);
                  handleRef.current?.setFacing(d);
                }}
              >
                {DIR_LABELS[d] ?? d}
              </button>
            ))}
          </div>

          <div className="proto-notes">
            <div className="proto-notes__label">亮点</div>
            <ul>
              {active.pros.map((p) => <li key={p}>{p}</li>)}
            </ul>
            <div className="proto-notes__label proto-notes__label--warn">取舍</div>
            <ul>
              {active.tradeoffs.map((t) => <li key={t}>{t}</li>)}
            </ul>
          </div>
        </aside>
      ) : (
        <button
          type="button"
          className="proto-toggle proto-collapsed"
          onClick={() => { setInspectorOpen(true); }}
        >
          展开对比面板
        </button>
      )}

      <PrototypeSwitcher
        keys={PROTOTYPE_VARIANT_KEYS}
        variants={variants}
        current={current}
        onSelect={selectVariant}
      />
    </main>
  );
}
