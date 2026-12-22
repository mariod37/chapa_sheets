# Sección Territorios

Mapa de los 49 territorios con sus manzanas, donde cualquiera con el link registra quién sacó un
territorio, qué manzanas se hicieron y cuándo se terminó. Los registros se guardan en una planilla
de Google a través de una app web de Apps Script.

Página: `territorios.html` (ítem "Territorios" del menú).

---

## 1. Cómo está armado

```
Celular / PC                                   Google
┌──────────────────────────────┐              ┌──────────────────────────────┐
│ territorios.html             │  GET estado  │ Apps Script "Territorios API"│
│  ├ assets/js/territorios.js  │ ───────────► │  (app web, /exec)            │
│  ├ assets/css/territorios.css│  POST guardar│   valida + LockService       │
│  └ assets/data/*.geojson     │ ───────────► │        │                     │
│                              │ ◄─────────── │        ▼                     │
│ Mapa: Leaflet + satélite Esri│  JSON        │ Planilla "Territorios -      │
└──────────────────────────────┘              │ Registros", hoja "Registros" │
                                              └──────────────────────────────┘
```

- **El mapa y las manzanas son archivos fijos** del repo (`assets/data/`). No se leen de la planilla.
- **La planilla solo guarda los registros** (quién sacó, fechas, manzanas hechas).
- La página nunca escribe directo en la planilla: todo pasa por el Apps Script, que valida los datos.

## 2. Archivos

| Archivo | Qué es |
|---|---|
| `territorios.html` | Página: contenedor del mapa, panel del formulario y cartel de confirmación. |
| `assets/js/territorios.js` | Toda la lógica: mapa, capas, etiquetas por zoom, formulario, lectura y guardado. Arriba está `API_URL`. |
| `assets/css/territorios.css` | Estilos del mapa, etiquetas y panel (hoja inferior en celular, lateral en PC). |
| `assets/data/territorios.geojson` | Los 49 polígonos. Propiedades: `numero`, `color`, `lx`/`ly` (dónde va el número). |
| `assets/data/manzanas.geojson` | 936 manzanas. Propiedades: `territorio`, `letra`, `lx`/`ly` (dónde va la letra). |
| `assets/data/calles_etiquetas.geojson` | 1889 puntos para los nombres de calle (uno por cuadra). Propiedades: `t` (texto corto, ej. "703"), `a` (ángulo). |
| `assets/js/menu.js` | Menú único del sitio (ahí está el ítem "Territorios"). |
| `service-worker.js` | Caché para usar sin conexión (ver punto 7). |
| `tools/territorios/` | Scripts y datos para regenerar manzanas y etiquetas (no los usa la página). |
| `tools/territorios/apps-script/Codigo.gs` | Copia del código del Apps Script (la que corre está en Google, ver punto 4). |

## 3. Cómo se usa (pantalla)

- **Zoom:** los números de territorio se ven siempre; las letras de manzana desde zoom 16; los nombres de calle (en amarillo, a mitad de cada cuadra) desde zoom 17. Para no cargar el celular, solo se dibujan los nombres de calle que caen en pantalla.
- **Tocar un territorio** abre el formulario (en celular sube desde abajo; en PC, panel a la derecha) y el mapa se centra en ese territorio.
- **Formulario:** Conductor, Fecha, Manzanas hechas (botones con letras o tocando la manzana en el mapa) y el interruptor "Territorio completado".
- **Antes de guardar** aparece un cartel con el resumen y el aviso "Asegurate de que todos los datos ingresados sean correctos". Solo se envía con "Sí, guardar".
- **Colores:** territorio en curso con relleno naranja; manzanas ya guardadas en verde; manzanas marcadas y sin guardar en azul.

Qué hace "Guardar" según el estado del territorio:

| Estado | Resultado |
|---|---|
| Disponible (sin registro abierto) | **Sacar:** nueva fila con conductor, fecha de inicio y manzanas. Si además se marca "completado", se cierra en la misma fila. |
| En curso (registro abierto) | **Avance:** reemplaza las manzanas hechas de esa fila. El conductor no se cambia. |
| En curso + "completado" | **Finalizar:** además carga la fecha de finalizado. La fila queda cerrada. |

## 4. Base de datos (Google)

- **Planilla:** "Territorios - Registros", en el Drive de la cuenta administradora. Solo esa cuenta tiene acceso; nadie más necesita permisos.
- **Hoja `Registros`** (una sola), columnas:

  | A | B | C | D | E |
  |---|---|---|---|---|
  | Territorio | Quién sacó | Fecha inicio | Manzanas hechas | Fecha finalizado |

  - Fechas en formato dd/mm/aaaa. Manzanas como texto: `A, B, A1`.
  - **Registro abierto** = fila con "Fecha finalizado" vacía. Cada territorio tiene a lo sumo uno.
  - El historial completo queda en la hoja: la app nunca borra ni modifica filas cerradas.
- **Apps Script:** proyecto independiente **"Territorios API"** (script.google.com, misma cuenta). Abre la planilla por su ID (`PLANILLA_ID` en el código).
  Publicado como **app web**: Ejecutar como *la cuenta dueña*, acceso *Cualquier persona*.
  Su URL `/exec` es la `API_URL` de `assets/js/territorios.js`.

### Reglas del servidor (Codigo.gs)
- Territorio entre 1 y 49; letras válidas para ese territorio (lista `MANZANAS_POR_TERRITORIO`).
- Fecha real, no futura, y no anterior al inicio del registro abierto.
- Nombre de hasta 60 caracteres; si empieza con `= + - @` se guarda como texto (evita fórmulas).
- Escritura con `LockService`: dos personas guardando a la vez no se pisan.

### API
- `GET  /exec?accion=estado` → `{ok, registros:[{territorio, conductor, inicio, manzanas, fin}]}`
  (por territorio: el registro abierto y el último cerrado).
- `POST /exec` con cuerpo JSON y `Content-Type: text/plain` (así el navegador no hace consulta CORS previa):
  `{accion:"guardar", territorio, conductor, fecha:"aaaa-mm-dd", manzanas:"A,B", completado:true|false}`
  → `{ok:true, registros:[...]}` o `{ok:false, error:"mensaje"}`.

## 5. Tareas del administrador (a mano en la planilla)

- **Corregir un dato:** editar la celda directamente. La página toma el cambio la próxima vez que carga.
- **Cerrar un territorio olvidado:** escribir la fecha en "Fecha finalizado".
- **Reabrir un territorio cerrado por error:** borrar su "Fecha finalizado".
- **Borrar registros de prueba:** eliminar la fila.
- No dejar dos filas abiertas del mismo territorio: el servidor toma la última.

## 6. Ajustes comunes

### Cambiar el código del Apps Script
1. Editar `tools/territorios/apps-script/Codigo.gs` en el repo (para tener la copia).
2. Pegarlo en el proyecto "Territorios API" y guardar.
3. **Implementar → Gestionar implementaciones → editar (lápiz) → Versión: Nueva versión → Implementar.**
   Así la URL `/exec` **no cambia**. (Una "Nueva implementación" crea otra URL y habría que actualizar `API_URL`.)

### Cambiar la URL del backend
Editar `API_URL` al principio de `assets/js/territorios.js` y subir la versión del caché (punto 7).

### Cambiar zooms, tamaños o colores
- Zooms: `ZOOM_LETRAS` y `ZOOM_CALLES` en `assets/js/territorios.js`.
- Tamaños y colores de etiquetas: `.t-num`, `.t-let`, `.t-cal` en `assets/css/territorios.css`.
- Colores de estado: objeto `COLOR` en `assets/js/territorios.js`.

### Regenerar manzanas o etiquetas de calles
Ver `tools/territorios/README.md`. Requiere Python 3 y `pip install shapely`.
Si cambia la **cantidad de manzanas** de algún territorio:
1. Actualizar `MANZANAS_POR_TERRITORIO` en `Codigo.gs` (cantidad por territorio, del 1 al 49) y publicar una versión nueva del script. Si no, el servidor rechaza las letras nuevas.
2. Revisar los registros abiertos: si una letra desaparece, la fila la conserva como texto.

Para contar las manzanas por territorio:

```bash
python3 -c "import json,collections;c=collections.Counter(f['properties']['territorio'] for f in json.load(open('assets/data/manzanas.geojson'))['features']);print([c[i] for i in range(1,50)])"
```

### Cambiar los límites de un territorio
Editar `assets/data/territorios.geojson` (por ejemplo con geojson.io), regenerar manzanas y etiquetas,
y recalcular `lx`/`ly` del número (punto interior del polígono).

## 7. Caché y uso sin conexión

`service-worker.js` guarda la página, los scripts y los `.geojson` (primero caché, después red).
**Cada vez que se cambia algo de la sección hay que subir `CACHE_NAME`** (ej. `chapa-sheets-v8` → `v9`);
si no, los celulares siguen viendo la versión vieja.

- Las llamadas a Apps Script van **primero por red** (con la caché como respaldo).
- Las imágenes satelitales **no** se guardan (serían miles); sin conexión el mapa se ve sin fondo.
- Sin conexión se muestra el último estado leído, pero **no se puede guardar**.

## 8. Límites conocidos

- **Satélite:** Esri tiene imagen hasta zoom 17 en esta zona; más cerca se amplía esa imagen (se ve borrosa a zoom 19–20).
- **Manzanas desde OpenStreetMap:** donde faltaban calles en OSM se crearon piezas de relleno más grandes que una manzana (ej. 25-A, 13-P, 14-L).
- **Territorios 48 y 49:** no tienen trazado urbano; están divididos en sectores de unos 250 m (48: A–G, 49: A–E).
- **Calles sin nombre en OSM** (≈10 %) no tienen etiqueta.
- **Acceso abierto:** cualquiera con el link puede guardar. El servidor valida los datos y nunca borra registros cerrados, pero no identifica a quién guarda; el control es la revisión del administrador en la planilla.

## 9. Créditos de datos
- Calles: © colaboradores de OpenStreetMap (licencia ODbL).
- Imágenes satelitales: © Esri, Maxar, Earthstar Geographics.
