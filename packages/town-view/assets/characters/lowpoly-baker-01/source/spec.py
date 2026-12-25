"""Source of truth for character `lowpoly-baker-01` (female 2: town baker).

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
    "skin": (254, 172, 132),
    "skin_n": (248, 155, 118),
    "mouth": (176, 86, 68),
    "blush": (235, 98, 72),
    "eye": (16, 6, 6),
    "hair": (156, 82, 40),
    "hair_l": (196, 116, 60),
    "hair_d": (118, 56, 26),
    "toque": (248, 240, 224),
    "toque_d": (204, 188, 164),
    "apron": (248, 240, 224),
    "apron_d": (218, 204, 182),
    "dress": (224, 168, 68),
    "dress_l": (244, 200, 106),
    "dress_d": (178, 124, 42),
    "pants": (88, 46, 28),
    "boot": (108, 52, 24),
    "boot_h": (148, 78, 38),
}

# ---------------------------------------------------------------- export metadata
META = {
    "id": "lowpoly-baker-01",
    "display_name": "Low-poly Baker 01",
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
        b.ellipsoid("hair", (0, 0.45, 21.55), (3.28, 2.80, 2.90), segs=32, rings=20)
        b.ellipsoid("hair", (0, -2.25, 22.25), (2.95, 1.18, 0.95), segs=24, rings=12)
        b.ellipsoid("hair_l", (-1.85, -2.30, 22.05), (1.10, 1.05, 1.10), segs=20, rings=12)
        b.ellipsoid("hair", (1.90, -2.25, 22.30), (1.02, 0.98, 0.95), segs=20, rings=12)
        for sx in (1, -1):
            b.ellipsoid("hair", (sx * 2.68, -0.55, 19.55), (0.62, 0.85, 1.75), segs=18, rings=12)

    def hair_ponytail(b):
        # high back ponytail with honey-gold ribbon tie
        b.ellipsoid("dress_l", (0, 2.95, 20.65), (0.98, 0.65, 0.62), segs=16, rings=10)
        b.ellipsoid("hair", (0, 3.65, 19.05), (1.15, 1.05, 2.15), rot=(18, 0, 0), segs=20, rings=12)
        b.ellipsoid("hair_l", (0.25, 4.10, 17.50), (0.78, 0.72, 1.25), rot=(8, 0, 0), segs=16, rings=10)

    def hat_toque(b):
        # crisp puffy white baker's toque
        b.frustum("toque_d", (0, 0.15, 23.15), 2.85, 2.95, 1.25, sy=0.95, segs=28)
        b.ellipsoid("toque", (0, 0.15, 24.85), (3.10, 2.95, 1.65), segs=28, rings=16)
        b.ellipsoid("toque", (-1.35, 0.15, 24.95), (1.75, 1.65, 1.35), segs=20, rings=12)
        b.ellipsoid("toque", (1.35, 0.15, 24.95), (1.75, 1.65, 1.35), segs=20, rings=12)
        b.ellipsoid("toque", (0, -1.05, 25.05), (1.85, 1.45, 1.25), segs=20, rings=12)
        b.ellipsoid("toque_d", (0, 1.25, 24.85), (1.90, 1.45, 1.20), segs=20, rings=12)

    def body_torso(b):
        b.ellipsoid("dress", (0, 0, 13.80), (2.34, 1.78, 3.60), segs=28, rings=16)
        b.ellipsoid("dress", (0, 0, 16.10), (2.96, 1.82, 1.50), segs=28, rings=14)
        b.ellipsoid("skin", (0, 0, 17.30), (0.95, 0.95, 0.85), segs=16, rings=10)
        b.ellipsoid("apron", (0, -0.10, 16.95), (1.68, 1.48, 0.48), segs=20, rings=10)

    def outfit_dress(b):
        # honey-gold dress + knee-length skirt + cream front apron & back bow
        b.frustum("dress", (0, 0, 9.45), 2.58, 2.30, 5.00, sy=0.98)
        b.frustum("dress_d", (0, 0, 7.20), 2.68, 2.60, 0.58, sy=0.98)
        b.ellipsoid("apron", (0, -1.02, 13.85), (1.95, 1.15, 2.95), segs=24, rings=14)
        b.ellipsoid("apron", (0, -1.95, 10.15), (1.75, 0.65, 2.35), segs=22, rings=12)
        b.ellipsoid("apron_d", (0, -1.85, 12.10), (2.02, 0.52, 0.36), segs=20, rings=10)
        # pocket on apron front
        b.ellipsoid("apron_d", (0, -2.36, 9.95), (0.88, 0.24, 0.58), segs=14, rings=8)
        # waist belt & cute cream bow at the back
        b.ellipsoid("apron_d", (0, 0.15, 12.10), (2.42, 1.85, 0.38), segs=24, rings=10)
        for sx in (1, -1):
            b.ellipsoid("apron", (sx * 0.92, 2.15, 12.05), (0.78, 0.48, 0.55), rot=(0, sx * 18, 0), segs=14, rings=10)
            b.ellipsoid("apron_d", (sx * 0.52, 2.28, 10.95), (0.34, 0.28, 0.85), rot=(0, sx * 16, 0), segs=12, rings=8)

    add("body_head", (0, 0, 17.5), body_head)
    add("hair_cap", (0, 0, 17.5), hair_cap)
    add("hair_ponytail", (0, 0, 17.5), hair_ponytail)
    add("hat_toque", (0, 0, 17.5), hat_toque)
    add("body_torso", (0, 0, 10), body_torso)
    add("outfit_dress", (0, 0, 10), outfit_dress)

    for sx, tag in ((1, "L"), (-1, "R")):
        def arm(b, sx=sx):
            # puffy cream blouse short sleeves
            b.ellipsoid("apron", (sx * 3.42, 0, 15.25), (0.98, 1.00, 1.88), segs=20, rings=14)
            b.ellipsoid("apron_d", (sx * 3.44, 0, 13.45), (0.88, 0.90, 0.38), segs=20, rings=10)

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
    "hair_ponytail": "head",
    "hat_toque": "head",
    "body_torso": "spine",
    "outfit_dress": "spine",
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
