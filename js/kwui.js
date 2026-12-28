// Grupo VAG con cable (coches antiguos): escaneo, centralita abierta, funciones guiadas, copias e informes.
import { cableClass, SimLine, openSession, KwOther, KwTimeout, KwBaud, KwRefused, KW_MODULES, kwModule, testCable } from './kw1281.js';
import { decodeCell, faultInfo, actuatorName, TDI_GROUPS, TDI_PRESETS, GAS_PRESETS, COMFORT_OPTS, isComfort6Q, comfortCoding, LANGS, isTdi, CHANNEL_NOTES } from './kwdata.js';
import { describeDtc } from './dtc.js';

const SEGURIDAD = ['03', '15', '44']; // frenos, airbag, dirección
const NO_ESCRIBIR = { 15: 'Es la centralita del airbag. Por seguridad la app solo lee y borra averías.', 25: 'Es el inmovilizador. La app solo lo lee.' };
const KM_AVISO = 'El canal 09 del cuadro es el cuentakilómetros. La app no lo cambia: alterarlo es un fraude.';

export function initKw(ui) {
  const { $, $$, toast, esc, store, sleep, log, ask, download, showTab } = ui;
  let line = null, ses = null, demo = false, busy = false, stop = false;
  let scan = {}, lastText = '';

  if (!cableClass()) $('#kw-usb').disabled = true;

  // ---------- utilidades ----------
  const est = (t, p) => { $('#kw-prog').textContent = t; $('#kw-bar').classList.toggle('hidden', p === undefined); if (p !== undefined) $('#kw-bar i').style.width = p + '%'; };
  function explain(e) {
    if (e instanceof KwOther) return `Esa centralita ${e.message}.`;
    if (e instanceof KwTimeout) return 'La centralita no contesta. Mira que el contacto esté puesto y que el cable esté bien metido.';
    if (e instanceof KwBaud) return 'La centralita contesta, pero no se entiende. Prueba otra vez.';
    if (e instanceof KwRefused) return 'La centralita no lo permite.';
    return e.message;
  }
  const fault = (x) => faultInfo(x, describeDtc);
  const faultHtml = (x, isNew) => {
    const f = fault(x);
    return `<div class="dtc"><b>${f.num}</b><div>${esc(f.text)}<br><span class="small muted">${[f.p, f.estado].filter(Boolean).map(esc).join(' · ')}</span> ${x.intermitente ? '<span class="tag">Intermitente</span>' : ''}${isNew ? ' <span class="tag nuevo">Nueva</span>' : ''}</div></div>`;
  };

  async function closeSes() { const s = ses; ses = null; stopVal(); if (s) { s.onLost = null; await s.close(); } }
  // Una sola tarea a la vez sobre el cable
  async function job(fn, onErr = (e) => toast(explain(e), 6000)) {
    if (!line) { toast('Primero conecta el cable'); showTab('vconectar'); return undefined; }
    if (busy) { toast('Espera, hay una operación en marcha'); return undefined; }
    busy = true;
    try { return await fn(); }
    catch (e) { log('✘ ' + e.message); onErr(e); if (line?.lost) disconnect(); return undefined; }
    finally { busy = false; est(''); }
  }
  async function openMod(addr, quick) {
    if (ses && !ses.closed && ses.addr === addr) return ses;
    await closeSes();
    const s = await openSession(line, addr, log, quick);
    ses = s;
    s.onLost = () => { if (ses === s) { ses = null; stopVal(); toast('Se ha cortado la conexión con la centralita'); renderMod(); } };
    return s;
  }

  // ---------- conexión ----------
  function connected(l, isDemo, warn) {
    line = l; demo = isDemo; scan = {}; $('#kw-out').innerHTML = ''; $('#kw-inf').classList.add('hidden');
    ui.onState(true, isDemo ? 'Demo Ibiza' : 'Cable listo');
    $('#kw-aviso').innerHTML = warn ? `<div class="verdict">${warn}</div>` : '';
    renderFns();
    if (!warn) showTab('vmodulos');
  }
  $('#kw-usb').addEventListener('click', async () => {
    if (busy) return;
    try {
      const l = await cableClass().pick();
      await ui.release(); await disconnect();
      busy = true; toast('Comprobando el cable…');
      const ok = await testCable(l);
      busy = false;
      connected(l, false, ok ? '' : 'El cable se abre, pero no devuelve lo que se le envía. Enchúfalo al coche y pon el contacto. Si ya lo está, puede ser un cable que solo funciona con su programa.');
    } catch (e) {
      log('✘ ' + e.message);
      $('#kw-aviso').innerHTML = `<div class="verdict">${e.name === 'NotFoundError' ? 'No elegiste ningún cable. Si la lista salía vacía, mira el apartado «Si el cable no conecta».' : 'No se pudo abrir el cable: ' + esc(e.message) + '. Desenchúfalo y vuelve a enchufarlo.'}</div>`;
    } finally { busy = false; }
  });
  $('#kw-demo').addEventListener('click', async () => { if (busy) return; await ui.release(); await disconnect(); connected(new SimLine(), true, ''); });
  async function disconnect() {
    if (!line) return;
    stop = true; await closeSes().catch(() => {});
    const l = line; line = null; scan = {};
    await l.close().catch(() => {});
    ui.onState(false); renderFns(); ui.vista();
    $('#mod').innerHTML = '<p class="muted">Sin conexión.</p>';
  }

  // ---------- escaneo ----------
  const prevReport = () => store.get('kwInformes', []).find((r) => !r.demo === !demo);
  function renderScan(prev) {
    const list = KW_MODULES.filter((m) => scan[m.addr]), ok = list.filter((m) => !scan[m.addr].error);
    const total = ok.reduce((n, m) => n + scan[m.addr].dtcs.length, 0);
    $('#kw-out').innerHTML = (ok.length ? `<div class="verdict">${ok.length} centralita(s) · <b class="${total ? 'bad' : 'ok'}">${total ? total + ' avería(s)' : 'sin averías ✔'}</b></div>` : '') +
      ok.map((m) => {
        const r = scan[m.addr], old = prev?.mods[m.addr];
        return `<button class="mod" data-abrir="${m.addr}"><span class="dir">${m.addr}</span><span class="txt"><b>${m.name}</b><small>${esc(r.ref)}</small></span><span class="num ${r.dtcs.length ? 'mal' : ''}">${r.dtcs.length || '✔'}</span></button>` +
          r.dtcs.map((x) => faultHtml(x, old && !old.dtcs.some((o) => o.code === x.code))).join('') +
          (old || { dtcs: [] }).dtcs.filter((o) => !r.dtcs.some((x) => x.code === o.code)).map((o) => `<p class="small ok">✔ Ya no está: ${fault(o).num} · ${esc(fault(o).text)}</p>`).join('');
      }).join('') +
      (list.length > ok.length ? `<p class="small muted">No responden: ${list.filter((m) => scan[m.addr].error).map((m) => m.addr + ' ' + m.name).join(', ')}. Es normal si tu coche no las lleva.</p>` : '');
  }
  $('#kw-out').addEventListener('click', (e) => { const b = e.target.closest('[data-abrir]'); if (b) enter(b.dataset.abrir); });
  $('#kw-stop').addEventListener('click', () => { stop = true; est('Parando…'); });
  $('#kw-scan').addEventListener('click', () => job(async () => {
    const prev = prevReport(); scan = {}; stop = false;
    $('#kw-scan').disabled = true; $('#kw-stop').classList.remove('hidden');
    const read = async (m, quick) => {
      try { const s = await openMod(m.addr, quick); scan[m.addr] = { ref: s.ref, coding: s.coding, wsc: s.wsc, proto: s.proto, dtcs: await s.faults() }; }
      catch (e) { if (line.lost) throw e; scan[m.addr] = { error: e instanceof KwTimeout ? 'no responde' : explain(e) }; }
      finally { await closeSes(); }
    };
    try {
      for (const [i, m] of KW_MODULES.entries()) {
        if (stop) break;
        est(`Leyendo ${m.addr} · ${m.name}…`, (i / KW_MODULES.length) * 90);
        await read(m, true); renderScan(prev);
      }
      // Las que lleva cualquier coche se intentan otra vez si no contestaron
      for (const m of KW_MODULES.filter((x) => ['01', '17', '46'].includes(x.addr) && scan[x.addr]?.error)) {
        if (stop) break;
        est(`Reintentando ${m.addr} · ${m.name}…`, 95); await read(m, false); renderScan(prev);
      }
    } finally { $('#kw-scan').disabled = false; $('#kw-stop').classList.add('hidden'); }
    const mods = Object.fromEntries(Object.entries(scan).filter(([, r]) => !r.error));
    if (Object.keys(mods).length && !stop) {
      const rep = { fecha: new Date().toISOString(), demo, mods };
      store.set('kwInformes', [rep, ...store.get('kwInformes', [])].slice(0, 20));
      lastText = reportText(rep); $('#kw-inf').classList.remove('hidden'); renderSaved();
    } else if (!Object.keys(mods).length) $('#kw-out').innerHTML = '<div class="verdict">Ninguna centralita ha contestado. Mira que el contacto esté puesto, el cable bien metido y que sea un VAG de los antiguos.</div>';
    renderFns();
  }));

  function reportText(r) {
    return ['INFORME DE DIAGNOSIS — MotoDiag', new Date(r.fecha).toLocaleString('es-ES') + (r.demo ? ' (DEMO)' : ''), '',
      ...Object.entries(r.mods).flatMap(([a, m]) => [`${a} · ${kwModule(a).name}`, `  Pieza: ${m.ref}`, m.coding !== null ? `  Codificación: ${String(m.coding).padStart(5, '0')}   Taller: ${String(m.wsc).padStart(5, '0')}` : null,
        ...(m.dtcs.length ? m.dtcs.map((x) => { const f = fault(x); return `  ✘ ${f.num}${f.p ? ' / ' + f.p : ''} - ${f.text}${f.estado ? ' (' + f.estado + ')' : ''}${x.intermitente ? ' - intermitente' : ''}`; }) : ['  ✔ Sin averías']), ''])].filter((x) => x !== null).join('\n');
  }
  async function share(text) {
    if (navigator.share) { try { await navigator.share({ title: 'Informe de diagnosis', text }); } catch {} } else { await navigator.clipboard?.writeText(text); toast('Informe copiado'); }
  }
  $('#kw-inf-comp').addEventListener('click', () => share(lastText));
  $('#kw-inf-desc').addEventListener('click', () => download(`diagnosis-${new Date().toISOString().slice(0, 10)}.txt`, lastText));

  // ---------- centralita abierta ----------
  let mod = null, page = 'averias';
  const PAGES = [['averias', 'Averías', 'faults'], ['valores', 'Valores', 'groups'], ['actuadores', 'Actuadores', 'actuators'], ['ajuste', 'Ajuste básico', 'basic'], ['adaptacion', 'Adaptación', 'adapt'], ['codificacion', 'Codificación', 'coding'], ['acceso', 'Acceso', 'login']];
  async function enter(addr, pg = 'averias') {
    mod = { addr, ...kwModule(addr) }; page = pg; act = [];
    showTab('vmodulo');
    $('#mod').innerHTML = `<h1>${mod.addr} · ${mod.name}</h1><p class="muted">Conectando… puede tardar unos segundos.</p>`;
    await job(async () => { const s = await openMod(addr); mod.ref = s.ref; }, (e) => { $('#mod').innerHTML = `<h1>${mod.addr} · ${mod.name}</h1><div class="verdict">${esc(explain(e))}</div><button data-re>Reintentar</button>`; });
    if (ses?.addr === addr) renderMod();
  }
  const can = (k) => ses?.can[k] && !(NO_ESCRIBIR[mod.addr] && !['faults', 'groups'].includes(k));
  function renderMod() {
    if (!mod) return;
    const head = `<h1>${mod.addr} · ${mod.name}</h1>`;
    if (!ses || ses.addr !== mod.addr) { $('#mod').innerHTML = head + '<p class="muted">La conexión con esta centralita está cerrada.</p><button class="primary" data-re>Volver a conectar</button>'; return; }
    const pages = PAGES.filter(([, , k]) => can(k));
    if (!pages.some(([p]) => p === page)) page = 'averias';
    $('#mod').innerHTML = `${head}<p class="small muted" style="margin:0">${esc(ses.ref || 'Sin referencia')}<br>${ses.coding !== null ? 'Codificación ' + String(ses.coding).padStart(5, '0') + ' · ' : ''}${ses.proto}</p>
      ${NO_ESCRIBIR[mod.addr] ? `<p class="aviso small">${NO_ESCRIBIR[mod.addr]}</p>` : SEGURIDAD.includes(mod.addr) ? '<p class="aviso small">Centralita de seguridad (frenos o dirección). Cambia solo lo que sepas seguro y nunca en marcha.</p>' : ''}
      <div class="chips">${pages.map(([p, n]) => `<button data-pg="${p}" class="${p === page ? 'on' : ''}">${n}</button>`).join('')}</div><div id="pg"></div>`;
    ({ averias: pgFaults, valores: pgValues, actuadores: pgActs, ajuste: pgBasic, adaptacion: pgAdapt, codificacion: pgCoding, acceso: pgLogin })[page]();
  }
  $('#mod').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.pg) { if (busy) return toast('Espera a que termine'); stopVal(); page = b.dataset.pg; renderMod(); }
    if ('re' in b.dataset) enter(mod.addr, page);
  });
  const pg = (h) => { $('#pg').innerHTML = h; };
  const on = (sel, fn) => $(sel)?.addEventListener('click', fn);

  async function pgFaults() {
    pg('<p class="muted small">Leyendo averías…</p>');
    await job(async () => {
      const f = await ses.faults();
      if (page !== 'averias') return;
      pg((f.map((x) => faultHtml(x)).join('') || '<div class="card ok">✔ Sin averías</div>') + `<div class="row wrap"><button id="f-leer">Leer otra vez</button>${f.length ? '<button id="f-borrar" class="danger">Borrar averías</button>' : ''}</div>`);
      on('#f-leer', pgFaults);
      on('#f-borrar', async () => {
        if (!await ask({ title: '¿Borrar las averías?', html: '<p>Contacto puesto y motor parado. Si el fallo sigue, volverá a salir. Apunta antes los códigos.</p>', ok: 'Borrar', danger: true })) return;
        const l = await job(() => ses.faults(true).then(() => ses.faults()));
        if (l) { toast(l.length ? 'Alguna avería sigue activa' : 'Averías borradas ✔'); pgFaults(); }
      });
    }, (e) => $('#pg') && pg(`<div class="verdict">${esc(explain(e))}</div>`));
  }

  // ---------- valores en vivo ----------
  let val = null; // { groups, on, hist, rec, min, max, sel }
  function stopVal() { if (val) { val.on = false; val.rec = false; } }
  const gname = (g, i) => (mod.addr === '01' && isTdi(ses?.ref) && TDI_GROUPS[g] ? TDI_GROUPS[g][i] : i ? 'Campo ' + i : '');
  function pgValues() {
    const tdi = mod.addr === '01' && isTdi(ses.ref), key = 'kwGr_' + mod.addr;
    const presets = mod.addr === '01' ? (tdi ? TDI_PRESETS : GAS_PRESETS) : [];
    const groups = store.get(key, tdi ? [1, 3, 11] : [1]);
    val = { groups, on: false, hist: {}, rows: [], rec: val?.rec && false, mm: {}, sel: null };
    const me = val;
    pg(`${presets.length ? `<div class="chips">${presets.map(([n], i) => `<button data-pre="${i}">${n}</button>`).join('')}</div>` : ''}
      <div class="row"><input id="v-gr" inputmode="numeric" aria-label="Bloques" value="${groups.join(', ')}" placeholder="Bloques, p. ej. 1, 3, 11"><button id="v-go" class="primary">Ver</button></div>
      <p class="small muted">Hasta 3 bloques a la vez, del 1 al 255. Toca un valor para verlo en la gráfica.</p>
      <div id="v-out"></div><canvas id="v-graf" height="140" class="hidden"></canvas>
      <div class="row wrap"><button id="v-rec">● Grabar</button><button id="v-csv" disabled>Descargar CSV</button><button id="v-parar">⏸ Pausa</button></div>`);
    const set = (g) => { me.on = false; store.set(key, g); setTimeout(() => { if (page === 'valores') pgValues(); }, 60); };
    on('#v-go', () => { const g = [...new Set($('#v-gr').value.split(/[^0-9]+/).map(Number).filter((n) => n > 0 && n < 256))].slice(0, 3); if (g.length) set(g); else toast('Escribe un número de bloque'); });
    $$('[data-pre]').forEach((b) => b.addEventListener('click', () => set(presets[b.dataset.pre][1])));
    on('#v-parar', () => { me.on = !me.on; $('#v-parar').textContent = me.on ? '⏸ Pausa' : '▶ Seguir'; if (me.on) loop(me); });
    on('#v-rec', () => { me.rec = !me.rec; if (me.rec) { me.rows = []; me.t0 = Date.now(); } $('#v-rec').textContent = me.rec ? '■ Parar grabación' : '● Grabar'; $('#v-csv').disabled = me.rec || !me.rows.length; });
    on('#v-csv', () => {
      const ks = [...new Set(me.rows.flatMap((r) => Object.keys(r.v)))].sort((a, b) => parseFloat(a) - parseFloat(b));
      download(`valores-${mod.addr}-${new Date().toISOString().slice(0, 16).replace(/:/g, '')}.csv`, '\ufeff' + [['segundos', ...ks.map((k) => { const [g, i] = k.split('.'); return `${g}.${i} ${gname(g, i)}`; })].join(';'), ...me.rows.map((r) => [r.t.toFixed(2), ...ks.map((k) => r.v[k] ?? '')].join(';').replace(/\./g, ','))].join('\n'), 'text/csv');
    });
    me.on = true; me.fresh = true; loop(me);
  }
  async function loop(me) {
    if (me.running) return; me.running = true;
    while (me.on && ses && page === 'valores' && val === me) {
      const s = ses;
      if (busy) { await sleep(100); continue; }
      const row = { t: (Date.now() - (me.t0 || 0)) / 1000, v: {} }, data = [];
      try { s.fast = true; for (const g of me.groups) data.push([g, await s.group(g)]); }
      catch (e) { if (ses === s) toast(explain(e)); break; }
      if (!me.on || val !== me || !$('#v-out')) break;
      const cells = data.map(([g, c]) => [g, c && c.map((x) => decodeCell(x.f, x.a, x.b, x.table))]);
      if (me.fresh) {
        me.fresh = false;
        $('#v-out').innerHTML = cells.map(([g, c]) => `<div class="card grupo"><div class="kv"><b>Bloque ${String(g).padStart(3, '0')}</b><span class="small muted">${esc(gname(g, 0))}</span></div>${c === null ? '<p class="small muted">Esta centralita no tiene este bloque.</p>' : !c.length ? '<p class="small muted">Bloque vacío.</p>' : `<div class="celdas">${c.map((_, i) => `<button class="celda" id="c${g}-${i + 1}" data-c="${g}.${i + 1}"><div class="n">${esc(gname(g, i + 1))}</div><span class="v">—</span> <span class="u"></span><div class="mm"></div></button>`).join('')}</div>`}</div>`).join('');
        $$('[data-c]').forEach((b) => b.addEventListener('click', () => { me.sel = me.sel === b.dataset.c ? null : b.dataset.c; $$('[data-c]').forEach((x) => x.classList.toggle('on', x.dataset.c === me.sel)); $('#v-graf').classList.toggle('hidden', !me.sel); draw(me); }));
      }
      for (const [g, c] of cells) (c || []).forEach((d, i) => {
        const k = `${g}.${i + 1}`, el = $(`#c${g}-${i + 1}`); if (!el) return;
        el.querySelector('.v').textContent = d.t; el.querySelector('.u').textContent = d.u;
        row.v[k] = d.v === null ? d.t : +d.v.toFixed(3);
        if (d.v !== null) {
          const m = (me.mm[k] ||= [d.v, d.v]); m[0] = Math.min(m[0], d.v); m[1] = Math.max(m[1], d.v);
          el.querySelector('.mm').textContent = `mín ${+m[0].toFixed(1)} · máx ${+m[1].toFixed(1)}`;
          const h = (me.hist[k] ||= []); h.push(d.v); if (h.length > 200) h.shift();
        }
      });
      if (me.rec) me.rows.push(row);
      draw(me); await sleep(20);
    }
    me.running = false;
    if (ses) ses.fast = false;
  }
  function draw(me) {
    const c = $('#v-graf'), d = me.hist[me.sel]; if (!c || !me.sel || !d || d.length < 2) return;
    const R = devicePixelRatio || 1, W = (c.width = c.clientWidth * R), H = (c.height = 140 * R), x = c.getContext('2d'), p = 16 * R;
    let lo = Math.min(...d), hi = Math.max(...d); if (hi - lo < 1e-6) { hi += 1; lo -= 1; }
    const css = getComputedStyle(document.body);
    x.fillStyle = css.getPropertyValue('--muted'); x.font = `${11 * R}px system-ui`; x.fillText(hi.toFixed(1), 2, p - 4); x.fillText(lo.toFixed(1), 2, H - 3);
    x.strokeStyle = css.getPropertyValue('--accent'); x.lineWidth = 2 * R; x.beginPath();
    d.forEach((v, i) => x.lineTo((i / (d.length - 1)) * W, H - p - ((v - lo) / (hi - lo)) * (H - 2 * p))); x.stroke();
  }

  // ---------- actuadores ----------
  let act = [];
  function pgActs() {
    pg(`<p class="small muted">La centralita mueve sus elementos de uno en uno, en el orden que ella decide. Mira y escucha si cada uno responde.</p><p class="aviso small">Coche parado, freno de mano puesto y manos lejos del ventilador, las correas y las ventanillas.</p>
      <button id="a-sig" class="primary">${act.length ? 'Siguiente' : 'Empezar'}</button><div id="a-out">${acts()}</div>`);
    on('#a-sig', () => job(async () => {
      if (act.at(-1) === null) act = [];
      act.push(await ses.actuator());
      $('#a-out').innerHTML = acts(); $('#a-sig').textContent = act.at(-1) === null ? 'Repetir' : 'Siguiente';
    }, (e) => pg(`<div class="verdict">${e instanceof KwRefused ? 'No deja hacer la prueba ahora. Hazla con el motor parado; en algunas, hay que quitar y poner el contacto entre una prueba y otra.' : esc(explain(e))}</div>`)));
  }
  const acts = () => act.map((id, i) => (id === null ? '<div class="card ok">✔ Prueba terminada</div>' : `<div class="card ${i === act.length - 1 ? 'grande' : 'small muted'}">${i === act.length - 1 ? '▶ ' : ''}${esc(actuatorName(id))}</div>`)).reverse().join('');

  // ---------- ajuste básico ----------
  function pgBasic() {
    pg(`<p class="small muted">Pone la centralita a reajustar algo por su cuenta. El número de bloque lo dice la guía de cada trabajo.</p>
      ${mod.addr === '01' && !isTdi(ses.ref) ? '<p class="small">En gasolina, para la mariposa se suele usar el <b>060</b> (mariposa electrónica) o el <b>098</b> (de cable), con el motor parado.</p>' : ''}
      <div class="row"><input id="b-gr" inputmode="numeric" aria-label="Bloque" placeholder="Bloque, p. ej. 60"><button id="b-go" class="primary">Empezar</button></div><div id="b-out"></div>`);
    let run = false;
    on('#b-go', async () => {
      if (run) { run = false; return; }
      const n = +$('#b-gr').value; if (!(n > 0 && n < 256)) return toast('Escribe un número del 1 al 255');
      if (!await ask({ title: `¿Empezar el ajuste ${String(n).padStart(3, '0')}?`, html: `<p>${mod.addr} · ${mod.name}. Hazlo solo si sabes para qué es ese bloque en tu coche.</p>`, ok: 'Empezar' })) return;
      await job(async () => {
        run = true; $('#b-go').textContent = 'Parar';
        while (run && page === 'ajuste' && ses) {
          const c = await ses.group(n, true);
          if (!$('#b-out')) break;
          if (!c) { $('#b-out').innerHTML = '<div class="verdict">La centralita no admite ese ajuste.</div>'; break; }
          $('#b-out').innerHTML = `<div class="card celdas">${c.map((x) => { const d = decodeCell(x.f, x.a, x.b, x.table); return `<div class="celda"><span class="v">${esc(d.t)}</span> <span class="u">${esc(d.u)}</span></div>`; }).join('')}</div>`;
          await sleep(100);
        }
      });
      run = false; if ($('#b-go')) $('#b-go').textContent = 'Empezar';
    });
  }

  // ---------- escritura segura ----------
  function backup(tipo, canal, valor) {
    store.set('kwBackups', [{ fecha: new Date().toISOString(), tipo, addr: ses.addr, ref: ses.ref, canal, valor, demo }, ...store.get('kwBackups', [])].slice(0, 200)); renderSaved();
  }
  // Prueba el valor, guarda copia del anterior, lo graba y lo vuelve a leer
  async function writeAdapt(ch, v, old) {
    if (ses.addr === '17' && ch === 9) throw new Error(KM_AVISO);
    if (NO_ESCRIBIR[ses.addr]) throw new Error(NO_ESCRIBIR[ses.addr]);
    if (old === undefined) old = await ses.adaptRead(ch);
    if (old === null) throw new Error('La centralita no tiene ese canal');
    if (await ses.adaptTest(ch, v) !== v) return false;
    backup('canal', ch, old);
    if (await ses.adaptSave(ch, v) !== v) return false;
    return await ses.adaptRead(ch) === v;
  }

  function pgAdapt() {
    const notes = CHANNEL_NOTES[+mod.addr] || {};
    pg(`<p class="small muted">Lee un canal, cambia el valor, y la app lo prueba, guarda copia y comprueba que ha quedado.</p>
      <div class="row"><input id="ad-ch" inputmode="numeric" aria-label="Canal" placeholder="Canal, de 0 a 99"><button id="ad-leer" class="primary">Leer</button></div><div id="ad-out"></div>
      ${Object.keys(notes).length ? `<details class="card"><summary>Canales conocidos</summary><p class="small muted">Orientativos: pueden cambiar según la pieza.</p>${Object.entries(notes).map(([c, n]) => `<div class="kv small"><span>${n}</span><button data-ch="${c}">${String(c).padStart(2, '0')}</button></div>`).join('')}</details>` : ''}
      <button id="ad-mapa">Leer todos los canales</button><div id="ad-mapa-out"></div>`);
    const leer = (ch) => job(async () => {
      if (!Number.isInteger(ch) || ch < 0 || ch > 255) return toast('Escribe un número de canal');
      const v = await ses.adaptRead(ch), box = $('#ad-out');
      if (v === null) { box.innerHTML = `<div class="verdict">No existe el canal ${ch}, o pide acceso antes.</div>`; return undefined; }
      const km = mod.addr === '17' && ch === 9, borra = mod.addr === '46' && [0, 1, 21].includes(ch);
      box.innerHTML = `<div class="card"><div class="kv"><span>Canal ${String(ch).padStart(2, '0')}<br><span class="small muted">${notes[ch] || ''}</span></span><b class="grande">${v}</b></div>
        ${km ? `<p class="small">${KM_AVISO}</p>` : borra ? '<p class="small">Este canal borra o empareja mandos. Hazlo desde «Funciones», que te guía.</p>' : `<div class="row"><input id="ad-v" inputmode="numeric" aria-label="Valor nuevo" placeholder="Valor nuevo"><button id="ad-g" class="primary">Guardar</button></div>`}</div>`;
      on('#ad-g', async () => {
        const n = Number($('#ad-v').value.trim() || NaN);
        if (!Number.isInteger(n) || n < 0 || n > 65535) return toast('El valor va de 0 a 65535');
        if (!await ask({ title: `¿Cambiar el canal ${ch}?`, html: `<p>${mod.addr} · ${mod.name}</p><div class="kv"><span>Ahora</span><b>${v}</b></div><div class="kv"><span>Nuevo</span><b>${n}</b></div><p class="small muted">Se guarda copia para poder volver atrás.</p>`, ok: 'Guardar' })) return;
        const ok = await job(() => writeAdapt(ch, n, v));
        if (ok !== undefined) { toast(ok ? 'Guardado ✔' : 'La centralita no aceptó el valor'); leer(ch); }
      });
      return undefined;
    });
    on('#ad-leer', () => leer($('#ad-ch').value.trim() === '' ? NaN : +$('#ad-ch').value));
    $$('[data-ch]').forEach((b) => b.addEventListener('click', () => { $('#ad-ch').value = b.dataset.ch; leer(+b.dataset.ch); window.scrollTo({ top: 0 }); }));
    on('#ad-mapa', () => job(async () => {
      const r = [];
      for (let c = 0; c < 100 && page === 'adaptacion' && ses; c++) {
        $('#ad-mapa').textContent = `Leyendo ${c}/99…`;
        const v = await ses.adaptRead(c); if (v !== null) r.push([c, v]);
      }
      if (!$('#ad-mapa')) return;
      $('#ad-mapa').textContent = 'Leer todos los canales';
      $('#ad-mapa-out').innerHTML = `<div class="card">${r.map(([c, v]) => `<div class="kv small"><span>${String(c).padStart(2, '0')} ${notes[c] || ''}</span><b>${v}</b></div>`).join('') || 'Sin canales.'}</div><button id="ad-csv">Descargar lista</button>`;
      on('#ad-csv', () => download(`canales-${mod.addr}.csv`, '\ufeffcanal;valor;nota\n' + r.map(([c, v]) => `${c};${v};${notes[c] || ''}`).join('\n'), 'text/csv'));
    }));
  }

  function pgCoding() {
    const c = ses.coding, exp = mod.addr === '46' && isComfort6Q(ses.ref) ? comfortCoding(c) : null;
    pg(`<div class="card"><div class="kv"><span>Codificación actual${exp ? `<br><span class="small muted">${exp}</span>` : ''}</span><b class="grande">${String(c ?? 0).padStart(5, '0')}</b></div>
      ${exp ? '<p class="small muted">Se calcula sumando: 16, 64 o 256 (sin, 2 o 4 elevalunas), +1 si el mando abre todas las puertas y +2 si es de 5 puertas.</p>' : ''}
      <div class="row"><input id="co-v" inputmode="numeric" aria-label="Codificación nueva" placeholder="Nueva, 5 cifras"><button id="co-g" class="primary">Guardar</button></div></div>
      <p class="aviso small">Una codificación equivocada puede dejar funciones sin ir hasta que la corrijas. Apunta la actual.</p>`);
    on('#co-g', async () => {
      const n = Number($('#co-v').value.trim() || NaN), old = ses.coding;
      if (!Number.isInteger(n) || n < 0 || n > 32767) return toast('Va de 0 a 32767');
      if (!await ask({ title: '¿Cambiar la codificación?', html: `<p>${mod.addr} · ${mod.name}</p><div class="kv"><span>Ahora</span><b>${String(old).padStart(5, '0')}</b></div><div class="kv"><span>Nueva</span><b>${String(n).padStart(5, '0')}</b></div><p class="small muted">Se guarda copia para poder volver atrás.</p>`, ok: 'Guardar', danger: true })) return;
      const r = await job(async () => { backup('codificacion', null, old); return ses.code(n); });
      if (r !== undefined) { toast(r === n ? 'Codificación guardada ✔' : 'La centralita no la aceptó'); renderMod(); }
    });
  }
  function pgLogin() {
    pg(`<p class="small muted">Algunas centralitas piden un código de 5 cifras antes de dejar cambiar cosas. Viene en la guía de cada trabajo. Si fallas varias veces, se bloquean un rato.</p>
      <div class="row"><input id="lo-v" inputmode="numeric" aria-label="Código" placeholder="Código, 5 cifras"><button id="lo-g" class="primary">Entrar</button></div><div id="lo-out"></div>`);
    on('#lo-g', () => job(async () => {
      const n = Number($('#lo-v').value.trim() || NaN); if (!Number.isInteger(n) || n < 0 || n > 65535) return toast('Código no válido');
      $('#lo-out').innerHTML = await ses.login(n) ? '<div class="verdict ok">✔ Acceso concedido. Dura hasta que salgas de esta centralita.</div>' : '<div class="verdict">Código rechazado.</div>'; return undefined;
    }));
  }

  // ---------- funciones guiadas ----------
  const FNS = [
    ['serv', '🔧', 'Quitar aviso de revisión', 'Marca la revisión como hecha en el cuadro', fnService],
    ['mandos', '🔑', 'Emparejar los mandos', 'Para que la llave vuelva a abrir y cerrar', fnKeys],
    ['confort', '🚪', 'Opciones del cierre', 'Cierre en marcha, intermitentes, pitidos…', fnComfort],
    ['tdi', '🩺', 'Chequeo TDI', 'Inyectores, turbo, caudalímetro y calado al ralentí', fnTdi],
    ['cuadro', '⏱️', 'Prueba del cuadro', 'Mueve agujas y enciende testigos', () => enter('17', 'actuadores')],
    ['consumo', '⛽', 'Corregir el consumo', 'Si el ordenador marca de más o de menos', fnCons],
    ['idioma', '🌍', 'Idioma del cuadro', 'Solo en pantallas con textos', fnLang],
  ];
  function fnView(f) { // una función a la vista, o la lista
    $('#fn-t').textContent = f ? f[2] : 'Funciones';
    $('#fn-lista').classList.toggle('hidden', !!f); $('#fn-intro').classList.toggle('hidden', !!f); $('#fn-volver').classList.toggle('hidden', !f);
    window.scrollTo(0, 0);
  }
  $('#fn-volver').addEventListener('click', () => { if (busy) return toast('Espera a que termine'); fo(''); return fnView(null); });
  function renderFns() {
    fnView(null); $('#fn-out').innerHTML = '';
    $('#fn-lista').innerHTML = (line ? '' : '<div class="card vacio"><p>Estas funciones son para coches antiguos con cable. En los modernos, usa la codificación desde Centralitas.</p><button class="primary" data-ir="vconectar">Conectar</button></div>') +
      FNS.map(([id, i, n, d]) => `<button class="fila" data-fn="${id}" ${line ? '' : 'disabled'}><span class="ico">${i}</span><span><b>${n}</b><small>${d}</small></span></button>`).join('');
  }
  const fo = (h) => { $('#fn-out').innerHTML = h; };
  $('#fn-lista').addEventListener('click', (e) => {
    const b = e.target.closest('[data-fn]'); if (!b || busy) return;
    const f = FNS.find((x) => x[0] === b.dataset.fn);
    if (f[0] === 'cuadro') return void f[4]();
    fnView(f); fo('<p class="muted">Conectando con la centralita…</p>');
    fail(f[4]);
  });
  const fail = async (fn) => { await job(fn, (e) => fo(`<div class="verdict">${esc(explain(e))}</div>`)); if (!busy) await closeSes().catch(() => {}); };
  const say = (h, cls = '') => { fo(`<div class="verdict ${cls}">${h}</div>`); };

  const cancel = () => { fo(''); fnView(null); };

  async function fnService() {
    await openMod('17');
    const v = await ses.adaptRead(2);
    if (v === null) return say('Tu cuadro no admite este ajuste por cable. No se ha cambiado nada. Prueba con los botones del cuadro.');
    if (v === 0) return say('El cuadro dice que la revisión ya está hecha. No se ha cambiado nada. Si el aviso sigue, quita y pon el contacto.', 'ok');
    if (v !== 1) return say(`El cuadro da un valor que no esperaba (${v}). Por seguridad no se ha cambiado nada.`);
    if (!await ask({ title: '¿Marcar la revisión como hecha?', html: '<p>Hazlo solo si el aceite y la revisión están al día. El cuadro volverá a contar desde cero.</p>', ok: 'Sí, está hecha' })) return cancel();
    if (ses?.addr !== '17') await openMod('17');
    return await writeAdapt(2, 0, v) ? say('✔ Hecho. Quita y pon el contacto para comprobarlo.', 'ok') : say('El cuadro no aceptó el cambio. Todo sigue igual.');
  }

  async function fnKeys() {
    await openMod('46');
    let ch = null, v = null;
    for (const c of [1, 21]) { v = await ses.adaptRead(c); if (v !== null) { ch = c; break; } }
    if (ch === null || v > 8) return say('Esta centralita de confort no deja emparejar mandos por los canales habituales. No se ha cambiado nada. Prueba el método de la llave en la puerta.');
    const ok = await ask({ title: 'Emparejar los mandos', html: `<p>La centralita indica <b>${v}</b>. Ten <b>todos</b> los mandos a mano: el que no pulses puede dejar de funcionar.</p><label>¿Cuántos mandos vas a emparejar?<select id="k-n"><option>1</option><option>2</option><option>3</option><option>4</option></select></label><p class="small muted">Tras aceptar tendrás 15 segundos para mantener pulsado ABRIR un segundo en cada mando. No toca el inmovilizador.</p>`, ok: 'Empezar' });
    if (!ok) return cancel();
    const n = +$('#k-n').value;
    if (ses?.addr !== '46') await openMod('46');
    if (await ses.adaptTest(ch, n) !== n || await ses.adaptSave(ch, n) !== n) return say('La centralita no aceptó el emparejado.');
    const end = Date.now() + 15000;
    fo('<div class="verdict"><p class="grande" style="margin:0">¡AHORA! Mantén pulsado ABRIR 1 segundo en cada mando</p>Quedan <b id="k-c">15</b> s</div>');
    while (Date.now() < end) { if ($('#k-c')) $('#k-c').textContent = Math.ceil((end - Date.now()) / 1000); await sleep(200); }
    return say('Tiempo terminado. Quita el contacto, saca la llave, cierra las puertas y prueba cada mando.<br>Si no va, cambia la pila y repite.');
  }

  async function fnComfort() {
    await openMod('46');
    if (!isComfort6Q(ses.ref)) return say(`Solo conozco las opciones de la centralita 6Q0 959 433 (Ibiza 6L, Polo 9N, Fabia 1), y la tuya es <b>${esc(ses.ref)}</b>. No se ha cambiado nada. Puedes leer sus canales en Centralitas → 46 → Adaptación.`);
    const st = [];
    for (const [ch, n, d] of COMFORT_OPTS) { const v = await ses.adaptRead(ch); if (v === 0 || v === 1) st.push({ ch, n, d, v }); }
    if (!st.length) return say('Esta centralita no ofrece ninguna de estas opciones.');
    fo(`<div class="card"><h2>Opciones del cierre</h2>${st.map((o) => `<label class="inter"><span>${o.n}${o.d ? `<br><span class="small muted">${o.d}</span>` : ''}</span><input type="checkbox" data-op="${o.ch}" ${o.v ? 'checked' : ''}></label>`).join('')}<div class="row"><button id="co-ok" class="primary">Guardar cambios</button></div></div>`);
    on('#co-ok', () => {
      const ch = st.filter((o) => $(`[data-op="${o.ch}"]`).checked !== !!o.v).map((o) => ({ ...o, n2: o.v ? 0 : 1 }));
      if (!ch.length) return toast('No has cambiado nada');
      fail(async () => {
        await openMod('46'); const bad = [];
        for (const o of ch) if (!await writeAdapt(o.ch, o.n2, o.v)) bad.push(o.n);
        say(bad.length ? 'No aceptó: ' + bad.join(', ') : `✔ ${ch.length} cambio(s) guardado(s). Quita y pon el contacto y pruébalo.`, bad.length ? '' : 'ok');
      });
    });
    return undefined;
  }

  // Rangos orientativos al ralentí y en caliente, de guías públicas para TDI inyector-bomba
  async function fnTdi() {
    await openMod('01');
    if (!isTdi(ses.ref)) return say(`El motor no parece un TDI (${esc(ses.ref)}). Este chequeo es solo para diésel.`);
    if (!await ask({ title: 'Chequeo TDI', html: '<p>Arranca el motor y déjalo al ralentí, mejor caliente (más de 80 °C), con el aire y las luces apagados. No toques el acelerador.</p><p class="small muted">Tarda unos 20 segundos. En un sitio ventilado.</p>', ok: 'Está al ralentí' })) return cancel();
    if (ses?.addr !== '01') await openMod('01');
    const acc = {};
    for (let i = 0; i < 6; i++) {
      fo(`<p class="muted">Midiendo ${i + 1} de 6…</p>`);
      for (const g of [1, 3, 4, 11, 13]) (await ses.group(g) || []).forEach((x, j) => { const d = decodeCell(x.f, x.a, x.b, x.table); if (d.v !== null) (acc[`${g}.${j + 1}`] ||= { u: d.u, l: [] }).l.push(d.v); });
    }
    const av = (k, u) => { const a = acc[k]; return a && (!u || a.u.startsWith(u)) ? a.l.reduce((x, y) => x + y, 0) / a.l.length : null; };
    const rows = [], add = (n, t, ok, tip) => rows.push([n, t, ok, tip]);
    const rpm = av('1.1', 'rpm'), tmp = av('1.4', '°C');
    if (!rpm || rpm < 400) return say('El motor está parado. Arráncalo y repite.');
    if (rpm > 1200) return say('El motor no está al ralentí. Suelta el acelerador y repite.');
    if (tmp !== null) add('Temperatura', tmp.toFixed(0) + ' °C', tmp >= 80, 'Motor frío: los demás valores pueden salir raros. Repite en caliente. Si nunca pasa de 80 °C, mira el termostato.');
    const cil = [1, 2, 3, 4].map((i) => av('13.' + i, 'mg'));
    if (cil.every((x) => x !== null)) { const w = Math.max(...cil.map(Math.abs)), i = cil.findIndex((x) => Math.abs(x) === w); add('Equilibrio de cilindros', cil.map((x) => x.toFixed(1)).join(' / ') + ' mg', w < 2, `El cilindro ${i + 1} se aparta del resto: inyector, compresión o árbol de levas gastado.`); }
    const as = av('3.2', 'mg'), aa = av('3.3', 'mg');
    if (as && aa) add('Aire pedido / medido', `${as.toFixed(0)} / ${aa.toFixed(0)} mg`, Math.abs(aa - as) / as < 0.2, aa < as ? 'Entra menos aire del pedido: EGR abierta, caudalímetro o filtro sucio.' : 'Entra más aire del pedido: EGR cerrada o anulada, o caudalímetro.');
    const bs = av('11.2', 'mbar'), ba = av('11.3', 'mbar');
    if (bs && ba) add('Presión del turbo', `${ba.toFixed(0)} mbar`, ba > 850 && ba < 1150, 'Al ralentí debería rondar la presión del aire (unos 1000 mbar): mira el sensor de presión.');
    const to = av('4.4', '°cig'); if (to !== null) add('Calado (torsión)', to.toFixed(2) + '°', Math.abs(to) <= 1.5, 'Fuera de ±1,5°: puede tocar ajustar el calado del árbol de levas.');
    const mal = rows.filter((r) => !r[2]);
    fo(`<div class="verdict ${mal.length ? '' : 'ok'}"><b>${mal.length ? mal.length + ' valor(es) a mirar' : 'Todo dentro de lo normal ✔'}</b></div><div class="card">${rows.map(([n, t, ok, tip]) => `<div class="kv"><span>${ok ? '✔' : '⚠️'} ${n}${ok ? '' : `<br><span class="small muted">${tip}</span>`}</span><b class="${ok ? 'ok' : 'warn'}">${t}</b></div>`).join('')}</div><p class="small muted">Rangos orientativos, pensados para TDI de inyector-bomba al ralentí. El turbo hay que verlo en marcha: graba el bloque 11 en Valores, con otra persona conduciendo.</p>`);
    return undefined;
  }

  async function fnCons() {
    await openMod('17');
    const v = await ses.adaptRead(3);
    if (v === null || v < 50 || v > 150) return say(`Tu cuadro no tiene este ajuste${v === null ? '' : ` (valor ${v})`}. No se ha cambiado nada.`);
    const ok = await ask({ title: 'Corregir el consumo', html: `<p>Corrección actual: <b>${v} %</b></p><label>Consumo real, medido llenando el depósito (l/100)<input id="cn-r" inputmode="decimal" placeholder="p. ej. 5,8"></label><label>Consumo que marca el cuadro (l/100)<input id="cn-m" inputmode="decimal" placeholder="p. ej. 5,2"></label>`, ok: 'Calcular' });
    if (!ok) return cancel();
    const num = (s) => parseFloat($(s).value.replace(',', '.')), r = num('#cn-r'), m = num('#cn-m');
    if (!(r > 0 && m > 0)) return say('Faltan los dos consumos.');
    const n = Math.min(125, Math.max(85, Math.round((v * r) / m / 5) * 5));
    if (n === v) return say('Con esos datos no hace falta cambiarlo.', 'ok');
    if (!await ask({ title: `¿Poner ${n} %?`, html: `<p>El ajuste va de 5 en 5, entre 85 y 125. Ahora está en ${v} %.</p>`, ok: 'Guardar' })) return cancel();
    if (ses?.addr !== '17') await openMod('17');
    return await writeAdapt(3, n, v) ? say(`✔ Corrección puesta a ${n} %.`, 'ok') : say('El cuadro no aceptó el cambio.');
  }
  async function fnLang() {
    await openMod('17');
    const v = await ses.adaptRead(4);
    if (v === null || v < 1 || v > 8) return say('Tu cuadro no tiene cambio de idioma, o no lleva pantalla de textos. No se ha cambiado nada.');
    if (!await ask({ title: 'Idioma del cuadro', html: `<select id="ln">${LANGS.map((l, i) => `<option value="${i + 1}" ${i + 1 === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`, ok: 'Guardar' })) return cancel();
    const n = +$('#ln').value; if (n === v) return cancel();
    if (ses?.addr !== '17') await openMod('17');
    return await writeAdapt(4, n, v) ? say('✔ Idioma cambiado. Quita y pon el contacto.', 'ok') : say('El cuadro no aceptó el cambio.');
  }

  // ---------- copias e informes ----------
  function renderSaved() {
    const inf = store.get('kwInformes', []), bk = store.get('kwBackups', []).filter((b) => b.addr);
    $('#kw-informes').innerHTML = inf.map((r, i) => `<div class="kv"><span>${new Date(r.fecha).toLocaleString('es-ES')}${r.demo ? ' · demo' : ''}<br><span class="small muted">${Object.keys(r.mods).length} centralitas, ${Object.values(r.mods).reduce((n, m) => n + m.dtcs.length, 0)} averías</span></span><button data-inf="${i}">Ver</button></div>`).join('') || '<p class="muted small">Se guardan solos al escanear.</p>';
    $('#kw-backups').innerHTML = bk.map((b, i) => `<div class="kv"><span>${b.addr} · ${esc(kwModule(b.addr)?.name || '')}${b.demo ? ' · demo' : ''}<br><span class="small muted">${new Date(b.fecha).toLocaleString('es-ES')} · ${b.tipo === 'canal' ? 'canal ' + b.canal : 'codificación'} = <b>${b.valor}</b></span></span><button data-bk="${i}">Restaurar</button></div>`).join('') || '<p class="muted small">Se guardan solas antes de cada cambio.</p>';
  }
  $('#kw-informes').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-inf]'); if (!b) return;
    const t = reportText(store.get('kwInformes', [])[b.dataset.inf]);
    if (await ask({ title: 'Informe', html: `<pre class="small" style="white-space:pre-wrap;max-height:50vh;overflow:auto">${esc(t)}</pre>`, ok: 'Compartir', cancel: 'Cerrar' })) share(t);
  });
  $('#kw-backups').addEventListener('click', async (e) => {
    const x = e.target.closest('[data-bk]'); if (!x) return;
    const b = store.get('kwBackups', []).filter((q) => q.addr)[x.dataset.bk];
    if (!line) return void toast('Primero conecta el cable');
    if (!!b.demo !== demo) return void toast(b.demo ? 'Esa copia es del coche de demostración' : 'Esa copia es de un coche real');
    if (!await ask({ title: '¿Volver al valor anterior?', html: `<p>${b.addr} · ${kwModule(b.addr).name}: ${b.tipo === 'canal' ? 'canal ' + b.canal : 'codificación'} = <b>${b.valor}</b></p>`, ok: 'Restaurar' })) return;
    const ok = await job(async () => {
      await openMod(b.addr);
      if (ses.ref !== b.ref) throw new Error('Esa copia es de otra centralita: ' + b.ref);
      if (b.tipo === 'canal') return writeAdapt(b.canal, b.valor);
      backup('codificacion', null, ses.coding); return await ses.code(b.valor) === b.valor;
    });
    await closeSes().catch(() => {});
    if (ok !== undefined) toast(ok ? 'Restaurado ✔' : 'La centralita no lo aceptó');
  });

  renderFns(); renderSaved();
  // Al cambiar de app o apagar la pantalla, el móvil frena los tiempos y se perdería la conexión: se para antes
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopVal(); });
  return { ready: () => !!line, disconnect, leave: stopVal, valores: () => enter(mod?.addr && ses ? mod.addr : '01', 'valores') };
}
