// Recording (MediaRecorder) and snapshots, saved as downloads (in the Android app, by the app).
import { isNative, saveNative } from './native.js';

// MP4 first: it opens in any phone, editor or video player. WebM where the browser can't (Firefox).
const AV_TYPES = [
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4;codecs=avc1,opus',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus'
];

const TYPES = [
  'video/mp4;codecs=avc1',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
  'video/mp4'
];

export function recordingSupported() {
  return typeof MediaRecorder !== 'undefined';
}

export function pickType(withAudio) {
  const list = withAudio ? [...AV_TYPES, 'video/webm', 'video/mp4'] : TYPES;
  return list.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
}

export function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function download(blob, name) {
  if (isNative) {
    saveNative(blob, name).catch(() => {});
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function startRecording(stream) {
  const mimeType = pickType(stream.getAudioTracks().length > 0);
  const rec = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 4_000_000 } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    const type = rec.mimeType || mimeType || 'video/webm';
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    download(new Blob(chunks, { type }), `monitor-fpv-${stamp()}.${ext}`);
  };
  rec.start(1000);
  return rec;
}

export function stopRecording(rec) {
  if (rec && rec.state !== 'inactive') rec.stop();
}

// Snapshot of the raw frame, without the on-screen picture adjustments.
export function snapshot(video) {
  if (!video?.videoWidth) return;
  const c = document.createElement('canvas');
  c.width = video.videoWidth;
  c.height = video.videoHeight;
  c.getContext('2d').drawImage(video, 0, 0);
  c.toBlob((b) => b && download(b, `monitor-fpv-${stamp()}.png`), 'image/png');
}
