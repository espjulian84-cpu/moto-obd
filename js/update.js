// Pestaña "Actualizar": versión instalada, buscar e instalar nuevas versiones (service worker).
export const APP_VERSION = '2.0.0';

export function initUpdater({ toast, store }) {
  const $ = (s) => document.querySelector(s);
  $('#ver-actual').textContent = APP_VERSION;
  const last = store.get('lastCheck', null);
  if (last) $('#ver-check').textContent = new Date(last).toLocaleString('es-ES');
  $('#auto-act').checked = store.get('autoUpdate', true);
  $('#auto-act').addEventListener('change', (e) => store.set('autoUpdate', e.target.checked));

  let reg = null;
  const estado = (t) => { $('#ver-estado').textContent = t; };
  const showReady = (v) => {
    $('#btn-instalar-act').classList.remove('hidden');
    document.querySelectorAll('.badge').forEach((b) => b.classList.remove('hidden'));
    estado(`Hay una versión nueva${v ? ' (' + v + ')' : ''} lista para instalar.`);
  };

  async function loadNotes() {
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      const j = await r.json();
      $('#novedades').innerHTML = j.notas.map((n) => `<div class="kv" style="display:block"><b>${n.version}</b> <span class="muted small">${n.fecha}</span><ul class="small">${n.cambios.map((c) => `<li>${c}</li>`).join('')}</ul></div>`).join('');
      return j.version;
    } catch { $('#novedades').innerHTML = '<p class="muted small">Sin conexión a internet.</p>'; return null; }
  }

  async function check(manual) {
    estado('Buscando…');
    const remote = await loadNotes();
    store.set('lastCheck', Date.now());
    $('#ver-check').textContent = new Date().toLocaleString('es-ES');
    try { await reg?.update(); } catch {}
    if (reg?.waiting) return showReady(remote);
    if (remote && remote !== APP_VERSION) {
      // El service worker nuevo se está descargando; esperamos a que esté listo
      estado(`Descargando la versión ${remote}…`);
      return;
    }
    if (remote === null) return estado('No se ha podido comprobar (¿sin internet?).');
    estado('Tienes la última versión ✔');
    if (manual) toast('Ya tienes la última versión');
  }

  $('#btn-buscar-act').addEventListener('click', () => check(true));
  $('#btn-instalar-act').addEventListener('click', () => {
    if (reg?.waiting) { refreshing = false; reg.waiting.postMessage('SKIP_WAITING'); estado('Instalando…'); }
    else location.reload();
  });
  $('#btn-forzar').addEventListener('click', async () => {
    if (!confirm('¿Borrar la copia guardada y descargar de nuevo la app?')) return;
    try {
      for (const k of await caches.keys()) await caches.delete(k);
      for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    } catch {}
    location.reload();
  });

  if (!('serviceWorker' in navigator)) { estado('Este navegador no permite actualizaciones automáticas.'); loadNotes(); return; }

  // En la primera visita no se recarga: cortaría una conexión recién hecha
  let refreshing = !navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return; refreshing = true; location.reload();
  });

  navigator.serviceWorker.register('sw.js').then((r) => {
    reg = r;
    if (r.waiting && navigator.serviceWorker.controller) showReady();
    r.addEventListener('updatefound', () => {
      const nw = r.installing;
      nw?.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) { showReady(); toast('Nueva versión disponible: ve a Actualizar'); }
      });
    });
    if (store.get('autoUpdate', true)) check(false); else loadNotes();
  }).catch(() => { estado('No se pudo activar el modo sin conexión.'); loadNotes(); });
}
