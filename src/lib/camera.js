// UVC capture devices through the browser's camera API (getUserMedia).
// A USB AV grabber (e.g. MacroSilicon MS2106, "AV TO USB2.0") shows up as an ordinary webcam.

export const RESOLUTIONS = {
  auto: null,
  '720x576': { width: 720, height: 576 }, // PAL
  '720x480': { width: 720, height: 480 }, // NTSC
  '640x480': { width: 640, height: 480 }
};

export function supported() {
  return !!navigator.mediaDevices?.getUserMedia;
}

// Labels are empty until the user has granted camera access once.
export async function listCameras() {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all
    .filter((d) => d.kind === 'videoinput')
    .map((d, i) => ({ id: d.deviceId, label: d.label || `Cámara ${i + 1}` }));
}

// Grabbers usually name themselves like this: put them first.
const GRABBER = /av to usb|usb2\.0 pc camera|capture|grabber|video|uvc|ms210/i;

export function pickDefault(cams, savedId) {
  if (savedId && cams.some((c) => c.id === savedId)) return savedId;
  return (cams.find((c) => GRABBER.test(c.label)) || cams[0])?.id || '';
}

export async function openCamera({ deviceId, resolution, audio }) {
  const res = RESOLUTIONS[resolution];
  const video = {
    frameRate: { ideal: 60 }, // the device gives its best: analog grabbers 25/30, some webcams 60
    ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    ...(res ? { width: { ideal: res.width }, height: { ideal: res.height } } : {})
  };
  try {
    return await navigator.mediaDevices.getUserMedia({ video, audio: !!audio });
  } catch (e) {
    // The grabber may have no audio interface: retry with video only.
    if (audio && (e.name === 'NotFoundError' || e.name === 'OverconstrainedError')) {
      return navigator.mediaDevices.getUserMedia({ video, audio: false });
    }
    throw e;
  }
}

export function stopStream(stream) {
  stream?.getTracks().forEach((t) => t.stop());
}

export function describeError(e) {
  switch (e?.name) {
    case 'NotAllowedError':
      return 'Permiso de cámara denegado. Actívalo en el candado de la barra de direcciones.';
    case 'NotFoundError':
      return 'No se encuentra ninguna capturadora. Conéctala y pulsa Buscar.';
    case 'NotReadableError':
      return 'La capturadora está ocupada por otra aplicación. Ciérrala y vuelve a intentarlo.';
    case 'OverconstrainedError':
      return 'La capturadora no admite esa resolución. Prueba con «Automática».';
    default:
      return e?.message || 'No se pudo abrir la capturadora.';
  }
}

// "No signal" check: grabbers show a flat blue or black frame without an AV signal.
// Samples a tiny copy of the frame and looks at how much the pixels vary.
// Returns null (no frame yet), 'none' (flat frame: no signal), 'noise' (picture without colour:
// analog static, the receiver hears no video) or 'good' (a real colour picture).
export function createSignalProbe() {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 24;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return (video) => {
    if (!video || video.readyState < 2 || !video.videoWidth) return null;
    ctx.drawImage(video, 0, 0, 32, 24);
    const d = ctx.getImageData(0, 0, 32, 24).data;
    let sum = 0;
    let sum2 = 0;
    let chroma = 0;
    const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const y = 0.299 * r + 0.587 * g + 0.114 * b;
      sum += y;
      sum2 += y * y;
      chroma += Math.max(r, g, b) - Math.min(r, g, b);
    }
    const mean = sum / n;
    const variance = sum2 / n - mean * mean;
    if (variance <= 12) return 'none';
    // Analog static is black and white; real FPV video measured 19+ (median ~58) on this scale.
    return chroma / n < 10 ? 'noise' : 'good';
  };
}
