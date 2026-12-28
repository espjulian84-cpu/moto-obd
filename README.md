# MotoDiag OBD

App web de diagnóstico OBD para moto (pensada para la Kymco DTX 360 125, sirve para cualquier moto o coche con OBD estándar).

## Qué hace
- **Conectar** por Bluetooth BLE, Bluetooth clásico (ELM327 emparejado) o cable USB. Incluye un modo demostración.
- **Averías**: lee las guardadas, pendientes y permanentes, con la explicación en español. Las puede borrar.
- **En vivo**: revoluciones, temperatura, batería, acelerador, sondas lambda, mezcla, gasolina… con gráfica y grabación a CSV.
- **Revisión**: lo lee todo, marca lo que está fuera de lo normal y genera un informe para descargar o compartir.
- **Gasolina**: asistente para saber si el fallo del marcador es eléctrico o del sensor del depósito.
- **VAG** (2008 en adelante): centralitas por CAN/UDS, codificación, adaptaciones y copias.
- **VAG antiguos** (Ibiza 6L, Golf 4…): averías, aviso de revisión y mandos por KWP1281. Necesita cable USB KKL 409.1, en Android por WebUSB (chip FTDI o CH340, con OTG) o en ordenador por Web Serial; un ELM327 no sirve. Código en `js/kw1281.js` (protocolo y coche simulado) y `js/kwui.js`.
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
