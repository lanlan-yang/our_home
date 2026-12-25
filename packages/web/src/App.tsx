import { useEffect, useState, type FormEvent } from 'react';
import { TOWN_NAME } from '@our-town/simulation';
import {
  DEFAULT_BAKED_CHARACTER_ID,
  NICKNAME_MAX_LENGTH,
  normalizeNickname,
  type BakedCharacterId,
  type Resident,
  type Town,
} from '@our-town/protocol';
import { ApiRequestError, activateWithCode, fetchHealth, fetchIdentity, fetchTown } from './api.js';
import { AvatarPanel } from './AvatarPanel.js';
import { AvatarPicker } from './AvatarPicker.js';
import { AvatarStylePrototype } from './prototype/AvatarStylePrototype.js';
import { TownCanvas } from './TownCanvas.js';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'unauthenticated' }
  | { kind: 'ready'; resident: Resident; town: Town; ready: boolean }
  | { kind: 'failed'; message: string };

export function App(): React.JSX.Element {
  // PROTOTYPE (throwaway, #47 exploration): DEV-only route bypass for live avatar comparison.
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).get('prototype') === 'avatar') {
    return <AvatarStylePrototype />;
  }
  return <TownApp />;
}

function TownApp(): React.JSX.Element {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [reloadToken, setReloadToken] = useState(0);
  const [profileOpen, setProfileOpen] = useState(false);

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
        // 每次加载身份后重置面板开关；未选化身的镇民由下方 avatar === null 分支直接拦在镇外。
        setProfileOpen(false);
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
    setProfileOpen(false);
    setState({ kind: 'loading' });
    setReloadToken((token) => token + 1);
  };

  // 进入小镇前先检查是否已完成骨架化身选择：迁移后 avatar 为 NULL 的老镇民必须补选完才进镇。
  if (state.kind === 'ready') {
    if (state.resident.avatar === null) {
      return (
        <main className="page" aria-label="补选化身">
          <AvatarPanel
            initialCharacterId={DEFAULT_BAKED_CHARACTER_ID}
            canClose={false}
            onSaved={(resident) => {
              setState({ ...state, resident });
              setProfileOpen(false);
            }}
          />
        </main>
      );
    }

    return (
      <main className="town-screen" aria-label="小镇">
        <div className="town-screen__stage">
          <TownCanvas avatar={state.resident.avatar} />
        </div>
        <div className="town-hud">
          <p className="page__eyebrow">唯一小镇 · 持久存在</p>
          <h1 className="town-hud__title">{state.town.name}</h1>
          <div className="town-hud__meta">
            <p className="identity">
              当前镇民：<strong>{state.resident.nickname}</strong>
            </p>
            <HealthBadge ready={state.ready} />
          </div>
          <button
            type="button"
            className="town-hud__profile"
            onClick={() => {
              setProfileOpen(true);
            }}
          >
            我的形象
          </button>
        </div>
        <p className="town-hud__hint">WASD / 方向键走动</p>
        {profileOpen ? (
          <AvatarPanel
            initialCharacterId={state.resident.avatar}
            canClose
            onClose={() => {
              setProfileOpen(false);
            }}
            onSaved={(resident) => {
              setState({ ...state, resident });
              setProfileOpen(false);
            }}
          />
        ) : null}
      </main>
    );
  }

  return (
    <main className="page">
      <header className="page__header">
        <p className="page__eyebrow">邀请制小镇 · 只接受登录码</p>
        <h1 className="page__title">{TOWN_NAME}</h1>
        <p className="page__lede">
          请输入管理员发给你的登录码。小镇不开放注册，也没有注册入口。
        </p>
      </header>

      {state.kind === 'loading' ? <p className="notice">正在读取小镇…</p> : null}
      {state.kind === 'failed' ? <p className="notice notice--error">{state.message}</p> : null}
      {state.kind === 'unauthenticated' ? <ActivateForm onActivated={handleActivated} /> : null}
    </main>
  );
}

/** 登录页：只提交一次性登录码；首次激活时再要求设置唯一昵称并完成化身选择。 */
function ActivateForm({ onActivated }: { onActivated: () => void }): React.JSX.Element {
  const [code, setCode] = useState('');
  const [nickname, setNickname] = useState('');
  const [needsNickname, setNeedsNickname] = useState(false);
  const [needsAvatar, setNeedsAvatar] = useState(false);
  const [avatar, setAvatar] = useState<BakedCharacterId>(DEFAULT_BAKED_CHARACTER_ID);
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
      const normalized = normalizeNickname(nickname);
      if (normalized === null) {
        setError(`昵称不能为空，且不超过 ${String(NICKNAME_MAX_LENGTH)} 个字符`);
        return;
      }
    }

    setSubmitting(true);
    setError(null);
    try {
      const input: { code: string; nickname?: string; avatar?: BakedCharacterId } = {
        code: trimmedCode,
      };
      if (needsNickname) {
        input.nickname = nickname;
      }
      if (needsAvatar) {
        input.avatar = avatar;
      }
      await activateWithCode(input);
      onActivated();
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.code === 'nickname_required') {
        // 登录码有效但尚未设置昵称：首次激活要同时填写昵称并完成化身选择，不消耗登录码。
        setNeedsNickname(true);
        setNeedsAvatar(true);
      } else if (caught instanceof ApiRequestError && caught.code === 'avatar_required') {
        // 已有昵称但还没有化身选择的镇民，补选形象后才能进入。
        setNeedsAvatar(true);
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
      <form
        className={`login__form${needsAvatar ? ' login__form--avatar' : ''}`}
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
      >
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
            setNeedsAvatar(false);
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

        {needsAvatar ? (
          <section className="login__avatar" aria-label="选择化身">
            <p className="login__avatar-title">选择你的化身</p>
            <AvatarPicker value={avatar} onChange={setAvatar} disabled={submitting} />
          </section>
        ) : null}

        {error !== null ? (
          <p className="notice notice--error login__error" role="alert">
            {error}
          </p>
        ) : null}

        <button type="submit" className="login__submit" disabled={submitting}>
          {submitting
            ? '正在验证…'
            : needsNickname
              ? '完成激活'
              : needsAvatar
                ? '保存形象并进入'
                : '使用登录码进入'}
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
