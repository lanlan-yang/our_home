"""Source of truth for character `lowpoly-hiker-01` (male 1: trail hiker).

All numbers that make this character *this* character: palette, part meshes, bones,
rigid binding, walk cycle half-cycle, and export metadata. The generic Blender-side
pipeline lives in `.trae/skills/blender-baked-character/templates/`.

Coordinates are voxel units (1 voxel = 0.1 m; 1 voxel = 2.065 px on the 48x64 canvas).
+Z up, character faces -Y, +X is the character's left (appears on screen right when
facing south).

Re-bake: see `.trae/skills/blender-baked-character/SKILL.md`.
"""

# ---------------------------------------------------------------- palette (sRGB 0-255)
PALETTE = {
    "skin": (248, 174, 134),
    "skin_n": (236, 152, 114),
    "mouth": (158, 86, 68),
    "eye": (18, 10, 10),
    "hair": (98, 52, 28),
    "hair_l": (134, 76, 42),
    "hair_d": (72, 36, 20),
    "jacket": (212, 102, 52),
    "jacket_l": (234, 132, 78),
    "jacket_d": (164, 72, 34),
    "scarf": (241, 218, 190),
    "scarf_d": (212, 184, 152),
    "pack": (198, 152, 92),
    "pack_l": (222, 180, 118),
    "pack_d": (146, 102, 54),
    "strap": (106, 58, 28),
    "pants": (96, 86, 62),
    "pants_d": (72, 64, 46),
    "boot": (88, 42, 22),
    "boot_h": (128, 66, 36),
}

# ---------------------------------------------------------------- export metadata
META = {
    "id": "lowpoly-hiker-01",
    "display_name": "Low-poly Hiker 01",
    "canvas": (48, 64),
    "anchor": (24, 54.35),          # foot anchor pixel on the canvas (derived from camera)
    "fps": 11,                      # walk playback rate the cycle was tuned for
    "speed_px": 43,                 # ground speed that matches stride at fps above
    "outline": (58, 32, 20),        # 1px outline colour (sRGB)
    "part_count": 14,
    "bone_count": 11,
}

# ---------------------------------------------------------------- parts
def build_parts(make_builder, parent):
    """Return the list of part objects. `make_builder(name)` -> pipeline.Builder."""
    objs = []

    def add(name, pivot, fn):
        b = make_builder(name)
        fn(b)
        objs.append(b.finish(pivot=pivot, parent=parent))

    def body_head(b):
        b.ellipsoid("skin", (0, 0, 20.4), (2.75, 2.70, 2.80), segs=32, rings=20)
        for sx in (1, -1):
            b.ellipsoid("eye", (sx * 1.12, -2.50, 20.52), (0.44, 0.30, 0.56), segs=16, rings=10)
            b.ellipsoid("hair_d", (sx * 1.14, -2.44, 21.54), (0.56, 0.22, 0.17), segs=12, rings=8)
        b.ellipsoid("skin_n", (0, -2.68, 19.95), (0.21, 0.22, 0.19), segs=12, rings=8)
        b.ellipsoid("mouth", (0, -2.30, 19.12), (0.34, 0.16, 0.12), segs=12, rings=8)

    def hair_cap(b):
        # short swept-back chestnut hair with a clean nape
        b.ellipsoid("hair", (0, 0.45, 21.95), (3.25, 2.85, 2.75), segs=32, rings=20)
        b.ellipsoid("hair", (0, 1.55, 20.05), (2.80, 1.65, 1.75), segs=24, rings=14)
        b.ellipsoid("hair_l", (-0.55, -2.15, 22.95), (2.10, 1.25, 1.05), rot=(0, -10, 0), segs=20, rings=12)
        b.ellipsoid("hair", (1.65, -1.95, 22.65), (1.35, 1.15, 0.95), segs=20, rings=12)
        b.ellipsoid("hair_l", (-0.30, -0.45, 24.45), (1.95, 1.45, 0.72), rot=(0, -12, 0), segs=20, rings=10)
        for sx in (1, -1):
            b.ellipsoid("hair_d", (sx * 2.58, -0.25, 20.65), (0.58, 1.05, 1.35), segs=16, rings=10)

    def body_torso(b):
        # slightly broader male shoulders
        b.ellipsoid("jacket", (0, 0, 13.70), (2.52, 1.82, 3.65), segs=28, rings=16)
        b.ellipsoid("jacket", (0, 0, 16.05), (3.12, 1.88, 1.58), segs=28, rings=14)
        b.ellipsoid("skin", (0, 0, 17.40), (0.98, 0.95, 0.90), segs=16, rings=10)

    def outfit_jacket(b):
        # collar / neckerchief, front zip placket, jacket hem, and chest backpack straps
        b.ellipsoid("scarf", (0, -0.25, 16.95), (1.85, 1.55, 0.62), segs=20, rings=10)
        b.ellipsoid("scarf_d", (0, -1.55, 16.25), (0.78, 0.48, 0.78), segs=14, rings=10)
        b.ellipsoid("jacket_l", (0, -1.78, 13.90), (0.42, 0.25, 2.35), segs=12, rings=10)
        b.frustum("jacket_d", (0, 0, 10.65), 2.58, 2.50, 0.95, sy=0.76)
        b.ellipsoid("strap", (0, 0, 11.15), (2.58, 1.90, 0.38), segs=24, rings=10)
        for sx in (1, -1):
            b.ellipsoid("strap", (sx * 1.48, -1.48, 14.35), (0.42, 0.42, 2.45), segs=14, rings=10)
            b.ellipsoid("jacket_d", (sx * 1.25, -1.62, 12.15), (0.72, 0.35, 0.62), segs=14, rings=10)

    def outfit_backpack(b):
        # chunky tan hiking pack with rolled sleeping mat on top
        b.ellipsoid("pack", (0, 2.72, 14.15), (2.45, 1.50, 2.85), segs=24, rings=16)
        b.ellipsoid("pack_d", (0, 3.60, 12.40), (1.85, 0.75, 1.15), segs=20, rings=12)
        b.ellipsoid("pack_l", (0, 2.65, 16.95), (2.68, 1.10, 0.92), segs=22, rings=12)
        for sx in (1, -1):
            b.ellipsoid("strap", (sx * 1.38, 2.90, 16.85), (0.32, 1.25, 1.05), segs=14, rings=10)
            b.ellipsoid("strap", (sx * 1.48, 0.55, 16.75), (0.42, 1.65, 0.42), segs=14, rings=10)
            b.ellipsoid("pack_d", (sx * 2.25, 2.65, 13.55), (0.55, 0.85, 1.20), segs=14, rings=10)

    def body_pelvis(b):
        # solid hips block bridges torso and thighs so walking without a skirt shows no gap
        b.ellipsoid("pants", (0, 0, 9.90), (2.42, 1.72, 1.68), segs=24, rings=14)
        b.ellipsoid("pants_d", (0, 0, 9.05), (2.25, 1.58, 1.05), segs=22, rings=12)

    add("body_head", (0, 0, 17.5), body_head)
    add("hair_cap", (0, 0, 17.5), hair_cap)
    add("body_torso", (0, 0, 10), body_torso)
    add("outfit_jacket", (0, 0, 10), outfit_jacket)
    add("outfit_backpack", (0, 0, 10), outfit_backpack)
    add("body_pelvis", (0, 0, 10), body_pelvis)

    for sx, tag in ((1, "L"), (-1, "R")):
        def arm(b, sx=sx):
            b.ellipsoid("jacket", (sx * 3.45, 0, 15.10), (0.90, 0.94, 2.05), segs=20, rings=14)
            b.ellipsoid("jacket_d", (sx * 3.48, 0, 13.00), (0.92, 0.96, 0.48), segs=20, rings=10)

        def forearm(b, sx=sx):
            b.ellipsoid("jacket", (sx * 3.52, -0.05, 11.45), (0.82, 0.86, 1.35), segs=20, rings=12)
            b.ellipsoid("jacket_d", (sx * 3.54, -0.10, 9.95), (0.84, 0.88, 0.40), segs=20, rings=10)
            b.ellipsoid("skin", (sx * 3.56, -0.20, 8.75), (0.70, 0.70, 0.82), segs=20, rings=12)

        def thigh(b, sx=sx):
            # extend above hip pivot to overlap pelvis cleanly
            b.ellipsoid("pants", (sx * 1.48, 0, 8.55), (1.06, 1.08, 2.75), segs=20, rings=12)

        def shin(b, sx=sx):
            b.ellipsoid("pants", (sx * 1.58, 0, 4.45), (1.02, 1.06, 1.95), segs=20, rings=12)
            # ankle bridge closes the gap between trouser leg and boot top (else outline paints a seam)
            b.ellipsoid("pants_d", (sx * 1.62, -0.18, 2.55), (1.00, 1.18, 1.05), segs=20, rings=12)
            b.ellipsoid("boot", (sx * 1.66, -0.70, 1.15), (1.06, 1.65, 1.15), segs=24, rings=14)
            b.ellipsoid("boot_h", (sx * 1.66, -1.25, 1.50), (0.72, 0.78, 0.42), segs=14, rings=10)

        add(f"body_arm_{tag}", (sx * 3.40, 0, 16.3), arm)
        add(f"body_forearm_{tag}", (sx * 3.52, 0, 12.6), forearm)
        add(f"body_thigh_{tag}", (sx * 1.55, 0, 10), thigh)
        add(f"body_shin_{tag}", (sx * 1.62, 0, 6), shin)

    return objs


# ---------------------------------------------------------------- armature (voxel units)
# (name, head, tail, parent)
BONES = [
    ("hips", (0, 0, 10), (0, 0, 12), None),
    ("spine", (0, 0, 12), (0, 0, 17), "hips"),
    ("head", (0, 0, 17.5), (0, 0, 25), "spine"),
    ("armL", (3.40, 0, 16.3), (3.52, 0, 12.6), "spine"),
    ("forearmL", (3.52, 0, 12.6), (3.55, 0, 8.2), "armL"),
    ("armR", (-3.40, 0, 16.3), (-3.52, 0, 12.6), "spine"),
    ("forearmR", (-3.52, 0, 12.6), (-3.55, 0, 8.2), "armR"),
    ("thighL", (1.55, 0, 10), (1.62, 0, 6), "hips"),
    ("shinL", (1.62, 0, 6), (1.68, 0, 0), "thighL"),
    ("thighR", (-1.55, 0, 10), (-1.62, 0, 6), "hips"),
    ("shinR", (-1.62, 0, 6), (-1.68, 0, 0), "thighR"),
]

# rigid binding: part name -> bone name
BIND = {
    "body_head": "head",
    "hair_cap": "head",
    "body_torso": "spine",
    "outfit_jacket": "spine",
    "outfit_backpack": "spine",
    "body_pelvis": "hips",
    "body_arm_L": "armL",
    "body_forearm_L": "forearmL",
    "body_arm_R": "armR",
    "body_forearm_R": "forearmR",
    "body_thigh_L": "thighL",
    "body_shin_L": "shinL",
    "body_thigh_R": "thighR",
    "body_shin_R": "shinR",
}

# ---------------------------------------------------------------- walk cycle
HALF_CYCLE = [
    {"thighL": -23, "shinL": 5, "thighR": 19, "shinR": 10, "armL": 18, "forearmL": -8, "armR": -18, "forearmR": -16, "dx": 0.0, "dz": -0.3, "hips_yaw": -5, "spine_yaw": 5, "pitch": 4},
    {"thighL": -16, "shinL": 15, "thighR": 9, "shinR": 27, "armL": 9, "forearmL": -9, "armR": -9, "forearmR": -14, "dx": 0.18, "dz": -0.45, "hips_yaw": -3, "spine_yaw": 3, "pitch": 4},
    {"thighL": -2, "shinL": 6, "thighR": -8, "shinR": 24, "armL": 0, "forearmL": -10, "armR": 0, "forearmR": -10, "dx": 0.25, "dz": 0.10, "hips_yaw": 0, "spine_yaw": 0, "pitch": 4},
    {"thighL": 10, "shinL": 10, "thighR": -20, "shinR": 18, "armL": -9, "forearmL": -14, "armR": 9, "forearmR": -9, "dx": 0.14, "dz": -0.05, "hips_yaw": 3, "spine_yaw": -3, "pitch": 4},
]
