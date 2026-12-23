"""Source of truth for character `lowpoly-gardener-01`.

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
    "skin": (254, 167, 126),
    "skin_d": (250, 140, 92),
    "skin_n": (250, 155, 116),
    "mouth": (176, 86, 68),
    "blush": (231, 86, 55),
    "eye": (13, 3, 4),
    "shirt": (241, 213, 188),
    "shirt_d": (225, 187, 163),
    "moss": (147, 163, 95),
    "moss_l": (183, 194, 127),
    "moss_d": (111, 130, 72),
    "pants": (82, 22, 11),
    "boot": (103, 32, 13),
    "boot_h": (148, 43, 2),
    "hair": (58, 32, 20),
    "hair_l": (92, 52, 32),
    "hair_h": (148, 43, 2),
}

# ---------------------------------------------------------------- export metadata
META = {
    "id": "lowpoly-gardener-01",
    "display_name": "Low-poly Gardener 01",
    "canvas": (48, 64),
    "anchor": (24, 54.35),          # foot anchor pixel on the canvas (derived from camera)
    "fps": 11,                      # walk playback rate the cycle was tuned for
    "speed_px": 43,                 # ground speed that matches stride at fps above
    "outline": (58, 32, 20),        # 1px outline colour (sRGB)
    "part_count": 13,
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
            b.ellipsoid("blush", (sx * 1.85, -1.78, 19.55), (0.36, 0.20, 0.20), segs=12, rings=8)
        b.ellipsoid("skin_n", (0, -2.66, 19.95), (0.18, 0.20, 0.17), segs=12, rings=8)
        b.ellipsoid("mouth", (0, -2.28, 19.15), (0.26, 0.15, 0.12), segs=12, rings=8)

    def hair_cap(b):
        b.ellipsoid("hair", (0, 0.55, 21.60), (3.55, 2.90, 3.60), segs=32, rings=20)
        b.ellipsoid("hair", (0, -2.35, 22.45), (3.10, 1.25, 1.15), segs=24, rings=12)
        b.ellipsoid("hair", (-2.00, -2.40, 22.10), (1.20, 1.15, 1.25), segs=20, rings=12)
        b.ellipsoid("hair", (2.05, -2.35, 22.55), (1.05, 1.05, 0.95), segs=20, rings=12)

    def hair_long(b):
        b.ellipsoid("hair", (0, 1.55, 16.30), (3.15, 1.35, 4.90), segs=28, rings=16)
        b.ellipsoid("hair", (0, 1.50, 11.60), (2.40, 1.10, 3.10), segs=24, rings=12)
        b.ellipsoid("hair_l", (0.25, 2.70, 15.60), (1.25, 0.45, 2.90), segs=20, rings=12)
        for sx in (1, -1):
            b.ellipsoid("hair", (sx * 2.75, -0.55, 16.60), (0.68, 0.90, 2.50), segs=20, rings=12)
            b.ellipsoid("hair", (sx * 2.70, -0.70, 12.40), (0.58, 0.80, 2.90), segs=20, rings=12)
            b.ellipsoid("hair_l", (sx * 2.86, -1.32, 14.60), (0.24, 0.22, 1.50), segs=12, rings=8)

    def body_torso(b):
        b.ellipsoid("shirt", (0, 0, 13.80), (2.30, 1.75, 3.60), segs=28, rings=16)
        b.ellipsoid("shirt", (0, 0, 16.10), (2.95, 1.80, 1.50), segs=28, rings=14)
        b.ellipsoid("skin", (0, 0, 17.30), (0.95, 0.95, 0.85), segs=16, rings=10)
        b.ellipsoid("shirt_d", (0, -0.10, 16.95), (1.45, 1.35, 0.45), segs=20, rings=10)

    def outfit_apron(b):
        b.ellipsoid("moss", (0, -0.85, 13.85), (2.20, 1.35, 3.15), segs=28, rings=14)
        b.ellipsoid("moss_l", (0, -1.70, 16.55), (1.30, 0.55, 0.38), segs=16, rings=10)
        # knee-length skirt: hem stays above the knee so thighs never poke through
        b.frustum("moss", (0, 0, 9.45), 2.45, 2.25, 5.00, sy=0.95)
        b.frustum("moss_d", (0, 0, 7.20), 2.55, 2.50, 0.55, sy=0.95)
        b.ellipsoid("moss_d", (0, -1.95, 12.00), (1.95, 0.50, 0.35), segs=20, rings=10)
        for sx in (1, -1):
            b.ellipsoid("moss_l", (sx * 1.08, -1.95, 9.05), (0.48, 0.42, 0.50), segs=16, rings=10)

    add("body_head", (0, 0, 17.5), body_head)
    add("hair_cap", (0, 0, 17.5), hair_cap)
    add("hair_long", (0, 0, 10), hair_long)
    add("body_torso", (0, 0, 10), body_torso)
    add("outfit_apron", (0, 0, 10), outfit_apron)

    for sx, tag in ((1, "L"), (-1, "R")):
        def arm(b, sx=sx):
            b.ellipsoid("shirt", (sx * 3.40, 0, 15.20), (0.82, 0.88, 1.85), segs=20, rings=14)
            b.ellipsoid("shirt_d", (sx * 3.42, 0, 13.30), (0.86, 0.92, 0.42), segs=20, rings=10)

        def forearm(b, sx=sx):
            b.ellipsoid("skin", (sx * 3.52, -0.10, 10.85), (0.64, 0.66, 1.95), segs=20, rings=12)
            b.ellipsoid("skin", (sx * 3.56, -0.20, 8.55), (0.68, 0.68, 0.74), segs=20, rings=12)

        def thigh(b, sx=sx):
            b.ellipsoid("pants", (sx * 1.50, 0, 8.75), (0.82, 0.88, 2.45), segs=20, rings=12)

        def shin(b, sx=sx):
            b.ellipsoid("pants", (sx * 1.62, 0, 4.45), (0.95, 1.00, 1.85), segs=20, rings=12)
            # ankle bridge closes the gap between trouser leg and boot top (else outline paints a seam)
            b.ellipsoid("pants", (sx * 1.65, -0.20, 2.55), (0.95, 1.15, 1.05), segs=20, rings=12)
            b.ellipsoid("boot", (sx * 1.68, -0.70, 1.15), (1.00, 1.60, 1.15), segs=24, rings=14)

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
    "hair_long": "spine",
    "body_torso": "spine",
    "outfit_apron": "spine",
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
# Half a cycle (4 frames); the other half is the left/right mirror (see pipeline.mirror_pose).
# Angles in degrees:
#   thigh  rx<0 forward, rx>0 back      shin  rx>0 bends the knee
#   arm    rx>0 swings back, rx<0 front forearm rx<0 bends the elbow
#   dx     hips sideways shift (voxels, +X = character left)
#   dz     hips vertical offset (voxels, negative = crouch)
#   hips_yaw / spine_yaw  counter-rotation about world Z; pitch = forward lean
HALF_CYCLE = [
    {"thighL": -23, "shinL": 5, "thighR": 19, "shinR": 10, "armL": 18, "forearmL": -8, "armR": -18, "forearmR": -16, "dx": 0.0, "dz": -0.3, "hips_yaw": -5, "spine_yaw": 5, "pitch": 4},
    {"thighL": -16, "shinL": 15, "thighR": 9, "shinR": 27, "armL": 9, "forearmL": -9, "armR": -9, "forearmR": -14, "dx": 0.18, "dz": -0.45, "hips_yaw": -3, "spine_yaw": 3, "pitch": 4},
    {"thighL": -2, "shinL": 6, "thighR": -8, "shinR": 24, "armL": 0, "forearmL": -10, "armR": 0, "forearmR": -10, "dx": 0.25, "dz": 0.10, "hips_yaw": 0, "spine_yaw": 0, "pitch": 4},
    {"thighL": 10, "shinL": 10, "thighR": -20, "shinR": 18, "armL": -9, "forearmL": -14, "armR": 9, "forearmR": -9, "dx": 0.14, "dz": -0.05, "hips_yaw": 3, "spine_yaw": -3, "pitch": 4},
]
