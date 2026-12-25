import { useState } from 'react';
import type { BakedCharacterId, Resident } from '@our-town/protocol';
import { ApiRequestError, updateAvatar } from './api.js';
import { AvatarPicker } from './AvatarPicker.js';

/** “我的形象”面板属性：初始骨架化身 id、是否允许关闭以及保存成功后的回调。 */
interface AvatarPanelProps {
  initialCharacterId: BakedCharacterId;
  canClose: boolean;
  onClose?: () => void;
  onSaved: (resident: Resident) => void;
}

/** “我的形象”面板：改选已有骨架化身并持久保存，失败时保留当前草稿并给出可读错误。 */
export function AvatarPanel({
  initialCharacterId,
  canClose,
  onClose,
  onSaved,
}: AvatarPanelProps): React.JSX.Element {
  const [draft, setDraft] = useState<BakedCharacterId>(initialCharacterId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (): Promise<void> => {
    if (saving) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const resident = await updateAvatar(draft);
      onSaved(resident);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : '暂时无法保存形象，请稍后再试');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="avatar-panel" role="dialog" aria-modal="true" aria-label="我的形象">
      <header className="avatar-panel__header">
        <div>
          <p className="page__eyebrow">小镇镇民</p>
          <h2 className="avatar-panel__title">我的形象</h2>
          {canClose ? null : (
            <p className="avatar-panel__hint">进入小镇前，请先选择你的骨架化身。</p>
          )}
        </div>
        {canClose && onClose !== undefined ? (
          <button type="button" className="avatar-panel__close" onClick={onClose} disabled={saving}>
            关闭
          </button>
        ) : null}
      </header>
      <div className="avatar-panel__body">
        <AvatarPicker
          value={draft}
          onChange={(next) => {
            setDraft(next);
            setError(null);
          }}
          disabled={saving}
        />
      </div>
      {error !== null ? (
        <p className="notice notice--error avatar-panel__error" role="alert">
          {error}
        </p>
      ) : null}
      <footer className="avatar-panel__footer">
        <button
          type="button"
          className="avatar-panel__save"
          onClick={() => void handleSave()}
          disabled={saving}
        >
          {saving ? '正在保存…' : '保存形象'}
        </button>
      </footer>
    </section>
  );
}
