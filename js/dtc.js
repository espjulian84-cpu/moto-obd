// Significado de los códigos de avería estándar más habituales en motos de inyección.
// Los códigos P1xxx, P3xxx, B, C y U con segundo dígito 1 o 3 son propios del fabricante.

export const DTC = {
  P0030: 'Calentador de la sonda lambda: fallo de circuito',
  P0031: 'Calentador de la sonda lambda: señal baja',
  P0032: 'Calentador de la sonda lambda: señal alta',
  P0100: 'Sensor de caudal de aire (MAF): fallo de circuito',
  P0105: 'Sensor de presión de admisión (MAP): fallo de circuito',
  P0106: 'Sensor de presión de admisión (MAP): valor fuera de rango',
  P0107: 'Sensor de presión de admisión (MAP): señal baja',
  P0108: 'Sensor de presión de admisión (MAP): señal alta',
  P0110: 'Sensor de temperatura del aire: fallo de circuito',
  P0112: 'Sensor de temperatura del aire: señal baja',
  P0113: 'Sensor de temperatura del aire: señal alta (cable suelto o cortado)',
  P0115: 'Sensor de temperatura del motor: fallo de circuito',
  P0116: 'Sensor de temperatura del motor: valor fuera de rango',
  P0117: 'Sensor de temperatura del motor: señal baja',
  P0118: 'Sensor de temperatura del motor: señal alta (cable suelto o cortado)',
  P0120: 'Sensor de posición del acelerador (TPS): fallo de circuito',
  P0121: 'Sensor del acelerador (TPS): valor fuera de rango',
  P0122: 'Sensor del acelerador (TPS): señal baja',
  P0123: 'Sensor del acelerador (TPS): señal alta',
  P0125: 'El motor tarda demasiado en calentarse',
  P0128: 'Termostato: el motor no llega a temperatura',
  P0130: 'Sonda lambda: fallo de circuito',
  P0131: 'Sonda lambda: señal baja (mezcla pobre o cable)',
  P0132: 'Sonda lambda: señal alta (mezcla rica o cable)',
  P0133: 'Sonda lambda: respuesta lenta (sonda gastada)',
  P0134: 'Sonda lambda: sin actividad',
  P0135: 'Calentador de la sonda lambda: fallo',
  P0170: 'Ajuste de mezcla: fallo',
  P0171: 'Mezcla demasiado pobre (toma de aire, inyector sucio, poca presión de gasolina)',
  P0172: 'Mezcla demasiado rica (inyector goteando, filtro de aire sucio)',
  P0200: 'Inyector: fallo de circuito',
  P0201: 'Inyector del cilindro 1: fallo de circuito',
  P0230: 'Relé de la bomba de gasolina: fallo de circuito',
  P0231: 'Bomba de gasolina: señal baja',
  P0232: 'Bomba de gasolina: señal alta',
  P0261: 'Inyector del cilindro 1: señal baja',
  P0262: 'Inyector del cilindro 1: señal alta',
  P0300: 'Fallos de encendido detectados',
  P0301: 'Fallos de encendido en el cilindro 1 (bujía, bobina, inyector)',
  P0335: 'Sensor del cigüeñal: fallo de circuito',
  P0336: 'Sensor del cigüeñal: señal irregular',
  P0340: 'Sensor del árbol de levas: fallo de circuito',
  P0351: 'Bobina de encendido 1: fallo de circuito',
  P0420: 'Catalizador: eficiencia baja',
  P0460: 'Sensor del nivel de gasolina: fallo de circuito',
  P0461: 'Sensor del nivel de gasolina: valor fuera de rango',
  P0462: 'Sensor del nivel de gasolina: señal baja',
  P0463: 'Sensor del nivel de gasolina: señal alta',
  P0464: 'Sensor del nivel de gasolina: señal intermitente',
  P0480: 'Ventilador del radiador: fallo de circuito',
  P0500: 'Sensor de velocidad: fallo',
  P0501: 'Sensor de velocidad: valor fuera de rango',
  P0505: 'Control del ralentí: fallo',
  P0506: 'Ralentí más bajo de lo esperado',
  P0507: 'Ralentí más alto de lo esperado (toma de aire, cuerpo de mariposa sucio)',
  P0508: 'Válvula de ralentí: señal baja',
  P0509: 'Válvula de ralentí: señal alta',
  P0560: 'Tensión del sistema: fallo',
  P0562: 'Tensión del sistema baja (batería o regulador)',
  P0563: 'Tensión del sistema alta (regulador)',
  P0601: 'Centralita: error de memoria interna',
  P0605: 'Centralita: error de memoria interna',
  P0627: 'Bomba de gasolina: circuito abierto',
  P0628: 'Bomba de gasolina: señal baja',
  P0629: 'Bomba de gasolina: señal alta',
  P0650: 'Testigo de avería del motor: fallo de circuito',
  P0A00: 'Sensor de temperatura del motor eléctrico',
  P1000: 'Prueba de sistemas sin terminar',
  U0001: 'Fallo en la red de comunicación (CAN)',
  U0100: 'Sin comunicación con la centralita del motor',
  U0155: 'Sin comunicación con el cuadro de instrumentos',
  C0035: 'Sensor de rueda delantera (ABS)',
  C0040: 'Sensor de rueda delantera (ABS): señal',
  C0045: 'Sensor de rueda trasera (ABS)',
  C0050: 'Sensor de rueda trasera (ABS): señal',
};

const GROUPS = {
  P: 'Motor y transmisión', C: 'Chasis (frenos, ABS)', B: 'Carrocería y cuadro', U: 'Comunicación entre centralitas',
};
const SUB = {
  '01': 'mezcla de aire y gasolina', '02': 'inyección', '03': 'encendido', '04': 'emisiones',
  '05': 'velocidad y ralentí', '06': 'centralita', '07': 'transmisión', '08': 'transmisión',
};

export function describeDtc(code, marca = 'Kymco') {
  if (DTC[code]) return { text: DTC[code], generic: false };
  const g = GROUPS[code[0]] || 'Otro';
  const own = code[1] === '1' || code[1] === '3';
  const area = code[0] === 'P' ? SUB['0' + code[2]] : null;
  let t = g + (area ? ' · ' + area : '');
  if (own) t += '. Código propio de ' + marca + ': consulta el manual de taller.';
  else t += '. Código estándar no incluido en la lista; búscalo por su número.';
  return { text: t, generic: true };
}
