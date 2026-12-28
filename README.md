# MotoDiag OBD

App web de diagnóstico OBD para moto (pensada para la Kymco DTX 360 125, sirve para cualquier moto o coche con OBD estándar).

## Qué hace
- **Conectar** por Bluetooth BLE, Bluetooth clásico (ELM327 emparejado) o cable USB. Incluye un modo demostración.
- **Averías**: lee las guardadas, pendientes y permanentes, con la explicación en español. Las puede borrar.
- **En vivo**: revoluciones, temperatura, batería, acelerador, sondas lambda, mezcla, gasolina… con gráfica y grabación a CSV.
- **Revisión**: lo lee todo, marca lo que está fuera de lo normal y genera un informe para descargar o compartir.
- **Gasolina**: asistente para saber si el fallo del marcador es eléctrico o del sensor del depósito.
- **Grupo VAG, de 2008 en adelante** (CAN/UDS con ELM327): averías por centralita, codificación, adaptaciones y copias.
- **Grupo VAG, hasta 2008** (cable KKL 409.1): escaneo con informe, bloques de medida, actuadores, ajustes básicos, adaptación, codificación, acceso y funciones guiadas (revisión, mandos, cierre, chequeo TDI, consumo, idioma). En Android por WebUSB (chip FTDI o CH340, con OTG) y en ordenador por Web Serial.
  - `js/kw1281.js`: cable, protocolos KWP1281 y KWP2000 y coche simulado. `js/kwdata.js`: fórmulas, averías y textos. `js/kwui.js`: pantallas.
  - KWP2000 es solo lectura y borrado de averías. No se escribe en airbag ni inmovilizador, ni se toca el cuentakilómetros.
- **Terminal**: comandos directos al lector.
- **Actualizar**: versión instalada, buscar e instalar versiones nuevas, novedades y reinstalación forzada.

## Requisitos
- Google Chrome o Microsoft Edge actualizados (Android, Windows, Mac o Linux). En iPhone no funciona.
- La app tiene que abrirse desde una dirección `https://` (por ejemplo GitHub Pages).
- Bluetooth clásico y USB usan Web Serial; si tu Chrome de Android no lo admite, usa un lector BLE o el portátil.

## Publicar una actualización
1. Haz los cambios.
2. Sube el número de versión en **los tres sitios**: `sw.js` (`VERSION`), `js/update.js` (`APP_VERSION`) y `version.json` (y añade las novedades).
3. Súbelo. La app avisará en la pestaña **Actualizar** con un punto rojo.

## Probar en el ordenador
```bash
python3 -m http.server 8000
```
Abre http://localhost:8000 y pulsa «Modo demostración».

## App para Android (APK)
Cada vez que cambia la carpeta `android/`, GitHub compila la APK sola (pestaña **Actions**) y la publica en **Releases**:
https://github.com/espjulian84-cpu/moto-obd/releases/latest/download/MotoDiag.apk

La APK abre la app en Chrome a pantalla completa (Trusted Web Activity), que es lo que permite usar Bluetooth y USB.
El contenido se actualiza solo desde la web; la APK casi nunca necesita reinstalarse.
Para compilarla a mano: `gradle -p android assembleRelease` (necesita JDK 17 y el SDK de Android).

## Créditos
Ver [CREDITOS.md](CREDITOS.md).
