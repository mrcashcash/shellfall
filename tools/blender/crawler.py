"""
The Crawler: an eight-wheeled gun carrier with a tall, cleft turret and a long howitzer. Run with

    blender --background --python tools/blender/crawler.py -- public/models

The eight wheels are not here: they turn in the game, so the game builds them. Sizes follow `crawler()` in
src/client/scene/vehicles.ts so the two fit each other: wheels at x = -1.75, -0.6, 0.65, 1.8 and z = +-1.42 with a
radius of 0.56, turret ring at y = 1.8, gun pivot at y = 1.8, muzzle 3.2 ahead of the pivot.

The deck is kept low (y = 1.62) and the turret stands on a plinth, so the barrel clears the roof when it lies flat.
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa
from mathutils import Vector

_part = part


def part(*a, **k):
    # small fittings get a single chamfer: at their size a rounder corner is not seen, and it costs three times as much
    if 'segs' not in k and 0 < k.get('bevel', 0.012) < 0.015:
        k['segs'] = 1
    return _part(*a, **k)


OUT = os.path.abspath(sys.argv[sys.argv.index('--') + 1])
reset()
H, T, G = 'hull', 'turret', 'gun'
PI = math.pi
XS = (-1.75, -0.6, 0.65, 1.8)
DECK = 1.62


# ---------------------------------------------------------------- helpers of this vehicle

def bolts(group, points, axis='y', r=0.02, h=0.02, mat='bright', out=1):
    """Many bolt heads as one part: they need no rounding, and one part is quicker than a hundred.
    `out` is the way they face along their axis; the face against the plate is never seen and is left off."""
    i = 'xyz'.index(axis)
    heads = []
    for p in points:
        bm = cyl(r, r, h, axis, 6)
        bm.normal_update()
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal[i] * out < -0.5], context='FACES')
        heads.append(moved(bm, place(*p)))
    part(merged(*heads), group, mat, bevel=0)


def stack(rings):
    """Plan outlines (x, z) at rising heights, joined by plates into one solid."""
    bm = bmesh.new()
    vs = [[bm.verts.new((x, y, z)) for x, z in o] for y, o in rings]
    n = len(vs[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bm.faces.new(vs[0])
    bm.faces.new(vs[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def both(points):
    """One side of an outline, front to rear, and its mirror."""
    return points + [(x, -z) for x, z in reversed(points)]


def arc(r0, r1, a0, a1, width, steps=14):
    """A curved plate about the z axis, from angle a0 to a1."""
    outer = [(math.cos(a0 + (a1 - a0) * i / steps) * r1, math.sin(a0 + (a1 - a0) * i / steps) * r1) for i in range(steps + 1)]
    inner = [(math.cos(a0 + (a1 - a0) * i / steps) * r0, math.sin(a0 + (a1 - a0) * i / steps) * r0) for i in range(steps + 1)]
    return prism(outer + inner[::-1], width)


def handle(group, a, b, rise, r=0.009, mat='steel'):
    """A grab handle between two points, standing off along `rise`."""
    a, b, rise = Vector(a), Vector(b), Vector(rise)
    part(tube([a[:], (a + rise)[:], (b + rise)[:], b[:]], r), group, mat, bevel=0)


def jerrycan(group, x, y, z, ry=0.0):
    m = place(x, y, z, 0, ry, 0)
    part(box(0.2, 0.4, 0.32), group, 'green', m @ place(0, 0.2, 0), bevel=0.035)
    part(box(0.205, 0.012, 0.24), group, 'green', m @ place(0, 0.24, 0), bevel=0)
    part(cyl(0.032, 0.032, 0.05, 'y', 8), group, 'steel', m @ place(0, 0.42, 0.09), bevel=0)
    part(tube([(0, 0.4, -0.1), (0, 0.445, -0.08), (0, 0.445, 0.02), (0, 0.4, 0.04)], 0.012), group, 'green', m, bevel=0)


def bin_(group, x, y, z, length, h, d, s):
    """A stowage bin on a fender: lid, hinges on the inner edge, latches and a handle outside."""
    part(box(length, h, d), group, 'paint', place(x, y + h / 2, z), bevel=0.018)
    part(box(length + 0.03, 0.025, d + 0.03), group, 'paint', place(x, y + h + 0.012, z), bevel=0.008)
    out = z + s * (d / 2 + 0.012)
    for k in (-0.32, 0.32):
        part(box(0.05, 0.085, 0.02), group, 'steel', place(x + k * length, y + h - 0.03, out), bevel=0.004)
        part(cyl(0.014, 0.014, 0.09, 'x', 6), group, 'steel', place(x + k * length, y + h + 0.03, z - s * (d / 2 + 0.01)), bevel=0)
    handle(group, (x - 0.09, y + h * 0.45, out - s * 0.012), (x + 0.09, y + h * 0.45, out - s * 0.012), (0, 0, s * 0.035))
    # a pressed rib along the face keeps the plate from drumming
    part(box(length * 0.82, 0.03, 0.02), group, 'paint', place(x, y + h * 0.2, out - s * 0.008), bevel=0.008)


# ---------------------------------------------------------------- hull

LEAN = 0.26  # the superstructure's sides lean in as they rise


def wall(y):
    """Half the width of the superstructure at a height."""
    return 1.22 * (1 - LEAN * (y - 1.3))


def leaned(bm):
    for v in bm.verts:
        v.co.z *= 1 - LEAN * (v.co.y - 1.3)
    return bm


WALL_TILT = math.atan(LEAN * 1.22)


def on_wall(x, y, s, lift=0.0):
    """A placement flat against a side wall, its z pointing through the plate."""
    return place(x, y + math.sin(WALL_TILT) * lift, s * (wall(y) + math.cos(WALL_TILT) * lift), -s * WALL_TILT)


# the windscreen slope, from the top of the nose up to the roof
SU, SN = Vector((-0.34, 0.40, 0.0)).normalized(), Vector((0.40, 0.34, 0.0)).normalized()


def on_screen(t, lift, z):
    return frame((2.74 - 0.34 * t + SN.x * lift, 1.22 + 0.40 * t + SN.y * lift, z), SU, SN)


# lower hull: a narrow tub between the wheels, so the suspension is seen working
part(prism([(-2.4, 0.8), (-2.15, 0.5), (1.95, 0.5), (2.6, 0.92), (2.6, 1.26), (-2.4, 1.26)], 1.72), H, 'paint', bevel=0.03, segs=3)
# superstructure, reaching out to the fenders, with a chin ahead of the front wheels
body = leaned(prism([(-2.45, 1.24), (2.44, 1.24), (2.5, 0.98), (2.74, 0.98), (2.74, 1.22), (2.4, DECK), (-2.3, DECK), (-2.45, 1.5)], 2.44))
holes = [moved(box(0.84, 0.16, 0.66), place(-1.75, DECK, s * 0.52)) for s in (-1, 1)]
part(cut(body, *holes), H, 'paint', bevel=0.028, segs=3)
# the plinth the turret turns on
part(cyl(1.06, 1.08, 0.14, 'y', 56), H, 'paint', place(0, DECK + 0.07, 0), bevel=0.02)
part(torus(1.085, 0.012, 'y', 56, 4), H, 'paint', place(0, DECK + 0.004, 0), bevel=0)
bolts(H, [(math.cos(i / 28 * 2 * PI) * 1.005, DECK + 0.145, math.sin(i / 28 * 2 * PI) * 1.005) for i in range(28)], 'y', 0.02, 0.02)

# ---- cab front: two panes in armoured frames, wipers, a visor above
for s in (-1, 1):
    z = s * 0.52
    part(box(0.32, 0.016, 0.82), H, 'glass', on_screen(0.5, 0.008, z), bevel=0)
    part(cut(box(0.44, 0.04, 0.94), box(0.31, 0.2, 0.81)), H, 'paint', on_screen(0.5, 0.02, z), bevel=0.01)
    bolts(H, [(on_screen(0.5 + a * 0.36, 0.044, z + b * 0.43)).translation[:] for a in (-1, 1) for b in (-1, -0.33, 0.33, 1)], 'y', 0.014, 0.016)
    # wiper: arm and blade
    p0, p1 = on_screen(0.12, 0.05, z - s * 0.3).translation, on_screen(0.62, 0.03, z + s * 0.04).translation
    part(tube([p0[:], p1[:]], 0.008, 4), H, 'steel', bevel=0)
    part(box(0.26, 0.012, 0.014), H, 'rubber', on_screen(0.52, 0.022, z + s * 0.05), bevel=0)
    part(cyl(0.022, 0.022, 0.03, 'y', 8), H, 'steel', on_screen(0.12, 0.045, z - s * 0.3), bevel=0)
    # the armoured visor, propped open
    part(box(0.26, 0.028, 0.92), H, 'paint', place(2.47, 1.665, z, 0, 0, -0.22), bevel=0.008)
    for k in (-0.4, 0.4):
        part(cyl(0.016, 0.016, 0.1, 'z', 6), H, 'steel', place(2.36, 1.655, z + k), bevel=0)
        part(tube([(2.56, 1.64, z + k), (2.6, 1.5, z + k)], 0.007, 4), H, 'steel', bevel=0)
    # side window of armoured glass in a bolted frame
    part(box(0.38, 0.18, 0.02), H, 'glass', on_wall(2.02, 1.46, s, 0.008), bevel=0)
    part(cut(box(0.48, 0.28, 0.035), box(0.37, 0.17, 0.2)), H, 'paint', on_wall(2.02, 1.46, s, 0.017), bevel=0.008)
    bolts(H, [on_wall(2.02 + a * 0.21, 1.46 + b * 0.11, s, 0.036).translation[:] for a in (-1, 0, 1) for b in (-1, 1)], 'z', 0.013, 0.016, out=s)
part(box(0.3, 0.03, 0.05), H, 'paint', on_screen(0.5, 0.015, 0), bevel=0.008)

# ---- nose: headlights sunk in the chin, bumper, winch, tow points
for s in (-1, 1):
    lz = s * 0.92
    part(cyl(0.11, 0.125, 0.08, 'x', 18), H, 'steel', place(2.78, 1.1, lz), bevel=0.01)
    part(cyl(0.095, 0.095, 0.012, 'x', 18), H, 'lamp', place(2.822, 1.1, lz), bevel=0)
    part(tube([(2.75, 0.96, lz), (2.87, 0.98, lz), (2.89, 1.1, lz), (2.87, 1.22, lz), (2.75, 1.24, lz)], 0.009, 4), H, 'steel', bevel=0)
    part(tube([(2.75, 1.1, lz - 0.14), (2.87, 1.1, lz - 0.12), (2.89, 1.1, lz), (2.87, 1.1, lz + 0.12), (2.75, 1.1, lz + 0.14)], 0.009, 4), H, 'steel', bevel=0)
    # marker lamp beside it
    part(box(0.03, 0.07, 0.11), H, 'steel', place(2.75, 1.14, s * 1.17), bevel=0.006)
    part(box(0.012, 0.05, 0.09), H, 'lamp', place(2.77, 1.14, s * 1.17), bevel=0)
    # bumper brackets and tow shackles
    part(prism([(2.5, 0.84), (2.78, 0.78), (2.78, 0.94), (2.56, 0.96)], 0.07), H, 'steel', place(0, 0, s * 0.62), bevel=0.01)
    part(box(0.1, 0.13, 0.05), H, 'steel', place(3.0, 0.84, s * 0.95), bevel=0.012)
    part(torus(0.075, 0.024, 'z', 14, 8), H, 'steel', place(3.08, 0.8, s * 0.95), bevel=0)
    part(cyl(0.02, 0.02, 0.11, 'z', 8), H, 'bright', place(3.02, 0.84, s * 0.95), bevel=0)
part(box(0.2, 0.22, 2.6), H, 'steel', place(2.87, 0.85, 0), bevel=0.035, segs=3)
part(box(0.012, 0.13, 0.4), H, 'bright', place(2.975, 0.85, -0.55), bevel=0.003)
# the winch: a drum of wound cable between two cheeks, a motor, a roller fairlead and the hook
WX, WY = 2.89, 1.085
part(cyl(0.085, 0.085, 0.6, 'z', 16), H, 'steel', place(WX, WY, 0), bevel=0)
wound = [(-0.25 + i * 0.5 / 16, 0.118 if i % 2 else 0.108) for i in range(17)]
part(lathe(wound, 16), H, 'bright', place(WX, WY, 0, 0, PI / 2, 0), bevel=0, smooth=80)
for k in (-0.285, 0.285):
    part(prism([(-0.14, -0.13), (0.12, -0.13), (0.15, 0.0), (0.08, 0.14), (-0.14, 0.14)], 0.04), H, 'steel', place(WX, WY, k), bevel=0.01)
    bolts(H, [(WX + 0.08, WY - 0.08, k * 1.08), (WX - 0.08, WY - 0.08, k * 1.08), (WX, WY + 0.09, k * 1.08)], 'z', 0.014, 0.02, out=k)
part(cyl(0.075, 0.075, 0.2, 'z', 14), H, 'steel', place(WX - 0.02, WY, -0.41), bevel=0.012)
part(cyl(0.05, 0.05, 0.03, 'z', 10), H, 'paint', place(WX - 0.02, WY, -0.52), bevel=0)
part(cut(box(0.05, 0.16, 0.36), box(0.2, 0.07, 0.24)), H, 'steel', place(3.0, 0.86, 0), bevel=0.008)
for k in (-0.135, 0.135):
    part(cyl(0.018, 0.018, 0.1, 'y', 8), H, 'bright', place(3.0, 0.86, k), bevel=0)
part(tube([(WX + 0.1, WY - 0.05, 0.04), (3.0, 0.87, 0.02), (3.07, 0.8, 0.0)], 0.011, 4), H, 'bright', bevel=0)
part(torus(0.045, 0.016, 'z', 12, 6, PI * 1.5), H, 'steel', place(3.085, 0.745, 0, 0, 0, -0.4), bevel=0)
part(box(0.04, 0.05, 0.04), H, 'steel', place(3.075, 0.795, 0), bevel=0.006)

# ---- cab roof: two hatches with periscopes, lamps in pairs either side, the barrel's travel lock between them
for s in (-1, 1):
    hx, hz = 1.62, s * 0.56
    part(cyl(0.3, 0.3, 0.024, 'y', 22), H, 'steel', place(hx, DECK + 0.012, hz), bevel=0.006)
    part(cyl(0.255, 0.27, 0.04, 'y', 22), H, 'paint', place(hx, DECK + 0.042, hz), bevel=0.012)
    part(torus(0.06, 0.01, 'z', 12, 6, PI), H, 'steel', place(hx + 0.05, DECK + 0.06, hz), bevel=0)
    part(box(0.09, 0.04, 0.2), H, 'steel', place(hx - 0.29, DECK + 0.03, hz), bevel=0.008)
    part(cyl(0.016, 0.016, 0.24, 'z', 6), H, 'bright', place(hx - 0.29, DECK + 0.052, hz), bevel=0)
    for k in (-0.26, 0, 0.26):
        part(box(0.1, 0.07, 0.17), H, 'paint', place(2.03, DECK + 0.03, hz + k, 0, -k * 0.9, 0), bevel=0.01)
        part(box(0.02, 0.04, 0.13), H, 'glass', place(2.03 + 0.047 * math.cos(k * 0.9), DECK + 0.035, hz + k + 0.047 * math.sin(k * 0.9), 0, -k * 0.9, 0), bevel=0)
    # lamp bar
    part(box(0.07, 0.05, 0.5), H, 'steel', place(2.27, DECK + 0.025, s * 0.76), bevel=0.008)
    for lz in (0.62, 0.9):
        part(cyl(0.085, 0.07, 0.13, 'x', 16), H, 'steel', place(2.29, DECK + 0.115, s * lz), bevel=0.008)
        part(cyl(0.07, 0.07, 0.012, 'x', 16), H, 'lamp', place(2.358, DECK + 0.115, s * lz), bevel=0)
        part(torus(0.082, 0.01, 'x', 12, 4), H, 'steel', place(2.356, DECK + 0.115, s * lz), bevel=0)
        part(box(0.03, 0.05, 0.03), H, 'steel', place(2.28, DECK + 0.04, s * lz), bevel=0)
    # grab rail along the edge of the roof and a lifting eye at each corner
    handle(H, (1.3, DECK, s * 1.04), (2.1, DECK, s * 1.04), (0, 0.06, 0), 0.011)
    for x in (2.2, -2.18):
        part(torus(0.045, 0.014, 'x', 10, 4), H, 'steel', place(x, DECK + 0.03, s * 1.0), bevel=0)
    # wing mirror on a tubular arm
    part(tube([(2.16, 1.5, s * 1.18), (2.2, 1.62, s * 1.38), (2.26, 1.9, s * 1.5)], 0.013), H, 'steel', bevel=0)
    part(tube([(2.3, 1.42, s * 1.2), (2.26, 1.72, s * 1.5)], 0.009, 4), H, 'steel', bevel=0)
    part(box(0.035, 0.26, 0.16), H, 'steel', place(2.27, 1.93, s * 1.5), bevel=0.008)
    part(box(0.008, 0.23, 0.13), H, 'glass', place(2.248, 1.93, s * 1.5), bevel=0)
# travel lock, folded flat: a crutch on two legs
part(tube([(2.1, DECK + 0.02, -0.2), (1.78, DECK + 0.03, -0.14), (1.78, DECK + 0.03, 0.14), (2.1, DECK + 0.02, 0.2)], 0.018), H, 'steel', bevel=0)
part(torus(0.13, 0.022, 'y', 14, 6, PI), H, 'steel', place(1.76, DECK + 0.03, 0, 0, PI / 2, 0), bevel=0)
for k in (-0.2, 0.2):
    part(box(0.07, 0.035, 0.06), H, 'steel', place(2.1, DECK + 0.016, k), bevel=0.006)

# ---- engine deck: two sunken grilles, filler caps, the tow cable laid round them
for s in (-1, 1):
    gx, gz = -1.75, s * 0.52
    part(cut(box(0.98, 0.028, 0.8), box(0.84, 0.2, 0.66)), H, 'paint', place(gx, DECK + 0.012, gz), bevel=0.007)
    for i in range(9):
        part(box(0.026, 0.075, 0.65), H, 'steel', place(gx - 0.38 + i * 0.095, DECK - 0.045, gz, 0, 0, 0.6), bevel=0)
    part(box(0.84, 0.012, 0.02), H, 'steel', place(gx, DECK - 0.012, gz), bevel=0)
    bolts(H, [(gx + a * 0.45, DECK + 0.03, gz + b * 0.36) for a in (-1, 0, 1) for b in (-1, 1)], 'y', 0.018, 0.016)
    part(cyl(0.06, 0.065, 0.035, 'y', 12), H, 'steel', place(-1.2, DECK + 0.018, s * 0.86), bevel=0.006)
    part(box(0.1, 0.014, 0.02), H, 'steel', place(-1.2, DECK + 0.042, s * 0.86), bevel=0)
part(tube([(-1.3, DECK + 0.02, 1.0), (-2.22, DECK + 0.02, 1.0), (-2.26, DECK + 0.02, 0.96), (-2.26, DECK + 0.02, -0.96), (-2.22, DECK + 0.02, -1.0), (-1.3, DECK + 0.02, -1.0)], 0.02), H, 'steel', bevel=0)
for z in (-1.0, 1.0):
    part(torus(0.05, 0.018, 'y', 12, 6), H, 'steel', place(-1.25, DECK + 0.02, z), bevel=0)
    part(box(0.05, 0.03, 0.09), H, 'steel', place(-1.8, DECK + 0.03, z), bevel=0.005)
part(box(0.09, 0.03, 0.05), H, 'steel', place(-2.26, DECK + 0.03, 0), bevel=0.005)
part(box(0.02, 0.012, 1.3), H, 'steel', place(-1.22, DECK + 0.003, 0), bevel=0)

# ---- rear plate: the spare wheel on its carrier, frames for the two marker strips, pintle and hooks
SX, SY = -2.68, 1.2
part(cyl(0.56, 0.56, 0.38, 'x', 32), H, 'rubber', place(SX, SY, 0), bevel=0.05, segs=3)
lugs = [moved(box(0.4, 0.06, 0.1), place(SX, SY + math.sin(i / 16 * 2 * PI) * 0.575, math.cos(i / 16 * 2 * PI) * 0.575, -i / 16 * 2 * PI, 0, 0)) for i in range(16)]
part(merged(*lugs), H, 'rubber', bevel=0.012, segs=1)
part(lathe([(-0.2, 0.34), (-0.2, 0.31), (-0.15, 0.3), (-0.11, 0.17), (-0.13, 0.15), (-0.13, 0.0)], 24, close_start=False, close_end=False), H, 'steel', place(SX, SY, 0), bevel=0, smooth=50)
part(cyl(0.34, 0.34, 0.37, 'x', 24), H, 'steel', place(SX + 0.01, SY, 0), bevel=0)
part(cyl(0.07, 0.09, 0.06, 'x', 12), H, 'paint', place(SX - 0.15, SY, 0), bevel=0.008)
bolts(H, [(SX - 0.125, SY + math.sin(i / 8 * 2 * PI) * 0.125, math.cos(i / 8 * 2 * PI) * 0.125) for i in range(8)], 'x', 0.022, 0.03, out=-1)
for i in range(6):
    a = i / 6 * 2 * PI
    part(cyl(0.035, 0.035, 0.02, 'x', 10), H, 'rubber', place(SX - 0.128, SY + math.sin(a) * 0.235, math.cos(a) * 0.235), bevel=0)
part(box(0.08, 0.5, 0.5), H, 'steel', place(-2.46, SY + 0.05, 0), bevel=0.015)
for s in (-1, 1):
    # frame for the marker strip the game lights
    part(cut(box(0.03, 0.24, 0.52), box(0.2, 0.16, 0.44)), H, 'steel', place(-2.46, 1.38, s * 0.86), bevel=0.006)
    # tail lamps in a guarded housing at the end of each fender
    part(box(0.07, 0.13, 0.3), H, 'steel', place(-2.5, 1.35, s * 1.45), bevel=0.01)
    part(cyl(0.042, 0.042, 0.02, 'x', 12), H, 'red', place(-2.54, 1.35, s * 1.38), bevel=0)
    part(cyl(0.042, 0.042, 0.02, 'x', 12), H, 'lamp', place(-2.54, 1.35, s * 1.52), bevel=0)
    part(box(0.09, 0.015, 0.33), H, 'steel', place(-2.52, 1.425, s * 1.45), bevel=0)
    part(box(0.14, 0.13, 0.06), H, 'steel', place(-2.4, 0.74, s * 0.6), bevel=0.012)
    part(torus(0.075, 0.024, 'z', 14, 8), H, 'steel', place(-2.5, 0.7, s * 0.6), bevel=0)
part(box(0.22, 0.2, 0.26), H, 'steel', place(-2.38, 0.92, 0), bevel=0.02)
part(tube([(-2.46, 0.98, 0), (-2.58, 0.98, 0), (-2.6, 0.9, 0), (-2.56, 0.86, 0)], 0.028), H, 'steel', bevel=0)
part(cyl(0.022, 0.022, 0.16, 'y', 8), H, 'bright', place(-2.52, 0.93, 0), bevel=0)
part(box(0.012, 0.11, 0.36), H, 'bright', place(-2.405, 1.0, -0.5, 0, 0, 0), bevel=0.003)


def side(s):
    z = s * 1.44
    # the fender: a shelf over all four wheels with a rolled edge, turned down at both ends
    part(box(4.96, 0.05, 0.48), H, 'paint', place(-0.02, 1.245, z), bevel=0.012)
    part(box(4.96, 0.075, 0.025), H, 'paint', place(-0.02, 1.225, s * 1.675), bevel=0.008)
    bolts(H, [(-2.2 + i * 0.6, 1.225, s * 1.69) for i in range(8)], 'z', 0.014, 0.014, out=s)
    front = [(2.44, 1.27), (2.6, 1.2), (2.72, 1.0)]
    part(prism(front + [(x - 0.02, y - 0.03) for x, y in reversed(front)], 0.36), H, 'paint', place(0, 0, s * 1.5), bevel=0.008)
    part(box(0.02, 0.24, 0.34), H, 'rubber', place(2.725, 0.89, s * 1.5, 0, 0, 0.1), bevel=0.005)
    back = [(-2.48, 1.27), (-2.6, 1.2), (-2.7, 1.0)]
    part(prism(back + [(x + 0.02, y - 0.03) for x, y in reversed(back)], 0.48), H, 'paint', place(0, 0, z), bevel=0.008)
    part(box(0.02, 0.3, 0.46), H, 'rubber', place(-2.705, 0.86, z, 0, 0, -0.08), bevel=0.005)
    # gussets carry the shelf, one between each pair of wheels
    for x in (-2.38, -1.175, 0.025, 1.225, 2.42):
        part(prism([(-0.02, 0.0), (0.02, 0.0), (0.02, -0.16), (-0.02, -0.16)], 0.02), H, 'steel', place(x, 1.22, s * 1.21), bevel=0)

    # ---- running gear that does not turn: stub axles, trailing arms, coil springs over dampers
    for x in XS:
        part(cyl(0.075, 0.075, 0.34, 'z', 10), H, 'steel', place(x, 0.56, s * 1.02), bevel=0)
        part(cyl(0.16, 0.13, 0.06, 'z', 14), H, 'steel', place(x, 0.56, s * 1.14), bevel=0)
        part(tube([(x - 0.42, 0.9, s * 0.9), (x - 0.1, 0.62, s * 0.98), (x, 0.56, s * 0.98)], 0.055), H, 'steel', bevel=0)
        part(cyl(0.085, 0.085, 0.14, 'z', 10), H, 'steel', place(x - 0.42, 0.9, s * 0.9), bevel=0)
        a, b = Vector((x + 0.06, 0.66, s * 1.0)), Vector((x + 0.2, 1.2, s * 1.0))
        part(tube([a[:], b[:]], 0.028, 8), H, 'bright', bevel=0)
        part(tube([a[:], (a + (b - a) * 0.45)[:]], 0.045, 8), H, 'steel', bevel=0)
        u = (b - a).normalized()
        w = Vector((0, 0, 1))
        v = u.cross(w)
        coil = [(a + (b - a) * (0.12 + 0.8 * i / 24) + (v * math.cos(i / 6 * 2 * PI) + w * math.sin(i / 6 * 2 * PI)) * 0.075)[:] for i in range(25)]
        part(tube(coil, 0.014, 4), H, 'steel', bevel=0)
        part(box(0.14, 0.04, 0.14), H, 'steel', place(x + 0.2, 1.2, s * 1.0), bevel=0)
    # half shafts' housings and a step let into the tub
    for x in (-1.175, 1.225):
        part(cyl(0.12, 0.12, 0.1, 'z', 12), H, 'steel', place(x, 0.74, s * 0.88), bevel=0)
    part(tube([(-1.9, 0.72, s * 0.875), (1.9, 0.72, s * 0.875)], 0.03, 8), H, 'steel', bevel=0)
    part(box(0.5, 0.012, 0.012), H, 'steel', place(0.025, 1.0, s * 0.868), bevel=0)

    # ---- on the fender
    bin_(H, 1.2, 1.27, s * 1.43, 0.9, 0.24, 0.4, s)
    part(box(0.012, 0.03, 0.03), H, 'bright', place(1.2, 1.44, s * 1.645), bevel=0)
    # exhaust-side and tool-side differ further back
    if s > 0:
        bin_(H, -0.85, 1.27, s * 1.43, 1.0, 0.28, 0.4, s)
        # pioneer tools in clamps: shovel, axe
        part(tube([(-0.28, 1.3, 1.36), (0.38, 1.3, 1.36)], 0.018, 8), H, 'canvas', bevel=0)
        part(prism([(0.38, -0.09), (0.56, -0.1), (0.68, -0.04), (0.68, 0.04), (0.56, 0.1), (0.38, 0.09)], 0.016), H, 'steel', place(0, 1.29, 1.36, PI / 2, 0, 0), bevel=0.004)
        part(tube([(-0.26, 1.3, 1.56), (0.5, 1.3, 1.56)], 0.017, 8), H, 'canvas', bevel=0)
        part(prism([(0.44, -0.03), (0.6, -0.1), (0.63, -0.1), (0.57, 0.035), (0.44, 0.03)], 0.03), H, 'steel', place(0, 1.3, 1.56, PI / 2, 0, 0), bevel=0.004)
        for x in (-0.15, 0.25):
            part(box(0.04, 0.05, 0.34), H, 'steel', place(x, 1.3, 1.46), bevel=0.005)
        # two cans of fuel in a strapped rack
        jerrycan(H, -1.6, 1.27, 1.43)
        jerrycan(H, -1.83, 1.27, 1.43)
        part(cut(box(0.5, 0.1, 0.38), box(0.44, 0.2, 0.33)), H, 'steel', place(-1.715, 1.33, 1.43), bevel=0.004)
        part(box(0.47, 0.012, 0.04), H, 'canvas', place(-1.715, 1.52, 1.598), bevel=0)
        part(box(0.47, 0.012, 0.04), H, 'canvas', place(-1.715, 1.52, 1.262), bevel=0)
        # air intake with a rain cap at the rear corner
        part(cyl(0.1, 0.1, 0.34, 'y', 16), H, 'steel', place(-2.22, 1.44, 1.42), bevel=0.01)
        part(cyl(0.11, 0.11, 0.08, 'y', 16), H, 'rubber', place(-2.22, 1.65, 1.42), bevel=0)
        part(cyl(0.09, 0.15, 0.06, 'y', 16), H, 'steel', place(-2.22, 1.72, 1.42), bevel=0.008)
        part(tube([(-2.22, 1.36, 1.34), (-2.22, 1.36, 1.2)], 0.05, 8), H, 'steel', bevel=0)
    else:
        # a rolled camouflage net under straps, and a fire extinguisher against the wall
        part(cyl(0.13, 0.13, 0.92, 'x', 16), H, 'canvas', place(0.1, 1.4, s * 1.44), bevel=0.035)
        part(cyl(0.09, 0.11, 0.05, 'x', 12), H, 'canvas', place(0.58, 1.4, s * 1.44), bevel=0.015)
        part(cyl(0.11, 0.09, 0.05, 'x', 12), H, 'canvas', place(-0.38, 1.4, s * 1.44), bevel=0.015)
        for x in (-0.18, 0.38):
            part(torus(0.134, 0.011, 'x', 16, 6), H, 'rubber', place(x, 1.4, s * 1.44), bevel=0)
            part(box(0.035, 0.02, 0.05), H, 'bright', place(x, 1.535, s * 1.44), bevel=0)
        part(cyl(0.06, 0.06, 0.3, 'y', 12), H, 'red', place(-0.55, 1.42, s * 1.3), bevel=0.02)
        part(cyl(0.022, 0.022, 0.06, 'y', 8), H, 'steel', place(-0.55, 1.6, s * 1.3), bevel=0)
        part(box(0.07, 0.02, 0.02), H, 'steel', place(-0.53, 1.635, s * 1.3), bevel=0)
        part(torus(0.064, 0.008, 'y', 12, 4), H, 'steel', place(-0.55, 1.45, s * 1.3), bevel=0)
        # exhaust: a silencer under a slotted heat shield, and a stack with a flap at the rear corner
        MX, MY, MZ = -1.35, 1.43, s * 1.45
        part(cyl(0.12, 0.12, 0.95, 'x', 18), H, 'steel', place(MX, MY, MZ), bevel=0.02)
        slots = [moved(box(0.05, 0.3, 0.2), place(-0.36 + i * 0.09, 0.1, 0)) for i in range(9)]
        part(cut(cyl(0.16, 0.16, 0.88, 'x', 18), cyl(0.146, 0.146, 1.0, 'x', 18), moved(box(1.2, 0.3, 0.5), place(0, -0.2, 0)), *slots), H, 'paint', place(MX, MY, MZ), bevel=0)
        for x in (-0.4, 0.4):
            part(box(0.04, 0.16, 0.3), H, 'steel', place(MX + x, 1.34, MZ), bevel=0.006)
        part(tube([(MX + 0.45, MY, MZ), (MX + 0.62, MY, MZ), (MX + 0.7, MY, s * 1.3), (MX + 0.7, MY, s * 1.19)], 0.045, 8), H, 'steel', bevel=0)
        part(tube([(MX - 0.45, MY, MZ), (-2.1, MY, MZ), (-2.22, 1.52, MZ), (-2.22, 2.28, MZ)], 0.055, 8), H, 'steel', bevel=0)
        part(cyl(0.075, 0.075, 0.42, 'y', 12), H, 'steel', place(-2.22, 1.95, MZ), bevel=0.008)
        part(cyl(0.05, 0.05, 0.02, 'y', 12), H, 'rubber', place(-2.22, 2.285, MZ), bevel=0)
        part(cyl(0.066, 0.066, 0.012, 'y', 12), H, 'steel', place(-2.25, 2.32, MZ, 0, 0, -0.5), bevel=0)
        part(box(0.06, 0.03, 0.02), H, 'steel', place(-2.3, 2.27, MZ), bevel=0)
        part(tube([(-2.22, 1.9, MZ - s * 0.07), (-2.22, 1.9, s * 1.17)], 0.012, 4), H, 'steel', bevel=0)
    # bolted access panels on the wall where it shows
    for x in (-2.15, 0.2):
        part(box(0.36, 0.18, 0.018), H, 'paint', on_wall(x, 1.48, s, 0.006), bevel=0.007)
        bolts(H, [on_wall(x + a * 0.15, 1.48 + b * 0.06, s, 0.018).translation[:] for a in (-1, 1) for b in (-1, 1)], 'z', 0.012, 0.016, out=s)


mirror_z(side)

# ---------------------------------------------------------------- turret

part(cyl(0.95, 0.95, 0.1, 'y', 48), T, 'steel', place(0, 1.83, 0), bevel=0.01)
RINGS = [
    (1.88, both([(1.02, 0.6), (0.5, 0.86), (-1.2, 0.86), (-1.5, 0.66)])),
    (2.06, both([(1.4, 0.62), (0.62, 0.9), (-1.25, 0.9), (-1.56, 0.68)])),
    (2.3, both([(1.4, 0.62), (0.62, 0.89), (-1.25, 0.89), (-1.56, 0.68)])),
    (2.52, both([(0.92, 0.56), (0.4, 0.78), (-1.2, 0.78), (-1.46, 0.6)])),
]
ROOF = 2.52
# the gun rides in a cleft down the front of the turret, open above so it can rise
part(cut(stack(RINGS), moved(box(1.6, 1.0, 0.72), place(0.9, 2.3, 0))), T, 'paint', bevel=0.035, segs=3)
# weld beads where the cleft's walls meet the roof
for s in (-1, 1):
    part(tube([(0.12, ROOF + 0.004, s * 0.385), (0.88, ROOF + 0.004, s * 0.385)], 0.009, 4), T, 'paint', bevel=0)
part(tube([(0.08, ROOF + 0.004, -0.38), (0.08, ROOF + 0.004, 0.38)], 0.009, 4), T, 'paint', bevel=0)


def turret_side(s):
    # bolted plates of extra armour standing off the wall
    for i, x in enumerate((-0.93, -0.36, 0.21)):
        part(box(0.53, 0.27, 0.035), T, 'paint', place(x, 2.17, s * (0.93 - 0.004 * i)), bevel=0.01)
        bolts(T, [(x + a * 0.21, 2.17 + b * 0.09, s * 0.95) for a in (-1, 1) for b in (-1, 1)], 'z', 0.018, 0.02, out=s)
        part(box(0.06, 0.03, 0.04), T, 'steel', place(x, 2.3, s * 0.915), bevel=0)
    # the cheek beside the cleft wears two thicker blocks
    mid = Vector((1.01, 2.18, s * 0.76))
    u = Vector((0.78, 0, -s * 0.28)).normalized()
    n = Vector((0.28, 0, s * 0.78)).normalized()
    for k in (-0.19, 0.19):
        part(box(0.34, 0.07, 0.22), T, 'paint', frame(mid + u * k + n * 0.04, u, n), bevel=0.012)
        part(merged(*[moved(cyl(0.016, 0.016, 0.02, 'y', 6), frame(mid + u * (k + a * 0.12) + n * 0.08, u, n)) for a in (-1, 1)]), T, 'bright', bevel=0)
    # front face of each horn: a lifting lug and a row of bolts
    part(box(0.03, 0.12, 0.1), T, 'steel', place(1.41, 2.22, s * 0.5), bevel=0.008)
    bolts(T, [(1.405, 2.1, s * (0.42 + i * 0.07)) for i in range(3)], 'x', 0.014, 0.016)
    # smoke launchers on a shelf at the rear quarter
    part(box(0.62, 0.05, 0.22), T, 'steel', place(-0.85, 2.385, s * 0.95), bevel=0.01)
    for i in range(4):
        px, turn = -0.85 + (i - 1.5) * 0.15, -s * (0.9 + i * 0.12)
        part(cyl(0.055, 0.055, 0.28, 'x', 10), T, 'steel', place(px, 2.48, s * 1.0, 0, turn, 0.45), bevel=0.006)
        part(cyl(0.04, 0.04, 0.02, 'x', 12), T, 'rubber', place(px + 0.08, 2.54, s * 1.1, 0, turn, 0.45), bevel=0)
    # lifting eyes on the roof
    for x, z in ((0.7, 0.55), (-1.3, 0.45)):
        part(torus(0.045, 0.014, 'z', 10, 4), T, 'steel', place(x, ROOF + 0.02, s * z), bevel=0)
    # rail round the bustle for slinging kit
    part(tube([(-1.5, 2.34, s * 0.78), (-2.0, 2.34, s * 0.78), (-2.06, 2.34, s * 0.7)], 0.014), T, 'steel', bevel=0)
    for x in (-1.55, -1.95):
        part(tube([(x, 2.34, s * 0.78), (x, 2.34, s * 0.72)], 0.01, 4), T, 'steel', bevel=0)


mirror_z(turret_side)

# bustle: a box hung on the back, a cooler under a louvred lid, a door behind
part(box(0.52, 0.46, 1.44), T, 'paint', place(-1.76, 2.21, 0), bevel=0.03, segs=3)
part(cut(box(0.44, 0.03, 1.3), box(0.34, 0.2, 1.18)), T, 'paint', place(-1.76, 2.452, 0), bevel=0.006)
for i in range(13):
    part(box(0.33, 0.035, 0.022), T, 'steel', place(-1.76, 2.452, -0.54 + i * 0.09, 0.5, 0, 0), bevel=0)
part(box(0.34, 0.01, 1.18), T, 'rubber', place(-1.76, 2.436, 0), bevel=0)
bolts(T, [(-1.76 + a * 0.19, 2.47, b * 0.61) for a in (-1, 1) for b in (-1, -0.33, 0.33, 1)], 'y', 0.014, 0.014)
part(box(0.018, 0.34, 0.6), T, 'paint', place(-2.024, 2.2, 0.3), bevel=0.007)
for y in (2.09, 2.31):
    part(cyl(0.014, 0.014, 0.08, 'y', 6), T, 'steel', place(-2.03, y, 0.6), bevel=0)
handle(T, (-2.028, 2.14, 0.08), (-2.028, 2.26, 0.08), (-0.03, 0, 0))
part(tube([(-2.06, 2.34, 0.7), (-2.06, 2.34, -0.7)], 0.014), T, 'steel', bevel=0)
# a pack and a rolled sheet slung on the bustle's rail
part(box(0.14, 0.26, 0.36), T, 'canvas', place(-2.1, 2.18, -0.36), bevel=0.03)
for k in (-0.1, 0.1):
    part(box(0.15, 0.27, 0.03), T, 'rubber', place(-2.1, 2.18, -0.36 + k), bevel=0)
part(box(0.05, 0.1, 0.3), T, 'canvas', place(-2.18, 2.13, -0.36), bevel=0.02)

# commander's cupola: periscopes all round, a domed lid, a machine gun on its rim
CX, CZ = -0.55, -0.42
part(cyl(0.33, 0.37, 0.16, 'y', 28), T, 'paint', place(CX, ROOF + 0.08, CZ), bevel=0.014)
part(torus(0.375, 0.01, 'y', 28, 4), T, 'paint', place(CX, ROOF + 0.004, CZ), bevel=0)
for i in range(8):
    a = (i + 0.5) / 8 * 2 * PI
    part(box(0.07, 0.085, 0.16), T, 'paint', place(CX + math.cos(a) * 0.35, ROOF + 0.11, CZ + math.sin(a) * 0.35, 0, -a, 0), bevel=0.009)
    part(box(0.02, 0.045, 0.12), T, 'glass', place(CX + math.cos(a) * 0.387, ROOF + 0.112, CZ + math.sin(a) * 0.387, 0, -a, 0), bevel=0)
part(torus(0.3, 0.022, 'y', 28, 8), T, 'steel', place(CX, ROOF + 0.165, CZ), bevel=0)
part(cyl(0.26, 0.28, 0.035, 'y', 28), T, 'paint', place(CX, ROOF + 0.185, CZ), bevel=0.01)
part(cyl(0.17, 0.26, 0.022, 'y', 28), T, 'paint', place(CX, ROOF + 0.212, CZ), bevel=0.007)
part(torus(0.06, 0.01, 'z', 12, 6, PI), T, 'steel', place(CX - 0.05, ROOF + 0.222, CZ), bevel=0)
part(box(0.09, 0.045, 0.2), T, 'steel', place(CX - 0.3, ROOF + 0.185, CZ), bevel=0.008)
part(cyl(0.015, 0.015, 0.24, 'z', 6), T, 'bright', place(CX - 0.3, ROOF + 0.21, CZ), bevel=0)
# the machine gun: cradle, receiver, perforated jacket, ammunition box, spade grips
MX, MY, MZ = CX + 0.36, ROOF + 0.17, CZ
part(cyl(0.035, 0.045, 0.2, 'y', 10), T, 'steel', place(MX, MY + 0.08, MZ), bevel=0.005)
part(prism([(-0.08, 0.0), (0.1, 0.0), (0.12, 0.09), (-0.1, 0.09)], 0.13), T, 'steel', place(MX, MY + 0.16, MZ), bevel=0.008)
part(box(0.48, 0.1, 0.075), T, 'steel', place(MX + 0.02, MY + 0.3, MZ), bevel=0.012)
part(cyl(0.036, 0.036, 0.34, 'x', 10), T, 'steel', place(MX + 0.43, MY + 0.31, MZ), bevel=0.004)
bolts(T, [(MX + 0.3 + i * 0.05, MY + 0.346, MZ) for i in range(6)], 'y', 0.009, 0.004, 'rubber')
part(cyl(0.017, 0.019, 0.5, 'x', 8), T, 'steel', place(MX + 0.82, MY + 0.31, MZ), bevel=0)
part(lathe([(0.0, 0.027), (0.07, 0.027), (0.07, 0.014), (0.02, 0.014)], 8), T, 'steel', place(MX + 1.02, MY + 0.31, MZ), bevel=0)
part(box(0.2, 0.15, 0.11), T, 'green', place(MX + 0.02, MY + 0.24, MZ - 0.1), bevel=0.012)
part(box(0.21, 0.012, 0.115), T, 'green', place(MX + 0.02, MY + 0.32, MZ - 0.1), bevel=0)
part(box(0.08, 0.012, 0.06), T, 'bright', place(MX + 0.02, MY + 0.325, MZ - 0.045, 0.5, 0, 0), bevel=0)
for k in (-0.03, 0.03):
    part(tube([(MX - 0.22, MY + 0.3, MZ + k), (MX - 0.3, MY + 0.3, MZ + k), (MX - 0.3, MY + 0.22, MZ + k)], 0.009, 4), T, 'steel', bevel=0)
part(box(0.014, 0.05, 0.014), T, 'steel', place(MX + 0.2, MY + 0.375, MZ), bevel=0)
# gunner's hatch, with a periscope ahead of it
GX, GZ = -0.36, 0.48
part(cyl(0.28, 0.28, 0.022, 'y', 22), T, 'steel', place(GX, ROOF + 0.011, GZ), bevel=0.006)
part(cyl(0.24, 0.25, 0.038, 'y', 22), T, 'paint', place(GX, ROOF + 0.04, GZ), bevel=0.011)
part(torus(0.06, 0.01, 'z', 12, 6, PI), T, 'steel', place(GX, ROOF + 0.058, GZ), bevel=0)
part(box(0.09, 0.04, 0.18), T, 'steel', place(GX - 0.28, ROOF + 0.028, GZ), bevel=0.008)
part(cyl(0.014, 0.014, 0.22, 'z', 6), T, 'bright', place(GX - 0.28, ROOF + 0.05, GZ), bevel=0)
part(box(0.1, 0.075, 0.18), T, 'paint', place(0.0, ROOF + 0.035, GZ + 0.02), bevel=0.01)
part(box(0.02, 0.04, 0.14), T, 'glass', place(0.048, ROOF + 0.042, GZ + 0.02), bevel=0)
# gunner's sight in an armoured box with a hood and two little doors
part(box(0.3, 0.25, 0.25), T, 'paint', place(0.5, ROOF + 0.125, 0.53), bevel=0.022)
part(cut(box(0.03, 0.21, 0.21), box(0.2, 0.15, 0.15)), T, 'steel', place(0.655, ROOF + 0.13, 0.53), bevel=0.005)
part(box(0.012, 0.15, 0.15), T, 'glass', place(0.652, ROOF + 0.13, 0.53), bevel=0)
part(box(0.14, 0.018, 0.29), T, 'paint', place(0.66, ROOF + 0.262, 0.53), bevel=0.007)
for k in (-1, 1):
    part(box(0.1, 0.17, 0.016), T, 'paint', place(0.71, ROOF + 0.13, 0.53 + k * 0.125, 0, -k * 0.5, 0), bevel=0.007)
bolts(T, [(0.5 + a * 0.12, ROOF + 0.255, 0.53 + b * 0.095) for a in (-1, 1) for b in (-1, 1)], 'y', 0.013, 0.014)
part(torus(0.2, 0.009, 'y', 4, 4), T, 'paint', place(0.5, ROOF + 0.004, 0.53, 0, PI / 4, 0), bevel=0)
# commander's panoramic sight: a head that looks all round, on a stalk
PX, PZ = 0.42, -0.58
part(cyl(0.1, 0.115, 0.1, 'y', 18), T, 'paint', place(PX, ROOF + 0.05, PZ), bevel=0.01)
part(cyl(0.085, 0.085, 0.2, 'y', 18), T, 'steel', place(PX, ROOF + 0.2, PZ), bevel=0.012)
part(box(0.02, 0.11, 0.11), T, 'glass', place(PX + 0.08, ROOF + 0.21, PZ), bevel=0)
part(cut(box(0.03, 0.15, 0.15), box(0.2, 0.1, 0.1)), T, 'steel', place(PX + 0.083, ROOF + 0.21, PZ), bevel=0.004)
part(cyl(0.1, 0.1, 0.02, 'y', 18), T, 'steel', place(PX, ROOF + 0.31, PZ), bevel=0.006)
bolts(T, [(PX + math.cos(i / 6 * 2 * PI) * 0.1, ROOF + 0.105, PZ + math.sin(i / 6 * 2 * PI) * 0.1) for i in range(6)], 'y', 0.011, 0.012)
# search radar: a dish on a mast, tipped up, with its feed held out on three struts
RX, RY, RZ = -1.05, ROOF, 0.4
part(cyl(0.07, 0.09, 0.05, 'y', 12), T, 'steel', place(RX, RY + 0.025, RZ), bevel=0.006)
part(cyl(0.035, 0.045, 0.36, 'y', 10), T, 'steel', place(RX, RY + 0.22, RZ), bevel=0)
part(box(0.1, 0.1, 0.16), T, 'steel', place(RX, RY + 0.42, RZ), bevel=0.012)
DISH = place(RX + 0.03, RY + 0.47, RZ, 0, 0, 0.7)
part(lathe([(0.0, 0.03), (0.01, 0.1), (0.04, 0.2), (0.09, 0.3), (0.135, 0.36), (0.15, 0.36), (0.1, 0.3), (0.052, 0.2), (0.024, 0.1), (0.014, 0.03)], 24), T, 'steel', DISH, bevel=0, smooth=60)
part(torus(0.362, 0.012, 'x', 24, 6), T, 'steel', DISH @ place(0.142, 0, 0), bevel=0)
for i in range(3):
    a = i / 3 * 2 * PI + 0.5
    part(tube([(0.1, math.cos(a) * 0.3, math.sin(a) * 0.3), (0.4, math.cos(a) * 0.03, math.sin(a) * 0.03)], 0.008, 4), T, 'bright', DISH, bevel=0)
part(cyl(0.03, 0.05, 0.07, 'x', 10), T, 'steel', DISH @ place(0.42, 0, 0), bevel=0)
part(box(0.07, 0.09, 0.1), T, 'steel', DISH @ place(-0.03, 0, 0), bevel=0.008)
# roof odds and ends: bolted plate, navigation dome, wind sensor, a mount for the aerial the game hangs here
part(box(0.32, 0.018, 0.3), T, 'paint', place(-1.2, ROOF + 0.008, -0.02), bevel=0.007)
bolts(T, [(-1.2 + a * 0.13, ROOF + 0.02, -0.02 + b * 0.12) for a in (-1, 1) for b in (-1, 1)], 'y', 0.014, 0.014)
part(cyl(0.05, 0.075, 0.05, 'y', 14), T, 'paint', place(-0.02, ROOF + 0.025, -0.62), bevel=0.012)
part(cyl(0.01, 0.012, 0.42, 'y', 6), T, 'steel', place(-1.88, 2.66, 0.62), bevel=0)
part(box(0.12, 0.016, 0.016), T, 'steel', place(-1.88, 2.87, 0.62), bevel=0)
part(cyl(0.022, 0.022, 0.03, 'y', 8), T, 'steel', place(-1.94, 2.87, 0.62), bevel=0)
part(box(0.16, 0.02, 0.16), T, 'steel', place(-1.3, ROOF + 0.01, -0.6), bevel=0.005)
# cable from the radar down into the roof
part(tube([(RX - 0.05, RY + 0.4, RZ), (RX - 0.09, RY + 0.2, RZ), (RX - 0.1, RY + 0.012, RZ), (RX - 0.3, RY + 0.012, RZ - 0.1)], 0.01, 4), T, 'rubber', bevel=0)

# ---------------------------------------------------------------- gun (about its own pivot)

# cradle, and the curved shield that closes the cleft behind it at any elevation
part(prism([(0.5, 0.1), (0.97, 0.1), (1.06, -0.16), (1.52, -0.16), (1.66, -0.06), (1.66, 0.14), (1.5, 0.27), (0.5, 0.27)], 0.66), G, 'paint', bevel=0.03, segs=3)
part(arc(0.63, 0.69, 18 * RAD, 88 * RAD, 0.68, 16), G, 'paint', bevel=0.012)
for a in (30, 48, 66):
    part(arc(0.69, 0.705, (a - 1.6) * RAD, (a + 1.6) * RAD, 0.68, 2), G, 'steel', bevel=0)
    part(merged(*[moved(cyl(0.014, 0.014, 0.016, 'y', 6), place(math.cos((a + 9) * RAD) * 0.695, math.sin((a + 9) * RAD) * 0.695, z, 0, 0, (a + 9 - 90) * RAD)) for z in (-0.27, -0.09, 0.09, 0.27)]), G, 'bright', bevel=0)
part(merged(*[moved(cyl(0.022, 0.022, 0.024, 'x', 6), place(1.665, y, z)) for y in (-0.02, 0.1) for z in (-0.27, 0.27)]), G, 'bright', bevel=0)
part(box(0.4, 0.018, 0.5), G, 'paint', place(1.15, 0.277, 0), bevel=0.007)
part(merged(*[moved(cyl(0.013, 0.013, 0.014, 'y', 6), place(1.15 + a * 0.16, 0.292, b * 0.21)) for a in (-1, 1) for b in (-1, 1)]), G, 'bright', bevel=0)
# canvas boot where the barrel leaves the cradle
part(lathe([(1.64, 0.22), (1.7, 0.225), (1.74, 0.19), (1.78, 0.205), (1.82, 0.175), (1.86, 0.18)], 20), G, 'canvas', bevel=0, smooth=80)
# the barrel: a thick sleeve, a long tube with a slight taper, a collar, and a bore you can look down
part(lathe([(1.5, 0.165), (2.2, 0.165), (2.23, 0.142), (2.78, 0.13), (2.795, 0.152), (2.88, 0.152), (2.88, 0.102), (2.6, 0.102)], 32), G, 'paint', bevel=0)
part(cyl(0.101, 0.101, 0.01, 'x', 24), G, 'rubber', place(2.61, 0, 0), bevel=0)
for x in (1.92, 2.17):
    part(torus(0.167, 0.008, 'x', 24, 4), G, 'steel', place(x, 0, 0), bevel=0)
# slotted muzzle brake: gas goes out sideways through two pairs of windows
brake = cut(box(0.33, 0.27, 0.42), moved(cyl(0.106, 0.106, 0.6, 'x', 24), place(0, 0, 0)), moved(box(0.085, 0.16, 0.7), place(-0.065, 0, 0)), moved(box(0.085, 0.16, 0.7), place(0.075, 0, 0)))
part(brake, G, 'steel', place(3.035, 0, 0), bevel=0.012)
part(torus(0.125, 0.012, 'x', 24, 6), G, 'steel', place(3.2, 0, 0), bevel=0)
# recoil cylinders either side above the barrel, their bright rods run to a yoke clamped on the tube
for s in (-1, 1):
    part(cyl(0.062, 0.062, 0.86, 'x', 14), G, 'steel', place(1.98, 0.215, s * 0.2), bevel=0.008)
    part(torus(0.064, 0.007, 'x', 14, 4), G, 'steel', place(1.7, 0.215, s * 0.2), bevel=0)
    part(cyl(0.07, 0.07, 0.05, 'x', 14), G, 'steel', place(2.4, 0.215, s * 0.2), bevel=0.006)
    part(cyl(0.032, 0.032, 0.3, 'x', 10), G, 'bright', place(2.56, 0.215, s * 0.2), bevel=0)
    part(cyl(0.045, 0.045, 0.03, 'x', 6), G, 'steel', place(2.7, 0.215, s * 0.2), bevel=0)
part(cut(box(0.07, 0.2, 0.52), moved(cyl(0.128, 0.128, 0.3, 'x', 24), place(0, -0.19, 0))), G, 'steel', place(2.66, 0.19, 0), bevel=0.008)
part(torus(0.137, 0.014, 'x', 24, 6), G, 'steel', place(2.66, 0, 0), bevel=0)
# muzzle velocity sensor and its cable, clipped along the tube
part(box(0.1, 0.05, 0.07), G, 'steel', place(2.5, -0.16, 0), bevel=0.008)
part(tube([(2.5, -0.15, 0.03), (2.3, -0.15, 0.03), (2.2, -0.172, 0.03), (1.7, -0.172, 0.03)], 0.009, 4), G, 'rubber', bevel=0)
for x in (1.95, 2.38):
    part(box(0.025, 0.02, 0.04), G, 'steel', place(x, -0.168 if x < 2.2 else -0.15, 0.03), bevel=0)

# ---------------------------------------------------------------- out

shade = [moved(cyl(0.6, 0.6, 0.5, 'z', 20), place(x, 0.56, s * 1.42)) for x in XS for s in (-1, 1)] + [moved(box(16, 0.1, 12), place(0, -0.05, 0))]
finish(OUT, 'crawler', occluders=shade, gun_at=(0.0, 1.8, 0.0))
