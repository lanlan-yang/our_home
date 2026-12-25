"""Source of truth for character `lowpoly-fisher-01` (male 2: creek angler).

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
    "skin": (246, 170, 130),
    "skin_n": (232, 148, 110),
    "mouth": (154, 84, 66),
    "eye": (16, 10, 12),
    "hair": (42, 36, 38),
    "hair_l": (74, 62, 64),
    "straw": (230, 194, 112),
    "straw_l": (246, 218, 142),
    "straw_d": (184, 142, 68),
    "shirt": (230, 232, 220),
    "shirt_d": (196, 204, 192),
    "vest": (56, 124, 138),
    "vest_l": (88, 158, 170),
    "vest_d": (36, 84, 96),
    "band": (36, 84, 96),
    "pants": (52, 66, 98),
    "pants_d": (36, 46, 72),
    "boot": (96, 52, 26),
    "boot_h": (136, 78, 42),
}

# ---------------------------------------------------------------- export metadata
META = {
    "id": "lowpoly-fisher-01",
    "display_name": "Low-poly Fisher 01",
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
            b.ellipsoid("eye", (sx * 1.12, -2.50, 20.46), (0.44, 0.30, 0.56), segs=16, rings=10)
            b.ellipsoid("hair", (sx * 1.14, -2.44, 21.46), (0.54, 0.22, 0.17), segs=12, rings=8)
        b.ellipsoid("skin_n", (0, -2.68, 19.90), (0.20, 0.22, 0.18), segs=12, rings=8)
        b.ellipsoid("mouth", (0, -2.30, 19.12), (0.32, 0.15, 0.12), segs=12, rings=8)

    def hair_cap(b):
        # short ink hair tucked under the straw hat, peeking at sides and nape
        b.ellipsoid("hair", (0, 0.55, 21.55), (3.15, 2.75, 2.25), segs=28, rings=18)
        b.ellipsoid("hair", (0, 1.55, 19.85), (2.75, 1.60, 1.55), segs=24, rings=14)
        for sx in (1, -1):
            b.ellipsoid("hair_l", (sx * 2.62, -0.25, 20.55), (0.55, 0.95, 1.25), segs=16, rings=10)

    def hat_straw(b):
        # wide woven straw sun hat with teal hatband (lifted slightly so eyes stay clear)
        b.frustum("straw_d", (0, 0, 22.80), 4.45, 4.30, 0.38, sy=0.95, segs=32)
        b.frustum("straw", (0, 0, 23.07), 4.38, 4.18, 0.36, sy=0.95, segs=32)
        b.frustum("band", (0, 0, 23.57), 3.05, 2.98, 0.72, sy=0.95, segs=28)
        b.frustum("straw", (0, 0, 24.45), 2.95, 2.55, 1.35, sy=0.95, segs=28)
        b.ellipsoid("straw_l", (0, 0, 25.10), (2.56, 2.45, 0.85), segs=28, rings=14)

    def body_torso(b):
        b.ellipsoid("shirt", (0, 0, 13.75), (2.40, 1.72, 3.60), segs=28, rings=16)
        b.ellipsoid("shirt", (0, 0, 16.05), (2.92, 1.76, 1.50), segs=28, rings=14)
        b.ellipsoid("skin", (0, 0, 17.38), (0.98, 0.95, 0.88), segs=16, rings=10)
        b.ellipsoid("shirt_d", (0, -0.15, 16.95), (1.52, 1.38, 0.48), segs=20, rings=10)

    def outfit_vest(b):
        # full creek-teal utility vest wrapping the torso cleanly over the cream shirt
        b.ellipsoid("vest", (0, 0.05, 13.95), (2.66, 1.92, 3.05), segs=28, rings=16)
        b.frustum("vest", (0, 0, 15.35), 2.85, 2.75, 2.00, sy=0.72, segs=28)
        b.frustum("vest_d", (0, 0, 10.95), 2.60, 2.55, 0.85, sy=0.76, segs=28)
        # narrow vertical cream shirt strip down the front center of the open vest
        b.ellipsoid("shirt", (0, -1.88, 14.55), (0.58, 0.36, 2.65), segs=14, rings=10)
        b.ellipsoid("shirt_d", (0, -1.96, 16.25), (0.76, 0.34, 0.62), segs=14, rings=10)
        for sx in (1, -1):
            b.ellipsoid("vest_l", (sx * 1.46, -1.78, 12.65), (0.74, 0.38, 0.68), segs=14, rings=10)
            b.ellipsoid("vest_l", (sx * 1.40, -1.74, 14.95), (0.62, 0.34, 0.50), segs=12, rings=8)
            b.ellipsoid("vest", (sx * 1.80, 0, 16.45), (1.06, 1.55, 0.72), segs=16, rings=10)

    def body_pelvis(b):
        # solid hips block bridges torso and thighs so walking without a skirt shows no gap
        b.ellipsoid("pants", (0, 0, 9.90), (2.42, 1.72, 1.68), segs=24, rings=14)
        b.ellipsoid("pants_d", (0, 0, 9.05), (2.25, 1.58, 1.05), segs=22, rings=12)

    add("body_head", (0, 0, 17.5), body_head)
    add("hair_cap", (0, 0, 17.5), hair_cap)
    add("hat_straw", (0, 0, 17.5), hat_straw)
    add("body_torso", (0, 0, 10), body_torso)
    add("outfit_vest", (0, 0, 10), outfit_vest)
    add("body_pelvis", (0, 0, 10), body_pelvis)

    for sx, tag in ((1, "L"), (-1, "R")):
        def arm(b, sx=sx):
            b.ellipsoid("shirt", (sx * 3.45, 0, 15.20), (0.88, 0.92, 1.85), segs=20, rings=14)
            b.ellipsoid("shirt_d", (sx * 3.48, 0, 13.30), (0.92, 0.96, 0.44), segs=20, rings=10)

        def forearm(b, sx=sx):
            b.ellipsoid("skin", (sx * 3.52, -0.10, 10.85), (0.68, 0.70, 1.95), segs=20, rings=12)
            b.ellipsoid("skin", (sx * 3.56, -0.20, 8.60), (0.72, 0.72, 0.76), segs=20, rings=12)

        def thigh(b, sx=sx):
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
    "hat_straw": "head",
    "body_torso": "spine",
    "outfit_vest": "spine",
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
