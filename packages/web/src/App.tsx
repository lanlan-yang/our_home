import { useEffect, useState } from 'react';
import { TOWN_NAME, WORLD_HEIGHT, WORLD_WIDTH } from '@our-town/simulation';
import type { Town } from '@our-town/protocol';
import { fetchHealth, fetchTown } from './api.js';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; town: Town; ready: boolean }
  | { kind: 'failed'; message: string };

export function App(): React.JSX.Element {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const [town, health] = await Promise.all([
          fetchTown(controller.signal),
          fetchHealth(controller.signal),
        ]);
        setState({ kind: 'ready', town, ready: health.persistence === 'ready' });
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }
        setState({ kind: 'failed', message: error instanceof Error ? error.message : String(error) });
      }
    })();
    return () => {
      controller.abort();
    };
  }, []);

  return (
    <main className="page">
      <header className="page__header">
        <p className="page__eyebrow">唯一小镇 · 持久存在</p>
        <h1 className="page__title">{state.kind === 'ready' ? state.town.name : TOWN_NAME}</h1>
        <p className="page__lede">
          这是小镇的空壳：名称与固定的小屋地块来自持久化数据库，刷新后仍然是同一座小镇。
        </p>
        <HealthBadge state={state} />
      </header>

      {state.kind === 'loading' ? <p className="notice">正在读取小镇…</p> : null}
      {state.kind === 'failed' ? <p className="notice notice--error">{state.message}</p> : null}

      {state.kind === 'ready' ? (
        <section className="town" aria-label="小镇地块">
          <div
            className="town__ground"
            style={{ aspectRatio: `${String(WORLD_WIDTH)} / ${String(WORLD_HEIGHT)}` }}
          >
            {state.town.plots.map((plot) => (
              <article
                key={plot.id}
                className="plot"
                style={{
                  left: `${String((plot.x / WORLD_WIDTH) * 100)}%`,
                  top: `${String((plot.y / WORLD_HEIGHT) * 100)}%`,
                  width: `${String((plot.width / WORLD_WIDTH) * 100)}%`,
                  height: `${String((plot.height / WORLD_HEIGHT) * 100)}%`,
                }}
              >
                <span className="plot__label">{plot.label}</span>
                <span className="plot__hint">空地块</span>
              </article>
            ))}
          </div>
          <p className="town__footnote">
            共 {state.town.plots.length} 处预设地块。登录、走动、聊天与小屋布置在后续票里实现。
          </p>
        </section>
      ) : null}
    </main>
  );
}

function HealthBadge({ state }: { state: LoadState }): React.JSX.Element {
  if (state.kind === 'loading') {
    return <span className="badge">健康检查中…</span>;
  }
  if (state.kind === 'failed') {
    return <span className="badge badge--bad">服务不可用</span>;
  }
  return state.ready ? (
    <span className="badge badge--ok">持久化就绪</span>
  ) : (
    <span className="badge badge--bad">持久化未就绪</span>
  );
}
