import { useEffect, useRef, useState } from 'react';
import type { BakedCharacterId } from '@our-town/protocol';
import {
  BAKED_CHARACTER_CATALOG,
  BAKED_CHARACTER_DIRECTION_LABELS,
  BAKED_CHARACTER_DIRECTIONS,
  drawBakedCharacterFrame,
  loadBakedCharacter,
  mountBakedCharacterPreview,
  type BakedCharacterDirection,
  type BakedCharacterPreviewHandle,
} from '@our-town/town-view';

/** 预览画布逻辑尺寸：与 5 个骨架化身 character.json 的 48×64 单元格一致，CSS 做 3× 整数放大。 */
const PREVIEW_WIDTH = 48;
const PREVIEW_HEIGHT = 64;

/** 骨架化身动态预览：与小镇运行渲染加载同一份 atlas 与 character.json，播放 8 向 × 8 帧走路循环。 */
function AvatarPreview({
  characterId,
  direction,
  onDirectionChange,
  disabled,
}: {
  characterId: BakedCharacterId;
  direction: BakedCharacterDirection;
  onDirectionChange: (next: BakedCharacterDirection) => void;
  disabled: boolean;
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handleRef = useRef<BakedCharacterPreviewHandle | null>(null);
  const directionRef = useRef<BakedCharacterDirection>(direction);
  directionRef.current = direction;

  useEffect(() => {
    let cancelled = false;
    void loadBakedCharacter(characterId)
      .then((character) => {
        if (cancelled || canvasRef.current === null) {
          return;
        }
        if (handleRef.current === null) {
          handleRef.current = mountBakedCharacterPreview(canvasRef.current, character, {
            direction: directionRef.current,
          });
        } else {
          handleRef.current.setCharacter(character);
        }
      })
      .catch((error: unknown) => {
        console.error('化身预览绘制失败', error);
      });
    return () => {
      cancelled = true;
    };
  }, [characterId]);

  useEffect(() => {
    handleRef.current?.setDirection(direction);
  }, [direction]);

  useEffect(() => {
    return () => {
      handleRef.current?.dispose();
      handleRef.current = null;
    };
  }, []);

  return (
    <div className="avatar-preview">
      <div className="avatar-preview__stage">
        <canvas
          ref={canvasRef}
          className="avatar-preview__canvas"
          width={PREVIEW_WIDTH}
          height={PREVIEW_HEIGHT}
          data-avatar-preview="true"
          aria-label="化身预览"
        />
      </div>
      <div className="avatar-preview__directions" role="group" aria-label="预览朝向">
        {BAKED_CHARACTER_DIRECTIONS.map((dir) => {
          const active = direction === dir;
          return (
            <button
              key={dir}
              type="button"
              className={`avatar-direction${active ? ' avatar-direction--selected' : ''}`}
              aria-pressed={active}
              data-preview-direction={dir}
              disabled={disabled}
              onClick={() => {
                onDirectionChange(dir);
              }}
            >
              {BAKED_CHARACTER_DIRECTION_LABELS[dir]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 卡片里的静态缩略图：读取同一份烘焙帧表的朝南第 0 帧，不带 data-avatar-preview 标记。 */
function AvatarThumbnail({ characterId }: { characterId: BakedCharacterId }): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    void loadBakedCharacter(characterId)
      .then((character) => {
        if (cancelled || canvasRef.current === null) {
          return;
        }
        drawBakedCharacterFrame(canvasRef.current, character, 'south', 0);
      })
      .catch((error: unknown) => {
        console.error('化身缩略图绘制失败', error);
      });
    return () => {
      cancelled = true;
    };
  }, [characterId]);

  return (
    <canvas
      ref={canvasRef}
      className="avatar-card__thumb"
      width={PREVIEW_WIDTH}
      height={PREVIEW_HEIGHT}
      aria-hidden="true"
    />
  );
}

/** 骨架化身选择器：左侧/上方 8 向走路动态预览，右侧/下方 5 个完整骨架化身卡片。 */
export function AvatarPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: BakedCharacterId;
  onChange: (next: BakedCharacterId) => void;
  disabled?: boolean;
}): React.JSX.Element {
  const [direction, setDirection] = useState<BakedCharacterDirection>('south');

  return (
    <div className="avatar-picker">
      <div className="avatar-picker__preview">
        <AvatarPreview
          characterId={value}
          direction={direction}
          onDirectionChange={setDirection}
          disabled={disabled}
        />
      </div>
      <fieldset className="avatar-catalog">
        <legend className="avatar-group__legend">选择骨架化身</legend>
        <div className="avatar-catalog__grid">
          {BAKED_CHARACTER_CATALOG.map((item) => {
            const selected = value === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`avatar-card${selected ? ' avatar-card--selected' : ''}`}
                aria-pressed={selected}
                data-avatar-id={item.id}
                disabled={disabled}
                onClick={() => {
                  onChange(item.id);
                }}
              >
                <AvatarThumbnail characterId={item.id} />
                <span className="avatar-card__label">{item.label}</span>
              </button>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}
