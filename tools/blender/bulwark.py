"""
The Bulwark: a heavy tracked siege gun behind a dozer blade. Run with

    blender --background --python tools/blender/bulwark.py -- public/models

The running gear (wheels, sprockets, every track link) is not here: it turns and runs in the game, so the game
builds it. Sizes follow `bulwark()` in src/client/scene/vehicles.ts so the two fit each other: tracks at z = +-1.36
reaching from x = -2.55 to 2.45 and up to y = 1.02, turret ring at y = 1.5, gun pivot at y = 1.8, muzzle 3.2 ahead
of the pivot.

The turret turns and the gun lifts, so the hull's roof stays nearly bare inside the turret's reach (nothing above
1.49 within 1.9 of the middle) and the tall things stand at its corners; on the turret roof the strip the breech
swings up through (ahead of the middle, half a metre to each side) is left clear as well.
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa
from mathutils import Matrix, Vector

OUT = os.path.abspath(sys.argv[sys.argv.index('--') + 1])
reset()
H, T, G = 'hull', 'turret', 'gun'
PI = math.pi


def sbox(w, h, d, group, mat, m, b=0.008):
    """A small fitting: one cut along each corner is enough at its size."""
    return part(box(w, h, d), group, mat, m, bevel=b, segs=1)


def bolt(group, x, y, z, axis='y', r=0.022, h=0.024):
    part(cyl(r, r, h, axis, 6), group, 'bright', place(x, y, z), bevel=0)


def span(p0, p1):
    """A placement for a rod from one point to another, and how long it is."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    side = Vector((0, 0, 1)) if abs(d.normalized().z) < 0.9 else Vector((0, 1, 0))
    return frame((p0 + p1) / 2, d, side), d.length


def rod(p0, p1, r, group, mat, seg=12, bevel=0.0):
    m, length = span(p0, p1)
    part(cyl(r, r, length, 'x', seg), group, mat, m, bevel=bevel, segs=1)


def weld(points, group):
    """A bead of weld along a joint."""
    part(tube(points, 0.011, 4), group, 'paint', bevel=0)


def handle(group, x, y, z, ry=0.0, R=0.06):
    part(torus(R, 0.011, 'z', 10, 6, PI), group, 'steel', place(x, y, z, 0, ry, 0), bevel=0)


# ---------------------------------------------------------------- hull

# the tub between the tracks, and a wide upper hull that reaches out over them
part(prism([(-2.4, 0.42), (2.0, 0.42), (2.45, 0.85), (2.348, 1.1), (-2.4, 1.1)], 2.0), H, 'paint', bevel=0.03, segs=3)
upper = prism([(-2.4, 1.08), (2.356, 1.08), (2.2, 1.46), (-2.4, 1.46)], 3.42)
part(cut(upper, *[moved(box(0.9, 0.16, 0.7), place(-1.6, 1.46, s * 0.5)) for s in (-1, 1)]), H, 'paint', bevel=0.03, segs=3)
weld([(2.362, 1.09, -0.98), (2.362, 1.09, 0.98)], H)
# turret race, bolted down
part(cyl(1.0, 1.0, 0.06, 'y', 36), H, 'steel', place(0, 1.49, 0), bevel=0.01, segs=1)
for i in range(18):
    a = (i + 0.5) / 18 * 2 * PI
    bolt(H, math.cos(a) * 1.07, 1.466, math.sin(a) * 1.07, 'y', 0.02, 0.02)

# the steep front plate: everything on it is laid along its slope
FU, FN = (0.380, -0.925, 0.0), (0.925, 0.380, 0.0)


def on_front(t, lift, z):
    """A placement on the front plate: t runs from its foot (0) up to the roof (1)."""
    return frame((2.356 - 0.156 * t + 0.925 * lift, 1.08 + 0.38 * t + 0.380 * lift, z), FU, FN)


# a slab of extra armour bolted over the middle
part(box(0.27, 0.05, 1.04), H, 'paint', on_front(0.52, 0.025, 0), bevel=0.012)
for z in (-0.45, -0.15, 0.15, 0.45):
    for t in (0.3, 0.74):
        part(cyl(0.024, 0.024, 0.024, 'y', 6), H, 'bright', on_front(t, 0.058, z), bevel=0)
for i in range(6):
    for s in (-1, 1):
        part(cyl(0.022, 0.022, 0.022, 'y', 6), H, 'bright', on_front(0.9, 0.008, s * (0.86 + i * 0.15)), bevel=0)

# driver's hatch, kept almost flush so the gun clears it, with three periscopes at the front edge
part(cyl(0.28, 0.28, 0.018, 'y', 28), H, 'steel', place(1.5, 1.468, -0.5), bevel=0.005, segs=1)
part(cyl(0.22, 0.23, 0.012, 'y', 28), H, 'paint', place(1.5, 1.482, -0.5), bevel=0.004, segs=1)
sbox(0.1, 0.026, 0.2, H, 'steel', place(1.2, 1.472, -0.5), 0.005)
for z in (-0.7, -0.5, -0.3):
    sbox(0.13, 0.09, 0.17, H, 'paint', place(2.03, 1.5, z), 0.012)
    part(box(0.02, 0.048, 0.13), H, 'glass', place(2.097, 1.51, z, 0, 0, -0.15), bevel=0)
# engine deck: an access plate between the grilles, a fan cowl and two filler caps behind them
part(box(0.86, 0.012, 0.2), H, 'paint', place(-1.6, 1.465, 0), bevel=0.004, segs=1)
for x in (-1.95, -1.6, -1.25):
    for z in (-0.07, 0.07):
        bolt(H, x, 1.474, z, 'y', 0.016, 0.014)
part(cyl(0.2, 0.23, 0.05, 'y', 24), H, 'paint', place(-2.2, 1.485, 0), bevel=0.012)
part(cyl(0.17, 0.17, 0.015, 'y', 24), H, 'steel', place(-2.2, 1.515, 0), bevel=0)
for i in range(5):
    part(box(0.3, 0.012, 0.02), H, 'steel', place(-2.2, 1.527, -0.1 + i * 0.05), bevel=0)
for z in (-0.5, 0.5):
    part(cyl(0.06, 0.07, 0.04, 'y', 12), H, 'steel', place(-2.25, 1.48, z), bevel=0.006, segs=1)
    part(box(0.1, 0.015, 0.025), H, 'red', place(-2.25, 1.506, z), bevel=0)

# the blade: a curved mouldboard with a bolted wear edge, wings at its ends and ribs behind
FACE = [(3.04, 0.06), (2.95, 0.25), (2.90, 0.5), (2.90, 0.75), (2.95, 1.0), (3.03, 1.18), (3.10, 1.25)]
BACK = [(3.05, 1.3), (2.97, 1.22), (2.89, 1.01), (2.84, 0.75), (2.84, 0.5), (2.89, 0.25), (2.98, 0.06)]
part(prism(FACE + BACK, 3.5), H, 'paint', bevel=0.012)
EU, EN = (0.428, -0.904, 0.0), (0.904, 0.428, 0.0)
for k in (-1, 0, 1):
    part(box(0.24, 0.035, 1.16), H, 'steel', frame((3.016, 0.138, k * 1.17), EU, EN), bevel=0.008, segs=1)
    for j in range(4):
        part(cyl(0.026, 0.026, 0.02, 'y', 6), H, 'bright', frame((3.0 + 0.904 * 0.04, 0.17 + 0.428 * 0.04, k * 1.17 + (j - 1.5) * 0.28), EU, EN), bevel=0)
for s in (-1, 1):
    part(prism([(2.86, 0.05), (3.1, 0.03), (3.16, 1.27), (3.02, 1.31)], 0.05), H, 'paint', place(0, 0, s * 1.775), bevel=0.01)
RIB = [(2.91, 0.25), (2.86, 0.5), (2.86, 0.75), (2.91, 1.01), (2.77, 0.97), (2.75, 0.62), (2.77, 0.3)]
for z in (-1.55, -0.81, -0.59, -0.2, 0.2, 0.59, 0.81, 1.55):
    part(prism(RIB, 0.05), H, 'steel', place(0, 0, z), bevel=0.008, segs=1)
part(box(0.1, 0.1, 3.4), H, 'paint', place(2.80, 0.5, 0), bevel=0.012)
part(box(0.09, 0.09, 3.4), H, 'paint', place(2.845, 0.93, 0), bevel=0.012)
part(tube([(3.075, 1.31, -1.74), (3.075, 1.31, 1.74)], 0.022), H, 'steel', bevel=0)


def blade_gear(s):
    z = s * 0.7
    # a short push arm from the nose to the blade, pinned at both ends
    for dz in (-0.085, 0.085):
        part(prism([(2.15, 0.5), (2.38, 0.56), (2.4, 0.66), (2.3, 0.74)], 0.035), H, 'steel', place(0, 0, z + dz), bevel=0.008, segs=1)
    part(box(0.5, 0.13, 0.12), H, 'steel', place(2.535, 0.535, z, 0, 0, -0.393), bevel=0.015)
    for x, y in ((2.33, 0.62), (2.75, 0.445)):
        part(cyl(0.045, 0.045, 0.3, 'z', 12), H, 'bright', place(x, y, z), bevel=0.006, segs=1)
    # the ram that lifts it: body, polished rod, an eye at each end and its hoses
    top, foot = Vector((2.37, 1.3, z)), Vector((2.79, 0.93, z))
    d = (foot - top).normalized()
    for dz in (-0.07, 0.07):
        part(box(0.2, 0.12, 0.03), H, 'steel', on_front(0.56, 0.05, z + dz), bevel=0.008, segs=1)
    part(cyl(0.032, 0.032, 0.2, 'z', 10), H, 'bright', place(top.x, top.y, z), bevel=0.005, segs=1)
    part(cyl(0.05, 0.05, 0.1, 'z', 12), H, 'steel', place(top.x, top.y, z), bevel=0.008, segs=1)
    rod(top + d * 0.03, top + d * 0.34, 0.058, H, 'steel', 14, 0.008)
    rod(top + d * 0.33, top + d * 0.36, 0.066, H, 'steel', 14, 0.006)
    rod(top + d * 0.34, foot - d * 0.03, 0.03, H, 'bright', 12)
    part(cyl(0.05, 0.05, 0.08, 'z', 12), H, 'steel', place(foot.x, foot.y, z), bevel=0.008, segs=1)
    part(cyl(0.03, 0.03, 0.3, 'z', 10), H, 'bright', place(foot.x, foot.y, z), bevel=0.005, segs=1)
    for k, dz in ((0.08, 0.1), (0.3, 0.13)):
        a = top + d * k
        part(tube([(a.x, a.y + 0.05, z + s * 0.03), (a.x + 0.03, a.y + 0.12, z + s * dz), (2.3, 1.4, z + s * dz), (2.24, 1.39, z + s * dz)], 0.013, 4), H, 'rubber', bevel=0)
    # tow shackle on the nose
    sbox(0.14, 0.12, 0.06, H, 'steel', place(2.3, 0.72, s * 0.3), 0.012)
    part(torus(0.07, 0.022, 'z', 14, 6), H, 'steel', place(2.4, 0.68, s * 0.3), bevel=0)


mirror_z(blade_gear)


def side(s):
    z = s * 1.37
    # mudguards curl down over the ends of the track, each with a rubber flap
    top = [(2.2, 1.105), (2.42, 1.095), (2.56, 1.02), (2.65, 0.9), (2.68, 0.78)]
    part(prism(top + [(x - 0.02, y - 0.026) for x, y in reversed(top)], 0.68), H, 'paint', place(0, 0, z), bevel=0.008, segs=1)
    part(box(0.02, 0.2, 0.66), H, 'rubber', place(2.685, 0.68, z, 0, 0, 0.1), bevel=0.006, segs=1)
    back = [(-2.38, 1.105), (-2.55, 1.095), (-2.68, 1.0), (-2.75, 0.86)]
    part(prism(back + [(x + 0.02, y - 0.026) for x, y in reversed(back)], 0.68), H, 'paint', place(0, 0, z), bevel=0.008, segs=1)
    part(box(0.02, 0.26, 0.66), H, 'rubber', place(-2.765, 0.74, z, 0, 0, -0.1), bevel=0.006, segs=1)
    # deep skirts in three slabs hung from a rail, the middle one cut away for a step
    K = s * 1.735
    part(box(4.4, 0.06, 0.05), H, 'paint', place(-0.02, 1.11, K), bevel=0.01, segs=1)
    plain = [(-0.69, -0.22), (-0.63, -0.28), (0.63, -0.28), (0.69, -0.22), (0.69, 0.28), (-0.69, 0.28)]
    stepped = [(-0.69, -0.22), (-0.63, -0.28), (-0.24, -0.28), (-0.24, -0.1), (0.24, -0.1), (0.24, -0.28), (0.63, -0.28), (0.69, -0.22), (0.69, 0.28), (-0.69, 0.28)]
    for i in range(3):
        x = -1.45 + i * 1.45
        lean = s * (0.008 + 0.012 * ((i * 5) % 3))
        part(prism(stepped if i == 1 else plain, 0.05), H, 'paint', place(x, 0.8, K, lean, 0, 0), bevel=0.012)
        for bx in (-0.56, -0.19, 0.19, 0.56):
            sbox(0.09, 0.15, 0.022, H, 'steel', place(x + bx, 1.07, K + s * 0.034), 0.006)
            bolt(H, x + bx, 1.11, K + s * 0.05, 'z', 0.022, 0.02)
            bolt(H, x + bx, 1.025, K + s * 0.05, 'z', 0.022, 0.02)
        for bx in (-0.56, 0.56):
            bolt(H, x + bx, 0.64, K + s * 0.032, 'z', 0.024, 0.024)
        # a stiffening rib pressed across each slab
        part(box(1.14, 0.05, 0.02), H, 'paint', place(x, 0.86, K + s * 0.03), bevel=0.008, segs=1)
        if i != 1:
            part(box(1.3, 0.1, 0.018), H, 'rubber', place(x, 0.5, K), bevel=0)
    part(box(0.44, 0.02, 0.14), H, 'steel', place(0, 0.7, K + s * 0.03), bevel=0.004, segs=1)
    for bx in (-0.2, 0.2):
        sbox(0.03, 0.1, 0.1, H, 'steel', place(bx, 0.745, K + s * 0.04), 0.005)
    # a row of bolts under the edge of the roof
    for i in range(10):
        bolt(H, -2.22 + i * 0.48, 1.41, s * 1.712, 'z', 0.02, 0.02)
    # sunken engine grille: a bolted frame and a row of louvres
    part(cut(box(1.04, 0.026, 0.84), box(0.9, 0.2, 0.7)), H, 'paint', place(-1.6, 1.468, s * 0.5), bevel=0.006, segs=1)
    for i in range(8):
        part(box(0.03, 0.075, 0.68), H, 'steel', place(-1.985 + i * 0.11, 1.425, s * 0.5, 0, 0, 0.6), bevel=0)
    for bx in (-0.485, 0, 0.485):
        for bz in (-0.385, 0.385):
            bolt(H, -1.6 + bx, 1.482, s * 0.5 + bz, 'y', 0.018, 0.012)
    # headlight in an armoured hood, behind a guard
    lx, ly, lz = 2.34, 1.3, s * 1.3
    part(cyl(0.115, 0.1, 0.2, 'x', 18), H, 'steel', place(lx, ly, lz), bevel=0.012)
    part(cyl(0.092, 0.092, 0.02, 'x', 18), H, 'lamp', place(lx + 0.1, ly, lz), bevel=0)
    part(prism([(2.22, 1.42), (2.5, 1.44), (2.5, 1.465), (2.2, 1.46)], 0.34), H, 'paint', place(0, 0, lz), bevel=0.006, segs=1)
    for dz in (-0.16, 0.16):
        part(prism([(2.3, 1.14), (2.42, 1.2), (2.49, 1.44), (2.22, 1.44)], 0.025), H, 'paint', place(0, 0, lz + dz), bevel=0.006, segs=1)
    for dy in (-0.05, 0.05):
        part(tube([(lx + 0.14, ly + dy, lz - 0.15), (lx + 0.14, ly + dy, lz + 0.15)], 0.009, 4), H, 'steel', bevel=0)
    # upright exhaust at the rear corner, clear of the turret's swing: silencer, guard cage, stack and rain cap
    ex, ez = -2.2, s * 1.45
    stack = lathe([(1.46, 0.115), (1.74, 0.115), (1.78, 0.07), (1.97, 0.07), (1.97, 0.055), (1.8, 0.055)], 18)
    part(moved(stack, place(ex, 0, ez) @ Matrix.Rotation(PI / 2, 4, 'Z')), H, 'steel', bevel=0)
    part(cyl(0.14, 0.14, 0.02, 'y', 18), H, 'steel', place(ex, 1.47, ez), bevel=0.004, segs=1)
    for i in range(10):
        a = i / 10 * 2 * PI
        part(box(0.014, 0.25, 0.03), H, 'steel', place(ex + math.cos(a) * 0.148, 1.61, ez + math.sin(a) * 0.148, 0, -a, 0), bevel=0)
    for y in (1.5, 1.72):
        part(torus(0.148, 0.012, 'y', 16, 6), H, 'steel', place(ex, y, ez), bevel=0)
    part(cyl(0.085, 0.085, 0.012, 'y', 14), H, 'steel', place(ex - 0.03, 2.01, ez, 0, 0, -0.5), bevel=0)
    sbox(0.03, 0.05, 0.05, H, 'steel', place(ex + 0.075, 1.955, ez), 0.004)
    part(tube([(-1.86, 1.44, s * 1.2), (-1.86, 1.54, s * 1.2), (-2.0, 1.56, s * 1.33), (-2.12, 1.56, s * 1.41)], 0.045), H, 'steel', bevel=0)
    part(cyl(0.065, 0.065, 0.02, 'y', 12), H, 'steel', place(-1.86, 1.47, s * 1.2), bevel=0)
    # rear plate: tail light, spare track links, a tow shackle
    sbox(0.05, 0.11, 0.18, H, 'steel', place(-2.42, 1.28, s * 1.52), 0.01)
    part(cyl(0.04, 0.04, 0.03, 'x', 12), H, 'red', place(-2.45, 1.28, s * 1.52), bevel=0)
    for y in (1.17, 1.31):
        sbox(0.06, 0.125, 0.5, H, 'steel', place(-2.43, y, s * 1.12), 0.01)
        for dz in (-0.14, 0.14):
            sbox(0.06, 0.05, 0.07, H, 'steel', place(-2.485, y, s * 1.12 + dz), 0.008)
    part(box(0.012, 0.32, 0.04), H, 'steel', place(-2.47, 1.24, s * 1.12), bevel=0)
    sbox(0.1, 0.12, 0.06, H, 'steel', place(-2.44, 0.58, s * 0.82), 0.012)
    part(torus(0.07, 0.022, 'z', 14, 6), H, 'steel', place(-2.51, 0.53, s * 0.82), bevel=0)
    # two fuel cans in a rack, strapped in
    for cz in (0.42, 0.76):
        part(box(0.2, 0.42, 0.3), H, 'green', place(-2.52, 0.95, s * cz), bevel=0.04, segs=2)
        part(box(0.15, 0.3, 0.012), H, 'green', place(-2.52, 0.93, s * cz + 0.153), bevel=0.004, segs=1)
        part(cyl(0.03, 0.03, 0.05, 'y', 8), H, 'steel', place(-2.52, 1.18, s * cz + 0.08), bevel=0)
        part(box(0.03, 0.03, 0.17), H, 'steel', place(-2.52, 1.172, s * cz - 0.04), bevel=0)
    sbox(0.27, 0.025, 0.72, H, 'steel', place(-2.53, 0.725, s * 0.59), 0.006)
    part(box(0.012, 0.04, 0.72), H, 'steel', place(-2.627, 0.98, s * 0.59), bevel=0)
    for dz in (-0.35, 0.35):
        part(box(0.24, 0.04, 0.012), H, 'steel', place(-2.52, 0.98, s * 0.59 + dz), bevel=0)
    # lifting eyes on the roof, front and rear
    part(torus(0.045, 0.014, 'z', 12, 6), H, 'steel', place(2.08, 1.49, s * 1.02), bevel=0)
    part(torus(0.045, 0.014, 'z', 12, 6), H, 'steel', place(-2.3, 1.49, s * 0.95), bevel=0)


mirror_z(side)

# rear: towing jaw and its pin, a frame round the convoy light, a row of bolts
sbox(0.14, 0.24, 0.3, H, 'steel', place(-2.45, 0.7, 0), 0.02)
for y in (0.63, 0.77):
    sbox(0.18, 0.035, 0.16, H, 'steel', place(-2.58, y, 0), 0.01)
part(cyl(0.026, 0.026, 0.22, 'y', 10), H, 'bright', place(-2.61, 0.7, 0), bevel=0.004, segs=1)
part(cut(box(0.04, 0.17, 1.62), box(0.2, 0.1, 1.5)), H, 'steel', place(-2.412, 1.3, 0), bevel=0.006, segs=1)
for i in range(10):
    bolt(H, -2.402, 1.42, -1.62 + i * 0.36, 'x', 0.02, 0.02)
# left side: shovel and crowbar clipped to the hull above the skirts
SZ = 1.712
part(tube([(-0.95, 1.3, SZ + 0.03), (0.2, 1.3, SZ + 0.03)], 0.02), H, 'canvas', bevel=0)
part(prism([(0.18, -0.03), (0.27, -0.1), (0.5, -0.1), (0.56, 0), (0.5, 0.1), (0.27, 0.1), (0.18, 0.03)], 0.014), H, 'steel', place(0, 1.3, SZ + 0.022), bevel=0.004, segs=1)
part(tube([(-2.1, 1.25, SZ + 0.025), (-1.25, 1.25, SZ + 0.025), (-1.19, 1.28, SZ + 0.025)], 0.015), H, 'steel', bevel=0)
for x in (-0.75, -0.2, -1.95, -1.4):
    sbox(0.04, 0.09, 0.06, H, 'steel', place(x, 1.3 if x > -1 else 1.25, SZ + 0.03), 0.005)
# right side: the tow cable hung in a long loop, an eye over a hook at each end
part(tube([(-1.74, 1.33, -SZ - 0.03), (-1.2, 1.25, -SZ - 0.03), (0, 1.22, -SZ - 0.03), (1.2, 1.25, -SZ - 0.03), (1.74, 1.33, -SZ - 0.03)], 0.02), H, 'steel', bevel=0)
for x in (-1.8, 1.8):
    part(torus(0.06, 0.02, 'z', 14, 6), H, 'steel', place(x, 1.34, -SZ - 0.03), bevel=0)
    part(cyl(0.028, 0.028, 0.08, 'z', 8), H, 'bright', place(x, 1.34, -SZ - 0.03), bevel=0)
for x in (-0.9, 0.9):
    sbox(0.04, 0.08, 0.06, H, 'steel', place(x, 1.235, -SZ - 0.03), 0.005)
# roof corners, outside the turret's reach. Front right: a stowage bin with latches
part(box(0.55, 0.13, 0.36), H, 'paint', place(1.8, 1.52, -1.47), bevel=0.02)
part(box(0.57, 0.02, 0.38), H, 'paint', place(1.8, 1.595, -1.47), bevel=0.006, segs=1)
for x in (1.62, 1.98):
    sbox(0.05, 0.07, 0.02, H, 'steel', place(x, 1.56, -1.66), 0.004)
# front left: a fire bottle in clamps and a small bin
part(cyl(0.07, 0.07, 0.4, 'x', 14), H, 'red', place(1.86, 1.535, 1.52), bevel=0.02)
part(cyl(0.025, 0.025, 0.08, 'x', 8), H, 'steel', place(2.08, 1.535, 1.52), bevel=0)
for x in (1.74, 1.98):
    part(torus(0.073, 0.01, 'x', 14, 6), H, 'steel', place(x, 1.535, 1.52), bevel=0)
    part(box(0.04, 0.02, 0.18), H, 'steel', place(x, 1.47, 1.52), bevel=0)
part(box(0.4, 0.11, 0.2), H, 'paint', place(1.82, 1.51, 1.3), bevel=0.015)
# rear left: a tool box; rear right: two rolled sheets under straps
part(box(0.48, 0.13, 0.36), H, 'paint', place(-1.7, 1.52, 1.48), bevel=0.02)
part(box(0.5, 0.02, 0.38), H, 'paint', place(-1.7, 1.595, 1.48), bevel=0.006, segs=1)
for x in (-1.85, -1.55):
    sbox(0.05, 0.07, 0.02, H, 'steel', place(x, 1.56, 1.67), 0.004)
for z in (-1.4, -1.56):
    part(cyl(0.075, 0.075, 0.5, 'x', 12), H, 'canvas', place(-1.68, 1.535, z), bevel=0.02)
for x in (-1.82, -1.54):
    part(box(0.04, 0.012, 0.34), H, 'rubber', place(x, 1.612, -1.48), bevel=0)
    for z in (-1.31, -1.65):
        part(box(0.04, 0.15, 0.012), H, 'rubber', place(x, 1.535, z), bevel=0)

# ---------------------------------------------------------------- turret

BASE = [(1.35, 0.8), (0.9, 1.05), (-1.5, 1.05), (-1.75, 0.7), (-1.75, -0.7), (-1.5, -1.05), (0.9, -1.05), (1.35, -0.8)]
ROOF = [(1.27, 0.75), (0.86, 0.99), (-1.46, 0.99), (-1.69, 0.66), (-1.69, -0.66), (-1.46, -0.99), (0.86, -0.99), (1.27, -0.75)]
LID = [(1.17, 0.68), (0.8, 0.9), (-1.4, 0.9), (-1.6, 0.6), (-1.6, -0.6), (-1.4, -0.9), (0.8, -0.9), (1.17, -0.68)]
Y0, Y1, RY = 1.58, 2.3, 2.33
part(loft(BASE, Y0, ROOF, Y1), T, 'paint', bevel=0.04, segs=3)
part(loft(LID, Y1 - 0.02, LID, RY), T, 'paint', bevel=0.012)
part(cyl(0.97, 0.97, 0.09, 'y', 36), T, 'steel', place(0, 1.56, 0), bevel=0.01, segs=1)
for i, (x, z) in enumerate(LID):
    nx, nz = LID[(i + 1) % 8]
    n = max(2, round(math.hypot(nx - x, nz - z) / 0.42))
    for k in range(n):
        f = (k + 0.5) / n
        px, pz = x + (nx - x) * f, z + (nz - z) * f
        bolt(T, px * 0.955, RY + 0.006, pz * 0.94, 'y', 0.018, 0.014)


def plate(i, s):
    """The plate between corners i and i+1 on one side: a point on it, and its axes."""
    b0, b1 = Vector((BASE[i][0], Y0, s * BASE[i][1])), Vector((BASE[i + 1][0], Y0, s * BASE[i + 1][1]))
    t0, t1 = Vector((ROOF[i][0], Y1, s * ROOF[i][1])), Vector((ROOF[i + 1][0], Y1, s * ROOF[i + 1][1]))
    u = (b1 - b0).normalized()
    up = ((t0 + t1) / 2 - (b0 + b1) / 2)
    n = u.cross(up).normalized()
    if n.dot((b0 + b1) / 2 - Vector((0, 1.9, 0))) < 0:
        n = -n
    up = up - u * up.dot(u)
    return (b0 + b1) / 2, u, up.normalized(), n, up.length


def turret_side(s):
    # a thick cheek each side of the gun, bolted to the face
    part(box(0.2, 0.68, 0.25), T, 'paint', place(1.4, 1.95, s * 0.675), bevel=0.03, segs=3)
    for y in (1.7, 1.95, 2.2):
        bolt(T, 1.502, y, s * 0.72, 'x', 0.026, 0.024)
    weld([(1.33, 1.62, s * 0.81), (1.27, 2.28, s * 0.76)], T)
    # front corner: a bolted block of extra armour, and a bank of smoke launchers above it
    mid, u, up, n, tall = plate(0, s)
    at = mid + up * 0.25 + n * 0.03
    part(box(0.4, 0.06, 0.36), T, 'paint', frame(at, u, n), bevel=0.012)
    for a in (-0.15, 0.15):
        for b in (-0.13, 0.13):
            part(cyl(0.022, 0.022, 0.02, 'y', 6), T, 'bright', frame(at + u * a + up * b + n * 0.035, u, n), bevel=0)
    at = mid + up * 0.58 + n * 0.05
    part(box(0.46, 0.1, 0.07), T, 'steel', frame(at, u, n), bevel=0.01, segs=1)
    out = math.atan2(n.z, n.x)
    for i in range(3):
        c = at + u * ((i - 1) * 0.15) + n * 0.13 + Vector((0, 0.06, 0))
        turn = -out - s * (i - 1) * 0.12
        part(cyl(0.055, 0.055, 0.28, 'x', 12), T, 'steel', place(c.x, c.y, c.z, 0, turn, 0.45), bevel=0.006, segs=1)
        tip = Vector((math.cos(0.45) * 0.141, math.sin(0.45) * 0.141, 0))
        tip = Matrix.Rotation(turn, 3, 'Y') @ tip
        part(cyl(0.042, 0.042, 0.012, 'x', 12), T, 'rubber', place(c.x + tip.x, c.y + tip.y, c.z + tip.z, 0, turn, 0.45), bevel=0)
    # three spaced plates hung off the side on stand-offs
    for i in range(3):
        x = -1.1 + i * 0.78
        panel = prism([(-0.36, -0.22), (-0.3, -0.28), (0.3, -0.28), (0.36, -0.22), (0.36, 0.28), (-0.36, 0.28)], 0.04)
        part(panel, T, 'paint', place(x, 1.94, s * 1.2), bevel=0.012)
        for bx in (-0.26, 0.26):
            for y in (1.76, 2.12):
                part(cyl(0.026, 0.026, 0.2, 'z', 8), T, 'steel', place(x + bx, y, s * 1.1), bevel=0)
                bolt(T, x + bx, y, s * 1.226, 'z', 0.026, 0.02)
    # spare track links on the rear plate, a block of armour on the front one
    for k in (-0.16, 0, 0.16):
        sbox(0.125, 0.46, 0.05, T, 'steel', place(-1.1 + k, 1.93, s * 1.245), 0.01)
        for dy in (-0.13, 0.13):
            sbox(0.05, 0.07, 0.05, T, 'steel', place(-1.1 + k, 1.93 + dy, s * 1.29), 0.008)
    part(box(0.52, 0.035, 0.012), T, 'steel', place(-1.1, 1.93, s * 1.285), bevel=0)
    part(box(0.46, 0.3, 0.045), T, 'paint', place(0.46, 1.93, s * 1.24), bevel=0.012)
    for bx in (-0.18, 0.18):
        for dy in (-0.1, 0.1):
            bolt(T, 0.46 + bx, 1.93 + dy, s * 1.265, 'z', 0.02, 0.016)
    # a grab rail along the roof edge, lifting eyes, a handle on the rear corner
    part(tube([(-1.25, RY, s * 0.93), (-1.25, RY + 0.09, s * 0.93), (0.3, RY + 0.09, s * 0.93), (0.3, RY, s * 0.93)], 0.014), T, 'steel', bevel=0)
    part(tube([(-0.47, RY, s * 0.93), (-0.47, RY + 0.09, s * 0.93)], 0.012, 4), T, 'steel', bevel=0)
    part(torus(0.055, 0.017, 'x', 12, 6), T, 'steel', place(-1.25, RY + 0.03, s * 0.74), bevel=0)
    part(torus(0.055, 0.017, 'x', 12, 6), T, 'steel', place(1.08, RY + 0.03, s * 0.3), bevel=0)
    mid, u, up, n, tall = plate(2, s)
    at = mid + up * 0.42 + n * 0.012
    part(tube([tuple(at - u * 0.12), tuple(at - u * 0.12 + n * 0.06), tuple(at + u * 0.12 + n * 0.06), tuple(at + u * 0.12)], 0.012, 4), T, 'steel', bevel=0)
    # the bustle is carried on two brackets
    part(prism([(-1.72, 1.6), (-1.72, 1.67), (-2.2, 1.67)], 0.05), T, 'steel', place(0, 0, s * 0.5), bevel=0.008, segs=1)


mirror_z(turret_side)

# left middle plate: a rolled sheet strapped on; right middle plate: two grab handles
part(cyl(0.085, 0.085, 0.6, 'x', 14), T, 'canvas', place(-0.32, 1.84, 1.305), bevel=0.025)
for x in (-0.5, -0.14):
    part(torus(0.09, 0.011, 'x', 14, 6), T, 'rubber', place(x, 1.84, 1.305), bevel=0)
for y in (1.8, 2.06):
    part(tube([(-0.5, y, -1.22), (-0.5, y, -1.28), (-0.14, y, -1.28), (-0.14, y, -1.22)], 0.012, 4), T, 'steel', bevel=0)

# commander's square box: a vision block on each side under a hood, a round lid on top
CX, CZ = -0.6, -0.4
part(box(0.6, 0.2, 0.6), T, 'paint', place(CX, RY + 0.1, CZ), bevel=0.03, segs=3)
for a in range(4):
    ang = a * PI / 2
    c, sn = math.cos(ang), math.sin(ang)
    part(box(0.03, 0.1, 0.36), T, 'paint', place(CX + c * 0.305, RY + 0.115, CZ + sn * 0.305, 0, -ang, 0), bevel=0.008, segs=1)
    part(box(0.02, 0.06, 0.3), T, 'glass', place(CX + c * 0.318, RY + 0.115, CZ + sn * 0.318, 0, -ang, 0), bevel=0)
    part(box(0.07, 0.016, 0.38), T, 'paint', place(CX + c * 0.325, RY + 0.172, CZ + sn * 0.325, 0, -ang, 0), bevel=0.004, segs=1)
    bolt(T, CX + math.cos(ang + PI / 4) * 0.36, RY + 0.205, CZ + math.sin(ang + PI / 4) * 0.36, 'y', 0.02, 0.016)
part(cyl(0.25, 0.25, 0.03, 'y', 28), T, 'steel', place(CX, RY + 0.215, CZ), bevel=0.006, segs=1)
part(cyl(0.2, 0.22, 0.04, 'y', 28), T, 'paint', place(CX, RY + 0.25, CZ), bevel=0.012)
handle(T, CX, RY + 0.27, CZ)
sbox(0.1, 0.05, 0.2, T, 'steel', place(CX - 0.26, RY + 0.235, CZ), 0.008)
# a heavy machine gun on a post beside it, outboard of where the breech swings
MX, MY, MZ = -0.18, RY + 0.46, -0.8
part(cyl(0.04, 0.05, 0.36, 'y', 10), T, 'steel', place(MX, RY + 0.18, MZ), bevel=0.006, segs=1)
sbox(0.1, 0.09, 0.14, T, 'steel', place(MX, RY + 0.38, MZ), 0.01)
part(box(0.5, 0.11, 0.09), T, 'steel', place(MX + 0.05, MY, MZ), bevel=0.014)
part(cyl(0.04, 0.04, 0.3, 'x', 10), T, 'steel', place(MX + 0.45, MY + 0.01, MZ), bevel=0.006, segs=1)
part(cyl(0.02, 0.022, 0.7, 'x', 8), T, 'steel', place(MX + 0.6, MY + 0.01, MZ), bevel=0)
part(cyl(0.03, 0.03, 0.07, 'x', 8), T, 'steel', place(MX + 0.95, MY + 0.01, MZ), bevel=0)
part(box(0.2, 0.16, 0.12), T, 'green', place(MX + 0.05, MY - 0.08, MZ - 0.11), bevel=0.012)
for dz in (-0.03, 0.03):
    part(tube([(MX - 0.2, MY, MZ + dz), (MX - 0.34, MY - 0.02, MZ + dz)], 0.012, 4), T, 'steel', bevel=0)
# loader's hatch with its own periscope
part(cyl(0.29, 0.29, 0.025, 'y', 28), T, 'steel', place(-0.5, RY + 0.012, 0.45), bevel=0.006, segs=1)
part(cyl(0.24, 0.25, 0.04, 'y', 28), T, 'paint', place(-0.5, RY + 0.04, 0.45), bevel=0.012)
handle(T, -0.5, RY + 0.06, 0.45)
sbox(0.1, 0.045, 0.18, T, 'steel', place(-0.8, RY + 0.025, 0.45), 0.008)
sbox(0.11, 0.09, 0.18, T, 'paint', place(-0.08, RY + 0.045, 0.62), 0.012)
part(box(0.02, 0.05, 0.14), T, 'glass', place(-0.023, RY + 0.05, 0.62), bevel=0)
# gunner's sight in an armoured box on the right front corner, with a visor over its window
part(box(0.3, 0.2, 0.26), T, 'paint', place(0.78, RY + 0.1, -0.75, 0, 0.25, 0), bevel=0.025)
part(box(0.02, 0.11, 0.18), T, 'glass', place(0.925, RY + 0.11, -0.713, 0, 0.25, 0), bevel=0)
part(box(0.12, 0.018, 0.3), T, 'paint', place(0.94, RY + 0.195, -0.71, 0, 0.25, 0), bevel=0.005, segs=1)
for dz in (-0.09, 0.09):
    bolt(T, 0.7, RY + 0.205, -0.77 + dz, 'y', 0.018, 0.014)
# searchlight in a yoke on the left front corner, with its cable
LX, LY, LZ = 0.66, RY + 0.36, 0.78
part(cyl(0.045, 0.055, 0.16, 'y', 10), T, 'steel', place(LX, RY + 0.08, LZ), bevel=0.006, segs=1)
sbox(0.07, 0.03, 0.4, T, 'steel', place(LX, RY + 0.165, LZ), 0.006)
for dz in (-0.185, 0.185):
    sbox(0.05, 0.22, 0.025, T, 'steel', place(LX, RY + 0.27, LZ + dz), 0.006)
    bolt(T, LX, LY, LZ + dz * 1.1, 'z', 0.03, 0.03)
part(lathe([(-0.13, 0.06), (-0.1, 0.12), (0.0, 0.155), (0.11, 0.165), (0.125, 0.15)], 22), T, 'steel', place(LX, LY, LZ), bevel=0)
part(cyl(0.148, 0.148, 0.014, 'x', 22), T, 'lamp', place(LX + 0.12, LY, LZ), bevel=0)
part(tube([(LX - 0.13, LY, LZ), (LX - 0.2, LY - 0.05, LZ), (LX - 0.2, RY + 0.01, LZ - 0.06)], 0.012, 4), T, 'rubber', bevel=0)
# roof: ventilator, a bolted access plate, the antenna's foot, a wind sensor
part(cyl(0.11, 0.14, 0.05, 'y', 18), T, 'paint', place(0.0, RY + 0.025, -0.02), bevel=0.01, segs=1)
part(cyl(0.15, 0.15, 0.02, 'y', 18), T, 'paint', place(0.0, RY + 0.065, -0.02), bevel=0.006, segs=1)
part(box(0.42, 0.014, 0.4), T, 'paint', place(-1.2, RY + 0.007, 0.0), bevel=0.005, segs=1)
for bx in (-0.17, 0.17):
    for bz in (-0.16, 0, 0.16):
        bolt(T, -1.2 + bx, RY + 0.018, bz, 'y', 0.018, 0.012)
for z in (0.8, -0.8):
    sbox(0.17, 0.025, 0.17, T, 'steel', place(-1.5, RY + 0.012, z), 0.006)
part(cyl(0.012, 0.014, 0.42, 'y', 6), T, 'steel', place(-1.35, RY + 0.21, -0.45), bevel=0)
part(box(0.14, 0.02, 0.02), T, 'steel', place(-1.35, RY + 0.42, -0.45), bevel=0)
part(cyl(0.03, 0.03, 0.05, 'y', 8), T, 'steel', place(-1.35, RY + 0.45, -0.45), bevel=0)

# rear bustle: an armoured rack whose shell cases show their brass bases through the back plate
ports = [moved(cyl(0.115, 0.115, 0.12, 'x', 20), place(-0.275, 0, -0.56 + i * 0.28)) for i in range(5)]
part(cut(box(0.55, 0.48, 1.5), *ports), T, 'paint', place(-1.995, 1.9, 0), bevel=0.02)
for i in range(5):
    z = -0.56 + i * 0.28
    part(cyl(0.105, 0.105, 0.02, 'x', 20), T, 'bright', place(-2.22, 1.9, z), bevel=0)
    part(torus(0.092, 0.012, 'x', 14, 6), T, 'bright', place(-2.232, 1.9, z), bevel=0)
    part(cyl(0.03, 0.03, 0.012, 'x', 10), T, 'steel', place(-2.234, 1.9, z), bevel=0)
for z in (-0.37, 0.37):
    part(box(0.44, 0.014, 0.66), T, 'paint', place(-2.0, 2.147, z), bevel=0.005, segs=1)
    for bx in (-0.18, 0.18):
        for bz in (-0.28, 0, 0.28):
            bolt(T, -2.0 + bx, 2.158, z + bz, 'y', 0.018, 0.012)
for y in (1.72, 2.08):
    for i in range(6):
        bolt(T, -2.272, y, -0.7 + i * 0.28, 'x', 0.02, 0.016)
for s in (-1, 1):
    part(tube([(-1.86, 1.8, s * 0.75), (-1.86, 1.8, s * 0.81), (-1.86, 2.0, s * 0.81), (-1.86, 2.0, s * 0.75)], 0.012, 4), T, 'steel', bevel=0)
    weld([(-1.72, 1.68, s * 0.72), (-1.71, 2.12, s * 0.69)], T)

# ---------------------------------------------------------------- gun (about its own pivot)

part(prism([(1.2, -0.3), (1.6, -0.3), (1.78, -0.17), (1.78, 0.17), (1.6, 0.3), (1.2, 0.3)], 1.0), G, 'paint', bevel=0.04, segs=3)
for y in (-0.235, 0.235):
    for z in (-0.4, -0.14, 0.14, 0.4):
        part(cyl(0.028, 0.028, 0.03, 'x', 6), G, 'bright', frame((1.7, y, z), (0.0, 0.0, 1.0), (0.585, 0.811 if y > 0 else -0.811, 0.0)), bevel=0)
# beside the barrel: the port of the coaxial gun, and the sight's window behind a frame
part(cyl(0.04, 0.04, 0.12, 'x', 12), G, 'steel', place(1.8, 0.02, 0.4), bevel=0.006, segs=1)
part(cyl(0.022, 0.022, 0.012, 'x', 10), G, 'rubber', place(1.861, 0.02, 0.4), bevel=0)
part(cut(box(0.03, 0.13, 0.13), box(0.1, 0.085, 0.085)), G, 'paint', place(1.79, 0.02, -0.4), bevel=0.006, segs=1)
part(box(0.01, 0.085, 0.085), G, 'glass', place(1.785, 0.02, -0.4), bevel=0)
for z in (-0.38, 0.38):
    part(torus(0.045, 0.015, 'z', 12, 6), G, 'steel', place(1.36, 0.325, z), bevel=0)
# a cast collar round the root of the barrel
part(lathe([(1.7, 0.33), (1.86, 0.33), (1.9, 0.29), (1.98, 0.29), (2.0, 0.255)], 28), G, 'paint', bevel=0)
for i in range(10):
    a = (i + 0.5) / 10 * 2 * PI
    if math.sin(a) < 0.75:
        part(cyl(0.022, 0.022, 0.02, 'x', 6), G, 'bright', place(1.99, math.sin(a) * 0.272, math.cos(a) * 0.272), bevel=0)
# the barrel: short and fat, stepped down once, with a slotted brake and a bore you can look down
part(lathe([(1.9, 0.25), (2.16, 0.25), (2.18, 0.275), (2.25, 0.275), (2.27, 0.235), (2.7, 0.225), (2.74, 0.225)], 28), G, 'paint', bevel=0)
for x in (2.56, 2.64):
    part(torus(0.229, 0.007, 'x', 28, 6), G, 'paint', place(x, 0, 0), bevel=0)
brake = lathe([(2.7, 0.235), (2.74, 0.3), (3.17, 0.3), (3.2, 0.27), (3.2, 0.172), (2.78, 0.172)], 28)
part(cut(brake, *[moved(box(0.075, 0.15, 0.9), place(x, 0, 0)) for x in (2.86, 2.98, 3.1)]), G, 'steel', bevel=0, smooth=30)
part(cyl(0.171, 0.171, 0.01, 'x', 24), G, 'rubber', place(2.79, 0, 0), bevel=0)
# two recoil cylinders over the barrel, their polished rods running to a yoke clamped round it
for s in (-1, 1):
    part(cyl(0.072, 0.072, 0.56, 'x', 14), G, 'steel', place(1.86, 0.345, s * 0.2), bevel=0.01, segs=1)
    part(cyl(0.08, 0.08, 0.03, 'x', 14), G, 'steel', place(2.14, 0.345, s * 0.2), bevel=0.006, segs=1)
    part(cyl(0.04, 0.04, 0.3, 'x', 12), G, 'bright', place(2.29, 0.345, s * 0.2), bevel=0)
    part(cyl(0.052, 0.052, 0.03, 'x', 6), G, 'steel', place(2.505, 0.345, s * 0.2), bevel=0)
part(box(0.07, 0.16, 0.58), G, 'steel', place(2.455, 0.33, 0), bevel=0.012)
part(lathe([(2.415, 0.232), (2.42, 0.262), (2.49, 0.262), (2.495, 0.232)], 32), G, 'steel', bevel=0)

# ---------------------------------------------------------------- out

shade = [moved(box(5.2, 1.0, 0.6), place(-0.05, 0.5, s * 1.36)) for s in (-1, 1)] + [moved(box(16, 0.1, 12), place(0, -0.05, 0))]
finish(OUT, 'bulwark', occluders=shade, gun_at=(0.0, 1.8, 0.0))
