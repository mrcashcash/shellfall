"""
Shared toolkit for building Shellfall vehicles in Blender, run headless:

    blender --background --python tools/blender/<vehicle>.py -- <out dir>

Everything is authored in the game's own axes (x forward, y up, z to the side, the same numbers the code-built
vehicles use) and turned into Blender's at the last moment, so a part can be checked against `vehicles.ts`.

A vehicle is a list of parts. Each part belongs to a group (hull, turret, gun) and wears one of the game's
materials (paint, steel, rubber, ...). At the end the parts of one group and material become one mesh named
`<group>.<material>`, every mesh shares one unwrap, and the shadow that parts cast on each other is baked into a
single picture. The game puts its own materials on: nothing but shape, the unwrap and the wear mask is exported.
"""
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Matrix, Vector

RAD = math.pi / 180
PARTS = []  # (object, group, material)

# game (x, y, z) -> Blender (x, -z, y): a quarter turn about x, so nothing is mirrored
TO_BLENDER = Matrix.Rotation(math.pi / 2, 4, 'X')


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    PARTS.clear()


def place(x=0.0, y=0.0, z=0.0, rx=0.0, ry=0.0, rz=0.0):
    """Same order as the game's own parts: turned about z, then y, then x, then moved."""
    return Matrix.Translation((x, y, z)) @ Matrix.Rotation(rx, 4, 'X') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rz, 4, 'Z')


def frame(origin, u, n):
    """A placement for laying a part on a sloped plate: its x runs along u, its y stands along the plate's normal n."""
    u = Vector(u).normalized()
    n = Vector(n)
    n = (n - u * n.dot(u)).normalized()
    m = Matrix((u, n, u.cross(n))).transposed().to_4x4()
    m.translation = Vector(origin)
    return m


# ---------- shapes, each returning a bmesh in game axes ----------

def box(w, h, d):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(w, h, d), verts=bm.verts)
    return bm


def cyl(r_plus, r_minus, length, axis='x', seg=16):
    """A cylinder or cone along an axis; r_plus is the radius at the end further along it."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r_minus, radius2=r_plus, depth=length)
    if axis == 'x':
        bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    elif axis == 'y':
        bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(-math.pi / 2, 3, 'X'))
    return bm


def ball(r, seg=14, rings=8):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
    bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(-math.pi / 2, 3, 'X'))
    return bm


def prism(profile, width):
    """A side profile (x forward, y up) pushed out to a width along z."""
    bm = bmesh.new()
    vs = [bm.verts.new((x, y, -width / 2)) for x, y in profile]
    f = bm.faces.new(vs)
    out = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, vec=(0, 0, width), verts=[g for g in out['geom'] if isinstance(g, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def loft(bottom, y0, top, y1):
    """Two plan outlines (x forward, z sideways) with the same number of corners, joined by flat plates."""
    bm = bmesh.new()
    a = [bm.verts.new((x, y0, z)) for x, z in bottom]
    b = [bm.verts.new((x, y1(x, z) if callable(y1) else y1, z)) for x, z in top]
    n = len(a)
    for i in range(n):
        bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bm.faces.new(a)
    bm.faces.new(b)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def plan(points, height):
    return loft(points, 0.0, points, height)


def lathe(profile, seg=28, close_start=True, close_end=True):
    """Turns a profile of (x, radius) about the x axis."""
    bm = bmesh.new()
    rings = []
    for x, r in profile:
        rings.append([bm.verts.new((x, math.cos(i / seg * 2 * math.pi) * r, math.sin(i / seg * 2 * math.pi) * r)) for i in range(seg)])
    for a, b in zip(rings, rings[1:]):
        for i in range(seg):
            bm.faces.new((a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i]))
    if close_start:
        bm.faces.new(rings[0])
    if close_end:
        bm.faces.new(rings[-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def torus(R, r, axis='y', seg=24, sides=8, arc=2 * math.pi):
    bm = bmesh.new()
    full = abs(arc - 2 * math.pi) < 1e-6
    count = seg if full else seg + 1
    rings = []
    for i in range(count):
        a = i / seg * arc
        ring = []
        for j in range(sides):
            b = j / sides * 2 * math.pi
            rr = R + math.cos(b) * r
            ring.append(bm.verts.new((math.cos(a) * rr, math.sin(a) * rr, math.sin(b) * r)))  # about z
        rings.append(ring)
    for i in range(count if full else count - 1):
        a, b = rings[i], rings[(i + 1) % count]
        for j in range(sides):
            bm.faces.new((a[j], b[j], b[(j + 1) % sides], a[(j + 1) % sides]))
    if not full:
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1])
    if axis == 'y':
        bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(math.pi / 2, 3, 'X'))
    elif axis == 'x':
        bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def tube(points, r, sides=8, closed=False):
    """A round bar bent through the points, with rounded corners."""
    cu = bpy.data.curves.new('tube', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = r
    cu.bevel_resolution = max(0, sides // 4 - 1)
    cu.use_fill_caps = True
    sp = cu.splines.new('POLY')
    sp.points.add(len(points) - 1)
    for p, co in zip(sp.points, points):
        p.co = (*co, 1.0)
    sp.use_cyclic_u = closed
    ob = bpy.data.objects.new('tube', cu)
    bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bm = bmesh.new()
    bm.from_mesh(me)
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    bpy.data.curves.remove(cu)
    return bm


def merged(*bms):
    """Several shapes as one, for cutting or for bevelling as a whole."""
    out = bmesh.new()
    for bm in bms:
        me = bpy.data.meshes.new('tmp')
        bm.to_mesh(me)
        bm.free()
        out.from_mesh(me)
        bpy.data.meshes.remove(me)
    return out


def moved(bm, m):
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    return bm


def _object(bm, name='part'):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def _evaluated(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    bpy.data.meshes.remove(old)


def cut(bm, *cutters):
    """Takes the cutters' volume out of a shape."""
    ob = _object(bm, 'cut')
    tools = []
    for c in cutters:
        t = _object(c, 'cutter')
        mod = ob.modifiers.new('cut', 'BOOLEAN')
        mod.operation = 'DIFFERENCE'
        mod.object = t
        mod.solver = 'EXACT'
        tools.append(t)
    _evaluated(ob)
    out = bmesh.new()
    out.from_mesh(ob.data)
    for t in tools + [ob]:
        me = t.data
        bpy.data.objects.remove(t)
        bpy.data.meshes.remove(me)
    return out


def _sharp_segments(bm, limit=40 * RAD):
    """The hard outward corners of a shape before it is rounded: where paint will wear through first."""
    seg = []
    for e in bm.edges:
        if len(e.link_faces) == 2:
            try:
                if e.calc_face_angle_signed() > limit:
                    seg.append((e.verts[0].co.copy(), e.verts[1].co.copy()))
            except ValueError:
                pass
    return seg


def _wear(me, segments, reach):
    n = len(me.vertices)
    out = np.zeros(n, dtype=np.float32)
    if segments and n:
        co = np.empty(n * 3, dtype=np.float32)
        me.vertices.foreach_get('co', co)
        co = co.reshape(n, 3)
        a = np.array([s[0][:] for s in segments], dtype=np.float32)
        b = np.array([s[1][:] for s in segments], dtype=np.float32)
        ab = b - a
        ll = np.maximum((ab * ab).sum(1), 1e-12)
        best = np.full(n, 1e9, dtype=np.float32)
        for i in range(0, n, 4096):
            p = co[i:i + 4096, None, :]
            t = np.clip(((p - a[None]) * ab[None]).sum(2) / ll[None], 0, 1)
            d = p - (a[None] + ab[None] * t[..., None])
            best[i:i + 4096] = np.sqrt((d * d).sum(2)).min(1)
        out = np.clip(1.0 - best / reach, 0.0, 1.0).astype(np.float32)
    attr = me.attributes.new('wear', 'FLOAT', 'POINT')
    attr.data.foreach_set('value', out)


def part(bm, group, mat, m=None, bevel=0.012, segs=2, smooth=40.0):
    """Adds a shape to the vehicle. `bevel` rounds its hard corners by that much; 0 leaves them as they are."""
    if m is not None:
        bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    segments = _sharp_segments(bm)
    ob = _object(bm, f'{group}.{mat}.part')
    me = ob.data
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    if bevel > 0:
        mod = ob.modifiers.new('bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = segs
        mod.limit_method = 'ANGLE'
        mod.angle_limit = 30 * RAD
        mod.miter_outer = 'MITER_ARC'
        wn = ob.modifiers.new('normals', 'WEIGHTED_NORMAL')
        wn.keep_sharp = False
        wn.weight = 60
        _evaluated(ob)
        me = ob.data
    else:
        me.set_sharp_from_angle(angle=smooth * RAD)
    _wear(me, segments, max(bevel * 1.7, 0.012))
    me.transform(TO_BLENDER)
    mat_slot = bpy.data.materials.get(mat) or bpy.data.materials.new(mat)
    me.materials.clear()
    me.materials.append(mat_slot)
    PARTS.append((ob, group, mat))
    return ob


def mirror_z(fn):
    """Calls fn(side) for the left and right of the vehicle."""
    for s in (-1, 1):
        fn(s)


# ---------- finishing: join, unwrap, bake, export ----------

def _join(objs, name):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    objs[0].name = name
    objs[0].data.name = name
    return objs[0]


def finish(out_dir, name, occluders=(), gun_at=(0.0, 0.0, 0.0), size=1024, fine=2, samples=96, preview=True):
    # the shade is worked out `fine` times larger each way than the picture the game fetches, then averaged down to
    # `size`: that smooths the grain of the bake, and the smaller picture is a third of the download
    big = size * fine
    scene = bpy.context.scene
    buckets = {}
    for ob, group, mat in PARTS:
        buckets.setdefault((group, mat), []).append(ob)
    finals = [(_join(objs, f'{group}.{mat}'), group) for (group, mat), objs in sorted(buckets.items())]
    # the gun is authored about its own pivot; for the bake it sits where the turret holds it
    at = TO_BLENDER @ Vector(gun_at)
    for ob, group in finals:
        if group == 'gun':
            ob.location = at

    # one unwrap for everything, so that one picture serves the whole vehicle
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for ob, _ in finals:
        ob.data.uv_layers.new(name='atlas')
        ob.select_set(True)
    bpy.context.view_layer.objects.active = finals[0][0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=66 * RAD, island_margin=0.0015, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')

    # things that are not part of the model but shade it: the tracks, the ground
    shades = []
    for bm in occluders:
        o = _object(bm, 'occluder')
        o.data.transform(TO_BLENDER)
        shades.append(o)

    scene.render.engine = 'CYCLES'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    try:
        if os.environ.get('BAKE_ON', '').lower() == 'cpu':  # BAKE_ON=cpu keeps the bake off the graphics card
            raise RuntimeError('BAKE_ON=cpu')
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'OPTIX'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        scene.cycles.device = 'GPU'
    except Exception as e:  # noqa: a machine without a card bakes on its processor
        print('GPU not used:', e)
    world = bpy.data.worlds.new('w')
    scene.world = world
    world.light_settings.distance = 1.1

    img = bpy.data.images.new(f'{name}-ao', big, big, alpha=False, float_buffer=False)
    img.generated_color = (1, 1, 1, 1)
    img.colorspace_settings.name = 'Non-Color'
    for mat in bpy.data.materials:
        mat.use_nodes = True
        node = mat.node_tree.nodes.new('ShaderNodeTexImage')
        node.image = img
        mat.node_tree.nodes.active = node
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for ob, _ in finals:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = finals[0][0]
    scene.render.bake.margin = 6
    scene.render.bake.use_clear = False
    bpy.ops.object.bake(type='AO')
    os.makedirs(out_dir, exist_ok=True)
    # parts the game adds itself have no place in this picture and all read its first corner: keep that clear
    px = np.empty(big * big * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(big, big, 4)
    px[big - 6:, :6, :] = 1.0
    if fine > 1:
        # every dot of the smaller picture is the mean of the square of dots it stands for
        px = px.reshape(size, fine, size, fine, 4).mean(axis=(1, 3))
        img.scale(size, size)
    img.pixels.foreach_set(px.ravel())
    ao_path = os.path.join(out_dir, f'{name}-ao.webp')
    img.filepath_raw = ao_path
    img.file_format = 'WEBP'
    img.save(quality=88)

    if preview:
        # beside the scripts, not in the game's files: the pictures are only for whoever is modelling
        _preview(scene, img, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'preview', f'{name}.png'))

    for o in shades:
        bpy.data.objects.remove(o)
    tris = 0
    for ob, group in finals:
        ob.location = (0, 0, 0)
        me = ob.data
        # the wear mask rides along as a second unwrap, the one kind of extra data every exporter keeps
        wear = np.empty(len(me.vertices), dtype=np.float32)
        me.attributes['wear'].data.foreach_get('value', wear)
        loops = np.empty(len(me.loops), dtype=np.int32)
        me.loops.foreach_get('vertex_index', loops)
        uv = me.uv_layers.new(name='wear')
        flat = np.zeros(len(me.loops) * 2, dtype=np.float32)
        flat[0::2] = wear[loops]
        uv.data.foreach_set('uv', flat)
        me.uv_layers.active = me.uv_layers['atlas']
        me.materials.clear()
        tris += sum(len(p.vertices) - 2 for p in me.polygons)
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for ob, _ in finals:
        ob.select_set(True)
    glb = os.path.join(out_dir, f'{name}.glb')
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_materials='NONE', export_texcoords=True, export_normals=True, export_yup=True, export_apply=False, export_animations=False,
                              # packed small for the game to fetch: see pack.py, which does the same to a file already made
                              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7, export_draco_position_quantization=14,
                              export_draco_normal_quantization=10, export_draco_texcoord_quantization=14)
    print(f'DONE {name}: {len(finals)} meshes, {tris} triangles, {os.path.getsize(glb) / 1e6:.2f} MB, {ao_path}')


PREVIEW_COLOURS = {'paint': (0.2, 0.24, 0.15), 'steel': (0.1, 0.1, 0.11), 'bright': (0.6, 0.6, 0.62), 'rubber': (0.02, 0.02, 0.02), 'glass': (0.02, 0.06, 0.08), 'canvas': (0.3, 0.26, 0.17), 'red': (0.4, 0.05, 0.03), 'green': (0.1, 0.16, 0.08), 'lamp': (0.9, 0.85, 0.7)}


def _preview(scene, ao, path):
    """A plain studio picture, to look the model over without starting the game."""
    for mat in bpy.data.materials:
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if not bsdf:
            continue
        tex = nt.nodes.active
        mix = nt.nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        mix.blend_type = 'MULTIPLY'
        mix.inputs[0].default_value = 0.85
        mix.inputs[6].default_value = (*PREVIEW_COLOURS.get(mat.name, (0.5, 0.5, 0.5)), 1)
        nt.links.new(tex.outputs['Color'], mix.inputs[7])
        nt.links.new(mix.outputs[2], bsdf.inputs['Base Color'])
        bsdf.inputs['Roughness'].default_value = 0.3 if mat.name in ('bright', 'glass') else 0.65
        bsdf.inputs['Metallic'].default_value = 1.0 if mat.name in ('steel', 'bright') else 0.2
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs[0].default_value = (0.55, 0.62, 0.72, 1)
        bg.inputs[1].default_value = 0.7
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 4
    sun.data.angle = 3 * RAD
    sun.rotation_euler = (50 * RAD, 0, 130 * RAD)
    scene.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.lens = 60
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = 1600, 900
    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.render.image_settings.file_format = 'PNG'
    for i, (pos, aim) in enumerate([((7.5, -6.5, 4.2), (0.2, 0, 1.1)), ((-7.0, 6.0, 3.6), (-0.2, 0, 1.1)), ((3.2, -2.6, 2.6), (1.0, -0.3, 1.5))]):
        cam.location = pos
        d = Vector(aim) - Vector(pos)
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = path.replace('.png', f'-{i}.png')
        bpy.ops.render.render(write_still=True)
