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

const T = {
  ACTUATOR: 0x04, CLEAR: 0x05, END: 0x06, FAULTS: 0x07, ACK: 0x09, NAK: 0x0A, CODING: 0x10, AD_READ: 0x21, AD_TEST: 0x22, BASIC: 0x28, GROUP: 0x29, AD_SAVE: 0x2A, LOGIN: 0x2B,
  GROUP_HEAD: 0x02, AD_RESP: 0xE6, GROUP_RESP: 0xE7, RAW_RESP: 0xF4, ACT_RESP: 0xF5, ASCII: 0xF6, FAULT_RESP: 0xFC,
};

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
export class KwBaud extends Error {}
export class KwRefused extends Error { constructor() { super('La centralita no lo permite'); } }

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
// Kw1281 y Kwp2000 tienen los mismos métodos; openSession() mira cuál habla la centralita y devuelve la adecuada.
// Todas las órdenes van en cola y, cuando no hay ninguna, se mantiene viva la conexión.
class Session {
  constructor(line, addr, log) { this.line = line; this.addr = addr; this.log = log; this.q = Promise.resolve(); this.info = []; this.coding = null; this.wsc = 0; this.ref = ''; }
  run(fn) {
    clearTimeout(this.idle);
    const p = this.q.then(async () => {
      if (this.closed) throw new Error('La conexión con la centralita está cerrada');
      try { return await fn(); } catch (e) { if (!(e instanceof KwRefused)) this._die(e); throw e; }
    });
    this.q = p.catch(() => {}).then(() => { if (!this.closed) { clearTimeout(this.idle); this.idle = setTimeout(() => this.run(() => this._ping()).catch(() => {}), this.gap); } });
    return p;
  }
  _die(e) { if (this.closed) return; this.closed = true; clearTimeout(this.idle); this.line.close(); this.log('✘ ' + this.addr + ': ' + e.message); this.onLost?.(e); }
  async close() {
    if (this.closed) return;
    clearTimeout(this.idle);
    await this.q; clearTimeout(this.idle);
    if (this.closed) return;
    this.closed = true;
    try { await this._bye(); } catch {}
    await this.line.close();
    await pause(300);
  }
  async _put(b) {
    await this.line.write(b);
    const echo = await this.line.read(400);
    if (echo !== b) throw new Error(`eco incorrecto: envié ${h2(b)} y volvió ${h2(echo)}`);
  }
}

export class Kw1281 extends Session {
  proto = 'KWP1281'; gap = 120; counter = null; headers = {};
  can = { faults: true, groups: true, actuators: true, basic: true, adapt: true, coding: true, login: true };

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
    await pause(this.fast ? 5 : 25);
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
      if (b.type === T.NAK) throw new KwRefused();
      out.push(b);
      await this.send(T.ACK);
    }
  }
  _parseIdent(blocks) {
    for (const b of blocks) {
      if (b.type !== T.ASCII) continue;
      if (b.data[0] === 0 && b.data.length >= 5) {
        const [, a, c, d, e] = b.data;
        this.coding = ((a << 8) | c) >> 1;
        this.wsc = ((c & 1) << 16) | (d << 8) | e;
      } else this.info.push(String.fromCharCode(...b.data.map((x) => x & 0x7F)));
    }
    this.ref = this.info.join(' ').replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  async start() { this._parseIdent(await this.receiveAll()); }
  async _ping() { await this.send(T.ACK); const r = await this.receive(); if (r.type !== T.ACK) throw new Error('respuesta inesperada'); }
  _bye() { return this.send(T.END); }

  faults(clear = false) {
    return this.run(async () => {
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
    });
  }

  // Bloque de medida (o ajuste básico). Devuelve [{f,a,b,table}] o null si no existe.
  // Algunas centralitas mandan primero una cabecera con los tipos y luego solo los valores.
  group(n, basic = false) {
    return this.run(async () => {
      const key = (basic ? 'b' : 'g') + n;
      for (let i = 0; i < 3; i++) {
        await this.send(basic ? T.BASIC : T.GROUP, [n]);
        const r = await this.receive();
        if (r.type === T.NAK) return null;
        if (r.type === T.ACK) return [];
        if (r.type === T.GROUP_RESP) return chunk3(r.data);
        if (r.type === T.GROUP_HEAD) {
          const h = [];
          for (let p = 0; p + 2 < r.data.length;) { const len = r.data[p + 2]; h.push({ f: r.data[p], a: r.data[p + 1], table: r.data.slice(p + 3, p + 3 + len) }); p += 3 + len; }
          this.headers[key] = h; continue;
        }
        if (r.type === T.RAW_RESP) { const h = this.headers[key]; return h ? r.data.slice(0, h.length).map((b, j) => ({ ...h[j], b })) : r.data.map((b) => ({ f: 79, a: 0, b })); }
        throw new Error('respuesta inesperada ' + h2(r.type));
      }
      return [];
    });
  }

  // Siguiente actuador: devuelve su número o null al terminar
  actuator() {
    return this.run(async () => {
      await this.send(T.ACTUATOR, [0]);
      const r = (await this.receiveAll()).find((b) => b.type === T.ACT_RESP);
      if (!r || r.data.length < 2) return null;
      const id = (r.data[0] << 8) | r.data[1];
      return id === 1195 || id === 0 ? null : id; // 1195 = «fin»
    });
  }

  _adapt(type, data) {
    return this.run(async () => {
      await this.send(type, data);
      const r = await this.receive();
      if (r.type !== T.AD_RESP || r.data.length < 3) return null;
      if (r.data[0] !== data[0]) throw new Error('la centralita contestó sobre otro canal');
      return (r.data[1] << 8) | r.data[2];
    });
  }
  _wsc3() { return [(this.wsc >> 16) & 0xFF, (this.wsc >> 8) & 0xFF, this.wsc & 0xFF]; }
  adaptRead(ch) { return this._adapt(T.AD_READ, [ch]); }
  adaptTest(ch, v) { return this._adapt(T.AD_TEST, [ch, v >> 8, v & 0xFF]); }
  adaptSave(ch, v) { return this._adapt(T.AD_SAVE, [ch, v >> 8, v & 0xFF, ...this._wsc3()]); }

  code(value) {
    return this.run(async () => {
      const w = value * 2 + ((this.wsc >> 16) & 1);
      await this.send(T.CODING, [w >> 8, w & 0xFF, (this.wsc >> 8) & 0xFF, this.wsc & 0xFF]);
      const bl = await this.receiveAll();
      this.info = []; this._parseIdent(bl);
      return this.coding;
    });
  }
  login(code) {
    return this.run(async () => {
      await this.send(T.LOGIN, [code >> 8, code & 0xFF, ...this._wsc3()]);
      return (await this.receive()).type === T.ACK;
    });
  }
}

// KWP2000 por línea K: aquí solo se lee y se borran averías; no se escribe nada en la configuración
export class Kwp2000 extends Session {
  proto = 'KWP2000'; gap = 1500;
  can = { faults: true, groups: true };
  constructor(line, addr, log, kw) { super(line, addr, log); this.kw = kw; this.header = addr === '01' && kw === 2031 ? 0x10 : parseInt(addr, 16); }

  async req(sid, data = [], timeout = 1500) {
    const L = this.line, body = [sid, ...data];
    await pause(60); L.clear();
    const fr = [0x80 | body.length, this.header, 0xF1, ...body];
    fr.push(fr.reduce((x, y) => x + y, 0) & 0xFF);
    if (sid !== 0x3E) this.log('→ ' + body.map(h2).join(' '), 'tx');
    for (const b of fr) { await this._put(b); await pause(5); }
    for (let i = 0; i < 20; i++) {
      const head = [await L.read(timeout)];
      if (head[0] & 0x80) head.push(await L.read(300), await L.read(300));
      let len = head[0] & 0x3F;
      if (!len) { len = await L.read(300); head.push(len); }
      const r = []; for (let j = 0; j < len; j++) r.push(await L.read(300));
      if (await L.read(300) !== ([...head, ...r].reduce((x, y) => x + y, 0) & 0xFF)) throw new Error('suma de control incorrecta');
      if (r[0] === 0x7F) { if (r[2] === 0x78) continue; this.log('← ' + r.map(h2).join(' '), 'rx'); throw new KwRefused(); }
      if (r[0] !== (sid | 0x40)) throw new Error('respuesta inesperada ' + h2(r[0]));
      if (sid !== 0x3E) this.log('← ' + r.map(h2).join(' '), 'rx');
      return r.slice(1);
    }
    throw new KwTimeout();
  }
  async start() {
    await pause(300); this.line.clear();
    for (const m of [0x89, 0x81]) { try { await this.req(0x10, [m]); break; } catch (e) { if (!(e instanceof KwRefused)) throw e; } }
    try {
      const d = await this.req(0x1A, [0x9B]);
      const txt = (x) => String.fromCharCode(...x.map((c) => (c >= 32 && c < 127 ? c : 32)));
      this.ref = (d.length >= 27 ? txt(d.slice(1, 17)) + ' ' + txt(d.slice(27)) : txt(d.slice(1))).replace(/\s+/g, ' ').trim();
      if (d.length >= 27) this.coding = (d[18] << 16) | (d[19] << 8) | d[20];
    } catch (e) { if (!(e instanceof KwRefused)) throw e; }
  }
  _ping() { return this.req(0x3E).catch((e) => { if (!(e instanceof KwRefused)) throw e; }); }
  async _bye() {}
  faults(clear = false) {
    return this.run(async () => {
      if (clear) { await this.req(0x14, [0xFF, 0x00], 4000); await pause(200); }
      const d = await this.req(0x18, [0x02, 0xFF, 0x00], 3000), off = d.length === 1 + d[0] * 3 ? 1 : 0, list = [];
      for (let i = off; i + 2 < d.length; i += 3) if (d[i] | d[i + 1]) list.push({ code: (d[i] << 8) | d[i + 1], tipo: d[i + 2], kwp2000: true });
      return list;
    });
  }
  group(n) {
    return this.run(async () => {
      try {
        const d = await this.req(0x21, [n]), c = chunk3(d.length % 3 === 1 ? d.slice(1) : d);
        while (c.length && c.at(-1).f === 0x25) c.pop();
        return c;
      } catch (e) { if (e instanceof KwRefused) return null; throw e; }
    });
  }
}
const chunk3 = (d) => { const r = []; for (let i = 0; i + 2 < d.length; i += 3) r.push({ f: d[i], a: d[i + 1], b: d[i + 2] }); return r; };

// Pulsos a 5 baudios con la dirección. Devuelve la palabra clave (1281, 20xx) con la línea ya lista para hablar.
async function wake(L, addr, baud, wait, even, log) {
  await L.open(baud);
  log(`→ despertar ${h2(addr)} (5 baudios, luego ${baud})`, 'tx');
  // 7 bits de dirección + paridad, del bit menos significativo al más
  let v = addr & 0x7F, ones = 0;
  for (let i = 0; i < 7; i++) ones += (v >> i) & 1;
  if (ones % 2 === (even ? 1 : 0)) v |= 0x80;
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
  let sync = 0; const end = now() + 1200;
  while (sync === 0) sync = await L.read(Math.max(1, end - now())); // salta ceros sueltos de los pulsos
  if (sync !== 0x55) throw new KwBaud(`contesta, pero a otra velocidad (${h2(sync)})`);
  const lsb = await L.read(500), msb = await L.read(500);
  await pause(wait);
  await L.write(~msb & 0xFF);
  if (await L.read(400) !== (~msb & 0xFF)) throw new Error('eco incorrecto al despertar');
  return ((msb & 0x7F) << 7) + (lsb & 0x7F);
}

// quick: para el escaneo; si no hay ninguna respuesta no insiste con otras velocidades
export async function openSession(line, addr, log = () => {}, quick = false) {
  const m = kwModule(addr) || { bauds: [9600, 10400] }, [b0, b1] = m.bauds;
  const plan = [[b0, 25, false], [b1, 25, false], ...(quick ? [] : [[b0, 12, false], [b0, 25, true]])];
  let last, silent = false;
  for (const [baud, wait, even] of plan) {
    if (silent && baud === b1) continue; // no contesta a nada: cambiar de velocidad no ayuda
    try {
      const kw = await wake(line, parseInt(addr, 16), baud, wait, even, log);
      const s = kw === 1281 ? new Kw1281(line, addr, log) : kw >= 2000 ? new Kwp2000(line, addr, log, kw) : null;
      if (!s) throw new KwOther(`usa un protocolo desconocido (${kw})`);
      await s.start();
      await s.run(async () => {}); // empieza a mantener viva la conexión
      return s;
    } catch (e) {
      log(`✘ ${addr} a ${baud}: ${e.message}`);
      await line.close();
      if (e instanceof KwOther || line.lost) throw e;
      last = e; silent = e instanceof KwTimeout;
      if (silent && quick) break;
      await pause(500);
    }
  }
  throw last;
}

// ---------- Ibiza simulado (para probar sin coche) ----------
// Se comporta como el cable con el coche al otro lado: eco, pulsos a 5 baudios y confirmación byte a byte.
export class SimLine {
  constructor() {
    this.rx = []; this.in = []; this.edges = []; this.gen = 0; 
    const a = (s) => [...s].map((c) => c.charCodeAt(0));
    const id = (...s) => s.map(a);
    this.mods = {
      0x01: { baud: 10400, id: id('DEMO MOTOR  ', '1,9l TDI    '), wsc: [0, 0, 1, 0x19, 0x02], dtc: [[0x46, 0x26, 0x23]], ad: {}, act: [0x04EE, 0x04F1, 0x04F2],
        g: { 1: () => { this.rpm = 860 + Math.random() * 20; return [[1, 200, this.rpm / 40], [49, 40, 5.2 + Math.random() * 0.4], [34, 50, 141], [5, 10, 188]]; },
          3: () => [[1, 200, this.rpm / 40], [49, 100, 32], [49, 100, 31 + Math.random() * 3], [2, 200, 230]], 4: () => [[1, 200, this.rpm / 40], [27, 50, 122], [34, 50, 141], [34, 20, 126]],
          7: () => [[5, 10, 160], [0x25, 0, 0], [5, 10, 122], [5, 10, 188]], 10: () => [[49, 100, 32], [18, 100, 253], [18, 100, 255], [2, 200, 0]],
          11: () => [[1, 200, this.rpm / 40], [18, 100, 254], [18, 100, 252 + Math.random() * 5], [23, 200, 90]], 13: () => [[51, 100, 127], [51, 100, 129], [51, 100, 126 + Math.random() * 3], [51, 100, 130]] } },
      0x17: { baud: 10400, id: id('DEMO CUADRO ', 'KOMBIINSTR. '), wsc: [0, 0x01, 0x22, 0x19, 0x02], dtc: [], ad: { 2: 1, 3: 100, 4: 2, 9: 18230, 30: 128, 40: 151, 41: 402 }, act: [0x0296, 0x0295, 0x0298, 0x0297, 0x031E, 0x029A],
        head: { 1: [[7, 100, []], [1, 200, []], [0x8D, 0, a('Aceite < min\x03Aceite OK')], [0x8C, 60, Array.from({ length: 17 }, (_, i) => i * 12)]] }, body: { 1: () => [0, 21, 1, 130] } },
      0x46: { baud: 9600, id: id('6Q0959433E  ', '3H Komfortg.', 'DEMO        '), wsc: [0, 0, 0x82, 0x19, 0x02], login: 12345, dtc: [[0x02, 0x14, 0x23 | 0x80]], ad: { 1: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 1, 9: 1, 10: 1 }, act: [0x03A4, 0x03AB, 0x03D7], g: { 3: () => [[16, 255, 1], [16, 255, 1], [44, 0, 1], [8, 10, 1]] } },
      0x44: { baud: 10400, kw: 2028, ref: '1J1909144M  DEMO DIRECCION', dtc: [[0x05, 0x16, 0x60]], g: { 1: () => [[6, 100, 125], [5, 10, 135]] } },
      0x03: { baud: 10400, id: id('DEMO ABS    ', 'ABS 5.7     '), wsc: [0, 0, 0x02, 0x19, 0x02], dtc: [[0x01, 0x1D, 0x31]], ad: {}, g: { 1: () => [[7, 100, 0], [7, 100, 0], [7, 100, 0], [7, 100, 0]] } },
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
    if (m.kw) return this._ecu2(m, g);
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
      } else if (type === T.GROUP || type === T.BASIC) {
        const n = d[0];
        if (m.head?.[n]) {
          if (m.sent !== n) { m.sent = n; await put(T.GROUP_HEAD, m.head[n].flatMap(([f, x, tb]) => [f, x, tb.length, ...tb])); } else await put(T.RAW_RESP, m.body[n]());
        } else if (m.g?.[n]) await put(T.GROUP_RESP, m.g[n]().flat().map((x) => Math.min(255, Math.max(0, Math.round(x)))));
        else await put(T.NAK);
      } else if (type === T.ACTUATOR) {
        if (!m.act) { await put(T.NAK); continue; }
        m.ai = (m.ai ?? -1) + 1;
        const idn = m.act[m.ai];
        if (idn === undefined) { m.ai = -1; await multi([]); } else await multi([[T.ACT_RESP, [idn >> 8, idn & 0xFF]]]);
      } else if (type === T.CODING) { m.wsc = [0, ...d]; await multi([...m.id.map((x) => [T.ASCII, x]), [T.ASCII, m.wsc]]); }
      else if (type === T.LOGIN) await put(((d[0] << 8) | d[1]) === m.login ? T.ACK : T.NAK);
      else await put(T.NAK);
    }
  }
  async _ecu2(m, g) {
    this._rx(0x00 ^ 0xBB); // complemento de la dirección (se ignora)
    const get = (t) => this._wait('in', 'wakeI', t, g);
    while (g === this.gen) {
      const f = [await get(6000)], len = f[0] & 0x3F;
      while (f.length < len + 4) f.push(await get(300));
      if ((f.slice(0, -1).reduce((x, y) => x + y, 0) & 0xFF) !== f.at(-1)) continue;
      const [sid, p] = f.slice(3), sub = f[4];
      let r = [0x7F, sid, 0x11];
      if (sid === 0x10) r = [0x50, sub]; else if (sid === 0x3E) r = [0x7E];
      else if (sid === 0x1A) { const t = m.ref.padEnd(26).split('').map((c) => c.charCodeAt(0)); r = [0x5A, 0x9B, ...t.slice(0, 16), 0x03, 0, 0x27, 0x74, 0, 0, 0, 0, 0, 0, ...t.slice(12)]; }
      else if (sid === 0x18) r = [0x58, m.dtc.length, ...m.dtc.flat()]; else if (sid === 0x14) { m.dtc = []; r = [0x54, 0xFF, 0]; }
      else if (sid === 0x21) r = m.g[sub] ? [0x61, sub, ...m.g[sub]().flat(), 0x25, 0, 0] : [0x7F, 0x21, 0x12];
      const o = [0x80 | r.length, 0xF1, f[1], ...r];
      await pause(25);
      for (const b of [...o, o.reduce((x, y) => x + y, 0) & 0xFF]) this._rx(b);
    }
  }
}
