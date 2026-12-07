// Sound and vibration when the signal goes or comes back.
// Browsers only allow sound after a tap, so unlock() is called from the Conectar button.
let ctx = null;

export function unlock() {
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  } catch {
    ctx = null;
  }
}

function tone(freq, start, length) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'square';
  osc.frequency.value = freq;
  const t = ctx.currentTime + start;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + length + 0.02);
}

// lost: two low beeps and a double buzz. back: one short high beep.
export function alertSignal(lost, { sound, vibrate }) {
  if (sound && ctx && ctx.state === 'running') {
    if (lost) {
      tone(440, 0, 0.18);
      tone(330, 0.25, 0.3);
    } else {
      tone(880, 0, 0.12);
    }
  }
  if (vibrate && navigator.vibrate) navigator.vibrate(lost ? [250, 120, 250] : 80);
}
