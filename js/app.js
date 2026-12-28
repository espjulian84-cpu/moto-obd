import { BleTransport, SerialTransport, DemoTransport } from './transports.js';
import { Elm327, PIDS, sleep } from './elm.js';
import { describeDtc } from './dtc.js';
import { initUpdater } from './update.js';
import { initVag } from './vagui.js';
import { initKw } from './kwui.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const store = {
  get(k, d) { try { const v = localStorage.getItem('md_' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('md_' + k, JSON.stringify(v)); } catch {} },
};

let elm = null;
let transport = null;

// ---------- utilidades ----------
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
function setEstado(txt, cls) { const e = $('#estado'); e.textContent = txt; e.className = 'pill ' + cls; }
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function fmt(v, u) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  if (typeof v !== 'number') return String(v);
  const d = u === 'V' ? 2 : Math.abs(v) < 10 && v % 1 ? 1 : 0;
  return v.toFixed(d);
}
function need() {
  if (!elm) { toast('Primero conecta con el vehículo'); showTab('conectar'); return false; }
  return true;
}
function log(text, cls = 'sys') {
  const c = $('#consola');
  const d = document.createElement('div'); d.className = cls; d.textContent = text;
  c.appendChild(d);
  while (c.childElementCount > 400) c.firstChild.remove();
  c.scrollTop = c.scrollHeight;
}
function download(name, text, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- mundos (Moto / Grupo VAG) y pestañas ----------
const PADRE = { revision: 'taller', gasolina: 'taller', terminal: 'mas', actualizar: 'mas', copias: 'mas', vmodulo: 'vmodulos' };
let mundo = store.get('mundo', 'moto');
let kw = null;
function showTab(name) {
  if (name === 'vvalores') { if (elm || !kw?.ready()) { if (!elm) toast('Primero conecta con el coche'); return showTab(elm ? 'vivo' : 'vconectar'); } return kw.valores(); }
  if (mundo === 'vag' && name === 'conectar') name = 'vconectar';
  $$('.tab').forEach((s) => s.classList.toggle('active', s.id === 'tab-' + name));
  const padre = PADRE[name] || (mundo === 'vag' ? { vivo: 'vvalores', averias: 'vmodulos' }[name] : null) || name;
  $$('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === padre));
  if (name !== 'vmodulo') kw?.leave();
  $('#con-comun').classList.toggle('hidden', !['conectar', 'vconectar'].includes(name));
  if (name === 'vmodulos') vista();
  store.set('tab_' + mundo, PADRE[name] ? padre : name);
  window.scrollTo(0, 0);
}
function vista() {
  const can = elm && elm.isCan, k = kw?.ready();
  $('#vm-kw').classList.toggle('hidden', !k); $('#vm-uds').classList.toggle('hidden', k || !can);
  $('#vm-obd').classList.toggle('hidden', k || !elm || can); $('#vm-nada').classList.toggle('hidden', !!(k || elm));
}
function setMundo(m, tab) {
  mundo = m; store.set('mundo', m);
  document.body.dataset.mundo = m;
  $$('[data-mundo]').forEach((b) => { if (b !== document.body) b.setAttribute('aria-selected', b.dataset.mundo === m); });
  $$('.tabs').forEach((n) => n.classList.toggle('hidden', n.dataset.de !== m));
  $$('[data-solo]').forEach((n) => n.classList.toggle('hidden', n.dataset.solo !== m));
  $('#tab-averias h1').textContent = m === 'vag' ? 'Averías del motor' : 'Averías';
  showTab(tab || store.get('tab_' + m, 'conectar'));
}
$$('.mundos button').forEach((b) => b.addEventListener('click', () => setMundo(b.dataset.mundo)));
$$('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
document.addEventListener('click', (e) => { const b = e.target.closest('[data-ir]'); if (b) showTab(b.dataset.ir); });

// Pregunta dentro de la app. No usa confirm() porque congelaría la conexión con el coche.
function ask({ title, html = '', ok = 'Aceptar', cancel = 'Cancelar', danger = false }) {
  const d = $('#dlg');
  if (d.open) d.close('no');
  $('#dlg-t').textContent = title; $('#dlg-b').innerHTML = html;
  $('#dlg-si').textContent = ok; $('#dlg-si').className = danger ? 'danger' : 'primary';
  $('#dlg-no').textContent = cancel; $('#dlg-no').classList.toggle('hidden', !cancel);
  $('#dlg-no').onclick = () => d.close('no');
  d.returnValue = 'no'; d.showModal();
  return new Promise((r) => d.addEventListener('close', () => r(d.returnValue === 'si'), { once: true }));
}

// ---------- conexión ----------
function compat() {
  const ble = BleTransport.supported(), ser = SerialTransport.supported();
  const items = [
    [ble, 'Bluetooth BLE'], [ser, 'Bluetooth clásico'], [ser, 'Cable USB'],
  ];
  $('#compat').innerHTML = '<b>En este navegador:</b> ' + items.map(([ok, n]) => `<span class="${ok ? 'ok' : 'bad'}">${ok ? '✔' : '✘'} ${n}</span>`).join(' · ') +
    (!ble || !ser ? '<p class="muted small" style="margin:6px 0 0">Usa Google Chrome (o Edge) actualizado en Android, Windows, Mac o Linux. En iPhone no funciona por limitación de Apple; prueba la app «Bluefy» para lectores BLE.</p>' : '');
  if (!ble) $$('[data-con=ble]').forEach((b) => { b.disabled = true; });
  if (!ser) $$('[data-con=bt],[data-con=usb]').forEach((b) => { b.disabled = true; });
}

['proto', 'baud', 'poll'].forEach((k) => {
  const el = $('#cfg-' + k);
  el.value = store.get(k, el.value);
  el.addEventListener('change', () => store.set(k, el.value));
});

$$('[data-con]').forEach((b) => b.addEventListener('click', () => connect(b.dataset.con)));

async function connect(kind) {
  if (elm || kw?.ready()) await disconnect();
  transport = kind === 'ble' ? new BleTransport()
    : kind === 'demo' ? new DemoTransport()
    : kind === 'demovag' ? new DemoTransport(true)
    : new SerialTransport(kind, Number($('#cfg-baud').value));
  setEstado('Conectando…', 'busy');
  log('— Conectando por ' + transport.name + ' —');
  try {
    await transport.connect();
    setEstado('Hablando con el vehículo…', 'busy');
    const e = new Elm327(transport, log);
    transport.onClose(() => { if (elm === e) { elm = null; stopLive(); onDisconnected('Conexión perdida'); } });
    await e.init($('#cfg-proto').value);
    elm = e;
    setEstado('Conectado', 'on');
    const volt = await elm.voltage().catch(() => null);
    $('#info-con').classList.remove('hidden');
    $('#info-con').innerHTML = `
      <div class="kv"><span>Conexión</span><b>${esc(transport.name)}</b></div>
      <div class="kv"><span>Lector</span><b>${esc(elm.version || '?')}</b></div>
      <div class="kv"><span>Protocolo</span><b>${esc(elm.protocolName || '?')}</b></div>
      <div class="kv"><span>Batería</span><b>${volt ? volt.toFixed(1) + ' V' : '—'}</b></div>
      <div class="kv"><span>Datos disponibles</span><b>${[...elm.supported].filter((p) => PIDS[p]).length}</b></div>`;
    $('#btn-desconectar').classList.remove('hidden');
    buildPidChooser();
    toast('Conectado ✔');
    if (mundo === 'vag') showTab('vmodulos');
  } catch (err) {
    console.error(err);
    await transport.close?.();
    elm = null;
    const msg = err.name === 'NotFoundError' ? 'No elegiste ningún dispositivo' : err.message || String(err);
    onDisconnected('Error');
    log('✘ ' + msg);
    toast(msg, 6000);
  }
}

async function disconnect() {
  stopLive();
  await kw?.disconnect();
  const t = transport; elm = null; transport = null;
  await t?.close?.();
  onDisconnected('Sin conectar');
}
function onDisconnected(txt) {
  setEstado(txt, 'off');
  $('#btn-desconectar').classList.add('hidden');
}
$('#btn-desconectar').addEventListener('click', disconnect);

// ---------- averías ----------
function dtcHtml(code, kind) {
  const d = describeDtc(code);
  const tags = { stored: 'Guardada', pending: 'Pendiente', permanent: 'Permanente' };
  return `<div class="dtc ${kind === 'pending' ? 'pend' : ''}"><b>${code}</b><div>${esc(d.text)}<br><span class="tag">${tags[kind]}</span></div></div>`;
}

async function readAllDtcs() {
  const res = { stored: [], pending: [], permanent: [], mil: null };
  res.mil = await elm.readPid(0x01).catch(() => null);
  res.stored = await elm.readDtcs('03').catch(() => []);
  res.pending = await elm.readDtcs('07').catch(() => []);
  res.permanent = await elm.readDtcs('0A').catch(() => []);
  return res;
}

$('#btn-leer').addEventListener('click', async () => {
  if (!need()) return;
  const b = $('#btn-leer'); b.disabled = true; b.textContent = 'Leyendo…';
  try {
    const r = await readAllDtcs();
    const m = $('#mil'); m.classList.remove('hidden');
    m.innerHTML = r.mil && typeof r.mil === 'object'
      ? `Testigo de avería: <b class="${r.mil.mil ? 'bad' : 'ok'}">${r.mil.mil ? 'ENCENDIDO' : 'apagado'}</b> · Dice que tiene <b>${r.mil.count}</b> avería(s) guardada(s)`
      : 'No se pudo leer el estado del testigo.';
    const all = [...r.stored.map((c) => dtcHtml(c, 'stored')), ...r.pending.map((c) => dtcHtml(c, 'pending')), ...r.permanent.map((c) => dtcHtml(c, 'permanent'))];
    $('#lista-dtc').innerHTML = all.length ? all.join('') : '<div class="card ok">✔ No hay averías guardadas.</div>';
    const hist = store.get('historial', []);
    hist.unshift({ fecha: new Date().toISOString(), ...r });
    store.set('historial', hist.slice(0, 30));
  } catch (e) { toast(e.message); }
  b.disabled = false; b.textContent = 'Leer averías';
});

$('#btn-borrar').addEventListener('click', async () => {
  if (!need()) return;
  if (!confirm('¿Borrar las averías y apagar el testigo?\n\nHazlo con el contacto puesto y el motor PARADO. Si el fallo sigue, volverá a salir.')) return;
  try {
    const ok = await elm.clearDtcs();
    toast(ok ? 'Averías borradas ✔' : 'El vehículo no confirmó el borrado');
    $('#btn-leer').click();
  } catch (e) { toast(e.message); }
});

// ---------- datos en vivo ----------
const DEFAULT_LIVE = [0x0C, 0x05, 0x0D, 0x11, 0x42, 0x04, 0x0F, 0x14, 0x06, 0x07, 0x2F, 0x0B];
let livePids = store.get('pids', DEFAULT_LIVE);
let liveOn = false, recording = false, recRows = [];
const history = {}; // pid -> [valores]

function availableLive() {
  return Object.keys(PIDS).map(Number).filter((p) => !PIDS[p].hidden && (!elm || elm.supported.has(p)));
}

function buildPidChooser() {
  const av = availableLive();
  $('#sel-pids').innerHTML = av.map((p) => `<label><input type="checkbox" value="${p}" ${livePids.includes(p) ? 'checked' : ''}> ${PIDS[p].n}</label>`).join('') || '<span class="muted">Conecta para ver qué datos admite tu moto.</span>';
  $$('#sel-pids input').forEach((i) => i.addEventListener('change', () => {
    livePids = $$('#sel-pids input:checked').map((x) => Number(x.value));
    store.set('pids', livePids);
    buildTiles();
  }));
  buildTiles();
}

function activePids() { return livePids.filter((p) => !elm || elm.supported.has(p)); }

function buildTiles() {
  const ps = activePids();
  $('#tiles').innerHTML = ps.map((p) => `<div class="tile" id="t${p}"><div class="n">${PIDS[p].n}</div><div><span class="v">—</span><span class="u">${PIDS[p].u}</span></div>${PIDS[p].max ? '<div class="bar"><i></i></div>' : ''}</div>`).join('');
  const sel = $('#sel-graf'); const prev = sel.value || '12';
  sel.innerHTML = ps.map((p) => `<option value="${p}">${PIDS[p].n}</option>`).join('');
  if (ps.includes(Number(prev))) sel.value = prev;
}

async function liveLoop() {
  const poll = Number($('#cfg-poll').value) || 300;
  while (liveOn && elm) {
    const t0 = performance.now();
    const row = { t: new Date().toISOString() };
    for (const p of activePids()) {
      if (!liveOn || !elm) break;
      let v = null;
      try { v = await elm.readPid(p); } catch {}
      row[p] = v;
      (history[p] ||= []).push(v); if (history[p].length > 150) history[p].shift();
      const tile = $('#t' + p);
      if (tile) {
        tile.querySelector('.v').textContent = fmt(v, PIDS[p].u);
        const bar = tile.querySelector('.bar i');
        if (bar && typeof v === 'number') bar.style.width = Math.min(100, Math.max(0, (v / PIDS[p].max) * 100)) + '%';
        tile.classList.toggle('alert', typeof v === 'number' && !!PIDS[p].warn?.(v));
      }
    }
    if (recording) recRows.push(row);
    drawChart();
    const wait = poll - (performance.now() - t0);
    if (wait > 0) await sleep(wait);
  }
}

function stopLive() { liveOn = false; $('#btn-vivo').textContent = '▶ Empezar'; }
$('#btn-vivo').addEventListener('click', () => {
  if (liveOn) return stopLive();
  if (!need()) return;
  if (!activePids().length) return toast('Elige algún dato abajo');
  liveOn = true; $('#btn-vivo').textContent = '■ Parar';
  liveLoop();
});
$('#btn-grabar').addEventListener('click', () => {
  recording = !recording;
  if (recording) { recRows = []; toast('Grabando trayecto…'); }
  $('#btn-grabar').textContent = recording ? '■ Parar grabación' : '● Grabar';
  $('#btn-csv').disabled = recording || !recRows.length;
});
$('#btn-csv').addEventListener('click', () => {
  const ps = [...new Set(recRows.flatMap((r) => Object.keys(r).filter((k) => k !== 't')))];
  const head = ['hora', ...ps.map((p) => `${PIDS[p].n} (${PIDS[p].u})`)].join(';');
  const lines = recRows.map((r) => [r.t, ...ps.map((p) => (typeof r[p] === 'number' ? r[p].toFixed(2).replace('.', ',') : ''))].join(';'));
  download(`trayecto-${new Date().toISOString().slice(0, 16).replace(/:/g, '')}.csv`, '﻿' + [head, ...lines].join('\n'), 'text/csv');
});

function drawChart() {
  const c = $('#graf'); const p = Number($('#sel-graf').value);
  const W = c.clientWidth * devicePixelRatio, H = 160 * devicePixelRatio;
  if (c.width !== W) { c.width = W; c.height = H; }
  const ctx = c.getContext('2d'); ctx.clearRect(0, 0, W, H);
  const data = (history[p] || []).filter((v) => typeof v === 'number');
  if (data.length < 2) return;
  let min = Math.min(...data), max = Math.max(...data);
  if (max - min < 1e-6) { max += 1; min -= 1; }
  const pad = 18 * devicePixelRatio;
  ctx.strokeStyle = '#2a3847'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, pad); ctx.lineTo(W, pad); ctx.moveTo(0, H - pad); ctx.lineTo(W, H - pad); ctx.stroke();
  ctx.fillStyle = '#8fa1b3'; ctx.font = `${11 * devicePixelRatio}px system-ui`;
  ctx.fillText(fmt(max, PIDS[p].u), 4, pad - 4); ctx.fillText(fmt(min, PIDS[p].u), 4, H - 4);
  ctx.strokeStyle = '#ffb020'; ctx.lineWidth = 2 * devicePixelRatio; ctx.beginPath();
  data.forEach((v, i) => {
    const x = (i / (data.length - 1)) * W, y = H - pad - ((v - min) / (max - min)) * (H - 2 * pad);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  });
  ctx.stroke();
}
$('#sel-graf').addEventListener('change', drawChart);

// ---------- revisión completa ----------
let lastReport = '';
$('#btn-revision').addEventListener('click', async () => {
  if (!need()) return;
  const wasLive = liveOn; stopLive(); await sleep(wasLive ? 400 : 0);
  const b = $('#btn-revision'); b.disabled = true;
  const prog = (t) => { $('#progreso').textContent = t; };
  const out = [], txt = [];
  const sec = (title, rows) => {
    out.push(`<div class="card"><h2>${title}</h2>${rows.map(([k, v, cls]) => `<div class="kv"><span>${esc(k)}</span><b class="${cls || ''}">${v}</b></div>`).join('')}</div>`);
    txt.push('\n== ' + title + ' ==', ...rows.map(([k, v]) => `${k}: ${String(v).replace(/<[^>]+>/g, '')}`));
  };
  let problems = 0;
  try {
    prog('Leyendo datos de la moto…');
    const vin = await elm.vin();
    const volt = await elm.voltage().catch(() => null);
    sec('Moto', [
      ['Fecha', new Date().toLocaleString('es-ES')],
      ['Nº de bastidor', vin || 'No disponible'],
      ['Protocolo', esc(elm.protocolName || '?')],
      ['Batería (en el conector)', volt ? volt.toFixed(1) + ' V' : '—', volt && volt < 12 ? 'bad' : 'ok'],
    ]);
    if (volt && volt < 12) problems++;

    prog('Leyendo averías…');
    const r = await readAllDtcs();
    const dt = [...r.stored.map((c) => [c, 'Guardada']), ...r.pending.map((c) => [c, 'Pendiente']), ...r.permanent.map((c) => [c, 'Permanente'])];
    problems += dt.length;
    sec('Averías', [
      ['Testigo del motor', r.mil?.mil ? 'ENCENDIDO' : 'Apagado', r.mil?.mil ? 'bad' : 'ok'],
      ...(dt.length ? dt.map(([c, k]) => [`${c} (${k})`, esc(describeDtc(c).text), 'bad']) : [['Códigos', 'Ninguno ✔', 'ok']]),
    ]);

    prog('Comprobando sensores…');
    const rows = [];
    for (const p of Object.keys(PIDS).map(Number)) {
      if (PIDS[p].hidden || !elm.supported.has(p)) continue;
      const v = await elm.readPid(p).catch(() => null);
      if (typeof v !== 'number') continue;
      const w = PIDS[p].warn?.(v);
      if (w) problems++;
      rows.push([PIDS[p].n, `${fmt(v, PIDS[p].u)} ${PIDS[p].u}${w ? ' — ' + esc(w) : ''}`, w ? 'warn' : '']);
    }
    sec('Sensores', rows.length ? rows : [['', 'La moto no envió datos de sensores']]);

    // Prueba de carga: si el motor gira, el voltaje debe subir
    const rpm = elm.supported.has(0x0C) ? await elm.readPid(0x0C).catch(() => null) : null;
    if (rpm > 500 && volt) {
      const okCarga = volt >= 13.2 && volt <= 15;
      if (!okCarga) problems++;
      sec('Sistema de carga', [['Con motor en marcha', `${volt.toFixed(1)} V — ${okCarga ? 'carga bien' : volt < 13.2 ? 'carga poco: revisa regulador/estátor' : 'carga de más: revisa el regulador'}`, okCarga ? 'ok' : 'bad']]);
    }

    const resumen = problems ? `Se han encontrado ${problems} punto(s) a revisar.` : 'Todo correcto ✔';
    out.unshift(`<div class="verdict"><b>${resumen}</b></div>`);
    $('#informe').innerHTML = out.join('');
    lastReport = 'INFORME DE REVISIÓN — MotoDiag\n' + resumen + '\n' + txt.join('\n');
    $('#acciones-informe').classList.remove('hidden');
    prog('');
  } catch (e) { prog('Error: ' + e.message); }
  b.disabled = false;
});
$('#btn-inf-desc').addEventListener('click', () => download(`revision-${new Date().toISOString().slice(0, 10)}.txt`, lastReport));
$('#btn-inf-comp').addEventListener('click', async () => {
  if (navigator.share) { try { await navigator.share({ title: 'Revisión de la moto', text: lastReport }); } catch {} }
  else { await navigator.clipboard?.writeText(lastReport); toast('Informe copiado'); }
});

// ---------- gasolina ----------
$('#btn-fuel-ecu').addEventListener('click', async () => {
  if (!need()) return;
  const box = $('#fuel-ecu');
  const dt = await elm.readDtcs('03').catch(() => []);
  const fuelCodes = dt.filter((c) => /^P046[0-4]$/.test(c));
  if (!elm.supported.has(0x2F)) {
    box.innerHTML = `<div class="verdict">Tu moto no manda el nivel de gasolina a la centralita, como es normal en scooters: el sensor va directo al cuadro.<br>${fuelCodes.length ? `Pero hay averías del sensor: <b>${fuelCodes.join(', ')}</b>.` : 'Sigue con la prueba del polímetro de abajo.'}</div>`;
    return;
  }
  box.innerHTML = '<p class="muted small">Leyendo durante 10 segundos…</p>';
  const vals = [];
  for (let i = 0; i < 10; i++) { const v = await elm.readPid(0x2F).catch(() => null); if (typeof v === 'number') vals.push(v); await sleep(1000); }
  if (!vals.length) { box.innerHTML = '<div class="verdict">La moto no respondió al nivel de gasolina.</div>'; return; }
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length, spread = Math.max(...vals) - Math.min(...vals);
  box.innerHTML = `<div class="verdict">La centralita lee <b>${avg.toFixed(0)} %</b> de gasolina${spread > 8 ? ` (pero salta ${spread.toFixed(0)} puntos: señal inestable → sensor o conector)` : ''}.<br>
    ¿Coincide con lo que hay de verdad en el depósito?<br>
    • <b>Sí, pero el marcador del cuadro dice otra cosa</b> → el sensor está bien: el fallo está en el cuadro o en su cableado.<br>
    • <b>No</b> → el fallo está en el sensor del depósito (boya) o su conector.
    ${fuelCodes.length ? `<br>Averías del sensor guardadas: <b>${fuelCodes.join(', ')}</b>` : ''}</div>`;
});

// Pasos del asistente. next(a) devuelve si el paso se muestra según las respuestas anteriores.
const FUEL_STEPS = [
  { id: 'sintoma', q: '¿Qué hace el marcador?', o: [['bajo', 'Siempre en reserva o más bajo'], ['lleno', 'Siempre lleno'], ['fijo', 'Se queda fijo en otro valor'], ['baches', 'Sube y baja / falla con baches'], ['rato', 'Falla a ratos']] },
  { id: 'polimetro', q: '¿Tienes polímetro (tester)?', o: [['si', 'Sí'], ['no', 'No']] },
  // --- sin polímetro ---
  { id: 'llenar', show: (a) => a.polimetro === 'no', q: 'Llena el depósito. Quita el contacto, vuelve a ponerlo y espera 1 minuto (algunos marcadores digitales tardan). ¿Sube?', o: [['sube', 'Sí, ahora marca bien'], ['no', 'No, sigue igual']] },
  { id: 'abierto', show: (a) => a.polimetro === 'no' && a.llenar === 'no', q: 'Contacto quitado: desenchufa el conector del sensor (encima del depósito). Pon el contacto. ¿Qué marca?', o: [['igual', 'Igual que siempre'], ['vacio', 'Vacío / parpadea / error'], ['lleno', 'Lleno']] },
  { id: 'clip', show: (a) => a.polimetro === 'no' && a.abierto, q: 'Quita el contacto. Une con un clip los 2 huecos del conector del LADO DE LA MOTO (no el del depósito). Pon el contacto unos segundos. ¿Qué marca?', o: [['igual', 'Igual que antes (sin clip)'], ['vacio', 'Vacío / parpadea / error'], ['lleno', 'Lleno o sube']] },
  { id: 'boya', show: (a) => a.polimetro === 'no' && a.clip && a.clip !== a.abierto, q: 'Opcional: saca el sensor del depósito (con poca gasolina), déjalo enchufado, pon el contacto y sube y baja la boya con la mano. ¿El marcador se mueve?', o: [['sube', 'Sí, sube al subir la boya'], ['no', 'No se mueve'], ['salto', 'No lo voy a sacar']] },
  // --- con polímetro ---
  { id: 'cuadro', show: (a) => a.polimetro === 'si', q: 'Desconecta el conector del sensor (encima del depósito) y pon el contacto. ¿El marcador cambia (va a un extremo o parpadea)?', o: [['si', 'Sí, cambia'], ['no', 'No, no cambia nada']] },
  { id: 'sensor', show: (a) => a.polimetro === 'si' && a.cuadro === 'si', q: 'Con el conector suelto, mide con el polímetro (Ω) entre los 2 pines del sensor. Compara con poca gasolina y con el depósito lleno (o mueve la boya si la sacas). ¿Qué ves?', o: [['suave', 'Cambia de valor de forma gradual'], ['nocambia', 'Siempre el mismo valor'], ['infinito', 'Marca infinito / OL / 1'], ['salta', 'Salta o se corta en algún punto']] },
];
let fuelAns = store.get('fuel2', {});
function renderFuel() {
  const box = $('#asistente');
  let html = '<div class="steps">';
  for (const s of FUEL_STEPS) {
    if (s.show && !s.show(fuelAns)) continue;
    html += `<div class="card" style="background:var(--panel2)"><b>${s.q}</b><div class="opts">${s.o.map(([v, t]) => `<button class="${fuelAns[s.id] === v ? 'primary' : ''}" data-s="${s.id}" data-v="${v}">${t}</button>`).join('')}</div></div>`;
    if (!fuelAns[s.id]) break;
  }
  html += '</div>';
  const v = fuelVerdict();
  if (v) html += `<div class="verdict">${v}</div><button class="ghost" id="fuel-reset">Empezar de nuevo</button>`;
  box.innerHTML = html;
  box.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', () => {
    const idx = FUEL_STEPS.findIndex((s) => s.id === b.dataset.s);
    FUEL_STEPS.slice(idx + 1).forEach((s) => delete fuelAns[s.id]);
    fuelAns[b.dataset.s] = b.dataset.v; store.set('fuel2', fuelAns); renderFuel();
  }));
  $('#fuel-reset')?.addEventListener('click', () => { fuelAns = {}; store.set('fuel2', fuelAns); renderFuel(); });
}
const V = {
  electrico: '<b>Problema ELÉCTRICO (cableado o cuadro).</b><br>El cuadro no reacciona aunque cambies lo que le llega del sensor. Revisa los conectores del sensor y del cuadro (óxido, pines flojos), la masa y el cable entre el depósito y el cuadro. Si todo está bien, el fallo está en el propio cuadro.',
  sensor: '<b>El fallo está en el SENSOR del depósito (aforador).</b><br>El cuadro y los cables funcionan: el cuadro reacciona cuando cambias lo que le llega. ',
};
function fuelVerdict() {
  const a = fuelAns;
  if (a.polimetro === 'no') {
    if (a.llenar === 'sube') return '<b>Ahora marca bien.</b><br>Probablemente el sensor se atasca a ratos o hay un mal contacto en el conector. Límpialo con limpiacontactos. Si vuelve a pasar, repite el asistente cuando esté fallando.';
    if (!a.clip) return '';
    if (a.clip === a.abierto) return V.electrico + '<p class="small muted">Desenchufado y con el clip marca lo mismo: la señal del sensor no está llegando o el cuadro no la lee.</p>';
    if (!a.boya) return '';
    if (a.boya === 'sube') return V.sensor + 'Al mover la boya con la mano funciona, así que la boya estaba <b>hundida o atascada</b>. Agítala: si suena a líquido o pesa, está pinchada → cambia el aforador. Si no, revisa que no roce con el depósito al montarlo.';
    if (a.boya === 'no') return V.sensor + 'Aunque muevas la boya no cambia: la <b>resistencia interna está gastada o cortada</b>. Cambia el aforador.';
    return V.sensor + 'Lo más probable con el marcador siempre en reserva: <b>boya pinchada o atascada abajo</b>, o resistencia gastada. En ambos casos se cambia el aforador.';
  }
  if (a.cuadro === 'no') return V.electrico;
  if (!a.sensor) return '';
  const m = {
    suave: '<b>Sensor y cuadro parecen BIEN.</b><br>' + (a.sintoma === 'baches' || a.sintoma === 'rato'
      ? 'Como falla con baches o a ratos, lo más probable es un mal contacto: limpia el conector con limpiacontactos, aprieta los pines y revisa que el cable no roce. También puede estar gastada la pista de la resistencia en una zona concreta: mide despacio moviendo la boya y fíjate si el valor se corta en algún punto.'
      : 'Vuelve a conectar y comprueba si ahora marca bien (a veces bastaba con limpiar el conector). Si no, la boya puede estar rozando dentro del depósito con el sensor montado.'),
    nocambia: '<b>Problema MECÁNICO del sensor.</b><br>La boya no se mueve: está atascada, pinchada (llena de gasolina, se hunde) o el brazo está doblado. Hay que sacar y cambiar el sensor (aforador).',
    infinito: '<b>Sensor CORTADO.</b><br>La resistencia interna o sus cables están rotos. Comprueba primero que mides en los pines correctos; si sigue en infinito, cambia el sensor (aforador).',
    salta: '<b>Sensor GASTADO.</b><br>La pista de la resistencia está gastada en algunas zonas (típico cuando el marcador sube y baja solo). Cambia el sensor (aforador).',
  };
  return m[a.sensor] + '<p class="small muted">Los valores exactos en ohmios de lleno y vacío vienen en el manual de taller de tu Kymco.</p>';
}

// ---------- terminal ----------
$('#form-cmd').addEventListener('submit', async (e) => {
  e.preventDefault();
  const c = $('#cmd').value.trim().toUpperCase();
  if (!c) return;
  if (!need()) return;
  if (/^(04|14|2E|3[1-6B])/.test(c.replace(/\s/g, '')) && !confirm('Este comando puede BORRAR o ESCRIBIR datos en el vehículo. ¿Seguro?')) return;
  $('#cmd').value = '';
  try { await elm.send(c, 10000); } catch (err) { log('✘ ' + err.message); }
});
$$('[data-cmd]').forEach((b) => b.addEventListener('click', () => { $('#cmd').value = b.dataset.cmd; $('#form-cmd').requestSubmit(); }));

// ---------- arranque ----------
compat();
buildPidChooser();
renderFuel();
initUpdater({ toast, store });
initVag({ getElm: () => elm, stopLive, toast, esc, store, sleep });
kw = initKw({
  $, $$, toast, esc, store, sleep, log, ask, download, showTab, vista,
  release: () => (elm ? disconnect() : null),
  onState: (on, txt) => { if (on) { setEstado(txt, 'on'); $('#btn-desconectar').classList.remove('hidden'); $('#info-con').classList.add('hidden'); } else onDisconnected('Sin conectar'); },
});
setMundo(mundo);
