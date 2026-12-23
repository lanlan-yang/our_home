"""在 Blender 里程序化堆出体素模型并导出 glb 的模板（示例造型：樱花树）。

用法一（推荐，Blender MCP 实时场景）：在 Blender 开着且 MCP 就绪时，通过
execute_blender_code 执行下面的代码（路径换成实际绝对路径）：

    import runpy, bpy
    bpy.ops.wm.read_homefile(use_empty=True)
    g = runpy.run_path(r"<绝对路径>/builder.py", run_name="builder")
    g["build_trunk"]()
    g["build_canopy"]()
    g["build_mesh"]()
    def _export_later():
        bpy.ops.export_scene.gltf(
            filepath=r"<绝对路径>/out.glb",
            export_format="GLB", export_yup=True,
            use_selection=False, export_apply=True,
        )
        return None
    bpy.app.timers.register(_export_later, first_interval=0.2)

注意：MCP 执行上下文里直接调用 bpy.ops.export_scene.gltf 会因缺 active_object
报错，必须用 bpy.app.timers 延迟到主循环导出。

用法二（无头重跑）：blender --background --python builder.py -- out.glb

换物件时：改 PALETTE / 造型函数（build_trunk、build_canopy）与网格尺寸常量，
保留通用层（paint_*、build_mesh、export_glb）。
"""

import math
import random
import sys

import bpy
import numpy as np

# 9 色平涂色板：6 档粉色 + 3 档树皮棕（总色数需 ≤32，ply2d --colors 32）
PALETTE = {
    "pink_shadow": "#7d244e",
    "pink_deep": "#b93777",
    "pink_rose": "#d64789",
    "pink_mid": "#f484b4",
    "pink_light": "#fcc8d8",
    "pink_cream": "#fbe7e9",
    "bark_dark": "#40201b",
    "bark_mid": "#6b3d26",
    "bark_light": "#8f5a34",
}
PALETTE_KEYS = list(PALETTE.keys())

# 6 档渐变：暗 -> 亮，按团块内部归一化高度取色
RAMP_FULL = ["pink_shadow", "pink_deep", "pink_rose", "pink_mid", "pink_light", "pink_cream"]
RAMP_LOW = ["pink_shadow", "pink_shadow", "pink_deep", "pink_rose", "pink_mid", "pink_light"]
RAMP_BUMP = ["pink_deep", "pink_rose", "pink_mid", "pink_light", "pink_cream", "pink_cream"]
RAMP_DARK = ["pink_shadow", "pink_shadow", "pink_shadow", "pink_deep", "pink_rose", "pink_rose"]

# 体素网格工作区（带世界原点偏移，最终 build_mesh 会裁到紧包围盒）
GRID_NX = 75
GRID_NY = 55
GRID_NZ = 68
ORIGIN_X = 37.0
ORIGIN_Y = 27.0

# 锚点钉住的高度：必须等于体素三边最大值（这里 Y 轴高 64 格），才能让 ply2d 1:1 还原
ANCHOR_HEIGHT = 64.0

SEED = 20261223
voxels = {}


def ramp_color(ramp, t: float) -> str:
    """按归一化高度 t（-1 底 ~ 1 顶）在 6 档渐变里取色。"""
    if t < -0.55:
        return ramp[0]
    if t < -0.2:
        return ramp[1]
    if t < 0.15:
        return ramp[2]
    if t < 0.5:
        return ramp[3]
    if t < 0.78:
        return ramp[4]
    return ramp[5]


def paint_ellipsoid(cx, cy, cz, rx, ry, rz, key, rot_z=0.0):
    """把落在（可绕 Z 旋转的）椭球内的体素涂成单一颜色。"""
    cos_r = math.cos(-rot_z)
    sin_r = math.sin(-rot_z)
    span = max(rx, ry)
    # 先算体素索引包围盒，避免遍历整个网格
    x0 = max(0, int(math.floor(cx - span + ORIGIN_X)))
    x1 = min(GRID_NX - 1, int(math.ceil(cx + span + ORIGIN_X)))
    y0 = max(0, int(math.floor(cy - span + ORIGIN_Y)))
    y1 = min(GRID_NY - 1, int(math.ceil(cy + span + ORIGIN_Y)))
    z0 = max(0, int(math.floor(cz - rz)))
    z1 = min(GRID_NZ - 1, int(math.ceil(cz + rz)))
    for iz in range(z0, z1 + 1):
        dz = (iz + 0.5 - cz) / rz
        if dz * dz > 1.0:
            continue
        for iy in range(y0, y1 + 1):
            y = iy - ORIGIN_Y
            for ix in range(x0, x1 + 1):
                x = ix - ORIGIN_X
                dx = x - cx
                dy = y - cy
                if rot_z != 0.0:
                    dx, dy = dx * cos_r - dy * sin_r, dx * sin_r + dy * cos_r
                if (dx / rx) ** 2 + (dy / ry) ** 2 + dz * dz <= 1.0:
                    voxels[(ix, iy, iz)] = key


def paint_mass(cx, cy, cz, rx, ry, rz, ramp):
    """画一个按内部高度做 6 档渐变的团块（避免整团单一平色）。"""
    x0 = max(0, int(math.floor(cx - rx + ORIGIN_X)))
    x1 = min(GRID_NX - 1, int(math.ceil(cx + rx + ORIGIN_X)))
    y0 = max(0, int(math.floor(cy - ry + ORIGIN_Y)))
    y1 = min(GRID_NY - 1, int(math.ceil(cy + ry + ORIGIN_Y)))
    z0 = max(0, int(math.floor(cz - rz)))
    z1 = min(GRID_NZ - 1, int(math.ceil(cz + rz)))
    for iz in range(z0, z1 + 1):
        z = iz + 0.5
        dz = (z - cz) / rz
        if dz * dz > 1.0:
            continue
        key = ramp_color(ramp, dz)
        for iy in range(y0, y1 + 1):
            dy = (iy - ORIGIN_Y - cy) / ry
            for ix in range(x0, x1 + 1):
                dx = (ix - ORIGIN_X - cx) / rx
                if dx * dx + dy * dy + dz * dz <= 1.0:
                    voxels[(ix, iy, iz)] = key


def paint_limb(start, end, r_start, r_end, key):
    """把一条从 start 到 end 的锥形胶囊体素涂成指定颜色（画枝干用）。"""
    ax, ay, az = start
    bx, by, bz = end
    abx, aby, abz = bx - ax, by - ay, bz - az
    length_sq = max(abx * abx + aby * aby + abz * abz, 1e-9)
    r_max = max(r_start, r_end)
    x0 = max(0, int(math.floor(min(ax, bx) - r_max + ORIGIN_X)))
    x1 = min(GRID_NX - 1, int(math.ceil(max(ax, bx) + r_max + ORIGIN_X)))
    y0 = max(0, int(math.floor(min(ay, by) - r_max + ORIGIN_Y)))
    y1 = min(GRID_NY - 1, int(math.ceil(max(ay, by) + r_max + ORIGIN_Y)))
    z0 = max(0, int(math.floor(min(az, bz) - r_max)))
    z1 = min(GRID_NZ - 1, int(math.ceil(max(az, bz) + r_max)))
    for iz in range(z0, z1 + 1):
        z = iz + 0.5
        for iy in range(y0, y1 + 1):
            y = iy - ORIGIN_Y
            for ix in range(x0, x1 + 1):
                x = ix - ORIGIN_X
                # 投影到线段求最近点，按插值半径判是否在胶囊内
                t = ((x - ax) * abx + (y - ay) * aby + (z - az) * abz) / length_sq
                t = max(0.0, min(1.0, t))
                px, py, pz = ax + abx * t, ay + aby * t, az + abz * t
                r = r_start + (r_end - r_start) * t
                if (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2 <= r * r:
                    voxels[(ix, iy, iz)] = key


def build_trunk():
    """粗壮深棕树干 + 展开根须 + 在树冠下方清晰可见的分叉枝干。"""
    # 主干：自地面向上到 z=22，略微收细，带轻微弯曲与树皮亮条
    for iz in range(0, 23):
        z = iz + 0.5
        r = 5.2 - 0.095 * z if z <= 20.0 else 3.3 - 0.08 * (z - 20.0)
        cx = math.sin(z * 0.25) * 0.6
        cy = math.cos(z * 0.19) * 0.3
        for iy in range(int(math.floor(cy - r - 1 + ORIGIN_Y)), int(math.ceil(cy + r + 1 + ORIGIN_Y)) + 1):
            for ix in range(int(math.floor(cx - r - 1 + ORIGIN_X)), int(math.ceil(cx + r + 1 + ORIGIN_X)) + 1):
                if not (0 <= ix < GRID_NX and 0 <= iy < GRID_NY):
                    continue
                dx = ix - ORIGIN_X - cx
                dy = iy - ORIGIN_Y - cy
                dist = math.hypot(dx, dy)
                if dist > r:
                    continue
                key = "bark_mid"
                if dist > r - 0.9:
                    key = "bark_dark"  # 外圈描边压暗
                elif -0.8 * r < dx < -0.2 * r and (iz // 3) % 2 == 0:
                    key = "bark_light"  # 左侧树皮亮条
                voxels[(ix, iy, iz)] = key

    # 根部基座 + 6 条放射状根须
    for iz in range(0, 7):
        z = iz + 0.5
        r = 8.6 - (8.6 - 5.0) * (z / 6.0)
        for iy in range(int(math.floor(-r - 1 + ORIGIN_Y)), int(math.ceil(r + 1 + ORIGIN_Y)) + 1):
            for ix in range(int(math.floor(-r - 1 + ORIGIN_X)), int(math.ceil(r + 1 + ORIGIN_X)) + 1):
                if not (0 <= ix < GRID_NX and 0 <= iy < GRID_NY):
                    continue
                dx = ix - ORIGIN_X
                dy = iy - ORIGIN_Y
                if dx * dx + dy * dy <= r * r:
                    key = "bark_dark" if math.hypot(dx, dy) > r - 1.1 else "bark_mid"
                    voxels[(ix, iy, iz)] = key
    for k in range(6):
        angle = k * math.pi / 3.0 + 0.28
        cx = math.cos(angle) * 6.6
        cy = math.sin(angle) * 6.6
        paint_ellipsoid(cx, cy, 1.7, 6.4, 2.3, 2.1, "bark_dark", rot_z=angle)

    # 分叉枝干：主干上部左右分叉、再各自分小枝，伸进树冠
    limbs = [
        ((0.0, 0.0, 15.0), (-11.0, -1.0, 25.0), 3.0, 2.2),
        ((-11.0, -1.0, 25.0), (-20.0, 1.0, 34.0), 2.2, 1.3),
        ((-11.0, -1.0, 25.0), (-6.0, 2.0, 36.0), 2.0, 1.2),
        ((0.0, 0.2, 16.0), (11.5, -1.0, 26.0), 3.0, 2.2),
        ((11.5, -1.0, 26.0), (20.0, 1.0, 34.0), 2.2, 1.3),
        ((11.5, -1.0, 26.0), (6.0, 3.0, 36.0), 2.0, 1.2),
        ((0.0, 0.2, 21.0), (1.0, 4.0, 35.0), 2.4, 1.4),
        ((0.0, 0.2, 20.0), (2.0, -8.0, 34.0), 2.0, 1.2),
        ((0.0, 0.2, 22.0), (-3.0, 8.0, 35.0), 1.9, 1.1),
    ]
    for start, end, r1, r2 in limbs:
        paint_limb(start, end, r1, r2, "bark_dark")


def build_canopy():
    """多个彼此分开的大花团 + 表面小绒球 + 花点，避免整坨粉色。"""
    rng = random.Random(SEED)

    # 内部暗色底团：只在花团缝隙里露出来（防止透出背景）
    paint_mass(0.0, 0.0, 42.0, 15.5, 13.0, 12.0, RAMP_DARK)

    # 大花团（中心 x, y, z, 半径）：宽圆冠——环绕 8 团 + 顶部 7 团 + 下缘 3 团
    ring = [
        (20.0, 0.0, 42.0, 8.4),
        (15.5, 11.0, 39.5, 8.4),
        (0.0, 14.0, 42.0, 8.6),
        (-15.5, 11.0, 39.5, 8.4),
        (-20.0, 0.0, 42.0, 8.4),
        (-15.5, -11.0, 40.0, 8.4),
        (0.0, -14.0, 42.0, 8.6),
        (15.5, -11.0, 40.0, 8.4),
    ]
    top = [
        (10.0, -4.0, 51.0, 8.6),
        (-9.0, 5.0, 51.0, 8.6),
        (0.0, -2.0, 55.4, 8.4),
        (-18.0, -3.0, 47.0, 7.8),
        (18.0, 3.0, 47.0, 7.8),
        (2.0, 12.0, 47.5, 7.2),
        (-3.0, -12.0, 47.5, 7.2),
    ]
    lower = [
        (19.0, 0.0, 31.0, 6.6),
        (-19.0, 0.0, 31.0, 6.6),
        (-7.0, 10.0, 31.5, 6.2),
    ]
    for cx, cy, cz, r in lower:
        paint_mass(cx, cy, cz, r, r * 0.95, r * 0.9, RAMP_LOW)
    for cx, cy, cz, r in ring:
        paint_mass(cx, cy, cz, r, r * 0.95, r * 0.92, RAMP_FULL)
    for cx, cy, cz, r in top:
        paint_mass(cx, cy, cz, r, r * 0.95, r * 0.92, RAMP_FULL)

    # 每个大团表面叠 5-7 个小绒球，让轮廓有花簇的碎凸起
    masses = [(x, y, z, r, True) for x, y, z, r in ring + top]
    masses += [(x, y, z, r, False) for x, y, z, r in lower]
    for cx, cy, cz, r, is_upper in masses:
        for _ in range(rng.randint(5, 7)):
            uz = rng.uniform(0.05, 0.95)
            phi = rng.uniform(0.0, 2.0 * math.pi)
            horiz = math.sqrt(max(0.0, 1.0 - uz * uz))
            factor = rng.uniform(0.72, 0.96)
            br = rng.uniform(2.2, 3.8)
            bx = cx + r * factor * horiz * math.cos(phi)
            by = cy + r * 0.95 * factor * horiz * math.sin(phi)
            bz = cz + r * 0.92 * factor * uz
            # 限制绒球不越出 64 体素网格，也保证顶部到达 64 层
            bx = max(-29.4 + br, min(29.4 - br, bx))
            by = max(-21.0 + br, min(21.0 - br, by))
            bz = min(bz, 63.5 - br * 0.9)
            ramp = RAMP_BUMP if is_upper else RAMP_LOW
            paint_mass(bx, by, bz, br, br * rng.uniform(0.9, 1.1), br * 0.9, ramp)

    # 花点：朝上的表面按确定性哈希撒浅粉/奶油小点与少量深色点，模拟花瓣碎感
    for (ix, iy, iz), key in list(voxels.items()):
        if key.startswith("bark"):
            continue
        if (ix, iy, iz + 1) in voxels:
            continue  # 只处理朝上暴露的表面
        h = ((ix * 73856093) ^ (iy * 19349663) ^ (iz * 83492791)) & 0xFFFF
        v = h / 65535.0
        if key in ("pink_mid", "pink_light", "pink_rose"):
            if v < 0.05:
                voxels[(ix, iy, iz)] = "pink_cream"
            elif v < 0.12:
                voxels[(ix, iy, iz)] = "pink_light"
        elif key == "pink_cream" and 0.12 <= v < 0.17:
            voxels[(ix, iy, iz)] = "pink_light"


def srgb_to_linear(channel: float) -> float:
    """sRGB 分量转线性空间，避免 Blender 里颜色发灰。"""
    c = channel / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear(hex_color: str):
    """十六进制色转 Blender 材质用的 RGBA 线性值。"""
    h = hex_color.lstrip("#")
    return (
        srgb_to_linear(int(h[0:2], 16)),
        srgb_to_linear(int(h[2:4], 16)),
        srgb_to_linear(int(h[4:6], 16)),
        1.0,
    )


def build_mesh():
    """把稀疏体素裁到紧包围盒后生成内缩立方体网格，并挂平涂材质。"""
    coords = np.array(list(voxels.keys()), dtype=np.int64)
    min_c = coords.min(axis=0)
    max_c = coords.max(axis=0)
    dims = max_c - min_c + 1
    nx, ny, nz = (int(v) for v in dims)
    coords -= min_c
    keys = list(voxels.values())
    mat_ids = np.array([PALETTE_KEYS.index(k) for k in keys], dtype=np.int32)
    count = len(coords)

    # 每个体素只占 0.35..0.65 的小立方体，相邻体素留缝，避免表面采样串色
    corners = np.array(
        [
            [0.35, 0.35, 0.35],
            [0.65, 0.35, 0.35],
            [0.65, 0.65, 0.35],
            [0.35, 0.65, 0.35],
            [0.35, 0.35, 0.65],
            [0.65, 0.35, 0.65],
            [0.65, 0.65, 0.65],
            [0.35, 0.65, 0.65],
        ],
        dtype=np.float64,
    )
    verts = (coords[:, None, :] + corners[None, :, :]).reshape(-1, 3)

    # 锚点：放在最低与最高已占体素的中心正上下方，把 Z 跨度钉在 ANCHOR_HEIGHT；
    # 它们落在已占体素内部（自身立方体面更近），不会污染或凭空增加体素
    bottom = coords[coords[:, 2] == 0][0]
    top = coords[coords[:, 2] == coords[:, 2].max()][0]
    bx0, by0 = bottom[0] + 0.5, bottom[1] + 0.5
    tx0, ty0 = top[0] + 0.5, top[1] + 0.5
    anchors = np.array(
        [
            [bx0, by0, 0.0002],
            [bx0 + 0.01, by0, 0.0002],
            [bx0, by0 + 0.01, 0.0002],
            [tx0, ty0, ANCHOR_HEIGHT - 0.0002],
            [tx0 + 0.01, ty0, ANCHOR_HEIGHT - 0.0002],
            [tx0, ty0 + 0.01, ANCHOR_HEIGHT - 0.0002],
        ],
        dtype=np.float64,
    )
    verts = np.vstack([verts, anchors])
    anchor_base = count * 8

    quads = np.array(
        [
            [0, 3, 2, 1],
            [4, 5, 6, 7],
            [0, 1, 5, 4],
            [2, 3, 7, 6],
            [3, 0, 4, 7],
            [1, 2, 6, 5],
        ],
        dtype=np.int32,
    )
    loop_verts = (np.arange(count, dtype=np.int32)[:, None, None] * 8 + quads[None, :, :]).reshape(-1)
    loop_verts = np.concatenate(
        [loop_verts, np.arange(anchor_base, anchor_base + 6, dtype=np.int32)]
    )
    face_mats = np.concatenate([np.repeat(mat_ids, 6).astype(np.int32), np.array([0, 0], dtype=np.int32)])
    loop_totals = np.concatenate([np.full(count * 6, 4, dtype=np.int32), np.array([3, 3], dtype=np.int32)])
    loop_starts = np.concatenate(
        [np.arange(count * 6, dtype=np.int32) * 4, np.array([count * 24, count * 24 + 3], dtype=np.int32)]
    )

    mesh = bpy.data.meshes.new("voxel_asset")
    mesh.vertices.add(len(verts))
    mesh.vertices.foreach_set("co", verts.astype(np.float32).reshape(-1))
    mesh.loops.add(len(loop_verts))
    mesh.loops.foreach_set("vertex_index", loop_verts)
    mesh.polygons.add(count * 6 + 2)
    mesh.polygons.foreach_set("loop_start", loop_starts)
    mesh.polygons.foreach_set("loop_total", loop_totals)
    mesh.polygons.foreach_set("material_index", face_mats)
    mesh.update()

    # 每种颜色一个 Principled BSDF 纯色材质（glTF 导出 baseColorFactor）
    for key in PALETTE_KEYS:
        mat = bpy.data.materials.new(f"mat_{key}")
        mat.use_nodes = True
        bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        bsdf.inputs["Base Color"].default_value = hex_to_linear(PALETTE[key])
        bsdf.inputs["Roughness"].default_value = 0.9
        bsdf.inputs["Metallic"].default_value = 0.0
        mesh.materials.append(mat)

    obj = bpy.data.objects.new("voxel_asset", mesh)
    bpy.context.collection.objects.link(obj)
    print(
        f"[builder] grid {nx}x{ny}x{nz}, voxels={count}, colors={len(set(keys))}, "
        f"verts={len(verts)}, faces={count * 6}"
    )
    return obj


def export_glb(out_path: str):
    """导出正 Y 朝上的 glb（无头环境可直调；MCP 环境需放进 timer 延迟调用）。"""
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        use_selection=False,
        export_apply=True,
    )


def main():
    """无头入口：blender --background --python builder.py -- out.glb"""
    argv = sys.argv
    out_path = argv[argv.index("--") + 1] if "--" in argv else "out.glb"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build_trunk()
    build_canopy()
    build_mesh()
    export_glb(out_path)
    print(f"[builder] exported {out_path}")


if __name__ == "__main__":
    main()
