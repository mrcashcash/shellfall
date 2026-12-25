"""
The Walker: a four-legged gun platform. Run with

    blender --background --python tools/blender/walker.py -- public/models

The legs are not here: they turn about their hips in the game, so the game builds them. Sizes follow `walker()`
in src/client/scene/vehicles.ts so the two fit each other: hips at (+-1.05, 1.2, +-0.95), turret ring at y = 1.72,
gun pivot at y = 1.8, muzzle 3.2 ahead of the pivot.

The turret is cleft: the gun swings up in a trench between two cheeks instead of through a roof. Nothing on the
hull roof inside the turret's sweep stands higher than the underside of the gun.
"""
import math, os, sys
import bmesh
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa
from mathutils import Vector

OUT = os.path.abspath(sys.argv[sys.argv.index('--') + 1])
reset()
H, T, G = 'hull', 'turret', 'gun'
PI = math.pi


def bolt(group, at, n, r=0.022, h=0.024, mat='bright'):
    """A bolt head standing on a plate whose normal is n."""
    n = Vector(n).normalized()
    u = Vector((0.0, 0.0, 1.0)) if abs(n.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    bm = cyl(r, r, h, 'y', 6)
    # the face it stands on is never seen
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().y < -h * 0.49], context='FACES')
    part(bm, group, mat, frame(at, u, n), bevel=0)


def eye(group, x, y, z, R=0.045, axis='z'):
    part(torus(R, 0.014, axis, 12, 6), group, 'steel', place(x, y, z), bevel=0)


# ---------------------------------------------------------------- hull

POD = [(-1.5, 1.0), (-1.2, 0.8), (1.2, 0.8), (1.75, 1.15), (1.6, 1.45), (1.1, 1.68), (-1.5, 1.68)]

# the cockpit looks out through the upper nose plate; everything there is laid along its slope
NFWD, NNRM = (0.9084, -0.4179, 0.0), (0.4179, 0.9084, 0.0)


def on_nose(t, lift, z):
    """A placement on the upper nose plate: t runs from its lower edge (0) up to the roof (1)."""
    return frame((1.6 - 0.5 * t + 0.4179 * lift, 1.45 + 0.23 * t + 0.9084 * lift, z), NFWD, NNRM)


LFWD, LNRM = (0.4472, -0.8944, 0.0), (0.8944, 0.4472, 0.0)


def on_low(t, lift, z):
    """The same for the lower nose plate, from the beak (0) up to the cockpit (1)."""
    return frame((1.75 - 0.15 * t + 0.8944 * lift, 1.15 + 0.3 * t + 0.4472 * lift, z), LFWD, LNRM)


pod = prism(POD, 1.7)
pod = cut(pod,
          moved(box(0.34, 0.1, 1.24), on_nose(0.5, 0, 0)),
          *[moved(box(0.44, 0.24, 0.14), place(-0.32, 1.28, s * 0.85)) for s in (-1, 1)])
part(pod, H, 'paint', bevel=0.035, segs=3)

# cockpit: three panes behind bars, a bolted rim and a brow against the rain
part(box(0.33, 0.015, 1.23), H, 'glass', on_nose(0.5, -0.042, 0), bevel=0)
for z in (-0.21, 0.21):
    part(box(0.34, 0.034, 0.045), H, 'steel', on_nose(0.5, -0.03, z), bevel=0.006)
part(cut(box(0.45, 0.03, 1.35), box(0.34, 0.2, 1.24)), H, 'paint', on_nose(0.5, 0.006, 0), bevel=0.008)
for z in (-0.6, -0.3, 0, 0.3, 0.6):
    for t in (0.13, 0.87):
        bolt(H, on_nose(t, 0.024, z).translation, NNRM, 0.016, 0.014)
part(box(0.06, 0.04, 1.4), H, 'paint', on_nose(0.95, 0.012, 0), bevel=0.01)
# a wiper on the middle pane
part(tube([on_nose(0.22, 0.0, 0.0).translation, on_nose(0.72, -0.02, 0.12).translation], 0.007), H, 'rubber', bevel=0)
part(cyl(0.018, 0.018, 0.03, 'y', 8), H, 'steel', on_nose(0.2, 0.01, 0.0), bevel=0)

# weld beads where the nose plates meet
for x, y in ((1.75, 1.15), (1.6, 1.45)):
    part(tube([(x + 0.004, y, -0.8), (x + 0.004, y, 0.8)], 0.012, 6), H, 'paint', bevel=0)

# lower nose: a bolted plate of extra armour, and a cable up from the sensors
part(box(0.24, 0.03, 0.9), H, 'paint', on_low(0.52, 0.012, 0), bevel=0.008)
for z in (-0.38, -0.19, 0, 0.19, 0.38):
    for t in (0.26, 0.78):
        bolt(H, on_low(t, 0.03, z).translation, LNRM, 0.018, 0.016)
part(tube([(1.84, 1.17, -0.5), on_low(0.1, 0.016, -0.5).translation, on_low(0.92, 0.016, -0.5).translation, on_nose(0.06, 0.014, -0.5).translation], 0.013), H, 'rubber', bevel=0)

# chin: a sensor housing under the beak, and a machine gun beside it
part(prism([(1.45, 0.9), (1.8, 0.9), (1.9, 0.99), (1.9, 1.12), (1.8, 1.2), (1.5, 1.12)], 0.56), H, 'steel', bevel=0.02)
part(box(0.3, 0.012, 0.44), H, 'steel', place(1.64, 0.895, 0), bevel=0.004)
for bx in (1.52, 1.76):
    for bz in (-0.19, 0.19):
        bolt(H, (bx, 0.887, bz), (0, -1, 0), 0.014, 0.012)
part(cyl(0.055, 0.055, 0.03, 'x', 18), H, 'glass', place(1.905, 1.055, -0.14), bevel=0)
part(torus(0.06, 0.013, 'x', 18, 6), H, 'steel', place(1.915, 1.055, -0.14), bevel=0)
part(box(0.05, 0.02, 0.16), H, 'steel', place(1.93, 1.125, -0.14), bevel=0.004)
part(cyl(0.04, 0.04, 0.03, 'x', 14), H, 'lamp', place(1.905, 1.055, 0.02), bevel=0)
part(torus(0.044, 0.01, 'x', 14, 6), H, 'steel', place(1.915, 1.055, 0.02), bevel=0)
part(cyl(0.028, 0.028, 0.03, 'x', 12), H, 'glass', place(1.905, 1.07, 0.13), bevel=0)
part(cyl(0.014, 0.014, 0.03, 'x', 8), H, 'red', place(1.905, 1.02, 0.13), bevel=0)
part(box(0.34, 0.1, 0.09), H, 'steel', place(1.7, 0.98, 0.315), bevel=0.012)
part(cyl(0.02, 0.02, 0.36, 'x', 8), H, 'steel', place(2.03, 0.98, 0.315), bevel=0)
part(cyl(0.034, 0.034, 0.2, 'x', 10), H, 'steel', place(1.96, 0.98, 0.315), bevel=0.004)
for i in range(4):
    part(torus(0.035, 0.005, 'x', 10, 4), H, 'rubber', place(1.89 + i * 0.045, 0.98, 0.315), bevel=0)
part(lathe([(2.17, 0.02), (2.18, 0.03), (2.23, 0.03), (2.23, 0.014), (2.19, 0.014)], 10), H, 'steel', place(0, 0.98, 0.315), bevel=0)
part(box(0.12, 0.09, 0.06), H, 'green', place(1.66, 0.9, 0.315), bevel=0.01)

# belly: a skid plate on ribs
part(box(2.3, 0.09, 1.36), H, 'steel', place(0, 0.775, 0), bevel=0.02)
for z in (-0.45, 0, 0.45):
    part(box(2.1, 0.05, 0.07), H, 'steel', place(0, 0.715, z), bevel=0.012)
for x in (-0.9, -0.3, 0.3, 0.9):
    for s in (-1, 1):
        bolt(H, (x, 0.775, s * 0.682), (0, 0, s), 0.02, 0.016)

# roof: the race the turret turns on, and a flush engine cover behind it
part(cyl(0.9, 0.9, 0.05, 'y', 48), H, 'steel', place(0, 1.688, 0), bevel=0.008)
part(box(0.3, 0.04, 0.56), H, 'paint', place(-1.2, 1.669, 0), bevel=0.008)
for bx in (-0.12, 0.12):
    for bz in (-0.24, 0, 0.24):
        bolt(H, (-1.2 + bx, 1.69, bz), (0, 1, 0), 0.014, 0.008)
# low covers at the corners of the roof, kept under the gun as it swings over them
for x in (-0.78, 0.78):
    for s in (-1, 1):
        part(box(0.2, 0.04, 0.2), H, 'paint', place(x, 1.668, s * 0.7), bevel=0.008)
        for bx in (-0.07, 0.07):
            for bz in (-0.07, 0.07):
                bolt(H, (x + bx, 1.688, s * 0.7 + bz), (0, 1, 0), 0.012, 0.008)
part(cyl(0.05, 0.05, 0.03, 'y', 12), H, 'steel', place(1.0, 1.682, -0.55), bevel=0.005)
part(cyl(0.05, 0.05, 0.03, 'y', 12), H, 'steel', place(1.0, 1.682, 0.55), bevel=0.005)


def hull_side(s):
    # two plates of extra armour between the hips; the engine breathes through a cut in the rear one
    rear = cut(box(0.6, 0.58, 0.05), moved(box(0.44, 0.24, 0.2), place(0, 0.02, 0)))
    part(rear, H, 'paint', place(-0.32, 1.26, s * 0.875), bevel=0.01)
    part(box(0.6, 0.58, 0.05), H, 'paint', place(0.32, 1.26, s * 0.875), bevel=0.01)
    for i in range(5):
        part(box(0.43, 0.014, 0.075), H, 'steel', place(-0.32, 1.19 + i * 0.045, s * 0.84, s * 0.6, 0, 0), bevel=0)
    for cx in (-0.32, 0.32):
        for bx in (-0.26, 0.26):
            for by in (-0.25, 0.0, 0.25):
                bolt(H, (cx + bx, 1.26 + by, s * 0.9), (0, 0, s), 0.02, 0.02)
    # grab rail under the roof edge
    part(tube([(-0.58, 1.6, s * 0.84), (-0.58, 1.6, s * 0.935), (0.58, 1.6, s * 0.935), (0.58, 1.6, s * 0.84)], 0.012), H, 'steel', bevel=0)
    # headlight in a guard, on a bracket off the nose
    lx, ly, lz = 1.72, 1.3, s * 0.62
    part(box(0.1, 0.1, 0.1), H, 'steel', place(lx - 0.06, ly - 0.02, lz), bevel=0.012)
    part(cyl(0.1, 0.082, 0.15, 'x', 18), H, 'steel', place(lx + 0.015, ly, lz), bevel=0.01)
    part(cyl(0.082, 0.082, 0.02, 'x', 18), H, 'lamp', place(lx + 0.09, ly, lz), bevel=0)
    part(tube([(lx + 0.04, ly - 0.125, lz), (lx + 0.14, ly - 0.11, lz), (lx + 0.16, ly, lz), (lx + 0.14, ly + 0.11, lz), (lx + 0.04, ly + 0.125, lz)], 0.009), H, 'steel', bevel=0)
    part(tube([(lx + 0.04, ly, lz - 0.125), (lx + 0.14, ly, lz - 0.11), (lx + 0.16, ly, lz), (lx + 0.14, ly, lz + 0.11), (lx + 0.04, ly, lz + 0.125)], 0.009), H, 'steel', bevel=0)
    # tow point under the chin
    part(box(0.14, 0.12, 0.06), H, 'steel', place(1.2, 0.76, s * 0.5), bevel=0.012)
    part(torus(0.07, 0.022, 'z', 14, 6), H, 'steel', place(1.3, 0.72, s * 0.5), bevel=0)

    for f in (-1, 1):
        hx, hy, hz = f * 1.05, 1.2, s * 0.95
        # hip housing: an eight-sided block on the hull's side, the ball the leg turns on, and its bearing ring
        octagon = [(math.cos((22.5 + 45 * k) * RAD) * 0.368, math.sin((22.5 + 45 * k) * RAD) * 0.368) for k in range(8)]
        part(prism(octagon, 0.2), H, 'paint', place(hx, hy, s * 0.84), bevel=0.025, segs=3)
        part(ball(0.27, 16, 10), H, 'steel', place(hx, hy, hz), bevel=0, smooth=80)
        part(torus(0.29, 0.04, 'z', 28, 8), H, 'steel', place(hx, hy, s * 0.945), bevel=0)
        for k in range(8):
            a = (22.5 + 45 * k) * RAD
            bolt(H, (hx + math.cos(a) * 0.335, hy + math.sin(a) * 0.335, s * 0.94), (0, 0, s), 0.022, 0.024)
        # the actuator that swings the leg, under a cover on top of the block, with its hydraulic line down the hull
        part(cyl(0.08, 0.08, 0.4, 'x', 14), H, 'paint', place(hx, 1.585, s * 0.875), bevel=0.012)
        for k in (-1, 1):
            part(cyl(0.062, 0.062, 0.03, 'x', 12), H, 'steel', place(hx + k * 0.21, 1.585, s * 0.875), bevel=0.005)
            part(torus(0.082, 0.008, 'x', 14, 4), H, 'steel', place(hx + k * 0.1, 1.585, s * 0.875), bevel=0)
        part(tube([(f * 0.83, 1.585, s * 0.875), (f * 0.69, 1.585, s * 0.875), (f * 0.665, 1.5, s * 0.872), (f * 0.665, 0.95, s * 0.872), (f * 0.665, 0.86, s * 0.82)], 0.018), H, 'rubber', bevel=0)
        part(box(0.07, 0.035, 0.03), H, 'steel', place(f * 0.665, 1.3, s * 0.868), bevel=0.005)
        part(box(0.07, 0.035, 0.03), H, 'steel', place(f * 0.665, 1.05, s * 0.868), bevel=0.005)

    # exhaust stack: a pipe you can look down, in a slotted heat shield on two collars
    ex, ez = -1.45, s * 0.4
    up = place(ex, 0, ez, 0, 0, PI / 2)
    part(cyl(0.11, 0.12, 0.05, 'y', 16), H, 'steel', place(ex, 1.7, ez), bevel=0.008)
    part(lathe([(1.66, 0.065), (2.1, 0.065), (2.12, 0.082), (2.2, 0.082), (2.2, 0.058), (1.9, 0.058)], 16), H, 'steel', up, bevel=0)
    part(cyl(0.057, 0.057, 0.01, 'y', 14), H, 'rubber', place(ex, 1.91, ez), bevel=0)
    shield = cut(cyl(0.104, 0.104, 0.32, 'y', 20), cyl(0.094, 0.094, 0.5, 'y', 20),
                 *[moved(box(0.4, 0.2, 0.028), place(0, 0, 0, 0, k * PI / 4, 0)) for k in range(4)])
    part(shield, H, 'steel', place(ex, 1.9, ez), bevel=0)
    for y in (1.77, 2.03):
        part(torus(0.082, 0.014, 'y', 16, 6), H, 'steel', place(ex, y, ez), bevel=0)

    # rocket pod on the engine deck, tilted up, clear of the turret as it turns
    at = place(-1.6, 1.93, s * 0.7, 0, 0, 0.2)
    pod_box = cut(box(0.6, 0.36, 0.32), *[moved(cyl(0.044, 0.044, 0.24, 'x', 12), place(0.3, r * 0.085, (c - 1) * 0.1)) for r in (-1, 1) for c in range(3)])
    part(pod_box, H, 'paint', at, bevel=0.012)
    for r in (-1, 1):
        for c in range(3):
            part(cyl(0.043, 0.043, 0.01, 'x', 12), H, 'rubber', at @ place(0.185, r * 0.085, (c - 1) * 0.1), bevel=0)
            part(cyl(0.01, 0.034, 0.08, 'x', 10), H, 'red', at @ place(0.235, r * 0.085, (c - 1) * 0.1), bevel=0)
    for x in (-0.2, 0.12):
        part(box(0.04, 0.375, 0.335), H, 'steel', at @ place(x, 0, 0), bevel=0.005)
    part(box(0.03, 0.3, 0.26), H, 'steel', at @ place(-0.305, 0, 0), bevel=0.006)
    for by in (-0.12, 0.12):
        for bz in (-0.1, 0.1):
            bolt(H, (at @ Vector((-0.322, by, bz)))[:], (at.to_3x3() @ Vector((-1, 0, 0)))[:], 0.016, 0.014)
    part(box(0.26, 0.2, 0.18), H, 'steel', place(-1.62, 1.72, s * 0.7), bevel=0.015)
    part(cyl(0.06, 0.06, 0.36, 'z', 12), H, 'steel', place(-1.62, 1.8, s * 0.7), bevel=0.006)
    # tail light
    part(box(0.03, 0.09, 0.12), H, 'steel', place(-1.925, 1.36, s * 0.64), bevel=0.006)
    part(cyl(0.032, 0.032, 0.03, 'x', 10), H, 'red', place(-1.94, 1.36, s * 0.64), bevel=0)


mirror_z(hull_side)

# left side: a crew door in the front plate, with rungs up to it
part(box(0.42, 0.4, 0.04), H, 'paint', place(0.32, 1.27, 0.9), bevel=0.008)
for y in (1.15, 1.39):
    part(cyl(0.018, 0.018, 0.08, 'y', 8), H, 'steel', place(0.1, y, 0.915), bevel=0)
    part(box(0.07, 0.04, 0.012), H, 'steel', place(0.14, y, 0.92), bevel=0)
part(tube([(0.47, 1.2, 0.915), (0.47, 1.2, 0.955), (0.47, 1.34, 0.955), (0.47, 1.34, 0.915)], 0.01), H, 'steel', bevel=0)
part(box(0.05, 0.1, 0.02), H, 'glass', place(0.3, 1.4, 0.92), bevel=0)
for y in (0.9, 1.02):
    part(tube([(0.2, y, 0.84), (0.2, y, 0.96), (0.44, y, 0.96), (0.44, y, 0.84)], 0.012), H, 'steel', bevel=0)
# right side: pioneer tools clamped to the front plate
part(tube([(0.08, 1.38, -0.918), (0.48, 1.38, -0.918)], 0.016), H, 'canvas', bevel=0)
part(box(0.15, 0.13, 0.016), H, 'steel', place(0.52, 1.38, -0.912), bevel=0.004)
part(tube([(0.08, 1.14, -0.914), (0.56, 1.14, -0.914)], 0.012), H, 'steel', bevel=0)
part(box(0.05, 0.02, 0.05), H, 'steel', place(0.56, 1.13, -0.92), bevel=0)
for x in (0.16, 0.4):
    part(box(0.035, 0.06, 0.045), H, 'steel', place(x, 1.38, -0.915), bevel=0.004)
    part(box(0.035, 0.05, 0.04), H, 'steel', place(x, 1.14, -0.912), bevel=0.004)

# engine pack on the tail: louvres in a bolted frame, a filler cap, a towing pintle
PACK = [(-1.45, 1.04), (-1.8, 1.04), (-1.92, 1.16), (-1.92, 1.56), (-1.84, 1.64), (-1.45, 1.64)]
part(cut(prism(PACK, 1.5), moved(box(0.1, 0.3, 1.0), place(-1.92, 1.36, 0))), H, 'paint', bevel=0.03, segs=3)
part(cut(box(0.04, 0.38, 1.08), box(0.1, 0.3, 1.0)), H, 'paint', place(-1.917, 1.36, 0), bevel=0.008)
for i in range(6):
    part(box(0.012, 0.06, 0.99), H, 'steel', place(-1.9, 1.24 + i * 0.048, 0, 0, 0, -0.7), bevel=0)
for bz in (-0.52, -0.26, 0, 0.26, 0.52):
    for by in (-0.17, 0.17):
        bolt(H, (-1.935, 1.36 + by, bz), (-1, 0, 0), 0.016, 0.014)
part(cyl(0.055, 0.055, 0.04, 'y', 12), H, 'steel', place(-1.68, 1.655, 0.18), bevel=0.006)
part(cyl(0.03, 0.03, 0.03, 'y', 6), H, 'bright', place(-1.68, 1.685, 0.18), bevel=0)
part(box(0.24, 0.04, 0.3), H, 'paint', place(-1.68, 1.63, -0.14), bevel=0.008)
part(tube([(-1.74, 1.646, -0.2), (-1.74, 1.672, -0.2), (-1.74, 1.672, -0.08), (-1.74, 1.646, -0.08)], 0.008), H, 'steel', bevel=0)
part(box(0.22, 0.14, 0.24), H, 'steel', place(-1.82, 1.03, 0), bevel=0.02)
part(cyl(0.04, 0.04, 0.2, 'y', 10), H, 'steel', place(-1.94, 1.03, 0), bevel=0.006)
part(box(0.12, 0.03, 0.14), H, 'steel', place(-1.9, 1.1, 0), bevel=0.006)
part(box(0.12, 0.03, 0.14), H, 'steel', place(-1.9, 0.96, 0), bevel=0.006)
# pipes from the pack up to the stacks
for s in (-1, 1):
    part(tube([(-1.7, 1.62, s * 0.4), (-1.7, 1.7, s * 0.4), (-1.6, 1.74, s * 0.4), (-1.5, 1.74, s * 0.4)], 0.035), H, 'steel', bevel=0)

# ---------------------------------------------------------------- turret

BASE = [(1.05, 0.5), (0.5, 0.84), (-0.7, 0.8), (-1.02, 0.42), (-1.02, -0.42), (-0.7, -0.8), (0.5, -0.84), (1.05, -0.5)]
ROOF = [(0.8, 0.44), (0.35, 0.66), (-0.62, 0.64), (-0.86, 0.36), (-0.86, -0.36), (-0.62, -0.64), (0.35, -0.66), (0.8, -0.44)]
Y0, Y1 = 1.76, 2.2
# the trench the gun swings in, open to the front and the sky
part(cut(loft(BASE, Y0, ROOF, Y1), moved(box(1.8, 0.7, 0.58), place(0.6, 2.15, 0))), T, 'paint', bevel=0.03, segs=3)
part(cyl(0.84, 0.84, 0.06, 'y', 48), T, 'steel', place(0, 1.742, 0), bevel=0.008)


def plate(i, s):
    """The sloped plate between corners i and i+1 on one side: a point on it, and its axes."""
    b0, b1 = Vector((BASE[i][0], Y0, s * BASE[i][1])), Vector((BASE[i + 1][0], Y0, s * BASE[i + 1][1]))
    t0, t1 = Vector((ROOF[i][0], Y1, s * ROOF[i][1])), Vector((ROOF[i + 1][0], Y1, s * ROOF[i + 1][1]))
    u = (b1 - b0).normalized()
    up = ((t0 + t1) / 2 - (b0 + b1) / 2)
    n = u.cross(up).normalized()
    if n.dot((b0 + b1) / 2 - Vector((0, 1.98, 0))) < 0:
        n = -n
    up = up - u * up.dot(u)
    return (b0 + b1) / 2, u, up.normalized(), n, up.length


def turret_side(s):
    # armour bricks on the front cheek, two rows
    mid, u, up, n, tall = plate(0, s)
    for j, row in enumerate((0.13, 0.33)):
        for k in (-0.5, 0.5):
            at = mid + u * (k * 0.27 - 0.025 * j) + up * row + n * 0.035
            part(box(0.24, 0.06, 0.17), T, 'paint', frame(at, u, n), bevel=0.012)
            bolt(T, at + n * 0.034, n, 0.016, 0.014)
    # stowage bin on the flank with a lid and latches, and smoke launchers on a bracket above it
    mid, u, up, n, tall = plate(1, s)
    at = mid + u * 0.25 + up * 0.17 + n * 0.07
    part(box(0.62, 0.17, 0.24), T, 'paint', frame(at, u, n), bevel=0.018)
    part(box(0.64, 0.19, 0.026), T, 'paint', frame(at + up * 0.128, u, n), bevel=0.008)
    for k in (-0.18, 0.18):
        part(box(0.05, 0.02, 0.08), T, 'steel', frame(at + u * k + n * 0.09 + up * 0.09, u, n), bevel=0.004)
    part(box(0.5, 0.05, 0.2), T, 'steel', place(-0.3, 2.19, s * 0.74), bevel=0.01)
    for i in range(3):
        px, turn = -0.3 + (i - 1) * 0.15, -s * (0.9 + i * 0.12)
        part(lathe([(-0.14, 0.05), (0.12, 0.05), (0.14, 0.055), (0.14, 0.04), (0.0, 0.04)], 12), T, 'steel', place(px, 2.27, s * 0.8, 0, turn, 0.45), bevel=0)
        part(cyl(0.039, 0.039, 0.01, 'x', 12), T, 'rubber', place(px, 2.27, s * 0.8, 0, turn, 0.45) @ place(0.02, 0, 0), bevel=0)
    # grab rail ahead of the bin, and lifting eyes on the roof
    a, b = mid - u * 0.5 + up * 0.14, mid - u * 0.2 + up * 0.14
    part(tube([a, a + n * 0.05, b + n * 0.05, b], 0.011), T, 'steel', bevel=0)
    eye(T, 0.62, 2.225, s * 0.36)
    eye(T, -0.74, 2.225, s * 0.3)
    # rivets along the foot of the flank
    for k in range(7):
        bolt(T, mid + u * (-0.5 + k * 0.165) + up * 0.035 + n * 0.004, n, 0.014, 0.012)


mirror_z(turret_side)

# commander's hatch on the left cheek, with three periscopes ahead of it
CX, CZ = -0.18, 0.475
part(cyl(0.18, 0.18, 0.03, 'y', 24), T, 'steel', place(CX, 2.21, CZ), bevel=0.006)
part(cyl(0.145, 0.16, 0.04, 'y', 24), T, 'paint', place(CX, 2.24, CZ), bevel=0.012)
part(torus(0.05, 0.01, 'z', 10, 6, PI), T, 'steel', place(CX, 2.258, CZ), bevel=0)
part(box(0.08, 0.04, 0.14), T, 'steel', place(CX - 0.18, 2.225, CZ), bevel=0.008)
for a in (-0.7, 0, 0.7):
    px, pz = CX + math.cos(a) * 0.26, CZ + math.sin(a) * 0.2
    part(box(0.07, 0.08, 0.13), T, 'paint', place(px, 2.235, pz, 0, -a, 0), bevel=0.01)
    part(box(0.02, 0.045, 0.1), T, 'glass', place(px + math.cos(a) * 0.034, 2.24, pz + math.sin(a) * 0.034, 0, -a, 0), bevel=0)
# gunner's sight on the right cheek, in an armoured box under a hood
part(box(0.26, 0.22, 0.24), T, 'paint', place(0.3, 2.3, -0.46), bevel=0.02)
part(box(0.02, 0.13, 0.17), T, 'glass', place(0.432, 2.31, -0.46), bevel=0)
part(box(0.12, 0.026, 0.27), T, 'paint', place(0.43, 2.417, -0.46), bevel=0.008)
for bz in (-0.1, 0.1):
    bolt(T, (0.3, 2.41, -0.46 + bz), (0, 1, 0), 0.014, 0.012)
part(tube([(0.17, 2.24, -0.46), (0.08, 2.215, -0.46), (-0.1, 2.215, -0.5)], 0.012), T, 'rubber', bevel=0)
# a flat search radar on a post behind it
part(cyl(0.05, 0.06, 0.05, 'y', 10), T, 'steel', place(-0.45, 2.22, -0.46), bevel=0.006)
part(cyl(0.026, 0.03, 0.3, 'y', 8), T, 'steel', place(-0.45, 2.36, -0.46), bevel=0)
RAD_AT = place(-0.45, 2.56, -0.46, 0, 0.5, 0)
part(box(0.05, 0.22, 0.5), T, 'steel', RAD_AT, bevel=0.01)
part(box(0.012, 0.17, 0.44), T, 'rubber', RAD_AT @ place(0.03, 0, 0), bevel=0)
for k in (-0.15, 0, 0.15):
    part(box(0.03, 0.2, 0.02), T, 'steel', RAD_AT @ place(-0.035, 0, k), bevel=0)
part(box(0.07, 0.07, 0.1), T, 'steel', place(-0.45, 2.5, -0.46, 0, 0.5, 0), bevel=0.008)
# roof behind the trench: a ventilator and a bolted cover
part(cyl(0.1, 0.12, 0.05, 'y', 16), T, 'paint', place(-0.6, 2.22, 0.0), bevel=0.01)
part(cyl(0.115, 0.115, 0.026, 'y', 16), T, 'paint', place(-0.6, 2.262, 0.0), bevel=0.008)
part(box(0.22, 0.04, 0.22), T, 'paint', place(-0.7, 2.19, -0.2), bevel=0.008)
for bx in (-0.08, 0.08):
    for bz in (-0.08, 0.08):
        bolt(T, (-0.7 + bx, 2.21, -0.2 + bz), (0, 1, 0), 0.013, 0.01)
part(cyl(0.05, 0.06, 0.03, 'y', 10), T, 'steel', place(-0.72, 2.21, 0.4), bevel=0.005)
# a rolled tarpaulin strapped across the rear plate, on two hooks
part(cyl(0.085, 0.085, 0.7, 'z', 14), T, 'canvas', place(-1.07, 1.93, 0), bevel=0.02)
for z in (-0.22, 0.22):
    part(torus(0.089, 0.01, 'z', 14, 6), T, 'rubber', place(-1.07, 1.93, z), bevel=0)
    part(box(0.16, 0.025, 0.04), T, 'steel', place(-1.04, 1.835, z), bevel=0.005)
# a fire extinguisher on the right rear quarter
mid, u, up, n, tall = plate(2, -1)
part(cyl(0.045, 0.045, 0.26, 'x', 12), T, 'red', frame(mid + up * 0.2 + n * 0.05, u, n), bevel=0.012)
part(cyl(0.018, 0.018, 0.05, 'x', 8), T, 'steel', frame(mid + up * 0.2 + n * 0.05 + u * 0.15, u, n), bevel=0)
for k in (-0.07, 0.07):
    part(box(0.02, 0.1, 0.1), T, 'steel', frame(mid + up * 0.2 + n * 0.045 + u * k, u, n), bevel=0.004)
# and a first-aid box on the left
mid, u, up, n, tall = plate(2, 1)
part(box(0.24, 0.08, 0.18), T, 'green', frame(mid + up * 0.2 + n * 0.035, u, n), bevel=0.012)
part(box(0.03, 0.09, 0.05), T, 'steel', frame(mid + up * 0.28 + n * 0.04, u, n), bevel=0.004)

# ---------------------------------------------------------------- gun (about its own pivot)

# over and under: the long barrel fires along the pivot's own line, the short one rides above it
part(cyl(0.12, 0.12, 0.5, 'z', 20), G, 'steel', place(0, 0, 0), bevel=0.01)
part(box(1.0, 0.36, 0.38), G, 'paint', place(0.58, 0.21, 0), bevel=0.03, segs=3)
part(cyl(0.09, 0.09, 0.08, 'x', 14), G, 'steel', place(0.06, 0.22, 0), bevel=0.01)
part(box(0.4, 0.04, 0.3), G, 'paint', place(0.32, 0.39, 0), bevel=0.008)
for bx in (-0.16, 0.16):
    for bz in (-0.11, 0.11):
        bolt(G, (0.32 + bx, 0.41, bz), (0, 1, 0), 0.014, 0.012)
part(torus(0.04, 0.008, 'z', 10, 6, PI), G, 'steel', place(0.32, 0.41, 0), bevel=0)
# the belt lies open on its tray before it goes under the feed cover
part(box(0.36, 0.02, 0.3), G, 'steel', place(0.74, 0.395, 0), bevel=0.004)
for i in range(6):
    part(cyl(0.019, 0.019, 0.2, 'z', 8), G, 'bright', place(0.59 + i * 0.045, 0.424, 0), bevel=0)
    part(box(0.03, 0.012, 0.05), G, 'steel', place(0.59 + i * 0.045, 0.44, 0), bevel=0)
part(box(0.16, 0.09, 0.32), G, 'paint', place(0.94, 0.43, 0), bevel=0.015)
# mantlet: a bolted plate on each flank and on top, a sight window and the port of a machine gun beside the barrels
part(prism([(1.02, -0.02), (1.1, -0.1), (1.5, -0.1), (1.62, 0.0), (1.62, 0.3), (1.44, 0.46), (1.02, 0.46)], 0.5), G, 'paint', bevel=0.03, segs=3)
for s in (-1, 1):
    part(prism([(1.08, 0.02), (1.14, -0.05), (1.46, -0.05), (1.55, 0.03), (1.55, 0.28), (1.4, 0.41), (1.08, 0.41)], 0.03), G, 'paint', place(0, 0, s * 0.258), bevel=0.008)
    for bx, by in ((1.14, 0.05), (1.14, 0.36), (1.44, 0.0), (1.5, 0.16), (1.4, 0.36)):
        bolt(G, (bx, by, s * 0.272), (0, 0, s), 0.018, 0.016)
    eye(G, 1.2, 0.492, s * 0.14, 0.035)
part(box(0.3, 0.03, 0.42), G, 'paint', place(1.21, 0.465, 0), bevel=0.008)
for bx in (1.1, 1.32):
    for bz in (-0.17, 0.0, 0.17):
        bolt(G, (bx, 0.48, bz), (0, 1, 0), 0.014, 0.012)
part(tube([(1.44, 0.462, -0.22), (1.44, 0.462, 0.22)], 0.011, 6), G, 'paint', bevel=0)
part(box(0.045, 0.5, 0.34), G, 'steel', place(1.635, 0.125, 0), bevel=0.01)
part(box(0.03, 0.11, 0.08), G, 'steel', place(1.625, 0.2, -0.2), bevel=0.006)
part(box(0.012, 0.075, 0.05), G, 'glass', place(1.642, 0.2, -0.2), bevel=0)
part(lathe([(1.6, 0.034), (1.74, 0.034), (1.74, 0.016), (1.66, 0.016)], 10), G, 'steel', place(0, 0.2, 0.2), bevel=0)
part(cyl(0.048, 0.048, 0.03, 'x', 10), G, 'steel', place(1.63, 0.2, 0.2), bevel=0.005)
# shared shroud, slotted so the barrels cool
shroud = cut(moved(box(0.75, 0.43, 0.27), place(1.925, 0.125, 0)), *[moved(box(0.075, 0.27, 0.5), place(1.72 + i * 0.115, 0.125, 0)) for i in range(5)])
part(shroud, G, 'paint', bevel=0.012)
for i in range(6):
    for y in (-0.06, 0.31):
        for z in (-0.137, 0.137):
            bolt(G, (1.66 + i * 0.115, y, z), (0, 0, z), 0.012, 0.01)
part(lathe([(1.5, 0.065), (2.5, 0.065), (2.52, 0.076), (2.6, 0.076), (2.62, 0.06), (2.98, 0.056)], 20), G, 'steel', bevel=0)
brake = lathe([(2.96, 0.06), (2.985, 0.095), (3.17, 0.095), (3.2, 0.085), (3.2, 0.05), (2.98, 0.05)], 20)
part(cut(brake, *[moved(box(0.04, 0.07, 0.4), place(x, 0, 0)) for x in (3.035, 3.095, 3.15)]), G, 'steel', bevel=0)
part(cyl(0.049, 0.049, 0.01, 'x', 16), G, 'rubber', place(2.99, 0, 0), bevel=0)
part(lathe([(1.5, 0.054), (2.4, 0.054), (2.42, 0.066), (2.5, 0.066), (2.52, 0.05), (2.86, 0.047)], 18), G, 'steel', place(0, 0.24, 0), bevel=0)
part(lathe([(2.84, 0.05), (2.87, 0.066), (3.0, 0.08), (3.0, 0.043), (2.86, 0.043)], 18), G, 'steel', place(0, 0.24, 0), bevel=0)
part(cyl(0.042, 0.042, 0.01, 'x', 14), G, 'rubber', place(2.87, 0.24, 0), bevel=0)
# a clamp keeps the two barrels in line, and a gas tube runs between them
part(box(0.07, 0.41, 0.2), G, 'steel', place(2.56, 0.115, 0), bevel=0.015)
for y in (-0.05, 0.12, 0.28):
    for z in (-0.102, 0.102):
        bolt(G, (2.56, y, z), (0, 0, z), 0.014, 0.012)
part(cyl(0.02, 0.02, 0.3, 'x', 8), G, 'steel', place(2.44, 0.125, 0.07), bevel=0)
part(box(0.07, 0.04, 0.05), G, 'steel', place(3.1, 0.11, 0), bevel=0.006)

# ---------------------------------------------------------------- out

shade = [moved(box(16, 0.1, 12), place(0, -0.05, 0))]
# the thighs shade the hips they turn on
for f in (-1, 1):
    for s in (-1, 1):
        a, b = Vector((f * 1.05, 1.2, s * 0.95)), Vector((f * 1.75, 1.75, s * 1.6))
        d = (b - a).normalized()
        shade.append(moved(box((b - a).length * 0.7, 0.3, 0.26), frame(a + (b - a) * 0.6, d, (0, 1, 0))))
finish(OUT, 'walker', occluders=shade, gun_at=(0.0, 1.8, 0.0))
