// Pestaña VAG: escaneo de centralitas, codificación larga (bit a bit), adaptaciones/valores por DID,
// login y copias de seguridad. Todo cambio guarda antes una copia del valor original.
import { VagScanner, VAG_MODULES } from './vag.js';
import { describeDtc } from './dtc.js';

const QUICK_DIDS = [
  ['F187', 'Referencia de la pieza'], ['F189', 'Versión de software'], ['F191', 'Versión de hardware'],
  ['F18C', 'Nº de serie'], ['F190', 'Nº de bastidor (VIN)'], ['F197', 'Nombre del sistema'], ['F19E', 'Fichero ASAM/ODX'],
  ['0600', 'Codificación larga'],
];

export function initVag({ getElm, stopLive, toast, esc, store, sleep }) {
  const $ = (s) => document.querySelector(s);
  let result = [];
  let cur = null;          // centralita elegida
  let coding = null;       // bytes de codificación leídos
  let codingOrig = null;
  let busy = false;

  const hex = (b) => b.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  const parseHex = (s) => {
    const clean = s.replace(/[^0-9a-f]/gi, '');
    if (clean.length % 2) throw new Error('El valor tiene un número impar de cifras');
    return clean.match(/../g)?.map((x) => parseInt(x, 16)) || [];
  };

  function ready() {
    const elm = getElm();
    if (!elm) { toast('Primero conecta con el coche (pestaña Conectar)'); return null; }
    if (!VagScanner.compatible(elm)) {
      $('#vag-res').innerHTML = `<div class="verdict">Esto es para coches del grupo VAG (VW, Audi, Seat, Skoda, Cupra) con CAN, más o menos de 2008 en adelante. El vehículo conectado usa <b>${esc(elm.protocolName || '?')}</b>, que no es compatible.<br>Si es un VAG antiguo, usa arriba «Coches antiguos» con el cable VAG-COM USB.</div>`;
      $('#kw-card').open = true;
      return null;
    }
    return elm;
  }

  // Ejecuta una tarea con la centralita elegida y deja el lector como estaba
  async function withModule(fn) {
    const elm = ready(); if (!elm || !cur) return;
    if (busy) return toast('Espera, hay una operación en marcha');
    busy = true; stopLive(); await sleep(250);
    const sc = new VagScanner(elm);
    try { await sc.target(cur); return await fn(sc); }
    catch (e) { toast(e.message, 6000); throw e; }
    finally { await sc.restore(); busy = false; }
  }

  // ---------- copias de seguridad ----------
  function backups() { return store.get('vagBackups', []); }
  function saveBackup(did, bytes, nota) {
    const list = backups();
    list.unshift({ fecha: new Date().toISOString(), addr: cur.addr, modulo: cur.name, ref: cur.ref || '', did, hex: hex(bytes), nota });
    store.set('vagBackups', list.slice(0, 200));
    renderBackups();
  }
  function renderBackups() {
    const list = backups();
    $('#vag-backups').innerHTML = list.length ? list.map((b, i) => `
      <div class="kv"><span><b>${b.addr} · ${esc(b.modulo)}</b> · ${b.did}<br>
        <span class="small muted">${new Date(b.fecha).toLocaleString('es-ES')} · ${esc(b.nota || '')}</span><br>
        <code class="small">${b.hex}</code></span>
        <button data-restore="${i}">Restaurar</button></div>`).join('')
      : '<p class="muted small">Todavía no hay copias. Se guardan solas antes de cada cambio.</p>';
    document.querySelectorAll('[data-restore]').forEach((btn) => btn.addEventListener('click', () => restore(backups()[btn.dataset.restore])));
  }
  async function restore(b) {
    if (!cur || cur.addr !== b.addr) {
      const m = (result.find((x) => x.addr === b.addr && x.ok)) || VAG_MODULES.find((x) => x.addr === b.addr);
      cur = { ...m };
    }
    if (!confirm(`¿Volver a escribir el valor guardado en ${b.addr} · ${b.modulo} (${b.did})?\n\n${b.hex}`)) return;
    await withModule(async (sc) => { await writeWithLogin(sc, b.did, parseHex(b.hex)); toast('Restaurado ✔'); }).catch(() => {});
  }
  $('#vag-bk-desc').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(backups(), null, 2)], { type: 'application/json' }));
    a.download = 'copias-centralitas-vag.json'; a.click();
  });

  // ---------- escaneo ----------
  function renderScan() {
    const box = $('#vag-res');
    const found = result.filter((m) => m.ok);
    if (!result.length) { box.innerHTML = ''; return; }
    const total = found.reduce((n, m) => n + m.dtcs.length, 0);
    box.innerHTML = `<div class="verdict">${found.length} centralita(s) encontradas · <b class="${total ? 'bad' : 'ok'}">${total ? total + ' avería(s)' : 'sin averías ✔'}</b></div>` +
      result.map((m) => {
        if (!m.ok) return `<div class="kv small muted"><span>${m.addr} · ${m.name}</span><span>no responde</span></div>`;
        const d = m.dtcs.map((x) => {
          const desc = describeDtc(x.code, 'VAG');
          const est = x.activa ? 'Activa' : x.pendiente ? 'Pendiente' : 'Guardada (intermitente)';
          return `<div class="dtc ${x.pendiente ? 'pend' : ''}"><b>${x.code}</b><div>${esc(desc.text)}<br><span class="tag">${est}</span> <span class="tag">tipo ${x.ftb}</span> <span class="tag">${x.raw}</span></div></div>`;
        }).join('');
        return `<div class="card"><div class="kv"><span><b>${m.addr} · ${m.name}</b><br><span class="small muted">${esc([m.sistema, m.ref].filter(Boolean).join(' · '))}</span></span>
          <span class="row" style="margin:0">${m.dtcs.length ? `<button class="danger" data-vagclear="${m.addr}">Borrar</button>` : ''}<button data-vagopen="${m.addr}">Abrir ›</button></span></div>
          ${m.error ? `<p class="small warn">No deja leer averías: ${esc(m.error)}</p>` : ''}${d}</div>`;
      }).join('');
    box.querySelectorAll('[data-vagclear]').forEach((b) => b.addEventListener('click', async () => {
      const m = result.find((x) => x.addr === b.dataset.vagclear);
      if (!confirm(`¿Borrar las averías de ${m.addr} · ${m.name}?\n\nContacto puesto y motor parado.`)) return;
      cur = m;
      await withModule(async (sc) => {
        await sc.session('03');
        const r = await sc._req('14FFFFFF', 0x14, 6000);
        toast(Array.isArray(r) ? 'Borradas ✔' : 'La centralita no dejó borrar');
        result[result.indexOf(m)] = await sc.readModule(m);
      }).catch(() => {});
      renderScan();
    }));
    box.querySelectorAll('[data-vagopen]').forEach((b) => b.addEventListener('click', () => openModule(result.find((x) => x.addr === b.dataset.vagopen))));
  }

  $('#btn-vag').addEventListener('click', async () => {
    const elm = ready(); if (!elm) return;
    if (busy) return;
    busy = true; stopLive(); await sleep(300);
    const b = $('#btn-vag'); b.disabled = true;
    try {
      result = await new VagScanner(elm).scan((t) => { $('#vag-prog').textContent = t; });
      renderScan();
    } catch (e) { toast(e.message); }
    $('#vag-prog').textContent = ''; b.disabled = false; busy = false;
  });

  // ---------- centralita abierta ----------
  function openModule(m) {
    cur = m; coding = null; codingOrig = null;
    $('#vag-mod').classList.remove('hidden');
    $('#vag-mod-title').textContent = `${m.addr} · ${m.name}`;
    $('#vag-mod-sub').textContent = [m.sistema, m.ref].filter(Boolean).join(' · ');
    $('#vag-coding').innerHTML = '';
    $('#vag-did-out').innerHTML = '';
    $('#vag-mod-warn').classList.toggle('hidden', !['15', '03', '44'].includes(m.addr));
    $('#vag-mod').scrollIntoView({ behavior: 'smooth' });
  }
  $('#vag-mod-close').addEventListener('click', () => { $('#vag-mod').classList.add('hidden'); cur = null; });

  // Escritura: si la centralita pide login, lo pide al usuario y reintenta una vez
  async function writeWithLogin(sc, did, bytes) {
    try { return await sc.writeDid(did, bytes); }
    catch (e) {
      if (!e.needLogin) throw e;
      const saved = store.get('login_' + cur.addr, '');
      const code = prompt('Esta centralita pide un código de acceso (login) para guardar cambios.\nEscribe el código (por ejemplo, el que indique el manual o la guía de esa modificación):', saved);
      if (!code) throw new Error('Cancelado: sin código de acceso');
      await sc.login(code);
      store.set('login_' + cur.addr, code);
      return await sc.writeDid(did, bytes, true);
    }
  }

  // ---------- codificación larga bit a bit ----------
  function renderCoding() {
    const box = $('#vag-coding');
    if (!coding) { box.innerHTML = ''; return; }
    const changed = coding.some((b, i) => b !== codingOrig[i]);
    box.innerHTML = `
      <label>Codificación (hex)<input id="vag-cod-hex" value="${hex(coding)}" spellcheck="false" autocapitalize="characters"></label>
      <p class="small muted">${coding.length} bytes. Toca un byte para cambiar sus bits. Los cambiados salen en naranja.</p>
      <div class="bytes">${coding.map((b, i) => `<button class="byte ${b !== codingOrig[i] ? 'changed' : ''}" data-byte="${i}"><small>Byte ${i}</small>${b.toString(16).toUpperCase().padStart(2, '0')}</button>`).join('')}</div>
      <div id="vag-bits"></div>
      <div class="row">
        <button id="vag-cod-write" class="primary" ${changed ? '' : 'disabled'}>Guardar en la centralita</button>
        <button id="vag-cod-undo" ${changed ? '' : 'disabled'}>Deshacer cambios</button>
      </div>`;
    $('#vag-cod-hex').addEventListener('change', (e) => {
      try {
        const nb = parseHex(e.target.value);
        if (nb.length !== codingOrig.length) throw new Error(`Tiene que tener ${codingOrig.length} bytes y tiene ${nb.length}`);
        coding = nb; renderCoding();
      } catch (err) { toast(err.message); e.target.value = hex(coding); }
    });
    box.querySelectorAll('[data-byte]').forEach((b) => b.addEventListener('click', () => renderBits(Number(b.dataset.byte))));
    $('#vag-cod-undo').addEventListener('click', () => { coding = [...codingOrig]; renderCoding(); });
    $('#vag-cod-write').addEventListener('click', writeCoding);
  }
  function renderBits(i) {
    const b = coding[i];
    $('#vag-bits').innerHTML = `<div class="card" style="background:var(--panel2)"><b>Byte ${i}</b> · ahora ${b.toString(16).toUpperCase().padStart(2, '0')} (antes ${codingOrig[i].toString(16).toUpperCase().padStart(2, '0')})
      <div class="checks">${[0, 1, 2, 3, 4, 5, 6, 7].map((bit) => `<label><input type="checkbox" data-bit="${bit}" ${b & (1 << bit) ? 'checked' : ''}> Bit ${bit}${((codingOrig[i] >> bit) & 1) !== ((b >> bit) & 1) ? ' <span class="warn">(cambiado)</span>' : ''}</label>`).join('')}</div></div>`;
    document.querySelectorAll('[data-bit]').forEach((c) => c.addEventListener('change', () => {
      const bit = Number(c.dataset.bit);
      coding[i] = c.checked ? coding[i] | (1 << bit) : coding[i] & ~(1 << bit);
      renderCoding(); renderBits(i);
    }));
  }
  $('#vag-cod-read').addEventListener('click', async () => {
    await withModule(async (sc) => {
      const v = await sc.readDid('0600');
      if (!v.length) throw new Error('Esta centralita no tiene codificación larga');
      coding = [...v]; codingOrig = [...v];
      saveBackup('0600', v, 'Lectura de codificación');
      renderCoding();
    }).catch(() => {});
  });
  async function writeCoding() {
    const diffs = coding.map((b, i) => (b !== codingOrig[i] ? `Byte ${i}: ${codingOrig[i].toString(16).toUpperCase().padStart(2, '0')} → ${b.toString(16).toUpperCase().padStart(2, '0')}` : null)).filter(Boolean);
    if (!confirm(`Vas a cambiar la codificación de ${cur.addr} · ${cur.name}:\n\n${diffs.join('\n')}\n\nSe ha guardado una copia del valor original. Contacto puesto, motor parado y batería bien cargada.\n\n¿Guardar?`)) return;
    if (['15', '03', '44'].includes(cur.addr) && prompt('Es una centralita de SEGURIDAD (airbag, frenos o dirección). Un error puede dejarla sin funcionar.\nEscribe SI para continuar:') !== 'SI') return;
    await withModule(async (sc) => {
      saveBackup('0600', codingOrig, 'Antes de cambiar codificación');
      await writeWithLogin(sc, '0600', coding);
      const check = await sc.readDid('0600');
      if (hex(check) !== hex(coding)) throw new Error('Se escribió, pero al releer no coincide: ' + hex(check));
      codingOrig = [...coding];
      toast('Codificación guardada ✔ Quita y pon el contacto para que se aplique.', 6000);
      renderCoding();
    }).catch(() => {});
  }

  // ---------- adaptaciones / valores por DID ----------
  $('#vag-did-chips').innerHTML = QUICK_DIDS.map(([d, n]) => `<button class="chip" data-did="${d}">${n}</button>`).join('');
  document.querySelectorAll('[data-did]').forEach((b) => b.addEventListener('click', () => { $('#vag-did').value = b.dataset.did; $('#vag-did-read').click(); }));
  const didOk = () => {
    const d = $('#vag-did').value.replace(/[^0-9a-f]/gi, '').toUpperCase();
    if (d.length !== 4) { toast('El identificador tiene 4 cifras, por ejemplo F187'); return null; }
    return d;
  };
  let didOrig = null;
  $('#vag-did-read').addEventListener('click', async () => {
    const d = didOk(); if (!d) return;
    await withModule(async (sc) => {
      const v = await sc.readDid(d);
      didOrig = { did: d, bytes: v };
      const ascii = String.fromCharCode(...v.map((x) => (x >= 0x20 && x < 0x7F ? x : 0x2E)));
      const num = v.length && v.length <= 4 ? v.reduce((a, b) => a * 256 + b, 0) : null;
      $('#vag-did-out').innerHTML = `
        <div class="kv"><span>Texto</span><b>${esc(ascii)}</b></div>
        ${num !== null ? `<div class="kv"><span>Número</span><b>${num}</b></div>` : ''}
        <label>Valor (hex) — cámbialo y pulsa Escribir<input id="vag-did-val" value="${hex(v)}" spellcheck="false"></label>
        <button id="vag-did-write" class="primary">Escribir</button>`;
      $('#vag-did-write').addEventListener('click', writeDid);
    }).catch(() => {});
  });
  async function writeDid() {
    let nb;
    try { nb = parseHex($('#vag-did-val').value); } catch (e) { return toast(e.message); }
    const { did, bytes } = didOrig;
    if (hex(nb) === hex(bytes)) return toast('No has cambiado nada');
    if (nb.length !== bytes.length && !confirm(`El valor original tenía ${bytes.length} bytes y el nuevo ${nb.length}. ¿Seguro?`)) return;
    if (!confirm(`¿Escribir en ${cur.addr} · ${cur.name}, dato ${did}?\n\nAntes: ${hex(bytes)}\nAhora: ${hex(nb)}\n\nSe guarda copia del valor anterior.`)) return;
    if (['15', '03', '44'].includes(cur.addr) && prompt('Centralita de SEGURIDAD. Escribe SI para continuar:') !== 'SI') return;
    await withModule(async (sc) => {
      saveBackup(did, bytes, 'Antes de adaptar');
      await writeWithLogin(sc, did, nb);
      didOrig = { did, bytes: nb };
      toast('Guardado ✔');
    }).catch(() => {});
  }

  $('#vag-login').addEventListener('click', async () => {
    const code = $('#vag-login-code').value.trim();
    if (!/^\d{1,5}$/.test(code)) return toast('El código son hasta 5 cifras');
    await withModule(async (sc) => { await sc.login(code); store.set('login_' + cur.addr, code); toast('Login aceptado ✔'); }).catch(() => {});
  });

  renderBackups();
}
