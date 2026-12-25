"""
The Wedge: a low tracked battle tank. Run with

    blender --background --python tools/blender/wedge.py -- public/models

The running gear (wheels, sprockets, every track link) is not here: it turns and runs in the game, so the game
builds it. Sizes follow `wedge()` in src/client/scene/vehicles.ts so the two fit each other: tracks at z = +-1.32,
turret ring at y = 1.285, gun pivot at y = 1.8, muzzle 3.2 ahead of the pivot.
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa
from mathutils import Vector

OUT = os.path.abspath(sys.argv[sys.argv.index('--') + 1])
reset()
H, T, G = 'hull', 'turret', 'gun'
PI = math.pi

# ---------------------------------------------------------------- hull

part(prism([(-2.3, 0.42), (2.0, 0.42), (2.55, 0.78), (1.908, 1.0), (-2.3, 1.0)], 1.95), H, 'paint', bevel=0.03, segs=3)
# the upper hull reaches out over the tracks; the engine breathes through two sunken grilles
upper = prism([(-2.45, 1.0), (1.908, 1.0), (1.15, 1.27), (-2.33, 1.27), (-2.45, 1.15)], 3.34)
part(cut(upper, *[moved(box(0.98, 0.2, 0.74), place(-1.61, 1.27, s * 0.55)) for s in (-1, 1)]), H, 'paint', bevel=0.03, segs=3)
part(cyl(1.05, 1.05, 0.07, 'y', 48), H, 'steel', place(0, 1.305, 0), bevel=0.012)

# the glacis: everything on it is laid along its slope
FWD, NRM = (0.9438, -0.3303, 0.0), (0.3303, 0.9438, 0.0)


def on_glacis(t, lift, z):
    """A placement on the front plate: t runs from the nose (0) up to the roof (1)."""
    return frame((2.55 - 1.4 * t + 0.3303 * lift, 0.78 + 0.49 * t + 0.9438 * lift, z), FWD, NRM)


part(box(0.6, 0.04, 1.56), H, 'paint', on_glacis(0.27, 0.02, 0), bevel=0.012)
for z in (-0.7, -0.42, -0.14, 0.14, 0.42, 0.7):
    for t in (0.1, 0.44):
        part(cyl(0.028, 0.028, 0.03, 'y', 6), H, 'bright', on_glacis(t, 0.05, z), bevel=0)
# driver's hatch with three periscopes ahead of it
part(cyl(0.3, 0.3, 0.03, 'y', 28), H, 'steel', on_glacis(0.78, 0.015, 0.38), bevel=0.008)
part(cyl(0.25, 0.27, 0.05, 'y', 28), H, 'paint', on_glacis(0.78, 0.05, 0.38), bevel=0.014)
part(box(0.1, 0.05, 0.2), H, 'steel', on_glacis(0.99, 0.03, 0.38), bevel=0.008)
part(torus(0.07, 0.012, 'z', 12, 6, PI), H, 'steel', on_glacis(0.78, 0.075, 0.38), bevel=0)
for z in (0.16, 0.38, 0.6):
    part(box(0.11, 0.075, 0.18), H, 'paint', on_glacis(0.535, 0.035, z), bevel=0.012)
    part(box(0.02, 0.045, 0.14), H, 'glass', on_glacis(0.572, 0.04, z), bevel=0)
# spare track links strapped down on the other side
for i in range(4):
    part(box(0.13, 0.06, 0.5), H, 'steel', on_glacis(0.56 + i * 0.105, 0.03, -0.5), bevel=0.01)
    for dz in (-0.14, 0.14):
        part(box(0.05, 0.06, 0.07), H, 'steel', on_glacis(0.56 + i * 0.105, 0.085, -0.5 + dz), bevel=0.008)
part(box(0.5, 0.012, 0.04), H, 'steel', on_glacis(0.72, 0.066, -0.72), bevel=0)
part(box(0.5, 0.012, 0.04), H, 'steel', on_glacis(0.72, 0.066, -0.28), bevel=0)


def side(s):
    z = s * 1.32
    # mudguards curl down over the ends of the track, each with a rubber flap
    top = [(1.8, 1.035), (2.2, 1.03), (2.45, 0.985), (2.65, 0.875), (2.78, 0.7)]
    part(prism(top + [(x - 0.022, y - 0.025) for x, y in reversed(top)], 0.7), H, 'paint', place(0, 0, z), bevel=0.008)
    part(box(0.02, 0.22, 0.68), H, 'rubber', place(2.785, 0.6, z, 0, 0, 0.12), bevel=0.006)
    back = [(-2.3, 1.03), (-2.5, 1.02), (-2.66, 0.93), (-2.76, 0.74)]
    part(prism(back + [(x + 0.02, y - 0.026) for x, y in reversed(back)], 0.7), H, 'paint', place(0, 0, z), bevel=0.008)
    part(box(0.02, 0.26, 0.66), H, 'rubber', place(-2.775, 0.62, z, 0, 0, -0.1), bevel=0.006)
    # side skirts: five plates hung from the sponson, each a little out of line with the next
    for i in range(5):
        x = -1.8 + i * 0.9
        lean = s * (0.012 + 0.02 * ((i * 7) % 3) / 2)
        plate = prism([(-0.43, -0.19), (-0.37, -0.25), (0.37, -0.25), (0.43, -0.19), (0.43, 0.25), (-0.43, 0.25)], 0.04)
        part(plate, H, 'paint', place(x, 0.76, s * 1.69, lean, 0, 0), bevel=0.01)
        for bx in (-0.33, 0, 0.33):
            part(cyl(0.028, 0.028, 0.035, 'z', 6), H, 'bright', place(x + bx, 0.94, s * 1.716), bevel=0)
        for bx in (-0.33, 0.33):
            part(cyl(0.022, 0.022, 0.03, 'z', 6), H, 'bright', place(x + bx, 0.62, s * 1.716), bevel=0)
        part(box(0.84, 0.13, 0.018), H, 'rubber', place(x, 0.47, s * 1.69), bevel=0)
    # sunken engine grille: a bolted frame and a row of louvres
    part(cut(box(1.14, 0.03, 0.9), box(0.98, 0.2, 0.74)), H, 'paint', place(-1.61, 1.283, s * 0.55), bevel=0.008)
    for i in range(9):
        part(box(0.03, 0.085, 0.72), H, 'steel', place(-2.05 + i * 0.11, 1.215, s * 0.55, 0, 0, 0.6), bevel=0)
    for bx in (-0.52, 0, 0.52):
        for bz in (-0.41, 0.41):
            part(cyl(0.024, 0.024, 0.02, 'y', 6), H, 'bright', place(-1.61 + bx, 1.305, s * 0.55 + bz), bevel=0)
    # headlight on a post, behind a guard
    lx, ly, lz = 2.28, 1.12, s * 0.82
    part(box(0.06, 0.24, 0.06), H, 'steel', place(lx - 0.02, 0.99, lz), bevel=0.01)
    part(cyl(0.13, 0.105, 0.17, 'x', 18), H, 'steel', place(lx, ly, lz), bevel=0.012)
    part(cyl(0.105, 0.105, 0.02, 'x', 18), H, 'lamp', place(lx + 0.085, ly, lz), bevel=0)
    part(tube([(lx + 0.05, ly - 0.16, lz), (lx + 0.15, ly - 0.14, lz), (lx + 0.17, ly, lz), (lx + 0.15, ly + 0.14, lz), (lx + 0.05, ly + 0.16, lz)], 0.011), H, 'steel', bevel=0)
    part(tube([(lx + 0.05, ly, lz - 0.16), (lx + 0.15, ly, lz - 0.14), (lx + 0.17, ly, lz), (lx + 0.15, ly, lz + 0.14), (lx + 0.05, ly, lz + 0.16)], 0.011), H, 'steel', bevel=0)
    # tow points, front and rear
    part(box(0.16, 0.13, 0.07), H, 'steel', place(2.3, 0.6, s * 0.6), bevel=0.012)
    part(torus(0.085, 0.028, 'z', 16, 8), H, 'steel', place(2.42, 0.56, s * 0.6), bevel=0)
    part(box(0.14, 0.13, 0.07), H, 'steel', place(-2.33, 0.62, s * 0.62), bevel=0.012)
    part(torus(0.085, 0.028, 'z', 16, 8), H, 'steel', place(-2.43, 0.58, s * 0.62), bevel=0)
    # exhaust and tail light on the rear plate
    part(cyl(0.1, 0.1, 0.32, 'x', 16), H, 'steel', place(-2.56, 1.08, s * 1.22), bevel=0.01)
    part(cyl(0.075, 0.075, 0.02, 'x', 16), H, 'rubber', place(-2.715, 1.08, s * 1.22), bevel=0)
    part(box(0.05, 0.11, 0.16), H, 'steel', place(-2.46, 1.08, s * 1.5), bevel=0.01)
    part(cyl(0.045, 0.045, 0.03, 'x', 12), H, 'red', place(-2.49, 1.08, s * 1.5), bevel=0)
    # fuel drum in a cradle
    part(cyl(0.25, 0.25, 0.85, 'z', 24), H, 'paint', place(-2.76, 1.0, s * 0.5), bevel=0.025)
    part(cyl(0.05, 0.05, 0.04, 'z', 10), H, 'steel', place(-2.76, 1.12, s * 0.94), bevel=0.006)
    for k in (-0.28, 0, 0.28):
        part(torus(0.255, 0.013, 'z', 24, 6), H, 'steel', place(-2.76, 1.0, s * 0.5 + k), bevel=0)
    for k in (-0.3, 0.3):
        part(box(0.36, 0.04, 0.05), H, 'steel', place(-2.6, 0.74, s * 0.5 + k), bevel=0.008)
    # lifting eyes at the corners of the roof
    for x in (1.0, -2.2):
        part(torus(0.05, 0.016, 'z', 12, 6), H, 'steel', place(x, 1.3, s * 1.05), bevel=0)


mirror_z(side)

# rear: towing pintle
part(box(0.3, 0.2, 0.3), H, 'steel', place(-2.38, 0.68, 0), bevel=0.02)
part(cyl(0.05, 0.05, 0.16, 'y', 10), H, 'steel', place(-2.56, 0.68, 0), bevel=0.008)
# left sponson: a long stowage bin with a lid and latches
part(box(1.3, 0.17, 0.52), H, 'paint', place(-0.1, 1.355, 1.37), bevel=0.02)
part(box(1.33, 0.025, 0.55), H, 'paint', place(-0.1, 1.45, 1.37), bevel=0.01)
for x in (-0.5, 0.3):
    part(box(0.06, 0.09, 0.02), H, 'steel', place(x, 1.4, 1.645), bevel=0.005)
    part(tube([(x - 0.1, 1.465, 1.25), (x - 0.1, 1.5, 1.25), (x + 0.1, 1.5, 1.25), (x + 0.1, 1.465, 1.25)], 0.01), H, 'steel', bevel=0)
part(box(0.5, 0.15, 0.4), H, 'paint', place(1.0, 1.345, 1.4), bevel=0.02)
part(box(0.52, 0.02, 0.42), H, 'paint', place(1.0, 1.43, 1.4), bevel=0.008)
# right sponson: tow cable, shovel, a crate under straps
part(tube([(-1.0, 1.295, -1.2), (0.9, 1.295, -1.2), (1.05, 1.295, -1.36), (0.9, 1.295, -1.52), (-1.0, 1.295, -1.52), (-1.15, 1.295, -1.36)], 0.022, closed=True), H, 'steel', bevel=0)
for x in (-0.6, 0.5):
    part(box(0.05, 0.03, 0.42), H, 'steel', place(x, 1.31, -1.36), bevel=0.006)
part(tube([(-0.7, 1.31, -1.36), (0.25, 1.31, -1.36)], 0.02), H, 'canvas', bevel=0)
part(box(0.28, 0.018, 0.2), H, 'steel', place(0.38, 1.3, -1.36), bevel=0.006)
part(box(0.7, 0.2, 0.36), H, 'canvas', place(-1.75, 1.37, -1.42), bevel=0.02)
for x in (-1.95, -1.55):
    part(box(0.05, 0.215, 0.38), H, 'steel', place(x, 1.372, -1.42), bevel=0.004)

# ---------------------------------------------------------------- turret

BASE = [(1.6, 0.46), (0.62, 1.16), (-1.1, 1.08), (-1.68, 0.62), (-1.68, -0.62), (-1.1, -1.08), (0.62, -1.16), (1.6, -0.46)]
ROOF = [(1.22, 0.4), (0.45, 0.9), (-1.0, 0.86), (-1.46, 0.5), (-1.46, -0.5), (-1.0, -0.86), (0.45, -0.9), (1.22, -0.4)]
Y0, Y1 = 1.36, 1.95
part(loft(BASE, Y0, ROOF, Y1), T, 'paint', bevel=0.04, segs=3)
part(cyl(1.0, 1.0, 0.07, 'y', 48), T, 'steel', place(0, 1.335, 0), bevel=0.01)


def plate(i, s):
    """The sloped plate between corners i and i+1 on one side: a point on it, and its axes."""
    b0, b1 = Vector((BASE[i][0], Y0, s * BASE[i][1])), Vector((BASE[i + 1][0], Y0, s * BASE[i + 1][1]))
    t0, t1 = Vector((ROOF[i][0], Y1, s * ROOF[i][1])), Vector((ROOF[i + 1][0], Y1, s * ROOF[i + 1][1]))
    u = (b1 - b0).normalized()
    up = ((t0 + t1) / 2 - (b0 + b1) / 2)
    n = u.cross(up).normalized()
    if n.dot((b0 + b1) / 2 - Vector((0, 1.65, 0))) < 0:
        n = -n
    up = up - u * up.dot(u)
    return (b0 + b1) / 2, u, up.normalized(), n, up.length


def turret_side(s):
    # reactive armour bricks on the front cheek, two rows
    mid, u, up, n, tall = plate(0, s)
    for j, row in enumerate((0.19, 0.43)):
        for k in (-1, 0, 1):
            at = mid + u * (k * 0.29 - 0.03 * j) + up * row + n * 0.045
            part(box(0.26, 0.07, 0.2), T, 'paint', frame(at, u, n), bevel=0.012)
            part(cyl(0.02, 0.02, 0.02, 'y', 6), T, 'bright', frame(at + n * 0.04, u, n), bevel=0)
    # smoke launchers on a bracket
    part(box(0.62, 0.06, 0.24), T, 'steel', place(0.1, 1.74, s * 1.05), bevel=0.012)
    for i in range(4):
        px, turn = 0.1 + (i - 1.5) * 0.15, -s * (0.9 + i * 0.12)
        part(cyl(0.055, 0.055, 0.28, 'x', 12), T, 'steel', place(px, 1.84, s * 1.13, 0, turn, 0.45), bevel=0.006)
        part(cyl(0.04, 0.04, 0.02, 'x', 12), T, 'rubber', place(px + 0.08, 1.9, s * 1.23, 0, turn, 0.45), bevel=0)
    # a bin on the rear quarter and a rail above it
    part(box(0.72, 0.3, 0.17), T, 'paint', place(-0.72, 1.6, s * 1.08, 0, s * 0.046, 0), bevel=0.02)
    part(box(0.74, 0.02, 0.19), T, 'paint', place(-0.72, 1.76, s * 1.08, 0, s * 0.046, 0), bevel=0.006)
    for x in (-0.95, -0.5):
        part(box(0.05, 0.08, 0.02), T, 'steel', place(x, 1.72, s * 1.172), bevel=0.004)
    part(tube([(-1.0, 1.88, s * 0.93), (-1.0, 1.93, s * 0.99), (0.3, 1.93, s * 1.03), (0.3, 1.88, s * 0.97)], 0.014), T, 'steel', bevel=0)
    for x, z in ((1.0, 0.3), (-1.3, 0.42)):
        part(torus(0.05, 0.015, 'z', 12, 6), T, 'steel', place(x, 1.965, s * z), bevel=0)


mirror_z(turret_side)

# commander's cupola: a ring of periscopes under a domed lid, with a machine gun on its rim
CX, CZ = -0.35, -0.4
part(cyl(0.36, 0.41, 0.2, 'y', 28), T, 'paint', place(CX, 2.05, CZ), bevel=0.015)
for i in range(8):
    a = i / 8 * 2 * PI
    part(box(0.07, 0.09, 0.17), T, 'paint', place(CX + math.cos(a) * 0.385, 2.1, CZ + math.sin(a) * 0.385, 0, -a, 0), bevel=0.01)
    part(box(0.02, 0.05, 0.13), T, 'glass', place(CX + math.cos(a) * 0.423, 2.1, CZ + math.sin(a) * 0.423, 0, -a, 0), bevel=0)
part(torus(0.33, 0.025, 'y', 28, 8), T, 'steel', place(CX, 2.15, CZ), bevel=0)
part(cyl(0.29, 0.31, 0.04, 'y', 28), T, 'paint', place(CX, 2.17, CZ), bevel=0.012)
part(cyl(0.2, 0.29, 0.025, 'y', 28), T, 'paint', place(CX, 2.2, CZ), bevel=0.008)
part(torus(0.07, 0.012, 'z', 12, 6, PI), T, 'steel', place(CX, 2.21, CZ), bevel=0)
part(box(0.1, 0.05, 0.2), T, 'steel', place(CX - 0.32, 2.17, CZ), bevel=0.008)
MX, MY, MZ = CX + 0.42, 2.1, CZ
part(cyl(0.04, 0.05, 0.3, 'y', 10), T, 'steel', place(MX, MY + 0.15, MZ), bevel=0.006)
part(box(0.5, 0.11, 0.09), T, 'steel', place(MX + 0.05, MY + 0.34, MZ), bevel=0.014)
part(cyl(0.04, 0.04, 0.3, 'x', 10), T, 'steel', place(MX + 0.45, MY + 0.35, MZ), bevel=0.006)
part(cyl(0.02, 0.022, 0.75, 'x', 8), T, 'steel', place(MX + 0.6, MY + 0.35, MZ), bevel=0)
part(cyl(0.03, 0.03, 0.07, 'x', 8), T, 'steel', place(MX + 0.97, MY + 0.35, MZ), bevel=0)
part(box(0.2, 0.16, 0.12), T, 'green', place(MX + 0.05, MY + 0.26, MZ + 0.11), bevel=0.012)
part(box(0.03, 0.14, 0.03), T, 'steel', place(MX - 0.22, MY + 0.3, MZ), bevel=0.006)
# loader's hatch
part(cyl(0.3, 0.3, 0.025, 'y', 28), T, 'steel', place(-0.3, 1.96, 0.42), bevel=0.006)
part(cyl(0.26, 0.26, 0.04, 'y', 28), T, 'paint', place(-0.3, 1.985, 0.42), bevel=0.012)
part(torus(0.07, 0.012, 'z', 12, 6, PI), T, 'steel', place(-0.3, 2.005, 0.42), bevel=0)
part(box(0.1, 0.045, 0.18), T, 'steel', place(-0.6, 1.975, 0.42), bevel=0.008)
# gunner's sight in an armoured box, and the commander's own
part(box(0.34, 0.26, 0.3), T, 'paint', place(0.6, 2.08, 0.5), bevel=0.025)
part(box(0.02, 0.15, 0.2), T, 'glass', place(0.775, 2.09, 0.5), bevel=0)
part(box(0.12, 0.02, 0.34), T, 'paint', place(0.78, 2.215, 0.5), bevel=0.006)
part(cyl(0.1, 0.1, 0.24, 'y', 16), T, 'steel', place(0.5, 2.07, -0.02), bevel=0.012)
part(box(0.02, 0.1, 0.11), T, 'glass', place(0.6, 2.11, -0.02), bevel=0)
part(cyl(0.115, 0.115, 0.02, 'y', 16), T, 'steel', place(0.5, 2.2, -0.02), bevel=0.006)
# roof: ventilator, a bolted access plate, a wind sensor
part(cyl(0.13, 0.16, 0.06, 'y', 18), T, 'paint', place(-0.95, 1.98, 0.3), bevel=0.012)
part(cyl(0.15, 0.15, 0.02, 'y', 18), T, 'paint', place(-0.95, 2.03, 0.3), bevel=0.006)
part(box(0.4, 0.015, 0.36), T, 'paint', place(-1.12, 1.957, -0.22), bevel=0.005)
for bx in (-0.16, 0.16):
    for bz in (-0.14, 0.14):
        part(cyl(0.02, 0.02, 0.02, 'y', 6), T, 'bright', place(-1.12 + bx, 1.97, -0.22 + bz), bevel=0)
part(cyl(0.012, 0.014, 0.5, 'y', 6), T, 'steel', place(0.2, 2.2, 0.55), bevel=0)
part(box(0.14, 0.02, 0.02), T, 'steel', place(0.2, 2.45, 0.55), bevel=0)
# rear stowage rack, loaded
for y in (1.45, 1.68, 1.9):
    part(tube([(-1.45, y, -0.66), (-2.12, y, -0.56), (-2.12, y, 0.56), (-1.45, y, 0.66)], 0.018), T, 'steel', bevel=0)
for z in (-0.56, -0.28, 0, 0.28, 0.56):
    part(tube([(-2.12, 1.45, z), (-2.12, 1.9, z)], 0.014), T, 'steel', bevel=0)
part(box(0.52, 0.02, 1.16), T, 'steel', place(-1.87, 1.44, 0), bevel=0.004)
part(cyl(0.14, 0.14, 0.66, 'z', 14), T, 'canvas', place(-1.9, 1.6, 0.22), bevel=0.03)
for k in (-0.2, 0.2):
    part(torus(0.145, 0.012, 'z', 14, 6), T, 'rubber', place(-1.9, 1.6, 0.22 + k), bevel=0)
part(box(0.32, 0.3, 0.38), T, 'canvas', place(-1.9, 1.6, -0.36), bevel=0.02)
part(box(0.33, 0.04, 0.05), T, 'steel', place(-1.9, 1.6, -0.36), bevel=0)
part(box(0.2, 0.42, 0.3), T, 'green', place(-1.78, 1.66, -0.02, 0, 0.1, 0), bevel=0.04)
part(cyl(0.035, 0.035, 0.06, 'y', 8), T, 'steel', place(-1.78, 1.9, 0.06), bevel=0)

# ---------------------------------------------------------------- gun (about its own pivot)

part(prism([(0.95, -0.34), (1.5, -0.3), (1.72, -0.12), (1.72, 0.12), (1.5, 0.3), (0.95, 0.34)], 0.86), G, 'paint', bevel=0.04, segs=3)
for y in (-0.2, 0.2):
    for z in (-0.33, 0.33):
        part(cyl(0.03, 0.03, 0.03, 'x', 6), G, 'bright', frame((1.62, y, z), (0.0, 1.0, 0.0), (0.77, 0.64 if y > 0 else -0.64, 0.0)), bevel=0)
# canvas dust cover gathered round the root of the barrel
part(lathe([(1.7, 0.27), (1.75, 0.27), (1.79, 0.22), (1.83, 0.24), (1.87, 0.195), (1.91, 0.21), (1.95, 0.165), (2.0, 0.15)], 24), G, 'canvas', bevel=0, smooth=80)
# the barrel: sleeve, fume extractor, a slight taper to the muzzle, and a bore you can look down
part(lathe([(1.6, 0.128), (2.1, 0.128), (2.12, 0.155), (2.15, 0.168), (2.55, 0.168), (2.58, 0.155), (2.6, 0.122), (2.64, 0.116), (3.03, 0.106), (3.045, 0.128), (3.2, 0.128), (3.2, 0.082), (3.02, 0.082)], 32), G, 'paint', bevel=0)
part(cyl(0.081, 0.081, 0.01, 'x', 24), G, 'rubber', place(3.03, 0, 0), bevel=0)
for x in (2.2, 2.5):
    part(torus(0.171, 0.01, 'x', 32, 6), G, 'steel', place(x, 0, 0), bevel=0)
for x in (2.78, 2.92):
    part(torus(0.112, 0.005, 'x', 32, 6), G, 'paint', place(x, 0, 0), bevel=0)
part(box(0.09, 0.06, 0.05), G, 'steel', place(3.1, 0.15, 0), bevel=0.008)
part(cyl(0.03, 0.03, 0.22, 'x', 10), G, 'steel', place(1.78, 0.0, 0.3), bevel=0.004)
part(cyl(0.045, 0.045, 0.02, 'x', 12), G, 'rubber', place(1.726, 0.06, -0.28), bevel=0)

# ---------------------------------------------------------------- out

shade = [moved(box(5.1, 0.98, 0.6), place(0.02, 0.49, s * 1.32)) for s in (-1, 1)] + [moved(box(16, 0.1, 12), place(0, -0.05, 0))]
finish(OUT, 'wedge', occluders=shade, gun_at=(0.0, 1.8, 0.0))
