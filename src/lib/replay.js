// Instant replay: always keeps roughly the last 30-60 s of video, ready to save.
// Two recorders run staggered by half a cycle and each restarts every cycle, so at any moment one of them
// holds between 30 and 60 s of the latest picture as a complete, playable file.
import { pickType, download, stamp } from './recorder.js';

const CYCLE_MS = 60_000;

export function createReplay(stream) {
  const withAudio = stream.getAudioTracks().length > 0;
  const mimeType = pickType(withAudio);
  const slots = [null, null]; // { rec, chunks, startedAt, keep, timer }
  let firstTimer;
  let stopped = false;

  function begin(i) {
    if (stopped) return;
    let rec;
    try {
      rec = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 2_500_000 } : undefined);
    } catch {
      return; // stream gone: the app stops the replay when the picture goes
    }
    const slot = { rec, chunks: [], startedAt: performance.now(), keep: false };
    rec.ondataavailable = (e) => e.data.size && slot.chunks.push(e.data);
    rec.onstop = () => {
      if (slot.keep) save(slot);
    };
    try {
      rec.start(1000);
    } catch {
      return;
    }
    clearTimeout(slots[i]?.timer);
    slot.timer = setTimeout(() => cycle(i), CYCLE_MS);
    slots[i] = slot;
  }

  // Each slot starts over one cycle after its own start; the old take is dropped.
  function cycle(i) {
    const old = slots[i];
    if (old && old.rec.state !== 'inactive') old.rec.stop();
    begin(i);
  }

  function save(slot) {
    const type = slot.rec.mimeType || mimeType || 'video/webm';
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    download(new Blob(slot.chunks, { type }), `monitor-fpv-repeticion-${stamp()}.${ext}`);
  }

  begin(0);
  firstTimer = setTimeout(() => begin(1), CYCLE_MS / 2);

  return {
    // Seconds of video the next save will contain.
    available() {
      const live = slots.filter((s) => s && s.rec.state === 'recording');
      if (!live.length) return 0;
      return Math.round((performance.now() - Math.min(...live.map((s) => s.startedAt))) / 1000);
    },
    // Save the longest running slot and start it again.
    save() {
      const live = slots
        .map((s, i) => ({ s, i }))
        .filter(({ s }) => s && s.rec.state === 'recording')
        .sort((a, b) => a.s.startedAt - b.s.startedAt);
      if (!live.length) return false;
      const { s, i } = live[0];
      s.keep = true;
      s.rec.stop();
      begin(i);
      return true;
    },
    stop() {
      stopped = true;
      clearTimeout(firstTimer);
      slots.forEach((s) => {
        if (!s) return;
        clearTimeout(s.timer);
        if (s.rec.state !== 'inactive') s.rec.stop();
      });
    }
  };
}
