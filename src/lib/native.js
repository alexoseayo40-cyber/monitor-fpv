// Android app: the browser engine can't see USB capture cards, so the app's native "Uvc" plugin
// reads the card and streams JPEG frames over a local socket (4-byte length + JPEG, repeated).
// Here they are painted on a canvas whose captureStream() stands in for a camera stream, so the
// rest of the app (signal check, recording, replay, snapshot) works unchanged.
import { Capacitor, registerPlugin } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();
const Uvc = isNative ? registerPlugin('Uvc') : null;

export async function listNativeCameras() {
  const { devices } = await Uvc.list();
  return devices.map((d) => ({ id: d.id, label: d.label }));
}

export function watchNativeDevices(cb) {
  const handle = Uvc.addListener('devicechange', cb);
  return () => handle.then((h) => h.remove());
}

export async function openNativeCamera(deviceId) {
  let info;
  try {
    info = await Uvc.open({ id: deviceId || '' });
  } catch (e) {
    const err = new Error(e?.message || 'No se pudo abrir la capturadora.');
    err.name = e?.code || 'Error';
    throw err;
  }

  const canvas = document.createElement('canvas');
  canvas.width = info.width;
  canvas.height = info.height;
  const ctx = canvas.getContext('2d');
  const stream = canvas.captureStream();
  const track = stream.getVideoTracks()[0];
  const abort = new AbortController();
  let closed = false;

  const settings = () => ({ deviceId: info.id, width: canvas.width, height: canvas.height });
  track.getSettings = settings;

  const end = () => {
    if (closed) return;
    closed = true;
    abort.abort();
    track.dispatchEvent(new Event('ended'));
  };
  const endedSub = Uvc.addListener('ended', end);

  // Stopping the track (app closes the source) also closes the card.
  const nativeStop = track.stop.bind(track);
  track.stop = () => {
    closed = true;
    abort.abort();
    endedSub.then((h) => h.remove());
    Uvc.close().catch(() => {});
    nativeStop();
  };

  pump(info.url, abort.signal, canvas, ctx).catch(() => {}).finally(() => !closed && end());
  return stream;
}

// Reads the frame stream and paints the newest frame; frames that arrive while one is still
// decoding are dropped rather than queued.
async function pump(url, signal, canvas, ctx) {
  const res = await fetch(url, { signal, cache: 'no-store' });
  if (!res.ok || !res.body) throw new Error('stream');
  const reader = res.body.getReader();
  let buf = new Uint8Array(0);
  let busy = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    const joined = new Uint8Array(buf.length + value.length);
    joined.set(buf);
    joined.set(value, buf.length);
    buf = joined;
    let latest = null;
    while (buf.length >= 4) {
      const n = ((buf[0] << 24) | (buf[1] << 16) | (buf[2] << 8) | buf[3]) >>> 0;
      if (buf.length < 4 + n) break;
      latest = buf.slice(4, 4 + n);
      buf = buf.slice(4 + n);
    }
    if (latest && !busy) {
      busy = true;
      createImageBitmap(new Blob([latest], { type: 'image/jpeg' }))
        .then((bmp) => {
          if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
            canvas.width = bmp.width;
            canvas.height = bmp.height;
          }
          ctx.drawImage(bmp, 0, 0);
          bmp.close();
        })
        .catch(() => {})
        .finally(() => (busy = false));
    }
  }
}

// The web view has no downloads: save files through the app instead (Descargas/Monitor FPV).
export async function saveNative(blob, name) {
  const data = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  return Uvc.save({ name, mime: blob.type || 'application/octet-stream', data });
}
