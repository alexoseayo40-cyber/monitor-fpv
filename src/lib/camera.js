// UVC capture devices through the browser's camera API (getUserMedia).
// A USB AV grabber (e.g. MacroSilicon MS2106, "AV TO USB2.0") shows up as an ordinary webcam.
// In the Android app the native plugin reads the grabber instead (see native.js).
import { isNative, listNativeCameras, openNativeCamera, watchNativeDevices } from './native.js';

export const RESOLUTIONS = {
  auto: null,
  '720x576': { width: 720, height: 576 }, // PAL
  '720x480': { width: 720, height: 480 }, // NTSC
  '640x480': { width: 640, height: 480 }
};

export function supported() {
  return isNative || !!navigator.mediaDevices?.getUserMedia;
}

// Labels are empty until the user has granted camera access once.
export async function listCameras() {
  if (isNative) return listNativeCameras();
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

// Calls cb when capture devices are plugged in or out. Returns an unsubscribe function.
export function watchDevices(cb) {
  if (isNative) return watchNativeDevices(cb);
  const md = navigator.mediaDevices;
  md?.addEventListener?.('devicechange', cb);
  return () => md?.removeEventListener?.('devicechange', cb);
}

export async function openCamera({ deviceId, resolution, audio, force60 }) {
  if (isNative) return openNativeCamera(deviceId); // the card's own mode (640x480 MJPEG, 30 fps)
  const res = RESOLUTIONS[resolution] || (force60 ? RESOLUTIONS['640x480'] : null);
  const video = {
    // The device gives its best: analog grabbers 25/30, some webcams 60. "Force 60" demands the
    // grabber's 60 fps mode, which some chips fill with one field per frame (real 50/60 motion).
    frameRate: force60 ? { min: 50, ideal: 60 } : { ideal: 60 },
    ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    ...(res ? { width: { ideal: res.width }, height: { ideal: res.height } } : {})
  };
  try {
    return await navigator.mediaDevices.getUserMedia({ video, audio: !!audio });
  } catch (e) {
    if (force60 && e.name === 'OverconstrainedError') {
      const err = new Error('La capturadora no ofrece 60 fps a esta resolución. Desactiva «Forzar 60 fps» o prueba 640 × 480.');
      err.name = 'Force60Error';
      throw err;
    }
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

// Tells real new pictures from repeated ones: compares a small copy of each frame with the last.
// A repeated frame from the grabber is a copy, so (almost) no pixel changes; analog noise alone
// changes some.
export function createRepeatProbe() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 48;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let prev = null;
  return (video) => {
    ctx.drawImage(video, 0, 0, 64, 48);
    const d = ctx.getImageData(0, 0, 64, 48).data;
    let changed = 0;
    if (prev) for (let i = 1; i < d.length; i += 4) if (Math.abs(d[i] - prev[i]) > 3) changed++;
    prev = d;
    return changed >= 3; // true = a new picture
  };
}

// "No signal" check: grabbers show a flat blue or black frame without an AV signal.
// Samples a tiny copy of the frame and looks at how much the pixels vary.
// Returns null (no frame yet), 'none' (flat frame: no signal), 'noise' (picture without colour:
// analog static, the receiver hears no video) or 'good' (a real colour picture).
// probe.quality is an estimate of the picture quality, 0-100 (null without a picture), for aiming
// the antenna: weak analog video loses colour and fills with fine grain (pixel-to-pixel jumps).
export function createSignalProbe() {
  const W = 64;
  const H = 48;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const clamp01 = (x) => Math.min(1, Math.max(0, x));
  let smooth = null;
  const probe = (video) => {
    if (!video || video.readyState < 2 || !video.videoWidth) {
      probe.quality = smooth = null;
      return null;
    }
    ctx.drawImage(video, 0, 0, W, H);
    const d = ctx.getImageData(0, 0, W, H).data;
    let sum = 0;
    let sum2 = 0;
    let chroma = 0;
    let grain = 0;
    let prevY = 0;
    const n = d.length / 4;
    for (let i = 0, px = 0; i < d.length; i += 4, px++) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const y = 0.299 * r + 0.587 * g + 0.114 * b;
      sum += y;
      sum2 += y * y;
      chroma += Math.max(r, g, b) - Math.min(r, g, b);
      if (px % W) grain += Math.abs(y - prevY);
      prevY = y;
    }
    const mean = sum / n;
    const variance = sum2 / n - mean * mean;
    chroma /= n;
    grain /= n - H;
    let read;
    let q;
    if (variance <= 12) {
      read = 'none';
      q = 0;
    } else {
      // Analog static is black and white; real FPV video measured 19+ (median ~58) on this scale.
      read = chroma < 10 ? 'noise' : 'good';
      // Colour: 10 or less = none, 35+ = full. Grain: up to 12 is a clean picture, 40+ is static.
      q = 100 * clamp01((chroma - 10) / 25) * clamp01(1 - (grain - 12) / 28);
    }
    smooth = smooth === null ? q : smooth * 0.8 + q * 0.2;
    probe.quality = Math.round(smooth);
    return read;
  };
  probe.quality = null;
  return probe;
}
