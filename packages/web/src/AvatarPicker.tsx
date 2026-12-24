import { useEffect, useRef } from 'react';
import type { AvatarSelection } from '@our-town/protocol';
import {
  AVATAR_CANVAS_HEIGHT,
  AVATAR_CANVAS_WIDTH,
  AVATAR_FACIAL_HAIRS,
  AVATAR_HAIR_COLORS,
  AVATAR_HAIR_STYLES,
  AVATAR_HEADWEAR,
  AVATAR_OUTFIT_COLORS,
  AVATAR_OUTFITS,
  drawAvatarPreview,
  loadLayeredAvatarImage,
} from '@our-town/town-view';

/** 化身选择的六个字段名，供分组表与变更回调共用以保持类型约束。 */
type SelectionKey = keyof AvatarSelection;

/** 一个单选分组：字段名、中文标题与目录选项。 */
interface PickerGroup {
  key: SelectionKey;
  label: string;
  options: readonly { id: string; label: string }[];
}

/** 选择面板的固定分组顺序：与叠放顺序一致，先定发型与胡须，再配头饰、服装与主色。 */
const PICKER_GROUPS: readonly PickerGroup[] = [
  { key: 'hairStyle', label: '发型', options: AVATAR_HAIR_STYLES },
  { key: 'hairColor', label: '自然发色', options: AVATAR_HAIR_COLORS },
  { key: 'facialHair', label: '胡须', options: AVATAR_FACIAL_HAIRS },
  { key: 'headwear', label: '头饰', options: AVATAR_HEADWEAR },
  { key: 'outfit', label: '小镇服装', options: AVATAR_OUTFITS },
  { key: 'outfitColor', label: '衣服主色', options: AVATAR_OUTFIT_COLORS },
];

/** 化身预览画布：异步加载并叠好所选层，按 40×56 原始像素写入画布，CSS 负责整数倍放大。 */
function AvatarPreview({ selection }: { selection: AvatarSelection }): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    void loadLayeredAvatarImage(selection)
      .then((image) => {
        if (cancelled || canvasRef.current === null) {
          return;
        }
        drawAvatarPreview(canvasRef.current, image);
      })
      .catch((error: unknown) => {
        console.error('化身预览绘制失败', error);
      });
    return () => {
      cancelled = true;
    };
  }, [selection]);

  return (
    <div className="avatar-preview">
      <canvas
        ref={canvasRef}
        className="avatar-preview__canvas"
        width={AVATAR_CANVAS_WIDTH}
        height={AVATAR_CANVAS_HEIGHT}
        data-avatar-preview="true"
        aria-label="化身预览"
      />
    </div>
  );
}

/** 分层化身选择器：左侧实时预览，右侧按目录分组选择发型、发色、胡须、头饰、服装与主色。 */
export function AvatarPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: AvatarSelection;
  onChange: (next: AvatarSelection) => void;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <div className="avatar-picker">
      <div className="avatar-picker__preview">
        <AvatarPreview selection={value} />
      </div>
      <div className="avatar-picker__groups">
        {PICKER_GROUPS.map((group) => (
          <fieldset className="avatar-group" key={group.key}>
            <legend className="avatar-group__legend">{group.label}</legend>
            <div className="avatar-group__options">
              {group.options.map((option) => {
                const selected = value[group.key] === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    className={`avatar-option${selected ? ' avatar-option--selected' : ''}`}
                    aria-pressed={selected}
                    data-field={group.key}
                    data-option={option.id}
                    disabled={disabled}
                    onClick={() => {
                      onChange({ ...value, [group.key]: option.id } as AvatarSelection);
                    }}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
    </div>
  );
}
