// Protocolo KWP1281 (VAG antiguos, aprox. 1995-2008) con un cable USB sencillo tipo «KKL / VAG-COM 409.1».
// Un ELM327 no puede hacerlo: aquí la centralita se despierta a 5 baudios y cada byte se confirma con su complemento.
//
// Trama: [longitud][contador][tipo][datos...][03]. Se contesta cada byte recibido (menos el 03 final) con ~byte.
// La línea K es un solo hilo: todo lo que enviamos nos vuelve como eco y hay que descartarlo.

export const KW_MODULES = [
  { addr: '01', name: 'Motor', bauds: [10400, 9600] },
  { addr: '03', name: 'Frenos / ABS', bauds: [10400, 9600] },
  { addr: '08', name: 'Climatización', bauds: [9600, 10400] },
  { addr: '09', name: 'Electrónica central', bauds: [9600, 10400] },
  { addr: '15', name: 'Airbag', bauds: [9600, 10400] },
  { addr: '17', name: 'Cuadro de instrumentos', bauds: [10400, 9600] },
  { addr: '19', name: 'Pasarela (Gateway)', bauds: [9600, 10400] },
  { addr: '25', name: 'Inmovilizador', bauds: [9600, 10400] },
  { addr: '44', name: 'Dirección asistida', bauds: [9600, 10400] },
  { addr: '46', name: 'Confort (cierre y elevalunas)', bauds: [9600, 10400] },
  { addr: '56', name: 'Radio', bauds: [9600, 10400] },
];
export const kwModule = (addr) => KW_MODULES.find((m) => m.addr === addr);

const T = { CLEAR: 0x05, END: 0x06, FAULTS: 0x07, ACK: 0x09, NAK: 0x0A, AD_READ: 0x21, AD_TEST: 0x22, AD_SAVE: 0x2A, AD_RESP: 0xE6, ASCII: 0xF6, FAULT_RESP: 0xFC };

const now = () => performance.now();
// Pausa precisa: duerme casi todo el rato y afina el final con espera activa
export async function until(t) {
  const left = t - now();
  if (left > 12) await new Promise((r) => setTimeout(r, left - 8));
  while (now() < t);
}
const pause = (ms) => until(now() + ms);
const h2 = (b) => b.toString(16).toUpperCase().padStart(2, '0');

// ---------- cable USB ----------
export class KLine {
  static supported() { return !!navigator.serial; }
  constructor(port) { this.port = port; this.rx = []; this.wake = null; }
  static async pick() { return new KLine(await navigator.serial.requestPort()); }

  async open(baud) {
    await this.close();
    await this.port.open({ baudRate: baud, dataBits: 8, stopBits: 1, parity: 'none', bufferSize: 4096 });
    await this.port.setSignals({ dataTerminalReady: true, requestToSend: false, break: false });
    this.writer = this.port.writable.getWriter();
    this.rx = []; this.running = true; this.lost = false;
    this.loop = this._read();
  }
  async _read() {
    // Los pulsos a 5 baudios llegan como errores de «break»: no son graves, se vuelve a pedir el lector y se sigue
    while (this.running && this.port.readable) {
      const reader = this.reader = this.port.readable.getReader();
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          this.rx.push(...value);
          this.wake?.();
        }
      } catch (e) {
        if (e?.name === 'NetworkError') { this.running = false; this.lost = true; }
      } finally { try { reader.releaseLock(); } catch {} }
    }
    if (this.running) { this.running = false; this.lost = true; }
    this.wake?.();
  }
  setBreak(on) { return this.port.setSignals({ break: on }); }
  async write(b) { await this.writer.write(new Uint8Array([b])); }
  clear() { this.rx = []; }
  async read(timeout) {
    const end = now() + timeout;
    while (!this.rx.length) {
      if (this.lost) throw new Error('Se ha perdido la conexión con el cable USB');
      const left = end - now();
      if (left <= 0) throw new KwTimeout();
      await new Promise((r) => { const t = setTimeout(r, left); this.wake = () => { clearTimeout(t); r(); }; });
      this.wake = null;
    }
    return this.rx.shift();
  }
  async close() {
    if (!this.writer) return;
    this.running = false;
    try { await this.reader?.cancel(); } catch {}
    await this.loop;
    try { this.writer.releaseLock(); } catch {}
    this.writer = null;
    try { await this.port.close(); } catch {}
  }
}

// ---------- cable USB en Android (WebUSB) ----------
// En el móvil no hay puerto serie para cables, así que se maneja directamente el chip del cable: FTDI o CH340/CH341.
const FTDI = 0x0403, WCH = 0x1A86;
export class UsbLine {
  static supported() { return !!navigator.usb; }
  static async pick() {
    return new UsbLine(await navigator.usb.requestDevice({ filters: [{ vendorId: FTDI }, { vendorId: WCH }] }));
  }
  constructor(dev) { this.dev = dev; this.ftdi = dev.vendorId === FTDI; this.rx = []; this.wake = null; }

  async _out(request, value, index = 0) {
    const r = await this.dev.controlTransferOut({ requestType: 'vendor', recipient: 'device', request, value, index });
    if (r.status !== 'ok') throw new Error('El cable USB no acepta la configuración');
  }
  async _in(request, value) {
    const r = await this.dev.controlTransferIn({ requestType: 'vendor', recipient: 'device', request, value, index: 0 }, 2);
    if (r.status !== 'ok' || r.data.byteLength < 2) throw new Error('El cable USB no contesta');
    return [r.data.getUint8(0), r.data.getUint8(1)];
  }

  async open(baud) {
    await this.close();
    const d = this.dev;
    await d.open();
    this.isOpen = true;
    if (!d.configuration) await d.selectConfiguration(1);
    const itf = d.configuration.interfaces[0];
    await d.claimInterface(itf.interfaceNumber);
    const eps = itf.alternate.endpoints.filter((e) => e.type === 'bulk');
    this.epIn = eps.find((e) => e.direction === 'in'); this.epOut = eps.find((e) => e.direction === 'out').endpointNumber;
    if (this.ftdi) {
      // base de 48 MHz; el divisor va en octavos con la fracción en los bits 14-16
      const d3 = Math.round(24000000 / baud), div = (d3 >> 3) | ([0, 3, 2, 4, 1, 5, 6, 7][d3 & 7] << 14);
      await this._out(0, 0);                       // reinicio
      await this._out(3, div & 0xFFFF, div >>> 16); // velocidad
      await this._out(4, 0x0008);                  // 8N1
      await this._out(2, 0);                       // sin control de flujo
      await this._out(9, 2);                       // latencia 2 ms
      await this._out(1, 0x0101);                  // DTR activado
      await this._out(1, 0x0200);                  // RTS desactivado
    } else {
      const [ver] = await this._in(0x5F, 0);
      let f = Math.floor(1532620800 / baud), ps = 3;
      while (f > 0xFFF0 && ps) { f >>= 3; ps--; }
      let v = ((0x10000 - f) & 0xFF00) | ps;
      if (ver > 0x27) v |= 0x80;                   // entregar cada byte sin esperar a llenar el paquete
      await this._out(0xA1, 0);
      await this._out(0x9A, 0x1312, v);
      if (ver >= 0x30) await this._out(0x9A, 0x2518, 0xC3); // recibir + enviar + 8 bits
      await this._out(0xA4, ~0x20 & 0xFFFF);       // DTR activado, RTS no
    }
    this.rx = []; this.running = true; this.lost = false;
    this.loop = this._read();
  }
  async _read() {
    const size = this.epIn.packetSize;
    while (this.running) {
      try {
        const r = await this.dev.transferIn(this.epIn.endpointNumber, size);
        if (r.status === 'stall') { await this.dev.clearHalt('in', this.epIn.endpointNumber); continue; }
        // el chip FTDI pone 2 bytes de estado delante de cada paquete
        const b = new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength).subarray(this.ftdi ? 2 : 0);
        if (b.length) { this.rx.push(...b); this.wake?.(); }
      } catch { if (this.running) { this.running = false; this.lost = true; } }
    }
    this.wake?.();
  }
  async setBreak(on) {
    if (this.ftdi) return this._out(4, on ? 0x4008 : 0x0008);
    const r = await this._in(0x95, 0x1805);
    const a = on ? r[0] & ~0x01 : r[0] | 0x01, b = on ? r[1] & ~0x40 : r[1] | 0x40;
    await this._out(0x9A, 0x1805, a | (b << 8));
  }
  async write(b) {
    const r = await this.dev.transferOut(this.epOut, new Uint8Array([b]));
    if (r.status !== 'ok') throw new Error('El cable USB no pudo enviar');
  }
  async close() {
    if (!this.isOpen) return;
    this.isOpen = this.running = false;
    try { await this.dev.close(); } catch {}
    await this.loop;
  }
}
UsbLine.prototype.clear = KLine.prototype.clear;
UsbLine.prototype.read = KLine.prototype.read;

// En Android se usa WebUSB; en el ordenador, el puerto serie
export const cableClass = () => (/Android/i.test(navigator.userAgent) && UsbLine.supported() ? UsbLine : KLine.supported() ? KLine : null);

export class KwTimeout extends Error { constructor() { super('La centralita no contesta'); this.name = 'KwTimeout'; } }
export class KwOther extends Error {}

// Comprueba que el cable está vivo: con 12 V del coche, lo que se envía vuelve como eco
export async function testCable(line) {
  await line.open(10400);
  try {
    await pause(100); line.clear();
    await line.write(0xFF); // un FF apenas mueve la línea y no despierta a nadie
    return (await line.read(500)) === 0xFF;
  } catch (e) { if (e instanceof KwTimeout) return false; throw e; }
  finally { await line.close(); }
}

// ---------- sesión con una centralita ----------
export class Kw1281 {
  constructor(line, log = () => {}) { this.line = line; this.log = log; this.counter = null; }

  async connect(addr) {
    const m = kwModule(addr) || { bauds: [9600, 10400] };
    // Primero la velocidad habitual y luego la otra; en la segunda vuelta se contesta algo antes, por si el cable va lento
    const tries = this.line.quick ? m.bauds.map((b) => [b, 25]) : [...m.bauds.map((b) => [b, 25]), [m.bauds[0], 12], [m.bauds[1], 12]];
    let last;
    for (const [baud, wait] of tries) {
      try { await this._wake(parseInt(addr, 16), baud, wait); await this._ident(); return this; }
      catch (e) {
        this.log(`✘ ${addr} a ${baud}: ${e.message}`);
        await this.line.close();
        if (e instanceof KwOther || this.line.lost) throw e;
        last = e;
        await pause(700);
      }
    }
    throw last;
  }

  async _wake(addr, baud, wait) {
    const L = this.line;
    this.counter = null; this.info = []; this.coding = null; this.wsc = 0;
    await L.open(baud);
    this.log(`→ despertar ${h2(addr)} (5 baudios, luego ${baud})`, 'tx');
    // 7 bits de dirección + paridad impar, del bit menos significativo al más
    let v = addr & 0x7F, ones = 0;
    for (let i = 0; i < 7; i++) ones += (v >> i) & 1;
    if (ones % 2 === 0) v |= 0x80;
    await L.setBreak(false);
    let t = now() + 300;
    const bits = [0]; for (let i = 0; i < 8; i++) bits.push((v >> i) & 1); bits.push(1);
    let prev = 1;
    for (const b of bits) {
      await until(t);
      if (b !== prev) await L.setBreak(!b);
      prev = b; t += 200;
    }
    // La centralita contesta como pronto 60 ms después del bit de parada
    await pause(20); L.clear();
    let sync = 0, end = now() + 1500;
    while (sync === 0) sync = await L.read(Math.max(1, end - now())); // salta ceros sueltos de los pulsos
    if (sync !== 0x55) throw new Error(`sincronía ${h2(sync)} en vez de 55 (velocidad distinta)`);
    const lsb = await L.read(500), msb = await L.read(500);
    await pause(wait);
    await this._put(~msb & 0xFF);
    const kw = ((msb & 0x7F) << 7) + (lsb & 0x7F);
    if (kw !== 1281) throw new KwOther(kw >= 2000 ? `usa otro protocolo (KWP${kw})` : `protocolo desconocido (${kw})`);
  }

  async _put(b) {
    await this.line.write(b);
    const echo = await this.line.read(400);
    if (echo !== b) throw new Error(`eco incorrecto: envié ${h2(b)} y volvió ${h2(echo)}`);
  }
  async _get(ack = true) {
    const b = await this.line.read(1200);
    if (ack) { await pause(1); await this._put(~b & 0xFF); }
    return b;
  }

  async receive() {
    const len = await this._get();
    if (len < 3) throw new Error('trama con longitud imposible');
    const cnt = await this._get();
    if (this.counter !== null && cnt !== this.counter) throw new Error('trama fuera de orden');
    this.counter = (cnt + 1) & 0xFF;
    const type = await this._get(), data = [];
    for (let i = 0; i < len - 3; i++) data.push(await this._get());
    if (await this._get(false) !== 0x03) throw new Error('trama mal terminada');
    if (type !== T.ACK) this.log('← ' + [type, ...data].map(h2).join(' '), 'rx');
    return { type, data };
  }
  async send(type, data = []) {
    if (type !== T.ACK) this.log('→ ' + [type, ...data].map(h2).join(' '), 'tx');
    await pause(25);
    const bytes = [data.length + 3, this.counter, type, ...data];
    this.counter = (this.counter + 1) & 0xFF;
    for (const b of bytes) {
      await this._put(b);
      const c = await this.line.read(400);
      if (c !== (~b & 0xFF)) throw new Error('la centralita no confirmó un byte');
      await pause(1);
    }
    await this._put(0x03);
  }
  // Recibe tramas, confirmándolas, hasta que la centralita dice «listo»
  async receiveAll() {
    const out = [];
    while (true) {
      const b = await this.receive();
      if (b.type === T.ACK) return out;
      if (b.type === T.NAK) throw new Error('la centralita ha rechazado la petición');
      out.push(b);
      await this.send(T.ACK);
    }
  }

  async _ident() {
    for (const b of await this.receiveAll()) {
      if (b.type !== T.ASCII) continue;
      if (b.data[0] === 0 && b.data.length >= 5) {
        const [, a, c, d, e] = b.data;
        this.coding = ((a << 8) | c) >> 1;
        this.wsc = ((c & 1) << 16) | (d << 8) | e;
      } else this.info.push(String.fromCharCode(...b.data.map((x) => x & 0x7F)));
    }
    this.ref = this.info.join(' ').replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim();
  }
  keepAlive() { return this.send(T.ACK).then(() => this.receive()); }

  async faults(clear = false) {
    await this.send(clear ? T.CLEAR : T.FAULTS);
    const list = [];
    for (const b of await this.receiveAll()) {
      if (b.type !== T.FAULT_RESP) continue;
      for (let i = 0; i + 2 < b.data.length; i += 3) {
        const code = (b.data[i] << 8) | b.data[i + 1], st = b.data[i + 2];
        if (code === 0xFFFF && st === 0x88) continue; // «sin averías»
        list.push({ code, tipo: st & 0x7F, intermitente: !!(st & 0x80) });
      }
    }
    return list;
  }

  async _adapt(type, data) {
    await this.send(type, data);
    const r = await this.receive();
    if (r.type !== T.AD_RESP || r.data.length < 3) return null;
    if (r.data[0] !== data[0]) throw new Error('la centralita contestó sobre otro canal');
    return (r.data[1] << 8) | r.data[2];
  }
  adaptRead(ch) { return this._adapt(T.AD_READ, [ch]); }
  adaptTest(ch, v) { return this._adapt(T.AD_TEST, [ch, v >> 8, v & 0xFF]); }
  adaptSave(ch, v) { return this._adapt(T.AD_SAVE, [ch, v >> 8, v & 0xFF, (this.wsc >> 16) & 0xFF, (this.wsc >> 8) & 0xFF, this.wsc & 0xFF]); }

  async end() {
    try { if (this.counter !== null) await this.send(T.END); } catch {}
    await this.line.close();
  }
}

// ---------- averías ----------
const KW_DTC = {
  532: 'Tensión de alimentación (B+)', 668: 'Tensión de a bordo, borne 30', 778: 'Sensor de ángulo de dirección (G85)',
  1314: 'Centralita del motor: comunicación', 1317: 'Cuadro de instrumentos: comunicación',
  1312: 'CAN de tracción: fallo de comunicación', 1336: 'CAN de confort: fallo de comunicación',
  65535: 'Fallo interno de la centralita',
};
// Los códigos del motor tienen equivalencia directa con los P0xxx y P1xxx
export function kwCode(code) {
  const n5 = String(code).padStart(5, '0');
  let p = null;
  if (code > 16384 && code <= 17383) p = 'P0' + String(code - 16384).padStart(3, '0');
  else if (code >= 17408 && code <= 18407) p = 'P' + (code - 16408);
  return { n5, p, text: KW_DTC[code] || null };
}

// ---------- Ibiza simulado (para probar sin coche) ----------
// Se comporta como el cable con el coche al otro lado: eco, pulsos a 5 baudios y confirmación byte a byte.
export class SimLine {
  constructor() {
    this.rx = []; this.in = []; this.edges = []; this.gen = 0; this.quick = true;
    const a = (s) => [...s].map((c) => c.charCodeAt(0));
    const id = (...s) => s.map(a);
    this.mods = {
      0x01: { baud: 10400, id: id('DEMO MOTOR  ', '1,9l TDI    '), wsc: [0, 0, 1, 0x19, 0x02], dtc: [[0x40, 0x64, 0x23]], ad: {} },
      0x17: { baud: 10400, id: id('DEMO CUADRO ', 'KOMBIINSTR. '), wsc: [0, 0x01, 0x22, 0x19, 0x02], dtc: [], ad: { 2: 1 } },
      0x46: { baud: 9600, id: id('DEMO CONFORT', 'Komfortger. '), wsc: [0, 0, 0x82, 0x19, 0x02], dtc: [[0x02, 0x14, 0x23 | 0x80]], ad: { 1: 0 } },
      0x15: { baud: 9600, kw: 2000 },
    };
  }
  async open(baud) { this.gen++; this.baud = baud; this.rx = []; this.in = []; this.edges = []; this.isOpen = true; }
  async close() { this.gen++; this.isOpen = false; }
  clear() { this.rx = []; }
  _rx(b) { this.rx.push(b); this.wakeR?.(); }
  async write(b) { if (!this.isOpen) throw new Error('cerrado'); this._rx(b); this.in.push(b); this.wakeI?.(); }
  async read(timeout) { return this._wait('rx', 'wakeR', timeout); }
  async _wait(q, w, timeout, g) {
    const end = now() + timeout;
    while (!this[q].length) {
      const left = end - now();
      if (left <= 0 || (g !== undefined && g !== this.gen)) throw new KwTimeout();
      await new Promise((r) => { const t = setTimeout(r, left); this[w] = () => { clearTimeout(t); r(); }; });
      this[w] = null;
    }
    return this[q].shift();
  }
  async setBreak(on) {
    if (!on && !this.edges.length) return;
    this.edges.push([now(), on ? 0 : 1]);
    if (this.edges.length === 1) { const g = this.gen; setTimeout(() => this._decode(g), 1960); }
  }
  // Lee la dirección muestreando cada bit en su centro, como la centralita
  _decode(g) {
    if (g !== this.gen) return;
    const t0 = this.edges[0][0];
    const at = (t) => this.edges.filter(([x]) => x <= t).at(-1)[1];
    let v = 0; for (let i = 0; i < 8; i++) v |= at(t0 + 200 * (i + 1) + 100) << i;
    let ones = 0; for (let i = 0; i < 8; i++) ones += (v >> i) & 1;
    this.edges = [];
    const m = this.mods[v & 0x7F];
    if (ones % 2 === 1 && m) this._ecu(m, g).catch((e) => { this.lastError = e; });
  }
  async _ecu(m, g) {
    await pause(120);
    if (g !== this.gen) return;
    if (this.baud !== m.baud) { this._rx(0xD5); return; }
    const kw = m.kw || 1281, l = kw & 0x7F, h = kw >> 7;
    const par = (x) => { let n = 0; for (let i = 0; i < 7; i++) n += (x >> i) & 1; return n % 2 ? x : x | 0x80; };
    this._rx(0x55); this._rx(par(l)); this._rx(par(h));
    const get = async (t = 1500) => this._wait('in', 'wakeI', t, g);
    if (await get() !== (~par(h) & 0xFF)) return;
    if (m.kw) return;
    let cnt = 1;
    const put = async (type, data = []) => {
      await pause(8);
      for (const b of [data.length + 3, cnt, type, ...data]) { this._rx(b); if (await get(300) !== (~b & 0xFF)) throw new Error('sim: complemento'); await pause(1); }
      this._rx(3); cnt = (cnt + 1) & 0xFF;
    };
    const take = async () => {
      const r = async () => { const b = await get(1500); this._rx(~b & 0xFF); return b; };
      const len = await r(), c = await r(), type = await r(), d = [];
      if (c !== cnt) throw new Error('sim: contador');
      for (let i = 0; i < len - 3; i++) d.push(await r());
      if (await get(300) !== 3) throw new Error('sim: fin');
      cnt = (cnt + 1) & 0xFF;
      return { type, d };
    };
    const multi = async (blocks) => { for (const [t, d] of blocks) { await put(t, d); if ((await take()).type !== T.ACK) throw new Error('sim: ack'); } await put(T.ACK); };
    await multi([...m.id.map((x) => [T.ASCII, x]), [T.ASCII, m.wsc]]);
    while (g === this.gen) {
      const { type, d } = await take();
      if (type === T.END) return;
      if (type === T.ACK) await put(T.ACK);
      else if (type === T.FAULTS || type === T.CLEAR) {
        if (type === T.CLEAR) m.dtc = [];
        await multi([[T.FAULT_RESP, m.dtc.length ? m.dtc.flat() : [0xFF, 0xFF, 0x88]]]);
      } else if ([T.AD_READ, T.AD_TEST, T.AD_SAVE].includes(type)) {
        if (!(d[0] in m.ad)) { await put(T.NAK); continue; }
        const v = type === T.AD_READ ? m.ad[d[0]] : (d[1] << 8) | d[2];
        if (type === T.AD_SAVE) { m.ad[d[0]] = v; m.saves = [...(m.saves || []), d]; }
        await put(T.AD_RESP, [d[0], v >> 8, v & 0xFF]);
      } else await put(T.NAK);
    }
  }
}
