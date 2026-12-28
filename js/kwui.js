// Pestaña VAG, bloque «coches antiguos»: averías, aviso de revisión y mandos por cable KKL (KWP1281).
import { cableClass, SimLine, Kw1281, KwOther, KwTimeout, KW_MODULES, kwModule, kwCode, testCable } from './kw1281.js';
import { describeDtc } from './dtc.js';

export function initKw({ toast, esc, store, sleep, log, releasePort }) {
  const $ = (s) => document.querySelector(s);
  let line = null, busy = false, results = {};
  const est = (t) => { $('#kw-prog').textContent = t; };
  const out = (html) => { $('#kw-out').innerHTML = html; };
  const buttons = ['#kw-scan', '#kw-service', '#kw-keys'];
  const enable = () => buttons.forEach((b) => { $(b).disabled = !line || busy; });

  if (!cableClass()) $('#kw-usb').disabled = true;

  function explain(e) {
    if (e instanceof KwOther) return `Esa centralita ${e.message}. Esta función no la puede manejar.`;
    if (e instanceof KwTimeout) return 'La centralita no contesta. Revisa que el contacto esté puesto y que ningún otro programa (VCDS) use el cable.';
    return e.message;
  }

  async function job(fn) {
    if (!line || busy) return;
    busy = true; enable();
    try { await fn(); }
    catch (e) { log('✘ ' + e.message); out(`<div class="verdict bad">${esc(explain(e))}</div>`); }
    finally { await line?.close().catch(() => {}); busy = false; est(''); enable(); }
  }
  // Una sesión por operación: si se queda abierta mientras lees un aviso, la centralita la corta
  async function session(addr, fn) {
    const k = new Kw1281(line, log);
    est(`Conectando con ${addr} · ${kwModule(addr).name}…`);
    await k.connect(addr);
    try { return await fn(k); } finally { await k.end(); await sleep(400); }
  }

  $('#kw-usb').addEventListener('click', async () => {
    if (busy) return;
    try {
      await releasePort();
      const l = await cableClass().pick();
      busy = true; enable(); est('Comprobando el cable…');
      const ok = await testCable(l);
      line = l;
      $('#kw-state').innerHTML = ok ? '<span class="ok">✔ Cable listo</span>' : '<span class="warn">Cable abierto, pero no devuelve señal</span>';
      out(ok ? '' : '<div class="verdict">El cable no devuelve lo que se le envía. Enchúfalo al coche y pon el contacto. Si ya lo está, puede ser un cable «inteligente» (HEX), que solo funciona con su programa VCDS.</div>');
    } catch (e) {
      if (e.name === 'NotFoundError') out('<div class="verdict">No elegiste ningún cable. Si la lista salía vacía, revisa el adaptador OTG y que «OTG» esté permitido en el móvil; el chip del cable tiene que ser FTDI o CH340.</div>');
      else out(`<div class="verdict bad">No se pudo abrir el cable: ${esc(e.message)}<br>Desenchúfalo y vuelve a enchufarlo. En el ordenador, cierra antes VCDS.</div>`);
    } finally { busy = false; est(''); enable(); }
  });
  $('#kw-demo').addEventListener('click', () => {
    if (busy) return;
    line = new SimLine(); $('#kw-state').innerHTML = '<span class="warn">Demo: Ibiza simulado</span>'; out(''); enable();
  });

  // ---------- averías ----------
  function renderFaults() {
    const mods = KW_MODULES.filter((m) => results[m.addr]);
    out(mods.map((m) => {
      const r = results[m.addr];
      if (r.error) return `<div class="kv small muted"><span>${m.addr} · ${m.name}</span><span>${esc(r.error)}</span></div>`;
      const d = r.dtcs.map((x) => {
        const c = kwCode(x.code);
        const text = c.text || (c.p ? describeDtc(c.p, 'VAG').text : 'Busca este número como «código VAG».');
        return `<div class="dtc"><b>${c.n5}</b><div>${c.p ? c.p + ' · ' : ''}${esc(text)}<br>${x.intermitente ? '<span class="tag">Intermitente</span> ' : ''}<span class="tag">tipo ${x.tipo}</span></div></div>`;
      }).join('') || '<p class="ok small">Sin averías ✔</p>';
      return `<div class="card"><div class="kv"><span><b>${m.addr} · ${m.name}</b><br><span class="small muted">${esc(r.ref)}</span></span>${r.dtcs.length ? `<button class="danger" data-kwclear="${m.addr}">Borrar</button>` : ''}</div>${d}</div>`;
    }).join(''));
    document.querySelectorAll('[data-kwclear]').forEach((b) => b.addEventListener('click', () => {
      const addr = b.dataset.kwclear;
      if (busy || !confirm(`¿Borrar las averías de ${addr} · ${kwModule(addr).name}?\n\nContacto puesto y motor parado. Apunta antes los códigos.`)) return;
      job(async () => {
        await session(addr, async (k) => { await k.faults(true); results[addr] = { ref: k.ref, dtcs: await k.faults() }; });
        renderFaults(); toast(results[addr].dtcs.length ? 'Alguna avería sigue activa' : 'Averías borradas ✔');
      });
    }));
  }
  $('#kw-scan').addEventListener('click', () => job(async () => {
    results = {};
    const quick = line.quick; line.quick = true;
    try {
      for (const m of KW_MODULES) {
        try { await session(m.addr, async (k) => { est(`Leyendo ${m.addr} · ${m.name}…`); results[m.addr] = { ref: k.ref, dtcs: await k.faults() }; }); }
        catch (e) { if (line.lost) throw e; results[m.addr] = { error: e instanceof KwOther ? e.message : 'no responde' }; }
        renderFaults();
      }
    } finally { line.quick = quick; }
  }));

  // ---------- aviso de revisión: cuadro (17), canal 02. 0 = revisión hecha, 1 = toca revisión ----------
  $('#kw-service').addEventListener('click', () => job(async () => {
    const { v, ref } = await session('17', async (k) => ({ v: await k.adaptRead(2), ref: k.ref }));
    if (v === null) return out('<div class="verdict">El cuadro no admite el canal 02. No se ha cambiado nada: usa los botones del cuadro o VCDS.</div>');
    if (v === 0) return out('<div class="verdict">El cuadro dice que la revisión ya está hecha (canal 02 = 0). No se ha cambiado nada. Si el aviso sigue, quita y pon el contacto.</div>');
    if (v !== 1) return out(`<div class="verdict">El canal 02 tiene un valor que no esperaba (${v}). Por seguridad no se ha cambiado nada.</div>`);
    if (!confirm(`Cuadro: ${ref}\n\nTiene el aviso de revisión puesto. ¿Marcarla como hecha?\n\nHazlo solo si el aceite y la revisión están al día.`)) return out('<p class="muted">Cancelado. No se ha cambiado nada.</p>');
    const list = store.get('kwBackups', []);
    list.unshift({ fecha: new Date().toISOString(), modulo: '17', ref, canal: 2, valor: v });
    store.set('kwBackups', list.slice(0, 100));
    const saved = await session('17', async (k) => {
      if (await k.adaptTest(2, 0) !== 0) return false;
      return await k.adaptSave(2, 0) === 0;
    });
    const after = saved ? await session('17', (k) => k.adaptRead(2)) : v;
    out(after === 0 ? '<div class="verdict ok">✔ Revisión puesta a cero. Quita y pon el contacto para comprobarlo.</div>'
      : '<div class="verdict bad">El cuadro no aceptó el cambio. El aviso sigue como estaba.</div>');
  }));

  // ---------- mandos: confort (46), canal 01 (21 en algunos). El valor es cuántos mandos hay ----------
  $('#kw-keys').addEventListener('click', () => job(async () => {
    const n = Number($('#kw-nkeys').value);
    const { ch, v, ref } = await session('46', async (k) => {
      for (const c of [1, 21]) { const x = await k.adaptRead(c); if (x !== null) return { ch: c, v: x, ref: k.ref }; }
      return { ch: null };
    });
    if (!ch) return out('<div class="verdict">Esta centralita de confort no admite emparejar mandos por los canales 01 ni 21. No se ha cambiado nada.</div>');
    if (!confirm(`Confort: ${ref}\nMandos guardados ahora: ${v}\n\nVas a emparejar ${n} mando(s). Ten TODOS a mano: el que no pulses puede dejar de funcionar.\n\nAl aceptar, espera el aviso y mantén pulsado ABRIR 1 segundo en cada mando.`)) return out('<p class="muted">Cancelado. No se ha cambiado nada.</p>');
    const r = await session('46', async (k) => {
      if (await k.adaptTest(ch, n) !== n || await k.adaptSave(ch, n) !== n) return null;
      const end = performance.now() + 15000;
      out('<div class="verdict"><b style="font-size:1.3rem">¡AHORA! Mantén pulsado ABRIR 1 segundo en cada mando</b><br>Quedan <b id="kw-count">15</b> s</div>');
      try {
        while (performance.now() < end) { $('#kw-count').textContent = Math.ceil((end - performance.now()) / 1000); await k.keepAlive(); await sleep(150); }
      } catch (e) { log('Sesión cerrada durante el emparejado: ' + e.message); await sleep(Math.max(0, end - performance.now())); }
      return true;
    });
    out(r ? '<div class="verdict">Tiempo terminado. Quita el contacto, saca la llave, cierra las puertas y prueba cada mando.<br>Si no va, cambia la pila y repite.</div>'
      : '<div class="verdict bad">La centralita no aceptó el emparejado. No se ha cambiado nada.</div>');
  }));
  enable();
}
