// Lectura de centralitas del grupo VAG (VW, Audi, Seat, Skoda, Cupra) por UDS sobre CAN.
// Vale para coches con diagnóstico UDS (aprox. 2008 en adelante, plataforma MQB y posteriores).
// Los coches antiguos con KWP1281 o TP2.0 no se pueden leer con un ELM327 de esta forma.
import { decodeDtc } from './elm.js';

// dirección VAG, nombre, ID de petición CAN. La respuesta llega en petición + 0x6A
// (salvo motor y cambio, que usan el estándar OBD 7E8/7E9).
export const VAG_MODULES = [
  { addr: '01', name: 'Motor', req: 0x7E0, resp: 0x7E8 },
  { addr: '02', name: 'Cambio', req: 0x7E1, resp: 0x7E9 },
  { addr: '03', name: 'Frenos / ABS', req: 0x713 },
  { addr: '08', name: 'Climatización', req: 0x746 },
  { addr: '09', name: 'Electrónica central', req: 0x70E },
  { addr: '15', name: 'Airbag', req: 0x715 },
  { addr: '16', name: 'Columna de dirección', req: 0x70C },
  { addr: '17', name: 'Cuadro de instrumentos', req: 0x714 },
  { addr: '19', name: 'Pasarela (Gateway)', req: 0x710 },
  { addr: '44', name: 'Dirección asistida', req: 0x712 },
  { addr: '5F', name: 'Radio / navegador', req: 0x773 },
].map((m) => ({ ...m, resp: m.resp ?? m.req + 0x6A }));

const h3 = (n) => n.toString(16).toUpperCase().padStart(3, '0');
const hx = (b) => b.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');

function toBytes(s) {
  return s.replace(/[^0-9A-Fa-f ]/g, ' ').trim().split(/\s+/).filter((x) => /^[0-9A-Fa-f]{2}$/.test(x)).map((x) => parseInt(x, 16));
}

// Junta la respuesta (de una o varias tramas) y devuelve los bytes de la respuesta positiva
function parseUds(raw, sid) {
  const lines = raw.split('\n').filter((l) => !/SEARCHING|BUS INIT/i.test(l));
  let bytes;
  if (lines.some((l) => /^[0-9A-F]:/i.test(l))) {
    bytes = toBytes(lines.filter((l) => /^[0-9A-F]:/i.test(l)).map((l) => l.replace(/^[0-9A-F]:\s*/i, '')).join(' '));
    const len = lines.find((l) => /^[0-9A-F]{3}$/i.test(l));
    if (len) bytes = bytes.slice(0, parseInt(len, 16)); // quita el relleno de la última trama
  } else {
    // respuesta en una trama; si hubo "7F xx 78" (espera) antes, nos quedamos con la línea buena
    const good = lines.map(toBytes).find((b) => b[0] === sid + 0x40);
    if (good) return good;
    const neg = lines.map(toBytes).find((b) => b[0] === 0x7F && b[2] !== 0x78);
    if (neg) return { neg: neg[2] };
    return null;
  }
  if (bytes[0] === sid + 0x40) return bytes;
  if (bytes[0] === 0x7F) return { neg: bytes[2] };
  return null;
}

const NRC = {
  0x11: 'servicio no admitido', 0x12: 'función no admitida', 0x22: 'condiciones no correctas (pon el contacto o para el motor)',
  0x31: 'dato no disponible', 0x33: 'acceso protegido', 0x7F: 'no admitido en esta sesión',
};

export class VagScanner {
  constructor(elm) { this.elm = elm; }

  static compatible(elm) { return elm && elm.isCan && /^(6|8)$/.test(elm.protocolNum); }

  async _target(m) {
    const e = this.elm;
    await e.send('ATSH' + h3(m.req));
    await e.send('ATCRA' + h3(m.resp));
    await e.send('ATFCSH' + h3(m.req)).catch(() => {});
    await e.send('ATFCSD300000').catch(() => {});
    await e.send('ATFCSM1').catch(() => {});
  }

  async _req(hexCmd, sid, timeout = 3000) {
    const raw = await this.elm.send(hexCmd, timeout).catch(() => '');
    if (!raw || /NO DATA|CAN ERROR|\?/.test(raw)) return null;
    return parseUds(raw, sid);
  }

  async restore() {
    const e = this.elm;
    for (const c of ['ATFCSM0', 'ATCRA', 'ATSH7DF']) await e.send(c).catch(() => {});
  }

  async _ascii(did) {
    const r = await this._req('22' + did, 0x22);
    if (!r || r.neg !== undefined) return null;
    const s = String.fromCharCode(...r.slice(3).filter((x) => x >= 0x20 && x < 0x7F)).trim();
    return s || null;
  }

  // Lee una centralita: si responde, su nombre/referencia y sus averías
  async readModule(m) {
    await this._target(m);
    const out = { ...m, ok: false, dtcs: [] };
    const dtc = await this._req('1902FF', 0x19, 5000);
    if (dtc === null) {
      // puede que esté pero no tenga averías que contar; probamos un "estoy aquí"
      const tp = await this._req('3E00', 0x3E);
      if (!tp) return out;
    }
    out.ok = true;
    out.ref = await this._ascii('F187');
    out.sistema = await this._ascii('F197');
    if (dtc && dtc.neg !== undefined) {
      out.error = NRC[dtc.neg] || 'error 0x' + dtc.neg.toString(16);
    } else if (dtc) {
      const recs = dtc.slice(3);
      for (let i = 0; i + 3 < recs.length; i += 4) {
        const [a, b, ftb, st] = recs.slice(i, i + 4);
        if (!(st & 0x0C)) continue; // ni confirmada ni pendiente
        out.dtcs.push({
          code: decodeDtc(a, b),
          ftb: ftb.toString(16).toUpperCase().padStart(2, '0'),
          raw: hx([a, b, ftb]),
          activa: !!(st & 0x01),
          confirmada: !!(st & 0x08),
          pendiente: !!(st & 0x04) && !(st & 0x08),
        });
      }
    }
    return out;
  }

  async scan(onProgress = () => {}) {
    const res = [];
    try {
      for (const [i, m] of VAG_MODULES.entries()) {
        onProgress(`Leyendo ${m.addr} · ${m.name} (${i + 1}/${VAG_MODULES.length})…`);
        res.push(await this.readModule(m));
      }
    } finally { await this.restore(); }
    return res;
  }

  // ---------- configuración (como VCDS): codificación, adaptación, login ----------

  // Lee un dato (DID) de la centralita ya seleccionada con _target(). Devuelve los bytes del valor.
  async readDid(did) {
    const r = await this._req('22' + did, 0x22, 5000);
    if (!r) throw new Error('La centralita no responde');
    if (r.neg !== undefined) throw new Error('No deja leer ' + did + ': ' + (NRC[r.neg] || 'error 0x' + r.neg.toString(16)));
    return r.slice(3);
  }

  async session(type = '03') {
    const r = await this._req('10' + type, 0x10, 4000);
    return Array.isArray(r);
  }

  // Login VAG (acceso de seguridad 27 03 / 27 04). Experimental: clave = semilla + código.
  async login(code) {
    await this.session('03');
    const seed = await this._req('2703', 0x27, 4000);
    if (!Array.isArray(seed)) throw new Error('La centralita no acepta login' + (seed?.neg !== undefined ? ': ' + (NRC[seed.neg] || 'error 0x' + seed.neg.toString(16)) : ''));
    const sb = seed.slice(2, 6);
    if (sb.every((x) => x === 0)) return true; // ya estaba desbloqueada
    const sv = sb.reduce((a, b) => a * 256 + b, 0);
    const kv = (sv + Number(code)) >>> 0;
    const key = [24, 16, 8, 0].map((sh) => (kv >>> sh) & 0xFF);
    const r = await this._req('2704' + hx(key).replace(/ /g, ''), 0x27, 4000);
    if (!Array.isArray(r)) throw new Error('Código de login rechazado' + (r?.neg === 0x36 || r?.neg === 0x37 ? ' (demasiados intentos: espera 10 minutos con el contacto puesto)' : ''));
    return true;
  }

  // Escribe un dato (DID). Si hace falta login, lanza un error con needLogin = true.
  // sinSesion: no volver a pedir sesión extendida (tras el login, repetirla anularía el acceso)
  async writeDid(did, bytes, sinSesion = false) {
    if (!sinSesion) await this.session('03');
    const payload = [0x2E, parseInt(did.slice(0, 2), 16), parseInt(did.slice(2), 16), ...bytes];
    const r = payload.length <= 7
      ? await this._req(hx(payload).replace(/ /g, ''), 0x2E, 6000)
      : await this._sendLong(payload, 0x2E);
    if (Array.isArray(r)) return true;
    const err = new Error('La centralita no aceptó el cambio: ' + (r ? NRC[r.neg] || 'error 0x' + r.neg.toString(16) : 'sin respuesta'));
    if (r?.neg === 0x33) err.needLogin = true;
    throw err;
  }

  // El ELM327 solo envía tramas de 7 bytes; para datos largos (codificación larga)
  // montamos a mano las tramas ISO-TP: primera trama, esperar control de flujo y tramas consecutivas.
  async _sendLong(payload, sid) {
    const e = this.elm;
    const frame = (arr) => { const f = [...arr]; while (f.length < 8) f.push(0xAA); return hx(f).replace(/ /g, ''); };
    await e.send('ATCAF0');
    try {
      await e.send('ATR1');
      const first = [0x10 | (payload.length >> 8), payload.length & 0xFF, ...payload.slice(0, 6)];
      const fc = await e.send(frame(first), 3000).catch(() => '');
      const fcb = fc.split('\n').map(toBytes).find((b) => (b[0] & 0xF0) === 0x30);
      if (!fcb || fcb[0] !== 0x30) throw new Error('La centralita no aceptó el envío largo (control de flujo: ' + (fc || 'nada') + ')');
      const stMin = fcb[2] <= 0x7F ? fcb[2] : 1;
      const rest = payload.slice(6);
      const chunks = [];
      for (let i = 0; i < rest.length; i += 7) chunks.push(rest.slice(i, i + 7));
      await e.send('ATR0');
      let out = '';
      for (let i = 0; i < chunks.length; i++) {
        const last = i === chunks.length - 1;
        if (last) await e.send('ATR1');
        const r = await e.send(frame([0x20 | ((i + 1) & 0xF), ...chunks[i]]), last ? 8000 : 2000).catch(() => '');
        if (last) out = r;
        if (stMin) await new Promise((res) => setTimeout(res, stMin));
      }
      // respuesta con el byte PCI delante (CAF0): "03 6E 06 00 ..."
      const lines = out.split('\n').map(toBytes).filter((b) => b.length > 1).map((b) => b.slice(1));
      const good = lines.find((b) => b[0] === sid + 0x40);
      if (good) return good;
      const neg = lines.find((b) => b[0] === 0x7F && b[2] !== 0x78);
      return neg ? { neg: neg[2] } : null;
    } finally {
      await e.send('ATR1').catch(() => {});
      await e.send('ATCAF1').catch(() => {});
    }
  }

  async target(m) { await this._target(m); }

  async clear(m) {
    try {
      await this._target(m);
      await this._req('1003', 0x10);
      const r = await this._req('14FFFFFF', 0x14, 6000);
      return Array.isArray(r);
    } finally { await this.restore(); }
  }
}
