# Generación de manzanas (Territorios)

- `calles_osm.txt`: calles de OpenStreetMap (© colaboradores de OSM, licencia ODbL) bajadas de la API oficial el 21/12/2026.
  Formato: `id|highway|nombre|lon_e6,lat_e6 lon_e6,lat_e6 ...`
- `generar_manzanas.py`: arma las manzanas a partir de las calles, las asigna a cada territorio de
  `assets/data/territorios.geojson` y les pone letra (A–Z, después A1, A2…).
  Los huecos sin calles mapeadas se completan como piezas extra; los territorios 48 y 49
  (sin trazado urbano) se dividen en sectores de ~250 m.

Regenerar (requiere `pip install shapely`):

    python3 generar_manzanas.py calles_osm.txt ../../assets/data/territorios.geojson manzanas.geojson

El resultado se copia redondeado a 5 decimales en `assets/data/manzanas.geojson`.

## Etiquetas de calles

`generar_etiquetas_calles.py` arma `assets/data/calles_etiquetas.geojson`: un punto a mitad de cada cuadra
(`CADA_M` en el script permite espaciarlos), con texto corto (`t`: "703", "22 bis", "Diag. 41") y ángulo para CSS `rotate()` (`a`).
Las calles sin nombre en OSM no llevan etiqueta.

    python3 generar_etiquetas_calles.py calles_osm.txt ../../assets/data/territorios.geojson ../../assets/data/calles_etiquetas.geojson
