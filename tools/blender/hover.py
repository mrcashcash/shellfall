"""
The Hover: an armoured hovercraft with a rail gun. Run with

    blender --background --python tools/blender/hover.py -- public/models

The blades of the two thrust fans are not here: they spin in the game, so the game builds them, along with the
glowing band round the hull and the glowing rings on the gun. Sizes follow `hover()` in
src/client/scene/vehicles.ts so the two fit each other: the hull is the same 28-cornered outline the band is drawn
on, the thrust fans turn at (-2.84, 0.94, +-1.0), the turret turns about the middle, the gun pivot is at y = 1.8 and
the muzzle 3.2 ahead of it. Nothing on the hull stands inside the circle the turret sweeps.

The gun reaches 3.2 from the pivot, past every edge of the deck, and level its underside passes at y = 1.6. The
hull tilts on a slope while the gun keeps its aim, so the gun can dip a few degrees below the deck's level: 3 degrees
down, its underside is at 1.52 above the cabin and the rails, 1.5 at the engine cover and 1.43 at the muzzle. So
nothing on the hull stands higher than that: the cabin's roof and the rails are low, and the two thrust fans do not
stand on the deck but hang off the stern in a cradle, more than half below the deck's level, with their ducts' tops
at 1.41. The gun then swings the whole way round without touching anything, level or 3 degrees down.
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa
from mathutils import Matrix, Vector

OUT = os.path.abspath(sys.argv[sys.argv.index('--') + 1])
reset()
H, T, G = 'hull', 'turret', 'gun'
PI = math.pi

# ---------------------------------------------------------------- helpers of this vehicle


def outline(rx, rz, n=28):
    """The plan of the craft, the same as in the game: blunt at the back, tapered at the bow."""
    pts = []
    for i in range(n):
        a = i / n * 2 * PI
        c, s = math.cos(a), math.sin(a)
        k, m = math.copysign(abs(c) ** 0.55, c), math.copysign(abs(s) ** 0.55, s)
        pts.append((k * rx * (1.12 if c > 0 else 1), m * rz * ((1 - c * 0.22) if c > 0 else 1)))
    return pts


def even(pts, n):
    """A closed outline walked again in n steps of the same length."""
    lens = [math.dist(pts[i], pts[(i + 1) % len(pts)]) for i in range(len(pts))]
    total, out, i, done = sum(lens), [], 0, 0.0
    for k in range(n):
        want = k / n * total
        while done + lens[i] < want:
            done += lens[i]
            i += 1
        f = (want - done) / lens[i]
        a, b = pts[i], pts[(i + 1) % len(pts)]
        out.append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f))
    return out


def outward(pts):
    """Which way is out at each corner of a closed outline."""
    out = []
    for i, p in enumerate(pts):
        a, b = pts[i - 1], pts[(i + 1) % len(pts)]
        n = Vector((b[1] - a[1], -(b[0] - a[0]))).normalized()
        out.append(n if n.dot(Vector(p)) > 0 else -n)
    return out


def sweep(pts, profile, swell=None):
    """A closed profile of (how far out, height) carried all the way round an outline."""
    bm = bmesh.new()
    nrm = outward(pts)
    rings = []
    for i, (p, n) in enumerate(zip(pts, nrm)):
        k = swell(i) if swell else 1.0
        rings.append([bm.verts.new((p[0] + n.x * (o * k if o > 0 else o), y, p[1] + n.y * (o * k if o > 0 else o))) for o, y in profile])
    m = len(profile)
    for i in range(len(rings)):
        a, b = rings[i], rings[(i + 1) % len(rings)]
        for j in range(m):
            bm.faces.new((a[j], a[(j + 1) % m], b[(j + 1) % m], b[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def lathe_y(profile, seg=32, **kw):
    """Turns a profile of (height, radius) about the upright axis."""
    return moved(lathe(profile, seg, **kw), Matrix.Rotation(PI / 2, 4, 'Z'))


def scaled(bm, x=1.0, y=1.0, z=1.0):
    bmesh.ops.scale(bm, vec=(x, y, z), verts=bm.verts)
    return bm


def bit(bm, group, mat, m=None, bevel=0.006):
    """A small fitting: one cut across its corners is enough."""
    return part(bm, group, mat, m, bevel=bevel, segs=1)


def studs(group, places, r=0.02, h=0.025, axis='y', mat='bright'):
    """A row of bolt heads as one part. Each place is a point or a placement."""
    part(merged(*[moved(cyl(r, r, h, axis, 6), p if isinstance(p, Matrix) else place(*p)) for p in places]), group, mat, bevel=0)


def rivets(group, points, r=0.015, mat='paint'):
    part(merged(*[moved(ball(r, 5, 3), place(*p)) for p in points]), group, mat, bevel=0, smooth=80)


def along(poly, per_edge):
    """Points spaced along the sides of an outline, so they lie on its flat faces."""
    out = []
    for i, a in enumerate(poly):
        b = poly[(i + 1) % len(poly)]
        for k in range(per_edge):
            f = (k + 0.5) / per_edge
            out.append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f))
    return out


def arc(r, a0, a1, n, cx=0.0, cy=0.0):
    return [(cx + math.cos((a0 + (a1 - a0) * i / n) * RAD) * r, cy + math.sin((a0 + (a1 - a0) * i / n) * RAD) * r) for i in range(n + 1)]


def face(b0, b1, t0, t1, inside):
    """A sloped plate given by its four corners: its middle, its axes and its height."""
    b0, b1, t0, t1 = Vector(b0), Vector(b1), Vector(t0), Vector(t1)
    mid = (b0 + b1 + t0 + t1) / 4
    u = (b1 - b0).normalized()
    up = (t0 + t1) / 2 - (b0 + b1) / 2
    up = up - u * up.dot(u)
    tall = up.length
    up.normalize()
    n = u.cross(up)
    if n.dot(mid - Vector(inside)) < 0:
        n = -n
    return mid, u, up, n, tall


# ---------------------------------------------------------------- skirt

# an inflated bag pinched into lobes, and under each lobe a finger that drags on the ground
BAG = even(outline(2.3, 1.7, 720), 192)
BAG_OUT = outward(BAG)
part(sweep(BAG, [(-0.06, 0.84), (0.13, 0.83), (0.27, 0.75), (0.34, 0.61), (0.31, 0.47), (0.2, 0.39), (-0.06, 0.38)], lambda i: 1 - 0.17 * (1 - abs(math.sin(PI * (i % 4) / 4)))), H, 'rubber', bevel=0, smooth=80)
fingers = []
for i in range(2, 192, 4):
    p, n = BAG[i], BAG_OUT[i]
    a = math.atan2(BAG[i + 1][1] - BAG[i - 1][1], BAG[i + 1][0] - BAG[i - 1][0])
    fingers.append(moved(scaled(ball(1.0, 8, 5), 0.165, 0.23, 0.21), place(p[0] + n.x * 0.1, 0.27, p[1] + n.y * 0.1, 0, -a, 0)))
part(merged(*fingers), H, 'rubber', bevel=0, smooth=80)
part(loft(outline(2.28, 1.68), 0.22, outline(2.28, 1.68), 0.84), H, 'rubber', bevel=0)
# the bag is clamped under a steel rub rail, bolted down all round
part(loft(outline(2.45, 1.85), 0.76, outline(2.45, 1.85), 0.86), H, 'steel', bevel=0.015)
studs(H, [(x, 0.87, z) for x, z in along(outline(2.38, 1.78), 2)], 0.024, 0.03)
part(sweep(outline(2.45, 1.85), [(-0.01, 0.745), (0.03, 0.745), (0.03, 0.765), (-0.01, 0.765)]), H, 'steel', bevel=0)

# ---------------------------------------------------------------- hull

SIDE, TOP = outline(2.3, 1.7), outline(2.2, 1.6)
part(loft(SIDE, 0.84, SIDE, 1.04), H, 'paint', bevel=0.012)
part(loft(SIDE, 1.04, TOP, 1.14), H, 'paint', bevel=0.02)
# two ribs keep the glowing band between them; a row of rivets runs under the lower one
for y0, y1 in ((0.925, 0.953), (1.017, 1.04)):
    part(sweep(SIDE, [(-0.01, y0), (0.022, y0 + 0.004), (0.022, y1 - 0.004), (-0.01, y1)]), H, 'paint', bevel=0)
rivets(H, [(x, 0.892, z) for x, z in along(SIDE, 2)], 0.016)
rivets(H, [(x, 1.09, z) for x, z in along(outline(2.25, 1.65), 2)], 0.014)
# deck plating, and the ring the turret stands on
part(loft(outline(2.12, 1.52), 1.13, outline(2.12, 1.52), 1.156), H, 'steel', bevel=0.005)
part(lathe_y([(1.14, 0.74), (1.2, 0.74), (1.225, 0.7), (1.275, 0.7)], 40), H, 'paint', bevel=0.008)
studs(H, [(math.cos(i / 20 * 2 * PI) * 0.72, 1.215, math.sin(i / 20 * 2 * PI) * 0.72) for i in range(20)], 0.018, 0.03)

# cabin at the bow: an armoured tub with a glasshouse on it, kept low so the gun passes over
LOW_B = [(1.1, -0.8), (1.95, -0.8), (2.2, -0.58), (2.2, 0.58), (1.95, 0.8), (1.1, 0.8)]
LOW_T = [(1.1, -0.78), (1.94, -0.78), (2.18, -0.57), (2.18, 0.57), (1.94, 0.78), (1.1, 0.78)]
ROOF = [(1.13, -0.64), (1.68, -0.64), (1.84, -0.48), (1.84, 0.48), (1.68, 0.64), (1.13, 0.64)]
Y_DECK, Y_SILL, Y_ROOF = 1.14, 1.32, 1.46
part(loft(LOW_B, Y_DECK, LOW_T, Y_SILL), H, 'paint', bevel=0.025, segs=2)
part(loft(LOW_T, Y_SILL, ROOF, Y_ROOF), H, 'paint', bevel=0.02, segs=2)
part(sweep(LOW_T, [(-0.02, Y_SILL - 0.012), (0.018, Y_SILL - 0.012), (0.018, Y_SILL + 0.012), (-0.02, Y_SILL + 0.012)]), H, 'steel', bevel=0)
part(loft([(x + (0.03 if x > 1.5 else 0), z * 1.03) for x, z in ROOF], Y_ROOF - 0.005, [(x + (0.03 if x > 1.5 else 0), z * 1.03) for x, z in ROOF], Y_ROOF + 0.014), H, 'paint', bevel=0.005)


def pane(i, wide, tall_k=0.7, shift=0.0, split=False):
    """A window on side i of the glasshouse: glass in a bolted frame."""
    j = (i + 1) % 6
    mid, u, up, n, tall = face((LOW_T[i][0], Y_SILL, LOW_T[i][1]), (LOW_T[j][0], Y_SILL, LOW_T[j][1]), (ROOF[i][0], Y_ROOF, ROOF[i][1]), (ROOF[j][0], Y_ROOF, ROOF[j][1]), (1.5, 1.4, 0))
    mid = mid + u * shift
    h = tall * tall_k
    bit(cut(box(wide + 0.07, 0.03, h + 0.07), box(wide, 0.1, h)), H, 'paint', frame(mid, u, n), bevel=0.006)
    part(box(wide, 0.012, h), H, 'glass', frame(mid + n * 0.002, u, n), bevel=0)
    if split:
        bit(box(0.035, 0.03, h + 0.02), H, 'paint', frame(mid, u, n), bevel=0.005)
    corners = [(sx * (wide / 2 + 0.018), sz * (h / 2 + 0.018)) for sx in (-1, 1) for sz in (-1, 1)]
    studs(H, [frame(mid + n * 0.018, u, n) @ place(cx, 0, cz) for cx, cz in corners], 0.009, 0.012)
    return mid, u, up, n, h


mid, u, up, n, h = pane(2, 0.86, 0.72, split=True)
# wipers parked on the screen
for k in (-1, 1):
    base, tip = mid + u * (k * 0.2) - up * (h / 2 + 0.02) + n * 0.022, mid + u * (k * 0.2 - 0.16) + up * (h * 0.32) + n * 0.022
    part(tube([base, tip], 0.006, 4), H, 'steel', bevel=0)
    part(box(0.012, 0.008, 0.16), H, 'rubber', frame(tip, (tip - base).cross(n), n), bevel=0)
pane(0, 0.44, 0.66, 0.02)
pane(4, 0.44, 0.66, -0.02)
pane(1, 0.16, 0.6)
pane(3, 0.16, 0.6)
# roof: a flat hatch with its hinge and handle, a ventilator, grab rails
part(cyl(0.2, 0.2, 0.014, 'y', 24), H, 'steel', place(1.36, Y_ROOF + 0.014, 0), bevel=0.004, segs=1)
part(cyl(0.165, 0.175, 0.016, 'y', 24), H, 'paint', place(1.36, Y_ROOF + 0.027, 0), bevel=0.006, segs=1)
bit(box(0.06, 0.03, 0.16), H, 'steel', place(1.165, Y_ROOF + 0.02, 0))
part(tube([(1.42, Y_ROOF + 0.025, -0.07), (1.42, Y_ROOF + 0.04, -0.05), (1.42, Y_ROOF + 0.04, 0.05), (1.42, Y_ROOF + 0.025, 0.07)], 0.007, 4), H, 'steel', bevel=0)
part(cyl(0.07, 0.085, 0.025, 'y', 12), H, 'paint', place(1.68, Y_ROOF + 0.02, -0.3), bevel=0.005, segs=1)


def cabin_side(s):
    part(tube([(1.22, Y_ROOF + 0.01, s * 0.6), (1.25, Y_ROOF + 0.035, s * 0.6), (1.5, Y_ROOF + 0.035, s * 0.6), (1.53, Y_ROOF + 0.01, s * 0.6)], 0.009, 4), H, 'steel', bevel=0)
    # running lights: red to port, green to starboard
    bit(cyl(0.035, 0.04, 0.02, 'y', 10), H, 'steel', place(1.64, Y_ROOF + 0.015, s * 0.56), bevel=0.004)
    part(ball(0.028, 10, 6), H, 'red' if s < 0 else 'green', place(1.64, Y_ROOF + 0.022, s * 0.56), bevel=0, smooth=80)
    # headlight in a housing behind a guard
    lx, ly, lz = 2.24, 1.245, s * 0.4
    part(cyl(0.085, 0.07, 0.13, 'x', 18), H, 'steel', place(lx, ly, lz), bevel=0.01)
    part(cyl(0.07, 0.07, 0.012, 'x', 18), H, 'lamp', place(lx + 0.066, ly, lz), bevel=0)
    part(torus(0.082, 0.009, 'x', 18, 6), H, 'steel', place(lx + 0.075, ly, lz), bevel=0)
    part(tube([(lx + 0.02, ly - 0.1, lz), (lx + 0.1, ly - 0.085, lz), (lx + 0.115, ly, lz), (lx + 0.1, ly + 0.085, lz), (lx + 0.02, ly + 0.1, lz)], 0.007, 4), H, 'steel', bevel=0)
    part(tube([(lx + 0.02, ly, lz - 0.1), (lx + 0.1, ly, lz - 0.085), (lx + 0.115, ly, lz), (lx + 0.1, ly, lz + 0.085), (lx + 0.02, ly, lz + 0.1)], 0.007, 4), H, 'steel', bevel=0)
    # a handrail and a step along the tub
    part(tube([(1.25, 1.27, s * 0.8), (1.25, 1.29, s * 0.84), (1.8, 1.29, s * 0.84), (1.8, 1.27, s * 0.8)], 0.009, 4), H, 'steel', bevel=0)
    studs(H, [(x, 1.2, s * 0.802) for x in (1.2, 1.45, 1.7, 1.9)], 0.014, 0.02, 'z')
    # mooring cleat and a lifting eye on the foredeck, another eye at the stern
    bit(box(0.07, 0.05, 0.05), H, 'steel', place(2.0, 1.175, s * 0.95))
    part(cyl(0.02, 0.02, 0.24, 'x', 8), H, 'steel', place(2.0, 1.21, s * 0.95), bevel=0.004, segs=1)
    part(torus(0.045, 0.014, 'z', 12, 6), H, 'steel', place(1.62, 1.19, s * 1.08), bevel=0)
    part(torus(0.045, 0.014, 'x', 12, 6), H, 'steel', place(-2.0, 1.19, s * 0.68), bevel=0)
    # deck hatch over the lift engine
    bit(box(0.42, 0.024, 0.36), H, 'paint', place(0.72, 1.165, s * 1.1), bevel=0.008)
    studs(H, [(0.72 + bx, 1.18, s * 1.1 + bz) for bx in (-0.18, 0, 0.18) for bz in (-0.15, 0.15)], 0.012, 0.012)
    part(tube([(0.64, 1.175, s * 1.1), (0.64, 1.2, s * 1.1), (0.8, 1.2, s * 1.1), (0.8, 1.175, s * 1.1)], 0.007, 4), H, 'steel', bevel=0)
    part(box(0.44, 0.008, 0.22), H, 'rubber', place(-0.78, 1.159, s * 1.2), bevel=0)


mirror_z(cabin_side)
# louvred vent between the headlights, a tow eye on the bow
bit(cut(box(0.03, 0.14, 0.46), box(0.1, 0.1, 0.4)), H, 'steel', place(2.2, 1.24, 0), bevel=0.005)
for i in range(4):
    part(box(0.025, 0.006, 0.4), H, 'steel', place(2.205, 1.2 + i * 0.027, 0, 0, 0, 0.5), bevel=0)
bit(box(0.1, 0.05, 0.1), H, 'steel', place(2.34, 1.16, 0), bevel=0.008)
part(torus(0.06, 0.02, 'z', 14, 6), H, 'steel', place(2.36, 1.215, 0), bevel=0)
# an extinguisher and a junction box on the tub
part(cyl(0.045, 0.045, 0.2, 'y', 12), H, 'red', place(1.3, 1.27, 0.845), bevel=0.012)
part(cyl(0.015, 0.02, 0.04, 'y', 8), H, 'steel', place(1.3, 1.385, 0.845), bevel=0)
bit(box(0.05, 0.02, 0.02), H, 'steel', place(1.3, 1.27, 0.82), bevel=0)
bit(box(0.2, 0.12, 0.05), H, 'paint', place(1.4, 1.25, -0.82), bevel=0.008)
part(tube([(1.5, 1.25, -0.83), (1.6, 1.25, -0.85), (1.6, 1.17, -0.85)], 0.009, 4), H, 'rubber', bevel=0)


FX, FY, FZ = -2.97, 0.94, 1.0  # the middle of a thrust duct
FAN = 1.19  # how big the duct is: its outside is 0.395 of this across the middle, so its top is at 1.41
PYLON = 1.41  # the top of the pylon over each duct


def deck_side(s):
    # lift-fan intake: a raised ring, the fan standing still inside, a guard of bars over it
    ix, iz = -0.1, s * 1.1
    part(moved(lathe_y([(1.15, 0.35), (1.205, 0.35), (1.235, 0.325), (1.235, 0.295), (1.19, 0.285), (1.15, 0.285)], 32, close_start=False, close_end=False), place(ix, 0, iz)), H, 'paint', bevel=0)
    part(cyl(0.29, 0.29, 0.01, 'y', 24), H, 'rubber', place(ix, 1.165, iz), bevel=0)
    part(cyl(0.06, 0.07, 0.05, 'y', 12), H, 'steel', place(ix, 1.19, iz), bevel=0.006, segs=1)
    for i in range(7):
        a = i / 7 * 2 * PI
        part(box(0.2, 0.01, 0.07), H, 'steel', place(ix + math.cos(a) * 0.17, 1.19, iz + math.sin(a) * 0.17, 0, -a, 0) @ Matrix.Rotation(0.45, 4, 'X'), bevel=0)
    for r in (0.11, 0.21):
        part(torus(r, 0.007, 'y', 20, 4), H, 'steel', place(ix, 1.232, iz), bevel=0)
    for i in range(8):
        a = (i + 0.5) / 8 * 2 * PI
        part(tube([(ix + math.cos(a) * 0.03, 1.232, iz + math.sin(a) * 0.03), (ix + math.cos(a) * 0.31, 1.232, iz + math.sin(a) * 0.31)], 0.007, 4), H, 'steel', bevel=0)
    studs(H, [(ix + math.cos((i + 0.5) / 10 * 2 * PI) * 0.335, 1.232, iz + math.sin((i + 0.5) / 10 * 2 * PI) * 0.335) for i in range(10)], 0.011, 0.012)
    # railing along the deck edge, lower towards its ends, which are further out under the gun
    posts = [(1.5, 1.28, 1.44), (1.04, 1.4, 1.47), (0.52, 1.45, 1.47), (0.0, 1.497, 1.47), (-0.47, 1.49, 1.47), (-0.93, 1.478, 1.47), (-1.34, 1.413, 1.45), (-1.6, 1.31, 1.44)]
    part(tube([(posts[0][0] + 0.1, 1.15, s * (posts[0][1] - 0.03))] + [(x, y, s * z) for x, z, y in posts] + [(posts[-1][0] - 0.08, 1.15, s * (posts[-1][1] - 0.03))], 0.02, 8), H, 'steel', bevel=0)
    part(tube([(x, 1.32, s * z) for x, z, y in posts], 0.013, 4), H, 'steel', bevel=0)
    for x, z, y in posts[1:-1]:
        part(cyl(0.015, 0.017, y - 1.15, 'y', 6), H, 'steel', place(x, (y + 1.15) / 2, s * z), bevel=0)
        part(cyl(0.035, 0.04, 0.02, 'y', 8), H, 'steel', place(x, 1.165, s * z), bevel=0)

    # thrust fan: it hangs off the stern, more than half of it below the deck, so that the gun passes over it. The
    # duct lies in a cradle of two arms from the hull and under a swept pylon from the deck; the motor and its
    # stators are behind where the blades run
    cx, cy, cz, f = FX, FY, s * FZ, FAN
    ring = [(0.22, 0.375), (0.18, 0.39), (0.04, 0.395), (-0.22, 0.374), (-0.235, 0.36), (-0.08, 0.35), (0.17, 0.35), (0.22, 0.375)]
    part(lathe([(x * f, r * f) for x, r in ring], 40, close_start=False, close_end=False), H, 'paint', place(cx, cy, cz), bevel=0, smooth=50)
    part(torus(0.396 * f, 0.006, 'x', 40, 4), H, 'steel', place(cx + 0.12 * f, cy, cz), bevel=0)
    part(lathe([(x * f, r * f) for x, r in ((0.06, 0.07), (0.05, 0.08), (-0.13, 0.085), (-0.24, 0.06), (-0.31, 0.02))], 20), H, 'steel', place(cx, cy, cz), bevel=0)
    for i in range(5):
        a = (i + 0.25) / 5 * 2 * PI
        part(box(0.11 * f, 0.3 * f, 0.018), H, 'paint', place(cx - 0.06 * f, cy, cz, a, 0, 0) @ place(0, 0.21 * f, 0), bevel=0.004, segs=1)
    # a guard of rings and spokes ahead of the blades
    gx = cx + 0.235 * f
    for r in (0.12, 0.24, 0.335):
        part(torus(r * f, 0.008, 'x', 32, 4), H, 'steel', place(gx, cy, cz), bevel=0)
    for i in range(8):
        a = i / 8 * 2 * PI
        c, sn = math.cos(a) * f, math.sin(a) * f
        part(tube([(gx, cy + c * 0.04, cz + sn * 0.04), (gx, cy + c * 0.335, cz + sn * 0.335), (gx - 0.04, cy + c * 0.365, cz + sn * 0.365)], 0.007, 4), H, 'steel', bevel=0)
    part(cyl(0.05, 0.05, 0.025, 'x', 12), H, 'steel', place(gx, cy, cz), bevel=0.005, segs=1)
    # the cradle: an arm either side of the duct, reaching aft out of the hull above the glowing band
    for k in (-1, 1):
        az = cz + k * 0.5
        part(box(1.5, 0.08, 0.07), H, 'paint', place(-2.45, 1.095, az), bevel=0.012)
        studs(H, [(x, 1.137, az) for x in (-2.5, -2.65, -2.8, -2.95, -3.1)], 0.012, 0.012)
        for x in (cx + 0.14, cx - 0.17):
            bit(box(0.1, 0.13, 0.07), H, 'steel', place(x, 1.085, cz + k * 0.455), bevel=0.008)
    part(prism([(-2.15, 1.15), (-1.7, 1.15), (-1.9, 1.29), (cx + 0.25, PYLON), (cx - 0.08, PYLON), (cx - 0.08, PYLON - 0.035), (cx + 0.22, PYLON - 0.045)], 0.06), H, 'paint', place(0, 0, cz), bevel=0.012)
    studs(H, [(x, 1.2, cz + k * 0.032) for x in (-1.85, -1.98, -2.11) for k in (-1, 1)], 0.014, 0.02, 'z')
    rise = (PYLON - 1.29) / (cx + 0.25 + 1.9)
    rivets(H, [(-2.1 - j * 0.15, 1.28 + (-0.2 - j * 0.15) * rise, cz + e * 0.031) for j in range(4) for e in (-1, 1)], 0.01)
    # twin rudders in the wash, hung between two bars and tied together
    rx, ry = cx - 0.38, 0.385 * f
    for y in (cy - ry, cy + ry):
        bit(box(0.2, 0.03, 0.5), H, 'steel', place(rx - 0.01, y, cz), bevel=0.006)
    for k in (-1, 1):
        rz = cz + k * 0.19
        part(prism([(rx - 0.28, cy - ry + 0.055), (rx - 0.28, cy + ry - 0.055), (rx - 0.22, cy + ry - 0.015), (rx, cy + ry - 0.015), (rx, cy - ry + 0.015), (rx - 0.22, cy - ry + 0.015)], 0.03), H, 'paint', place(0, 0, rz), bevel=0.01)
        part(cyl(0.014, 0.014, ry * 2 + 0.03, 'y', 8), H, 'steel', place(rx - 0.03, cy, rz), bevel=0)
        for y in (cy - 0.3, cy, cy + 0.3):
            bit(box(0.07, 0.04, 0.045), H, 'steel', place(rx - 0.035, y, rz), bevel=0.005)
        rivets(H, [(rx - 0.12 - j * 0.06, y, rz + e * 0.016) for j in range(3) for y in (cy - ry + 0.075, cy + ry - 0.075) for e in (-1, 1)], 0.008)
    part(tube([(rx - 0.24, cy + 0.24, cz - 0.19), (rx - 0.24, cy + 0.24, cz + 0.19)], 0.01, 6), H, 'bright', bevel=0)
    for k in (-1, 1):
        bit(box(0.04, 0.04, 0.03), H, 'steel', place(rx - 0.24, cy + 0.24, cz + k * 0.19), bevel=0.004)
    # tail light on the engine cover; the exhaust leaves the cover's side and runs aft along the deck
    bit(box(0.03, 0.08, 0.1), H, 'steel', place(-2.1, 1.3, s * 0.16))
    part(cyl(0.03, 0.03, 0.02, 'x', 10), H, 'red', place(-2.118, 1.3, s * 0.16), bevel=0)
    part(tube([(-1.45, 1.3, s * 0.25), (-1.45, 1.3, s * 0.35), (-1.55, 1.3, s * 0.4), (-1.98, 1.3, s * 0.4), (-2.1, 1.34, s * 0.4)], 0.04, 12), H, 'steel', bevel=0)
    part(cyl(0.03, 0.03, 0.012, 'x', 12), H, 'rubber', place(-2.102, 1.341, s * 0.4, 0, 0, -0.32), bevel=0)
    part(torus(0.045, 0.01, 'x', 12, 4), H, 'steel', place(-1.7, 1.3, s * 0.4), bevel=0)
    for x in (-1.62, -1.9):
        bit(box(0.05, 0.12, 0.05), H, 'steel', place(x, 1.22, s * 0.4), bevel=0.005)


mirror_z(deck_side)

# engine cover on the stern deck, breathing through a sunken grille; it is low enough for the gun to pass over
cover = prism([(-2.1, 1.14), (-1.12, 1.14), (-1.12, 1.35), (-1.26, 1.45), (-1.95, 1.45), (-2.08, 1.37)], 0.54)
part(cut(cover, moved(box(0.52, 0.14, 0.38), place(-1.64, 1.45, 0))), H, 'paint', bevel=0.025, segs=2)
bit(cut(box(0.62, 0.02, 0.48), box(0.52, 0.1, 0.38)), H, 'paint', place(-1.64, 1.457, 0), bevel=0.006)
for i in range(6):
    part(box(0.025, 0.075, 0.37), H, 'steel', place(-1.86 + i * 0.088, 1.41, 0, 0, 0, 0.6), bevel=0)
studs(H, [(-1.64 + bx, 1.47, bz) for bx in (-0.285, 0, 0.285) for bz in (-0.215, 0.215)], 0.012, 0.012)
bit(box(0.02, 0.16, 0.3), H, 'paint', place(-1.115, 1.25, 0), bevel=0.005)
studs(H, [(-1.1, 1.25 + by, bz) for by in (-0.06, 0.06) for bz in (-0.12, 0.12)], 0.01, 0.012, 'x')
# the drive: a shaft in a casing from the engine over the stern to a gearbox, and a cross shaft from it to each fan
part(tube([(-2.0, 1.3, 0), (-2.5, 1.2, 0), (FX - 0.06, FY + 0.03, 0)], 0.06, 12), H, 'steel', bevel=0)
part(torus(0.065, 0.014, 'x', 14, 6), H, 'steel', place(-2.13, 1.28, 0, 0, 0, 0.19), bevel=0)
part(box(0.22, 0.22, 0.26), H, 'paint', place(FX - 0.06, FY, 0), bevel=0.02)
studs(H, [(FX - 0.06 + bx, FY + 0.112, bz) for bx in (-0.07, 0.07) for bz in (-0.09, 0.09)], 0.012, 0.012)
part(tube([(FX - 0.06, FY, -FZ + 0.42), (FX - 0.06, FY, FZ - 0.42)], 0.045, 12), H, 'steel', bevel=0)
for z in (-0.55, -0.145, 0.145, 0.55):
    part(cyl(0.068, 0.068, 0.03, 'z', 14), H, 'steel', place(FX - 0.06, FY, z), bevel=0.005, segs=1)

# stowage: fuel cans in a rack to port, a strapped crate to starboard, a lifebelt and a boat hook on the rails
for k in (-1, 1):
    part(box(0.14, 0.3, 0.22), H, 'green', place(-1.25 + k * 0.085, 1.31, -1.0), bevel=0.03)
    part(cyl(0.022, 0.022, 0.04, 'y', 8), H, 'steel', place(-1.25 + k * 0.085, 1.47, -0.94), bevel=0)
    part(tube([(-1.25 + k * 0.085, 1.455, -1.07), (-1.25 + k * 0.085, 1.485, -1.05), (-1.25 + k * 0.085, 1.485, -0.99)], 0.008, 4), H, 'steel', bevel=0)
bit(cut(box(0.36, 0.1, 0.27), moved(box(0.32, 0.2, 0.23), place(0, 0.03, 0))), H, 'steel', place(-1.25, 1.2, -1.0), bevel=0.004)
part(box(0.37, 0.02, 0.025), H, 'canvas', place(-1.25, 1.39, -1.115), bevel=0)
part(box(0.4, 0.2, 0.34), H, 'canvas', place(-1.25, 1.256, 1.0), bevel=0.015)
for x in (-1.36, -1.14):
    part(box(0.04, 0.21, 0.35), H, 'steel', place(x, 1.258, 1.0), bevel=0.003, segs=1)
part(torus(0.17, 0.042, 'z', 24, 8), H, 'canvas', place(0.78, 1.29, 1.385, 0, 0.1, 0), bevel=0)
for a in (0.8, 2.37, 3.94, 5.5):
    part(torus(0.045, 0.006, 'y', 10, 4), H, 'red', place(0.78 + math.cos(a) * 0.17, 1.29 + math.sin(a) * 0.17, 1.385, 0, 0.1, a - PI / 2) @ Matrix.Rotation(PI / 2, 4, 'Z'), bevel=0)
part(tube([(0.95, 1.37, -1.385), (-0.85, 1.37, -1.455)], 0.016, 6), H, 'canvas', bevel=0)
part(tube([(0.95, 1.37, -1.385), (1.02, 1.37, -1.382), (1.05, 1.4, -1.38), (1.02, 1.43, -1.382)], 0.008, 4), H, 'steel', bevel=0)
for x, z in ((0.52, -1.425), (-0.47, -1.465)):
    bit(box(0.03, 0.06, 0.06), H, 'steel', place(x, 1.36, z), bevel=0.004)

# ---------------------------------------------------------------- turret

DOME = [(1.29, 0.8), (1.29, 0.93), (1.31, 0.95), (1.45, 0.95), (1.58, 0.915), (1.7, 0.84), (1.8, 0.73), (1.87, 0.62), (1.91, 0.52), (1.92, 0.46)]
LONG = 1.05  # the dome is a little longer than it is wide


def dome_r(y):
    for (y0, r0), (y1, r1) in zip(DOME[1:], DOME[2:]):
        if y0 <= y <= y1:
            return r0 + (r1 - r0) * (y - y0) / (y1 - y0)
    return DOME[-1][1]


def on_dome(a, y, out=0.0):
    r = dome_r(y) + out
    return (math.cos(a) * r * LONG, y, math.sin(a) * r)


part(scaled(lathe_y(DOME, 40), x=LONG), T, 'paint', bevel=0.012)
part(lathe_y([(1.262, 0.7), (1.262, 0.78), (1.295, 0.78), (1.295, 0.7)], 40), T, 'steel', bevel=0)
# weld beads where the dome's plates meet, and the bolts of its base ring
part(scaled(torus(0.952, 0.007, 'y', 40, 4), x=LONG), T, 'paint', place(0, 1.452, 0), bevel=0)
for deg in (42, 90, 138, 222, 270, 318):
    part(tube([on_dome(deg * RAD, y, 0.001) for y in (1.455, 1.58, 1.7, 1.8, 1.87, 1.912)], 0.007, 4), T, 'paint', bevel=0)
studs(T, [place(*on_dome(i / 28 * 2 * PI, 1.375), 0, -i / 28 * 2 * PI, 0) for i in range(28)], 0.02, 0.03, 'x')
# cheeks either side of the slot the gun rises through
for s in (-1, 1):
    part(prism(arc(1.0, -24, 14, 6, 0, 1.8) + [(0.42, 2.045), (0.05, 1.96), (0.05, 1.5)], 0.075), T, 'paint', place(0, 0, s * 0.275), bevel=0.014)
    studs(T, [(0.55 + j * 0.16, 1.98 - j * 0.012, s * 0.315) for j in range(3)] + [(0.9, 1.6 + j * 0.14, s * 0.315) for j in range(3)], 0.014, 0.015, 'z')


def turret_side(s):
    # smoke launchers on a bracket, high enough to pass over the cabin
    part(box(0.6, 0.05, 0.16), T, 'steel', place(-0.05, 1.67, s * 0.9), bevel=0.01, segs=1)
    for i in range(4):
        px, turn = -0.05 + (i - 1.5) * 0.15, -s * (0.9 + i * 0.12)
        part(cyl(0.05, 0.05, 0.26, 'x', 12), T, 'steel', place(px, 1.76, s * 0.95, 0, turn, 0.45), bevel=0.005, segs=1)
        part(cyl(0.037, 0.037, 0.02, 'x', 12), T, 'rubber', place(px, 1.76, s * 0.95, 0, turn, 0.45) @ place(0.125, 0, 0), bevel=0)
    # grab rails on the rear quarter, a lifting eye, a periscope beside the hatch
    pts = [on_dome(s * a * RAD, 1.76, 0.06) for a in (112, 124, 136, 148)]
    part(tube([on_dome(s * 110 * RAD, 1.76, -0.01)] + pts + [on_dome(s * 150 * RAD, 1.76, -0.01)], 0.011, 4), T, 'steel', bevel=0)
    part(torus(0.045, 0.014, 'x', 12, 6), T, 'steel', place(*on_dome(s * 75 * RAD, 1.86, 0.0)), bevel=0)
    bit(box(0.16, 0.07, 0.07), T, 'paint', place(-0.2, 1.95, s * 0.36), bevel=0.01)
    part(box(0.12, 0.04, 0.012), T, 'glass', place(-0.2, 1.955, s * 0.398), bevel=0)


mirror_z(turret_side)
# commander's hatch: a ring, a domed lid on a hinge, a handle
part(cyl(0.25, 0.25, 0.025, 'y', 28), T, 'steel', place(-0.2, 1.928, 0), bevel=0.006, segs=1)
part(moved(lathe_y([(1.935, 0.215), (1.955, 0.215), (1.972, 0.17), (1.98, 0.06)], 28), place(-0.2, 0, 0)), T, 'paint', bevel=0.006, segs=1)
bit(box(0.09, 0.045, 0.18), T, 'steel', place(-0.44, 1.945, 0), bevel=0.008)
part(torus(0.06, 0.01, 'z', 12, 6, PI), T, 'steel', place(-0.2, 1.975, 0), bevel=0)
# gunner's sight on a post to one side, a wind and laser mast on the other
part(cyl(0.055, 0.065, 0.2, 'y', 12), T, 'steel', place(0.15, 1.96, 0.52), bevel=0.006, segs=1)
part(box(0.24, 0.17, 0.2), T, 'paint', place(0.16, 2.12, 0.52), bevel=0.02)
part(box(0.012, 0.1, 0.13), T, 'glass', place(0.283, 2.125, 0.52), bevel=0)
bit(box(0.1, 0.016, 0.22), T, 'paint', place(0.27, 2.213, 0.52), bevel=0.004)
studs(T, [(0.16 + bx, 2.12, 0.622) for bx in (-0.08, 0.08)], 0.012, 0.012, 'z')
part(cyl(0.04, 0.05, 0.12, 'y', 10), T, 'steel', place(0.15, 1.93, -0.52), bevel=0.005, segs=1)
part(cyl(0.012, 0.014, 0.3, 'y', 6), T, 'steel', place(0.15, 2.13, -0.52), bevel=0)
part(cyl(0.05, 0.05, 0.05, 'y', 12), T, 'paint', place(0.15, 2.05, -0.52), bevel=0.008, segs=1)
part(cyl(0.052, 0.052, 0.018, 'y', 12), T, 'glass', place(0.15, 2.05, -0.52), bevel=0)
bit(box(0.12, 0.014, 0.014), T, 'steel', place(0.15, 2.28, -0.52), bevel=0)
# a bin on the back of the dome with a lid and latches; the aerial stands on it
part(box(0.36, 0.3, 0.8), T, 'paint', place(-0.78, 1.55, 0), bevel=0.025)
bit(box(0.38, 0.022, 0.82), T, 'paint', place(-0.78, 1.708, 0), bevel=0.008)
for z in (-0.25, 0.25):
    bit(box(0.02, 0.08, 0.06), T, 'steel', place(-0.968, 1.66, z), bevel=0.004)
part(tube([(-0.975, 1.5, -0.12), (-1.0, 1.5, -0.1), (-1.0, 1.5, 0.1), (-0.975, 1.5, 0.12)], 0.008, 4), T, 'steel', bevel=0)
part(tube([(-0.62, 1.72, 0.3), (-0.5, 1.84, 0.3), (-0.42, 1.9, 0.2), (-0.44, 1.93, 0.08)], 0.012, 6), T, 'rubber', bevel=0)

# ---------------------------------------------------------------- gun (about its own pivot)

# a wedge of armour that turns with the gun inside the slot, so the gun stays joined to the dome at any elevation
part(prism([(0.0, 0.0)] + arc(0.97, -30, 22, 8), 0.44), G, 'paint', bevel=0.02)
studs(G, [(math.cos(d * RAD) * 0.86, math.sin(d * RAD) * 0.86, k * 0.222) for d in (-22, -8, 6, 18) for k in (-1, 1)], 0.014, 0.014, 'z')
part(box(0.55, 0.4, 0.4), G, 'paint', place(1.17, 0, 0), bevel=0.035, segs=2)
bit(box(0.3, 0.014, 0.24), G, 'paint', place(1.2, 0.203, 0), bevel=0.004)
studs(G, [(1.2 + bx, 0.212, bz) for bx in (-0.12, 0.12) for bz in (-0.09, 0.09)], 0.011, 0.012)
studs(G, [(1.447, by, bz) for by in (-0.14, 0.14) for bz in (-0.14, 0.14)], 0.016, 0.02, 'x')
# sight riding on the gun
part(box(0.26, 0.09, 0.12), G, 'paint', place(1.12, 0.255, -0.1), bevel=0.012)
part(cyl(0.035, 0.035, 0.012, 'x', 12), G, 'glass', place(1.252, 0.258, -0.1), bevel=0)
# the bore runs between two rails held apart by insulating bars; it is open at the muzzle and dark inside
for s in (-1, 1):
    rail = cut(box(1.95, 0.2, 0.07), *[moved(box(0.24, 0.1, 0.03), place(-0.48 + i * 0.4 + 0.2, 0, s * 0.035)) for i in range(4)])
    part(rail, G, 'steel', place(2.22, 0, s * 0.115), bevel=0.008)
    part(box(1.8, 0.03, 0.15), G, 'paint', place(2.2, s * 0.088, 0), bevel=0.006, segs=1)
    # capacitor bank with cooling fins, and its cable to the coils
    part(box(0.55, 0.2, 0.15), G, 'paint', place(1.45, 0, s * 0.3), bevel=0.02)
    for i in range(7):
        part(box(0.014, 0.17, 0.03), G, 'steel', place(1.26 + i * 0.062, 0, s * 0.385), bevel=0)
    part(cyl(0.05, 0.05, 0.03, 'x', 12), G, 'steel', place(1.735, 0, s * 0.3), bevel=0.006, segs=1)
    part(tube([(1.74, -0.02, s * 0.3), (1.82, -0.1, s * 0.27), (1.9, -0.165, s * 0.17), (2.7, -0.165, s * 0.17), (2.76, -0.13, s * 0.14)], 0.018, 6), G, 'rubber', bevel=0)
    part(cyl(0.022, 0.022, 0.9, 'x', 8), G, 'bright', place(1.75, 0.15, s * 0.06), bevel=0)
part(box(1.3, 0.13, 0.15), G, 'rubber', place(1.95, 0, 0), bevel=0)
# coil housings; the glowing ring the game adds lies in the groove of each
COIL = [(-0.04, 0.15), (-0.04, 0.2), (0.05, 0.2), (0.05, 0.186), (0.09, 0.186), (0.09, 0.2), (0.12, 0.2), (0.12, 0.15)]
for x in (1.5, 1.9, 2.3, 2.7):
    part(lathe(COIL + COIL[:1], 28, close_start=False, close_end=False), G, 'steel', place(x, 0, 0), bevel=0, smooth=30)
    bit(box(0.07, 0.03, 0.09), G, 'steel', place(x, 0.208, 0), bevel=0.005)
    studs(G, [place(x - 0.04, math.cos(a * RAD) * 0.175, math.sin(a * RAD) * 0.175) for a in (45, 135, 225, 315)], 0.012, 0.014, 'x')
# muzzle: a heavy frame that ties the rails together, with the bore through it
part(cut(box(0.15, 0.3, 0.36), box(0.3, 0.145, 0.16)), G, 'steel', place(3.1, 0, 0), bevel=0.012)
studs(G, [(3.18, by, bz) for by in (-0.115, 0.115) for bz in (-0.14, 0.14)], 0.014, 0.014, 'x')
bit(box(0.08, 0.05, 0.04), G, 'steel', place(3.08, 0.17, 0), bevel=0.006)

# ---------------------------------------------------------------- out

finish(OUT, 'hover', occluders=[moved(box(16, 0.1, 12), place(0, -0.05, 0))], gun_at=(0.0, 1.8, 0.0))
