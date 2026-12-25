"""
The Rover: a six-wheeled scout car with an open gun mount under a roll cage. Run with

    blender --background --python tools/blender/rover.py -- public/models

The six wheels are not here: they turn in the game, so the game builds them. Sizes follow `rover()` in
src/client/scene/vehicles.ts so the two fit each other: axles at x = -1.6, 0 and 1.6, wheels of radius 0.5 at
z = +-1.3, turret ring at y = 1.36, gun pivot at y = 1.8, muzzle 3.2 ahead of the pivot, headlights at z = +-0.5.

The turret turns all the way round, so nothing on the hull within 1.25 of its centre stands higher than y = 1.48,
and nothing further out stands higher than the underside of the barrel.
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa
from mathutils import Vector

OUT = os.path.abspath(sys.argv[sys.argv.index('--') + 1])
reset()
H, T, G = 'hull', 'turret', 'gun'
PI = math.pi
AXLES = (-1.6, 0.0, 1.6)


# ---------------------------------------------------------------- helpers of this vehicle

def between(a, b):
    """A placement whose x runs from a to b, set at their middle, and the distance between them."""
    a, b = Vector(a), Vector(b)
    u = b - a
    n = (0.0, 1.0, 0.0) if abs(u.normalized().y) < 0.9 else (1.0, 0.0, 0.0)
    return frame((a + b) / 2, u, n), u.length


def bar(a, b, r, group, mat, seg=8, r2=None, bevel=0):
    """A straight round bar from a to b; r2 is its radius at b when it tapers."""
    m, length = between(a, b)
    part(cyl(r if r2 is None else r2, r, length, 'x', seg), group, mat, m, bevel=bevel)


def bolt(group, x, y, z, axis='y', r=0.02, h=0.02, mat='bright'):
    part(cyl(r, r, h, axis, 6), group, mat, place(x, y, z), bevel=0)


def arc(cx, cy, r0, r1, a0, a1, n=10):
    """The side profile of a bent plate: part of a ring about (cx, cy), angles in degrees from straight ahead."""
    out = [(cx + math.cos((a0 + (a1 - a0) * i / n) * RAD) * r1, cy + math.sin((a0 + (a1 - a0) * i / n) * RAD) * r1) for i in range(n + 1)]
    return out + [(cx + math.cos((a1 + (a0 - a1) * i / n) * RAD) * r0, cy + math.sin((a1 + (a0 - a1) * i / n) * RAD) * r0) for i in range(n + 1)]


def stack(levels):
    """Plan outlines (x forward, z sideways) at rising heights, joined by plates: a wall that may lean."""
    bm = bmesh.new()
    rings = [[bm.verts.new((x, y, z)) for x, z in pts] for pts, y in levels]
    n = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    caps = [bm.faces.new(rings[0]), bm.faces.new(rings[-1])]
    # the outline is hollow on one side, which cutting does not take well unless it is in triangles
    bmesh.ops.triangulate(bm, faces=caps)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def spring(a, b, radius, wire, turns, group):
    a, b = Vector(a), Vector(b)
    u = (b - a).normalized()
    e1 = u.orthogonal().normalized()
    e2 = u.cross(e1)
    n = turns * 6
    pts = [a + (b - a) * (i / n) + (e1 * math.cos(i / 6 * 2 * PI) + e2 * math.sin(i / 6 * 2 * PI)) * radius for i in range(n + 1)]
    part(tube(pts, wire, sides=4), group, 'bright', bevel=0, smooth=80)


def jerry(group, m):
    """A fuel can standing on its base, 0.3 long, 0.4 tall and 0.17 thick."""
    part(box(0.3, 0.4, 0.17), group, 'green', m @ place(0, 0.2, 0), bevel=0.035, segs=3)
    part(box(0.2, 0.26, 0.012), group, 'green', m @ place(0, 0.19, 0.088), bevel=0)
    part(box(0.2, 0.26, 0.012), group, 'green', m @ place(0, 0.19, -0.088), bevel=0)
    part(cyl(0.03, 0.03, 0.05, 'y', 8), group, 'steel', m @ place(0.1, 0.42, 0), bevel=0)
    for dz in (-0.045, 0, 0.045):
        part(box(0.13, 0.018, 0.018), group, 'green', m @ place(-0.04, 0.425, dz), bevel=0)
    for dx in (-0.11, 0.03):
        part(box(0.018, 0.03, 0.11), group, 'green', m @ place(dx, 0.41, 0), bevel=0)


# ---------------------------------------------------------------- hull

# a narrow tub below, a wider body above it: the step between them is the line the eye follows down the side
part(prism([(-2.2, 0.62), (1.9, 0.62), (2.35, 0.82), (2.31, 0.96), (-2.25, 0.96)], 1.5), H, 'paint', bevel=0.03, segs=3)
upper = prism([(-2.25, 0.93), (2.32, 0.93), (2.25, 1.08), (1.0, 1.32), (-2.18, 1.32), (-2.25, 1.25)], 1.66)
part(cut(upper, moved(box(0.62, 0.2, 0.9), place(-1.75, 1.32, 0))), H, 'paint', bevel=0.03, segs=3)

# the ring the turret turns on, bolted to the roof
part(cyl(0.8, 0.8, 0.045, 'y', 40), H, 'steel', place(0, 1.335, 0), bevel=0.01)
for i in range(12):
    a = (i + 0.5) / 12 * 2 * PI
    bolt(H, math.cos(a) * 0.765, 1.362, math.sin(a) * 0.765, r=0.016, h=0.014)

# engine deck at the back: a sunken grille under a bolted frame
part(cut(box(0.76, 0.025, 1.04), box(0.62, 0.2, 0.9)), H, 'paint', place(-1.75, 1.33, 0), bevel=0.008)
for i in range(6):
    part(box(0.028, 0.08, 0.88), H, 'steel', place(-2.0 + i * 0.1, 1.265, 0, 0, 0, 0.6), bevel=0)
part(box(0.6, 0.02, 0.03), H, 'steel', place(-1.75, 1.3, 0), bevel=0)
for bx in (-0.35, 0, 0.35):
    for bz in (-0.49, 0.49):
        bolt(H, -1.75 + bx, 1.348, bz, r=0.018, h=0.014)

# the bonnet: everything on it is laid along its slope
FWD, NRM = (0.9821, -0.1886, 0.0), (0.1886, 0.9821, 0.0)


def slope_at(t, lift, z):
    """A point on the bonnet: t runs from the scuttle (0) down to the nose (1)."""
    return Vector((1.0 + 1.25 * t + 0.1886 * lift, 1.32 - 0.24 * t + 0.9821 * lift, z))


def on_slope(t, lift, z):
    return frame(slope_at(t, lift, z), FWD, NRM)


# driver's hatch: a raised coaming, the lid, hinges behind, a grab handle and three periscopes ahead
part(box(0.58, 0.02, 0.66), H, 'steel', on_slope(0.42, 0.01, 0), bevel=0.006)
part(box(0.5, 0.035, 0.58), H, 'paint', on_slope(0.42, 0.036, 0), bevel=0.012)
part(box(0.3, 0.012, 0.36), H, 'paint', on_slope(0.4, 0.058, 0), bevel=0.004)
for z in (-0.19, 0.19):
    part(cyl(0.02, 0.02, 0.12, 'z', 8), H, 'steel', on_slope(0.2, 0.04, z), bevel=0)
    part(box(0.1, 0.012, 0.06), H, 'steel', on_slope(0.24, 0.058, z), bevel=0)
part(torus(0.06, 0.011, 'z', 12, 6, PI), H, 'steel', on_slope(0.52, 0.055, 0.14), bevel=0)
part(box(0.05, 0.03, 0.08), H, 'steel', on_slope(0.635, 0.03, 0), bevel=0.006)
for z in (-0.2, 0, 0.2):
    part(box(0.11, 0.075, 0.17), H, 'paint', on_slope(0.73, 0.035, z), bevel=0.012)
    part(box(0.02, 0.045, 0.13), H, 'glass', on_slope(0.768, 0.04, z), bevel=0)
    part(box(0.13, 0.012, 0.19), H, 'paint', on_slope(0.735, 0.078, z), bevel=0.004)
for z in (-0.3, 0.3):
    for t in (0.22, 0.42, 0.62):
        bolt(H, *slope_at(t, 0.024, z), r=0.014, h=0.012)
# a scuttle with two vision slots stands where the bonnet meets the roof
scuttle = cut(box(0.04, 0.14, 1.5), *[moved(box(0.2, 0.055, 0.4), place(0, 0.015, s * 0.38)) for s in (-1, 1)])
part(scuttle, H, 'paint', place(1.04, 1.385, 0, 0, 0, -0.2), bevel=0.008)
for s in (-1, 1):
    part(box(0.012, 0.07, 0.42), H, 'glass', place(1.04, 1.4, s * 0.38, 0, 0, -0.2), bevel=0)
    part(prism([(0.9, 1.32), (1.03, 1.32), (1.045, 1.44)], 0.03), H, 'paint', place(0, 0, s * 0.72), bevel=0.005)
# pioneer tools clamped down on the left
bar(slope_at(0.1, 0.045, 0.62), slope_at(0.7, 0.045, 0.62), 0.018, H, 'canvas')
part(box(0.26, 0.016, 0.19), H, 'steel', on_slope(0.8, 0.036, 0.62), bevel=0.005)
part(torus(0.045, 0.012, 'y', 10, 6), H, 'canvas', on_slope(0.065, 0.045, 0.62), bevel=0)
bar(slope_at(0.18, 0.04, 0.45), slope_at(0.66, 0.04, 0.45), 0.016, H, 'canvas')
part(prism([(-0.04, -0.015), (0.04, -0.015), (0.03, 0.015), (-0.03, 0.015)], 0.3), H, 'steel', on_slope(0.67, 0.04, 0.45), bevel=0.004)
for t in (0.25, 0.55):
    part(box(0.04, 0.06, 0.26), H, 'steel', on_slope(t, 0.03, 0.535), bevel=0.006)
    bolt(H, *slope_at(t, 0.062, 0.535), r=0.012, h=0.01)
# a rolled tarpaulin under two straps on the right
part(cyl(0.085, 0.085, 0.66, 'x', 14), H, 'canvas', on_slope(0.45, 0.085, -0.58), bevel=0.02)
part(cyl(0.05, 0.05, 0.68, 'x', 10), H, 'canvas', on_slope(0.45, 0.085, -0.58), bevel=0)
for t in (0.3, 0.6):
    part(torus(0.088, 0.01, 'x', 14, 4), H, 'rubber', on_slope(t, 0.085, -0.58), bevel=0)
    part(box(0.04, 0.012, 0.24), H, 'steel', on_slope(t, 0.006, -0.58), bevel=0)
# rivets round the nose plate
for z in (-0.72, -0.48, -0.24, 0, 0.24, 0.48, 0.72):
    bolt(H, *slope_at(0.955, 0.004, z), r=0.016, h=0.014)
    bolt(H, 2.318, 0.96, z, 'x', r=0.016, h=0.014)

# chassis under the tub: two rails, three axles with their differentials, a shaft between them
part(cyl(0.035, 0.035, 2.9, 'x', 8), H, 'steel', place(0, 0.5, 0), bevel=0)
for x in AXLES:
    part(lathe([(-0.2, 0.05), (-0.16, 0.11), (-0.08, 0.17), (0.08, 0.17), (0.16, 0.11), (0.2, 0.05)], 14), H, 'steel', place(x, 0.5, 0), bevel=0)
    part(cyl(0.13, 0.13, 0.36, 'z', 12), H, 'steel', place(x, 0.5, 0), bevel=0)
part(box(1.2, 0.1, 0.1), H, 'steel', place(-2.2, 0.56, 0, 0, PI / 2, 0), bevel=0.012)
part(box(0.52, 0.02, 1.2), H, 'steel', place(2.135, 0.703, 0, 0, 0, 0.418), bevel=0.005)
for z in (-0.5, 0.5):
    for k in (-0.18, 0.18):
        bolt(H, 2.13 + k * 0.91, 0.69 + k * 0.4, z, r=0.018, h=0.03)


def running_gear(s):
    part(box(4.3, 0.12, 0.1), H, 'steel', place(-0.1, 0.56, s * 0.5), bevel=0)
    for x in AXLES:
        # half shaft in a rubber boot, the upright that carries the wheel, and a brake disc against it
        bar((x, 0.5, s * 0.12), (x, 0.5, s * 1.09), 0.04, H, 'steel')
        part(cyl(0.045 if s > 0 else 0.08, 0.08 if s > 0 else 0.045, 0.16, 'z', 10), H, 'rubber', place(x, 0.5, s * 0.3), bevel=0)
        part(cyl(0.07 if s > 0 else 0.045, 0.045 if s > 0 else 0.07, 0.12, 'z', 10), H, 'rubber', place(x, 0.5, s * 0.93), bevel=0)
        part(box(0.12, 0.4, 0.05), H, 'steel', place(x, 0.51, s * 1.02), bevel=0)
        part(cyl(0.21, 0.21, 0.02, 'z', 18), H, 'bright', place(x, 0.5, s * 1.058), bevel=0)
        part(box(0.1, 0.16, 0.05), H, 'steel', place(x - 0.16, 0.58, s * 1.055), bevel=0)
        # a wide lower wishbone, one link above it, and a coil over a damper ahead of the shaft
        for k in (-1, 1):
            bar((x + k * 0.3, 0.55, s * 0.5), (x + k * 0.08, 0.36, s * 1.0), 0.03, H, 'steel')
        bar((x - 0.12, 0.4, s * 0.9), (x + 0.12, 0.4, s * 0.9), 0.024, H, 'steel')
        bar((x - 0.18, 0.8, s * 0.74), (x - 0.03, 0.68, s * 1.0), 0.024, H, 'steel')
        lo, hi = Vector((x + 0.19, 0.44, s * 0.8)), Vector((x + 0.2, 1.05, s * 0.87))
        bar(lo, hi, 0.03, H, 'steel')
        bar(lo + (hi - lo) * 0.45, hi, 0.042, H, 'steel', 10)
        spring(lo + (hi - lo) * 0.12, lo + (hi - lo) * 0.9, 0.062, 0.012, 5, H)
        for k in (0.1, 0.92):
            m, _ = between(lo + (hi - lo) * (k - 0.01), lo + (hi - lo) * (k + 0.01))
            part(cyl(0.075, 0.075, 0.016, 'x', 12), H, 'steel', m, bevel=0)
        part(box(0.14, 0.12, 0.1), H, 'steel', place(x + 0.2, 1.06, s * 0.86), bevel=0)
        bolt(H, x + 0.2, 1.06, s * 0.915, 'z', r=0.022)
        # mudguard: a bent plate with a turned-down lip, on two stays, a rubber flap behind
        part(prism(arc(x, 0.5, 0.6, 0.625, 30, 150, 10), 0.46), H, 'paint', place(0, 0, s * 1.3), bevel=0.006)
        part(prism(arc(x, 0.5, 0.565, 0.625, 30, 150, 10), 0.02), H, 'paint', place(0, 0, s * 1.525), bevel=0, smooth=30)
        for k in (-1, 1):
            part(box(0.05, 0.03, 0.34), H, 'steel', place(x + k * 0.34, 0.975, s * 0.95), bevel=0)
            bolt(H, x + k * 0.34, 1.0, s * 1.3, r=0.016, h=0.06)
        part(box(0.02, 0.28, 0.42), H, 'rubber', place(x - 0.553, 0.69, s * 1.3, 0, 0, -0.2), bevel=0.005)
        part(box(0.03, 0.03, 0.44), H, 'steel', place(x - 0.525, 0.815, s * 1.3, 0, 0, -0.2), bevel=0)


mirror_z(running_gear)


def flank(s):
    # an armour panel bolted on between the rear wheels: the vehicle's marking goes on it
    part(box(1.0, 0.38, 0.06), H, 'paint', place(-0.8, 1.08, s * 0.862), bevel=0.012)
    for bx in (-0.44, 0, 0.44):
        for by in (-0.15, 0.15):
            bolt(H, -0.8 + bx, 1.08 + by, s * 0.895, 'z', r=0.018, h=0.014)
    # a locker slung under it
    part(box(0.46, 0.2, 0.2), H, 'paint', place(-0.8, 0.77, s * 0.86), bevel=0.02)
    part(box(0.48, 0.02, 0.22), H, 'paint', place(-0.8, 0.875, s * 0.865), bevel=0.006)
    for bx in (-0.14, 0.14):
        part(box(0.04, 0.07, 0.015), H, 'steel', place(-0.8 + bx, 0.84, s * 0.967), bevel=0)
    # rivets along the top of the side
    for i in range(12):
        x = -2.1 + i * 0.27
        if not -1.35 < x < -0.25:
            bolt(H, x, 1.265, s * 0.832, 'z', r=0.015, h=0.014)
    # the cage: a grab rail along the roof edge, running down the bonnet to the nose
    part(tube([(-1.36, 1.42, s * 0.745), (-1.22, 1.42, s * 0.8), (1.05, 1.42, s * 0.8), (2.08, 1.135, s * 0.72)], 0.022), H, 'steel', bevel=0)
    for x in (-0.85, -0.1, 0.65, 1.05):
        bar((x, 1.31, s * 0.8), (x, 1.42, s * 0.8), 0.016, H, 'steel', 6)
    part(cyl(0.035, 0.035, 0.02, 'y', 8), H, 'steel', frame(slope_at(0.864, 0.01, s * 0.72), FWD, NRM), bevel=0)
    # wing mirror on a stalk
    part(tube([(1.18, 1.29, s * 0.8), (1.22, 1.4, s * 0.93), (1.22, 1.43, s * 0.98)], 0.012), H, 'steel', bevel=0)
    part(box(0.025, 0.1, 0.15), H, 'steel', place(1.22, 1.43, s * 1.02, 0, s * 0.25, 0), bevel=0.008)
    part(box(0.006, 0.08, 0.13), H, 'bright', place(1.206, 1.43, s * 1.016, 0, s * 0.25, 0), bevel=0)
    # headlight in a bucket let into the nose, behind a wire guard, and a hooded marker light beside it
    lx, ly, lz = 2.2, 1.02, s * 0.5
    part(lathe([(-0.1, 0.07), (-0.04, 0.115), (0.1, 0.125), (0.1, 0.105), (0.085, 0.105)], 18), H, 'steel', place(lx, ly, lz), bevel=0)
    part(cyl(0.105, 0.105, 0.02, 'x', 18), H, 'lamp', place(lx + 0.088, ly, lz), bevel=0)
    part(torus(0.118, 0.011, 'x', 18, 6), H, 'bright', place(lx + 0.1, ly, lz), bevel=0)
    part(tube([(lx + 0.06, ly - 0.14, lz), (lx + 0.16, ly - 0.12, lz), (lx + 0.18, ly, lz), (lx + 0.16, ly + 0.12, lz), (lx + 0.06, ly + 0.14, lz)], 0.009), H, 'steel', bevel=0)
    part(tube([(lx + 0.06, ly, lz - 0.14), (lx + 0.16, ly, lz - 0.12), (lx + 0.18, ly, lz), (lx + 0.16, ly, lz + 0.12), (lx + 0.06, ly, lz + 0.14)], 0.009), H, 'steel', bevel=0)
    part(cyl(0.04, 0.04, 0.09, 'x', 10), H, 'steel', place(2.3, 1.0, s * 0.72), bevel=0.006)
    part(cyl(0.028, 0.028, 0.01, 'x', 10), H, 'lamp', place(2.347, 1.0, s * 0.72), bevel=0)
    part(box(0.07, 0.012, 0.1), H, 'steel', place(2.33, 1.045, s * 0.72), bevel=0)
    # front: chassis horn carrying the bumper, and a shackle on it
    part(box(0.6, 0.1, 0.1), H, 'steel', place(2.28, 0.72, s * 0.5), bevel=0)
    part(box(0.1, 0.13, 0.06), H, 'steel', place(2.67, 0.72, s * 0.64), bevel=0.012)
    part(torus(0.07, 0.022, 'z', 14, 6), H, 'steel', place(2.745, 0.69, s * 0.64), bevel=0)
    bolt(H, 2.69, 0.74, s * 0.675, 'z', r=0.022)
    bar((2.63, 0.8, s * 0.28), (2.66, 1.25, s * 0.28), 0.024, H, 'steel')
    # rear: tail pipe through the plate, twin tail lights, a bumperette and the brace of the roll hoop
    bar((-2.2, 1.2, s * 0.68), (-2.46, 1.2, s * 0.68), 0.05, H, 'steel', 12)
    part(cyl(0.08, 0.08, 0.02, 'x', 12), H, 'steel', place(-2.262, 1.2, s * 0.68), bevel=0)
    part(torus(0.05, 0.008, 'x', 12, 4), H, 'steel', place(-2.455, 1.2, s * 0.68), bevel=0)
    part(cyl(0.04, 0.04, 0.01, 'x', 12), H, 'rubber', place(-2.461, 1.2, s * 0.68), bevel=0)
    part(box(0.04, 0.1, 0.17), H, 'steel', place(-2.265, 1.02, s * 0.71), bevel=0.008)
    for dz in (-0.04, 0.04):
        part(cyl(0.03, 0.03, 0.02, 'x', 10), H, 'red', place(-2.29, 1.02, s * 0.71 + dz), bevel=0)
    part(box(0.08, 0.14, 0.26), H, 'steel', place(-2.3, 0.72, s * 0.7), bevel=0.015)
    part(box(0.16, 0.1, 0.1), H, 'steel', place(-2.25, 0.62, s * 0.5), bevel=0)
    bar((-1.36, 1.56, s * 0.5), (-2.1, 1.325, s * 0.5), 0.026, H, 'steel')
    part(cyl(0.05, 0.05, 0.016, 'y', 8), H, 'steel', place(-2.1, 1.327, s * 0.5), bevel=0)
    part(box(0.12, 0.016, 0.12), H, 'steel', place(-1.36, 1.327, s * 0.74), bevel=0.004)
    for bx, bz in ((-0.04, -0.04), (0.04, 0.04)):
        bolt(H, -1.36 + bx, 1.34, s * 0.74 + bz, r=0.012, h=0.012)


mirror_z(flank)

# a low roll hoop behind the turret, under the sweep of the barrel
part(tube([(-1.36, 1.32, 0.74), (-1.36, 1.5, 0.71), (-1.36, 1.6, 0.56), (-1.36, 1.6, -0.56), (-1.36, 1.5, -0.71), (-1.36, 1.32, -0.74)], 0.038), H, 'steel', bevel=0)

# left side, between the front wheels: two fuel cans in a rack
part(box(0.72, 0.025, 0.24), H, 'steel', place(0.8, 0.745, 0.94), bevel=0.006)
for x in (0.5, 1.1):
    part(prism([(0, 0.6), (0.03, 0.6), (0.03, 0.76), (0, 0.76)], 0.03), H, 'steel', place(x - 0.015, 0, 0.9, 0, 0, 0), bevel=0)
    part(box(0.025, 0.3, 0.025), H, 'steel', place(x - 0.14 * (1 if x < 0.8 else -1), 0.9, 1.05), bevel=0)
for x in (0.635, 0.965):
    jerry(H, place(x, 0.758, 0.955))
part(box(0.7, 0.05, 0.012), H, 'canvas', place(0.8, 1.0, 1.048), bevel=0)
part(box(0.05, 0.07, 0.02), H, 'steel', place(0.8, 1.0, 1.052), bevel=0.004)
# right side, the same place: a locker door over a step
part(box(0.6, 0.28, 0.016), H, 'paint', place(0.78, 1.115, -0.836), bevel=0.006)
for x in (0.6, 0.96):
    part(cyl(0.014, 0.014, 0.1, 'x', 8), H, 'steel', place(x, 0.972, -0.846), bevel=0)
part(tube([(0.7, 1.2, -0.844), (0.7, 1.2, -0.875), (0.86, 1.2, -0.875), (0.86, 1.2, -0.844)], 0.009), H, 'steel', bevel=0)
part(box(0.6, 0.025, 0.24), H, 'steel', place(0.8, 0.72, -0.9), bevel=0.006)
for i in range(6):
    part(box(0.02, 0.012, 0.22), H, 'steel', place(0.55 + i * 0.1, 0.738, -0.9), bevel=0)
for x in (0.56, 1.04):
    bar((x, 0.71, -0.76), (x, 0.71, -1.0), 0.016, H, 'steel', 6)

# rear deck: aerial base and a fire extinguisher on the left, a tool box on the right
part(box(0.18, 0.02, 0.18), H, 'steel', place(-2.0, 1.328, 0.7), bevel=0.005)
for bx in (-0.06, 0.06):
    for bz in (-0.06, 0.06):
        bolt(H, -2.0 + bx, 1.342, 0.7 + bz, r=0.012, h=0.012)
part(cyl(0.055, 0.055, 0.32, 'x', 12), H, 'red', place(-1.66, 1.4, 0.69), bevel=0.012)
part(cyl(0.022, 0.03, 0.06, 'x', 8), H, 'steel', place(-1.47, 1.4, 0.69), bevel=0)
part(box(0.03, 0.05, 0.03), H, 'steel', place(-1.47, 1.44, 0.69), bevel=0)
for x in (-1.76, -1.56):
    part(torus(0.058, 0.008, 'x', 12, 4), H, 'steel', place(x, 1.4, 0.69), bevel=0)
    part(box(0.03, 0.03, 0.14), H, 'steel', place(x, 1.335, 0.69), bevel=0)
part(box(0.56, 0.14, 0.2), H, 'paint', place(-1.78, 1.39, -0.68), bevel=0.015)
part(box(0.58, 0.02, 0.22), H, 'paint', place(-1.78, 1.468, -0.68), bevel=0.006)
for x in (-1.94, -1.62):
    part(box(0.04, 0.06, 0.015), H, 'steel', place(x, 1.44, -0.787), bevel=0)
part(tube([(-1.86, 1.48, -0.68), (-1.86, 1.505, -0.68), (-1.7, 1.505, -0.68), (-1.7, 1.48, -0.68)], 0.008), H, 'steel', bevel=0)

# tail: the spare wheel on a carrier, and a towing pintle under it
SX, SY = -2.47, 1.1
part(box(0.1, 0.5, 0.5), H, 'steel', place(-2.28, SY, 0), bevel=0.02)
part(lathe([(-0.17, 0.3), (-0.18, 0.42), (-0.15, 0.485), (-0.09, 0.5), (0.09, 0.5), (0.15, 0.485), (0.18, 0.42), (0.17, 0.3)], 24, False, False), H, 'rubber', place(SX, SY, 0), bevel=0, smooth=60)
for i in range(16):
    a = i / 16 * 2 * PI
    part(box(0.36, 0.06, 0.1), H, 'rubber', place(SX, SY + math.cos(a) * 0.513, math.sin(a) * 0.513, a, 0, 0), bevel=0)
part(cyl(0.305, 0.305, 0.33, 'x', 20), H, 'steel', place(SX, SY, 0), bevel=0.008)
part(cyl(0.25, 0.17, 0.05, 'x', 16), H, 'paint', place(SX - 0.185, SY, 0), bevel=0.008)
part(cyl(0.1, 0.08, 0.06, 'x', 10), H, 'bright', place(SX - 0.23, SY, 0), bevel=0)
for i in range(8):
    a = i / 8 * 2 * PI
    bolt(H, SX - 0.22, SY + math.cos(a) * 0.18, math.sin(a) * 0.18, 'x', r=0.026, h=0.04)
part(box(0.02, 0.05, 1.0), H, 'canvas', place(SX - 0.19, SY, 0, PI / 4, 0, 0), bevel=0)
part(box(0.18, 0.1, 0.12), H, 'steel', place(-2.3, 0.56, 0), bevel=0.012)
part(cyl(0.03, 0.03, 0.12, 'y', 8), H, 'steel', place(-2.42, 0.52, 0), bevel=0)
part(torus(0.045, 0.014, 'y', 10, 6), H, 'steel', place(-2.42, 0.47, 0), bevel=0)

# front: bumper with a roller fairlead, the winch behind it, and a bull bar over the lot
part(cut(box(0.08, 0.18, 1.8), box(0.3, 0.07, 0.26)), H, 'steel', place(2.6, 0.72, 0), bevel=0.015)
for y in (0.675, 0.765):
    part(cyl(0.018, 0.018, 0.27, 'z', 8), H, 'bright', place(2.6, y, 0), bevel=0)
for z in (-0.125, 0.125):
    part(cyl(0.018, 0.018, 0.11, 'y', 8), H, 'bright', place(2.635, 0.72, z), bevel=0)
part(box(0.2, 0.025, 0.86), H, 'steel', place(2.46, 0.782, 0), bevel=0.006)
part(cyl(0.06, 0.06, 0.36, 'z', 12), H, 'bright', place(2.46, 0.875, 0), bevel=0)
for i in range(5):
    part(torus(0.066, 0.016, 'z', 12, 4), H, 'steel', place(2.46, 0.875, -0.13 + i * 0.065), bevel=0)
for z in (-0.18, 0.18):
    part(cyl(0.105, 0.105, 0.016, 'z', 14), H, 'steel', place(2.46, 0.875, z), bevel=0)
part(cyl(0.08, 0.08, 0.2, 'z', 14), H, 'paint', place(2.46, 0.875, -0.3), bevel=0.012)
part(box(0.16, 0.17, 0.12), H, 'paint', place(2.46, 0.88, 0.26), bevel=0.02)
for dx, dy in ((0.06, 0.065), (-0.06, 0.065), (0.06, -0.065), (-0.06, -0.065)):
    bolt(H, 2.46 + dx, 0.88 + dy, 0.325, 'z', r=0.012, h=0.012)
part(tube([(2.5, 0.83, 0), (2.6, 0.72, 0), (2.7, 0.71, 0)], 0.011), H, 'steel', bevel=0)
part(box(0.05, 0.035, 0.03), H, 'steel', place(2.71, 0.705, 0), bevel=0.006)
part(torus(0.035, 0.012, 'z', 12, 6, 1.5 * PI), H, 'steel', place(2.745, 0.665, 0), bevel=0)
part(box(0.01, 0.09, 0.025), H, 'red', place(2.715, 0.655, 0.03), bevel=0)
part(tube([(2.62, 0.8, -0.76), (2.66, 1.18, -0.72), (2.66, 1.25, -0.62), (2.66, 1.25, 0.62), (2.66, 1.18, 0.72), (2.62, 0.8, 0.76)], 0.03), H, 'steel', bevel=0)
part(box(0.012, 0.13, 0.36), H, 'paint', place(2.67, 1.02, 0), bevel=0.004)
for z in (-0.15, 0.15):
    bolt(H, 2.68, 1.02, z, 'x', r=0.012, h=0.012)

# ---------------------------------------------------------------- turret: an open ring mount behind a shield

part(cyl(0.68, 0.72, 0.14, 'y', 40), T, 'steel', place(0, 1.43, 0), bevel=0.01)
for i in range(12):
    a = i / 12 * 2 * PI
    bolt(T, math.cos(a) * 0.712, 1.4, math.sin(a) * 0.712, r=0.016, h=0.03, mat='steel')
# an open-topped collar the gunner stands in
part(moved(lathe([(1.5, 0.66), (1.66, 0.62), (1.66, 0.55), (1.54, 0.55), (1.54, 0.02)], 32), place(0, 0, 0, 0, 0, PI / 2)), T, 'paint', bevel=0.012)
for i in range(8):
    a = (i + 0.5) / 8 * 2 * PI
    bolt(T, math.cos(a) * 0.585, 1.665, math.sin(a) * 0.585, r=0.014, h=0.012)
# seat, and the traverse handwheel
part(cyl(0.03, 0.03, 0.1, 'y', 8), T, 'steel', place(-0.3, 1.58, 0), bevel=0)
part(box(0.28, 0.05, 0.3), T, 'canvas', place(-0.3, 1.64, 0), bevel=0.02)
part(box(0.05, 0.24, 0.3), T, 'canvas', place(-0.47, 1.76, 0, 0, 0, 0.15), bevel=0.02)
part(torus(0.075, 0.011, 'x', 12, 6), T, 'bright', place(0.32, 1.72, -0.36), bevel=0)
bar((0.2, 1.72, -0.36), (0.32, 1.72, -0.36), 0.012, T, 'steel', 6)
part(box(0.1, 0.1, 0.1), T, 'steel', place(0.16, 1.7, -0.3), bevel=0.012)

# the trunnion cheeks that carry the gun
for s in (-1, 1):
    cheek = cut(prism([(-0.22, 1.54), (0.4, 1.54), (0.42, 1.62), (0.1, 1.9), (-0.1, 1.9), (-0.22, 1.72)], 0.04), moved(cyl(0.055, 0.055, 0.2, 'z', 12), place(0.2, 1.65, 0)))
    part(cheek, T, 'paint', place(0, 0, s * 0.21), bevel=0.008)
    part(cyl(0.085, 0.085, 0.02, 'z', 14), T, 'steel', place(0, 1.8, s * 0.238), bevel=0.004)
    for x in (-0.14, 0.02, 0.3):
        bolt(T, x, 1.57, s * 0.234, 'z', r=0.014, h=0.012)

# the floor the shield stands on, and the shield: its upper plate leans back, and a slot lets the gun rise
part(plan([(0.97, 0.76), (0.6, 0.97), (0.36, 0.97), (0.36, -0.97), (0.6, -0.97), (0.97, -0.76)], 0.04), T, 'paint', place(0, 1.5, 0), bevel=0.01)


def wall(outline):
    return stack([(outline, 1.52), (outline, 2.0), ([(x - 0.1, z) for x, z in outline], 2.26)])


for s in (-1, 1):
    part(wall([(0.4, s * 0.95), (0.6, s * 0.95), (0.95, s * 0.75), (0.9, s * 0.72), (0.58, s * 0.9), (0.4, s * 0.9)]), T, 'paint', bevel=0.012)
    front = wall([(0.95, s * 0.75), (0.95, s * 0.2), (0.9, s * 0.2), (0.9, s * 0.72)])
    part(cut(front, moved(box(0.3, 0.07, 0.22), place(0.92, 1.92, s * 0.45))), T, 'paint', bevel=0.012)
part(box(0.05, 0.12, 0.42), T, 'paint', place(0.925, 1.58, 0), bevel=0.012)


def shield_side(s):
    # vision slot: a block of glass behind a bolted frame
    part(box(0.02, 0.085, 0.24), T, 'glass', place(0.915, 1.92, s * 0.45), bevel=0)
    part(cut(box(0.016, 0.14, 0.3), box(0.1, 0.07, 0.22)), T, 'paint', place(0.957, 1.92, s * 0.45), bevel=0.004)
    for dz in (-0.13, 0.13):
        for dy in (-0.05, 0.05):
            bolt(T, 0.966, 1.92 + dy, s * 0.45 + dz, 'x', r=0.01, h=0.01)
    # stiffening rib beside the slot for the gun, rivets along the foot and on the wing
    part(box(0.02, 0.36, 0.04), T, 'paint', place(0.958, 1.8, s * 0.24), bevel=0.005)
    for z in (0.3, 0.5, 0.68):
        bolt(T, 0.955, 1.58, s * z, 'x', r=0.016, h=0.014)
    u, n = Vector((-0.35, 0, s * 0.2)).normalized(), Vector((0.2, 0, s * 0.35)).normalized()
    for y in (1.6, 1.94):
        for k in (-0.13, 0, 0.13):
            part(cyl(0.016, 0.016, 0.014, 'y', 6), T, 'bright', frame(Vector((0.775, y, s * 0.85)) + u * k + n * 0.004, u, n), bevel=0)
    # a stay from the shield down to the floor
    bar((0.87, 2.05, s * 0.55), (0.42, 1.54, s * 0.55), 0.018, T, 'steel')
    part(box(0.06, 0.05, 0.06), T, 'steel', place(0.88, 2.05, s * 0.55), bevel=0.008)
    # launcher: three tubes in a pod on an arm, each with a red nose showing
    part(box(0.14, 0.36, 0.1), T, 'paint', place(-0.1, 1.66, s * 0.68), bevel=0.015)
    part(box(0.2, 0.05, 0.36), T, 'steel', place(-0.1, 1.815, s * 0.8), bevel=0.01)
    part(prism([(-0.06, 1.6), (0.06, 1.6), (0.06, 1.79), (-0.06, 1.79)], 0.02), T, 'steel', place(-0.1, 0, s * 0.74, 0, 0, 0), bevel=0)
    part(box(0.5, 0.22, 0.4), T, 'paint', place(-0.1, 1.95, s * 0.95), bevel=0.03, segs=3)
    part(box(0.3, 0.012, 0.3), T, 'paint', place(-0.1, 2.064, s * 0.95), bevel=0.004)
    for bx in (-0.2, 0.2):
        for bz in (-0.15, 0.15):
            bolt(T, -0.1 + bx, 2.066, s * 0.95 + bz, r=0.014, h=0.012)
    part(torus(0.04, 0.01, 'z', 10, 6, PI), T, 'steel', place(-0.1, 2.07, s * 0.95), bevel=0)
    for i in (-1, 0, 1):
        z = s * 0.95 + i * 0.118
        part(lathe([(-0.37, 0.052), (-0.37, 0.068), (0.37, 0.068), (0.37, 0.052), (0.3, 0.052)], 12), T, 'steel', place(-0.1, 1.95, z), bevel=0)
        part(lathe([(0.2, 0.05), (0.27, 0.047), (0.31, 0.03), (0.325, 0.008)], 10), T, 'red', place(-0.1, 1.95, z), bevel=0)
        part(cyl(0.045, 0.045, 0.01, 'x', 10), T, 'rubber', place(-0.474, 1.95, z), bevel=0)
    part(tube([(-0.3, 1.9, s * 0.75), (-0.33, 1.72, s * 0.7), (-0.33, 1.63, s * 0.57)], 0.012), T, 'rubber', bevel=0)
    # the gunner's cage: a rail from the shield back over the mount and down to the basket
    part(tube([(0.36, 2.24, s * 0.925), (-0.42, 2.38, s * 0.6), (-0.82, 2.38, s * 0.6), (-1.0, 1.9, s * 0.48), (-1.0, 1.57, s * 0.45)], 0.03), T, 'steel', bevel=0)
    part(box(0.08, 0.02, 0.08), T, 'steel', place(-1.0, 1.578, s * 0.45), bevel=0.004)
    bar((-1.05, 1.56, s * 0.46), (-1.05, 1.78, s * 0.46), 0.014, T, 'steel', 6)


mirror_z(shield_side)

for x in (-0.42, -0.82):
    bar((x, 2.38, -0.6), (x, 2.38, 0.6), 0.028, T, 'steel')
# a searchlight on the cage, and the sensor head on a short mast
part(box(0.04, 0.08, 0.04), T, 'steel', place(-0.42, 2.43, -0.36), bevel=0.006)
part(lathe([(-0.09, 0.04), (-0.06, 0.075), (0.07, 0.085), (0.07, 0.07), (0.055, 0.07)], 14), T, 'steel', place(-0.36, 2.5, -0.36), bevel=0)
part(cyl(0.07, 0.07, 0.015, 'x', 14), T, 'lamp', place(-0.3, 2.5, -0.36), bevel=0)
bar((-0.82, 2.38, 0.6), (-0.82, 2.58, 0.6), 0.018, T, 'steel')
part(box(0.12, 0.07, 0.12), T, 'steel', place(-0.82, 2.6, 0.6), bevel=0.012)
part(ball(0.07, 14, 8), T, 'glass', place(-0.82, 2.69, 0.6), bevel=0, smooth=80)
part(torus(0.072, 0.012, 'y', 14, 6), T, 'steel', place(-0.82, 2.665, 0.6), bevel=0)
part(box(0.02, 0.1, 0.02), T, 'steel', place(-0.82, 2.69, 0.685), bevel=0)
part(box(0.02, 0.1, 0.02), T, 'steel', place(-0.82, 2.69, 0.515), bevel=0)

# a basket hung on the back of the collar: a pack and two ammunition boxes
part(box(0.42, 0.025, 0.96), T, 'steel', place(-0.86, 1.555, 0), bevel=0.006)
part(tube([(-0.62, 1.78, 0.5), (-1.05, 1.78, 0.46), (-1.05, 1.78, -0.46), (-0.62, 1.78, -0.5)], 0.016), T, 'steel', bevel=0)
part(tube([(-0.64, 1.67, 0.5), (-1.05, 1.67, 0.46), (-1.05, 1.67, -0.46), (-0.64, 1.67, -0.5)], 0.01), T, 'steel', bevel=0)
for z in (-0.16, 0.16):
    bar((-1.05, 1.56, z), (-1.05, 1.78, z), 0.012, T, 'steel', 6)
part(box(0.28, 0.24, 0.34), T, 'canvas', place(-0.87, 1.69, 0.24), bevel=0.045, segs=3)
part(box(0.29, 0.1, 0.36), T, 'canvas', place(-0.87, 1.77, 0.24), bevel=0.03)
for z in (0.15, 0.33):
    part(box(0.3, 0.26, 0.03), T, 'rubber', place(-0.87, 1.695, z), bevel=0.004)
for z in (-0.11, -0.3):
    part(box(0.3, 0.19, 0.15), T, 'green', place(-0.87, 1.665, z), bevel=0.012)
    part(box(0.31, 0.02, 0.16), T, 'green', place(-0.87, 1.765, z), bevel=0.004)
    part(tube([(-0.93, 1.775, z), (-0.93, 1.8, z), (-0.81, 1.8, z), (-0.81, 1.775, z)], 0.007), T, 'steel', bevel=0)
    part(box(0.03, 0.06, 0.012), T, 'steel', place(-1.022, 1.73, z), bevel=0)

# ---------------------------------------------------------------- gun (about its own pivot)

part(cyl(0.05, 0.05, 0.5, 'z', 14), G, 'steel', bevel=0.006)
for s in (-1, 1):
    part(cyl(0.06, 0.06, 0.02, 'z', 6), G, 'bright', place(0, 0, s * 0.258), bevel=0)
    # spade grips
    bar((0.13, 0, s * 0.07), (-0.12, 0, s * 0.07), 0.015, G, 'steel', 6)
    part(cyl(0.025, 0.025, 0.12, 'y', 8), G, 'canvas', place(-0.13, 0, s * 0.07), bevel=0.006)
# receiver with its top cover, cocking handle and a belt fed from a box on the left
part(box(0.76, 0.2, 0.24), G, 'steel', place(0.5, 0, 0), bevel=0.02)
part(box(0.44, 0.03, 0.2), G, 'paint', place(0.5, 0.112, 0), bevel=0.008)
part(box(0.05, 0.02, 0.21), G, 'steel', place(0.3, 0.115, 0), bevel=0)
part(cyl(0.015, 0.015, 0.08, 'z', 6), G, 'bright', place(0.42, 0.03, -0.15), bevel=0)
part(box(0.3, 0.2, 0.18), G, 'green', place(0.46, 0.0, 0.37), bevel=0.02)
part(box(0.31, 0.02, 0.19), G, 'green', place(0.46, 0.105, 0.37), bevel=0.005)
part(tube([(0.4, 0.115, 0.37), (0.4, 0.14, 0.37), (0.52, 0.14, 0.37), (0.52, 0.115, 0.37)], 0.007), G, 'steel', bevel=0)
part(box(0.1, 0.03, 0.2), G, 'bright', place(0.6, 0.1, 0.21), bevel=0.006)
part(box(0.24, 0.05, 0.04), G, 'steel', place(0.46, -0.06, 0.26), bevel=0.006)
# an inner shield bent about the pivot: it closes the slot in the big one however the gun is laid
part(prism(arc(0, 0, 0.845, 0.875, -12, 29, 8), 0.46), G, 'paint', bevel=0.006)
# cradle ahead of the shield, a recoil buffer under the barrel
part(box(0.3, 0.28, 0.32), G, 'paint', place(1.1, 0, 0), bevel=0.04, segs=3)
for y in (-0.09, 0.09):
    for z in (-0.11, 0.11):
        bolt(G, 1.256, y, z, 'x', r=0.016, h=0.014)
part(cyl(0.035, 0.035, 0.42, 'x', 10), G, 'steel', place(1.44, -0.15, 0), bevel=0.006)
part(cyl(0.02, 0.02, 0.2, 'x', 8), G, 'bright', place(1.72, -0.15, 0), bevel=0)
part(box(0.04, 0.09, 0.05), G, 'steel', place(1.82, -0.1, 0), bevel=0.006)
# the barrel in its perforated jacket: the dark tube inside shows through the holes
holes = []
for i in range(7):
    for k in range(3):
        holes.append(moved(cyl(0.03, 0.03, 0.3, 'y', 6), place(1.37 + i * 0.14, 0, 0, k * PI / 3 + (i % 2) * PI / 6, 0, 0)))
part(cut(lathe([(1.25, 0.08), (1.25, 0.1), (2.3, 0.1), (2.3, 0.08), (1.25, 0.08)], 18, False, False), *holes), G, 'steel', bevel=0, smooth=50)
part(cyl(0.06, 0.06, 1.08, 'x', 12), G, 'rubber', place(1.78, 0, 0), bevel=0)
for x in (1.265, 2.29):
    part(lathe([(-0.02, 0.06), (-0.02, 0.108), (0.02, 0.108), (0.02, 0.06)], 24), G, 'steel', place(x, 0, 0), bevel=0)
barrel = lathe([(2.28, 0.066), (2.34, 0.066), (2.36, 0.072), (2.4, 0.064), (3.0, 0.056), (3.0, 0.086), (3.02, 0.098), (3.18, 0.098), (3.2, 0.088), (3.2, 0.05), (3.0, 0.05)], 20)
part(cut(barrel, *[moved(box(0.035, 0.07, 0.4), place(x, 0, 0)) for x in (3.07, 3.13)]), G, 'steel', bevel=0, smooth=50)
part(cyl(0.05, 0.05, 0.01, 'x', 16), G, 'rubber', place(3.005, 0, 0), bevel=0)
part(box(0.02, 0.04, 0.012), G, 'steel', place(2.95, 0.07, 0), bevel=0)
# the sight: a telescope on two rings over the receiver
part(lathe([(0.28, 0.03), (0.3, 0.04), (0.4, 0.04), (0.42, 0.03), (0.9, 0.03), (0.93, 0.045), (1.08, 0.05), (1.08, 0.04), (1.06, 0.04)], 14), G, 'steel', place(0, 0.2, 0), bevel=0)
part(cyl(0.04, 0.04, 0.01, 'x', 14), G, 'glass', place(1.062, 0.2, 0), bevel=0)
part(cyl(0.03, 0.03, 0.01, 'x', 14), G, 'glass', place(0.278, 0.2, 0), bevel=0)
for x in (0.36, 0.7):
    part(box(0.04, 0.09, 0.06), G, 'steel', place(x, 0.16, 0), bevel=0.006)
part(cyl(0.016, 0.016, 0.03, 'y', 8), G, 'bright', place(0.6, 0.24, 0), bevel=0)

# ---------------------------------------------------------------- out

shade = [moved(cyl(0.53, 0.53, 0.42, 'z', 20), place(x, 0.5, s * 1.3)) for x in AXLES for s in (-1, 1)] + [moved(box(16, 0.1, 12), place(0, -0.05, 0))]
finish(OUT, 'rover', occluders=shade, gun_at=(0.0, 1.8, 0.0))
