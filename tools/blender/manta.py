"""
The Manta: a delta-winged skimmer on a rubber skirt, pushed by one great fan at the stern. Run with

    blender --background --python tools/blender/manta.py -- public/models

The fan's hub and blades are not here: they spin in the game, so the game builds them, and the whip antenna bends
there too. Sizes follow `manta()` in src/client/scene/vehicles.ts so the two fit each other: the fan turns at
(-1.6, 1.98, 0) inside a duct 0.737 wide, the turret ring is at y = 1.4, the gun pivot at y = 1.8, the two muzzles
3.2 ahead of the pivot and 0.2 either side of the middle.
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa
import bmesh
from mathutils import Matrix, Vector

OUT = os.path.abspath(sys.argv[sys.argv.index('--') + 1])
reset()
H, T, G = 'hull', 'turret', 'gun'
PI = math.pi

# ---------------------------------------------------------------- helpers of this vehicle


def sym(half):
    """A plan outline from its z > 0 half, listed bow to stern."""
    return half + [(x, -z) for x, z in reversed(half)]


def inset(poly, d):
    """The outline moved inward by d (outward when negative), corners kept sharp."""
    n = len(poly)
    area = sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1] for i in range(n))
    sg = 1 if area > 0 else -1

    def nrm(a, b):
        dx, dz = b[0] - a[0], b[1] - a[1]
        ln = math.hypot(dx, dz)
        return (-dz / ln * sg, dx / ln * sg)
    out = []
    for i in range(n):
        n1, n2 = nrm(poly[i - 1], poly[i]), nrm(poly[i], poly[(i + 1) % n])
        k = d / (1 + n1[0] * n2[0] + n1[1] * n2[1])
        out.append((poly[i][0] + (n1[0] + n2[0]) * k, poly[i][1] + (n1[1] + n2[1]) * k))
    return out


def stack(loops, bottom=True, top=True, wrap=False):
    """Plan outlines at rising heights joined by plates. `wrap` joins the last back to the first, for a hollow band."""
    bm = bmesh.new()
    rings = [[bm.verts.new((x, y, z)) for x, z in pts] for pts, y in loops]
    n = len(rings[0])
    pairs = list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if wrap else [])
    for a, b in pairs:
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    if bottom and not wrap:
        bm.faces.new(rings[0])
    if top and not wrap:
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def band(outer, inner, y0, y1):
    return stack([(outer, y0), (outer, y1), (inner, y1), (inner, y0)], wrap=True)


def skin(rings):
    """Rings of points in space joined in order, with both ends closed."""
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in r] for r in rings]
    n = len(vs[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bm.faces.new(vs[0])
    bm.faces.new(vs[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def lathe_y(profile, seg=28, close_start=True, close_end=True):
    """Turns a profile of (y, radius) about the upright axis."""
    return moved(lathe(profile, seg, close_start, close_end), Matrix.Rotation(PI / 2, 4, 'Z'))


def standing(at, n):
    """A placement whose y stands along n, for bolts and bosses on any face."""
    n = Vector(n).normalized()
    a = Vector((1, 0, 0)) if abs(n.x) < 0.9 else Vector((0, 0, 1))
    return frame(at, n.cross(a), n)


def bolt(group, at, n=(0, 1, 0), r=0.02, h=0.02, mat='bright'):
    part(cyl(r, r, h, 'y', 6), group, mat, standing(at, n), bevel=0)


def rod(p, q, r, seg=8):
    """A straight round bar from p to q."""
    p, q = Vector(p), Vector(q)
    d = q - p
    a = (0, 1, 0) if abs(d.normalized().y) < 0.9 else (1, 0, 0)
    return moved(cyl(r, r, d.length, 'x', seg), frame((p + q) / 2, d, a))


def bar(p, q, w, t, across=(1, 0, 0)):
    """A flat bar from p to q, its width lying along `across`."""
    p, q = Vector(p), Vector(q)
    d = q - p
    return moved(box(d.length, t, w), frame((p + q) / 2, d, d.cross(Vector(across))))


def facet(b0, b1, t0, t1, centre):
    """A sloped plate between two base corners and the two above them: a point on its foot, and its axes."""
    b0, b1, t0, t1 = Vector(b0), Vector(b1), Vector(t0), Vector(t1)
    u = (b1 - b0).normalized()
    up = (t0 + t1) / 2 - (b0 + b1) / 2
    n = u.cross(up).normalized()
    if n.dot((b0 + b1) / 2 - Vector(centre)) < 0:
        n = -n
    up = up - u * up.dot(u)
    return (b0 + b1) / 2, u, up.normalized(), n, up.length


def drop_below(bm, y):
    """Takes away the faces that lie wholly under a height: an underside nobody sees."""
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(v.co.y < y for v in f.verts)], context='FACES')
    return bm


def calm(ob, above, k=0.35):
    """Turns the wear mask down above a height. Lines cut into a plate put corners all over it, and paint
    would otherwise chip across the whole plate instead of only along its outer edges."""
    me = ob.data
    for v, w in zip(me.vertices, me.attributes['wear'].data):
        if v.co.z > above:  # the part is already in Blender's axes: its z is the game's y
            w.value *= k
    return ob


# ---------------------------------------------------------------- hull: skirt, rail and deck

# a blunt arrowhead, widest at the stern
RIM = sym([(2.7, 0.25), (1.3, 1.05), (-1.7, 1.95), (-2.3, 1.7)])
SWEEP = math.atan2(0.9, 3.0)  # how far the wing's edge is turned from the keel
DECK = 1.08
TOP = inset(RIM, 0.17)


def ztop(x):
    """Where the flat of the deck ends on the wing, at a place along the keel."""
    return 1.05 + 0.3 * (1.3 - x) - 0.1775


# the air bag, and a finger of the skirt every stride along it
part(stack([(inset(RIM, 0.1), 0.14), (inset(RIM, -0.03), 0.34), (inset(RIM, -0.03), 0.62), (inset(RIM, 0.03), 0.8), (inset(RIM, 0.25), 0.8), (inset(RIM, 0.25), 0.14)], wrap=True), H, 'rubber', bevel=0.03)
skirt, rail = inset(RIM, 0.03 - 0.06), inset(RIM, -0.05)
for i in range(len(skirt)):
    (x, z), (nx, nz) = skirt[i], skirt[(i + 1) % len(skirt)]
    count, a = max(1, round(math.hypot(nx - x, nz - z) / 0.42)), math.atan2(nz - z, nx - x)
    out = Vector((math.sin(a), 0, -math.cos(a)))
    if out.dot(Vector((x + nx, 0, z + nz))) < 0:
        out = -out
    for j in range(count):
        k = (j + 0.5) / count
        finger = ball(1.0, 12, 6)
        bmesh.ops.scale(finger, vec=(0.225, 0.345, 0.3), verts=finger.verts)
        part(finger, H, 'rubber', place(x + (nx - x) * k, 0.42, z + (nz - z) * k, 0, -a, 0), bevel=0)
        # the band that holds the skirt is bolted through between the fingers
        (rx, rz), (qx, qz) = rail[i], rail[(i + 1) % len(rail)]
        for kk in (k + 0.5 / count,):
            bolt(H, Vector((rx + (qx - rx) * kk, 0.8, rz + (qz - rz) * kk)) + out * 0.004, out, 0.022, 0.024)
part(band(rail, inset(RIM, 0.06), 0.755, 0.845), H, 'steel', bevel=0.012)
part(band(inset(RIM, -0.006), inset(RIM, 0.03), 0.9, 0.94), H, 'beacon', bevel=0)

# the deck: a wall, a rounded shoulder and a flat top with wells and panel lines cut into it
deck = stack([(inset(RIM, 0.03), 0.82), (RIM, 0.86), (RIM, 0.97), (inset(RIM, 0.02), 1.0), (inset(RIM, 0.14), 1.07), (TOP, DECK)])
LOUVRE, LIFT = (0.55, 0.88), (-0.9, 1.12)
lines = []


def groove(x0, z0, x1, z1):
    ln = math.hypot(x1 - x0, z1 - z0)
    lines.append(moved(box(ln, 0.028, 0.014), place((x0 + x1) / 2, DECK, (z0 + z1) / 2, 0, -math.atan2(z1 - z0, x1 - x0), 0)))


for s in (-1, 1):
    lines.append(moved(box(0.8, 0.2, 0.3), place(LOUVRE[0], DECK, s * LOUVRE[1], 0, s * SWEEP, 0)))
    lines.append(moved(cyl(0.33, 0.33, 0.36, 'y', 32), place(LIFT[0], DECK, s * LIFT[1])))
    groove(1.2, s * 0.6, 1.2, s * (ztop(1.2) - 0.03))
    groove(0.02, s * 0.84, 0.02, s * (ztop(0.02) - 0.03))
    groove(-0.42, s * 0.7, -0.42, s * (ztop(-0.42) - 0.03))
    groove(-1.4, s * 0.6, -1.4, s * (ztop(-1.4) - 0.03))
    groove(-1.4, s * 0.98, -2.1, s * 0.98)
    groove(-0.42, s * 1.6, -1.4, s * 1.6)
groove(-2.1, -0.4, -2.1, 0.4)
calm(part(drop_below(cut(deck, *lines), 0.83), H, 'paint', bevel=0.012), 1.02)


def wing(s):
    # a louvred intake let into the wing, lying along its edge
    at = place(LOUVRE[0], DECK, s * LOUVRE[1], 0, s * SWEEP, 0)
    part(cut(box(0.9, 0.024, 0.4), box(0.8, 0.2, 0.3)), H, 'paint', at @ place(0, 0.006, 0), bevel=0.006)
    for i in range(9):
        part(box(0.02, 0.105, 0.3), H, 'steel', at @ place(-0.36 + i * 0.09, -0.048, 0, 0, 0, 0.6), bevel=0)
    for bx in (-0.42, 0, 0.42):
        for bz in (-0.175, 0.175):
            bolt(H, at @ Vector((bx, 0.022, bz)), r=0.016)
    # a lift fan in a well, under a bellmouth and a guard
    fx, fz = LIFT[0], s * LIFT[1]
    part(lathe_y([(1.07, 0.4), (1.1, 0.4), (1.125, 0.385), (1.132, 0.36), (1.115, 0.336), (1.07, 0.33), (1.07, 0.4)], 36, False, False), H, 'paint', place(fx, 0, fz), bevel=0, smooth=50)
    part(cyl(0.328, 0.328, 0.02, 'y', 32), H, 'steel', place(fx, 0.912, fz), bevel=0)
    part(cyl(0.075, 0.085, 0.15, 'y', 16), H, 'steel', place(fx, 0.99, fz), bevel=0.008)
    part(cyl(0.03, 0.075, 0.04, 'y', 16), H, 'steel', place(fx, 1.085, fz), bevel=0)
    for i in range(7):
        a = i / 7 * 2 * PI
        m = Matrix.Translation((fx + math.cos(a) * 0.2, 1.0, fz + math.sin(a) * 0.2)) @ Matrix.Rotation(-a, 4, 'Y') @ Matrix.Rotation(0.65, 4, 'X')
        part(box(0.25, 0.012, 0.11), H, 'steel', m, bevel=0)
    for r in (0.13, 0.25):
        part(torus(r, 0.008, 'y', 20, 4), H, 'steel', place(fx, 1.138, fz), bevel=0)
    for a in (0.4, 0.4 + PI / 2):
        c, sn = math.cos(a) * 0.37, math.sin(a) * 0.37
        part(rod((fx - c, 1.138, fz - sn), (fx + c, 1.138, fz + sn), 0.009, 6), H, 'steel', bevel=0)
    # access panels, each held by its own fasteners
    for (px, pz, w, d, turn) in ((-0.2, 1.1, 0.3, 0.22, s * SWEEP), (-1.82, 0.74, 0.4, 0.3, 0), (1.6, 0.36, 0.26, 0.16, -s * 0.52)):
        m = place(px, DECK + 0.004, s * pz, 0, turn, 0)
        part(box(w, 0.012, d), H, 'paint', m, bevel=0.004)
        for bx in (-1, 0, 1):
            for bz in (-1, 1):
                bolt(H, m @ Vector((bx * (w / 2 - 0.03), 0.008, bz * (d / 2 - 0.03))), r=0.011, h=0.008)
    # a filler cap
    part(cyl(0.07, 0.075, 0.03, 'y', 16), H, 'steel', place(-1.95, DECK + 0.012, s * 1.25), bevel=0.006)
    part(box(0.1, 0.014, 0.025), H, 'bright', place(-1.95, DECK + 0.032, s * 1.25, 0, 0.5, 0), bevel=0)
    # rivets along the edge of the wing and across the stern
    for i in range(19):
        x = 1.15 - i * 0.172
        bolt(H, (x, DECK + 0.003, s * (ztop(x) - 0.05)), r=0.013, h=0.01)
    for i in range(7):
        bolt(H, (-2.03, DECK + 0.003, s * (0.12 + i * 0.2)), r=0.013, h=0.01)
    # lifting eyes, and a cleat to tie up by
    for x, z in ((1.32, 0.72), (-2.0, 1.42)):
        part(cyl(0.05, 0.055, 0.016, 'y', 10), H, 'steel', place(x, DECK + 0.006, s * z), bevel=0)
        part(torus(0.045, 0.014, 'z', 12, 6), H, 'steel', place(x, DECK + 0.05, s * z, 0, s * 0.6, 0), bevel=0)
    part(box(0.05, 0.05, 0.05), H, 'steel', place(-1.95, DECK + 0.02, s * 0.62), bevel=0.008)
    part(tube([(-2.06, DECK + 0.06, s * 0.62), (-1.84, DECK + 0.06, s * 0.62)], 0.016), H, 'steel', bevel=0)
    # headlamp in a faired pod on the bow
    ly, lz = 1.12, s * 0.2
    part(lathe([(2.16, 0.02), (2.22, 0.065), (2.34, 0.088), (2.5, 0.092), (2.52, 0.08)], 18), H, 'paint', place(0, ly, lz), bevel=0, smooth=50)
    part(cyl(0.076, 0.076, 0.012, 'x', 18), H, 'lamp', place(2.522, ly, lz), bevel=0)
    part(torus(0.082, 0.011, 'x', 18, 6), H, 'steel', place(2.518, ly, lz), bevel=0)
    part(box(0.16, 0.012, 0.2), H, 'paint', place(2.49, ly + 0.098, lz, 0, 0, -0.08), bevel=0.004)
    # exhaust stub out of the flank of the spine, under a slotted heat shield
    aim = Vector((-0.72, 0.2, s * 0.66)).normalized()
    root = Vector((-1.17, 1.2, s * 0.5))
    lay = frame(root, aim, (0, 1, 0))
    part(lathe([(0, 0.07), (0.25, 0.07), (0.27, 0.082), (0.32, 0.082), (0.32, 0.058), (0.06, 0.058)], 18), H, 'steel', lay, bevel=0)
    part(cyl(0.057, 0.057, 0.01, 'x', 14), H, 'rubber', lay @ place(0.07, 0, 0), bevel=0)
    shield = cut(box(0.3, 0.012, 0.2), *[moved(box(0.03, 0.1, 0.13), place(-0.1 + i * 0.066, 0, 0)) for i in range(4)])
    part(shield, H, 'steel', lay @ place(0.2, 0.125, 0), bevel=0)
    for bx in (0.08, 0.32):
        for bz in (-0.075, 0.075):
            part(cyl(0.01, 0.01, 0.07, 'y', 6), H, 'steel', lay @ place(bx, 0.09, bz), bevel=0)
    part(cyl(0.105, 0.105, 0.03, 'x', 18), H, 'steel', lay @ place(0.075, 0, 0), bevel=0.006)


mirror_z(wing)
# towing eye on the bow
part(box(0.14, 0.02, 0.12), H, 'steel', place(2.4, DECK + 0.008, 0), bevel=0.006)
part(torus(0.05, 0.016, 'z', 14, 6), H, 'steel', place(2.4, DECK + 0.06, 0), bevel=0)

# ---------------------------------------------------------------- hull: spine, cockpit and turret seat

SB = sym([(2.15, 0.36), (1.75, 0.55), (-1.15, 0.55), (-1.45, 0.3)])
ST = sym([(1.5, 0.3), (1.34, 0.4), (-1.0, 0.4), (-1.2, 0.22)])
S0, S1 = 1.06, 1.4
part(stack([(SB, S0), (ST, S1)], bottom=False), H, 'paint', bevel=0.03, segs=3)
MID = (0.3, 1.2, 0)

# windscreen: three panes in a frame on the nose plate, under a brow
mid, u, up, n, tall = facet((2.15, S0, -0.36), (2.15, S0, 0.36), (1.5, S1, -0.3), (1.5, S1, 0.3), MID)
part(box(0.6, 0.02, 0.3), H, 'paint', frame(mid + up * 0.46 + n * 0.008, u, n), bevel=0.008)
for k in (-1, 0, 1):
    part(box(0.165, 0.016, 0.22), H, 'glass', frame(mid + up * 0.46 + u * k * 0.185 + n * 0.018, u, n), bevel=0)
for k in (-0.5, 0.5):
    part(box(0.02, 0.022, 0.24), H, 'steel', frame(mid + up * 0.46 + u * k * 0.185 + n * 0.022, u, n), bevel=0)
part(box(0.64, 0.02, 0.07), H, 'paint', frame(mid + up * 0.65 + n * 0.035, u, n), bevel=0.006)
part(rod(mid + up * 0.36 + u * 0.02 + n * 0.034, mid + up * 0.55 + u * 0.13 + n * 0.034, 0.006, 6), H, 'steel', bevel=0)
part(cyl(0.016, 0.016, 0.03, 'y', 8), H, 'steel', frame(mid + up * 0.32 + n * 0.02, u, n), bevel=0)
for k in (-1, 1):
    for t in (0.33, 0.59):
        bolt(H, mid + up * t + u * k * 0.275 + n * 0.02, n, 0.011, 0.01)
# a camera ball low on the nose
part(cyl(0.07, 0.08, 0.03, 'y', 16), H, 'steel', frame(mid + up * 0.14 + n * 0.012, u, n), bevel=0.006)
part(ball(0.055, 14, 8), H, 'glass', frame(mid + up * 0.14 + n * 0.035, u, n), bevel=0)


def spine(s):
    # a quarter light either side of the windscreen
    mid, u, up, n, tall = facet((2.15, S0, s * 0.36), (1.75, S0, s * 0.55), (1.5, S1, s * 0.3), (1.34, S1, s * 0.4), MID)
    part(box(0.25, 0.018, 0.24), H, 'paint', frame(mid + up * 0.3 + n * 0.006, u, n), bevel=0.006)
    part(box(0.19, 0.014, 0.18), H, 'glass', frame(mid + up * 0.3 + n * 0.014, u, n), bevel=0)

    def flank(x, h, lift=0.0):
        """A point on the long side plate: x along the keel, h from its foot (0) to its top (1)."""
        return Vector((x, S0 + 0.34 * h, s * (0.55 - 0.15 * h))) + nrm * lift
    nrm = Vector((0, 0.4036, s * 0.915))
    fore = (1, 0, 0)
    # side window and a grab rail
    part(box(0.36, 0.018, 0.17), H, 'paint', frame(flank(1.2, 0.56, 0.006), fore, nrm), bevel=0.006)
    part(box(0.3, 0.014, 0.11), H, 'glass', frame(flank(1.2, 0.56, 0.014), fore, nrm), bevel=0)
    part(tube([flank(0.95, 0.8, 0.0), flank(0.95, 0.8, 0.05), flank(0.63, 0.8, 0.05), flank(0.63, 0.8, 0.0)], 0.011), H, 'steel', bevel=0)
    # engine bay: a bolted panel with louvres
    part(cut(box(0.5, 0.018, 0.26), box(0.4, 0.1, 0.17)), H, 'paint', frame(flank(-0.82, 0.5, 0.006), fore, nrm), bevel=0.005)
    for i in range(6):
        part(box(0.016, 0.045, 0.17), H, 'steel', frame(flank(-0.985 + i * 0.066, 0.5, 0.004), fore, nrm) @ place(0, 0, 0, 0, 0, 0.7), bevel=0)
    for bx in (-0.225, 0, 0.225):
        for hh in (0.2, 0.8):
            bolt(H, flank(-0.82 + bx, hh, 0.017), nrm, 0.011, 0.008)
    # the seat of the turret is bolted down all round
    for i in range(24):
        a = (i + 0.5) / 24 * 2 * PI
        if abs(math.sin(a)) * 0.79 > 0.6 and math.sin(a) * s > 0:
            bolt(H, (math.cos(a) * 0.79, 1.108, math.sin(a) * 0.79), r=0.016, h=0.016)
    # duct strut: a flat bar from the wing to the side of the duct, on a bolted foot
    foot, head = Vector((-1.75, DECK, s * 1.22)), Vector((-1.79, 1.98 - 0.835 * math.sin(0.42), s * 0.835 * math.cos(0.42)))
    part(bar(foot, head + (head - foot).normalized() * 0.03, 0.15, 0.035), H, 'paint', bevel=0.012)
    part(box(0.26, 0.026, 0.15), H, 'steel', place(foot.x, DECK + 0.01, foot.z), bevel=0.006)
    for bx in (-0.1, 0.1):
        bolt(H, (foot.x + bx, DECK + 0.026, foot.z + s * 0.045), r=0.014, h=0.012)
        bolt(H, (foot.x + bx, DECK + 0.026, foot.z - s * 0.045), r=0.014, h=0.012)


mirror_z(spine)
part(cyl(0.72, 0.76, 0.36, 'y', 44), H, 'paint', place(0, 1.22, 0), bevel=0.015)
part(cyl(0.83, 0.83, 0.025, 'y', 44), H, 'steel', place(0, 1.09, 0), bevel=0.006)
# driver's hatch, flush enough to pass under the turret
part(cyl(0.22, 0.22, 0.016, 'y', 24), H, 'steel', place(1.15, S1 + 0.006, 0), bevel=0.004)
part(cyl(0.18, 0.2, 0.03, 'y', 24), H, 'paint', place(1.15, S1 + 0.028, 0), bevel=0.008)
part(box(0.1, 0.014, 0.03), H, 'steel', place(1.2, S1 + 0.05, 0), bevel=0)
part(box(0.07, 0.03, 0.12), H, 'steel', place(1.15, S1 + 0.02, 0.23), bevel=0.006)
# the mount the whip antenna stands on
part(box(0.2, 0.02, 0.18), H, 'steel', place(-1.05, S1 + 0.008, -0.22), bevel=0.005)
for bx in (-0.07, 0.07):
    for bz in (-0.06, 0.06):
        bolt(H, (-1.05 + bx, S1 + 0.02, -0.22 + bz), r=0.011, h=0.008)

# ---------------------------------------------------------------- hull: the fan's duct, rudders and fins

FX, FY = -1.8, 1.98
part(cut(moved(box(0.63, 0.42, 1.04), place(-1.735, 1.19, 0)), moved(cyl(0.8, 0.8, 1.2, 'x', 44), place(FX, FY, 0))), H, 'paint', bevel=0.02)
duct = [(-1.49, 0.775), (-1.505, 0.75), (-1.56, 0.737), (-2.06, 0.737), (-2.1, 0.75), (-2.105, 0.77), (-2.08, 0.795), (-1.8, 0.84), (-1.6, 0.835), (-1.51, 0.805), (-1.49, 0.775)]
part(lathe(duct, 48, False, False), H, 'paint', place(0, FY, 0), bevel=0, smooth=50)
for x, r in ((-1.62, 0.838), (-1.98, 0.813)):
    part(torus(r, 0.012, 'x', 36, 5), H, 'steel', place(x, FY, 0), bevel=0)
    for i in range(12):
        a = (i + 0.5) / 12 * 2 * PI
        bolt(H, (x - 0.04, FY + math.cos(a) * (r + 0.006), math.sin(a) * (r + 0.006)), (0, math.cos(a), math.sin(a)), 0.013, 0.012)
# a guard over the mouth: rings on spokes from a boss in the middle
GX = -1.482
part(cyl(0.07, 0.07, 0.03, 'x', 14), H, 'steel', place(GX, FY, 0), bevel=0.006)
for r in (0.26, 0.48, 0.67):
    part(torus(r, 0.008, 'x', 32, 4), H, 'steel', place(GX, FY, 0), bevel=0)
for i in range(8):
    a = i / 8 * 2 * PI + 0.39
    part(rod((GX, FY + math.cos(a) * 0.06, math.sin(a) * 0.06), (GX - 0.004, FY + math.cos(a) * 0.775, math.sin(a) * 0.775), 0.009, 6), H, 'steel', bevel=0)
# the motor behind the fan, held by straightening vanes
part(lathe([(-2.34, 0.02), (-2.22, 0.085), (-1.98, 0.14), (-1.72, 0.14), (-1.69, 0.125)], 20), H, 'steel', place(0, FY, 0), bevel=0, smooth=50)
for i in range(5):
    a = (i + 0.5) / 5 * 2 * PI
    part(box(0.2, 0.62, 0.02), H, 'paint', place(-1.92, FY + math.cos(a) * 0.44, math.sin(a) * 0.44, a, 0, 0), bevel=0.005)


def tail(s):
    # rudder vane in the fan's wash, hung on lugs from the lip of the duct
    z = s * 0.3
    blade = [(-2.17, 0.012), (-2.21, 0.028), (-2.3, 0.032), (-2.62, 0.011), (-2.62, -0.011), (-2.3, -0.032), (-2.21, -0.028), (-2.17, -0.012)]
    part(plan(blade, 1.32), H, 'paint', place(0, FY - 0.66, z), bevel=0.005)
    for y in (FY - 0.4, FY, FY + 0.4):
        part(box(0.34, 0.022, 0.066), H, 'paint', place(-2.38, y, z), bevel=0.005)
    for y in (FY - 0.69, FY + 0.69):
        part(box(0.2, 0.04, 0.07), H, 'steel', place(-2.17, y, z), bevel=0.008)
    part(cyl(0.012, 0.012, 1.42, 'y', 8), H, 'steel', place(-2.25, FY, z), bevel=0)
    part(box(0.03, 0.02, 0.1), H, 'steel', place(-2.5, 1.6, z - s * 0.05), bevel=0)
    # swept tail fin: thick at the root, thin at the tip
    fz, y0, y1 = s * 1.5, 1.0, 2.3

    def section(x0, x1, y, t, t0, t1):
        """A slice through a blade at one height: blunt at the front, thickest a little behind it."""
        xm = x0 - 0.16 * (x0 - x1)
        return [(x0, y, fz + t0 / 2), (xm, y, fz + t / 2), (x1, y, fz + t1 / 2), (x1, y, fz - t1 / 2), (xm, y, fz - t / 2), (x0, y, fz - t0 / 2)]

    def lead(y):
        return -1.2 - 0.7 * (y - y0) / (y1 - y0)

    def hinge(y):
        return -1.95 - 0.29 * (y - y0) / (y1 - y0)

    def trail(y):
        return -2.26 - 0.14 * (y - y0) / (y1 - y0)
    part(skin([section(lead(y0), hinge(y0), y0, 0.11, 0.04, 0.08), section(lead(y1), hinge(y1), y1, 0.05, 0.03, 0.04)]), H, 'paint', bevel=0.008)
    # the rudder hangs behind it on three hinges, a finger's width clear
    r0, r1 = y0 + 0.17, y1 - 0.08
    part(skin([section(hinge(r0) - 0.014, trail(r0), r0, 0.07, 0.066, 0.024), section(hinge(r1) - 0.014, trail(r1), r1, 0.04, 0.038, 0.02)]), H, 'paint', bevel=0.006)
    for k in (0.12, 0.5, 0.88):
        y = r0 + (r1 - r0) * k
        part(box(0.08, 0.05, 0.05 + 0.05 * (1 - k)), H, 'steel', frame((hinge(y) - 0.007, y, fz), (hinge(r1) - hinge(r0), r1 - r0, 0), (1, 0, 0)), bevel=0.004)
    # the stub of the fin under the rudder
    part(skin([section(hinge(y0) - 0.014, trail(y0), y0, 0.08, 0.08, 0.03), section(hinge(r0) - 0.014, trail(r0), r0 - 0.014, 0.07, 0.066, 0.024)]), H, 'paint', bevel=0.006)
    part(box(1.08, 0.05, 0.2), H, 'paint', place(-1.74, DECK + 0.015, fz), bevel=0.02)
    for i in range(6):
        for dz in (-0.075, 0.075):
            bolt(H, (-1.28 - i * 0.18, DECK + 0.042, fz + dz), r=0.012, h=0.01)
    # navigation lamp in a housing at the tip, and wicks to bleed off static
    part(box(0.42, 0.03, 0.06), H, 'steel', place(-2.15, y1 + 0.008, fz), bevel=0.008)
    part(ball(0.05, 12, 8), H, 'red' if s < 0 else 'green', place(-2.12, y1 + 0.04, fz), bevel=0)
    for y in (1.55, 1.95):
        x = -2.26 - (y - y0) / (y1 - y0) * 0.14
        part(rod((x + 0.02, y, fz), (x - 0.14, y - 0.02, fz), 0.005, 5), H, 'steel', bevel=0)
    # a brace from the fin across to the duct
    a = 0.5
    part(rod((-1.86, 1.86, fz - s * 0.02), (FX, FY + 0.835 * math.sin(a), s * 0.835 * math.cos(a)), 0.02, 8), H, 'steel', bevel=0)
    part(box(0.1, 0.1, 0.035), H, 'steel', place(-1.86, 1.86, fz - s * 0.035), bevel=0.006)


mirror_z(tail)
part(rod((-2.5, 1.6, -0.3), (-2.5, 1.6, 0.3), 0.01, 6), H, 'steel', bevel=0)

# ---------------------------------------------------------------- turret: two cheeks either side of the guns

BASE = sym([(1.0, 0.38), (0.5, 0.92), (-0.5, 0.92), (-0.92, 0.46)])
ROOF = sym([(0.78, 0.34), (0.4, 0.74), (-0.44, 0.76), (-0.82, 0.4)])
Y0, Y1 = 1.5, 2.0
SLOT = 0.34
# the guns swing in a trench cut from the front to the middle, so they clear the roof at any angle
part(cut(loft(BASE, Y0, ROOF, Y1), moved(box(1.7, 0.67, SLOT * 2), place(0.55, 1.865, 0))), T, 'paint', bevel=0.03, segs=3)
part(cyl(0.92, 0.92, 0.1, 'y', 48), T, 'steel', place(0, 1.45, 0), bevel=0.01)
CORE = (0, 1.75, 0)


def cheek(s):
    # bolted armour on the front quarter
    mid, u, up, n, tall = facet((1.0, Y0, s * 0.38), (0.5, Y0, s * 0.92), (0.78, Y1, s * 0.34), (0.4, Y1, s * 0.74), CORE)
    at = mid + up * tall * 0.5 + n * 0.02
    part(box(0.52, 0.035, 0.36), T, 'paint', frame(at, u, n), bevel=0.012)
    for ku in (-0.21, 0.21):
        for kv in (-0.13, 0.13):
            bolt(T, at + u * ku + up * kv + n * 0.02, n, 0.018, 0.018)
    # side: the trunnion's bolted cap, a grab handle, smoke dischargers on a bracket
    mid, u, up, n, tall = facet((0.5, Y0, s * 0.92), (-0.5, Y0, s * 0.92), (0.4, Y1, s * 0.74), (-0.44, Y1, s * 0.76), CORE)
    hub = mid + up * tall * 0.6
    part(cyl(0.15, 0.17, 0.05, 'y', 20), T, 'paint', frame(hub + n * 0.02, u, n), bevel=0.01)
    part(cyl(0.06, 0.06, 0.03, 'y', 6), T, 'steel', frame(hub + n * 0.055, u, n), bevel=0.004)
    for i in range(6):
        a = i / 6 * 2 * PI
        bolt(T, hub + u * math.cos(a) * 0.115 + up * math.sin(a) * 0.115 + n * 0.048, n, 0.014, 0.012)
    g0 = mid - u * 0.2 + up * tall * 0.78
    part(tube([g0, g0 + n * 0.05, g0 - u * 0.2 + n * 0.05, g0 - u * 0.2], 0.011), T, 'steel', bevel=0)
    rack = mid + u * 0.3 + up * tall * 0.42
    part(box(0.3, 0.06, 0.1), T, 'steel', frame(rack + n * 0.03, u, n), bevel=0.01)
    for k in (-1, 0, 1):
        aim = (n * 0.8 + Vector((0, 0.5, 0)) + u * k * 0.22).normalized()
        foot = rack + u * k * 0.095 + n * 0.04 + up * 0.02
        part(rod(foot, foot + aim * 0.22, 0.042, 12), T, 'steel', bevel=0.005)
        part(rod(foot + aim * 0.215, foot + aim * 0.225, 0.032, 12), T, 'rubber', bevel=0)
    # rear quarter: an access panel
    mid, u, up, n, tall = facet((-0.5, Y0, s * 0.92), (-0.92, Y0, s * 0.46), (-0.44, Y1, s * 0.76), (-0.82, Y1, s * 0.4), CORE)
    at = mid + up * tall * 0.5 + n * 0.006
    part(box(0.36, 0.014, 0.28), T, 'paint', frame(at, u, n), bevel=0.004)
    for ku in (-0.15, 0, 0.15):
        for kv in (-0.11, 0.11):
            bolt(T, at + u * ku + up * kv + n * 0.008, n, 0.012, 0.008)
    # roof plate on the cheek, its bolts, and a lifting eye
    lid = [(0.7, 0.4), (0.42, 0.68), (-0.24, 0.69), (-0.24, 0.4)]
    part(plan([(x, s * z) for x, z in lid], 0.012), T, 'paint', place(0, Y1 - 0.002, 0), bevel=0.004)
    for i in range(5):
        bolt(T, (0.3 - i * 0.12, Y1 + 0.014, s * 0.645), r=0.013, h=0.01)
    part(torus(0.045, 0.014, 'z', 12, 6), T, 'steel', place(-0.12, Y1 + 0.04, s * 0.52, 0, 0.5, 0), bevel=0)
    # a periscope beside the hatch, turned a little outward
    m = place(-0.42, Y1, s * 0.27, 0, -s * 0.7, 0)
    part(box(0.08, 0.08, 0.15), T, 'paint', m @ place(0, 0.04, 0), bevel=0.01)
    part(box(0.012, 0.045, 0.11), T, 'glass', m @ place(0.042, 0.045, 0), bevel=0)


mirror_z(cheek)
# gunner's sight in an armoured box on one cheek, under a hood
part(box(0.3, 0.17, 0.22), T, 'paint', place(0.4, Y1 + 0.09, -0.53), bevel=0.025)
part(box(0.012, 0.1, 0.15), T, 'glass', place(0.553, Y1 + 0.095, -0.53), bevel=0)
part(box(0.12, 0.016, 0.25), T, 'paint', place(0.54, Y1 + 0.185, -0.53), bevel=0.004)
for bz in (-0.08, 0.08):
    bolt(T, (0.33, Y1 + 0.18, -0.53 + bz), r=0.012, h=0.01)
# commander's sight on the other: a head that looks all round
part(cyl(0.075, 0.085, 0.14, 'y', 16), T, 'steel', place(0.38, Y1 + 0.07, 0.53), bevel=0.008)
part(box(0.16, 0.14, 0.16), T, 'paint', place(0.38, Y1 + 0.2, 0.53), bevel=0.02)
part(box(0.012, 0.08, 0.1), T, 'glass', place(0.463, Y1 + 0.2, 0.53), bevel=0)
part(cyl(0.035, 0.035, 0.015, 'x', 12), T, 'glass', place(0.3, Y1 + 0.2, 0.53), bevel=0)
part(box(0.2, 0.014, 0.2), T, 'paint', place(0.39, Y1 + 0.277, 0.53), bevel=0.004)
# hatch behind the trench
part(cyl(0.23, 0.23, 0.025, 'y', 28), T, 'steel', place(-0.56, Y1 + 0.01, 0), bevel=0.006)
part(cyl(0.19, 0.21, 0.04, 'y', 28), T, 'paint', place(-0.56, Y1 + 0.04, 0), bevel=0.012)
part(torus(0.06, 0.011, 'z', 12, 6, PI), T, 'steel', place(-0.52, Y1 + 0.058, 0), bevel=0)
part(box(0.07, 0.04, 0.16), T, 'steel', place(-0.77, Y1 + 0.02, 0), bevel=0.008)
# a small search radar on a post, and a ventilator
part(cyl(0.028, 0.035, 0.2, 'y', 10), T, 'steel', place(-0.62, Y1 + 0.1, -0.44), bevel=0)
part(box(0.05, 0.2, 0.32), T, 'paint', place(-0.6, Y1 + 0.28, -0.44, 0, 0, -0.22), bevel=0.012)
part(box(0.03, 0.12, 0.2), T, 'steel', place(-0.635, Y1 + 0.275, -0.44, 0, 0, -0.22), bevel=0.006)
part(cyl(0.085, 0.1, 0.05, 'y', 16), T, 'paint', place(-0.62, Y1 + 0.02, 0.44), bevel=0.008)
part(cyl(0.11, 0.11, 0.016, 'y', 16), T, 'paint', place(-0.62, Y1 + 0.06, 0.44), bevel=0.004)
# a bin across the back, and the light that shows whose it is
part(box(0.14, 0.26, 0.62), T, 'paint', place(-0.955, 1.77, 0, 0, 0, -0.2), bevel=0.02)
part(box(0.16, 0.02, 0.65), T, 'paint', place(-0.93, 1.905, 0, 0, 0, -0.2), bevel=0.006)
for z in (-0.2, 0.2):
    part(box(0.02, 0.08, 0.05), T, 'steel', place(-1.01, 1.85, z, 0, 0, -0.2), bevel=0.004)
part(box(0.02, 0.045, 0.5), T, 'beacon', place(-1.045, 1.72, 0, 0, 0, -0.2), bevel=0)

# ---------------------------------------------------------------- gun (about its own pivot)

# a drum on the trunnions, so the cradle turns in the trench without showing a gap
part(cyl(0.25, 0.25, 0.64, 'z', 28), G, 'paint', bevel=0.02)
part(cyl(0.07, 0.07, 0.675, 'z', 12), G, 'steel', bevel=0.006)
part(prism([(-0.05, -0.24), (0.9, -0.17), (1.27, -0.1), (1.27, 0.13), (1.0, 0.24), (-0.05, 0.24)], 0.64), G, 'paint', bevel=0.03, segs=3)
part(box(0.72, 0.02, 0.5), G, 'paint', place(0.5, 0.248, 0), bevel=0.006)
for bx in (0.2, 0.5, 0.8):
    for bz in (-0.21, 0.21):
        bolt(G, (bx, 0.262, bz), r=0.016, h=0.014)
# a camera on the cradle that looks where the guns look
part(box(0.24, 0.1, 0.16), G, 'paint', place(0.52, 0.305, 0), bevel=0.02)
part(cyl(0.038, 0.038, 0.014, 'x', 14), G, 'glass', place(0.642, 0.305, 0), bevel=0)
part(torus(0.042, 0.008, 'x', 14, 6), G, 'steel', place(0.64, 0.305, 0), bevel=0)
part(cyl(0.045, 0.045, 0.014, 'x', 14), G, 'glass', place(1.272, 0.03, 0), bevel=0)
part(torus(0.05, 0.009, 'x', 14, 6), G, 'steel', place(1.272, 0.03, 0), bevel=0)


def barrel(s):
    z = s * 0.2
    # sleeve, a taper to the muzzle, and a ported brake round a bore you can look down
    tube_ = lathe([(1.2, 0.1), (2.28, 0.1), (2.3, 0.086), (2.34, 0.075), (3.0, 0.068), (3.015, 0.095), (3.2, 0.095), (3.2, 0.052), (2.9, 0.052)], 24)
    ports = [moved(box(0.045, 0.045, 0.4), place(x, 0, 0)) for x in (3.065, 3.14)]
    part(cut(tube_, *ports), G, 'paint', place(0, 0, z), bevel=0, smooth=40)
    part(cyl(0.051, 0.051, 0.01, 'x', 16), G, 'rubber', place(2.91, 0, z), bevel=0)
    part(cyl(0.135, 0.135, 0.09, 'x', 24), G, 'steel', place(1.3, 0, z), bevel=0.01)
    for i in range(7):
        part(torus(0.102, 0.008, 'x', 16, 4), G, 'paint', place(1.48 + i * 0.12, 0, z), bevel=0)
    part(torus(0.082, 0.012, 'x', 20, 6), G, 'beacon', place(2.42, 0, z), bevel=0)
    part(torus(0.076, 0.013, 'x', 20, 6), G, 'steel', place(2.62, 0, z), bevel=0)
    # recoil buffer above the sleeve
    part(cyl(0.032, 0.032, 0.5, 'x', 10), G, 'steel', place(1.5, 0.125, z), bevel=0.004)
    part(cyl(0.02, 0.02, 0.2, 'x', 8), G, 'bright', place(1.84, 0.125, z), bevel=0)
    part(box(0.03, 0.07, 0.07), G, 'steel', place(1.93, 0.1, z), bevel=0.005)


mirror_z(barrel)
part(box(0.06, 0.07, 0.4), G, 'steel', place(2.62, 0, 0), bevel=0.01)

# ---------------------------------------------------------------- out

finish(OUT, 'manta', occluders=[moved(box(16, 0.1, 12), place(0, -0.05, 0))], gun_at=(0.0, 1.8, 0.0))
