"""Source of truth for character `lowpoly-painter-01` (female 1: town painter).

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
    "skin": (254, 174, 136),
    "skin_n": (248, 156, 120),
    "mouth": (176, 86, 68),
    "blush": (235, 102, 92),
    "eye": (18, 6, 10),
    "hair": (206, 156, 86),
    "hair_l": (234, 192, 120),
    "hair_d": (162, 114, 54),
    "beret": (124, 48, 72),
    "beret_l": (158, 70, 96),
    "beret_d": (90, 32, 52),
    "shirt": (246, 232, 214),
    "shirt_d": (222, 200, 180),
    "smock": (208, 104, 126),
    "smock_l": (234, 140, 158),
    "smock_d": (156, 68, 88),
    "pants": (76, 42, 54),
    "boot": (94, 44, 40),
    "boot_h": (136, 68, 60),
}

# ---------------------------------------------------------------- export metadata
META = {
    "id": "lowpoly-painter-01",
    "display_name": "Low-poly Painter 01",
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
        b.ellipsoid("skin", (0, 0, 20.4), (2.75, 2.70, 2.85), segs=32, rings=20)
        for sx in (1, -1):
            b.ellipsoid("eye", (sx * 1.12, -2.50, 20.58), (0.46, 0.30, 0.60), segs=16, rings=10)
            b.ellipsoid("blush", (sx * 1.85, -1.78, 19.55), (0.38, 0.20, 0.22), segs=12, rings=8)
        b.ellipsoid("skin_n", (0, -2.66, 19.95), (0.18, 0.20, 0.17), segs=12, rings=8)
        b.ellipsoid("mouth", (0, -2.28, 19.15), (0.26, 0.15, 0.12), segs=12, rings=8)

    def hair_cap(b):
        b.ellipsoid("hair", (0, 0.45, 21.65), (3.45, 2.95, 3.30), segs=32, rings=20)
        b.ellipsoid("hair_l", (-0.15, -2.30, 22.50), (3.00, 1.25, 1.05), segs=24, rings=12)
        b.ellipsoid("hair", (-1.95, -2.35, 22.15), (1.15, 1.10, 1.15), segs=20, rings=12)
        b.ellipsoid("hair", (2.00, -2.30, 22.50), (1.05, 1.02, 0.95), segs=20, rings=12)

    def hair_bob(b):
        # chin/neck-length rounded honey-flax bob framing face and nape
        b.ellipsoid("hair", (0, 1.45, 19.15), (3.15, 1.65, 2.05), segs=26, rings=14)
        b.ellipsoid("hair_d", (0, 1.65, 17.65), (2.75, 1.25, 0.95), segs=22, rings=12)
        for sx in (1, -1):
            b.ellipsoid("hair", (sx * 2.82, -0.35, 19.35), (0.88, 1.25, 1.95), segs=20, rings=12)
            b.ellipsoid("hair_l", (sx * 2.95, -0.90, 19.65), (0.34, 0.45, 1.15), segs=14, rings=8)

    def hat_beret(b):
        # tilted deep-berry artist beret hugging crown with top stem nub
        b.ellipsoid("beret_d", (0.15, 0.25, 23.25), (3.05, 2.85, 0.85), rot=(8, -12, 0), segs=28, rings=14)
        b.ellipsoid("beret", (0.65, 0.15, 24.15), (3.65, 3.35, 1.18), rot=(8, -16, 0), segs=30, rings=16)
        b.ellipsoid("beret_l", (0.55, -0.15, 24.85), (2.55, 2.30, 0.62), rot=(8, -16, 0), segs=22, rings=10)
        b.ellipsoid("beret_d", (1.05, 0.25, 25.40), (0.42, 0.42, 0.50), rot=(8, -16, 0), segs=12, rings=8)

    def body_torso(b):
        b.ellipsoid("shirt", (0, 0, 13.80), (2.30, 1.75, 3.60), segs=28, rings=16)
        b.ellipsoid("shirt", (0, 0, 16.10), (2.95, 1.80, 1.50), segs=28, rings=14)
        b.ellipsoid("skin", (0, 0, 17.30), (0.95, 0.95, 0.85), segs=16, rings=10)
        # cream collar scarf with subtle berry bow ribbon
        b.ellipsoid("shirt", (0, -0.15, 16.95), (1.75, 1.52, 0.52), segs=20, rings=10)
        b.ellipsoid("beret", (0, -1.68, 16.25), (1.28, 0.42, 0.46), segs=16, rings=10)

    def outfit_smock(b):
        # rose artist smock & knee-length skirt (hem above knee so thighs never poke through)
        b.ellipsoid("smock", (0, 0, 13.80), (2.48, 1.98, 3.20), segs=28, rings=16)
        b.frustum("smock", (0, 0, 9.45), 2.62, 2.34, 5.00, sy=0.98)
        b.frustum("smock_d", (0, 0, 7.20), 2.72, 2.64, 0.58, sy=0.98)
        b.ellipsoid("smock_d", (0, -1.92, 12.10), (2.10, 0.45, 0.36), segs=20, rings=10)
        b.ellipsoid("shirt", (0.95, -2.02, 10.65), (0.72, 0.42, 0.82), segs=14, rings=10)
        b.ellipsoid("smock_l", (-0.85, -2.02, 10.55), (0.62, 0.38, 0.68), segs=14, rings=10)
        for sx in (1, -1):
            b.ellipsoid("smock_l", (sx * 0.48, -2.02, 14.35), (0.28, 0.24, 0.28), segs=10, rings=8)

    add("body_head", (0, 0, 17.5), body_head)
    add("hair_cap", (0, 0, 17.5), hair_cap)
    add("hair_bob", (0, 0, 17.5), hair_bob)
    add("hat_beret", (0, 0, 17.5), hat_beret)
    add("body_torso", (0, 0, 10), body_torso)
    add("outfit_smock", (0, 0, 10), outfit_smock)

    for sx, tag in ((1, "L"), (-1, "R")):
        def arm(b, sx=sx):
            b.ellipsoid("shirt", (sx * 3.40, 0, 15.20), (0.86, 0.90, 1.90), segs=20, rings=14)
            b.ellipsoid("shirt_d", (sx * 3.42, 0, 13.30), (0.88, 0.92, 0.42), segs=20, rings=10)

        def forearm(b, sx=sx):
            b.ellipsoid("skin", (sx * 3.52, -0.10, 10.85), (0.64, 0.66, 1.95), segs=20, rings=12)
            b.ellipsoid("skin", (sx * 3.56, -0.20, 8.55), (0.68, 0.68, 0.74), segs=20, rings=12)

        def thigh(b, sx=sx):
            b.ellipsoid("pants", (sx * 1.50, 0, 8.75), (0.82, 0.88, 2.45), segs=20, rings=12)

        def shin(b, sx=sx):
            b.ellipsoid("pants", (sx * 1.62, 0, 4.45), (0.95, 1.00, 1.85), segs=20, rings=12)
            # ankle bridge closes the gap between tights and boot top (else outline paints a seam)
            b.ellipsoid("pants", (sx * 1.65, -0.20, 2.55), (0.95, 1.15, 1.05), segs=20, rings=12)
            b.ellipsoid("boot", (sx * 1.68, -0.70, 1.15), (1.00, 1.60, 1.15), segs=24, rings=14)
            b.ellipsoid("boot_h", (sx * 1.68, -1.25, 1.48), (0.68, 0.72, 0.38), segs=14, rings=10)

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
    "hair_bob": "head",
    "hat_beret": "head",
    "body_torso": "spine",
    "outfit_smock": "spine",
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
