"""Render MPFB2 (MakeHuman for Blender) body-build guide maps for SDXL ControlNet.

For each build (very-slim, medium, muscular, stocky, soft plus-size) and gender
(m, f), this script builds a CC0 MakeHuman body with MPFB2's macro sliders, poses
the arms in a neutral A-pose, and renders it with an orthographic front camera:

* full body, 1024x2048: ``<g>_<build>_full_{depth,normal,mask}.png``
* bust,      1024x1536: ``<g>_<build>_bust_{depth,normal,mask}.png``
* ``<g>_<build>.json``: macro values, timings and projected anchors in px
  (top, eyeL, eyeR, mouth, chin, neck, shoulderL/R, waist, wristL/R, kneeL/R,
  ankleL/R, ground), in the same naming as scripts/avatar/masters.json.
* ``contact_sheet.png``: all builds side by side.

Map conventions
  depth  : 16-bit grey PNG, near = white, far edge of the body = 0.2, background = 0,
           normalised per image over the foreground (MiDaS-like).
  normal : 8-bit RGB PNG, camera space, R = +x (image right), G = +y (up),
           B = towards the camera; background = (128, 128, 255) masked to black.
           Some ControlNets (BAE/"normalbae") expect R flipped: use --normal-flip-x.
  mask   : 8-bit grey PNG, body silhouette from render alpha.

Bust alignment: with ``--masters scripts/avatar/masters.json`` the bust camera is
placed so the MPFB head top, eye midpoint and chin land on the master's
``top``/``eyeL``/``eyeR``/``chin`` anchors (least squares scale + translation), so the
bust maps drop straight onto the 1024x1536 avatar canvas. Without it a default
framing is used and the anchors JSON lets you align later.

How to run (headless, CPU is fine; Cycles, 4 samples, emission-only shaders)
  1. Blender as a Python module (bpy 5.0.1 from PyPI, CPython 3.11; tested Dec 2026,
     10 bodies x 2 views in ~82 s on a 4-core CPU without GPU):
       uv venv -p 3.11 .venv-bpy && uv pip install -p .venv-bpy/bin/python bpy numpy pillow
       git clone --depth 1 https://github.com/makehumancommunity/mpfb2.git /tmp/mpfb2
       .venv-bpy/bin/python scripts/avatar/mpfb/render_guides.py \
           --mpfb-src /tmp/mpfb2/src/mpfb --out /tmp/mpfb_out \
           --masters scripts/avatar/masters.json
  2. Or with the Blender binary (Linux tarball, 4.2+):
       blender -b --factory-startup -P scripts/avatar/mpfb/render_guides.py -- \
           --mpfb-src /tmp/mpfb2/src/mpfb --out /tmp/mpfb_out
  3. Kaggle notebook (Python 3.11 image): in a cell
       !python --version   # bpy 5.0.x wheels exist only for CPython 3.11 (tested here: bpy 5.0.1)
       !pip install bpy numpy pillow
       !git clone --depth 1 https://github.com/makehumancommunity/mpfb2.git /kaggle/working/mpfb2
       !python render_guides.py --mpfb-src /kaggle/working/mpfb2/src/mpfb --out /kaggle/working/guides
     If the kernel's Python is not 3.11, use step 2 with the Blender tarball
     (download.blender.org) instead; no GPU is needed.

The only assets used are the MPFB2 bundled base mesh and targets (CC0). No skins,
clothes or MakeHuman "system assets" pack are required.
"""

import argparse
import json
import math
import os
import shutil
import sys
import tempfile
import time
import zlib
import struct

BUILDS = {
    # The 8 V5 builds per gender (src/avatar-engine/catalog.ts BUILDS; stocky male only, curvy female only).
    # name: macro dict (MakeHuman macro sliders, 0..1; 0.5 = average) + extra targets
    # "_arm": factor on --arm-angle (heavier builds keep the arms further from the torso)
    # "_targets": the torso/measure-* targets are the fine calibration of shoulder / chest / waist / hip widths
    # against the catalogue's ratios to medium (scripts/avatar/mpfb/calibrate.py; --spec overrides this table).
    # V4 (AVATAR_BODY_V4.md): height is NOT a build property (macro height 0.5 for all, fitted to medium's
    # stature by calibrate.py); the macros set the character of each build, calibrate.py fits the widths.
    "very-slim": {"weight": 0.0, "muscle": 0.3, "proportions": 0.55},
    "slim": {"weight": 0.2, "muscle": 0.45, "proportions": 0.55},
    "medium": {"weight": 0.5, "muscle": 0.5, "proportions": 0.5},
    "athletic": {"weight": 0.4, "muscle": 0.85, "proportions": 0.75, "_arm": 0.95},
    "muscular": {"weight": 0.65, "muscle": 1.0, "proportions": 0.8, "_arm": 0.85},
    "stocky": {"weight": 0.85, "muscle": 0.75, "proportions": 0.3, "_arm": 0.8, "_genders": "m"},
    "curvy": {"weight": 0.6, "muscle": 0.4, "proportions": 0.35, "_arm": 0.85, "_genders": "f",
              "_targets": {"hip/hip-scale-horiz-incr": 0.6, "buttocks/buttocks-volume-incr": 0.4}},
    "full": {"weight": 0.85, "muscle": 0.3, "proportions": 0.25, "_arm": 0.75,
             "_targets": {"stomach/stomach-pregnant-incr": 0.15}},
    "very-full": {"weight": 1.0, "muscle": 0.0, "proportions": 0.0, "_arm": 0.65,
                  "_targets": {"stomach/stomach-pregnant-incr": 0.35}},
}
GENDERS = {"m": 1.0, "f": 0.0}

FULL_RES = (1024, 2048)
BUST_RES = (1024, 1536)  # --bust-res overrides (V4: 1536x1536, the master anchors shifted by (W-1024)/2)


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--mpfb-src", required=True, help="path to mpfb2/src/mpfb (the add-on package dir)")
    p.add_argument("--out", required=True)
    p.add_argument("--masters", help="masters.json to align the bust camera to the avatar anchors")
    p.add_argument("--builds", default=",".join(BUILDS), help="comma list")
    p.add_argument("--genders", default="m,f")
    p.add_argument("--samples", type=int, default=4)
    p.add_argument("--arm-angle", type=float, default=30.0,
                   help="degrees to rotate each upper arm towards the body from the MakeHuman rest pose "
                        "(positive = down). 0 keeps the rest pose")
    p.add_argument("--subdiv", type=int, default=1, help="subdivision level for smoother silhouettes")
    p.add_argument("--full-height-m", type=float, default=2.0,
                   help="world height covered by the full-body canvas (fixed for every build)")
    p.add_argument("--normal-flip-x", action="store_true")
    p.add_argument("--spec", help="JSON file {build: macro dict} overriding BUILDS (calibration)")
    p.add_argument("--views", default="full,bust", help="comma list of views to render")
    p.add_argument("--no-sheet", action="store_true")
    p.add_argument("--bust-res", default="1024x1536", help="bust canvas WxH; wider than 1024 centres the master")
    return p.parse_args(argv)


ARGS = parse_args()
BUST_RES = tuple(int(v) for v in ARGS.bust_res.lower().split("x"))
if ARGS.spec:
    BUILDS.update(json.load(open(ARGS.spec)))

# When run as a plain Python module (pip bpy), keep Blender's user config in a temp dir so
# the MPFB extension can be "installed" without touching ~/.config/blender.
if "bpy" not in sys.modules and not os.environ.get("BLENDER_USER_RESOURCES"):
    os.environ["BLENDER_USER_RESOURCES"] = os.path.join(tempfile.gettempdir(), "mpfb_guides_bres")

import bpy  # noqa: E402
import addon_utils  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector, Matrix  # noqa: E402


# ----------------------------------------------------------------------------- setup

def enable_mpfb(src):
    ext_root = bpy.utils.user_resource("EXTENSIONS", path="user_default", create=True)
    dst = os.path.join(ext_root, "mpfb")
    if not os.path.isfile(os.path.join(dst, "__init__.py")):
        shutil.copytree(os.path.abspath(src), dst, dirs_exist_ok=True)
    try:
        bpy.ops.extensions.repo_refresh_all()
    except Exception:
        pass
    mod = addon_utils.enable("bl_ext.user_default.mpfb", default_set=True)
    if mod is None:
        raise RuntimeError("could not enable MPFB from " + dst)
    import importlib
    hs = importlib.import_module("bl_ext.user_default.mpfb.services.humanservice").HumanService
    ts = importlib.import_module("bl_ext.user_default.mpfb.services.targetservice").TargetService
    ls = importlib.import_module("bl_ext.user_default.mpfb.services.locationservice").LocationService
    return hs, ts, ls


def reset_scene():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.cameras, bpy.data.images):
        for d in list(coll):
            if d.users == 0:
                coll.remove(d)


def setup_render(scene):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = ARGS.samples
    scene.cycles.use_denoising = False
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.max_bounces = 0
    scene.render.film_transparent = True
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "32"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.world = scene.world or bpy.data.worlds.new("World")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[1].default_value = 0.0


def guide_material(kind):
    """Emission shader: kind='depth' -> camera Z depth in R; 'normal' -> camera-space normal * 0.5 + 0.5."""
    mat = bpy.data.materials.new("guide_" + kind)
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = 1.0
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    if kind == "depth":
        cam = nt.nodes.new("ShaderNodeCameraData")
        comb = nt.nodes.new("ShaderNodeCombineXYZ")
        nt.links.new(cam.outputs["View Z Depth"], comb.inputs[0])
        nt.links.new(comb.outputs[0], em.inputs["Color"])
    else:
        geo = nt.nodes.new("ShaderNodeNewGeometry")
        vt = nt.nodes.new("ShaderNodeVectorTransform")
        vt.vector_type = "NORMAL"
        vt.convert_from = "WORLD"
        vt.convert_to = "CAMERA"
        mul = nt.nodes.new("ShaderNodeVectorMath")
        mul.operation = "MULTIPLY_ADD"
        mul.inputs[1].default_value = (0.5, 0.5, 0.5)
        mul.inputs[2].default_value = (0.5, 0.5, 0.5)
        nt.links.new(geo.outputs["Normal"], vt.inputs[0])
        nt.links.new(vt.outputs[0], mul.inputs[0])
        nt.links.new(mul.outputs[0], em.inputs["Color"])
    return mat


# ----------------------------------------------------------------------------- body

def pose_arms(hs, basemesh, angle_deg):
    if abs(angle_deg) < 1e-3:
        return None
    rig = hs.add_builtin_rig(basemesh, "default")
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="POSE")
    for side, sign in (("L", 1.0), ("R", -1.0)):
        name = next((b.name for b in rig.pose.bones if b.name.lower().startswith("upperarm01") and b.name.endswith(side)), None)
        if not name:
            continue
        pb = rig.pose.bones[name]
        pb.rotation_mode = "XYZ"
        # rotate about the world Y axis (camera view axis) expressed in the bone's rest frame
        rest = (rig.matrix_world @ pb.bone.matrix_local).to_3x3()
        axis_local = rest.inverted() @ Vector((0.0, 1.0, 0.0))
        # MakeHuman is +x on the character's left (image right in a front view)
        q = Matrix.Rotation(math.radians(angle_deg) * sign, 4, axis_local.normalized())
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = q.to_quaternion()
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def build_body(hs, ts, ls, gender, build):
    spec = dict(BUILDS[build])
    spec.pop("_genders", None)
    extra = spec.pop("_targets", {})
    arm = ARGS.arm_angle * spec.pop("_arm", 1.0)
    macro = ts.get_default_macro_info_dict()
    macro.update({"gender": GENDERS[gender], "age": 0.5, "height": 0.5, "cupsize": 0.5, "firmness": 0.5})
    macro["race"] = {"asian": 0.0, "caucasian": 1.0, "african": 0.0}
    macro.update(spec)
    basemesh = hs.create_human(macro_detail_dict=macro)
    troot = ls.get_mpfb_data("targets")
    for t, w in extra.items():
        ts.load_target(basemesh, os.path.join(troot, t + ".target.gz"), weight=w)
    for poly in basemesh.data.polygons:
        poly.use_smooth = True
    rig = pose_arms(hs, basemesh, arm)
    if ARGS.subdiv > 0:
        sub = basemesh.modifiers.new("subdiv", "SUBSURF")
        sub.levels = sub.render_levels = ARGS.subdiv
    return basemesh, rig, macro, extra, arm


def evaluated_coords(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = ev.to_mesh()
    co = np.empty(len(me.vertices) * 3, dtype=np.float64)
    me.vertices.foreach_get("co", co)
    ev.to_mesh_clear()
    co = co.reshape(-1, 3)
    mw = np.array(obj.matrix_world)
    return co @ mw[:3, :3].T + mw[:3, 3]


def anchors_world(basemesh, rig):
    """World-space anchor points. Uses the unsubdivided, posed mesh (modifiers except subsurf)."""
    sub = basemesh.modifiers.get("subdiv")
    mask = basemesh.modifiers.get("Hide helpers")
    mask.show_viewport = False
    if sub:
        sub.show_viewport = False
    co_all = evaluated_coords(basemesh)
    mask.show_viewport = True
    if sub:
        sub.show_viewport = True

    def group_centre(name):
        g = basemesh.vertex_groups.get(name)
        if g is None:
            return None
        idx = [v.index for v in basemesh.data.vertices if any(e.group == g.index and e.weight > 0 for e in v.groups)]
        return co_all[idx].mean(axis=0) if idx else None

    bodyg = basemesh.vertex_groups["body"].index
    body_idx = np.array([v.index for v in basemesh.data.vertices if any(e.group == bodyg for e in v.groups)])
    body = co_all[body_idx]
    a = {}
    for key, grp in (("eyeL", "joint-l-eye"), ("eyeR", "joint-r-eye"), ("mouth", "joint-mouth"),
                     ("neck", "joint-neck"), ("shoulderL", "joint-l-shoulder"), ("shoulderR", "joint-r-shoulder"),
                     ("wristL", "joint-l-hand"), ("wristR", "joint-r-hand"),
                     ("elbowL", "joint-l-elbow"), ("elbowR", "joint-r-elbow"), ("kneeL", "joint-l-knee"),
                     ("kneeR", "joint-r-knee"), ("ankleL", "joint-l-ankle"), ("ankleR", "joint-r-ankle"),
                     ("pelvis", "joint-pelvis"), ("waist", "joint-spine-3")):
        c = group_centre(grp)
        if c is not None:
            a[key] = c
    a["top"] = body[np.argmax(body[:, 2])]
    a["ground"] = np.array([0.0, 0.0, body[:, 2].min()])
    # chin: lowest front-most midline vertex in a band below the mouth (approximate)
    mz = a["mouth"][2]
    mid = body[(np.abs(body[:, 0]) < 0.004) & (body[:, 2] < mz - 0.01) & (body[:, 2] > mz - 0.09)]
    if len(mid):
        front = mid[:, 1].min()  # character faces -Y
        cand = mid[mid[:, 1] < front + 0.025]
        a["chin"] = cand[np.argmin(cand[:, 2])]
    # neck anchor as in masters.json = base of the neck at the front; use joint-neck x/z
    # MakeHuman joint-l-* is on the character's left = +X = image right.
    return {k: np.asarray(v, dtype=float) for k, v in a.items()}


def export_verts(basemesh, cam, res, path):
    """Projected body vertices (same topology for every build: dense build-to-build correspondences) with a
    front-facing flag, for the garment transfer test (scripts/avatar/hybrid.py transfer_garment)."""
    sub = basemesh.modifiers.get("subdiv")
    mask = basemesh.modifiers.get("Hide helpers")
    for m in (sub, mask):
        if m:
            m.show_viewport = False
    dg = bpy.context.evaluated_depsgraph_get()
    ev = basemesh.evaluated_get(dg)
    me = ev.to_mesh()
    co = np.array([(ev.matrix_world @ v.co)[:] for v in me.vertices], dtype=np.float32)
    nm = np.array([(ev.matrix_world.to_3x3() @ v.normal)[:] for v in me.vertices], dtype=np.float32)
    ev.to_mesh_clear()
    for m in (sub, mask):
        if m:
            m.show_viewport = True
    bodyg = basemesh.vertex_groups["body"].index
    body = np.array([any(e.group == bodyg for e in v.groups) for v in basemesh.data.vertices])
    w, h = res
    sc = cam.data.ortho_scale / max(w, h)
    px = (co[:, 0] - cam.location.x) / sc + w / 2.0
    py = h / 2.0 - (co[:, 2] - cam.location.z) / sc
    np.savez_compressed(path, x=px.astype(np.float32), y=py.astype(np.float32), front=(nm[:, 1] < -0.15) & body, body=body)


# ----------------------------------------------------------------------------- camera

def make_camera(scene, centre_x, centre_z, ortho_scale, res):
    cam_data = bpy.data.cameras.new("guide_cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = ortho_scale
    cam_data.clip_start = 0.1
    cam_data.clip_end = 20.0
    cam = bpy.data.objects.new("guide_cam", cam_data)
    scene.collection.objects.link(cam)
    cam.location = (centre_x, -10.0, centre_z)
    cam.rotation_euler = (math.radians(90.0), 0.0, 0.0)  # looks along +Y at the character's front
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = res
    return cam


def project(p, cam, res):
    """World point -> pixel (x right, y down) for the orthographic front camera."""
    w, h = res
    s = cam.data.ortho_scale / max(w, h)  # metres per pixel
    x = (p[0] - cam.location.x) / s + w / 2.0
    y = h / 2.0 - (p[2] - cam.location.z) / s
    return [round(float(x), 1), round(float(y), 1)]


def bust_framing(anchors, gender, res):
    """Return (centre_x, centre_z, ortho_scale) placing top/eyes/chin on the master anchors."""
    w, h = res
    target = None
    if ARGS.masters and os.path.isfile(ARGS.masters):
        m = json.load(open(ARGS.masters))
        target = m.get(gender, {}).get("views", {}).get("bust", {}).get("anchors")
    if not target:
        target = {"top": [512, 203], "eyeL": [434, 439], "eyeR": [608, 437], "chin": [522, 700]}
    dx = (w - 1024) / 2.0  # master anchors are on a 1024-wide canvas: a wider canvas centres it (same head size)
    target = {k: [v[0] + dx, v[1]] for k, v in target.items()}
    # pairs (world x,z) -> (px x, px y). Master eyeL is at image left = character's right.
    pairs = []
    for key, wkey in (("top", "top"), ("chin", "chin"), ("eyeL", "eyeR"), ("eyeR", "eyeL")):
        if key in target and wkey in anchors:
            pairs.append((anchors[wkey][[0, 2]], np.array(target[key], dtype=float)))
    # model: px = (wx - cx)/s + w/2 ; py = h/2 - (wz - cz)/s  -> solve s, cx, cz by least squares
    A, b = [], []
    for (wx, wz), (px, py) in pairs:
        # wx = cx + s*(px - w/2) ; wz = cz + s*(h/2 - py)
        A.append([1, 0, px - w / 2.0]); b.append(wx)
        A.append([0, 1, h / 2.0 - py]); b.append(wz)
    cx, cz, s = np.linalg.lstsq(np.array(A), np.array(b), rcond=None)[0]
    return float(cx), float(cz), float(s * max(w, h)), target


# ----------------------------------------------------------------------------- render + io

def render_exr(scene, path):
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    os.remove(path)
    return np.flipud(px.reshape(h, w, 4))


def write_png(path, arr):
    """Minimal PNG writer: uint8 (H,W[,C]) or uint16 (H,W) arrays."""
    arr = np.ascontiguousarray(arr)
    h, w = arr.shape[:2]
    ch = 1 if arr.ndim == 2 else arr.shape[2]
    depth = 16 if arr.dtype == np.uint16 else 8
    ctype = {1: 0, 3: 2, 4: 6}[ch]
    data = arr.astype(">u2").tobytes() if depth == 16 else arr.tobytes()
    stride = w * ch * depth // 8
    raw = b"".join(b"\x00" + data[i * stride:(i + 1) * stride] for i in range(h))

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, depth, ctype, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


def render_view(scene, basemesh, mats, tag, out_dir, tmp):
    res = (scene.render.resolution_x, scene.render.resolution_y)
    basemesh.data.materials.clear()
    basemesh.data.materials.append(mats["depth"])
    for poly in basemesh.data.polygons:
        poly.material_index = 0
    d = render_exr(scene, os.path.join(tmp, "d.exr"))
    basemesh.data.materials[0] = mats["normal"]
    n = render_exr(scene, os.path.join(tmp, "n.exr"))
    alpha = d[..., 3]
    fg = alpha > 0.5
    # depth: un-premultiply then per-image normalise over the foreground; near = 1, far = 0.2
    z = np.where(alpha > 1e-4, d[..., 0] / np.maximum(alpha, 1e-4), 0.0)
    zmin, zmax = float(z[fg].min()), float(z[fg].max())
    dn = 0.2 + 0.8 * (zmax - z) / max(zmax - zmin, 1e-6)
    dn = np.clip(dn, 0, 1) * alpha
    write_png(os.path.join(out_dir, f"{tag}_depth.png"), (dn * 65535 + 0.5).astype(np.uint16))
    nv = np.where(alpha[..., None] > 1e-4, n[..., :3] / np.maximum(alpha[..., None], 1e-4), 0.5) * 2 - 1
    # Cycles' camera space looks down +Z (x right, y up): flip z so +z points at the viewer.
    # Verified: image-left flank R<128, image-right flank R>128, crown G>128, chest B~255.
    nv[..., 2] *= -1
    if ARGS.normal_flip_x:
        nv[..., 0] *= -1
    nrgb = np.clip((nv * 0.5 + 0.5) * alpha[..., None], 0, 1)
    write_png(os.path.join(out_dir, f"{tag}_normal.png"), (nrgb * 255 + 0.5).astype(np.uint8))
    write_png(os.path.join(out_dir, f"{tag}_mask.png"), (np.clip(alpha, 0, 1) * 255 + 0.5).astype(np.uint8))
    sil_w = fg.any(axis=0)
    return {"depth_range_m": [zmin, zmax], "fg_frac": float(fg.mean()),
            "silhouette_px_wide": int(sil_w.sum())}, dn, nrgb, alpha


def width_profile(alpha, rows):
    return {str(r): int((alpha[r] > 0.5).sum()) for r in rows}


def contact_sheet(out_dir, items):
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        print("Pillow not available: skipping contact sheet")
        return
    tiles = []
    for name, dn, nrgb, alpha, bust in items:
        dep = Image.fromarray((dn * 255).astype(np.uint8)).convert("RGB")
        nor = Image.fromarray((nrgb * 255).astype(np.uint8))
        bd = Image.fromarray((bust * 255).astype(np.uint8)).convert("RGB")
        th = 512
        tw = th // 2
        col = Image.new("RGB", (tw * 2 + int(th * 1024 / 1536), th + 22), (24, 24, 24))
        col.paste(dep.resize((tw, th)), (0, 22))
        col.paste(nor.resize((tw, th)), (tw, 22))
        col.paste(bd.resize((int(th * 1024 / 1536), th)), (tw * 2, 22))
        ImageDraw.Draw(col).text((4, 4), name, fill=(255, 255, 255))
        tiles.append(col)
    per_row = 5
    rows = math.ceil(len(tiles) / per_row)
    W, H = tiles[0].size
    sheet = Image.new("RGB", (W * per_row, H * rows), (0, 0, 0))
    for i, t in enumerate(tiles):
        sheet.paste(t, ((i % per_row) * W, (i // per_row) * H))
    sheet.save(os.path.join(out_dir, "contact_sheet.png"))


# ----------------------------------------------------------------------------- main

def main():
    os.makedirs(ARGS.out, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix="mpfb_guides_")
    t0 = time.time()
    hs, ts, ls = enable_mpfb(ARGS.mpfb_src)
    print(f"MPFB enabled in {time.time() - t0:.1f}s")
    sheet = []
    summary = {}
    for g in ARGS.genders.split(","):
        for build in ARGS.builds.split(","):
            if g not in BUILDS[build].get("_genders", "mf"):
                continue
            t1 = time.time()
            reset_scene()
            scene = bpy.context.scene
            setup_render(scene)
            mats = {"depth": guide_material("depth"), "normal": guide_material("normal")}
            basemesh, rig, macro, extra, arm = build_body(hs, ts, ls, g, build)
            anchors = anchors_world(basemesh, rig)
            t_build = time.time() - t1
            tag = f"{g}_{build}"
            info = {"gender": g, "build": build, "macro": macro, "extra_targets": extra,
                    "arm_angle_deg": arm, "anchors_world_m": {k: v.round(4).tolist() for k, v in anchors.items()}}
            # full body: fixed scale for every build, ground 3% above the bottom edge
            fh = ARGS.full_height_m
            views = ARGS.views.split(",")
            dn = nrgb = alpha = bdn = None
            stats = {"silhouette_px_wide": None}
            resid = {}
            if "full" in views:
                cam = make_camera(scene, 0.0, anchors["ground"][2] + fh / 2.0 - 0.03 * fh, fh, FULL_RES)
                t2 = time.time()
                stats, dn, nrgb, alpha = render_view(scene, basemesh, mats, tag + "_full", ARGS.out, tmp)
                export_verts(basemesh, cam, FULL_RES, os.path.join(ARGS.out, tag + "_full_verts.npz"))
                info["full"] = {"res": FULL_RES, "ortho_scale_m": fh, "metres_per_px": fh / FULL_RES[1],
                                "anchors_px": {k: project(v, cam, FULL_RES) for k, v in anchors.items()},
                                "render_s": round(time.time() - t2, 2), **stats}
                bpy.data.objects.remove(cam, do_unlink=True)
            if "bust" in views:
                # bust: aligned to master anchors
                cx, cz, osc, target = bust_framing(anchors, g, BUST_RES)
                cam = make_camera(scene, cx, cz, osc, BUST_RES)
                t3 = time.time()
                bstats, bdn, _, balpha = render_view(scene, basemesh, mats, tag + "_bust", ARGS.out, tmp)
                apx = {k: project(v, cam, BUST_RES) for k, v in anchors.items()}
                export_verts(basemesh, cam, BUST_RES, os.path.join(ARGS.out, tag + "_bust_verts.npz"))
                resid = {k: round(float(np.hypot(apx[w][0] - target[k][0], apx[w][1] - target[k][1])), 1)
                         for k, w in (("top", "top"), ("chin", "chin"), ("eyeL", "eyeR"), ("eyeR", "eyeL"))
                         if k in target and w in apx}
                info["bust"] = {"res": BUST_RES, "ortho_scale_m": osc, "metres_per_px": osc / BUST_RES[1],
                                "anchors_px": apx, "fit_residual_px": resid,
                                "note": "anchor keys are character-side (eyeL = character's left = image right); "
                                        "masters.json eyeL is image-left",
                                "render_s": round(time.time() - t3, 2), **bstats}
            info["total_s"] = round(time.time() - t1, 2)
            info["build_s"] = round(t_build, 2)
            with open(os.path.join(ARGS.out, tag + ".json"), "w") as f:
                json.dump(info, f, indent=1)
            summary[tag] = {"total_s": info["total_s"], "full_sil_px": stats["silhouette_px_wide"],
                            "bust_fit_residual_px": resid}
            print(tag, json.dumps(summary[tag]))
            sheet.append((tag, dn, nrgb, alpha, bdn))
    with open(os.path.join(ARGS.out, "summary.json"), "w") as f:
        json.dump({"total_s": round(time.time() - t0, 1), "bodies": summary}, f, indent=1)
    if not ARGS.no_sheet and all(x[1] is not None and x[4] is not None for x in sheet):
        contact_sheet(ARGS.out, sheet)
    shutil.rmtree(tmp, ignore_errors=True)
    print(f"done in {time.time() - t0:.1f}s -> {ARGS.out}")


main()
