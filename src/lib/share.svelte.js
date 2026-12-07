// Android app: let other phones on the same wifi (or on this phone's hotspot) watch the picture.
// The native plugin serves a viewer page; here we only start/stop it and keep its state.
import { registerPlugin } from '@capacitor/core';
import { isNative } from './native.js';

const Uvc = isNative ? registerPlugin('Uvc') : null;

export const share = $state({ on: false, urls: [], viewers: 0, error: '' });

if (Uvc) Uvc.addListener('viewers', (e) => (share.viewers = e.count));

export async function startShare() {
  share.error = '';
  try {
    const r = await Uvc.shareStart();
    share.urls = r.urls || [];
    share.on = true;
  } catch (e) {
    share.error = e?.message || 'No se pudo compartir.';
  }
}

export async function stopShare() {
  await Uvc?.shareStop().catch(() => {});
  Object.assign(share, { on: false, urls: [], viewers: 0 });
}
