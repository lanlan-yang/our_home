"""PROTOTYPE (throwaway, #47 exploration): Post-process raw Blender frames into atlases.

Reads `.tmp/avatar-proto/<key>/raw/` and writes:
  packages/web/src/prototype/assets/<key>/atlas.png
  packages/web/src/prototype/assets/<key>/manifest.json
  .tmp/avatar-proto/compare-all.png        (magnified side-by-side contact sheet on town grass)
  .tmp/avatar-proto/compare-turnaround.png (8-direction turnaround sheet)

Run with system Python (PIL required):
  python packages/web/src/prototype/blender/postprocess_prototypes.py
"""
import argparse
import colorsys
import json
import os
from PIL import Image, ImageDraw

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROTO_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
REPO_ROOT = os.path.abspath(os.path.join(PROTO_DIR, "..", "..", "..", ".."))
RAW_ROOT = os.path.join(REPO_ROOT, ".tmp", "avatar-proto")
OUT_ASSETS = os.path.join(PROTO_DIR, "assets")
BASELINE_DIR = os.path.join(REPO_ROOT, "packages", "town-view", "assets", "characters", "lowpoly-painter-01")

GRASS_BG = (146, 174, 84, 255)


def selout_color(rgb, strength=0.38):
    """Darken pixel and shift hue slightly toward deep warm plum for rich colored sel-out."""
    r, g, b = [c / 255.0 for c in rgb]
    h, s, v = colorsys.rgb_to_hsv(r, g, b)
    # Shift hue modestly toward plum/wine (0.90)
    target_h = 0.90
    dh = ((target_h - h + 0.5) % 1.0) - 0.5
    h = (h + dh * 0.25) % 1.0
    s = min(0.72, s * 1.18 + 0.16)
    v = max(0.11, min(0.32, v * strength))
    rr, gg, bb = colorsys.hsv_to_rgb(h, s, v)
    return (int(rr * 255), int(gg * 255), int(bb * 255), 255)


def crease_color(rgb):
    """Delicate tinted darkening for major interior silhouette-separation lines."""
    r, g, b = [c / 255.0 for c in rgb]
    h, s, v = colorsys.rgb_to_hsv(r, g, b)
    s = min(0.82, s * 1.12 + 0.06)
    v = max(0.18, v * 0.78)
    rr, gg, bb = colorsys.hsv_to_rgb(h, s, v)
    return (int(rr * 255), int(gg * 255), int(bb * 255), 255)


# Only draw delicate inner creases between these major overlapping regions (zero speckled noise!)
MAJOR_CREASE_PAIRS = {
    frozenset({(160, 40, 120), (230, 180, 60)}),   # beret / hair
    frozenset({(120, 20, 90), (230, 180, 60)}),    # beret_trim / hair
    frozenset({(230, 180, 60), (255, 180, 140)}),  # hair / skin
    frozenset({(255, 180, 140), (240, 240, 220)}), # skin / shirt
    frozenset({(240, 240, 220), (220, 100, 140)}), # shirt / smock
    frozenset({(240, 240, 220), (220, 40, 80)}),   # shirt / bow
    frozenset({(70, 40, 90), (160, 90, 50)}),      # pants / boot_cuff
}


def is_eye_or_hi(id_rgb):
    return id_rgb in ((30, 15, 25), (255, 255, 255), (180, 80, 80), (110, 60, 40))


def apply_selout_and_creases(color_im, id_im=None, add_outline=True, add_crease=False, outline_strength=0.38):
    w, h = color_im.size
    px = color_im.load()
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    op = out.load()
    id_px = id_im.load() if id_im is not None else None

    opaque = [[px[x, y][3] >= 128 for x in range(w)] for y in range(h)]

    # Copy opaque pixels (hard-threshold alpha for crisp pixel art edges)
    for y in range(h):
        for x in range(w):
            if opaque[y][x]:
                r, g, b, _ = px[x, y]
                op[x, y] = (r, g, b, 255)

    # Subtle interior crease lines between distinct material regions (e.g., hair/face, beret/hair)
    if add_crease and id_px is not None:
        # Only paint crease on the darker/recessed neighbor, or on non-eye region adjacent to a different major region
        for y in range(h):
            for x in range(w):
                if not opaque[y][x]:
                    continue
                cur_id = id_px[x, y][:3]
                if is_eye_or_hi(cur_id):
                    continue
                cur_lum = px[x, y][0] * 0.299 + px[x, y][1] * 0.587 + px[x, y][2] * 0.114
                # Check right and down neighbors (single-pixel hairline, never thick double line)
                for nx, ny in ((x + 1, y), (x, y + 1)):
                    if nx < w and ny < h and opaque[ny][nx]:
                        nid = id_px[nx, ny][:3]
                        if nid != cur_id and frozenset({cur_id, nid}) in MAJOR_CREASE_PAIRS:
                            nlum = px[nx, ny][0] * 0.299 + px[nx, ny][1] * 0.587 + px[nx, ny][2] * 0.114
                            if cur_lum <= nlum:
                                op[x, y] = crease_color(px[x, y][:3])
                            else:
                                op[nx, ny] = crease_color(px[nx, ny][:3])

    # 1px 4-neighbor colored sel-out outer contour
    if add_outline:
        for y in range(h):
            for x in range(w):
                if opaque[y][x]:
                    continue
                neighbors = []
                for dx, dy in ((0, -1), (0, 1), (-1, 0), (1, 0)):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < w and 0 <= ny < h and opaque[ny][nx]:
                        neighbors.append(px[nx, ny][:3])
                if neighbors:
                    avg = tuple(sum(c[i] for c in neighbors) // len(neighbors) for i in range(3))
                    op[x, y] = selout_color(avg, strength=outline_strength)

    return out


def apply_clay_style(color_im):
    """Soft storybook figurine finish: gentle alpha cleanup + mild palette quantization, no heavy outline."""
    w, h = color_im.size
    clean = color_im.copy()
    px = clean.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 100:
                px[x, y] = (0, 0, 0, 0)
            else:
                px[x, y] = (r, g, b, 255)
    # Softly quantize RGB while keeping alpha crisp
    rgb = clean.convert("RGB")
    q = rgb.quantize(colors=32, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert("RGB")
    qp = q.load()
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    op = out.load()
    for y in range(h):
        for x in range(w):
            if px[x, y][3] >= 128:
                r, g, b = qp[x, y]
                op[x, y] = (r, g, b, 255)
    return out


def add_foot_shadow(im, anchor_x, anchor_y, rx, ry, alpha=88):
    """Place a subtle translucent grounded shadow ellipse *underneath* the character."""
    w, h = im.size
    shad = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(shad)
    cx = anchor_x - 0.5
    cy = anchor_y - 0.5
    d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=(38, 48, 28, alpha))
    shad.alpha_composite(im)
    return shad


def process_variant(key):
    raw_dir = os.path.join(RAW_ROOT, key, "raw")
    with open(os.path.join(raw_dir, "meta.json"), "r", encoding="utf-8") as fh:
        meta = json.load(fh)

    w, h = meta["canvas"]
    dirs = meta["directions"]
    nf = meta["frames"]
    ax, ay = meta["anchor"]
    use_id = meta.get("useIdPass", False)

    out_dir = os.path.join(OUT_ASSETS, key)
    os.makedirs(out_dir, exist_ok=True)
    atlas = Image.new("RGBA", (nf * w, len(dirs) * h), (0, 0, 0, 0))

    south_frames = {}
    turnaround = {}

    for r, dname in enumerate(dirs):
        for f in range(1, nf + 1):
            cim = Image.open(os.path.join(raw_dir, "color", f"{dname}_f{f}.png")).convert("RGBA")
            id_im = None
            if use_id:
                id_path = os.path.join(raw_dir, "id", f"{dname}_f{f}.png")
                if os.path.isfile(id_path):
                    id_im = Image.open(id_path).convert("RGBA")

            if key == "A":
                fr = apply_selout_and_creases(cim, None, add_outline=True, add_crease=False, outline_strength=0.34)
                fr = add_foot_shadow(fr, ax, ay, 4.6, 1.8, alpha=86)
            elif key == "B":
                fr = apply_selout_and_creases(cim, id_im, add_outline=True, add_crease=True, outline_strength=0.35)
                fr = add_foot_shadow(fr, ax, ay, 6.0, 2.2, alpha=86)
            elif key == "C":
                fr = apply_clay_style(cim)
                fr = add_foot_shadow(fr, ax, ay, 5.2, 2.2, alpha=105)
            elif key == "D":
                fr = apply_selout_and_creases(cim, id_im, add_outline=True, add_crease=True, outline_strength=0.35)
                fr = add_foot_shadow(fr, ax, ay, 9.2, 3.4, alpha=82)
            else:
                fr = cim

            atlas.paste(fr, ((f - 1) * w, r * h))
            if dname == "south":
                south_frames[f - 1] = fr
            if f == 9:  # idle frame 0 for turnaround
                turnaround[dname] = fr

    atlas.save(os.path.join(out_dir, "atlas.png"))
    manifest = {
        "key": key,
        "id": meta["id"],
        "label": meta["label"],
        "subtitle": meta["subtitle"],
        "cell": {"w": w, "h": h},
        "anchor": {"x": ax, "y": ay},
        "worldScale": meta["worldScale"],
        "hiResFactor": meta["hiResFactor"],
        "grid": {"columns": nf, "rows": len(dirs)},
        "directions": dirs,
        "frames": nf,
        "engine": meta["engine"],
        "clips": meta["clips"],
    }
    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=2)
        fh.write("\n")

    print(f"[POST] {key} ({meta['id']}) -> {atlas.size} saved to {out_dir}")
    return manifest, south_frames, turnaround


def build_contact_sheets(results):
    # Target uniform display tile width/height (scaled to match ~144x192 visual box)
    box_w, box_h = 160, 196
    cols = [
        ("walk 0", 0),
        ("walk 2", 2),
        ("walk 4", 4),
        ("idle 0", 8),
        ("idle 2", 10),
        ("blink", 12),
    ]
    rows = []

    # Load baseline (48x64 downsampled 0.5x nearest to simulate real town 24x32!)
    base_atlas = Image.open(os.path.join(BASELINE_DIR, "atlas.png")).convert("RGBA")
    base_south = {}
    base_turn = {}
    dirs = ["south", "south-east", "east", "north-east", "north", "north-west", "west", "south-west"]
    for fi in range(8):
        cell = base_atlas.crop((fi * 48, 0, (fi + 1) * 48, 64))
        base_south[fi] = cell.resize((24, 32), Image.NEAREST)
    for r, dname in enumerate(dirs):
        cell = base_atlas.crop((0, r * 64, 48, (r + 1) * 64))
        base_turn[dname] = cell.resize((24, 32), Image.NEAREST)
    rows.append(("BASE (0.5x)", base_south, 6))

    for key, (manifest, south_frames, _) in results:
        scale = 6 if manifest["cell"]["w"] == 24 else (4 if manifest["cell"]["w"] == 32 else 3)
        rows.append((f"{key}: {manifest['id']}", south_frames, scale))

    label_w = 180
    header_h = 34
    sheet = Image.new("RGBA", (label_w + len(cols) * box_w, header_h + len(rows) * box_h), GRASS_BG)
    draw = ImageDraw.Draw(sheet)
    for ci, (cname, _) in enumerate(cols):
        draw.text((label_w + ci * box_w + 54, 10), cname, fill=(28, 36, 18, 255))

    for ri, (rname, frames, scale) in enumerate(rows):
        y0 = header_h + ri * box_h
        draw.line([(0, y0), (sheet.width, y0)], fill=(116, 144, 64, 255), width=1)
        draw.text((12, y0 + box_h // 2 - 6), rname, fill=(28, 36, 18, 255))
        for ci, (_, fi) in enumerate(cols):
            if fi not in frames:
                continue
            fr = frames[fi]
            scaled = fr.resize((fr.width * scale, fr.height * scale), Image.NEAREST)
            x = label_w + ci * box_w + (box_w - scaled.width) // 2
            y = y0 + (box_h - scaled.height) // 2
            sheet.alpha_composite(scaled, (x, y))

    sheet_path = os.path.join(RAW_ROOT, "compare-all.png")
    sheet.save(sheet_path)
    print(f"[SHEET] {sheet_path} ({sheet.size})")

    # Turnaround comparison sheet (8 dirs)
    t_sheet = Image.new("RGBA", (label_w + len(dirs) * 144, header_h + (len(results) + 1) * 176), GRASS_BG)
    td = ImageDraw.Draw(t_sheet)
    for ci, dn in enumerate(dirs):
        td.text((label_w + ci * 144 + 40, 10), dn, fill=(28, 36, 18, 255))
    t_rows = [("BASE (0.5x)", base_turn, 5)]
    for key, (manifest, _, turn) in results:
        scale = 5 if manifest["cell"]["w"] == 24 else (4 if manifest["cell"]["w"] == 32 else 2)
        t_rows.append((f"{key}: {manifest['id']}", turn, scale))
    for ri, (rname, turn, scale) in enumerate(t_rows):
        y0 = header_h + ri * 176
        td.line([(0, y0), (t_sheet.width, y0)], fill=(116, 144, 64, 255), width=1)
        td.text((12, y0 + 82), rname, fill=(28, 36, 18, 255))
        for ci, dn in enumerate(dirs):
            fr = turn[dn]
            scaled = fr.resize((fr.width * scale, fr.height * scale), Image.NEAREST)
            x = label_w + ci * 144 + (144 - scaled.width) // 2
            y = y0 + (176 - scaled.height) // 2
            t_sheet.alpha_composite(scaled, (x, y))
    t_path = os.path.join(RAW_ROOT, "compare-turnaround.png")
    t_sheet.save(t_path)
    print(f"[SHEET] {t_path} ({t_sheet.size})")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--variants", default="A,B,C,D")
    args = ap.parse_args()
    results = []
    for k in [x.strip() for x in args.variants.split(",") if x.strip()]:
        results.append((k, process_variant(k)))
    build_contact_sheets(results)


if __name__ == "__main__":
    main()
