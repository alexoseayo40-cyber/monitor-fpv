# Monitor FPV

Monitor web para vídeo FPV analógico de 5,8 GHz. Conecta una capturadora USB a la salida AV de tus gafas o
de un receptor y mira el vídeo en el navegador del ordenador, la tablet o el móvil. Funciona con USB 2.0.

**App:** https://alexoseayo40-cyber.github.io/monitor-fpv/

## Qué necesitas

- Unas gafas o un receptor de 5,8 GHz con **salida AV** (por ejemplo, Skyzone SKY04X Pro o Cobra SD).
- Una **capturadora AV a USB compatible con UVC** ("sin drivers"), por ejemplo con chip MacroSilicon MS2106
  (aparece como *AV TO USB2.0*, ID `534d:0021`). Las EasyCap con chip UTV007 no sirven: necesitan driver propio.
- Un cable de minijack de 3,5 mm de 4 contactos a RCA. Comprueba con el polímetro cuál es el vídeo: cada
  fabricante cablea el minijack de una forma.

## Montaje

1. Gafas encendidas con el módulo receptor activo y sintonizado al canal del dron.
2. Salida AV de las gafas → RCA amarillo (vídeo) → capturadora → USB del ordenador o del móvil (con OTG).
3. Abre la app y pulsa **Conectar**. La primera vez el navegador pide permiso de cámara.

## Funciones

- Vídeo a pantalla completa, proporción 4:3 o 16:9, ajustar, recortar o estirar.
- Brillo, contraste y saturación.
- Grabación de vídeo y capturas (se guardan en Descargas).
- Modo gafas: dos imágenes lado a lado, con tamaño y separación ajustables.
- Aviso de **sin señal** que deja congelada la última imagen buena con su hora, para encontrar el dron.
- **Repetición instantánea**: guarda en cualquier momento los últimos 30–60 s sin haber pulsado grabar.
- **Imagen flotante** (picture-in-picture) encima de otras apps.
- **Cronómetro de vuelo**: arranca con la señal; un corte de más de 5 s empieza un vuelo nuevo.
- Experimental: **50/60 imágenes por segundo** separando los campos del vídeo entrelazado.
- Reconexión automática al volver a enchufar la capturadora y pantalla siempre encendida.
- Funciona sin conexión y se puede instalar como app desde el navegador.

Atajos: `M` menú · `F` pantalla completa · `R` grabar · `S` captura · `B` guardar repetición · `P` imagen flotante · `G` modo gafas.

## Compatibilidad

| Plataforma | Estado |
|---|---|
| Chrome / Edge / Firefox en Windows, Linux y macOS | Funciona |
| Chrome en Android | Solo si el móvil admite cámaras USB externas. Soporte propio por WebUSB: en desarrollo |
| iPhone / iPad | No (iOS no admite capturadoras USB en el navegador) |

## Desarrollo

```bash
npm install
npm run dev      # servidor local
npm run build    # genera dist/
```

Cada cambio en `main` se publica solo en GitHub Pages (`.github/workflows/deploy.yml`).

## Créditos

Basado en las ideas de [kepyur](https://github.com/gilankpam/kepyur) de gilankpam, que convierte un adaptador
Wi-Fi en receptor FPV para el móvil y el navegador. El modo gafas está inspirado en su fork
[fpvDROID](https://github.com/Auburn/fpvDROID). Este proyecto no reutiliza su código.

## Licencia

MIT. Ver [LICENSE](LICENSE).
