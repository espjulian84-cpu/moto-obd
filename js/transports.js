// Conexiones con el lector OBD (ELM327 y compatibles).
// Cada transporte expone: connect(), write(texto), close(), onData(cb), onClose(cb), name

const SPP_UUID = '00001101-0000-1000-8000-00805f9b34fb';

// Servicios BLE que usan los lectores ELM327 más comunes (Vgate, Veepeak, OBDLink, clones...)
const BLE_SERVICES = [
  '0000fff0-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '0000ffb0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
];

class BaseTransport {
  constructor() { this._data = () => {}; this._close = () => {}; }
  onData(cb) { this._data = cb; }
  onClose(cb) { this._close = cb; }
}

export class BleTransport extends BaseTransport {
  name = 'Bluetooth BLE';
  static supported() { return !!navigator.bluetooth; }

  async connect() {
    this.device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: BLE_SERVICES,
    });
    this.device.addEventListener('gattserverdisconnected', () => this._close());
    const server = await this.device.gatt.connect();
    const services = await server.getPrimaryServices();
    // Busca un servicio que tenga a la vez un canal para escribir y otro para recibir
    let writeChar = null, notifyChar = null, anyWrite = null, anyNotify = null;
    for (const s of services) {
      let chars = [];
      try { chars = await s.getCharacteristics(); } catch { continue; }
      const w = chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
      const n = chars.find((c) => c.properties.notify || c.properties.indicate);
      anyWrite ||= w; anyNotify ||= n;
      if (w && n) { writeChar = w; notifyChar = n; break; }
    }
    writeChar ||= anyWrite; notifyChar ||= anyNotify;
    if (!writeChar || !notifyChar) {
      throw new Error('No encuentro el canal de datos del lector. ¿Seguro que es un lector OBD BLE?');
    }
    this.writeChar = writeChar;
    this.notifyChar = notifyChar;
    const dec = new TextDecoder();
    notifyChar.addEventListener('characteristicvaluechanged', (e) => {
      this._data(dec.decode(e.target.value));
    });
    await notifyChar.startNotifications();
    this.name = 'BLE · ' + (this.device.name || 'lector');
  }

  async write(text) {
    const bytes = new TextEncoder().encode(text);
    for (let i = 0; i < bytes.length; i += 20) {
      const chunk = bytes.slice(i, i + 20);
      if (this.writeChar.properties.writeWithoutResponse) {
        await this.writeChar.writeValueWithoutResponse(chunk);
      } else {
        await this.writeChar.writeValueWithResponse(chunk);
      }
    }
  }

  async close() {
    try { this.device?.gatt?.disconnect(); } catch {}
  }
}

export class SerialTransport extends BaseTransport {
  // modo: 'usb' (cable) o 'bt' (Bluetooth clásico, puerto serie RFCOMM)
  constructor(modo, baud = 38400) {
    super();
    this.modo = modo;
    this.baud = baud;
    this.name = modo === 'usb' ? 'Cable USB' : 'Bluetooth clásico';
  }
  static supported() { return !!navigator.serial; }

  async connect() {
    const opts = this.modo === 'bt' ? { allowedBluetoothServiceClassIds: [SPP_UUID], filters: [{ bluetoothServiceClassId: SPP_UUID }] } : {};
    this.port = await navigator.serial.requestPort(opts);
    await this.port.open({ baudRate: this.baud });
    this.port.addEventListener?.('disconnect', () => this._close());
    this.writer = this.port.writable.getWriter();
    this._reading = true;
    this._readLoop();
  }

  async _readLoop() {
    const dec = new TextDecoder();
    while (this._reading && this.port?.readable) {
      this.reader = this.port.readable.getReader();
      try {
        while (true) {
          const { value, done } = await this.reader.read();
          if (done) break;
          if (value) this._data(dec.decode(value));
        }
      } catch (e) {
        // error de lectura (cable quitado, etc.)
        this._reading = false;
      } finally {
        try { this.reader.releaseLock(); } catch {}
      }
    }
    this._close();
  }

  async write(text) {
    await this.writer.write(new TextEncoder().encode(text));
  }

  async close() {
    this._reading = false;
    try { await this.reader?.cancel(); } catch {}
    try { this.writer?.releaseLock(); } catch {}
    try { await this.port?.close(); } catch {}
  }
}

// Moto simulada para probar la app sin conectar nada
export class DemoTransport extends BaseTransport {
  name = 'Modo demostración';
  static supported() { return true; }

  async connect() {
    this.t0 = Date.now();
    this.dtcs = ['0130', '0505']; // P0130, P0505
    this.pending = ['0171'];
    this.fuel = 62;
  }

  write(text) {
    const cmd = text.replace(/\s|\r/g, '').toUpperCase();
    setTimeout(() => this._data(this._reply(cmd) + '\r\r>'), 40 + Math.random() * 60);
  }

  _reply(cmd) {
    const t = (Date.now() - this.t0) / 1000;
    const hex = (n, b = 1) => Math.max(0, Math.round(n)).toString(16).toUpperCase().padStart(b * 2, '0').match(/../g).join(' ');
    const rpm = 1650 + 900 * Math.max(0, Math.sin(t / 4)) + Math.random() * 40;
    const speed = Math.max(0, 45 * Math.sin(t / 9));
    this.fuel = Math.max(5, this.fuel - 0.002);
    if (cmd === 'ATZ') return 'ELM327 v1.5 (DEMO)';
    if (cmd === 'ATI') return 'ELM327 v1.5 (DEMO)';
    if (cmd === 'ATRV') return (13.8 + Math.random() * 0.3).toFixed(1) + 'V';
    if (cmd === 'ATDPN') return 'A5';
    if (cmd === 'ATDP') return 'AUTO, ISO 14230-4 (KWP FAST)';
    if (cmd.startsWith('AT')) return 'OK';
    if (cmd === '0100') return '41 00 BE 3E B8 13';
    if (cmd === '0120') return '41 20 80 02 80 01';
    if (cmd === '0140') return '41 40 40 00 00 00';
    if (cmd === '0101') return '41 01 ' + hex(0x80 | this.dtcs.length) + ' 07 65 00';
    if (cmd === '0103') return '41 03 02 00';
    if (cmd === '0104') return '41 04 ' + hex(20 + rpm / 60);
    if (cmd === '0105') return '41 05 ' + hex(40 + Math.min(52, t / 3) + 40);
    if (cmd === '0106') return '41 06 ' + hex(128 + 6);
    if (cmd === '0107') return '41 07 ' + hex(128 + 3);
    if (cmd === '010B') return '41 0B ' + hex(35 + rpm / 80);
    if (cmd === '010C') return '41 0C ' + hex(rpm * 4, 2);
    if (cmd === '010D') return '41 0D ' + hex(speed);
    if (cmd === '010E') return '41 0E ' + hex((12 + 64) * 2);
    if (cmd === '010F') return '41 0F ' + hex(32 + 40);
    if (cmd === '0111') return '41 11 ' + hex(255 * (0.05 + Math.max(0, Math.sin(t / 4)) * 0.3));
    if (cmd === '0114') return '41 14 ' + hex(200 * (0.1 + 0.8 * (Math.sin(t * 3) > 0 ? 1 : 0))) + ' FF';
    if (cmd === '011C') return '41 1C 0D';
    if (cmd === '011F') return '41 1F ' + hex(t, 2);
    if (cmd === '0121') return '41 21 00 2A';
    if (cmd === '012F') return '41 2F ' + hex(this.fuel * 2.55);
    if (cmd === '0133') return '41 33 65';
    if (cmd === '0142') return '41 42 ' + hex(13900 + Math.random() * 200, 2);
    if (cmd === '03') return '43 ' + this.dtcs.map((d) => d.slice(0, 2) + ' ' + d.slice(2)).join(' ') + (this.dtcs.length % 3 ? ' 00 00'.repeat(3 - (this.dtcs.length % 3)) : '');
    if (cmd === '07') return '47 ' + this.pending.map((d) => d.slice(0, 2) + ' ' + d.slice(2)).join(' ') + ' 00 00 00 00';
    if (cmd === '0A') return 'NO DATA';
    if (cmd === '04') { this.dtcs = []; this.pending = []; return '44'; }
    if (cmd === '0902') return '49 02 01 4C 43 34\r49 02 02 50 46 41 31\r49 02 03 32 50 30 30\r49 02 04 31 32 33 34\r49 02 05 35 36 37 38';
    return 'NO DATA';
  }

  close() {}
}
