import json, math, struct, zipfile
from pathlib import Path

# ---- 1. What it is

OBJECT = {
    "format": "yourmap-object",
    "version": 1,
    "id": "park-bench",
    "kind": "bench",
    "name": "Park bench",
    "author": "Swiss Drive Auto",
    "licence": "CC0-1.0",
    "sources": [],
    "real": False,  # ask the person: True when one like it really stands at a public place
    "collision": [
        {"shape": "box", "at": [0, 0], "width": 1.8, "length": 0.5, "height": 0.46},
        {"shape": "box", "at": [0, -0.28], "width": 1.8, "length": 0.15, "height": 0.85},
    ],
}
COLOURS = {"wood": "#a87545", "iron": "#3c4448"}

# ---- 2. The tools (keep them)

points, normals, corners_of = [], [], {name: [] for name in COLOURS}


def face(colour, corners):
    """A flat face. Its corners go counter-clockwise, seen from outside."""
    ring = [p for i, p in enumerate(corners) if math.dist(p, corners[i - 1]) > 1e-6]
    if len(ring) < 3:
        return
    n = [0.0, 0.0, 0.0]
    for (ax, ay, az), (bx, by, bz) in zip(ring, ring[1:] + ring[:1]):
        n[0] += (ay - by) * (az + bz)
        n[1] += (az - bz) * (ax + bx)
        n[2] += (ax - bx) * (ay + by)
    length = math.hypot(*n) or 1
    first = len(points)
    points.extend(ring)
    normals.extend([[v / length for v in n]] * len(ring))
    for i in range(1, len(ring) - 1):
        corners_of[colour] += [first, first + i, first + i + 1]


def solid(colour, low, high):
    """A closed shape between two outlines, both counter-clockwise seen from above."""
    face(colour, low[::-1])
    face(colour, high)
    for i in range(len(low)):
        face(colour, [low[i - 1], low[i], high[i], high[i - 1]])


def placed(ring, middle, turn):
    """Turns points around 0 (axis, degrees), then moves them to the middle."""
    if turn:
        a = "xyz".index(turn[0])
        u, v = (a + 1) % 3, (a + 2) % 3
        c, s = math.cos(math.radians(turn[1])), math.sin(math.radians(turn[1]))
        for p in ring:
            p[u], p[v] = p[u] * c - p[v] * s, p[u] * s + p[v] * c
    return [[p[k] + middle[k] for k in range(3)] for p in ring]


def box(colour, middle, size, top=None, turn=None):
    w, h, l = size
    rings = []
    for y, (a, b) in ((-h / 2, (w, l)), (h / 2, top or (w, l))):
        rings.append([[x * a / 2, y, z * b / 2] for x, z in ((1, 1), (1, -1), (-1, -1), (-1, 1))])
    solid(colour, *(placed(ring, middle, turn) for ring in rings))


def cylinder(colour, middle, radius, height, top=None, sides=12, turn=None):
    rings = []
    for y, r in ((-height / 2, radius), (height / 2, radius if top is None else top)):
        angles = [2 * math.pi * i / sides for i in range(sides)]
        rings.append([[r * math.cos(a), y, -r * math.sin(a)] for a in angles])
    solid(colour, *(placed(ring, middle, turn) for ring in rings))


# ---- 3. The object. Metres, y up, front to +z, middle of the base at 0, 0, 0

for x in (-0.7, 0.7):
    box("iron", (x, 0.03, 0), (0.06, 0.06, 0.6))  # foot
    box("iron", (x, 0.22, 0.2), (0.05, 0.36, 0.05))  # front leg
    box("iron", (x, 0.22, -0.2), (0.05, 0.36, 0.05))  # back leg
    box("iron", (x, 0.40, 0), (0.05, 0.04, 0.5))  # under the seat
    box("iron", (x, 0.62, -0.27), (0.05, 0.46, 0.04), turn=("x", -12))  # behind the back
    cylinder("iron", (x, 0.62, 0), 0.02, 0.5, sides=6, turn=("x", 90))  # arm rest
    cylinder("iron", (x, 0.52, 0.2), 0.02, 0.24, sides=6)  # its post
for z in (-0.17, 0, 0.17):
    box("wood", (0, 0.435, z), (1.8, 0.04, 0.15))  # seat
for y, z in ((0.60, -0.235), (0.77, -0.271)):
    box("wood", (0, y, z), (1.8, 0.14, 0.03), turn=("x", -12))  # back

# ---- 4. The files (keep this part)

LIMITS = {  # triangles, materials, bytes of model.glb
    "bench": (1500, 3, 512000),
    "street-lamp": (1500, 3, 512000),
    "traffic-light": (1500, 3, 512000),
    "street-furniture": (1500, 3, 512000),
    "bus-stop": (5000, 5, 2097152),
    "fountain": (5000, 5, 2097152),
    "playground": (5000, 5, 2097152),
    "garden": (5000, 5, 2097152),
    "animal": (5000, 5, 2097152),
    "structure": (5000, 5, 2097152),
    "landmark": (30000, 8, 5242880),
    "other": (5000, 5, 2097152),
}


def linear(hexcolour):
    """glTF wants linear colours, and "#a87545" is not linear."""
    values = [int(hexcolour[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return [round(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4, 4) for v in values]


def make_glb():
    data, views, accessors = b"", [], []

    def add(values, code, component, kind, count, **more):
        nonlocal data
        views.append({"buffer": 0, "byteOffset": len(data), "byteLength": 4 * len(values)})
        data += struct.pack("<%d%s" % (len(values), code), *values)
        accessors.append({"bufferView": len(views) - 1, "componentType": component, "count": count, "type": kind, **more})
        return len(accessors) - 1

    # the numbers as the file keeps them
    kept = [struct.unpack("<3f", struct.pack("<3f", *p)) for p in points]
    low, high = [min(c) for c in zip(*kept)], [max(c) for c in zip(*kept)]
    position = add([v for p in kept for v in p], "f", 5126, "VEC3", len(kept), min=low, max=high)
    normal = add([v for n in normals for v in n], "f", 5126, "VEC3", len(normals))
    used = [name for name in COLOURS if corners_of[name]]
    primitives, materials = [], []
    for i, name in enumerate(used):
        indices = add(corners_of[name], "I", 5125, "SCALAR", len(corners_of[name]))
        primitives.append({"attributes": {"POSITION": position, "NORMAL": normal}, "indices": indices, "material": i})
        look = {"baseColorFactor": linear(COLOURS[name]) + [1], "metallicFactor": 0, "roughnessFactor": 0.9}
        materials.append({"name": name, "pbrMetallicRoughness": look})
    text = json.dumps({
        "asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": primitives}], "materials": materials,
        "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(data)}],
    }).encode()
    text += b" " * (-len(text) % 4)
    head = struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(text) + 8 + len(data))
    return head + struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(data), b"BIN\0") + data


glb = make_glb()
xs, ys, zs = zip(*points)
size = {"width": round(max(xs) - min(xs), 3), "length": round(max(zs) - min(zs), 3), "height": round(max(ys), 3)}
triangles = sum(len(c) for c in corners_of.values()) // 3
materials = sum(1 for c in corners_of.values() if c)
base = [(x, z) for x, y, z in points if y < 0.05]
problems = []
for what, value, most in zip(("triangles", "materials", "bytes"), (triangles, materials, len(glb)), LIMITS[OBJECT["kind"]]):
    if value > most:
        problems.append("%d %s, at most %d are allowed" % (value, what, most))
if not base:
    problems.append("it floats %.2f m over the ground" % min(ys))
elif min(ys) < -min(5, size["height"] / 2):
    problems.append("it goes %.2f m into the ground" % -min(ys))
else:
    middle = [(min(c) + max(c)) / 2 for c in zip(*base)]
    if math.hypot(*middle) > 0.05:
        problems.append("the middle of the base is at x %.2f, z %.2f and not at 0, 0" % tuple(middle))
print("size in metres:", size, "| triangles:", triangles, "| materials:", materials, "| bytes:", len(glb))
if problems:
    print("NOT READY:", *problems, sep="\n- ")
else:
    files = {"object.json": json.dumps({**OBJECT, "size": size}, indent=2).encode(), "model.glb": glb}
    if "__file__" in globals():
        files["source/make.py"] = Path(__file__).read_bytes()
    with zipfile.ZipFile(OBJECT["id"] + ".zip", "w", zipfile.ZIP_DEFLATED) as pack:
        for name, content in files.items():
            pack.writestr(OBJECT["id"] + "/" + name, content)
    print("ready:", OBJECT["id"] + ".zip")