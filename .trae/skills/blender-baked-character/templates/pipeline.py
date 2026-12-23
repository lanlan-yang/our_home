"""Blender-side generic helpers for the baked-character pipeline (run inside Blender).

Everything here is character-agnostic: rendering setup, low-poly mesh builder, armature
build/bind/animate, 8-direction x N-frame walk bake. Per-character numbers live in
`<character>/source/spec.py` (see templates/spec.example.py for the contract).
"""
import math
import os
import bpy
import bmesh
from mathutils import Euler, Vector

V = 0.1  # 1 voxel = 0.1 m; camera/ortho below assumes this scale

DIR_YAW = {"south": 0, "south-east": 45, "east": 90, "north-east": 135,
           "north": 180, "north-west": 225, "west": 270, "south-west": 315}

# keys every pose in spec.HALF_CYCLE must provide
POSE_KEYS = ("thighL", "shinL", "thighR", "shinR", "armL", "forearmL", "armR", "forearmR",
             "dx", "dz", "hips_yaw", "spine_yaw", "pitch")


def srgb_to_lin(u):
    u /= 255.0
    return u / 12.92 if u <= 0.04045 else ((u + 0.055) / 1.055) ** 2.4


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for coll in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for block in list(coll):
            if block.users == 0:
                coll.remove(block)


def make_material(name, rgb):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    lin = (srgb_to_lin(rgb[0]), srgb_to_lin(rgb[1]), srgb_to_lin(rgb[2]), 1.0)
    # Workbench + Standard view transform re-encodes linear back to sRGB, so diffuse_color
    # must be linear or every colour comes out washed-out (double gamma).
    m.diffuse_color = lin
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = lin
        bsdf.inputs["Roughness"].default_value = 1.0
    return m


class Builder:
    """One mesh part = a bag of flat-coloured ellipsoids / frustums (voxel units)."""

    def __init__(self, name, palette):
        self.name = name
        self.palette = palette
        self.bm = bmesh.new()
        self.keys = []

    def _mi(self, key):
        if key not in self.keys:
            self.keys.append(key)
        return self.keys.index(key)

    def ellipsoid(self, key, center, radii, rot=(0, 0, 0), segs=24, rings=14):
        mi = self._mi(key)
        ret = bmesh.ops.create_uvsphere(self.bm, u_segments=segs, v_segments=rings, radius=1.0)
        R = Euler([math.radians(a) for a in rot], "XYZ").to_matrix()
        c = Vector(center) * V
        for v in ret["verts"]:
            p = Vector((v.co.x * radii[0], v.co.y * radii[1], v.co.z * radii[2])) * V
            v.co = R @ p + c
        faces = set()
        for v in ret["verts"]:
            faces.update(v.link_faces)
        for f in faces:
            f.material_index = mi

    def frustum(self, key, center, r_bottom, r_top, height, sy=1.0, segs=28):
        mi = self._mi(key)
        ret = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=segs,
                                    radius1=r_bottom, radius2=r_top, depth=height)
        c = Vector(center) * V
        for v in ret["verts"]:
            v.co = Vector((v.co.x, v.co.y * sy, v.co.z)) * V + c
        faces = set()
        for v in ret["verts"]:
            faces.update(v.link_faces)
        for f in faces:
            f.material_index = mi

    def finish(self, pivot=(0, 0, 0), parent=None):
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for k in self.keys:
            mesh.materials.append(make_material("pal_" + k, self.palette[k]))
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        p = Vector(pivot) * V
        for v in mesh.vertices:
            v.co -= p
        obj.location = p
        if parent is not None:
            obj.parent = parent
        return obj


def setup_scene(canvas=(48, 64)):
    """Fixed orthographic camera: world origin projects to the foot anchor pixel,
    1 voxel = 0.1 m = 2.065 px. Do not change without re-deriving anchor in META."""
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x = canvas[0]
    scene.render.resolution_y = canvas[1]
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.display.shading.light = "FLAT"
    scene.display.shading.color_type = "MATERIAL"
    scene.display.shading.show_object_outline = False
    scene.display.shading.show_cavity = False
    scene.display.shading.show_shadows = False
    scene.render.filter_size = 0.0
    scene.display.render_aa = "OFF"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0

    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 3.1
    cam = bpy.data.objects.new("cam", cam_data)
    bpy.context.collection.objects.link(cam)
    scene.camera = cam
    pitch = math.radians(30)
    dist = 10
    cam.location = (0, -dist * math.cos(pitch), 1.25 + dist * math.sin(pitch))
    cam.rotation_euler = (math.radians(90) - pitch, 0, 0)
    return cam


def build_rig(bones):
    """bones: [(name, head_xyz, tail_xyz, parent_name_or_None)] in voxel units."""
    arm_data = bpy.data.armatures.new("char_rig")
    rig = bpy.data.objects.new("char_rig", arm_data)
    bpy.context.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    ebs = {}
    for name, h, t, parent in bones:
        eb = arm_data.edit_bones.new(name)
        eb.head = (h[0] * V, h[1] * V, h[2] * V)
        eb.tail = (t[0] * V, t[1] * V, t[2] * V)
        eb.roll = 0
        if parent:
            eb.parent = ebs[parent]
        ebs[name] = eb
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def bind_parts(rig, objs, bind):
    """Rigid binding: each whole part -> one bone (vertex group weight 1.0)."""
    for obj in objs:
        vg = obj.vertex_groups.new(name=bind[obj.name])
        vg.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")
        mod = obj.modifiers.new("Armature", "ARMATURE")
        mod.object = rig


def mirror_pose(p):
    return {
        "thighL": p["thighR"], "shinL": p["shinR"], "thighR": p["thighL"], "shinR": p["shinL"],
        "armL": p["armR"], "forearmL": p["forearmR"], "armR": p["armL"], "forearmR": p["forearmL"],
        "dx": -p["dx"], "dz": p["dz"], "hips_yaw": -p["hips_yaw"], "spine_yaw": -p["spine_yaw"],
        "pitch": p["pitch"],
    }


def full_cycle(half_cycle):
    return list(half_cycle) + [mirror_pose(p) for p in half_cycle]


def animate(rig, bones, half_cycle):
    """Axis conventions (measured): hips/spine/head local X=world X (rx>0 leans forward),
    local Y=world Z (ry = yaw); limbs point down, rx>0 swings the tail back (+Y), rx<0 forward.
    thigh rx<0 = forward step, shin rx>0 = bend knee, forearm rx<0 = bend elbow."""
    walk = full_cycle(half_cycle)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="POSE")
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = len(walk)
    for pb in rig.pose.bones:
        pb.rotation_mode = "XYZ"
    bone_names = [b[0] for b in bones]
    for i, pose in enumerate(walk):
        f = i + 1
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
        rot("head", -pose["pitch"], -pose["spine_yaw"] * 0.7, 0)
        for name in ("thighL", "shinL", "thighR", "shinR", "armL", "forearmL", "armR", "forearmR"):
            rot(name, pose[name])
        hips = rig.pose.bones["hips"]
        hips.location = (pose["dx"] * V, pose["dz"] * V, 0)
        hips.keyframe_insert("location", frame=f)

    act = rig.animation_data.action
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
    bpy.ops.object.mode_set(mode="OBJECT")
    scene.frame_set(1)
    return len(walk)


def render_dirs(rot_obj, out_dir, scene, frames=None):
    """Render all directions (optionally a frame range) as `{dir}.png` / `{dir}_f{n}.png`."""
    os.makedirs(out_dir, exist_ok=True)
    for d, yaw in DIR_YAW.items():
        rot_obj.rotation_euler = (0, 0, math.radians(yaw))
        if frames is None:
            scene.render.filepath = os.path.join(out_dir, f"{d}.png")
            bpy.ops.render.render(write_still=True)
        else:
            for f in range(1, frames + 1):
                scene.frame_set(f)
                scene.render.filepath = os.path.join(out_dir, f"{d}_f{f}.png")
                bpy.ops.render.render(write_still=True)
    rot_obj.rotation_euler = (0, 0, 0)
