"""Genera manzanas con letra a partir de calles OSM, asignadas y recortadas por territorio.
Uso: python3 generar_manzanas.py calles_osm.txt territorios.geojson manzanas.geojson
Formato calles_osm.txt: id|highway|nombre|lon_e6,lat_e6 lon_e6,lat_e6 ...
"""
import json, math, re, sys, string
from shapely.geometry import shape, LineString, mapping, box
from shapely import affinity
from shapely.ops import unary_union, polygonize
from shapely.strtree import STRtree

VIAS = {"residential", "unclassified", "tertiary", "secondary", "primary", "trunk",
        "living_street", "pedestrian", "road", "primary_link", "secondary_link", "tertiary_link"}
M2 = 111320 * 87500          # grados² -> m² aprox. a lat -38.2
AREA_MIN_M2 = 300            # descarta astillas
AREA_MAX_M2 = 60000          # descarta "manzanas" gigantes (campo abierto)
CUOTA_MIN = 0.5              # % de la manzana que debe caer dentro del territorio

calles_path, terr_path, out_path = sys.argv[1:4]
lineas, calles = [], []
for l in open(calles_path, encoding="utf-8"):
    l = l.rstrip("\n")
    if not l:
        continue
    _id, hw, nombre, pts = l.split("|")
    coords = [(int(a) / 1e6, int(b) / 1e6) for a, b in (p.split(",") for p in pts.split(" "))]
    if len(coords) < 2:
        continue
    ls = LineString(coords)
    # Calles de tierra mapeadas como path/track pero con nombre de calle: cuentan como calle
    if hw in VIAS or (hw in {"path", "track", "footway"} and re.match(r"(Calle|Diagonal|Avenida)\b", nombre)):
        lineas.append(ls)
    calles.append({"type": "Feature", "geometry": mapping(ls), "properties": {"highway": hw, "nombre": nombre}})

red = unary_union(lineas)
bloques = [p for p in polygonize(red) if AREA_MIN_M2 <= p.area * M2 <= AREA_MAX_M2]

terr = sorted(json.load(open(terr_path))["features"], key=lambda f: f["properties"]["numero"])
tpolys = [shape(t["geometry"]).buffer(0) for t in terr]
arbol = STRtree(tpolys)

por_terr = {i: [] for i in range(len(terr))}
for b in bloques:
    mejor, cuota = None, 0
    for i in arbol.query(b):
        c = b.intersection(tpolys[i]).area / b.area
        if c > cuota:
            mejor, cuota = i, c
    if mejor is not None and cuota >= CUOTA_MIN:
        g = b.intersection(tpolys[mejor])
        if g.geom_type != "Polygon":
            g = max(getattr(g, "geoms", [g]), key=lambda x: x.area)
        if g.area * M2 >= AREA_MIN_M2:
            por_terr[mejor].append(g)

KX = math.cos(math.radians(38.2))  # grados de lon -> distancia comparable a lat


def ordenar(piezas, poly):
    """Orden de lectura siguiendo la grilla de calles del territorio:
    filas de arriba hacia abajo y, dentro de cada fila, de izquierda a derecha."""
    if not piezas:
        return piezas
    # Orientación dominante: ángulo medio (mod 90°) de los lados de las manzanas, ponderado por largo
    sx = sy = 0.0
    for p in piezas:
        c = list(p.exterior.coords)
        for (x1, y1), (x2, y2) in zip(c, c[1:]):
            dx, dy = (x2 - x1) * KX, y2 - y1
            L = math.hypot(dx, dy)
            a = math.atan2(dy, dx) * 4  # x4: ángulos equivalentes cada 90°
            sx += L * math.cos(a); sy += L * math.sin(a)
    ang = math.atan2(sy, sx) / 4
    # Elegimos el eje "horizontal" como el más cercano al este-oeste
    if ang > math.pi / 4: ang -= math.pi / 2
    if ang < -math.pi / 4: ang += math.pi / 2
    ca, sa = math.cos(-ang), math.sin(-ang)
    pts = []
    for p in piezas:
        c = p.centroid
        x, y = c.x * KX, c.y
        pts.append((x * ca - y * sa, x * sa + y * ca, p))
    # Alto típico de fila = mediana del lado corto de las manzanas
    lados = sorted(min(math.dist(a, b) for a, b in zip(list(p.minimum_rotated_rectangle.exterior.coords)[:2],
                                                        list(p.minimum_rotated_rectangle.exterior.coords)[1:3])) for p in piezas)
    umbral = max(lados[len(lados) // 2] * 0.5, 0.0002)
    pts.sort(key=lambda t: -t[1])
    filas, actual, y0 = [], [], None
    for t in pts:
        if y0 is not None and y0 - t[1] > umbral:
            filas.append(actual); actual = []
        if not actual: y0 = t[1]
        actual.append(t)
    filas.append(actual)
    return [t[2] for fila in filas for t in sorted(fila, key=lambda t: t[0])]


# Huecos: superficie del territorio que no quedó cubierta por manzanas (calles sin mapear en OSM)
HUECO_MIN_M2 = 2000
for i, piezas in por_terr.items():
    if not piezas:
        continue
    resto = tpolys[i].difference(unary_union(piezas).buffer(0.000008))
    for g in getattr(resto, "geoms", [resto]):
        if g.geom_type == "Polygon" and g.area * M2 >= HUECO_MIN_M2:
            piezas.append(g)

# Territorios sin trazado urbano (48, 49): sectores dibujados a mano como franjas
# perpendiculares al eje largo del territorio, de ~250 m de ancho
SECTOR_M = 250
for i, piezas in por_terr.items():
    if piezas:
        continue
    poly = tpolys[i]
    r = poly.minimum_rotated_rectangle
    c = list(r.exterior.coords)
    lados = [((c[k][0] - c[k + 1][0]) * KX, c[k][1] - c[k + 1][1]) for k in range(2)]
    dx, dy = max(lados, key=lambda v: math.hypot(*v))
    ang = math.degrees(math.atan2(dy, dx))
    o = poly.centroid
    esc = lambda g, f: affinity.scale(g, f, 1, origin=o)
    rot = affinity.rotate(esc(poly, KX), -ang, origin=o)
    x0, y0, x1, y1 = rot.bounds
    n = max(1, round((x1 - x0) * 111320 / SECTOR_M))
    paso = (x1 - x0) / n
    for k in range(n):
        tira = box(x0 + k * paso, y0 - 1, x0 + (k + 1) * paso, y1 + 1).intersection(rot)
        for g in getattr(tira, "geoms", [tira]):
            if g.geom_type == "Polygon" and g.area > 0:
                piezas.append(esc(affinity.rotate(g, ang, origin=o), 1 / KX))


def nombre(k):
    # A..Z y, si no alcanza, A1, A2, A3...
    return string.ascii_uppercase[k] if k < 26 else "A" + str(k - 25)


feats = []
for i, piezas in por_terr.items():
    piezas = ordenar(piezas, tpolys[i])
    for k, p in enumerate(piezas):
        letra = nombre(k)
        pt = p.representative_point()
        feats.append({"type": "Feature", "geometry": mapping(p.simplify(0.000005)),
                      "properties": {"territorio": terr[i]["properties"]["numero"], "letra": letra,
                                     "lx": round(pt.x, 6), "ly": round(pt.y, 6)}})

json.dump({"type": "FeatureCollection", "features": feats}, open(out_path, "w"))
json.dump({"type": "FeatureCollection", "features": calles}, open("calles.geojson", "w"))
print(len(bloques), "bloques totales;", len(feats), "manzanas asignadas")
for i, piezas in por_terr.items():
    print(terr[i]["properties"]["numero"], len(piezas), end=" | ")
print()
