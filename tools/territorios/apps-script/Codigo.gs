/**
 * Territorios — backend en Google Apps Script (app web).
 *
 * Planilla: una sola hoja "Registros" con columnas
 *   A Territorio | B Quién sacó | C Fecha inicio | D Manzanas hechas | E Fecha finalizado
 *
 * Reglas:
 *  - Un territorio tiene a lo sumo un registro abierto (Fecha finalizado vacía).
 *  - Sacar: si no hay registro abierto, se agrega una fila nueva.
 *  - Avance: se actualizan las manzanas del registro abierto.
 *  - Finalizar: se completa la Fecha finalizado del registro abierto.
 *  - Los registros cerrados nunca se modifican ni se borran desde la app.
 *  - Todo se valida acá, del lado del servidor, y se escribe con LockService.
 *
 * Publicar: Implementar > Nueva implementación > Aplicación web
 *   Ejecutar como: Yo · Quién tiene acceso: Cualquier persona
 */

// ID de la planilla "Territorios - Registros" (cuenta congreapp@gmail.com)
var PLANILLA_ID = '15gWny2LS0In2P3wB1SLe7BGtEy1ggdaTI_ggz2g39m4';
var HOJA = 'Registros';
var ENCABEZADOS = ['Territorio', 'Quién sacó', 'Fecha inicio', 'Manzanas hechas', 'Fecha finalizado'];
var ZONA = 'America/Argentina/Buenos_Aires';

// Cantidad de manzanas de cada territorio (1 a 49), según assets/data/manzanas.geojson.
// Si se regeneran las manzanas, actualizar esta lista.
var MANZANAS_POR_TERRITORIO = [39, 21, 33, 28, 14, 14, 14, 21, 20, 56, 58, 63, 21, 22, 14, 21, 10, 11, 12, 14,
  18, 22, 29, 17, 20, 11, 9, 11, 18, 13, 17, 16, 20, 12, 15, 11, 17, 12, 12, 11, 10, 21, 20, 12, 12, 18, 14, 7, 5];

var MAX_NOMBRE = 60;

// ---------- Entrada ----------

function doGet(e) {
  try {
    var accion = (e && e.parameter && e.parameter.accion) || 'estado';
    if (accion !== 'estado') return responder({ ok: false, error: 'Acción no válida.' });
    return responder({ ok: true, registros: leerEstado_() });
  } catch (err) {
    console.error(err);
    return responder({ ok: false, error: 'Error del servidor.' });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var datos = leerCuerpo_(e);
    if (datos.accion !== 'guardar') return responder({ ok: false, error: 'Acción no válida.' });
    var v = validar_(datos);
    if (v.error) return responder({ ok: false, error: v.error });

    if (!lock.tryLock(15000)) return responder({ ok: false, error: 'La planilla está ocupada. Probá de nuevo en unos segundos.' });
    var resultado = guardar_(v);
    SpreadsheetApp.flush();
    lock.releaseLock();

    if (resultado.error) return responder({ ok: false, error: resultado.error });
    return responder({ ok: true, registros: leerEstado_() });
  } catch (err) {
    console.error(err);
    try { lock.releaseLock(); } catch (e2) { /* nada */ }
    return responder({ ok: false, error: 'Error del servidor.' });
  }
}

function responder(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function leerCuerpo_(e) {
  if (!e || !e.postData || !e.postData.contents) return {};
  if (e.postData.contents.length > 5000) return {};
  try { return JSON.parse(e.postData.contents); } catch (err) { return {}; }
}

// ---------- Validación ----------

function letrasDe_(territorio) {
  var n = MANZANAS_POR_TERRITORIO[territorio - 1] || 0;
  var abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  var out = [];
  for (var k = 0; k < n; k++) out.push(k < 26 ? abc.charAt(k) : 'A' + (k - 25));
  return out;
}

function hoy_() {
  return Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd');
}

function validar_(d) {
  var territorio = Number(d.territorio);
  if (!(territorio >= 1 && territorio <= MANZANAS_POR_TERRITORIO.length && Math.floor(territorio) === territorio)) {
    return { error: 'Territorio no válido.' };
  }

  var conductor = String(d.conductor == null ? '' : d.conductor).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (conductor.length > MAX_NOMBRE) return { error: 'El nombre es demasiado largo.' };
  // Evita que un texto se interprete como fórmula en la planilla
  if (/^[=+\-@]/.test(conductor)) conductor = "'" + conductor;

  var fecha = String(d.fecha || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !fechaValida_(fecha)) return { error: 'Fecha no válida.' };
  if (fecha > hoy_()) return { error: 'La fecha no puede ser futura.' };
  if (fecha < '2020-01-01') return { error: 'Fecha no válida.' };

  var validas = letrasDe_(territorio);
  var pedidas = String(d.manzanas || '').split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(String);
  var set = {};
  for (var i = 0; i < pedidas.length; i++) {
    if (validas.indexOf(pedidas[i]) === -1) return { error: 'Manzana no válida: ' + pedidas[i] };
    set[pedidas[i]] = true;
  }
  // Se guardan en el orden del mapa, sin repetidas
  var manzanas = validas.filter(function (l) { return set[l]; });

  return {
    territorio: territorio,
    conductor: conductor,
    fecha: fecha,
    manzanas: manzanas.join(', '),
    completado: d.completado === true
  };
}

function fechaValida_(iso) {
  var p = iso.split('-').map(Number);
  var dt = new Date(p[0], p[1] - 1, p[2]);
  return dt.getFullYear() === p[0] && dt.getMonth() === p[1] - 1 && dt.getDate() === p[2];
}

function aFecha_(iso) {
  var p = iso.split('-').map(Number);
  return new Date(p[0], p[1] - 1, p[2], 12, 0, 0); // mediodía: evita corrimientos por zona horaria
}

// ---------- Planilla ----------

function hoja_() {
  var ss = SpreadsheetApp.openById(PLANILLA_ID);
  var sh = ss.getSheetByName(HOJA);
  if (!sh) {
    var hojas = ss.getSheets();
    // Planilla nueva: se reutiliza la hoja vacía que trae por defecto
    if (hojas.length === 1 && hojas[0].getLastRow() === 0) sh = hojas[0].setName(HOJA);
    else sh = ss.insertSheet(HOJA);
    sh.getRange(1, 1, 1, ENCABEZADOS.length).setValues([ENCABEZADOS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('C:C').setNumberFormat('dd/MM/yyyy');
    sh.getRange('E:E').setNumberFormat('dd/MM/yyyy');
    sh.getRange('D:D').setNumberFormat('@');
  }
  return sh;
}

function isoDe_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, ZONA, 'yyyy-MM-dd');
  var s = String(v || '').trim();
  if (!s) return '';
  var m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); // dd/mm/aaaa escrito a mano
  if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return s.slice(0, 10);
}

function filas_(sh) {
  var n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, ENCABEZADOS.length).getValues().map(function (r, i) {
    return {
      fila: i + 2,
      territorio: Number(r[0]),
      conductor: String(r[1] || ''),
      inicio: isoDe_(r[2]),
      manzanas: String(r[3] || ''),
      fin: isoDe_(r[4])
    };
  }).filter(function (r) { return r.territorio >= 1; });
}

// Devuelve, por territorio, el registro abierto y el último cerrado
function leerEstado_() {
  var abiertos = {}, cerrados = {};
  filas_(hoja_()).forEach(function (r) {
    if (!r.fin) abiertos[r.territorio] = r;
    else if (!cerrados[r.territorio] || r.fin >= cerrados[r.territorio].fin) cerrados[r.territorio] = r;
  });
  var out = [];
  [abiertos, cerrados].forEach(function (grupo) {
    Object.keys(grupo).forEach(function (k) {
      var r = grupo[k];
      out.push({ territorio: r.territorio, conductor: r.conductor.replace(/^'/, ''), inicio: r.inicio, manzanas: r.manzanas, fin: r.fin });
    });
  });
  return out;
}

function guardar_(v) {
  var sh = hoja_();
  var abierto = null;
  filas_(sh).forEach(function (r) { if (r.territorio === v.territorio && !r.fin) abierto = r; });

  if (!abierto) {
    // Sacar territorio
    if (!v.conductor) return { error: 'Falta el nombre del conductor.' };
    sh.appendRow([v.territorio, v.conductor, aFecha_(v.fecha), v.manzanas, v.completado ? aFecha_(v.fecha) : '']);
    var fila = sh.getLastRow();
    sh.getRange(fila, 3).setNumberFormat('dd/MM/yyyy');
    sh.getRange(fila, 5).setNumberFormat('dd/MM/yyyy');
    return {};
  }

  // Avance / finalizar sobre el registro abierto
  if (v.fecha < abierto.inicio) return { error: 'La fecha no puede ser anterior al inicio.' };
  sh.getRange(abierto.fila, 4).setValue(v.manzanas);
  if (v.completado) sh.getRange(abierto.fila, 5).setValue(aFecha_(v.fecha)).setNumberFormat('dd/MM/yyyy');
  return {};
}

/** Ejecutar una vez a mano desde el editor: crea la hoja con encabezados y formatos. */
function configurar() {
  hoja_();
}
