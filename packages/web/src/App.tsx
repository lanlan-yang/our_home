import { useEffect, useState, type FormEvent } from 'react';
import { TOWN_HEIGHT, TOWN_NAME, TOWN_WIDTH } from '@our-town/simulation';
import { NICKNAME_MAX_LENGTH, type Resident, type Town } from '@our-town/protocol';
import { ApiRequestError, activateWithCode, fetchHealth, fetchIdentity, fetchTown } from './api.js';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'unauthenticated' }
  | { kind: 'ready'; resident: Resident; town: Town; ready: boolean }
  | { kind: 'failed'; message: string };

export function App(): React.JSX.Element {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        // 先查身份：Cookie 中的会话有效才载入小镇，否则只显示登录页。
        const resident = await fetchIdentity(controller.signal);
        if (resident === null) {
          setState({ kind: 'unauthenticated' });
          return;
        }
        const [town, health] = await Promise.all([
          fetchTown(controller.signal),
          fetchHealth(controller.signal),
        ]);
        setState({ kind: 'ready', resident, town, ready: health.persistence === 'ready' });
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
  }, [reloadToken]);

  const handleActivated = (): void => {
    // 激活成功后重新走一遍身份查询，确认 Cookie 会话已生效。
    setState({ kind: 'loading' });
    setReloadToken((token) => token + 1);
  };

  return (
    <main className="page">
      <header className="page__header">
        <p className="page__eyebrow">
          {state.kind === 'ready' ? '唯一小镇 · 持久存在' : '邀请制小镇 · 只接受登录码'}
        </p>
        <h1 className="page__title">{state.kind === 'ready' ? state.town.name : TOWN_NAME}</h1>
        {state.kind === 'ready' ? (
          <p className="identity">
            当前镇民：<strong>{state.resident.nickname}</strong>
          </p>
        ) : (
          <p className="page__lede">
            请输入管理员发给你的登录码。小镇不开放注册，也没有注册入口。
          </p>
        )}
        {state.kind === 'ready' ? <HealthBadge ready={state.ready} /> : null}
      </header>

      {state.kind === 'loading' ? <p className="notice">正在读取小镇…</p> : null}
      {state.kind === 'failed' ? <p className="notice notice--error">{state.message}</p> : null}
      {state.kind === 'unauthenticated' ? <ActivateForm onActivated={handleActivated} /> : null}

      {state.kind === 'ready' ? (
        <section className="town" aria-label="小镇地块">
          <div
            className="town__ground"
            style={{ aspectRatio: `${String(TOWN_WIDTH)} / ${String(TOWN_HEIGHT)}` }}
          >
            {state.town.plots.map((plot) => (
              <article
                key={plot.id}
                className="plot"
                style={{
                  left: `${String((plot.x / TOWN_WIDTH) * 100)}%`,
                  top: `${String((plot.y / TOWN_HEIGHT) * 100)}%`,
                  width: `${String((plot.width / TOWN_WIDTH) * 100)}%`,
                  height: `${String((plot.height / TOWN_HEIGHT) * 100)}%`,
                }}
              >
                <span className="plot__label">{plot.label}</span>
                <span className="plot__hint">空地块</span>
              </article>
            ))}
          </div>
          <p className="town__footnote">
            共 {state.town.plots.length} 处预设地块。移动、聊天与小屋编辑在后续票里实现。
          </p>
        </section>
      ) : null}
    </main>
  );
}

/** 登录页：只提交一次性登录码；首次激活时再要求设置当前唯一的昵称。 */
function ActivateForm({ onActivated }: { onActivated: () => void }): React.JSX.Element {
  const [code, setCode] = useState('');
  const [nickname, setNickname] = useState('');
  const [needsNickname, setNeedsNickname] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (submitting) {
      return;
    }
    const trimmedCode = code.trim();
    if (trimmedCode === '') {
      setError('请输入登录码');
      return;
    }
    if (needsNickname) {
      const trimmedNickname = nickname.trim();
      if (trimmedNickname === '') {
        setError('请设置一个昵称');
        return;
      }
      if ([...trimmedNickname].length > NICKNAME_MAX_LENGTH) {
        setError(`昵称不超过 ${String(NICKNAME_MAX_LENGTH)} 个字符`);
        return;
      }
    }

    setSubmitting(true);
    setError(null);
    try {
      const input: { code: string; nickname?: string } = { code: trimmedCode };
      if (needsNickname) {
        input.nickname = nickname;
      }
      await activateWithCode(input);
      onActivated();
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.code === 'nickname_required') {
        // 登录码有效但尚未设置昵称：显示昵称输入，不消耗登录码。
        setNeedsNickname(true);
      } else if (caught instanceof ApiRequestError) {
        setError(caught.message);
      } else {
        setError('暂时无法连接小镇，请稍后再试');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="login" aria-label="登录">
      <form className="login__form" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <label className="login__label" htmlFor="login-code">
          一次性登录码
        </label>
        <input
          id="login-code"
          className="login__input"
          name="code"
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
            setNeedsNickname(false);
            setError(null);
          }}
          autoComplete="one-time-code"
          autoCapitalize="characters"
          autoFocus
          spellCheck={false}
          placeholder="例如 ABCD-EFGH-IJKL-MNOP"
          disabled={submitting}
        />

        {needsNickname ? (
          <>
            <label className="login__label" htmlFor="login-nickname">
              设置昵称（首次进入）
            </label>
            <input
              id="login-nickname"
              className="login__input"
              name="nickname"
              value={nickname}
              onChange={(event) => {
                setNickname(event.target.value);
                setError(null);
              }}
              autoComplete="nickname"
              autoFocus
              placeholder={`不超过 ${String(NICKNAME_MAX_LENGTH)} 个字符`}
              disabled={submitting}
            />
            <p className="login__hint">昵称在小镇中唯一，激活后其他镇民都会看到它。</p>
          </>
        ) : null}

        {error !== null ? (
          <p className="notice notice--error login__error" role="alert">
            {error}
          </p>
        ) : null}

        <button type="submit" className="login__submit" disabled={submitting}>
          {submitting ? '正在验证…' : needsNickname ? '完成激活' : '使用登录码进入'}
        </button>
        <p className="login__hint">登录码由管理员发放，7 天内有效且只能成功使用一次。</p>
      </form>
    </section>
  );
}

function HealthBadge({ ready }: { ready: boolean }): React.JSX.Element {
  return ready ? (
    <span className="badge badge--ok">持久化就绪</span>
  ) : (
    <span className="badge badge--bad">持久化未就绪</span>
  );
}
