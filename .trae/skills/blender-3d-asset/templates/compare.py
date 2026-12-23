"""把堆叠结果按 1:1 像素与现有精灵、参考图并排对比。

用法：
    python compare.py --stack-dir <out48 目录> --old <现有精灵 sprite.png> [--name NAME]
                      [--ref <参考图>] [--out-dir DIR] [--scale 5] [--bg 8aa21c]
"""

import argparse
from pathlib import Path

from PIL import Image

from preview import load_stack, render_frame


def crop(img: Image.Image) -> Image.Image:
    """裁掉四周透明/纯空边，只留内容包围盒。"""
    box = img.getbbox()
    return img.crop(box) if box else img


def main() -> None:
    parser = argparse.ArgumentParser(description="1:1 并排对比堆叠精灵与现有精灵/参考图")
    parser.add_argument("--stack-dir", type=Path, required=True, help="ply2d 输出目录（建议 48 分辨率那档）")
    parser.add_argument("--name", default=None, help="manifest 前缀，缺省自动找 *.stack.json")
    parser.add_argument("--old", type=Path, required=True, help="现有精灵 sprite.png 路径")
    parser.add_argument("--ref", type=Path, default=None, help="可选：参考单件图，缩到 48px 放进对比")
    parser.add_argument("--out-dir", type=Path, default=None, help="输出目录，默认同 stack-dir")
    parser.add_argument("--scale", type=int, default=5, help="放大倍率输出文件名用（默认 5）")
    parser.add_argument("--bg", default="8aa21c", help="底色（草地亮绿 #8aa21c）")
    args = parser.parse_args()

    out_dir = args.out_dir or args.stack_dir
    out_dir.mkdir(parents=True, exist_ok=True)

    meta, slices, _ = load_stack(args.stack_dir, args.name)
    count = int(meta["slices"])
    sw = int(meta["size"][0])
    sh = slices.height
    frame = crop(render_frame(slices, sw, sh, count, 0.0))

    old = crop(Image.open(args.old).convert("RGBA"))
    items = [old, frame]
    if args.ref:
        ref = Image.open(args.ref).convert("RGBA")
        ref.thumbnail((48, 48), Image.NEAREST)
        items.append(crop(ref))

    print("sizes:", " | ".join(f"{img.width}x{img.height}" for img in items))
    bg = tuple(int(args.bg[i : i + 2], 16) for i in (0, 2, 4)) + (255,)
    pad = 6
    w = sum(img.width for img in items) + pad * (len(items) + 1)
    h = max(img.height for img in items) + pad * 2
    canvas = Image.new("RGBA", (w, h), bg)
    x = pad
    for img in items:  # 从左到右：现有精灵 | 新堆叠结果 | 参考图
        canvas.alpha_composite(img, (x, h - pad - img.height))
        x += img.width + pad
    canvas.save(out_dir / "compare_1x.png")
    canvas.resize((w * args.scale, h * args.scale), Image.NEAREST).save(
        out_dir / f"compare_{args.scale}x.png"
    )
    print(f"wrote compare_1x.png / compare_{args.scale}x.png", canvas.size)


if __name__ == "__main__":
    main()
