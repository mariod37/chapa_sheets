/* Territorios: mapa, etiquetas y formulario por territorio. */
(function () {
  'use strict';

  // URL de la app web de Apps Script (termina en /exec). Vacía = todavía sin planilla conectada.
  var API_URL = 'https://script.google.com/macros/s/AKfycbzJ-e-9_OD45s5HmaPd2uHTLYknT1WV_TBLp4oCWdeoTC53fak-ZY8ggZonwFmcuJZU/exec';

  var ZOOM_LETRAS = 16;
  var ZOOM_CALLES = 17;
  var CACHE_ESTADO = 'territorios-estado';

  var COLOR = {
    hecha: '#22c55e',          // manzana ya guardada como hecha
    marcada: '#3b82f6',        // manzana marcada en el formulario, sin guardar
    enCurso: '#f59e0b'
  };

  // ---------- Utilidades ----------
  function $(id) { return document.getElementById(id); }
  function hoyISO() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function fechaCorta(iso) {
    if (!iso) return '';
    var p = String(iso).slice(0, 10).split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : String(iso);
  }
  function aviso(txt) { $('mapaAviso').textContent = txt || ''; }
  function listaLetras(s) {
    return String(s || '').split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean);
  }
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }

  // ---------- Alto del mapa según el menú ----------
  var nav = document.querySelector('.site-nav');
  function ajustarAlto() {
    document.documentElement.style.setProperty('--nav-h', (nav ? nav.offsetHeight : 0) + 'px');
    if (map) map.invalidateSize();
  }

  // ---------- Mapa ----------
  var map = L.map('mapa', { maxZoom: 20, zoomSnap: 0.5, zoomControl: true }).setView([-38.205, -57.72], 14);
  ajustarAlto();
  window.addEventListener('resize', ajustarAlto);
  if (nav && window.ResizeObserver) new ResizeObserver(ajustarAlto).observe(nav);

  // Satélite de Esri: en esta zona hay imagen hasta zoom 17; más cerca se amplía esa misma imagen.
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxNativeZoom: 17,
    maxZoom: 20,
    attribution: 'Imágenes &copy; Esri, Maxar, Earthstar Geographics · Calles &copy; colaboradores de OpenStreetMap'
  }).addTo(map);

  map.createPane('pManzanas').style.zIndex = 410;
  map.createPane('pBordes').style.zIndex = 420;
  map.createPane('pEtiquetas').style.zIndex = 650;
  map.getPane('pBordes').style.pointerEvents = 'none';
  map.getPane('pEtiquetas').style.pointerEvents = 'none';

  var capaNumeros = L.layerGroup().addTo(map);
  var capaLetras = L.layerGroup();
  var capaCalles = L.layerGroup();
  var etiquetasCalles = [];   // se agregan al mapa solo las que caen en pantalla (son ~1900)

  function etiqueta(lat, lng, cls, texto, angulo) {
    var s = el('span', cls, texto);
    if (angulo != null) s.style.setProperty('--a', angulo + 'deg');
    return L.marker([lat, lng], {
      pane: 'pEtiquetas', interactive: false, keyboard: false,
      icon: L.divIcon({ className: '', html: s.outerHTML, iconSize: [0, 0] })
    });
  }

  function actualizarCapasPorZoom() {
    var z = map.getZoom();
    var c = map.getContainer().classList;
    c.toggle('z-lejos', z < 14);
    c.toggle('z-medio', z >= 14 && z < 15);
    if (z >= ZOOM_LETRAS) capaLetras.addTo(map); else capaLetras.remove();
    if (z >= ZOOM_CALLES) { capaCalles.addTo(map); callesVisibles(); } else capaCalles.remove();
  }
  function callesVisibles() {
    if (map.getZoom() < ZOOM_CALLES) return;
    var b = map.getBounds().pad(0.3);
    etiquetasCalles.forEach(function (m) {
      var dentro = b.contains(m.getLatLng());
      if (dentro && !capaCalles.hasLayer(m)) capaCalles.addLayer(m);
      else if (!dentro && capaCalles.hasLayer(m)) capaCalles.removeLayer(m);
    });
  }
  map.on('zoomend', actualizarCapasPorZoom);
  map.on('moveend', callesVisibles);

  // ---------- Datos ----------
  var territorios = {};   // numero -> { feature, layerBorde, manzanas: [{letra, layer}] }
  var estado = {};        // numero -> { conductor, inicio, manzanas: [], fin }   (registro abierto o último cerrado)
  var abierto = null;     // número del territorio en el panel
  var marcadas = {};      // letras marcadas en el formulario
  var encuadrado = false; // ya se centró el mapa en el territorio abierto

  function registroAbierto(n) {
    var r = estado[n];
    return r && !r.fin ? r : null;
  }

  function estiloBorde(f) {
    var n = f.properties.numero;
    var enCurso = !!registroAbierto(n);
    return {
      pane: 'pBordes', color: f.properties.color || '#3388ff', weight: n === abierto ? 5 : 3,
      fill: enCurso, fillColor: COLOR.enCurso, fillOpacity: 0.12, opacity: 0.95
    };
  }

  function estiloManzana(n, letra) {
    var r = registroAbierto(n);
    var hecha = r && r.manzanas.indexOf(letra) !== -1;
    var marcada = n === abierto && marcadas[letra];
    if (marcada) return { color: '#fff', weight: 1, fillColor: COLOR.marcada, fillOpacity: 0.55 };
    if (hecha) return { color: '#fff', weight: 1, fillColor: COLOR.hecha, fillOpacity: 0.45 };
    return { color: '#ffffff', weight: 0.6, opacity: 0.55, fillColor: '#ffffff', fillOpacity: 0.04 };
  }

  function repintar(n) {
    var t = territorios[n];
    if (!t) return;
    t.layerBorde.setStyle(estiloBorde(t.feature));
    t.manzanas.forEach(function (m) { m.layer.setStyle(estiloManzana(n, m.letra)); });
  }
  function repintarTodo() { Object.keys(territorios).forEach(function (n) { repintar(Number(n)); }); }

  function cargarJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + ' (HTTP ' + r.status + ')');
      return r.json();
    });
  }

  Promise.all([
    cargarJSON('assets/data/territorios.geojson'),
    cargarJSON('assets/data/manzanas.geojson'),
    cargarJSON('assets/data/calles_etiquetas.geojson')
  ]).then(function (res) {
    var terr = res[0], mz = res[1], calles = res[2];

    var bordes = L.geoJSON(terr, {
      style: estiloBorde,
      interactive: false,
      onEachFeature: function (f, layer) {
        var n = f.properties.numero;
        territorios[n] = { feature: f, layerBorde: layer, manzanas: [] };
        etiqueta(f.properties.ly, f.properties.lx, 't-num', String(n)).addTo(capaNumeros);
      }
    }).addTo(map);

    L.geoJSON(mz, {
      pane: 'pManzanas',
      style: function (f) { return estiloManzana(f.properties.territorio, f.properties.letra); },
      onEachFeature: function (f, layer) {
        var p = f.properties;
        if (territorios[p.territorio]) territorios[p.territorio].manzanas.push({ letra: p.letra, layer: layer });
        etiqueta(p.ly, p.lx, 't-let', p.letra).addTo(capaLetras);
        layer.on('click', function (e) {
          L.DomEvent.stopPropagation(e);
          tocarManzana(p.territorio, p.letra, e.latlng);
        });
      }
    }).addTo(map);

    calles.features.forEach(function (f) {
      var c = f.geometry.coordinates;
      etiquetasCalles.push(etiqueta(c[1], c[0], 't-cal', f.properties.t, f.properties.a));
    });

    map.fitBounds(bordes.getBounds(), { padding: [10, 10] });
    actualizarCapasPorZoom();
    aviso('');
    cargarEstado();
  }).catch(function (err) {
    console.error(err);
    aviso('No se pudieron cargar los datos del mapa.');
  });

  // ---------- Estado desde la planilla ----------
  function aplicarEstado(lista) {
    estado = {};
    (lista || []).forEach(function (r) {
      var n = Number(r.territorio);
      var reg = { conductor: r.conductor || '', inicio: r.inicio || '', manzanas: listaLetras(r.manzanas), fin: r.fin || '' };
      // Prioridad: el registro abierto; si no hay, el último cerrado
      if (!estado[n] || (!reg.fin && estado[n].fin) || (reg.fin && estado[n].fin && reg.fin > estado[n].fin)) estado[n] = reg;
    });
    repintarTodo();
    if (abierto != null) llenarPanel(abierto, false);
  }

  function cargarEstado() {
    try {
      var guardado = localStorage.getItem(CACHE_ESTADO);
      if (guardado) aplicarEstado(JSON.parse(guardado));
    } catch (e) { /* sin almacenamiento local */ }
    if (!API_URL) return;
    fetch(API_URL + '?accion=estado', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (!data || !data.ok) throw new Error((data && data.error) || 'Respuesta inválida');
        aplicarEstado(data.registros);
        try { localStorage.setItem(CACHE_ESTADO, JSON.stringify(data.registros)); } catch (e) { /* nada */ }
      })
      .catch(function (err) {
        console.warn('Estado de territorios:', err);
        aviso(navigator.onLine ? 'No se pudo leer la planilla.' : 'Sin conexión: se muestra el último estado guardado.');
        setTimeout(function () { aviso(''); }, 4000);
      });
  }

  // ---------- Panel ----------
  var panelEl = $('panel');
  var panel = bootstrap.Offcanvas.getOrCreateInstance(panelEl);
  var mqEscritorio = window.matchMedia('(min-width: 992px)');

  function ubicarPanel() {
    panelEl.classList.toggle('offcanvas-end', mqEscritorio.matches);
    panelEl.classList.toggle('offcanvas-bottom', !mqEscritorio.matches);
  }
  ubicarPanel();
  if (mqEscritorio.addEventListener) mqEscritorio.addEventListener('change', ubicarPanel);

  // Encuadra el territorio en la parte del mapa que no tapa el panel
  function encuadrar(n) {
    var t = territorios[n];
    if (!t) return;
    var abajo = mqEscritorio.matches ? 0 : panelEl.offsetHeight;
    var derecha = mqEscritorio.matches ? panelEl.offsetWidth : 0;
    map.fitBounds(t.layerBorde.getBounds(), {
      paddingTopLeft: [16, 16],
      paddingBottomRight: [derecha + 16, abajo + 16],
      maxZoom: 18
    });
  }
  panelEl.addEventListener('shown.bs.offcanvas', function () {
    if (abierto != null && !encuadrado) { encuadrar(abierto); encuadrado = true; }
  });

  panelEl.addEventListener('hidden.bs.offcanvas', function () {
    var n = abierto;
    abierto = null;
    marcadas = {};
    repintar(n);
  });

  function tocarManzana(n, letra) {
    var t = territorios[n];
    if (!t) return;
    if (abierto === n) {           // panel abierto en este territorio: marcar / desmarcar
      marcadas[letra] = !marcadas[letra];
      if (!marcadas[letra]) delete marcadas[letra];
      repintar(n);
      dibujarBotones(n);
      return;
    }
    abrirPanel(n);
  }

  function abrirPanel(n) {
    var anterior = abierto;
    abierto = n;
    marcadas = {};
    var r = registroAbierto(n);
    if (r) r.manzanas.forEach(function (l) { marcadas[l] = true; });
    if (anterior != null && anterior !== n) repintar(anterior);
    repintar(n);
    llenarPanel(n, true);
    encuadrado = false;
    if (panelEl.classList.contains('show')) { encuadrar(n); encuadrado = true; } else panel.show();
  }

  function llenarPanel(n, reiniciarCampos) {
    var r = registroAbierto(n);
    var ultimo = estado[n] && estado[n].fin ? estado[n] : null;
    var total = territorios[n] ? territorios[n].manzanas.length : 0;

    $('panelTitulo').textContent = 'Territorio ' + n;

    var est = $('panelEstado');
    est.textContent = '';
    var badge = el('span', 'badge fs-6 me-2 ' + (r ? 'text-bg-warning' : 'text-bg-success'), r ? 'En curso' : 'Disponible');
    est.appendChild(badge);
    var det = el('div', 'small text-body-secondary mt-1');
    if (r) {
      det.textContent = 'Lo sacó ' + r.conductor + ' el ' + fechaCorta(r.inicio) + ' · ' + r.manzanas.length + ' de ' + total + ' manzanas hechas';
    } else if (ultimo) {
      det.textContent = 'Último: ' + ultimo.conductor + ', finalizado el ' + fechaCorta(ultimo.fin);
    } else {
      det.textContent = total + ' manzanas';
    }
    est.appendChild(det);

    var cond = $('fConductor');
    if (reiniciarCampos) {
      cond.value = r ? r.conductor : '';
      $('fFecha').value = hoyISO();
      $('fCompletado').checked = false;
      $('formMsg').textContent = '';
      cond.classList.remove('is-invalid');
      $('fFecha').classList.remove('is-invalid');
    }
    cond.readOnly = !!r;
    $('fFechaLabel').textContent = r ? 'Fecha' : 'Fecha de inicio';

    if (!API_URL) {
      $('formMsg').innerHTML = '';
      $('formMsg').appendChild(el('div', 'alert alert-secondary py-2 mb-0', 'Todavía no está conectada la planilla: el formulario se puede probar pero no guarda.'));
    }
    $('btnGuardar').disabled = !API_URL;

    dibujarBotones(n);
  }

  function dibujarBotones(n) {
    var cont = $('fManzanas');
    cont.textContent = '';
    var lista = territorios[n] ? territorios[n].manzanas : [];
    lista.forEach(function (m) {
      var on = !!marcadas[m.letra];
      var b = el('button', 'btn mz-btn ' + (on ? 'btn-primary' : 'btn-outline-secondary'), m.letra);
      b.type = 'button';
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.addEventListener('click', function () {
        if (marcadas[m.letra]) delete marcadas[m.letra]; else marcadas[m.letra] = true;
        repintar(n);
        dibujarBotones(n);
      });
      cont.appendChild(b);
    });
    $('fConteo').textContent = '(' + Object.keys(marcadas).length + ' de ' + lista.length + ')';
  }

  $('btnTodas').addEventListener('click', function () {
    if (abierto == null) return;
    territorios[abierto].manzanas.forEach(function (m) { marcadas[m.letra] = true; });
    repintar(abierto); dibujarBotones(abierto);
  });
  $('btnNinguna').addEventListener('click', function () {
    if (abierto == null) return;
    marcadas = {};
    repintar(abierto); dibujarBotones(abierto);
  });

  // ---------- Guardar ----------
  $('form').addEventListener('submit', function (e) {
    e.preventDefault();
    if (abierto == null || !API_URL) return;
    var n = abierto;
    var r = registroAbierto(n);
    var conductor = $('fConductor').value.trim();
    var fecha = $('fFecha').value;
    var ok = true;

    $('fConductor').classList.toggle('is-invalid', !conductor);
    if (!conductor) ok = false;
    var fechaMal = !fecha || fecha > hoyISO() || (r && r.inicio && fecha < String(r.inicio).slice(0, 10));
    $('fFechaError').textContent = !fecha ? 'Elegí una fecha.' :
      (fecha > hoyISO() ? 'La fecha no puede ser futura.' : 'No puede ser anterior al inicio (' + fechaCorta(r && r.inicio) + ').');
    $('fFecha').classList.toggle('is-invalid', fechaMal);
    if (fechaMal) ok = false;
    if (!ok) return;

    // Orden de las letras como en el mapa
    var letras = territorios[n].manzanas.map(function (m) { return m.letra; }).filter(function (l) { return marcadas[l]; });
    var datos = {
      accion: 'guardar',
      territorio: n,
      conductor: conductor,
      fecha: fecha,
      manzanas: letras.join(','),
      completado: $('fCompletado').checked
    };

    mostrarConfirmacion(datos, r);
  });

  // ---------- Confirmación antes de guardar ----------
  var modalEl = $('confirmar');
  var modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  var pendiente = null;

  function mostrarConfirmacion(datos, r) {
    pendiente = datos;
    var dl = $('confirmarResumen');
    dl.textContent = '';
    var accion = !r ? (datos.completado ? 'Sacar y finalizar' : 'Sacar el territorio')
      : (datos.completado ? 'Finalizar el territorio' : 'Guardar avance');
    var total = territorios[datos.territorio].manzanas.length;
    var cant = datos.manzanas ? datos.manzanas.split(',').length : 0;
    [
      ['Territorio', String(datos.territorio)],
      ['Acción', accion],
      ['Conductor', datos.conductor],
      [r ? 'Fecha' : 'Fecha de inicio', fechaCorta(datos.fecha)],
      ['Manzanas', cant ? datos.manzanas.split(',').join(', ') + ' (' + cant + ' de ' + total + ')' : 'Ninguna'],
      ['Completado', datos.completado ? 'Sí' : 'No']
    ].forEach(function (par) {
      dl.appendChild(el('dt', 'col-5 col-sm-4', par[0]));
      dl.appendChild(el('dd', 'col-7 col-sm-8 mb-2', par[1]));
    });
    modal.show();
  }

  $('btnConfirmar').addEventListener('click', function () {
    var datos = pendiente;
    pendiente = null;
    modal.hide();
    if (datos) enviar(datos);
  });

  function enviar(datos) {
    var n = datos.territorio;
    var btn = $('btnGuardar');
    btn.disabled = true;
    btn.textContent = 'Guardando…';
    var msg = $('formMsg');
    msg.textContent = '';

    // text/plain evita la consulta previa CORS que Apps Script no responde
    fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(datos) })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (!data || !data.ok) throw new Error((data && data.error) || 'No se pudo guardar.');
        aplicarEstado(data.registros);
        try { localStorage.setItem(CACHE_ESTADO, JSON.stringify(data.registros)); } catch (er) { /* nada */ }
        marcadas = {};
        var nuevo = registroAbierto(n);
        if (nuevo) nuevo.manzanas.forEach(function (l) { marcadas[l] = true; });
        repintar(n);
        llenarPanel(n, true);
        msg.appendChild(el('div', 'alert alert-success py-2 mb-0', datos.completado ? 'Territorio finalizado.' : 'Guardado.'));
      })
      .catch(function (err) {
        msg.appendChild(el('div', 'alert alert-danger py-2 mb-0',
          navigator.onLine ? String(err.message || err) : 'Sin conexión: no se guardó. Probá de nuevo cuando tengas señal.'));
      })
      .then(function () {
        btn.textContent = 'Guardar';
        btn.disabled = !API_URL;
      });
  }
})();
