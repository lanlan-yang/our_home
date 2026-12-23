"""从 ply2d 切片条按多个角度堆叠出转台图与 0° 放大正面图。

ply2d convert --sheet 16 在 0.1.1 里转台帧会逐渐漂移裁切，所以静帧检查先用这个
脚本自己叠切片（仅预览用）。渲染参数沿用 ply2d 默认：squash 0.68、lift 1。

用法：
    python preview.py <stack_dir> [--name NAME] [--dirs 16] [--cols 8]
                      [--scale 4] [--squash 0.68] [--lift 1.0] [--out-dir DIR]
"""

import argparse
import json
import math
from pathlib import Path

from PIL import Image


def render_frame(
    slices: Image.Image,
    sw: int,
    sh: int,
    count: int,
    yaw_deg: float,
    squash: float = 0.68,
    lift: float = 1.0,
) -> Image.Image:
    """把一个角度的整棵精灵堆叠画到透明画布上。"""
    max_h = math.ceil(math.hypot(sw, sh) * squash) + 2
    canvas_w = math.ceil(math.hypot(sw, sh)) + 8
    canvas_h = max_h + math.ceil((count - 1) * lift) + 8
    ground_y = canvas_h - 4
    cx = canvas_w // 2
    canvas = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    for z in range(count):
        # 第 z 片 = 切片条上第 z 个宽 sw 的图块
        tile = slices.crop((z * sw, 0, (z + 1) * sw, sh))
        if tile.getbbox() is None:
            continue
        rotated = tile.rotate(yaw_deg, resample=Image.NEAREST, expand=True)
        rw, rh = rotated.size
        if squash != 1.0:
            rotated = rotated.resize((rw, max(1, round(rh * squash))), Image.NEAREST)
            rw, rh = rotated.size
        px = cx - rw // 2
        # 按旋转后的高度贴地，保证每片底边落在对应抬升高度
        py = ground_y - rh - round(z * lift)
        canvas.alpha_composite(rotated, (px, py))
    return canvas


def resolve_stack_files(stack_dir: Path, name: str | None) -> tuple[dict, Path, str]:
    """从目录里找到 stack.json 并返回 (meta, 切片条路径, manifest 绝对路径)。"""
    if name:
        manifest = stack_dir / f"{name}.stack.json"
    else:
        candidates = list(stack_dir.glob("*.stack.json"))
        if not candidates:
            raise SystemExit(f"no *.stack.json in {stack_dir}")
        manifest = candidates[0]
    if not manifest.exists():
        raise SystemExit(f"missing manifest: {manifest}")
    meta = json.loads(manifest.read_text(encoding="utf-8"))
    meta_dir = manifest.parent
    slices_name = meta.get("files", {}).get("slices") or manifest.name.replace(".stack.json", "_slices.png")
    # stack.json 里的切片路径是相对 manifest 所在目录的
    slices_path = meta_dir / slices_name
    return meta, slices_path, str(manifest)


def load_stack(stack_dir: Path, name: str | None):
    """读取 manifest 与切片条，返回 (meta, slices 图, 名称)。"""
    meta, slices_path, _ = resolve_stack_files(stack_dir, name)
    slices = Image.open(slices_path).convert("RGBA")
    stem = slices_path.name.replace("_slices.png", "")
    return meta, slices, stem


def main() -> None:
    parser = argparse.ArgumentParser(description="堆叠 ply2d 切片生成多角度转台预览")
    parser.add_argument("stack_dir", type=Path, help="ply2d convert 的输出目录")
    parser.add_argument("--name", default=None, help="manifest 前缀，缺省自动找 *.stack.json")
    parser.add_argument("--dirs", type=int, default=16, help="转台角度数（默认 16）")
    parser.add_argument("--cols", type=int, default=8, help="转台拼图列数（默认 8）")
    parser.add_argument("--scale", type=int, default=4, help="转台单格放大倍率（默认 4）")
    parser.add_argument("--squash", type=float, default=0.68, help="俯仰压扁系数")
    parser.add_argument("--lift", type=float, default=1.0, help="切片间距")
    parser.add_argument("--out-dir", type=Path, default=None, help="输出目录，默认同 stack_dir")
    args = parser.parse_args()

    out_dir = args.out_dir or args.stack_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    meta, slices, _ = load_stack(args.stack_dir, args.name)
    count = int(meta["slices"])
    sw = int(meta["size"][0])
    sh = slices.height
    print(f"stack: {count} slices, slice size {sw}x{sh}")

    frames = [
        render_frame(slices, sw, sh, count, d * 360.0 / args.dirs, args.squash, args.lift)
        for d in range(args.dirs)
    ]
    cols = min(args.cols, args.dirs)
    rows = math.ceil(args.dirs / cols)
    fw, fh = frames[0].size
    cell_w, cell_h = fw * args.scale + 6, fh * args.scale + 6
    sheet = Image.new("RGBA", (cols * cell_w + 6, rows * cell_h + 6), (48, 48, 52, 255))
    for i, frame in enumerate(frames):
        big = frame.resize((fw * args.scale, fh * args.scale), Image.NEAREST)
        gx = 6 + (i % cols) * cell_w
        gy = 6 + (i // cols) * cell_h
        sheet.alpha_composite(big, (gx, gy))
    sheet.save(out_dir / "preview_turntable.png")
    print("wrote preview_turntable.png", sheet.size)

    # 单独出 0° 大图做细看
    frames[0].resize((fw * 6, fh * 6), Image.NEAREST).save(out_dir / "preview_front.png")
    print("wrote preview_front.png")


if __name__ == "__main__":
    main()
