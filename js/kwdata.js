// Datos del grupo VAG para coches antiguos (KWP1281 / KWP2000 por línea K).
// Las fórmulas de los bloques de medida siguen la tabla pública del protocolo (blafusel.de y kw1281test,
// de Greg Menounos, licencia MIT: ver CREDITOS.md). Los textos están escritos para esta app.

// ---------- fórmulas de los bloques de medida: tipo, byte A, byte B ----------
const s16 = (a, b) => { const v = (a << 8) | b; return v > 32767 ? v - 65536 : v; };
const F = {
  1: ['rpm', (a, b) => 0.2 * a * b, 0], 2: ['%', (a, b) => 0.002 * a * b, 1], 3: ['°', (a, b) => 0.002 * a * b, 1],
  5: ['°C', (a, b) => a * (b - 100) * 0.1, 1], 6: ['V', (a, b) => 0.001 * a * b, 2], 7: ['km/h', (a, b) => 0.01 * a * b, 0],
  8: ['', (a, b) => 0.1 * a * b, 1], 9: ['°', (a, b) => (b - 127) * 0.02 * a, 1], 11: ['λ', (a, b) => 0.0001 * a * (b - 128) + 1, 3],
  12: ['Ω', (a, b) => 0.001 * a * b, 2], 13: ['mm', (a, b) => (b - 127) * 0.001 * a, 2], 14: ['bar', (a, b) => 0.005 * a * b, 2],
  15: ['ms', (a, b) => 0.01 * a * b, 2], 18: ['mbar', (a, b) => 0.04 * a * b, 0], 19: ['l', (a, b) => a * b * 0.01, 1],
  20: ['%', (a, b) => (a * (b - 128)) / 128, 1], 21: ['V', (a, b) => 0.001 * a * b, 2], 22: ['ms', (a, b) => 0.001 * a * b, 2],
  23: ['%', (a, b) => (b / 256) * a, 1], 24: ['A', (a, b) => 0.001 * a * b, 2], 25: ['g/s', (a, b) => b * 1.421 + a / 182, 1],
  26: ['°C', (a, b) => b - a, 0], 28: ['', (a, b) => b - a, 0], 30: ['°cig', (a, b) => (b / 12) * a, 1], 31: ['°C', (a, b) => (b / 2560) * a, 1],
  33: ['%', (a, b) => (a ? (100 * b) / a : 100 * b), 1], 34: ['°cig', (a, b) => (b - 128) * 0.01 * a, 2], 35: ['l/h', (a, b) => 0.01 * a * b, 2],
  36: ['km', (a, b) => a * 2560 + b * 10, 0], 38: ['°cig', (a, b) => (b - 128) * 0.001 * a, 2], 39: ['mg/c', (a, b) => (b / 256) * a, 1],
  40: ['A', (a, b) => b * 0.1 + 25.5 * a - 400, 1], 41: ['Ah', (a, b) => b + a * 255, 0], 42: ['kW', (a, b) => b * 0.1 + 25.5 * a - 400, 1],
  43: ['V', (a, b) => b * 0.1 + 25.5 * a, 1], 45: ['', (a, b) => (0.1 * a * b) / 100, 2], 46: ['°cig', (a, b) => (a * 256 + b - 32768) * 0.00275, 2],
  47: ['ms', (a, b) => (b - 128) * a, 0], 48: ['', (a, b) => b + a * 255, 0], 49: ['mg/c', (a, b) => (b / 4) * a * 0.1, 1],
  50: ['mbar', (a, b) => (a ? (b - 128) / (0.01 * a) : (b - 128) / 0.01), 0], 51: ['mg/c', (a, b) => ((b - 128) / 255) * a, 2],
  52: ['Nm', (a, b) => b * 0.02 * a - a, 1], 53: ['g/s', (a, b) => (b - 128) * 1.4222 + 0.006 * a, 1], 54: ['', (a, b) => a * 256 + b, 0],
  55: ['s', (a, b) => (a * b) / 200, 1], 59: ['', (a, b) => (a * 256 + b) / 32768, 3], 60: ['s', (a, b) => (a * 256 + b) * 0.01, 2],
  61: ['', (a, b) => (a ? (b - 128) / a : b - 128), 2], 62: ['S', (a, b) => 0.256 * a * b, 1], 64: ['Ω', (a, b) => a + b, 0],
  65: ['mm', (a, b) => 0.01 * a * (b - 127), 1], 66: ['V', (a, b) => (a * b) / 511.12, 2], 67: ['°', (a, b) => s16(a, b) * 2.5, 1],
  68: ['°/s', (a, b) => s16(a, b) * 0.1358, 1], 69: ['bar', (a, b) => s16(a, b) * 0.3255, 1], 70: ['m/s²', (a, b) => s16(a, b) * 0.192, 2],
  75: ['', (a, b) => a * 256 + b, 0], 79: ['', (a, b) => b, 0], 81: ['°', (a, b) => s16(a, b) * 0.04375, 1], 83: ['bar', (a, b) => s16(a, b) * 0.01, 2],
  85: ['°/s', (a, b) => s16(a, b) * 0.002865, 2], 86: ['A', (a, b) => a * b * 0.1, 1], 92: ['km', (a, b) => a * b, 0], 93: ['Nm', (a, b) => (b - 128) * a * 0.001, 2],
  94: ['Nm', (a, b) => a * (b - 128) * 0.1, 1], 96: ['mbar', (a, b) => a * b * 0.1, 0], 97: ['°C', (a, b) => (b - a) * 5, 0], 99: ['', (a, b) => s16(a, b), 0],
  100: ['bar', (a, b) => a * b * 0.1, 1], 117: ['°C', (a, b) => (b - 64) * a * 0.01, 1], 119: ['%', (a, b) => a * b * 0.01, 1], 128: ['rpm', (a, b) => a * b, 0],
  129: ['%', (a, b) => (a * b) / 256, 1], 133: ['V', (a, b) => (a * b) / 256, 2], 134: ['km/h', (a, b) => a * b, 0], 135: ['', (a, b) => a * b, 0],
  137: ['ms', (a, b) => a * b * 0.01, 2], 138: ['V', (a, b) => a * b * 0.001, 2], 143: ['°cig', (a, b) => (b - 128) * a * 0.01, 1],
  144: ['l/h', (a, b) => a * b * 0.01, 2], 149: ['°C', (a, b) => (b - 100) * a * 0.1, 1], 151: ['°cig', (a, b) => (b - 128) * a * 0.01, 1],
  152: ['mg/c', (a, b) => a * b * 0.025, 1], 153: ['mg/c', (a, b) => ((b - 128) * a) / 255, 2], 180: ['kg/h', (a, b) => (a * b) / 256, 1],
};
const bin = (n) => n.toString(2).padStart(8, '0');
// Devuelve { v: número o null, t: texto para enseñar, u: unidad }
export function decodeCell(f, a, b, table) {
  const txt = (t, u = '') => ({ v: null, t, u });
  if (table?.length) {
    if (f === 0x8D) return txt(String.fromCharCode(...table).split('\x03')[b]?.trim() || '#' + b);
    if ([0x8B, 0x8C, 0x93].includes(f) && table.length === 17) {
      const i = Math.min(15, b >> 4), v = table[i] + ((table[i + 1] - table[i]) * (b % 16)) / 16;
      const r = f === 0x8B ? v * a : v - a;
      return { v: r, t: r.toFixed(0), u: f === 0x8B ? 'rpm' : f === 0x8C ? '°C' : '%' };
    }
  }
  if (f === 4 || f === 27) { const c = f === 4 ? 127 : 128, d = (b - c) * 0.01 * a * (f === 4 ? 1 : -1); return { v: -d, t: Math.abs(d).toFixed(1), u: d > 0 ? '° después PMS' : '° antes PMS' }; }
  if (f === 10) return txt(b ? 'Caliente' : 'Frío');
  if (f === 16 || f === 161) return txt(f === 16 ? bin(a & b) : bin(a) + ' ' + bin(b), 'bits');
  if (f === 17 || f === 142 || f === 63) return txt(String.fromCharCode(a, b).trim() || '—');
  if (f === 29) return txt(b < a ? 'Mapa 1' : 'Mapa 2');
  if (f === 44 || f === 163) return txt(`${String(a).padStart(2, '0')}:${String(b).padStart(2, '0')}`);
  if (f === 107) return txt(a.toString(16).padStart(2, '0') + ' ' + b.toString(16).padStart(2, '0'));
  if (f === 37) return txt(a || b ? `${a}/${b}` : '—');
  const d = F[f];
  if (!d) return txt(`${a}/${b}`, 'tipo ' + f);
  const v = d[1](a, b);
  return { v, t: v.toFixed(d[2]).replace(/^-(0(\.0+)?)$/, '$1'), u: d[0] };
}

// ---------- nombres de los campos del motor TDI (EDC15 / EDC16) ----------
export const TDI_GROUPS = {
  1: ['Inyección', 'Revoluciones', 'Cantidad inyectada', 'Duración de inyección', 'Temperatura del motor'],
  3: ['Aire y EGR', 'Revoluciones', 'Aire pedido', 'Aire medido', 'Mando de la EGR'],
  4: ['Inicio de inyección', 'Revoluciones', 'Inicio de inyección', 'Duración de inyección', 'Torsión (calado del árbol)'],
  7: ['Temperaturas', 'Gasóleo', '', 'Aire de admisión', 'Refrigerante'],
  8: ['Límites de inyección', 'Revoluciones', 'Cantidad pedida', 'Límite por revoluciones', 'Límite por aire'],
  10: ['Aire y presiones', 'Aire medido', 'Presión atmosférica', 'Presión del turbo', 'Acelerador'],
  11: ['Turbo', 'Revoluciones', 'Presión pedida', 'Presión real', 'Mando del turbo (N75)'],
  13: ['Equilibrio de cilindros', 'Cilindro 1', 'Cilindro 2', 'Cilindro 3', 'Cilindro 4'],
};
export const TDI_PRESETS = [
  ['Turbo', [11, 10]], ['Aire y EGR', [3]], ['Inyectores', [13, 1]], ['Calado', [4]], ['Temperaturas', [7]],
];
export const GAS_PRESETS = [['General', [1, 4]], ['Aire y encendido', [3]], ['Fallos de encendido', [14]], ['Mezcla', [32]], ['Turbo', [115]]];

// ---------- averías ----------
const RAW = `257|Válvula de admisión ABS delantera izquierda|259|Válvula de admisión ABS delantera derecha|265|Válvula de escape ABS delantera izquierda|267|Válvula de escape ABS delantera derecha|273|Válvula de admisión ABS trasera derecha|274|Válvula de admisión ABS trasera izquierda|275|Válvula de escape ABS trasera derecha|276|Válvula de escape ABS trasera izquierda|281|Sensor de velocidad (G68)|283|Sensor ABS de la rueda delantera izquierda (G47)|285|Sensor ABS de la rueda delantera derecha (G45)|287|Sensor ABS de la rueda trasera derecha (G44)|290|Sensor ABS de la rueda trasera izquierda (G46)
513|Sensor de revoluciones (G28)|515|Sensor del árbol de levas (G40)|518|Potenciómetro de la mariposa (G69)|519|Sensor de presión de admisión (G71)|520|Caudalímetro|522|Sensor de temperatura del refrigerante (G62)|523|Sensor de temperatura del aire (G42)|524|Sensor de picado 1 (G61)|526|Interruptor de la luz de freno (F)|527|Sensor de temperatura de admisión (G72)|529|Falta la señal de revoluciones|532|Tensión de alimentación|533|Regulación del ralentí|537|Regulación lambda|539|Sensor de temperatura del combustible (G81)|540|Sensor de picado 2 (G66)|542|Sensor de elevación de aguja (G80)|544|Presión máxima del turbo superada|549|Señal de consumo|553|Caudalímetro (G70)|557|Presostato de la dirección asistida (F88)|560|Recirculación de gases (EGR)|561|Adaptación de la mezcla|562|Sensor de nivel y temperatura de aceite (G266)|566|Dirección asistida: funcionamiento|569|Corriente del motor de la dirección|573|Sensor de par de la dirección (G269)|575|Presión de admisión|576|Borne 15 (contacto)|586|Regulación de la EGR|588|Detonador del airbag del conductor (N95)|589|Detonador 1 del airbag del acompañante (N131)|591|Interruptor del cinturón del conductor|592|Interruptor del cinturón del acompañante|593|Contacto del asiento del acompañante|594|Circuito de los detonadores del airbag|595|Datos de choque guardados|597|Impulsos de velocidad de rueda diferentes|600|Potenciómetro de la trampilla de temperatura|601|Potenciómetro de la trampilla central|603|Motor de la trampilla de pies y desempañado|604|Potenciómetro de la trampilla de aire|625|Señal de velocidad|626|Testigo de calentadores (K29)|629|Interruptor del pedal de freno (F47)|635|Calefacción de la sonda lambda, antes del catalizador|648|Calefacción de la sonda lambda, después del catalizador|654|Pretensor del cinturón del conductor|655|Pretensor del cinturón del acompañante|656|Sensor de asiento ocupado del acompañante|661|Indicador de temperatura|662|Cuentarrevoluciones|663|Velocímetro|664|Indicador de combustible|665|Testigo del cinturón|666|Gong o zumbador|667|Señal de temperatura exterior|668|Tensión de batería, borne 30|671|Interruptor del control de crucero|750|Testigo de avería|753|Conexión del sensor de rueda|754|Testigo de temperatura|755|Testigo de presión de aceite|761|Hay averías en la centralita del motor|765|Sensor de recorrido de la corredera (G149)|771|Aforador de combustible (G)|772|Presostato de aceite (F22)|773|Sensor de presión de aceite (G10)|777|Sensor del acelerador (G79)|778|Sensor de ángulo de dirección (G85)|779|Sensor de temperatura exterior (G17)|785|Sensor de temperatura del salpicadero|787|Sensor de temperatura del aire fresco|789|Interruptor de marcha atrás (F41)|792|Presostato del aire acondicionado|797|Sensor de sol|798|Prueba de segmentos de la pantalla|799|Sensor de temperatura del refrigerante (G110)|801|Presostato de alta del aire acondicionado|819|Sensor de alta presión (G65)|849|Contacto S de la llave|850|Salida de control del amplificador|851|Altavoces|852|Altavoces delanteros|853|Altavoces traseros|855|Conexión con el cargador de CD|856|Antena de la radio|862|Antena del GPS|867|Conexión con el ABS
883|Llave de contacto, borne S|884|Llave de contacto, borne X|885|Llave de contacto, borne 50|886|Mando de intermitentes|887|Interruptor de emergencia|888|Mando del limpiaparabrisas|889|Claxon|890|Interruptor de la luneta térmica|891|Mando de apertura del maletero|896|Cerradura del maletero|897|Bomba del lavaparabrisas|898|Circuito del compresor del aire|901|Luces de marcha atrás|906|Claxon (H1)|907|Gestión de carga eléctrica|908|Centralita del limpiaparabrisas|909|Motor del limpiaparabrisas|912|Mando del elevalunas delantero izquierdo|913|Mando del elevalunas delantero derecho (conductor)|914|Mando del elevalunas trasero izquierdo (conductor)|915|Mando del elevalunas trasero derecho (conductor)|916|Bloqueo de los elevalunas traseros|918|Borne 31 (masa)|919|Motor del limpialuneta|920|Retrovisores calefactados|926|Borne 30 (batería)|927|Borne 30 derecho|928|Cerradura de la puerta delantera, lado conductor|929|Cerradura de la puerta delantera, lado acompañante|930|Cerradura de la puerta trasera izquierda|931|Cerradura de la puerta trasera derecha|932|Motor del elevalunas del conductor|933|Motor del elevalunas del acompañante|934|Motor del elevalunas trasero izquierdo|935|Motor del elevalunas trasero derecho|936|Mando del elevalunas en la puerta del acompañante|937|Mando del elevalunas trasero izquierdo|938|Mando del elevalunas trasero derecho|939|Motor del retrovisor del conductor|940|Motor del retrovisor del acompañante|943|Retrovisor térmico del conductor|944|Retrovisor térmico del acompañante|945|Sensor de choque|946|Luz interior|947|Mando de apertura del maletero|949|Motor de cierre del portón: cerrar|950|Motor de cierre del portón: abrir|952|Señal de puerta del conductor abierta|953|Tiempo de la luz interior|954|Relé de bloqueo de arranque|955|Llave 1|956|Llave 2|957|Llave 3|958|Llave 4|959|Testigo del cierre centralizado|960|Interruptor de cierre, lado conductor|961|Interruptor de cierre, lado acompañante|962|Alarma por inclinación|967|Intermitentes izquierdos|968|Intermitentes derechos|973|Interruptor de la luneta térmica|975|Luneta térmica|977|Luces de cruce|978|Luz de cruce izquierda|979|Luz de cruce derecha
1023|Zumbador|1024|Sensor de lluvia|1029|Relé del aire acondicionado|1030|Llave en la puerta del conductor: cerrar|1031|Llave en la puerta del conductor: abrir|1032|Llave en la puerta del acompañante: cerrar|1033|Llave en la puerta del acompañante: abrir|1034|Elevalunas del conductor: protección por calor|1035|Elevalunas del acompañante: protección por calor|1036|Elevalunas trasero izquierdo: protección por calor|1037|Elevalunas trasero derecho: protección por calor|1038|Cierre centralizado: protección por calor|1039|Sensor de temperatura del refrigerante (G2)|1042|Centralita sin codificar|1043|Versión de software incorrecta|1044|Centralita mal codificada|1046|Testigo de pastillas de freno|1047|Testigo de freno y freno de mano|1049|Borne 50 (arranque)|1050|Control de calentadores|1064|Borne 58d: luz del salpicadero|1070|Relé de arranque|1082|Testigo de reserva de combustible|1083|Testigo de lavaparabrisas|1086|Sensor del velocímetro (G22)|1087|Falta hacer el ajuste básico|1114|Interruptor del freno de mano|1117|Señal de carga del alternador|1118|Precalentamiento|1123|Circuito de control averiado|1126|Señal de revoluciones|1127|Testigo de reserva|1128|Bobina lectora del inmovilizador (D2)|1130|Funcionamiento del ABS|1131|Mando de los intermitentes|1134|Bocina de la alarma|1135|Sensores de vigilancia interior|1136|Arranque bloqueado|1137|Interruptor de cierre centralizado|1141|Mando de apertura del maletero|1148|Activar el seguro doble de las puertas|1149|Quitar el seguro doble de las puertas|1150|Indicadores de aguja|1164|Funcionamiento del ESP|1165|Mariposa motorizada|1166|Señal de par del motor|1167|Válvula de tope de plena carga|1168|Válvula de subida de ralentí|1169|Contacto de la puerta del conductor|1176|Llave|1177|Centralita del motor|1179|Llave mal programada|1180|Conexión motor y aire acondicionado|1181|Inicialización: solo 2 llaves aprendidas|1182|Adaptación a la altitud|1195|Fin|1196|Bus de datos motor y cambio|1200|Alimentación de las válvulas del ABS|1201|Alimentación de la bomba del ABS|1203|Conexión entre ABS y cuadro|1204|Sensor de temperatura del motor (G27)|1206|Señal de tiempo con el contacto quitado|1208|Datos de la centralita cambiados
1217|Airbag lateral del conductor|1218|Airbag lateral del acompañante|1221|Sensor de choque lateral del conductor|1222|Sensor de choque lateral del acompañante|1224|La centralita no es de este coche|1232|Válvula del compresor del aire|1237|Válvula de corte de combustible (N109)|1242|Etapas finales de la centralita|1243|Válvula del colector de admisión|1245|Regulador de presión|1247|Válvula del filtro de carbón activo|1249|Inyector 1|1250|Inyector 2|1251|Inyector 3|1252|Inyector 4|1257|Válvula de ralentí|1259|Relé de la bomba de combustible|1262|Válvula del turbo (N75)|1265|Válvula EGR (N18)|1266|Relé de calentadores (J52)|1268|Dosificador de la bomba (N146)|1269|Válvula de avance de inyección (N108)|1270|Embrague del compresor del aire|1271|Motor de la trampilla de temperatura|1272|Motor de la trampilla central|1273|Ventilador interior|1274|Motor de la trampilla de aire|1276|Bomba del ABS|1280|Airbag del acompañante desactivado|1281|Airbag del conductor desactivado|1282|Válvula de la trampilla de admisión|1283|Motor de la trampilla de admisión|1288|Borne 30 de la dirección asistida|1289|Borne 15 de la dirección asistida|1290|Tensión de referencia de la dirección asistida|1295|Cuadro de instrumentos mal codificado|1298|Prueba de testigos del cuadro|1299|Interfaz de diagnosis del bus de datos|1300|Centralita de navegación|1303|Teléfono|1304|Radio|1305|Bus de infoentretenimiento|1309|Centralita de la dirección asistida|1312|Bus de datos de tracción|1313|Bus de tracción en modo de emergencia|1314|Centralita del motor|1315|Centralita del cambio|1316|Centralita del ABS|1317|Cuadro de instrumentos|1320|Centralita del climatizador|1321|Centralita del airbag|1324|Centralita de la tracción total|1328|Bus de datos de confort|1329|Bus de confort en modo de emergencia|1330|Centralita de confort|1331|Centralita de la puerta del conductor|1332|Centralita de la puerta del acompañante|1333|Centralita de la puerta trasera izquierda|1334|Centralita de la puerta trasera derecha|1336|Bus de datos del sistema de confort|1338|Señal de puertas abiertas|1339|Testigo de puertas|1354|Señal del inmovilizador|1355|Señal de abrir todas las ventanillas|1356|Señal de cerrar todas las ventanillas|1358|Botón interior de cierre, conductor|1359|Botón interior de cierre, acompañante|1362|Interruptor de cierre del portón|1363|Interruptor de cierre de la puerta del conductor|1364|Interruptor de cierre de la puerta del acompañante|1365|Botón interior de cierre|1366|Abierto por señal de choque|1368|Alarma: maletero|1369|Alarma: capó|1370|Alarma: vigilancia interior|1371|Alarma: puerta del conductor|1373|Alarma: contacto de la radio|1374|Alarma: borne 15|1385|Testigo de la alarma|1386|Disparar la alarma|1389|Interruptor de portón abierto|1423|Sensor de aceleración transversal|1424|Sensor de giro (G202)|1425|Sensor de giro (G202): señal|1435|Sensor de presión de frenado|1436|Nivel de líquido de frenos bajo|1440|Señal de nivel de combustible|1486|Prueba de funcionamiento activada|1592|Sensor de calidad del aire|1596|Motor de la trampilla de recirculación|1598|Tensión de batería|1826|Sensor de ángulo de dirección: alimentación|2256|Corriente de reposo|65535|Fallo interno de la centralita`;
const FAULT = new Map(RAW.split('\n').flatMap((l) => { const p = l.split('|'); const r = []; for (let i = 0; i < p.length; i += 2) r.push([+p[i], p[i + 1]]); return r; }));

const P_VAG = {
  P0101: 'Caudalímetro (G70): señal no lógica', P0102: 'Caudalímetro (G70): señal demasiado baja', P0103: 'Caudalímetro (G70): señal demasiado alta',
  P0182: 'Sensor de temperatura del combustible: corto a masa', P0183: 'Sensor de temperatura del combustible: cortado o corto a positivo',
  P0216: 'Avance de inyección (N108): fallo de circuito', P0234: 'Turbo: demasiada presión (sobrepresión)', P0299: 'Turbo: no llega a la presión pedida',
  P0237: 'Sensor de presión del turbo: señal baja', P0238: 'Sensor de presión del turbo: señal alta',
  P0321: 'Sensor de revoluciones (G28): señal no lógica', P0322: 'Sensor de revoluciones (G28): sin señal', P0341: 'Sensor del árbol de levas (G40): señal no lógica',
  P0380: 'Circuito de calentadores', P0401: 'EGR: poco caudal', P0402: 'EGR: demasiado caudal', P0403: 'Válvula EGR (N18): fallo',
  P0671: 'Calentador del cilindro 1', P0672: 'Calentador del cilindro 2', P0673: 'Calentador del cilindro 3', P0674: 'Calentador del cilindro 4',
  P1144: 'Caudalímetro (G70): cortado o corto a masa', P1145: 'Caudalímetro (G70): corto a positivo', P1146: 'Caudalímetro (G70): alimentación',
  P1155: 'Sensor de presión de admisión (G71): corto a positivo', P1156: 'Sensor de presión de admisión (G71): cortado o corto a masa', P1157: 'Sensor de presión de admisión (G71): alimentación',
  P1160: 'Sensor de temperatura de admisión (G72): corto a masa', P1162: 'Sensor de temperatura del combustible (G81): corto a masa',
  P1248: 'Inicio de inyección: no sigue al valor pedido', P1255: 'Sensor de temperatura (G62): corto a masa', P1256: 'Sensor de temperatura (G62): cortado o corto a positivo',
  P1354: 'Sensor de recorrido de la corredera (G149)', P1402: 'Válvula EGR (N18): corto a positivo', P1403: 'EGR: no sigue al valor pedido', P1441: 'Válvula EGR (N18): cortada o corto a masa',
  P1537: 'Válvula de corte de combustible (N109): fallo', P1538: 'Válvula de corte de combustible (N109): cortada o corto a masa', P1540: 'Señal de velocidad demasiado alta', P1541: 'Relé de la bomba de combustible: cortado',
  P1546: 'Válvula del turbo (N75): corto a positivo', P1547: 'Válvula del turbo (N75): corto a masa', P1548: 'Válvula del turbo (N75): cortada', P1549: 'Válvula del turbo (N75): cortada o corto a masa',
  P1550: 'Turbo: no sigue a la presión pedida', P1556: 'Turbo: falta presión (diferencia negativa)', P1557: 'Turbo: sobra presión (diferencia positiva)',
  P1561: 'Dosificador (N146): no sigue al valor pedido', P1562: 'Dosificador (N146): límite superior', P1563: 'Dosificador (N146): límite inferior',
  P1570: 'Arranque bloqueado por el inmovilizador', P1600: 'Borne 15: tensión demasiado baja', P1602: 'Borne 30: tensión demasiado baja (típico al desconectar la batería)',
  P1612: 'Centralita del motor mal codificada', P1616: 'Testigo de calentadores: corto a positivo', P1617: 'Testigo de calentadores: cortado o corto a masa', P1619: 'Relé de calentadores (J52): cortado o corto a masa',
  P1626: 'Bus de datos: falta el cambio', P1630: 'Sensor del acelerador (G79): señal baja', P1631: 'Sensor del acelerador (G79): señal alta', P1632: 'Sensor del acelerador (G79): alimentación',
  P1640: 'Centralita del motor: error de memoria', P1649: 'Bus de datos: falta el ABS', P1850: 'Bus de datos: falta la centralita del motor', P1851: 'Bus de datos: falta el ABS', P1854: 'Bus de datos: fallo eléctrico',
};
const ELAB = ['', 'corto a positivo', 'corto a masa', 'sin señal', 'fallo mecánico', 'entrada cortada', 'señal demasiado alta', 'señal demasiado baja', 'límite de regulación superado', 'límite de adaptación superado',
  'límite de adaptación no alcanzado', 'límite de regulación no alcanzado', 'límite de adaptación superado', 'límite de adaptación no alcanzado', 'límite de adaptación superado', 'límite de adaptación no alcanzado',
  'señal fuera de tolerancia', 'diferencia de regulación', 'tope superior', 'tope inferior', 'fallo en el ajuste básico', 'presión delantera: tarda en subir', 'presión delantera: tarda en bajar', 'presión trasera: tarda en subir', 'presión trasera: tarda en bajar',
  'estado del interruptor desconocido', 'salida cortada', 'señal no lógica', 'corto a positivo', 'corto a masa', 'cortado o corto a positivo', 'cortado o corto a masa', 'resistencia demasiado alta', 'resistencia demasiado baja', '', '',
  'circuito cortado', 'averiado', 'la salida no conmuta o corto a positivo', 'la salida no conmuta o corto a masa', 'corto con otra salida', 'bloqueado o sin tensión', 'diferencia de velocidad demasiado alta', 'cerrado', 'cortocircuito', 'conector', 'fuga',
  'sin comunicación o mal conectado', 'tensión de alimentación', 'sin comunicación', 'avance no alcanzado', 'retraso no alcanzado', 'tensión demasiado alta', 'tensión demasiado baja', 'equipamiento incorrecto', 'adaptación no realizada', 'en modo de emergencia',
  'fallo eléctrico', 'no bloquea', 'no desbloquea', 'no activa el seguro', 'no quita el seguro', 'sin ajustar o mal ajustado', 'desconexión por temperatura', 'no se puede comprobar ahora', 'no autorizado', 'no coincide', 'valor pedido no alcanzado',
  'cilindro 1', 'cilindro 2', 'cilindro 3', 'cilindro 4', 'cilindro 5', 'cilindro 6', 'cilindro 7', 'cilindro 8', 'falta el borne 30', 'tensión interna', 'faltan mensajes', 'mira las averías de otras centralitas', 'funciona con un solo hilo', 'abierto', 'activado'];

// kwp2000: el byte de estado tiene otro significado, así que no se traduce
export function faultInfo(x, describe) {
  let p = null;
  if (x.code >= 0x4001 && x.code <= 17383) p = 'P0' + String(x.code - 16384).padStart(3, '0');
  else if (x.code >= 17408 && x.code <= 18407) p = 'P' + (x.code - 16408);
  const own = FAULT.get(x.code) || (p && P_VAG[p]);
  const gen = !own && p ? describe(p, 'VAG') : null;
  return { num: String(x.code).padStart(5, '0'), p, text: own || (gen && !gen.generic ? gen.text : 'Sin descripción en la app: búscalo como «VAG ' + (p || String(x.code).padStart(5, '0')) + '»'), estado: x.kwp2000 ? '' : ELAB[x.tipo] || '' };
}
export const actuatorName = (id) => FAULT.get(id) || 'Elemento ' + String(id).padStart(5, '0');

// ---------- funciones guiadas de confort: centralita 6Q0 959 433 (Ibiza/Córdoba 6L, Polo 9N, Fabia 6Y) ----------
export const COMFORT_OPTS = [
  [3, 'Cerrar solo al pasar de 15 km/h', 'Los seguros bajan en marcha'],
  [4, 'Abrir solo al quitar la llave', 'Funciona junto con el cierre a 15 km/h'],
  [8, 'Intermitentes al abrir', ''], [9, 'Intermitentes al cerrar', ''],
  [6, 'Pitido al abrir', 'En la calle puede molestar o no estar permitido'], [7, 'Pitido al cerrar', 'En la calle puede molestar o no estar permitido'],
];
export const isComfort6Q = (ref) => /6Q0959433/.test((ref || '').replace(/\s/g, ''));
export function comfortCoding(c) {
  const base = c & ~3, m = { 16: 'sin elevalunas eléctricos', 64: '2 elevalunas eléctricos', 256: '4 elevalunas eléctricos' }[base];
  return m ? `${c & 2 ? '5' : '3'} puertas, ${m}, ${c & 1 ? 'el mando abre todas las puertas' : 'el mando abre primero la del conductor'}` : null;
}
export const LANGS = ['Alemán', 'Inglés', 'Francés', 'Italiano', 'Español', 'Portugués', 'Sin texto', 'Checo'];
export const isTdi = (ref) => /TDI|SDI|EDC/i.test(ref || '') || /^0?38906|^045906|^03G906|^028906/.test((ref || '').replace(/\s/g, ''));
export const CHANNEL_NOTES = {
  17: { 2: 'Aviso de revisión (0 = hecha, 1 = toca)', 3: 'Corrección del consumo (100 = sin corregir)', 4: 'Idioma de la pantalla (5 = español)', 30: 'Ajuste del aforador (128 = de fábrica)', 40: 'Distancia desde la revisión (cientos de km)', 41: 'Días desde la revisión', 42: 'Distancia mínima entre revisiones', 43: 'Distancia máxima entre revisiones', 44: 'Tiempo máximo entre revisiones', 45: 'Calidad del aceite', 49: 'Tiempo mínimo entre revisiones' },
  46: { 0: 'Borrar los mandos guardados', 1: 'Emparejar mandos', 3: 'Cierre a 15 km/h', 4: 'Abrir al quitar la llave', 5: 'Vigilancia interior', 6: 'Pitido al abrir', 7: 'Pitido al cerrar', 8: 'Intermitentes al abrir', 9: 'Intermitentes al cerrar', 10: 'Sonido de la alarma por país' },
};
