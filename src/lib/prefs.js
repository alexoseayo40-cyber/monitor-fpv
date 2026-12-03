// User settings, kept in localStorage (wrapped: storage can be missing or throw).
const KEY = 'monitor-fpv:prefs';

export const DEFAULTS = {
  deviceId: '',
  resolution: 'auto', // 'auto' | '720x576' | '720x480' | '640x480'
  audio: false,
  aspect: '4:3', // '4:3' | '16:9'
  fit: 'contain', // 'contain' | 'cover' | 'fill'
  goggles: false,
  gogglesSize: 90, // % of half the screen
  gogglesSpacing: 0, // px, extra gap between eyes (can be negative)
  brightness: 100,
  contrast: 100,
  saturation: 100,
  noSignalAlert: true,
  freezeOnLoss: true, // keep the last good picture on screen when the signal goes
  replay: true, // instant replay buffer (one extra video encoder)
  flightTimer: true,
  deinterlace: false, // experimental: 50/60 fields per second
  fieldOrder: 'top' // 'top' | 'bottom'
};

export function loadPrefs() {
  try {
    const raw = localStorage.getItem(KEY);
    return { ...DEFAULTS, ...(raw ? JSON.parse(raw) : {}) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function savePrefs(p) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private mode or quota: settings just won't persist */
  }
}
