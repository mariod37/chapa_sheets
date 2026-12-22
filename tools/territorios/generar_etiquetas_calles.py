"""Genera puntos de etiqueta para los nombres de calles (a mitad de cada cuadra).
Uso: python3 generar_etiquetas_calles.py calles_osm.txt ../../assets/data/territorios.geojson calles_etiquetas.geojson
Salida: puntos con properties {t: texto corto, a: ángulo en grados para CSS rotate()}.
"""
import json, math, re, sys
from collections import defaultdict
from shapely.geometry import shape, LineString, MultiLineString, Point, mapping
from shapely.ops import unary_union, linemerge, split
from shapely.strtree import STRtree

KX = math.cos(math.radians(38.2))
M = 111320                     # grados de lat -> metros
CADA_M = 0                     # separación mínima entre etiquetas de la misma calle (0 = en todas las cuadras)
TRAMO_MIN_M = 40               # no etiquetar tramos más cortos que esto
SIN_ETIQUETA = {"service", "footway", "path", "track", "cycleway", "steps"}

calles_path, terr_path, out_path = sys.argv[1:4]


def corto(n):
    n = n.strip()
    m = re.match(r"^Calle\s+(.+)$", n, re.I)
    if m:
        return m.group(1)
    m = re.match(r"^Diagonal\s+(.+)$", n, re.I)
    if m:
        return "Diag. " + m.group(1)
    return n


por_nombre = defaultdict(list)
todas = []
for l in open(calles_path, encoding="utf-8"):
    l = l.rstrip("\n")
    if not l:
        continue
    _id, hw, nombre, pts = l.split("|")
    coords = [(int(a) / 1e6, int(b) / 1e6) for a, b in (p.split(",") for p in pts.split(" "))]
    if len(coords) < 2:
        continue
    ls = LineString(coords)
    todas.append((nombre, ls))
    named_path = hw in SIN_ETIQUETA and re.match(r"(Calle|Diagonal|Avenida)\b", nombre)
    if nombre and (hw not in SIN_ETIQUETA or named_path):
        por_nombre[nombre].append(ls)

zona = unary_union([shape(f["geometry"]).buffer(0) for f in json.load(open(terr_path))["features"]]).buffer(0.0003)
arbol = STRtree([g for _, g in todas])


def largo_m(g):
    # largo aproximado en metros
    tot = 0
    for ls in getattr(g, "geoms", [g]):
        c = list(ls.coords)
        for (x1, y1), (x2, y2) in zip(c, c[1:]):
            tot += math.hypot((x2 - x1) * KX, y2 - y1) * M
    return tot


feats = []
for nombre, partes in por_nombre.items():
    texto = corto(nombre)
    u = unary_union(partes)
    merged = linemerge(u) if u.geom_type == "MultiLineString" else u
    for linea in getattr(merged, "geoms", [merged]):
        linea = linea.intersection(zona)
        for ln in getattr(linea, "geoms", [linea]):
            if ln.geom_type != "LineString" or ln.length == 0:
                continue
            # Cortes en las esquinas: intersecciones con otras calles
            otras = [todas[i][1] for i in arbol.query(ln) if todas[i][0] != nombre]
            cruces = ln.intersection(unary_union(otras)) if otras else Point()
            tramos = [ln]
            pts = [g for g in getattr(cruces, "geoms", [cruces]) if g.geom_type == "Point"]
            cruces = unary_union(pts) if pts else Point()
            if not cruces.is_empty:
                try:
                    tramos = list(split(ln, cruces).geoms)
                except Exception:
                    pass
            # Orden a lo largo de la calle
            tramos.sort(key=lambda s: ln.project(Point(s.coords[0])))
            avance = CADA_M  # para etiquetar el primer tramo útil
            for s in tramos:
                L = largo_m(s)
                if avance >= CADA_M and L >= TRAMO_MIN_M:
                    p = s.interpolate(0.5, normalized=True)
                    a = s.interpolate(0.45, normalized=True)
                    b = s.interpolate(0.55, normalized=True)
                    ang = -math.degrees(math.atan2(b.y - a.y, (b.x - a.x) * KX))
                    if ang > 90:
                        ang -= 180
                    if ang < -90:
                        ang += 180
                    feats.append({"type": "Feature",
                                  "geometry": {"type": "Point", "coordinates": [round(p.x, 6), round(p.y, 6)]},
                                  "properties": {"t": texto, "a": round(ang)}})
                    avance = L / 2
                else:
                    avance += L

json.dump({"type": "FeatureCollection", "features": feats}, open(out_path, "w", encoding="utf-8"),
          ensure_ascii=False, separators=(",", ":"))
print(len(feats), "etiquetas de", len(por_nombre), "calles")
