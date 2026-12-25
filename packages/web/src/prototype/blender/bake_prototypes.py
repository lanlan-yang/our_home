"""PROTOTYPE (throwaway, #47 exploration): Blender 5.3 baker for 4 character art styles.

Renders the same sculpted chibi painter (`lowpoly-painter-01` reference subject) in
4 radically distinct rendering/proportion approaches into `.tmp/avatar-proto/<id>/raw/`:

  A - eevee-cel-24      : native 24x32, BLENDER_EEVEE 3-stop hue-shifted cel shader
  B - sculpt-chibi-32   : native 32x40, BLENDER_EEVEE 4-stop painterly cel + ID crease pass
  C - clay-storybook-24 : native 24x32, CYCLES matte clay + soft raytraced AO (no dark outline)
  D - hd2d-hi-res-48    : native 48x64, BLENDER_EEVEE 4-stop cel + ID crease pass (2x HD-2D layer)

Run via:
  "D:\\Program\\Blender\\blender.exe" --background --python \
      packages/web/src/prototype/blender/bake_prototypes.py -- --variants A,B,C,D
"""
import argparse
import json
import math
import os
import sys
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "..", "..", "..", ".."))
OUT_ROOT = os.path.join(REPO_ROOT, ".tmp", "avatar-proto")

V = 0.1  # 1 voxel = 0.1 m

DIRECTIONS = [
    ("south", 0),
    ("south-east", 45),
    ("east", 90),
    ("north-east", 135),
    ("north", 180),
    ("north-west", 225),
    ("west", 270),
    ("south-west", 315),
]

# Hue-shifted cel palette: (shadow_cool, mid_base, highlight_warm) in sRGB 0-255
CEL_PALETTE = {
    "skin":       ((222, 134, 118), (255, 196, 162), (255, 224, 200)),
    "blush":      ((210, 82, 92),   (240, 118, 116), (250, 148, 140)),
    "mouth":      ((140, 56, 62),   (182, 84, 78),   (204, 108, 96)),
    "eye":        ((24, 12, 26),    (46, 24, 38),    (76, 44, 58)),
    "eye_iris":   ((78, 42, 68),    (128, 76, 98),   (174, 122, 136)),
    "eye_hi":     ((255, 248, 244), (255, 255, 255), (255, 255, 255)),
    "brow":       ((112, 68, 44),   (144, 92, 54),   (168, 112, 68)),
    "hair":       ((150, 92, 62),   (216, 160, 86),  (248, 212, 138)),
    "hair_deep":  ((124, 72, 52),   (182, 126, 66),  (220, 174, 104)),
    "beret":      ((74, 24, 54),    (132, 46, 78),   (176, 78, 108)),
    "beret_trim": ((54, 18, 44),    (96, 32, 60),    (136, 54, 82)),
    "gold":       ((172, 112, 36),  (234, 186, 78),  (255, 232, 150)),
    "shirt":      ((198, 172, 176), (246, 234, 220), (255, 248, 240)),
    "bow":        ((92, 28, 56),    (168, 52, 82),   (214, 88, 114)),
    "smock":      ((142, 56, 86),   (214, 102, 126), (244, 150, 166)),
    "smock_trim": ((104, 38, 66),   (164, 68, 94),   (204, 102, 124)),
    "pocket":     ((168, 76, 102),  (232, 132, 150), (252, 182, 194)),
    "brush_wood": ((96, 54, 36),    (152, 96, 58),   (194, 136, 88)),
    "brush_tip":  ((36, 118, 146),  (74, 192, 206),  (154, 238, 242)),
    "palette_w":  ((152, 108, 78),  (212, 168, 124), (240, 204, 164)),
    "paint_red":  ((176, 48, 60),   (232, 84, 84),   (252, 134, 122)),
    "paint_yel":  ((196, 146, 38),  (248, 212, 84),  (255, 238, 152)),
    "pants":      ((46, 24, 42),    (76, 42, 58),    (106, 66, 82)),
    "boot":       ((62, 28, 34),    (106, 52, 42),   (148, 82, 62)),
    "boot_cuff":  ((98, 52, 46),    (148, 86, 66),   (192, 126, 94)),
    "sole":       ((38, 20, 24),    (58, 34, 32),    (82, 50, 44)),
}

# Distinct region colors for material-ID crease detection pass (variants B & D)
ID_GROUP_COLORS = {
    "skin":       (255, 180, 140),
    "blush":      (255, 180, 140),
    "mouth":      (180, 80, 80),
    "eye":        (30, 15, 25),
    "eye_iris":   (30, 15, 25),
    "eye_hi":     (255, 255, 255),
    "brow":       (110, 60, 40),
    "hair":       (230, 180, 60),
    "hair_deep":  (230, 180, 60),
    "beret":      (160, 40, 120),
    "beret_trim": (120, 20, 90),
    "gold":       (255, 220, 40),
    "shirt":      (240, 240, 220),
    "bow":        (220, 40, 80),
    "smock":      (220, 100, 140),
    "smock_trim": (170, 50, 100),
    "pocket":     (255, 140, 180),
    "brush_wood": (130, 80, 40),
    "brush_tip":  (40, 210, 230),
    "palette_w":  (190, 150, 100),
    "paint_red":  (250, 50, 50),
    "paint_yel":  (250, 230, 40),
    "pants":      (70, 40, 90),
    "boot":       (110, 50, 30),
    "boot_cuff":  (160, 90, 50),
    "sole":       (40, 20, 20),
}

VARIANTS = {
    "A": {
        "id": "eevee-cel-24",
        "engine": "BLENDER_EEVEE",
        "canvas": (24, 32),
        "ortho_scale": 3.05,
        "cam_target_z": 1.32,
        "cel_steps": 3,
        "use_id_pass": False,
        "bold_eyes": True,
        "world_scale": 1.0,
        "hi_res_factor": 1,
        "label": "EEVEE 三阶赛璐珞 24×32",
        "subtitle": "原生 24×32 · 色偏描边 + 二次运动",
    },
    "B": {
        "id": "sculpt-chibi-32",
        "engine": "BLENDER_EEVEE",
        "canvas": (32, 40),
        "ortho_scale": 2.95,
        "cam_target_z": 1.32,
        "cel_steps": 4,
        "use_id_pass": True,
        "bold_eyes": False,
        "world_scale": 1.0,
        "hi_res_factor": 1,
        "label": "精雕发束赛璐珞 32×40",
        "subtitle": "大像素预算 · 内折线 + 画笔细节",
    },
    "C": {
        "id": "clay-storybook-24",
        "engine": "CYCLES",
        "canvas": (24, 32),
        "ortho_scale": 3.05,
        "cam_target_z": 1.32,
        "cel_steps": 0,
        "use_id_pass": False,
        "bold_eyes": True,
        "world_scale": 1.0,
        "hi_res_factor": 1,
        "label": "绘本微雕陶土 24×32",
        "subtitle": "Cycles 柔光 + 自然 AO · 无硬黑边",
    },
    "D": {
        "id": "hd2d-hi-res-48",
        "engine": "BLENDER_EEVEE",
        "canvas": (48, 64),
        "ortho_scale": 3.05,
        "cam_target_z": 1.32,
        "cel_steps": 4,
        "use_id_pass": True,
        "bold_eyes": False,
        "world_scale": 0.5,
        "hi_res_factor": 2,
        "label": "HD-2D 高清精绘 48×64",
        "subtitle": "2× 密像素直出 · 零抽样丢眼",
    },
}


def srgb_to_lin(u):
    u /= 255.0
    return u / 12.92 if u <= 0.04045 else ((u + 0.055) / 1.055) ** 2.4


def rgb_lin(rgb):
    return (srgb_to_lin(rgb[0]), srgb_to_lin(rgb[1]), srgb_to_lin(rgb[2]), 1.0)


def clear_scene():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for block in list(coll):
            if block.users == 0:
                coll.remove(block)


def make_material(key, mode, cel_steps=3):
    name = f"mat_{mode}_{key}"
    existing = bpy.data.materials.get(name)
    if existing:
        return existing
    m = bpy.data.materials.new(name)
    shadow, mid, hi = CEL_PALETTE[key]
    m.diffuse_color = rgb_lin(mid)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (600, 0)

    if mode == "id":
        emit = nt.nodes.new("ShaderNodeEmission")
        emit.inputs["Color"].default_value = rgb_lin(ID_GROUP_COLORS[key])
        emit.inputs["Strength"].default_value = 1.0
        nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
        return m

    if mode == "clay":
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Base Color"].default_value = rgb_lin(mid)
        bsdf.inputs["Roughness"].default_value = 0.86 if key != "eye_hi" else 0.14
        if key == "eye_hi":
            bsdf.inputs["Emission Color"].default_value = (1.0, 1.0, 1.0, 1.0)
            bsdf.inputs["Emission Strength"].default_value = 1.15
        elif key in ("eye", "brow"):
            bsdf.inputs["Base Color"].default_value = rgb_lin((24, 12, 22))
            bsdf.inputs["Roughness"].default_value = 0.30
        elif key == "gold":
            bsdf.inputs["Metallic"].default_value = 0.55
            bsdf.inputs["Roughness"].default_value = 0.30
        elif key == "skin":
            if "Subsurface Weight" in bsdf.inputs:
                bsdf.inputs["Subsurface Weight"].default_value = 0.15
            if "Subsurface Scale" in bsdf.inputs:
                bsdf.inputs["Subsurface Scale"].default_value = 0.04
        if key in ("beret", "beret_trim", "smock", "smock_trim", "shirt", "bow"):
            if "Sheen Weight" in bsdf.inputs:
                bsdf.inputs["Sheen Weight"].default_value = 0.30
            if "Sheen Roughness" in bsdf.inputs:
                bsdf.inputs["Sheen Roughness"].default_value = 0.65
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
        return m

    # EEVEE hue-shifted cel shader
    if key == "eye_hi":
        emit = nt.nodes.new("ShaderNodeEmission")
        emit.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
        emit.inputs["Strength"].default_value = 1.05
        nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
        return m

    if key in ("eye", "brow", "mouth"):
        # Keep facial features crisp and high-contrast at all lighting angles
        emit = nt.nodes.new("ShaderNodeEmission")
        emit.inputs["Color"].default_value = rgb_lin(mid)
        emit.inputs["Strength"].default_value = 1.0
        nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
        return m

    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (-320, 0)
    bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.92
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.18

    s2r = nt.nodes.new("ShaderNodeShaderToRGB")
    s2r.location = (-80, 0)
    nt.links.new(bsdf.outputs["BSDF"], s2r.inputs["Shader"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.location = (180, 0)
    ramp.color_ramp.interpolation = "CONSTANT"
    elems = ramp.color_ramp.elements
    if cel_steps >= 4:
        # 4-stop painterly cel: deep cool shadow / soft shadow / midtone / sunlit highlight
        deep_s = (max(0, int(shadow[0] * 0.80)), max(0, int(shadow[1] * 0.78)), max(0, int(shadow[2] * 0.86)))
        elems[0].position = 0.0
        elems[0].color = rgb_lin(deep_s)
        elems[1].position = 0.24
        elems[1].color = rgb_lin(shadow)
        e2 = ramp.color_ramp.elements.new(0.46)
        e2.color = rgb_lin(mid)
        e3 = ramp.color_ramp.elements.new(0.76)
        e3.color = rgb_lin(hi)
    else:
        # 3-stop crisp cel: cool shadow / saturated midtone / warm sunlit highlight
        elems[0].position = 0.0
        elems[0].color = rgb_lin(shadow)
        elems[1].position = 0.36
        elems[1].color = rgb_lin(mid)
        e2 = ramp.color_ramp.elements.new(0.72)
        e2.color = rgb_lin(hi)

    nt.links.new(s2r.outputs["Color"], ramp.inputs["Fac"])

    # Slight warm rim accent on hair/beret/smock/boots to pop silhouette off green grass
    if key in ("hair", "hair_deep", "beret", "smock", "boot_cuff", "shirt"):
        lw = nt.nodes.new("ShaderNodeLayerWeight")
        lw.location = (-80, -240)
        lw.inputs["Blend"].default_value = 0.28
        rim_ramp = nt.nodes.new("ShaderNodeValToRGB")
        rim_ramp.location = (160, -240)
        rim_ramp.color_ramp.interpolation = "CONSTANT"
        rim_ramp.color_ramp.elements[0].position = 0.0
        rim_ramp.color_ramp.elements[0].color = (0, 0, 0, 1)
        rim_ramp.color_ramp.elements[1].position = 0.76
        rim_ramp.color_ramp.elements[1].color = (1, 1, 1, 1)
        nt.links.new(lw.outputs["Facing"], rim_ramp.inputs["Fac"])

        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.location = (420, 0)
        mix.inputs["B"].default_value = rgb_lin(hi)
        # Keep rim subtle (0.35 strength) so colors stay grounded
        math_mul = nt.nodes.new("ShaderNodeMath")
        math_mul.operation = "MULTIPLY"
        math_mul.inputs[1].default_value = 0.32
        nt.links.new(rim_ramp.outputs["Color"], math_mul.inputs[0])
        nt.links.new(math_mul.outputs["Value"], mix.inputs["Factor"])
        nt.links.new(ramp.outputs["Color"], mix.inputs["A"])
        nt.links.new(mix.outputs["Result"], out.inputs["Surface"])
    else:
        nt.links.new(ramp.outputs["Color"], out.inputs["Surface"])

    return m


class MeshBuilder:
    """Helper for sculpted smooth chibi meshes using ellipsoids, tapered tubes/ribbons, and cones."""

    def __init__(self, name, mode, cel_steps=3):
        self.name = name
        self.mode = mode
        self.cel_steps = cel_steps
        self.bm = bmesh.new()
        self.keys = []

    def _mi(self, key):
        if key not in self.keys:
            self.keys.append(key)
        return self.keys.index(key)

    def _tag_faces(self, verts, mi):
        faces = set()
        for v in verts:
            faces.update(v.link_faces)
        for f in faces:
            f.material_index = mi
            f.smooth = True

    def ellipsoid(self, key, center, radii, rot=(0, 0, 0), segs=24, rings=14):
        mi = self._mi(key)
        ret = bmesh.ops.create_uvsphere(self.bm, u_segments=segs, v_segments=rings, radius=1.0)
        R = Euler([math.radians(a) for a in rot], "XYZ").to_matrix()
        c = Vector(center) * V
        for v in ret["verts"]:
            p = Vector((v.co.x * radii[0], v.co.y * radii[1], v.co.z * radii[2])) * V
            v.co = R @ p + c
        self._tag_faces(ret["verts"], mi)

    def frustum(self, key, center, r_bottom, r_top, height, sy=1.0, segs=28, rot=(0, 0, 0)):
        mi = self._mi(key)
        ret = bmesh.ops.create_cone(
            self.bm, cap_ends=True, cap_tris=False, segments=segs,
            radius1=r_bottom, radius2=r_top, depth=height
        )
        R = Euler([math.radians(a) for a in rot], "XYZ").to_matrix()
        c = Vector(center) * V
        for v in ret["verts"]:
            p = Vector((v.co.x, v.co.y * sy, v.co.z)) * V
            v.co = R @ p + c
        self._tag_faces(ret["verts"], mi)

    def ribbon(self, key, points, radii_xy, segs=12):
        """Swept tapered elliptical lock along a 3D polyline (for sculpted hair strands/ribbons)."""
        mi = self._mi(key)
        n = len(points)
        rings = []
        pts = [Vector(p) * V for p in points]
        for i, p in enumerate(pts):
            if i == 0:
                tangent = (pts[1] - pts[0]).normalized()
            elif i == n - 1:
                tangent = (pts[-1] - pts[-2]).normalized()
            else:
                tangent = (pts[i + 1] - pts[i - 1]).normalized()
            ref = Vector((0, 1, 0)) if abs(tangent.y) < 0.85 else Vector((1, 0, 0))
            side = tangent.cross(ref).normalized()
            normal = side.cross(tangent).normalized()
            rx, ry = radii_xy[i]
            ring = []
            for s in range(segs):
                ang = (2.0 * math.pi * s) / segs
                offset = side * (math.cos(ang) * rx * V) + normal * (math.sin(ang) * ry * V)
                ring.append(self.bm.verts.new(p + offset))
            rings.append(ring)
        created_verts = [v for r in rings for v in r]
        for i in range(n - 1):
            r0, r1 = rings[i], rings[i + 1]
            for s in range(segs):
                sn = (s + 1) % segs
                f = self.bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
                f.material_index = mi
                f.smooth = True
        # Caps
        c0 = self.bm.verts.new(pts[0])
        c1 = self.bm.verts.new(pts[-1])
        created_verts.extend([c0, c1])
        for s in range(segs):
            sn = (s + 1) % segs
            f0 = self.bm.faces.new((c0, rings[0][sn], rings[0][s]))
            f0.material_index = mi
            f0.smooth = True
            f1 = self.bm.faces.new((c1, rings[-1][s], rings[-1][sn]))
            f1.material_index = mi
            f1.smooth = True

    def finish(self, pivot=(0, 0, 0), parent=None):
        mesh = bpy.data.meshes.new(self.name)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for k in self.keys:
            mesh.materials.append(make_material(k, self.mode, self.cel_steps))
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        p = Vector(pivot) * V
        for v in mesh.vertices:
            v.co -= p
        obj.location = p
        if parent is not None:
            obj.parent = parent
        return obj


def build_character_parts(root, mode, cel_steps, bold_eyes):
    """Build the sculpted chibi painter with secondary-motion-ready parts and blink meshes."""
    objs = []

    def add(name, pivot, fn):
        b = MeshBuilder(name, mode, cel_steps)
        fn(b)
        obj = b.finish(pivot=pivot, parent=root)
        objs.append(obj)
        return obj

    # Expressive chibi head (~1.2x bigger than baseline so eyes & expression shine)
    def head_base(b):
        # Soft slightly-wider chibi face shape with clear cheek plane
        b.ellipsoid("skin", (0, 0, 20.55), (3.48, 3.22, 3.18), segs=32, rings=20)
        for sx in (1, -1):
            b.ellipsoid("skin", (sx * 1.95, -1.08, 19.65), (1.35, 1.38, 1.15), segs=18, rings=12)
            # Rosy blush ovals tucked gently under outer eye corners
            b.ellipsoid("blush", (sx * 2.18, -2.42, 19.35), (0.62, 0.28, 0.34), segs=14, rings=8)
        # Tiny warm smile
        b.ribbon("mouth", [(-0.46, -2.98, 18.88), (0, -3.12, 18.68), (0.46, -2.98, 18.88)],
                 [(0.12, 0.12), (0.17, 0.14), (0.12, 0.12)], segs=8)
        # Gentle eyebrows (visible clearly above eyes under raised bangs)
        for sx in (1, -1):
            b.ribbon("brow", [
                (sx * 0.72, -2.95, 21.82),
                (sx * 1.25, -2.94, 21.96),
                (sx * 1.78, -2.72, 21.82),
            ], [(0.11, 0.10), (0.14, 0.11), (0.10, 0.09)], segs=8)

    def eyes_open(b):
        if bold_eyes:
            # Bold solid dark eyes with tiny crisp pupil depth (prevents catchlight eating pupil at 24x32)
            for sx in (1, -1):
                b.ellipsoid("eye", (sx * 1.38, -3.14, 20.18), (0.76, 0.42, 0.92), segs=18, rings=12)
                b.ellipsoid("eye_hi", (sx * 1.38 - 0.18, -3.48, 20.66), (0.16, 0.14, 0.16), segs=8, rings=6)
        else:
            # Detailed expressive eyes for 32x40 and 48x64
            for sx in (1, -1):
                b.ellipsoid("eye", (sx * 1.36, -3.08, 20.26), (0.72, 0.36, 0.86), segs=20, rings=12)
                b.ribbon("eye", [
                    (sx * 0.62, -3.08, 20.82),
                    (sx * 1.34, -3.24, 21.08),
                    (sx * 2.10, -2.90, 20.86),
                ], [(0.12, 0.12), (0.20, 0.18), (0.14, 0.12)], segs=8)
                b.ellipsoid("eye_iris", (sx * 1.36, -3.22, 19.90), (0.50, 0.24, 0.40), segs=14, rings=10)
                b.ellipsoid("eye_hi", (sx * 1.36 - 0.24, -3.42, 20.66), (0.26, 0.20, 0.28), segs=12, rings=8)
                b.ellipsoid("eye_hi", (sx * 1.36 + 0.22, -3.38, 19.86), (0.13, 0.14, 0.13), segs=10, rings=6)

    def eyes_closed(b):
        # Happy curved closed-eye blink arcs (clean dark crescent right at eye level)
        for sx in (1, -1):
            b.ribbon("eye", [
                (sx * 0.58, -3.06, 20.36),
                (sx * 1.36, -3.30, 19.98),
                (sx * 2.12, -2.96, 20.36),
            ], [(0.19, 0.17), (0.29, 0.22), (0.19, 0.17)], segs=10)

    def hair_crown(b):
        # Main sculpted rounded crown tucked high so bangs NEVER shadow the eyes
        b.ellipsoid("hair", (0, 0.55, 22.35), (4.05, 3.55, 3.35), segs=32, rings=20)
        b.ellipsoid("hair_deep", (0, 1.05, 21.15), (3.85, 3.00, 2.40), segs=24, rings=14)
        # Raised feathered bangs cleanly clearing eyebrows and eyes!
        bang_specs = [
            ([(-0.38, -2.0, 24.1), (-0.72, -3.15, 23.05), (-1.05, -3.28, 22.30)], [(0.98, 0.80), (0.88, 0.58), (0.34, 0.24)]),
            ([(-1.38, -1.75, 23.9), (-1.92, -2.90, 22.85), (-2.32, -2.92, 21.95)], [(0.92, 0.74), (0.84, 0.54), (0.32, 0.24)]),
            ([(0.24, -2.0, 24.15), (0.58, -3.15, 23.10), (0.95, -3.26, 22.38)], [(1.00, 0.80), (0.88, 0.56), (0.34, 0.24)]),
            ([(1.32, -1.75, 23.92), (1.88, -2.88, 22.88), (2.32, -2.88, 21.98)], [(0.92, 0.74), (0.84, 0.54), (0.32, 0.24)]),
            ([(-0.08, -2.35, 24.2), (0.14, -3.25, 23.40), (-0.10, -3.28, 22.62)], [(0.55, 0.44), (0.48, 0.34), (0.18, 0.14)]),
        ]
        for pts, rads in bang_specs:
            b.ribbon("hair", pts, rads, segs=10)
        # Cheek-framing curved bob side locks (tapered inward toward chin!)
        for sx in (1, -1):
            b.ribbon("hair", [
                (sx * 3.15, -0.25, 22.50),
                (sx * 3.74, -1.05, 20.60),
                (sx * 3.48, -1.42, 18.85),
                (sx * 2.95, -1.35, 17.65),
            ], [(0.95, 1.12), (0.90, 1.05), (0.70, 0.78), (0.34, 0.40)], segs=12)
            b.ribbon("hair_deep", [
                (sx * 3.25, 0.85, 22.10),
                (sx * 3.85, 0.62, 19.90),
                (sx * 3.48, 0.38, 18.10),
            ], [(1.05, 1.08), (1.00, 1.02), (0.45, 0.50)], segs=10)

    def hair_back(b):
        # Secondary-motion layered honey-blonde bob tail curtains
        b.ellipsoid("hair", (0, 1.95, 19.65), (3.65, 1.75, 2.35), segs=26, rings=14)
        for ox, len_d, rad_s in [(-2.35, 17.15, 0.92), (-1.15, 16.85, 1.05), (0.0, 16.70, 1.12), (1.15, 16.85, 1.05), (2.35, 17.15, 0.92)]:
            key = "hair" if abs(ox) < 2.0 else "hair_deep"
            b.ribbon(key, [
                (ox * 0.88, 1.65, 21.10),
                (ox * 1.05, 2.35, 19.20),
                (ox * 1.12, 2.65, len_d + 0.70),
                (ox * 1.04, 2.25, len_d),
            ], [(rad_s, 0.95), (rad_s * 1.06, 0.95), (rad_s * 0.78, 0.72), (0.28, 0.28)], segs=10)

    def hat_beret(b):
        # Tilted artist beret with folded band, drooping beret crown, top stem, and gold pin
        b.ellipsoid("beret_trim", (0.22, 0.20, 24.05), (3.45, 3.25, 0.82), rot=(9, -15, 0), segs=28, rings=14)
        b.ellipsoid("beret", (0.78, 0.12, 25.05), (4.35, 3.95, 1.38), rot=(9, -19, 0), segs=32, rings=16)
        b.ellipsoid("beret", (1.85, 0.35, 24.55), (2.15, 2.45, 0.95), rot=(12, -26, 0), segs=20, rings=12)
        # Top stem nub
        b.ribbon("beret_trim", [(1.12, 0.20, 26.20), (1.32, 0.25, 27.00)], [(0.34, 0.34), (0.22, 0.22)], segs=8)
        # Tiny shiny gold artist pin on the front-left band
        b.ellipsoid("gold", (-1.55, -2.55, 24.62), (0.48, 0.32, 0.48), rot=(9, -15, 0), segs=12, rings=8)

    def body_torso(b):
        # Cream blouse + neat slender neck + tucked collar + berry throat bow
        b.ellipsoid("skin", (0, 0, 17.25), (0.92, 0.92, 1.05), segs=16, rings=10)
        b.ellipsoid("shirt", (0, 0, 14.35), (2.40, 1.82, 2.95), segs=26, rings=14)
        b.ellipsoid("shirt", (0, 0, 16.05), (2.92, 1.82, 1.25), segs=24, rings=12)
        # Neat tucked collar tucked safely below chin/smile
        for sx in (1, -1):
            b.ellipsoid("shirt", (sx * 0.92, -1.18, 16.45), (0.98, 0.72, 0.36), rot=(12, sx * 10, 0), segs=16, rings=10)
        # Vivid berry neck bow (center knot + 2 winged loops + 2 tiny hanging tails)
        b.ellipsoid("bow", (0, -1.98, 15.95), (0.45, 0.36, 0.42), segs=12, rings=8)
        for sx in (1, -1):
            b.ellipsoid("bow", (sx * 0.90, -1.90, 16.02), (0.80, 0.34, 0.48), rot=(0, sx * -16, sx * -10), segs=14, rings=8)
            b.ribbon("bow", [(sx * 0.24, -2.02, 15.72), (sx * 0.52, -2.14, 14.55)], [(0.24, 0.14), (0.28, 0.12)], segs=8)

    def smock_bib(b):
        # Upper rose artist smock bodice & straps
        b.ellipsoid("smock", (0, 0, 13.75), (2.68, 2.15, 2.65), segs=26, rings=14)
        # Darkened waist sash belt + rear cute sash bow!
        b.ellipsoid("smock_trim", (0, 0, 11.75), (2.78, 2.25, 0.48), segs=26, rings=10)
        b.ellipsoid("bow", (0, 2.38, 11.70), (0.50, 0.42, 0.45), segs=12, rings=8)
        for sx in (1, -1):
            b.ellipsoid("bow", (sx * 0.95, 2.35, 11.75), (0.85, 0.38, 0.52), rot=(0, sx * 14, sx * 12), segs=14, rings=8)
            b.ribbon("bow", [(sx * 0.32, 2.42, 11.45), (sx * 0.65, 2.62, 9.85)], [(0.26, 0.14), (0.34, 0.12)], segs=8)
        # Button accents on front bib
        for sx in (1, -1):
            b.ellipsoid("gold", (sx * 0.72, -2.18, 14.50), (0.28, 0.20, 0.28), segs=10, rings=8)

    def smock_skirt(b):
        # Clean smooth A-line flared artist skirt bound to secondary `skirt` bone
        b.frustum("smock", (0, 0, 9.60), 3.38, 2.58, 4.55, sy=0.96, segs=36)
        b.frustum("smock_trim", (0, 0, 7.50), 3.50, 3.35, 0.72, sy=0.96, segs=36)
        # Front-left cream pocket with tiny turquoise-tipped paintbrush!
        b.ellipsoid("pocket", (-1.18, -2.55, 10.00), (0.86, 0.42, 0.88), rot=(12, 0, 14), segs=14, rings=10)
        b.ribbon("brush_wood", [(-1.38, -2.68, 9.80), (-1.72, -2.86, 11.72), (-1.85, -2.92, 12.22)],
                 [(0.20, 0.20), (0.18, 0.18), (0.16, 0.16)], segs=8)
        b.ellipsoid("brush_tip", (-1.92, -2.96, 12.52), (0.28, 0.28, 0.42), rot=(-10, -18, 0), segs=10, rings=8)
        # Front-right pocket + tiny wooden painter's palette charm with paint dabs!
        b.ellipsoid("pocket", (1.22, -2.55, 9.95), (0.84, 0.42, 0.85), rot=(12, 0, -14), segs=14, rings=10)
        b.ellipsoid("palette_w", (2.78, -1.58, 9.55), (0.96, 0.28, 0.76), rot=(8, 18, -32), segs=16, rings=10)
        b.ellipsoid("paint_red", (2.72, -1.84, 9.88), (0.26, 0.16, 0.22), segs=8, rings=6)
        b.ellipsoid("paint_yel", (3.08, -1.68, 9.48), (0.26, 0.16, 0.22), segs=8, rings=6)

    add("body_head", (0, 0, 17.5), head_base)
    open_eye_obj = add("eye_open", (0, 0, 17.5), eyes_open)
    closed_eye_obj = add("eye_closed", (0, 0, 17.5), eyes_closed)
    add("hair_crown", (0, 0, 17.5), hair_crown)
    add("hair_back", (0, 1.5, 21.0), hair_back)
    add("hat_beret", (0.2, 0.2, 23.8), hat_beret)
    add("body_torso", (0, 0, 11.5), body_torso)
    add("smock_bib", (0, 0, 11.5), smock_bib)
    add("smock_skirt", (0, 0, 11.5), smock_skirt)

    for sx, tag in ((1, "L"), (-1, "R")):
        def arm(b, sx=sx):
            # Puffy cream blouse sleeve with gathered cuff
            b.ellipsoid("shirt", (sx * 3.50, 0, 15.20), (1.16, 1.16, 1.85), segs=20, rings=12)
            b.ellipsoid("smock_trim", (sx * 3.58, 0, 13.55), (0.94, 0.94, 0.36), segs=18, rings=10)

        def forearm(b, sx=sx):
            b.ellipsoid("skin", (sx * 3.68, -0.10, 11.35), (0.72, 0.72, 1.85), segs=18, rings=12)
            b.ellipsoid("skin", (sx * 3.74, -0.22, 9.20), (0.82, 0.78, 0.82), segs=18, rings=12)

        def thigh(b, sx=sx):
            b.ellipsoid("pants", (sx * 1.52, 0, 8.65), (0.88, 0.92, 2.55), segs=18, rings=12)

        def shin(b, sx=sx):
            b.ellipsoid("pants", (sx * 1.62, 0, 4.60), (0.95, 1.00, 1.95), segs=18, rings=12)
            # Cuffed boot transition so ankles never show a gap
            b.ellipsoid("boot_cuff", (sx * 1.65, -0.15, 2.85), (1.18, 1.24, 0.65), segs=18, rings=10)
            b.ellipsoid("boot", (sx * 1.68, -0.58, 1.55), (1.08, 1.62, 1.25), segs=22, rings=12)
            b.ellipsoid("sole", (sx * 1.68, -0.60, 0.42), (1.10, 1.66, 0.42), segs=22, rings=8)

        add(f"body_arm_{tag}", (sx * 3.45, 0, 16.3), arm)
        add(f"body_forearm_{tag}", (sx * 3.64, 0, 13.0), forearm)
        add(f"body_thigh_{tag}", (sx * 1.55, 0, 10.0), thigh)
        add(f"body_shin_{tag}", (sx * 1.62, 0, 6.0), shin)

    return objs, open_eye_obj, closed_eye_obj


BONES = [
    ("hips", (0, 0, 10.0), (0, 0, 11.8), None),
    ("spine", (0, 0, 11.8), (0, 0, 17.2), "hips"),
    ("head", (0, 0, 17.5), (0, 0, 24.5), "spine"),
    ("hair_back", (0, 1.5, 21.0), (0, 2.4, 16.5), "head"),
    ("beret", (0.2, 0.2, 23.8), (0.8, 0.2, 26.8), "head"),
    ("skirt", (0, 0, 11.5), (0, 0, 7.2), "hips"),
    ("armL", (3.45, 0, 16.3), (3.64, 0, 13.0), "spine"),
    ("forearmL", (3.64, 0, 13.0), (3.74, 0, 9.0), "armL"),
    ("armR", (-3.45, 0, 16.3), (-3.64, 0, 13.0), "spine"),
    ("forearmR", (-3.64, 0, 13.0), (-3.74, 0, 9.0), "armR"),
    ("thighL", (1.55, 0, 10.0), (1.62, 0, 6.0), "hips"),
    ("shinL", (1.62, 0, 6.0), (1.68, 0, 0.0), "thighL"),
    ("thighR", (-1.55, 0, 10.0), (-1.62, 0, 6.0), "hips"),
    ("shinR", (-1.62, 0, 6.0), (-1.68, 0, 0.0), "thighR"),
]

BIND = {
    "body_head": "head",
    "eye_open": "head",
    "eye_closed": "head",
    "hair_crown": "head",
    "hair_back": "hair_back",
    "hat_beret": "beret",
    "body_torso": "spine",
    "smock_bib": "spine",
    "smock_skirt": "skirt",
    "body_arm_L": "armL",
    "body_forearm_L": "forearmL",
    "body_arm_R": "armR",
    "body_forearm_R": "forearmR",
    "body_thigh_L": "thighL",
    "body_shin_L": "shinL",
    "body_thigh_R": "thighR",
    "body_shin_R": "shinR",
}


def build_rig():
    arm_data = bpy.data.armatures.new("proto_rig")
    rig = bpy.data.objects.new("proto_rig", arm_data)
    bpy.context.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    ebs = {}
    for name, h, t, parent in BONES:
        eb = arm_data.edit_bones.new(name)
        eb.head = (h[0] * V, h[1] * V, h[2] * V)
        eb.tail = (t[0] * V, t[1] * V, t[2] * V)
        eb.roll = 0
        if parent:
            eb.parent = ebs[parent]
        ebs[name] = eb
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def bind_parts(rig, objs):
    for obj in objs:
        vg = obj.vertex_groups.new(name=BIND[obj.name])
        vg.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")
        mod = obj.modifiers.new("Armature", "ARMATURE")
        mod.object = rig


def mirror_pose(p):
    return {
        "thighL": p["thighR"], "shinL": p["shinR"],
        "thighR": p["thighL"], "shinR": p["shinL"],
        "armL": p["armR"], "forearmL": p["forearmR"],
        "armR": p["armL"], "forearmR": p["forearmL"],
        "dx": -p["dx"], "dz": p["dz"],
        "hips_yaw": -p["hips_yaw"], "spine_yaw": -p["spine_yaw"],
        "pitch": p["pitch"],
        "hair_rx": p["hair_rx"], "hair_rz": -p["hair_rz"],
        "beret_rx": p["beret_rx"], "beret_rz": -p["beret_rz"],
        "skirt_rx": p["skirt_rx"], "skirt_rz": -p["skirt_rz"],
        "head_rz": -p["head_rz"], "head_rx": p["head_rx"],
    }


def build_13_frames():
    # Lively joyful walk cycle half (4 frames) with secondary motion lag
    walk_half = [
        {"thighL": -24, "shinL": 6,  "thighR": 20, "shinR": 12, "armL": 22, "forearmL": -10, "armR": -22, "forearmR": -18,
         "dx": 0.0,  "dz": -0.35, "hips_yaw": -6, "spine_yaw": 6, "pitch": 5, "head_rx": -3, "head_rz": 0,
         "hair_rx": 10, "hair_rz": -4, "beret_rx": 3, "beret_rz": -2, "skirt_rx": 6, "skirt_rz": -4},
        {"thighL": -16, "shinL": 14, "thighR": 10, "shinR": 28, "armL": 11, "forearmL": -10, "armR": -11, "forearmR": -16,
         "dx": 0.16, "dz": -0.58, "hips_yaw": -3, "spine_yaw": 3, "pitch": 6, "head_rx": -2, "head_rz": 2,
         "hair_rx": 16, "hair_rz": -6, "beret_rx": 6, "beret_rz": -3, "skirt_rx": 10, "skirt_rz": -5},
        {"thighL": -2,  "shinL": 6,  "thighR": -9, "shinR": 24, "armL": 0,  "forearmL": -12, "armR": 0,   "forearmR": -12,
         "dx": 0.24, "dz": 0.35,  "hips_yaw": 0,  "spine_yaw": 0, "pitch": 4, "head_rx": -1, "head_rz": 1,
         "hair_rx": 4,  "hair_rz": 0,  "beret_rx": -2, "beret_rz": 1, "skirt_rx": -2, "skirt_rz": 0},
        {"thighL": 11,  "shinL": 10, "thighR": -21, "shinR": 18, "armL": -11, "forearmL": -16, "armR": 11, "forearmR": -10,
         "dx": 0.12, "dz": 0.12,  "hips_yaw": 3,  "spine_yaw": -3, "pitch": 4, "head_rx": -2, "head_rz": -1,
         "hair_rx": 6,  "hair_rz": 4,  "beret_rx": 2, "beret_rz": 2, "skirt_rx": 3, "skirt_rz": 3},
    ]
    walk = walk_half + [mirror_pose(p) for p in walk_half]

    # Natural planted-feet breathing idle (4 frames: cols 8-11)
    # Feet stay firmly planted; gentle upright breathing motion keeps chin & eyes crisp!
    idle = [
        {"thighL": 0, "shinL": 0, "thighR": 0, "shinR": 0, "armL": 2, "forearmL": -8,  "armR": 2, "forearmR": -8,
         "dx": 0.0, "dz": 0.0, "hips_yaw": 0, "spine_yaw": 0, "pitch": 0, "head_rx": 0, "head_rz": 0,
         "hair_rx": 0, "hair_rz": 0, "beret_rx": 0, "beret_rz": 0, "skirt_rx": 0, "skirt_rz": 0},
        {"thighL": 0, "shinL": 0, "thighR": 0, "shinR": 0, "armL": 4, "forearmL": -10, "armR": 4, "forearmR": -10,
         "dx": 0.0, "dz": 0.0, "hips_yaw": 0, "spine_yaw": 0, "pitch": -1.0, "head_rx": 0.5, "head_rz": 0.8,
         "hair_rx": -3.0, "hair_rz": 1.2, "beret_rx": -1.5, "beret_rz": 0.8, "skirt_rx": -1.2, "skirt_rz": 0},
        {"thighL": 0, "shinL": 0, "thighR": 0, "shinR": 0, "armL": 6, "forearmL": -12, "armR": 6, "forearmR": -12,
         "dx": 0.0, "dz": 0.0, "hips_yaw": 0, "spine_yaw": 0, "pitch": -1.8, "head_rx": 0.8, "head_rz": 1.2,
         "hair_rx": -5.5, "hair_rz": 1.8, "beret_rx": -2.5, "beret_rz": 1.2, "skirt_rx": -2.0, "skirt_rz": 0},
        {"thighL": 0, "shinL": 0, "thighR": 0, "shinR": 0, "armL": 3, "forearmL": -9,  "armR": 3, "forearmR": -9,
         "dx": 0.0, "dz": 0.0, "hips_yaw": 0, "spine_yaw": 0, "pitch": -0.8, "head_rx": 0.4, "head_rz": 0.5,
         "hair_rx": -2.0, "hair_rz": 0.8, "beret_rx": -1.0, "beret_rz": 0.5, "skirt_rx": -0.8, "skirt_rz": 0},
    ]

    # Frame 13 (col 12): blink = exact idle[0] pose with eyes swapped
    blink = dict(idle[0])
    return walk + idle + [blink]


def set_linear_fcurves(obj):
    if not obj.animation_data or not obj.animation_data.action:
        return
    act = obj.animation_data.action
    fcurves = getattr(act, "fcurves", None)
    if fcurves is None and hasattr(act, "layers"):
        fcurves = []
        for layer in act.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    fcurves.extend(bag.fcurves)
    for fc in fcurves or []:
        for kp in fc.keyframe_points:
            kp.interpolation = "LINEAR"


def animate_rig(rig, open_eye_obj, closed_eye_obj):
    poses = build_13_frames()
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="POSE")
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = len(poses)

    for pb in rig.pose.bones:
        pb.rotation_mode = "XYZ"
    bone_names = [b[0] for b in BONES]

    for i, pose in enumerate(poses):
        f = i + 1
        is_idle = f >= 9
        for name in bone_names:
            pb = rig.pose.bones[name]
            pb.rotation_euler = (0, 0, 0)
            pb.location = (0, 0, 0)
            pb.keyframe_insert("rotation_euler", frame=f)
            pb.keyframe_insert("location", frame=f)

        def rot(name, rx=0.0, ry=0.0, rz=0.0):
            pb = rig.pose.bones[name]
            pb.rotation_euler = (math.radians(rx), math.radians(ry), math.radians(rz))
            pb.keyframe_insert("rotation_euler", frame=f)

        rot("hips", 0, pose["hips_yaw"], 0)
        rot("spine", pose["pitch"], pose["spine_yaw"], 0)
        rot("head", -pose["pitch"] + pose["head_rx"], -pose["spine_yaw"] * 0.7, pose["head_rz"])
        rot("hair_back", pose["hair_rx"], 0, pose["hair_rz"])
        rot("beret", pose["beret_rx"], 0, pose["beret_rz"])
        rot("skirt", pose["skirt_rx"], 0, pose["skirt_rz"])

        for name in ("thighL", "shinL", "thighR", "shinR", "armL", "forearmL", "armR", "forearmR"):
            rot(name, pose[name])

        # Gentle upright chest lift on idle inhale (without moving legs off Z=0!)
        hips = rig.pose.bones["hips"]
        hips.location = (pose["dx"] * V, pose["dz"] * V, 0)
        hips.keyframe_insert("location", frame=f)
        if is_idle:
            # Tiny subtle breathing vertical expansion on spine instead of lifting feet
            spine = rig.pose.bones["spine"]
            breath_z = {9: 0.0, 10: 0.18, 11: 0.34, 12: 0.14, 13: 0.0}[f]
            spine.location = (0, breath_z * V, 0)
            spine.keyframe_insert("location", frame=f)

        # Toggle open / closed eyes for crisp frame 13 blink
        open_eye_obj.hide_render = (f == 13)
        open_eye_obj.hide_viewport = (f == 13)
        open_eye_obj.keyframe_insert("hide_render", frame=f)
        closed_eye_obj.hide_render = (f != 13)
        closed_eye_obj.hide_viewport = (f != 13)
        closed_eye_obj.keyframe_insert("hide_render", frame=f)

    set_linear_fcurves(rig)
    bpy.ops.object.mode_set(mode="OBJECT")
    scene.frame_set(1)
    return len(poses)


def setup_world_and_lights(mode):
    scene = bpy.context.scene
    world = bpy.data.worlds.get("ProtoWorld") or bpy.data.worlds.new("ProtoWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes.get("Background")
    if bg:
        if mode == "clay":
            bg.inputs["Color"].default_value = rgb_lin((218, 224, 238))
            bg.inputs["Strength"].default_value = 0.72
        elif mode == "id":
            bg.inputs["Color"].default_value = (0, 0, 0, 1)
            bg.inputs["Strength"].default_value = 0.0
        else:
            bg.inputs["Color"].default_value = rgb_lin((210, 200, 224))
            bg.inputs["Strength"].default_value = 0.65

    if mode == "id":
        return

    if mode == "clay":
        # Balanced warm sunlit figurine lighting with rich soft AO
        key_data = bpy.data.lights.new("key_area", type="AREA")
        key_data.energy = 780.0
        key_data.size = 4.6
        key_data.color = (1.0, 0.94, 0.85)
        key = bpy.data.objects.new("key_area", key_data)
        bpy.context.collection.objects.link(key)
        key.location = (-4.5, -5.2, 6.4)
        key.rotation_euler = (math.radians(48), 0, math.radians(-38))

        fill_data = bpy.data.lights.new("fill_area", type="AREA")
        fill_data.energy = 320.0
        fill_data.size = 6.0
        fill_data.color = (0.82, 0.88, 1.0)
        fill = bpy.data.objects.new("fill_area", fill_data)
        bpy.context.collection.objects.link(fill)
        fill.location = (5.0, -4.0, 4.4)
        fill.rotation_euler = (math.radians(60), 0, math.radians(52))

        rim_data = bpy.data.lights.new("rim_area", type="AREA")
        rim_data.energy = 380.0
        rim_data.size = 3.8
        rim_data.color = (1.0, 0.95, 0.86)
        rim = bpy.data.objects.new("rim_area", rim_data)
        bpy.context.collection.objects.link(rim)
        rim.location = (2.0, 5.0, 5.6)
        rim.rotation_euler = (math.radians(-128), 0, math.radians(20))
    else:
        # EEVEE cel: strong crisp SUN key + subtle back rim light
        sun_data = bpy.data.lights.new("sun_key", type="SUN")
        sun_data.energy = 3.2
        sun_data.color = (1.0, 0.97, 0.92)
        sun_data.angle = math.radians(0.5)
        sun = bpy.data.objects.new("sun_key", sun_data)
        bpy.context.collection.objects.link(sun)
        sun.location = (-4.0, -5.0, 7.0)
        sun.rotation_euler = (math.radians(46), math.radians(10), math.radians(-32))

        fill_data = bpy.data.lights.new("sun_fill", type="SUN")
        fill_data.energy = 0.65
        fill_data.color = (0.82, 0.86, 1.0)
        fill = bpy.data.objects.new("sun_fill", fill_data)
        bpy.context.collection.objects.link(fill)
        fill.rotation_euler = (math.radians(72), 0, math.radians(140))


def setup_camera_and_render(cfg, mode):
    scene = bpy.context.scene
    w, h = cfg["canvas"]
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0

    if mode == "id":
        scene.render.engine = "BLENDER_WORKBENCH"
        scene.display.shading.light = "FLAT"
        scene.display.shading.color_type = "MATERIAL"
        scene.display.shading.show_object_outline = False
        scene.display.shading.show_cavity = False
        scene.display.shading.show_shadows = False
        scene.render.filter_size = 0.0
        scene.display.render_aa = "OFF"
    elif mode == "clay":
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 16
        scene.cycles.use_denoising = False
        scene.cycles.max_bounces = 2
        scene.cycles.diffuse_bounces = 1
        scene.cycles.glossy_bounces = 1
        scene.cycles.filter_width = 0.75
        scene.render.filter_size = 0.75
    else:
        scene.render.engine = "BLENDER_EEVEE"
        if hasattr(scene.eevee, "taa_render_samples"):
            scene.eevee.taa_render_samples = 1
        if hasattr(scene.eevee, "use_shadows"):
            scene.eevee.use_shadows = True
        scene.render.filter_size = 0.01

    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = cfg["ortho_scale"]
    cam = bpy.data.objects.new("cam", cam_data)
    bpy.context.collection.objects.link(cam)
    scene.camera = cam

    pitch = math.radians(30)
    dist = 10.0
    tz = cfg["cam_target_z"]
    cam.location = (0, -dist * math.cos(pitch), tz + dist * math.sin(pitch))
    cam.rotation_euler = (math.radians(90) - pitch, 0, 0)

    # Compute exact projected pixel position of world origin (0, 0, 0) — the foot anchor!
    # Blender ortho camera: ortho_scale spans the larger image dimension (here h > w -> height? Wait: check sensor_fit).
    cam_data.sensor_fit = "AUTO"
    aspect = w / float(h)
    if w >= h:
        span_x = cfg["ortho_scale"]
        span_y = cfg["ortho_scale"] / aspect
    else:
        span_y = cfg["ortho_scale"]
        span_x = cfg["ortho_scale"] * aspect
    # Vector from camera target (0, 0, tz) to origin (0, 0, 0) projected on camera screen up axis:
    # Camera looks along (0, cos(p), -sin(p)), camera up is (0, sin(p), cos(p)).
    dy_world = -tz * math.cos(pitch)
    anchor_x = w * 0.5
    anchor_y = h * 0.5 - (dy_world / span_y) * h
    return (round(anchor_x, 2), round(anchor_y, 2))


def render_variant(key):
    cfg = VARIANTS[key]
    raw_dir = os.path.join(OUT_ROOT, key, "raw")
    walk_dir = os.path.join(raw_dir, "color")
    id_dir = os.path.join(raw_dir, "id")
    os.makedirs(walk_dir, exist_ok=True)
    if cfg["use_id_pass"]:
        os.makedirs(id_dir, exist_ok=True)

    mode = "clay" if cfg["engine"] == "CYCLES" else "cel"
    clear_scene()
    root = bpy.data.objects.new("char_root", None)
    bpy.context.collection.objects.link(root)

    rig = build_rig()
    rig.parent = root
    objs, open_eye, closed_eye = build_character_parts(root, mode, cfg["cel_steps"], cfg["bold_eyes"])
    bind_parts(rig, objs)
    n_frames = animate_rig(rig, open_eye, closed_eye)
    setup_world_and_lights(mode)
    anchor = setup_camera_and_render(cfg, mode)

    scene = bpy.context.scene
    for dname, yaw in DIRECTIONS:
        root.rotation_euler = (0, 0, math.radians(yaw))
        for f in range(1, n_frames + 1):
            scene.frame_set(f)
            scene.render.filepath = os.path.join(walk_dir, f"{dname}_f{f}.png")
            bpy.ops.render.render(write_still=True)

    if cfg["use_id_pass"]:
        # Re-bind materials temporarily to flat ID emission pass for crisp interior crease detection
        setup_world_and_lights("id")
        scene.render.engine = "BLENDER_WORKBENCH"
        scene.display.shading.light = "FLAT"
        scene.display.shading.color_type = "MATERIAL"
        scene.display.shading.show_object_outline = False
        scene.display.shading.show_cavity = False
        scene.display.shading.show_shadows = False
        scene.render.filter_size = 0.0
        scene.display.render_aa = "OFF"
        for obj in objs:
            for slot in obj.material_slots:
                if slot.material and slot.material.name.startswith("mat_cel_"):
                    mkey = slot.material.name[len("mat_cel_"):]
                    slot.material = make_material(mkey, "id")
        for dname, yaw in DIRECTIONS:
            root.rotation_euler = (0, 0, math.radians(yaw))
            for f in range(1, n_frames + 1):
                scene.frame_set(f)
                scene.render.filepath = os.path.join(id_dir, f"{dname}_f{f}.png")
                bpy.ops.render.render(write_still=True)

    meta = {
        "key": key,
        "id": cfg["id"],
        "label": cfg["label"],
        "subtitle": cfg["subtitle"],
        "canvas": list(cfg["canvas"]),
        "anchor": list(anchor),
        "worldScale": cfg["world_scale"],
        "hiResFactor": cfg["hi_res_factor"],
        "directions": [d[0] for d in DIRECTIONS],
        "frames": n_frames,
        "useIdPass": cfg["use_id_pass"],
        "engine": cfg["engine"],
        "clips": {
            "walk": {"start": 0, "count": 8, "fps": 11, "speedPxPerSec": 43},
            "idle": {"start": 8, "count": 4, "fps": 4},
            "blink": {"col": 12, "durationMs": 140, "intervalMs": 3400},
        },
    }
    with open(os.path.join(raw_dir, "meta.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=2)
    print(f"[PROTO BAKE] {key} ({cfg['id']}) ok: {cfg['canvas']}, anchor={anchor}, {n_frames} frames x 8 dirs")


def main():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    ap = argparse.ArgumentParser()
    ap.add_argument("--variants", default="A,B,C,D")
    args = ap.parse_args(argv)
    for k in [x.strip() for x in args.variants.split(",") if x.strip()]:
        render_variant(k)


if __name__ == "__main__":
    main()
