// Comunicación con el chip ELM327 y decodificación OBD-II estándar.

export class Elm327 {
  constructor(transport, log = () => {}) {
    this.t = transport;
    this.log = log;
    this.buf = '';
    this.waiter = null;
    this.queue = Promise.resolve();
    this.protocolNum = '';
    this.isCan = false;
    this.supported = new Set();
    transport.onData((s) => {
      this.buf += s;
      if (this.buf.includes('>') && this.waiter) {
        const out = this.buf.slice(0, this.buf.indexOf('>'));
        this.buf = this.buf.slice(this.buf.indexOf('>') + 1);
        const w = this.waiter; this.waiter = null; w.resolve(out);
      }
    });
  }

  // Envía un comando y devuelve la respuesta en texto (sin el '>' final). Los comandos van en cola.
  send(cmd, timeout = 4000) {
    const run = async () => {
      this.buf = '';
      let timer;
      const p = new Promise((resolve, reject) => {
        const me = { resolve: (v) => { clearTimeout(timer); resolve(v); } };
        this.waiter = me;
        timer = setTimeout(() => {
          if (this.waiter === me) this.waiter = null;
          reject(new Error('Sin respuesta a ' + cmd));
        }, timeout);
      });
      this.log('→ ' + cmd, 'tx');
      await this.t.write(cmd + '\r');
      const raw = await p;
      const clean = raw.replace(/\r+/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean).filter((l) => l !== cmd).join('\n');
      this.log('← ' + (clean || '(vacío)'), 'rx');
      return clean;
    };
    const r = this.queue.then(run, run);
    this.queue = r.catch(() => {});
    return r;
  }

  async init(protocol = '0') {
    await this.send('ATZ', 6000).catch(() => {});
    await sleep(400);
    for (const c of ['ATE0', 'ATL0', 'ATS1', 'ATH0', 'ATAT1', 'ATST FF']) await this.send(c).catch(() => {});
    this.version = await this.send('ATI').catch(() => '?');
    await this.send('ATSP' + protocol);
    // La primera petición obliga a buscar el protocolo de la moto (puede tardar)
    const r = await this.send('0100', 20000);
    if (/UNABLE|ERROR|NO DATA|STOPPED|CAN ERROR|BUS INIT:.*ERROR/i.test(r) && !/41\s?00/.test(r)) {
      throw new Error('El lector responde pero la moto no. Pon el contacto (o arranca) y revisa el cable/adaptador. Respuesta: ' + r);
    }
    this.protocolNum = (await this.send('ATDPN').catch(() => '')).replace(/^A/, '');
    this.protocolName = await this.send('ATDP').catch(() => '');
    this.isCan = /^[6-9AB]$/i.test(this.protocolNum);
    await this.loadSupported(r);
  }

  // Lee qué datos en tiempo real admite la centralita (bitmask de PIDs)
  async loadSupported(first) {
    this.supported.clear();
    let base = 0, resp = first;
    while (true) {
      const bytes = this.dataBytes(resp, 0x41, base);
      if (!bytes || bytes.length < 4) break;
      const mask = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
      for (let i = 0; i < 32; i++) if (mask & (1 << (31 - i))) this.supported.add(base + i + 1);
      if (!(mask & 1) || base >= 0xC0) break;
      base += 0x20;
      resp = await this.send('01' + hex(base)).catch(() => '');
    }
  }

  // Extrae los bytes de datos de una respuesta "41 PID A B C D"
  dataBytes(resp, mode, pid) {
    const lines = resp.split('\n');
    for (const line of lines) {
      const b = toBytes(line.replace(/^\d:\s*/, ''));
      for (let i = 0; i + 1 < b.length; i++) {
        if (b[i] === mode && (pid === undefined || b[i + 1] === pid)) return b.slice(i + 2);
      }
    }
    return null;
  }

  async readPid(pid) {
    const r = await this.send('01' + hex(pid));
    const b = this.dataBytes(r, 0x41, pid);
    if (!b) return null;
    const def = PIDS[pid];
    return def ? def.f(b) : b;
  }

  async voltage() {
    const r = await this.send('ATRV');
    const m = r.match(/(\d+(\.\d+)?)\s*V/i);
    return m ? parseFloat(m[1]) : null;
  }

  // Modo 03 (guardadas), 07 (pendientes), 0A (permanentes)
  async readDtcs(mode = '03') {
    const respMode = parseInt(mode, 16) + 0x40;
    const r = await this.send(mode, 8000);
    if (/NO DATA/i.test(r)) return [];
    const codes = [];
    let lines = r.split('\n').filter((l) => !/SEARCHING|BUS INIT/i.test(l));
    // Respuesta CAN de varias tramas: "00A", "0: 43 ..", "1: .."
    if (lines.some((l) => /^\d:/.test(l))) {
      lines = [lines.filter((l) => /^\d:/.test(l)).map((l) => l.replace(/^\d:\s*/, '')).join(' ')];
    }
    for (const line of lines) {
      let b = toBytes(line);
      const i = b.indexOf(respMode);
      if (i < 0) continue;
      b = b.slice(i + 1);
      if (this.isCan) b = b.slice(1); // en CAN el primer byte es el número de códigos
      for (let j = 0; j + 1 < b.length; j += 2) {
        if (b[j] === 0 && b[j + 1] === 0) continue;
        const c = decodeDtc(b[j], b[j + 1]);
        if (!codes.includes(c)) codes.push(c);
      }
    }
    return codes;
  }

  async clearDtcs() {
    const r = await this.send('04', 8000);
    return /44/.test(r);
  }

  async vin() {
    const r = await this.send('0902', 8000).catch(() => '');
    if (/NO DATA|ERROR|\?/i.test(r) || !r) return null;
    let bytes = [];
    for (const line of r.split('\n')) {
      let b = toBytes(line.replace(/^\d:\s*/, ''));
      const i = b.indexOf(0x49);
      if (i >= 0) b = b.slice(i + 3); // 49 02 nn
      bytes.push(...b);
    }
    const s = String.fromCharCode(...bytes.filter((x) => x >= 0x30 && x <= 0x5a));
    return s.length >= 11 ? s.slice(-17) : null;
  }
}

export function hex(n) { return n.toString(16).toUpperCase().padStart(2, '0'); }
export function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function toBytes(s) {
  const m = s.replace(/[^0-9A-Fa-f ]/g, ' ').trim().split(/\s+/).filter((x) => /^[0-9A-Fa-f]{2}$/.test(x));
  return m.map((x) => parseInt(x, 16));
}

export function decodeDtc(a, b) {
  const letter = 'PCBU'[a >> 6];
  return letter + ((a >> 4) & 3) + (a & 15).toString(16).toUpperCase() + hex(b);
}

// Datos en tiempo real del estándar OBD-II (modo 01).
// min/max: rango normal orientativo para la revisión (null = no se evalúa)
export const PIDS = {
  0x01: { n: 'Estado del testigo y averías', u: '', f: (b) => ({ mil: !!(b[0] & 0x80), count: b[0] & 0x7f }), hidden: true },
  0x04: { n: 'Carga del motor', u: '%', f: (b) => b[0] * 100 / 255, max: 100 },
  0x05: { n: 'Temperatura del motor', u: '°C', f: (b) => b[0] - 40, warn: (v) => v > 110 ? 'Muy alta: posible problema de refrigeración' : null },
  0x06: { n: 'Corrección de mezcla corta', u: '%', f: (b) => (b[0] - 128) * 100 / 128, warn: (v) => Math.abs(v) > 20 ? 'Fuera de rango (±20%)' : null },
  0x07: { n: 'Corrección de mezcla larga', u: '%', f: (b) => (b[0] - 128) * 100 / 128, warn: (v) => Math.abs(v) > 15 ? (v > 0 ? 'Mezcla pobre: posible toma de aire, inyector o bomba' : 'Mezcla rica: posible inyector goteando o sensor') : null },
  0x0B: { n: 'Presión de admisión', u: 'kPa', f: (b) => b[0] },
  0x0C: { n: 'Revoluciones', u: 'rpm', f: (b) => ((b[0] << 8) + b[1]) / 4, max: 11000 },
  0x0D: { n: 'Velocidad', u: 'km/h', f: (b) => b[0], max: 140 },
  0x0E: { n: 'Avance de encendido', u: '°', f: (b) => b[0] / 2 - 64 },
  0x0F: { n: 'Temperatura del aire', u: '°C', f: (b) => b[0] - 40 },
  0x10: { n: 'Caudal de aire', u: 'g/s', f: (b) => ((b[0] << 8) + b[1]) / 100 },
  0x11: { n: 'Acelerador', u: '%', f: (b) => b[0] * 100 / 255, max: 100 },
  0x14: { n: 'Sonda lambda 1', u: 'V', f: (b) => b[0] / 200, max: 1.275 },
  0x15: { n: 'Sonda lambda 2', u: 'V', f: (b) => b[0] / 200, max: 1.275 },
  0x1F: { n: 'Tiempo desde arranque', u: 's', f: (b) => (b[0] << 8) + b[1] },
  0x21: { n: 'Km con el testigo encendido', u: 'km', f: (b) => (b[0] << 8) + b[1] },
  0x2F: { n: 'Nivel de gasolina (centralita)', u: '%', f: (b) => b[0] * 100 / 255, max: 100 },
  0x31: { n: 'Km desde que se borraron averías', u: 'km', f: (b) => (b[0] << 8) + b[1] },
  0x33: { n: 'Presión atmosférica', u: 'kPa', f: (b) => b[0] },
  0x42: { n: 'Voltaje de la centralita', u: 'V', f: (b) => ((b[0] << 8) + b[1]) / 1000, max: 16, warn: (v) => v < 11.8 ? 'Batería baja' : v > 15 ? 'Carga excesiva: revisa el regulador' : null },
  0x43: { n: 'Carga absoluta', u: '%', f: (b) => ((b[0] << 8) + b[1]) * 100 / 255 },
  0x45: { n: 'Acelerador relativo', u: '%', f: (b) => b[0] * 100 / 255, max: 100 },
  0x46: { n: 'Temperatura ambiente', u: '°C', f: (b) => b[0] - 40 },
  0x5C: { n: 'Temperatura del aceite', u: '°C', f: (b) => b[0] - 40, warn: (v) => v > 130 ? 'Muy alta' : null },
};
