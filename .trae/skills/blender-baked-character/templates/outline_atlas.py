"""System-Python (PIL) post-process: 1px dark outline on every baked frame, pack the
8x8 atlas into the character folder, write character.json + review sheets.

    python .trae/skills/blender-baked-character/templates/outline_atlas.py \
        --char packages/town-view/assets/characters/lowpoly-gardener-01 [--bg 154,181,86]

Reads raw frames from <repo>/.tmp/character-bake/<id>/raw/ (written by templates/bake.py).
Writes <char>/atlas.png, <char>/character.json, and review sheets under raw/review/.
"""
import argparse
import json
import os
from PIL import Image

TEMPLATES = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(TEMPLATES, "..", "..", "..", ".."))


def add_outline(im, color, w, h):
    """Any transparent pixel 4-adjacent to an opaque pixel (alpha>=128) becomes `color`."""
    px = im.load()
    alpha = [[px[x, y][3] >= 128 for x in range(w)] for y in range(h)]
    out = im.copy()
    op = out.load()
    for y in range(h):
        for x in range(w):
            if alpha[y][x]:
                continue
            near = False
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h and alpha[ny][nx]:
                    near = True
                    break
            if near:
                op[x, y] = tuple(color) + (255,)
    return out


def strip(rows, w, h, scale, bg):
    cols = max(len(r) for r in rows)
    im = Image.new("RGBA", (cols * w * scale, len(rows) * h * scale), bg)
    for r, row in enumerate(rows):
        for c, fr in enumerate(row):
            im.alpha_composite(fr.resize((w * scale, h * scale), Image.NEAREST), (c * w * scale, r * h * scale))
    return im


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--char", required=True, help="character folder, e.g. packages/town-view/assets/characters/<id>")
    ap.add_argument("--raw", default=None, help="raw frame dir (default: .tmp/character-bake/<id>/raw)")
    ap.add_argument("--bg", default="154,181,86", help="review sheet background RGB")
    ap.add_argument("--frames", default=None, help="also export outlined single frames into this dir")
    args = ap.parse_args()

    char_dir = os.path.abspath(args.char)
    provisional = os.path.basename(char_dir.rstrip(os.sep))
    if os.path.isfile(os.path.join(char_dir, "character.json")):
        with open(os.path.join(char_dir, "character.json"), "r", encoding="utf-8") as fh:
            provisional = json.load(fh).get("id", provisional)
    raw_dir = os.path.abspath(args.raw) if args.raw else os.path.join(REPO, ".tmp", "character-bake", provisional, "raw")
    with open(os.path.join(raw_dir, "meta.json"), "r", encoding="utf-8") as fh:
        meta = json.load(fh)
    cid = meta["id"]
    w, h = meta["canvas"]
    dirs = meta["directions"]
    nf = meta["frames"]
    outline = meta["outline"]
    bg = tuple(int(c) for c in args.bg.split(",")) + (255,)

    walk = {}
    for d in dirs:
        for f in range(1, nf + 1):
            im = Image.open(os.path.join(raw_dir, "walk", f"{d}_f{f}.png")).convert("RGBA")
            o = add_outline(im, outline, w, h)
            walk[(d, f)] = o
            if args.frames:
                os.makedirs(args.frames, exist_ok=True)
                o.save(os.path.join(args.frames, f"{d}_f{f}.png"))

    atlas = Image.new("RGBA", (nf * w, len(dirs) * h), (0, 0, 0, 0))
    for r, d in enumerate(dirs):
        for f in range(1, nf + 1):
            atlas.paste(walk[(d, f)], ((f - 1) * w, r * h))
    atlas.save(os.path.join(char_dir, "atlas.png"))

    manifest = {
        "id": cid,
        "displayName": meta.get("display_name", cid),
        "atlas": "atlas.png",
        "source": "source/spec.py",
        "cell": {"w": w, "h": h},
        "anchor": {"x": meta["anchor"][0], "y": meta["anchor"][1]},
        "grid": {"columns": nf, "rows": len(dirs)},
        "directions": dirs,
        "frames": nf,
        "fps": meta["fps"],
        "speedPxPerSec": meta["speed_px"],
        "outlineColor": list(outline),
        "partCount": meta.get("part_count"),
        "boneCount": meta.get("bone_count"),
    }
    with open(os.path.join(char_dir, "character.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=2)
        fh.write("\n")

    review = os.path.join(raw_dir, "review")
    os.makedirs(review, exist_ok=True)
    rows = [[walk[(d, f)] for f in range(1, nf + 1)] for d in dirs]
    strip(rows, w, h, 4, bg).save(os.path.join(review, "sheet.png"))
    key = [d for d in ("south", "south-east", "east") if d in dirs]
    strip([rows[dirs.index(d)] for d in key], w, h, 6, bg).save(os.path.join(review, "walk-zoom.png"))

    if os.path.isdir(os.path.join(raw_dir, "static")):
        frames = []
        for d in dirs:
            im = Image.open(os.path.join(raw_dir, "static", f"{d}.png")).convert("RGBA")
            frames.append(add_outline(im, outline, w, h))
        strip([frames], w, h, 6, bg).save(os.path.join(review, "turnaround.png"))

    print("atlas", atlas.size, "->", os.path.join(char_dir, "atlas.png"))
    print("manifest ->", os.path.join(char_dir, "character.json"))
    print("review ->", review)


if __name__ == "__main__":
    main()
