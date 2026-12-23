"""Blender MCP entry: bake one character spec into raw turnaround + walk frames.

Run inside live Blender (MCP for Blender `execute_blender_code`):

    import runpy
    runpy.run_path(r'<repo>\\.trae\\skills\\blender-baked-character\\templates\\bake.py',
                   init_globals={'SPEC_PATH': r'<repo>\\packages\\town-view\\assets\\characters\\<id>\\source\\spec.py'},
                   run_name='__main__')

Output (gitignored): <repo>/.tmp/character-bake/<id>/raw/
    static/{dir}.png       8-direction turnaround (no animation)
    walk/{dir}_f{n}.png    8 directions x N frames (rigged, un-outlined)
    meta.json              canvas / anchor / fps / speed / directions / outline colour
Then run templates/outline_atlas.py with system Python to outline + pack the atlas.
"""
import importlib.util
import json
import os
import sys

TEMPLATES = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(TEMPLATES, "..", "..", "..", ".."))
if TEMPLATES not in sys.path:
    sys.path.insert(0, TEMPLATES)

import pipeline as P  # noqa: E402


def load_spec(spec_path):
    spec_dir = os.path.dirname(os.path.abspath(spec_path))
    if spec_dir not in sys.path:
        sys.path.insert(0, spec_dir)
    spec = importlib.util.spec_from_file_location("char_spec", spec_path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules["char_spec"] = mod
    spec.loader.exec_module(mod)
    return mod


def main(spec_path, static=True, walk=True):
    import bpy
    spec = load_spec(spec_path)
    meta = dict(spec.META)
    meta["canvas"] = list(meta["canvas"])
    meta["anchor"] = list(meta["anchor"])
    meta["directions"] = list(P.DIR_YAW.keys())
    meta["frames"] = len(P.full_cycle(spec.HALF_CYCLE))
    raw_dir = os.path.join(REPO, ".tmp", "character-bake", meta["id"], "raw")
    os.makedirs(raw_dir, exist_ok=True)

    # --- static turnaround (no armature) ---
    if static:
        P.clear_scene()
        P.setup_scene(tuple(meta["canvas"]))
        root = bpy.data.objects.new("char_root", None)
        bpy.context.collection.objects.link(root)
        objs = spec.build_parts(lambda name: P.Builder(name, spec.PALETTE), root)
        P.render_dirs(root, os.path.join(raw_dir, "static"), bpy.context.scene)
        print("static ok:", len(objs), "parts")

    # --- rigged walk bake ---
    if walk:
        P.clear_scene()
        rig = P.build_rig(spec.BONES)
        objs = spec.build_parts(lambda name: P.Builder(name, spec.PALETTE), rig)
        P.bind_parts(rig, objs, spec.BIND)
        n_frames = P.animate(rig, spec.BONES, spec.HALF_CYCLE)
        P.setup_scene(tuple(meta["canvas"]))
        P.render_dirs(rig, os.path.join(raw_dir, "walk"), bpy.context.scene, frames=n_frames)
        print("walk ok:", len(objs), "parts,", len(spec.BONES), "bones,", len(P.DIR_YAW), "dirs x", n_frames, "frames")

    with open(os.path.join(raw_dir, "meta.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=2)
    print("raw dir:", raw_dir)


if __name__ == "__main__":
    main(SPEC_PATH)
