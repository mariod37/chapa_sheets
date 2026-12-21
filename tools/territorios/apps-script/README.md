# Backend de Territorios (Apps Script)

Planilla: "Territorios - Registros" (Drive de la cuenta administradora). Proyecto Apps Script independiente "Territorios API" (abre la planilla por ID). Hoja única `Registros`:
Territorio | Quién sacó | Fecha inicio | Manzanas hechas | Fecha finalizado.

## Instalar
1. Abrir el proyecto "Territorios API" en script.google.com (cuenta administradora).
2. Borrar el contenido de `Código.gs` y pegar `Codigo.gs` de esta carpeta. Guardar.
3. Elegir la función `configurar` y Ejecutar (la primera vez pide autorizar con tu cuenta).
4. Implementar > Nueva implementación > tipo "Aplicación web":
   Ejecutar como **Yo**, Quién tiene acceso **Cualquier persona**. Implementar.
5. Copiar la URL que termina en `/exec` y ponerla en `API_URL` de `assets/js/territorios.js`.

Al cambiar el código: Implementar > Gestionar implementaciones > editar (lápiz) > Versión nueva.
Así la URL `/exec` no cambia.

## API
- `GET  /exec?accion=estado` → `{ok, registros:[{territorio, conductor, inicio, manzanas, fin}]}`
  (registro abierto y último cerrado de cada territorio).
- `POST /exec` cuerpo JSON (Content-Type text/plain):
  `{accion:"guardar", territorio, conductor, fecha:"aaaa-mm-dd", manzanas:"A,B,A1", completado}`
  Sin registro abierto: crea uno (sacar). Con registro abierto: reemplaza manzanas (avance) y,
  si `completado`, carga la fecha de finalizado. Los registros cerrados no se tocan.
