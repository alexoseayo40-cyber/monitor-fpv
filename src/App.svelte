<script>
  import { onMount, untrack } from 'svelte';
  import VideoStage from './ui/VideoStage.svelte';
  import SidePanel from './ui/SidePanel.svelte';
  import StatusBar from './ui/StatusBar.svelte';
  import Icon from './ui/Icon.svelte';
  import { loadPrefs, savePrefs, DEFAULTS } from './lib/prefs.js';
  import {
    supported, listCameras, pickDefault, openCamera, stopStream, describeError, createSignalProbe,
    createRepeatProbe, watchDevices
  } from './lib/camera.js';
  import { recordingSupported, startRecording, stopRecording, snapshot } from './lib/recorder.js';
  import { createReplay } from './lib/replay.js';
  import { unlock, alertSignal } from './lib/alerts.js';

  let prefs = $state(loadPrefs());
  let cameras = $state([]);
  let stream = $state(null);
  let status = $state('idle'); // idle | opening | live | lost | error
  let error = $state('');
  let panelOpen = $state(false);
  let chromeVisible = $state(true);
  let video = $state(null);
  let size = $state('');
  let fps = $state(0);
  let distinct = $state(null); // new pictures per second, measured while «Forzar 60 fps» is on
  let signal = $state(null);
  let quality = $state(null);
  let recorder = $state(null);
  let recSeconds = $state(null);
  let fullscreen = $state(false);
  let replay = $state.raw(null);
  let replaySeconds = $state(0);
  let frozen = $state(null); // canvas with the last good picture, shown while the signal is gone
  let frozenAt = $state('');
  let flightSeconds = $state(null);
  let notice = $state('');

  const canRecord = recordingSupported();
  const canPip = typeof document !== 'undefined' && !!document.pictureInPictureEnabled;
  const probe = createSignalProbe();
  let wakeLock = null;
  let openSeq = 0;

  // Save settings whenever any of them changes.
  $effect(() => savePrefs($state.snapshot(prefs)));

  // Re-open the stream when the source settings change (only once it has been started).
  let openedKey = '';
  const sourceKey = () => `${prefs.deviceId}|${prefs.resolution}|${prefs.audio}|${prefs.force60}`;
  $effect(() => {
    const key = sourceKey();
    untrack(() => {
      if (key !== openedKey && ['live', 'lost', 'error'].includes(status)) start();
    });
  });

  // Instant replay runs while the picture is live.
  $effect(() => {
    if (status !== 'live' || !stream || !prefs.replay || !canRecord) return;
    let r;
    try {
      r = createReplay(stream);
    } catch {
      return;
    }
    replay = r;
    return () => {
      r.stop();
      if (replay === r) replay = null;
    };
  });

  function saveReplay() {
    if (replay?.save()) flash(`Repetición guardada (${replaySeconds} s)`);
  }

  async function togglePip() {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (video) await video.requestPictureInPicture();
    } catch {
      flash('La imagen flotante no está disponible aquí.');
    }
  }

  let noticeTimer;
  function flash(text) {
    notice = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (notice = ''), 2500);
  }

  // Last good pictures: a short ring, refreshed every check while the picture is clean.
  // The frozen frame is the oldest one (~0.75 s before the last clean read), so the frames
  // where the picture is already breaking up are skipped.
  const RING = 4;
  const ring = Array.from({ length: RING }, () => ({ canvas: document.createElement('canvas'), at: null }));
  let ringNext = 0;
  function keepFrame() {
    if (!video?.videoWidth) return;
    const slot = ring[ringNext];
    if (slot.canvas.width !== video.videoWidth || slot.canvas.height !== video.videoHeight) {
      slot.canvas.width = video.videoWidth;
      slot.canvas.height = video.videoHeight;
    }
    slot.canvas.getContext('2d').drawImage(video, 0, 0);
    slot.at = new Date();
    ringNext = (ringNext + 1) % RING;
  }
  function frozenSlot() {
    // Until the ring has filled up once, slot 0 is the oldest.
    const oldest = ring[ringNext].at ? ring[ringNext] : ring[0];
    return oldest.at ? oldest : null;
  }

  // Signal state with a little hysteresis: 2 bad reads (0.5 s) to call it lost.
  let badReads = 0;
  let flightStart = null;
  let lostAt = null;
  function checkSignal() {
    const before = signal;
    if (status !== 'live') {
      signal = null;
      quality = null;
    } else {
      const read = probe(video);
      if (read === 'good' || read === 'noise') {
        badReads = 0;
        signal = true;
        if (read === 'good') keepFrame();
      } else if (read === 'none' && ++badReads >= 2) {
        signal = false;
      }
      quality = probe.quality;
    }
    // Only alert on a real change between picture and no picture (not when connecting).
    if ((before === true && signal === false) || (before === false && signal === true)) {
      alertSignal(signal === false, { sound: prefs.lossSound, vibrate: prefs.lossVibrate });
    }
    const gone = status === 'lost' || (status === 'live' && signal === false);
    const slot = gone && prefs.freezeOnLoss ? frozenSlot() : null;
    if (slot && !frozen) {
      frozen = slot.canvas;
      frozenAt = slot.at.toLocaleTimeString('es-ES');
    } else if (!slot && frozen) {
      frozen = null;
    }
    // Flight timer: runs while there is a picture; a gap over 5 s starts a new flight.
    const now = Date.now();
    if (signal === true) {
      if (!flightStart || (lostAt && now - lostAt > 5000)) flightStart = now;
      lostAt = null;
      flightSeconds = Math.floor((now - flightStart) / 1000);
    } else if (flightStart && !lostAt) {
      lostAt = now;
    }
  }

  async function refreshCameras() {
    try {
      cameras = await listCameras();
    } catch {
      cameras = [];
    }
    // Before the first permission grant ids are blank: keep the saved choice untouched.
    if (!cameras.some((c) => c.id)) return;
    const id = pickDefault(cameras, prefs.deviceId);
    if (id !== prefs.deviceId) prefs.deviceId = id;
  }

  async function start() {
    unlock();
    if (!supported()) {
      status = 'error';
      error = 'Este navegador no permite usar cámaras. Usa Chrome o Edge con HTTPS.';
      return;
    }
    const seq = ++openSeq;
    const want = { deviceId: prefs.deviceId, resolution: prefs.resolution, audio: prefs.audio, force60: prefs.force60 };
    stopRec();
    stopStream(stream);
    stream = null;
    status = 'opening';
    error = '';
    try {
      const s = await openCamera(want);
      if (seq !== openSeq) return stopStream(s); // a newer open won
      const track = s.getVideoTracks()[0];
      track?.addEventListener('ended', () => {
        if (stream === s) {
          stopRec();
          status = 'lost';
          error = 'Capturadora desconectada. Vuelve a conectarla.';
        }
      });
      stream = s;
      const st = track?.getSettings?.() || {};
      size = st.width ? `${st.width}×${st.height}` : '';
      // Ids and labels become readable after the first grant: pick the grabber if nothing was chosen.
      await refreshCameras();
      if (seq !== openSeq) return;
      if (!prefs.deviceId && st.deviceId) prefs.deviceId = st.deviceId;
      openedKey = `${st.deviceId || want.deviceId}|${want.resolution}|${want.audio}|${want.force60}`;
      // Settings changed while opening, or a better device was found: open again.
      if (sourceKey() !== openedKey) return start();
      status = 'live';
      keepAwake();
    } catch (e) {
      if (seq !== openSeq) return;
      status = 'error';
      error = describeError(e);
    }
  }

  async function keepAwake() {
    try {
      if ('wakeLock' in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => (wakeLock = null));
      }
    } catch {
      /* not allowed here: the screen may dim */
    }
  }

  function toggleRec() {
    if (recorder) return stopRec();
    if (status !== 'live' || !stream) return;
    try {
      recorder = startRecording(stream);
      recSeconds = 0;
    } catch {
      recorder = null;
      error = 'No se pudo empezar a grabar en este navegador.';
    }
  }

  function stopRec() {
    if (!recorder) return;
    stopRecording(recorder);
    recorder = null;
    recSeconds = null;
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      /* iOS and some webviews have no fullscreen API */
    }
  }

  function resetPrefs() {
    Object.assign(prefs, { ...DEFAULTS, deviceId: prefs.deviceId });
  }

  // Hide the overlay buttons after 3 s without input while the picture is live.
  let hideTimer;
  function poke() {
    chromeVisible = true;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (status === 'live' && !panelOpen) chromeVisible = false;
    }, 3000);
  }

  function onKey(e) {
    if (e.target.closest?.('input, select')) return;
    const k = e.key.toLowerCase();
    if (k === 'm') panelOpen = !panelOpen;
    else if (k === 'f') toggleFullscreen();
    else if (k === 'r') toggleRec();
    else if (k === 's' && status === 'live') snapshot(video);
    else if (k === 'g') prefs.goggles = !prefs.goggles;
    else if (k === 'b' && replay) saveReplay();
    else if (k === 'p' && canPip) togglePip();
    else if (k === 'escape') panelOpen = false;
    else return;
    poke();
  }

  // Frame counter (requestVideoFrameCallback where available).
  // With «Forzar 60 fps» it also counts how many frames are really new pictures.
  let frames = 0;
  let fresh = 0;
  $effect(() => {
    const v = video;
    const measure = prefs.force60;
    if (!v || !('requestVideoFrameCallback' in v)) return;
    const isNew = measure ? createRepeatProbe() : null;
    let id;
    const tick = () => {
      frames++;
      if (isNew?.(v)) fresh++;
      id = v.requestVideoFrameCallback(tick);
    };
    id = v.requestVideoFrameCallback(tick);
    return () => v.cancelVideoFrameCallback(id);
  });

  onMount(() => {
    refreshCameras();
    const onDevices = async () => {
      await refreshCameras();
      // Plugged back in: pick it up again by itself.
      if (status === 'lost' && cameras.some((c) => c.id === prefs.deviceId)) start();
    };
    const unwatch = watchDevices(onDevices);

    const onFs = () => (fullscreen = !!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    const onVis = () => document.visibilityState === 'visible' && status === 'live' && keepAwake();
    document.addEventListener('visibilitychange', onVis);

    const timer = setInterval(() => {
      fps = frames;
      distinct = prefs.force60 && status === 'live' ? fresh : null;
      frames = 0;
      fresh = 0;
      if (recSeconds !== null) recSeconds++;
      if (stream && video?.videoWidth) size = `${video.videoWidth}×${video.videoHeight}`;
      replaySeconds = replay?.available() ?? 0;
    }, 1000);
    const signalTimer = setInterval(checkSignal, 250);

    poke();
    return () => {
      unwatch();
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('visibilitychange', onVis);
      clearInterval(timer);
      clearInterval(signalTimer);
      stopRec();
      stopStream(stream);
    };
  });
</script>

<svelte:window onkeydown={onKey} onpointermove={poke} onpointerdown={poke} />

<main class:hide-cursor={!chromeVisible}>
  <VideoStage {stream} {prefs} {frozen}
    onvideo={(v) => (video = v)} />

  {#if status !== 'live'}
    <div class="center" class:low={!!frozen}>
      <div class="card">
        <h1>Monitor FPV</h1>
        {#if error}
          <p class="err">{error}</p>
        {:else if status === 'opening'}
          <p>Conectando con la capturadora…</p>
        {:else}
          <p>Conecta la capturadora USB a la salida AV de tus gafas o receptor y pulsa Conectar.</p>
        {/if}
        <button class="primary" disabled={status === 'opening'} onclick={start}>
          {status === 'idle' ? 'Conectar' : 'Reintentar'}
        </button>
      </div>
    </div>
  {:else if prefs.noSignalAlert && signal === false}
    <div class="center nosignal">
      <div>SIN SEÑAL{#if frozen}<small>Última imagen · {frozenAt}</small>{/if}</div>
    </div>
  {/if}

  {#if notice}<div class="notice" role="status">{notice}</div>{/if}

  <div class="overlay" class:hidden={!chromeVisible}>
    <StatusBar {status} {size} {fps} {distinct} {recSeconds} {signal}
      quality={prefs.qualityMeter ? quality : null}
      flightSeconds={prefs.flightTimer ? flightSeconds : null} />
    <div class="actions">
      {#if status === 'live'}
        <button class="icon" class:recording={!!recorder} disabled={!canRecord} onclick={toggleRec}
          aria-label={recorder ? 'Parar grabación' : 'Grabar'}><Icon name={recorder ? 'stop' : 'rec'} /></button>
        <button class="icon" onclick={() => snapshot(video)} aria-label="Captura"><Icon name="snap" /></button>
        {#if replay}
          <button class="icon" onclick={saveReplay} aria-label="Guardar repetición"
            title="Guardar los últimos {replaySeconds} s"><Icon name="replay" /></button>
        {/if}
        {#if canPip}
          <button class="icon" onclick={togglePip} aria-label="Imagen flotante"><Icon name="pip" /></button>
        {/if}
      {/if}
      <button class="icon" onclick={toggleFullscreen} aria-label="Pantalla completa">
        <Icon name={fullscreen ? 'exit' : 'full'} /></button>
      <button class="icon" onclick={() => (panelOpen = !panelOpen)} aria-label="Ajustes"><Icon name="menu" /></button>
    </div>
  </div>

  {#if panelOpen}
    <SidePanel
      bind:prefs
      {cameras}
      live={status === 'live'}
      recording={!!recorder}
      {canRecord}
      onrefresh={refreshCameras}
      onrecord={toggleRec}
      onsnapshot={() => snapshot(video)}
      onclose={() => (panelOpen = false)}
      onreset={resetPrefs}
      {replaySeconds}
      onreplay={replay ? saveReplay : null}
    />
  {/if}
</main>

<style>
  main { position: fixed; inset: 0; }
  main.hide-cursor { cursor: none; }
  .center { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; }
  .card {
    pointer-events: auto;
    max-width: 360px;
    margin: 16px;
    padding: 24px;
    text-align: center;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 16px;
  }
  .card h1 { margin: 0 0 8px; font-size: 20px; }
  .card p { color: var(--muted); line-height: 1.45; }
  .card .err { color: var(--bad); }
  .center.low { place-items: end center; padding-bottom: 24px; }
  .nosignal small {
    display: block;
    margin-top: 6px;
    font-size: 14px;
    font-weight: 500;
    letter-spacing: 0.04em;
    color: var(--text);
    text-align: center;
  }
  .notice {
    position: absolute;
    left: 50%;
    bottom: calc(20px + env(safe-area-inset-bottom));
    transform: translateX(-50%);
    padding: 8px 14px;
    border-radius: 999px;
    background: var(--panel);
    border: 1px solid var(--line);
    font-size: 14px;
  }
  .nosignal {
    font-size: clamp(24px, 6vw, 56px);
    font-weight: 700;
    letter-spacing: 0.2em;
    color: var(--accent);
    text-shadow: 0 2px 12px #000;
  }
  .overlay {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    padding: calc(10px + env(safe-area-inset-top)) 12px 10px;
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 8px;
    transition: opacity 0.3s;
  }
  .overlay.hidden { opacity: 0; pointer-events: none; }
  .actions { display: flex; gap: 6px; }
  .actions :global(button) { background: rgba(19, 22, 27, 0.8); backdrop-filter: blur(6px); }
  .actions :global(button.recording) { color: var(--bad); border-color: var(--bad); }
</style>
