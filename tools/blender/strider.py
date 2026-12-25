"""
The Strider: a six-legged pod. Run with

    blender --background --python tools/blender/strider.py -- public/models

The legs are not here: they step and bend in the game, so the game builds them. Sizes follow `strider()` in
src/client/scene/vehicles.ts so the two fit each other: the body is an egg 1.44 long, 0.672 high and 1.14 wide
about y = 1.08, each hip sits at 1.15 x 0.92 of the way round at y = 1.0, the turret ring is at y = 1.66, the gun
pivot at y = 1.8 and the muzzle 3.2 ahead of the pivot.
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit
from kit import *  # noqa
from mathutils import Vector, Matrix

OUT = os.path.abspath(sys.argv[sys.argv.index('--') + 1])
reset()
_part = part


def part(bm, *a, **k):
    """As the kit's, but a fine bevel gets one step: there are too many small parts here to spend two on each."""
    if 0 < k.get('bevel', 0.012) <= 0.008:
        k.setdefault('segs', 1)
    return _part(bm, *a, **k)


H, T, G = 'hull', 'turret', 'gun'
PI = math.pi
A, B, C, CY = 1.44, 0.672, 1.14, 1.08
SKIN = 0.028  # how far the upper armour stands off the body


# ---------------------------------------------------------------- helpers of this vehicle

def keep(bm, other):
    """What two shapes share: the opposite of cut."""
    ob, t = kit._object(bm, 'keep'), kit._object(other, 'keeper')
    mod = ob.modifiers.new('keep', 'BOOLEAN')
    mod.operation = 'INTERSECT'
    mod.object = t
    mod.solver = 'EXACT'
    kit._evaluated(ob)
    out = bmesh.new()
    out.from_mesh(ob.data)
    for o in (t, ob):
        me = o.data
        bpy.data.objects.remove(o)
        bpy.data.meshes.remove(me)
    return out


def scaled(bm, x, y, z):
    bmesh.ops.scale(bm, vec=(x, y, z), verts=bm.verts)
    return bm


def lathe_y(profile, seg=28, **kw):
    """Turns a profile of (radius, y) about the upright axis."""
    return moved(lathe([(y, r) for r, y in profile], seg, **kw), Matrix.Rotation(PI / 2, 4, 'Z'))


def egg(k=0.0, seg=44, rings=22):
    return moved(scaled(ball(1.0, seg, rings), A + k, B + k, C + k), place(0, CY, 0))


def on_egg(phi, psi, lift=0.0, k=0.0):
    """A placement on the body's side: phi round it from the bow, psi up from its waist. x runs round, y stands out, z runs up."""
    a, b, c = A + k, B + k, C + k
    cp, sp = math.cos(psi), math.sin(psi)
    p = Vector((a * cp * math.cos(phi), CY + b * sp, c * cp * math.sin(phi)))
    n = Vector((cp * math.cos(phi) / a, sp / b, cp * math.sin(phi) / c)).normalized()
    return frame(p + n * lift, (-a * math.sin(phi), 0, c * math.cos(phi)), n)


def top_y(x, z, k=0.0, a=A, b=B, c=C, cy=CY):
    return cy + (b + k) * math.sqrt(max(0.0, 1 - (x / (a + k)) ** 2 - (z / (c + k)) ** 2))


def on_top(x, z, lift=0.0, k=0.0, a=A, b=B, c=C, cy=CY):
    """A placement on the body's back at a place seen from above: x runs forward, y stands out."""
    y = top_y(x, z, k, a, b, c, cy)
    n = Vector((x / (a + k) ** 2, (y - cy) / (b + k) ** 2, z / (c + k) ** 2)).normalized()
    u = Vector((1, 0, 0)) - n * n.x
    return frame(Vector((x, y, z)) + n * lift, u, n)


def on_dome(x, z, lift=0.0):
    return on_top(x, z, lift, 0.0, 0.756, 0.56, 0.7, 1.76)


def bolt(group, m, r=0.022, h=0.022, mat='bright'):
    part(cyl(r, r, h, 'y', 6), group, mat, m, bevel=0)


def ring(r_out, r_in, x0, x1, seg=24):
    """A sleeve along x with a hole through it."""
    return lathe([(x0, r_out), (x1, r_out), (x1, r_in), (x0, r_in), (x0, r_out)], seg, close_start=False, close_end=False)


# the six hips, as the game has them
HIPS = []
for s in (-1, 1):
    for deg in (38, 90, 142):
        c, n = math.cos(deg * RAD), math.sin(deg * RAD) * s
        out = Vector((c * 1.2, 0, n * 1.28)).normalized()
        HIPS.append((s, deg, Vector((c * 1.15, 1.0, n * 0.92)), out, frame((c * 1.15, 1.0, n * 0.92), out, (0, 1, 0))))


def wells(width, r):
    """The room each leg needs to swing from hanging low to standing upright: a slot and a socket at every hip."""
    out = []
    for _, _, hip, _, f in HIPS:
        fan = [(-0.1, -0.14)] + [(1.7 * math.cos(t * RAD), 1.7 * math.sin(t * RAD)) for t in (3, 35, 60, 80, 97)]
        out.append(moved(prism(fan, width), f))
        out.append(moved(ball(r, 16, 10), place(*hip)))
    return out


# ---------------------------------------------------------------- hull

part(cut(egg(), *wells(0.48, 0.31)), H, 'paint', bevel=0.014, segs=1)

# the back armour: one shell stood off the body, cut into plates, open at the face and round the turret
shell = keep(egg(SKIN), moved(box(4, 1, 4), place(0, 1.73, 0)))
slits = [moved(box(0.9, 1.2, 0.03), place(1.25, 1.7, 0))]
for s in (-1, 1):
    for deg in (64, 116):
        a = math.atan2(math.sin(deg * RAD) * 0.92 * s, math.cos(deg * RAD) * 1.15)
        slits.append(moved(box(1.1, 1.2, 0.03), place(math.cos(a) * 1.3, 1.7, math.sin(a) * 1.3, 0, -a, 0)))
    slits.append(moved(box(0.03, 1.2, 0.5), place(-0.98, 1.7, s * 0.62, 0, s * 0.35, 0)))
face = moved(box(0.6, 0.36, 0.96), place(1.4, 1.26, 0))
shell = cut(shell, *wells(0.6, 0.4), moved(cyl(0.86, 0.86, 1.2, 'y', 40), place(0, 1.7, 0)), face, *slits)
part(shell, H, 'paint', bevel=0.008, segs=1)

# waist belt with a rivet between every pair of hips, and a weld bead where it meets the body
belt = moved(scaled(cyl(1.0, 1.0, 0.1, 'y', 56), A + 0.04, 1, C + 0.04), place(0, CY, 0))
part(cut(belt, *wells(0.6, 0.42)), H, 'steel', bevel=0.012)
for i in range(72):
    deg = i * 5 + 2.5
    fold = deg if deg < 180 else 360 - deg
    if min(abs(fold - d) for d in (38, 90, 142)) < 18:
        continue
    phi = math.atan2(math.sin(deg * RAD) * (C + 0.04), math.cos(deg * RAD) * (A + 0.04))
    bolt(H, on_egg(phi, 0, 0.045), 0.024, 0.03)

# belly plate, bolted on, with a drain plug and two skids
part(scaled(lathe_y([(0.0, 0.385), (0.66, 0.385), (0.82, 0.44), (0.9, 0.54), (0.9, 0.58)], 32), 1.0, 1.0, 0.8), H, 'steel', bevel=0.01)
for i in range(14):
    a = i / 14 * 2 * PI
    part(cyl(0.024, 0.024, 0.03, 'y', 6), H, 'bright', place(math.cos(a) * 0.74, 0.4, math.sin(a) * 0.59), bevel=0)
part(cyl(0.07, 0.09, 0.04, 'y', 12), H, 'steel', place(-0.3, 0.37, 0), bevel=0.006)
part(cyl(0.035, 0.035, 0.03, 'y', 6), H, 'bright', place(-0.3, 0.345, 0), bevel=0)
for z in (-0.3, 0.3):
    part(tube([(0.62, 0.42, z), (0.5, 0.345, z), (-0.5, 0.345, z), (-0.62, 0.42, z)], 0.028), H, 'steel', bevel=0)

# turret collar: a bolted ring the turret turns on
part(lathe_y([(0.9, 1.52), (0.84, 1.61), (0.8, 1.63), (0.8, 1.66), (0.0, 1.66)], 48, close_start=False), H, 'steel', bevel=0.008)
for i in range(20):
    a = (i + 0.5) / 20 * 2 * PI
    bolt(H, frame((math.cos(a) * 0.86, 1.585, math.sin(a) * 0.86), (-math.sin(a), 0, math.cos(a)), (math.cos(a) * 0.55, 0.83, math.sin(a) * 0.55)), 0.02, 0.02)

# ---- the face: one great lamp in a hooded housing, four lesser eyes, a chin plate
part(prism([(1.3, 1.0), (1.42, 1.0), (1.47, 1.1), (1.47, 1.34), (1.4, 1.42), (1.3, 1.42)], 0.5), H, 'steel', bevel=0.02, segs=3)
part(ring(0.215, 0.165, 1.44, 1.56, 28), H, 'steel', place(0, 1.2, 0), bevel=0.008)
part(scaled(ball(0.16, 20, 10), 0.45, 1, 1), H, 'lamp', place(1.47, 1.2, 0), bevel=0)
part(prism([(1.38, 1.38), (1.62, 1.4), (1.62, 1.425), (1.38, 1.445)], 0.46), H, 'paint', bevel=0.008)
for i in range(6):
    a = i / 6 * 2 * PI + 0.52
    part(cyl(0.016, 0.016, 0.02, 'x', 6), H, 'bright', place(1.565, 1.2 + math.sin(a) * 0.19, math.cos(a) * 0.19), bevel=0)
for y, z, r in ((1.02, 0.36, 0.1), (1.02, -0.36, 0.1), (1.32, 0.34, 0.065), (1.32, -0.34, 0.065)):
    x = A * math.sqrt(1 - ((y - CY) / B) ** 2 - (z / C) ** 2)
    part(ring(r + 0.04, r, x - 0.12, x + 0.1, 16), H, 'steel', place(0, y, z), bevel=0)
    part(torus(r + 0.045, 0.012, 'x', 16, 5), H, 'steel', place(x + 0.03, y, z), bevel=0)
    part(scaled(ball(r, 14, 8), 0.5, 1, 1), H, 'glass', place(x + 0.05, y, z), bevel=0)
part(box(0.03, 0.2, 0.44), H, 'paint', on_egg(0, -32 * RAD, 0.012), bevel=0.008)
for dz in (-0.18, 0.18):
    for dy in (-0.07, 0.07):
        m = on_egg(0, -32 * RAD, 0.03)
        bolt(H, m @ place(dz, 0, dy), 0.016, 0.016)


def flank(s):
    # chin lamp in a guarded pot
    lx, ly, lz = 1.3, 0.8, s * 0.3
    part(cyl(0.1, 0.085, 0.2, 'x', 18), H, 'steel', place(lx, ly, lz), bevel=0.01)
    part(cyl(0.082, 0.082, 0.02, 'x', 18), H, 'lamp', place(lx + 0.1, ly, lz), bevel=0)
    part(torus(0.1, 0.012, 'x', 18, 6), H, 'steel', place(lx + 0.09, ly, lz), bevel=0)
    part(tube([(lx + 0.02, ly - 0.11, lz), (lx + 0.15, ly - 0.09, lz), (lx + 0.17, ly, lz), (lx + 0.15, ly + 0.09, lz), (lx + 0.02, ly + 0.11, lz)], 0.008), H, 'steel', bevel=0)
    # feeler: a sprung whisker with a sensing bulb at its tip
    fx, fz = 1.18, s * 0.22
    fy = top_y(fx, fz, SKIN)
    part(cyl(0.05, 0.065, 0.05, 'y', 12), H, 'steel', on_top(fx, fz, 0.02, SKIN), bevel=0.006)
    feel = [(fx, fy + 0.03, fz), (1.3, fy + 0.2, s * 0.3), (1.65, 1.6, s * 0.56), (2.0, 1.7, s * 0.75)]
    for i in range(4):
        part(torus(0.03, 0.009, 'y', 8, 4), H, 'bright', frame((fx + 0.022 * i, fy + 0.06 + 0.035 * i, fz + s * 0.015 * i), (1, 0, 0), (0.5, 0.86, s * 0.3)), bevel=0)
    part(tube(feel, 0.013, 6), H, 'steel', bevel=0)
    part(ball(0.035, 10, 6), H, 'glass', place(2.0, 1.7, s * 0.75), bevel=0)
    part(cyl(0.02, 0.02, 0.05, 'x', 8), H, 'steel', frame((1.96, 1.69, s * 0.735), (0.8, 0.25, s * 0.4), (0, 1, 0)), bevel=0)

    # armour plates' bolts, at their corners
    for x, z in ((0.95, 0.07), (1.3, 0.07), (0.6, 0.72), (0.3, 0.86), (-0.3, 0.86), (-0.62, 0.7), (-1.28, 0.07), (-1.08, 0.36), (0.98, 0.3), (0.5, 0.93), (-0.5, 0.93)):
        if top_y(x, s * z, SKIN) > 1.26:
            bolt(H, on_top(x, s * z, 0.008, SKIN), 0.02, 0.02)
    # lifting eyes fore and aft
    for x, z in ((0.82, 0.24), (-0.84, 0.5)):
        part(box(0.1, 0.02, 0.05), H, 'steel', on_top(x, s * z, 0.008, SKIN), bevel=0.005)
        part(torus(0.045, 0.014, 'z', 12, 6), H, 'steel', on_top(x, s * z, 0.05, SKIN), bevel=0)

    # an inspection plate low on the flank, ahead of the middle leg, and a filler cap above the belt
    phi = s * math.atan2(math.sin(64 * RAD) * 0.92, math.cos(64 * RAD) * 1.15)
    m = on_egg(phi, -27 * RAD, 0.01)
    part(box(0.3, 0.025, 0.22), H, 'paint', m, bevel=0.008)
    for dx in (-0.12, 0.12):
        for dz in (-0.08, 0.08):
            bolt(H, m @ place(dx, 0.016, dz), 0.016, 0.016)
    part(tube([(-0.06, 0.02, 0), (-0.06, 0.05, 0), (0.06, 0.05, 0), (0.06, 0.02, 0)], 0.008, 6), H, 'steel', m, bevel=0)
    m = on_egg(phi, 7 * RAD, 0.0)
    part(cyl(0.07, 0.08, 0.04, 'y', 14), H, 'steel', m @ place(0, 0.015, 0), bevel=0.006)
    part(cyl(0.05, 0.05, 0.03, 'y', 8), H, 'red', m @ place(0, 0.045, 0), bevel=0.006)

    # a pannier strapped into a steel cradle behind the middle leg
    phi = s * math.atan2(math.sin(117 * RAD) * 0.92, math.cos(117 * RAD) * 1.15)
    p = Vector((A * math.cos(phi) * 0.955, 0.8, C * math.sin(phi) * 0.955))
    nrm = Vector((math.cos(phi) / A, 0, math.sin(phi) / C)).normalized()
    m = frame(p + nrm * 0.02, (-A * math.sin(phi), 0, C * math.cos(phi)), nrm)  # x along the flank, y outward, z up or down
    part(box(0.44, 0.04, 0.34), H, 'steel', m @ place(0, 0.0, 0), bevel=0.008)
    part(box(0.4, 0.17, 0.3), H, 'canvas', m @ place(0, 0.1, 0), bevel=0.035, segs=3)
    part(box(0.42, 0.03, 0.1), H, 'canvas', m @ place(0, 0.185, -s * 0.11), bevel=0.01)
    for dx in (-0.11, 0.11):
        part(box(0.045, 0.2, 0.325), H, 'rubber', m @ place(dx, 0.095, 0), bevel=0.004)
        part(box(0.06, 0.015, 0.05), H, 'bright', m @ place(dx, 0.2, 0.02), bevel=0.004)
    for dx in (-0.2, 0.2):
        part(box(0.03, 0.12, 0.03), H, 'steel', m @ place(dx, -0.03, s * 0.16), bevel=0.005)

    # exhaust stack: a flanged pipe with a bore, a stood-off heat shield and a rain lip
    ex, ez = -1.32, s * 0.24
    ey = top_y(ex, ez)
    part(cyl(0.11, 0.13, 0.05, 'y', 14), H, 'steel', on_top(ex, ez, 0.045, 0), bevel=0.008)
    part(lathe_y([(0.066, ey - 0.05), (0.066, 1.74), (0.05, 1.74), (0.05, 1.5), (0.0, 1.5)], 16, close_start=False), H, 'steel', place(ex, 0, ez), bevel=0)
    part(lathe_y([(0.092, ey + 0.13), (0.092, 1.66), (0.08, 1.66), (0.08, ey + 0.13), (0.092, ey + 0.13)], 16, close_start=False, close_end=False), H, 'paint', place(ex, 0, ez), bevel=0)
    for y in (ey + 0.17, 1.62):
        for a in (0.6, 2.2, 3.8, 5.4):
            part(cyl(0.012, 0.012, 0.02, 'x', 6), H, 'bright', place(ex + math.cos(a) * 0.097, y, ez + math.sin(a) * 0.097, 0, -a, 0), bevel=0)
    part(torus(0.07, 0.012, 'y', 16, 6), H, 'steel', place(ex, 1.735, ez), bevel=0)
    # tail lamp at each end of the light bar
    part(cyl(0.04, 0.04, 0.03, 'x', 10), H, 'red', place(-1.405, 1.25, s * 0.52), bevel=0)
    part(box(0.14, 0.12, 0.1), H, 'steel', place(-1.33, 1.25, s * 0.52), bevel=0.012)
    # grab rail along the shoulder
    rail = [(x, top_y(x, s * z, SKIN) + lift, s * z) for x, z, lift in ((0.52, 0.5, 0.0), (0.5, 0.52, 0.07), (0.3, 0.6, 0.075), (0.26, 0.62, 0.0))]
    part(tube(rail, 0.012, 6), H, 'steel', bevel=0)


mirror_z(flank)

# ---- hip housings: two armoured cheeks either side of each leg, a ball for it to turn on, an actuator under a bolted cover
for s, deg, hip, out, f in HIPS:
    part(ball(0.25, 14, 8), H, 'paint', place(*hip), bevel=0)
    for k in (-1, 1):
        lug = [(0.15 + 0.33 * math.cos(i / 20 * 2 * PI), 0.03 + 0.33 * math.sin(i / 20 * 2 * PI)) for i in range(20)]
        lug = lug[:9] + [(-0.3, 0.3), (-0.3, -0.25)] + lug[14:]
        part(prism(lug, 0.07), H, 'paint', f @ place(0, 0, k * 0.275), bevel=0.014, segs=1)
        cap = f @ place(0.17, 0.03, k * 0.31, k * PI / 2, 0, 0)  # y stands out of the cheek
        part(cyl(0.17, 0.19, 0.05, 'y', 18), H, 'steel', cap @ place(0, 0.02, 0), bevel=0.008, segs=1)
        part(cyl(0.09, 0.11, 0.04, 'y', 12), H, 'paint', cap @ place(0, 0.06, 0), bevel=0.008, segs=1)
        part(cyl(0.03, 0.03, 0.03, 'y', 6), H, 'bright', cap @ place(0, 0.085, 0), bevel=0)
        for i in range(5):
            a = i / 5 * 2 * PI + 0.3
            part(cyl(0.02, 0.02, 0.02, 'y', 6), H, 'bright', cap @ place(math.cos(a) * 0.14, 0.05, math.sin(a) * 0.14), bevel=0)
        for i in range(3):
            a = (i - 1) * 0.6 + 0.1
            part(cyl(0.018, 0.018, 0.02, 'y', 6), H, 'bright', cap @ place(math.cos(a) * 0.27, 0.01, -k * math.sin(a) * 0.27), bevel=0)
        # a hydraulic line from the cover up over the armour to the turret collar
        side = Vector((-out.z, 0, out.x)) * k
        start = hip + out * 0.17 + side * 0.36 + Vector((0, 0.2, 0))
        pts = [tuple(hip + out * 0.17 + side * 0.36 + Vector((0, 0.12, 0))), tuple(start)]
        end = Vector((start.x, 0, start.z)).normalized() * 0.9
        for t in (0.3, 0.6, 0.85, 1.0):
            x, z = start.x + (end.x - start.x) * t, start.z + (end.z - start.z) * t
            pts.append((x, max(top_y(x, z, SKIN) + 0.022, start.y if t < 0.5 else 0), z))
        part(tube(pts, 0.016, 8), H, 'rubber', bevel=0)
        part(cyl(0.026, 0.026, 0.05, 'y', 8), H, 'bright', place(*pts[0]), bevel=0)
        x, z = pts[-2][0], pts[-2][2]
        part(box(0.05, 0.03, 0.07), H, 'steel', on_top(x, z, 0.03, SKIN), bevel=0.005)

# ---- engine deck: a raised box with a sunken grille, and the light bar across the stern
deck = cut(moved(box(0.4, 0.3, 0.58), place(-1.03, 1.49, 0)), moved(box(0.3, 0.16, 0.48), place(-1.03, 1.64, 0)))
part(deck, H, 'paint', bevel=0.016)
for i in range(6):
    part(box(0.02, 0.075, 0.47), H, 'steel', place(-1.155 + i * 0.05, 1.6, 0, 0, 0, 0.6), bevel=0)
for bx in (-0.175, 0.175):
    for bz in (-0.26, 0, 0.26):
        part(cyl(0.016, 0.016, 0.02, 'y', 6), H, 'bright', place(-1.03 + bx, 1.645, bz), bevel=0)
for z in (-0.3, 0.3):
    part(tube([(-1.13, 1.55, z), (-1.13, 1.6, z + 0.04 * (1 if z > 0 else -1)), (-0.93, 1.6, z + 0.04 * (1 if z > 0 else -1)), (-0.93, 1.55, z)], 0.009, 6), H, 'steel', bevel=0)
part(cut(moved(box(0.22, 0.16, 0.98), place(-1.33, 1.25, 0)), moved(box(0.1, 0.11, 0.92), place(-1.455, 1.25, 0))), H, 'steel', bevel=0.012)
# tow eye under the stern
part(box(0.12, 0.12, 0.08), H, 'steel', on_egg(PI, -30 * RAD, 0.03), bevel=0.012)
part(torus(0.07, 0.024, 'z', 14, 8), H, 'steel', place(-1.36, 0.68, 0), bevel=0)

# ---------------------------------------------------------------- turret

part(lathe_y([(0.0, 1.665), (0.66, 1.665), (0.72, 1.68), (0.72, 1.75), (0.69, 1.785), (0.0, 1.785)], 48, close_start=False, close_end=False), T, 'steel', bevel=0.006)
dome = scaled(lathe_y([(0.7 * math.cos(i / 9 * PI / 2), 0.56 * math.sin(i / 9 * PI / 2)) for i in range(9)] + [(0.0, 0.56)], 40), 1.08, 1, 1)
dome = cut(moved(dome, place(0, 1.76, 0)), moved(box(1.2, 0.9, 0.6), place(0.4, 2.24, 0)))
part(dome, T, 'paint', bevel=0.016, segs=3)
part(scaled(torus(0.7, 0.012, 'y', 40, 6), 1.08, 1, 1), T, 'steel', place(0, 1.79, 0), bevel=0)
# the crest the gun rides over: a drum about the gun's own pivot, ribbed like a bellows
part(cyl(0.61, 0.61, 0.64, 'z', 40), T, 'paint', place(0, 1.8, 0), bevel=0.01)
for i in range(13):
    a = (4 + i * 8) * RAD
    part(box(0.03, 0.022, 0.6), T, 'steel', place(math.cos(a) * 0.612, 1.8 + math.sin(a) * 0.612, 0, 0, 0, a - PI / 2), bevel=0)
# the slot's edges are stiffened with a bolted strip either side
for s in (-1, 1):
    strip = [(x, top_y(x, 0.34, 0, 0.756, 0.56, 0.7, 1.76) + 0.012, s * 0.335) for x in (0.6, 0.45, 0.25, 0.05, -0.15, -0.24)]
    part(tube(strip, 0.02, 8), T, 'paint', bevel=0)
    for x in (0.5, 0.3, 0.1, -0.1):
        bolt(T, on_dome(x, s * 0.385, 0.004), 0.016, 0.016)


def turret_side(s):
    # vision blocks round the dome, each under a little hood
    for deg in (40, 90, 140):
        a = deg * RAD * s
        x, z = math.cos(a) * 0.728, math.sin(a) * 0.675
        m = frame((x, 1.9, z), (-math.sin(a), 0, math.cos(a)), (math.cos(a), 0.0, math.sin(a)))
        part(box(0.24, 0.07, 0.11), T, 'paint', m @ place(0, -0.005, 0), bevel=0.012)
        part(box(0.19, 0.02, 0.065), T, 'glass', m @ place(0, 0.034, 0), bevel=0)
        part(box(0.26, 0.06, 0.016), T, 'paint', m @ place(0, 0.015, 0.062), bevel=0.004)
        part(box(0.26, 0.06, 0.016), T, 'paint', m @ place(0, 0.015, -0.062), bevel=0.004)
    # smoke launchers: three pots on a bracket, fanned out
    for i in range(3):
        a = (112 + i * 11) * RAD * s
        x, z = math.cos(a) * 0.75, math.sin(a) * 0.7
        aim = Vector((math.cos(a), 0.55, math.sin(a))).normalized()
        part(cyl(0.05, 0.05, 0.2, 'x', 12), T, 'steel', frame(Vector((x, 1.83, z)) + aim * 0.08, aim, (0, 1, 0)), bevel=0.006, segs=1)
        part(cyl(0.038, 0.038, 0.02, 'x', 12), T, 'rubber', frame(Vector((x, 1.83, z)) + aim * 0.175, aim, (0, 1, 0)), bevel=0)
    a = 123 * RAD * s
    part(box(0.36, 0.05, 0.1), T, 'steel', frame((math.cos(a) * 0.74, 1.81, math.sin(a) * 0.69), (-math.sin(a), 0, math.cos(a)), (0, 1, 0)), bevel=0.008)
    # lifting eye and a bolted side panel
    part(torus(0.04, 0.012, 'z', 12, 6), T, 'steel', on_dome(0.3, s * 0.52, 0.035), bevel=0)
    m = on_dome(-0.02, s * 0.6, 0.004)
    part(box(0.26, 0.016, 0.14), T, 'paint', m, bevel=0.005)
    for dx in (-0.1, 0.1):
        for dz in (-0.045, 0.045):
            bolt(T, m @ place(dx, 0.01, dz), 0.013, 0.013)
    # a rail round the back to climb by
    rail = []
    for deg, lift in ((150, 0.0), (152, 0.07), (165, 0.075), (176, 0.075)):
        a = deg * RAD * s
        x, z = math.cos(a) * 0.6, math.sin(a) * 0.56
        rail.append((x, top_y(x, z, 0, 0.756, 0.56, 0.7, 1.76) + lift, z))
    part(tube(rail if s > 0 else rail[::-1], 0.012, 6), T, 'steel', bevel=0)


mirror_z(turret_side)

# hatch on the back slope, with its hinge, handle and a periscope
m = on_dome(-0.53, 0.0, 0.0)
part(cyl(0.21, 0.23, 0.03, 'y', 24), T, 'steel', m @ place(0, 0.01, 0), bevel=0.006)
part(cyl(0.17, 0.2, 0.04, 'y', 24), T, 'paint', m @ place(0, 0.04, 0), bevel=0.012)
part(torus(0.055, 0.011, 'z', 12, 6, PI), T, 'steel', m @ place(0.02, 0.058, 0), bevel=0)
part(box(0.08, 0.045, 0.16), T, 'steel', m @ place(-0.2, 0.03, 0), bevel=0.008)
part(cyl(0.014, 0.014, 0.2, 'z', 8), T, 'bright', m @ place(-0.2, 0.055, 0), bevel=0)
for i in range(6):
    a = i / 6 * 2 * PI + 0.5
    bolt(T, m @ place(math.cos(a) * 0.205, 0.022, math.sin(a) * 0.205), 0.012, 0.014)
# sensor mast: a post with a flat aerial, as before, and a camera ball beside it
mx, mz = -0.36, -0.44
my = top_y(mx, mz, 0, 0.756, 0.56, 0.7, 1.76)
part(cyl(0.055, 0.07, 0.06, 'y', 12), T, 'steel', place(mx, my + 0.01, mz), bevel=0.008)
part(cyl(0.022, 0.028, 0.44, 'y', 8), T, 'steel', place(mx, my + 0.24, mz), bevel=0)
part(box(0.36, 0.14, 0.04), T, 'steel', place(mx, my + 0.5, mz, 0, 0.6, 0), bevel=0.012)
part(box(0.3, 0.09, 0.012), T, 'green', place(mx + 0.02, my + 0.5, mz + 0.016, 0, 0.6, 0), bevel=0)
part(tube([(mx, my + 0.05, mz + 0.03), (mx + 0.02, my + 0.3, mz + 0.04), (mx, my + 0.44, mz + 0.02)], 0.007, 6), T, 'rubber', bevel=0)
part(cyl(0.06, 0.075, 0.05, 'y', 12), T, 'steel', on_dome(0.2, -0.48, 0.02), bevel=0.006)
part(ball(0.07, 14, 8), T, 'steel', on_dome(0.2, -0.48, 0.09), bevel=0)
part(scaled(ball(0.04, 10, 6), 0.5, 1, 1), T, 'glass', on_dome(0.2, -0.48, 0.09) @ place(0.055, 0.01, 0), bevel=0)
# the foot of the whip aerial the game stands at this place
part(cyl(0.035, 0.055, 0.12, 'y', 10), T, 'steel', place(-0.55, 2.05, 0.35), bevel=0.006)
part(torus(0.036, 0.008, 'y', 10, 5), T, 'bright', place(-0.55, 2.09, 0.35), bevel=0)

# ---------------------------------------------------------------- gun (about its own pivot)

# a curved shield that slides over the crest, and the cradle bolted to it
arc = [(-2 + i * 4.5) for i in range(7)]
shield = [(0.7 * math.cos(t * RAD), 0.7 * math.sin(t * RAD)) for t in arc] + [(0.64 * math.cos(t * RAD), 0.64 * math.sin(t * RAD)) for t in reversed(arc)]
part(prism(shield, 0.54), G, 'paint', bevel=0.012)
for t in (3, 21):
    for z in (-0.22, 0.22):
        part(cyl(0.02, 0.02, 0.02, 'y', 6), G, 'bright', frame((0.705 * math.cos(t * RAD), 0.705 * math.sin(t * RAD), z), (0, 0, 1), (math.cos(t * RAD), math.sin(t * RAD), 0)), bevel=0)
part(prism([(0.68, 0.0), (0.84, -0.13), (1.2, -0.15), (1.3, -0.08), (1.3, 0.1), (1.14, 0.2), (0.68, 0.24)], 0.42), G, 'paint', bevel=0.03, segs=3)
part(prism([(0.86, -0.09), (1.16, -0.1), (1.16, 0.08), (0.86, 0.12)], 0.445), G, 'paint', bevel=0.008)
for x, y in ((0.9, -0.05), (1.12, -0.06), (0.9, 0.08), (1.12, 0.05)):
    for z in (-0.225, 0.225):
        part(cyl(0.018, 0.018, 0.02, 'z', 6), G, 'bright', place(x, y, z), bevel=0)
# recoil sleeve and the collar the three barrels sit in
part(lathe([(1.25, 0.19), (1.3, 0.205), (1.5, 0.2), (1.54, 0.17), (1.68, 0.165), (1.7, 0.15), (1.7, 0.0)], 24, close_start=False), G, 'paint', bevel=0)
for x in (1.34, 1.46):
    part(torus(0.204, 0.008, 'x', 24, 6), G, 'steel', place(x, 0, 0), bevel=0)
for i in range(8):
    a = i / 8 * 2 * PI
    part(cyl(0.016, 0.016, 0.02, 'x', 6), G, 'bright', place(1.705, math.sin(a) * 0.13, math.cos(a) * 0.13), bevel=0)
# three thin barrels bound in a triangle, each with a real bore and a slotted muzzle
for i in range(3):
    a = i / 3 * 2 * PI + PI / 2
    y, z = math.sin(a) * 0.085, math.cos(a) * 0.085
    part(lathe([(1.66, 0.052), (1.9, 0.052), (1.92, 0.047), (2.98, 0.044), (3.0, 0.06), (3.2, 0.06), (3.2, 0.032), (2.9, 0.032), (2.9, 0.0)], 14, close_end=False), G, 'steel', place(0, y, z), bevel=0)
    for x in (3.06, 3.14):
        part(torus(0.061, 0.006, 'x', 14, 4), G, 'steel', place(x, y, z), bevel=0)
# the clamps that hold them, a bright band at the muzzle, a gas pipe down the middle
for x in (1.95, 2.42, 2.9):
    part(cyl(0.15, 0.15, 0.05, 'x', 18), G, 'steel', place(x, 0, 0), bevel=0.008)
    for i in range(3):
        a = i / 3 * 2 * PI - PI / 2
        part(cyl(0.016, 0.016, 0.065, 'x', 6), G, 'bright', place(x, math.sin(a) * 0.115, math.cos(a) * 0.115), bevel=0)
part(ring(0.165, 0.142, 3.07, 3.15, 20), G, 'bright', bevel=0)
part(cyl(0.018, 0.018, 1.25, 'x', 8), G, 'steel', place(2.3, 0, 0), bevel=0)
# ammunition box with its feed, and a sight on the cradle's shoulder
part(box(0.32, 0.2, 0.15), G, 'green', place(1.0, -0.01, 0.3), bevel=0.016)
part(box(0.33, 0.02, 0.16), G, 'green', place(1.0, 0.095, 0.3), bevel=0.006)
part(box(0.05, 0.06, 0.012), G, 'steel', place(1.0, 0.07, 0.382), bevel=0.003)
part(tube([(1.12, 0.1, 0.3), (1.2, 0.2, 0.26), (1.24, 0.2, 0.12), (1.22, 0.14, 0.05)], 0.035, 8), G, 'steel', bevel=0)
part(box(0.3, 0.13, 0.15), G, 'paint', place(0.98, 0.29, -0.11), bevel=0.02)
part(cyl(0.05, 0.05, 0.05, 'x', 14), G, 'steel', place(1.15, 0.29, -0.11), bevel=0.006)
part(cyl(0.04, 0.04, 0.012, 'x', 14), G, 'glass', place(1.177, 0.29, -0.11), bevel=0)
part(tube([(0.9, 0.3, -0.19), (1.0, 0.25, -0.225), (1.2, 0.05, -0.225)], 0.01, 6), G, 'rubber', bevel=0)

# ---------------------------------------------------------------- out

shade = [moved(box(16, 0.1, 12), place(0, -0.05, 0))]
# the thighs stand over the hips and darken them a little
for s, deg, hip, out, f in HIPS:
    shade.append(moved(box(1.0, 0.18, 0.18), f @ place(0.36, 0.55, 0, 0, 0, 1.0)))
finish(OUT, 'strider', occluders=shade, gun_at=(0.0, 1.8, 0.0))
