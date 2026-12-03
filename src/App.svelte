<script>
  import { onMount, untrack } from 'svelte';
  import VideoStage from './ui/VideoStage.svelte';
  import SidePanel from './ui/SidePanel.svelte';
  import StatusBar from './ui/StatusBar.svelte';
  import Icon from './ui/Icon.svelte';
  import { loadPrefs, savePrefs, DEFAULTS } from './lib/prefs.js';
  import {
    supported, listCameras, pickDefault, openCamera, stopStream, describeError, createSignalProbe
  } from './lib/camera.js';
  import { recordingSupported, startRecording, stopRecording, snapshot } from './lib/recorder.js';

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
  let signal = $state(null);
  let recorder = $state(null);
  let recSeconds = $state(null);
  let fullscreen = $state(false);

  const canRecord = recordingSupported();
  const probe = createSignalProbe();
  let wakeLock = null;
  let openSeq = 0;

  // Save settings whenever any of them changes.
  $effect(() => savePrefs($state.snapshot(prefs)));

  // Re-open the stream when the source settings change (only once it has been started).
  let openedKey = '';
  const sourceKey = () => `${prefs.deviceId}|${prefs.resolution}|${prefs.audio}`;
  $effect(() => {
    const key = sourceKey();
    untrack(() => {
      if (key !== openedKey && ['live', 'lost', 'error'].includes(status)) start();
    });
  });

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
    if (!supported()) {
      status = 'error';
      error = 'Este navegador no permite usar cámaras. Usa Chrome o Edge con HTTPS.';
      return;
    }
    const seq = ++openSeq;
    const want = { deviceId: prefs.deviceId, resolution: prefs.resolution, audio: prefs.audio };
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
      openedKey = `${st.deviceId || want.deviceId}|${want.resolution}|${want.audio}`;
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
    else if (k === 'escape') panelOpen = false;
    else return;
    poke();
  }

  // Frame counter (requestVideoFrameCallback where available).
  let frames = 0;
  $effect(() => {
    const v = video;
    if (!v || !('requestVideoFrameCallback' in v)) return;
    let id;
    const tick = () => {
      frames++;
      id = v.requestVideoFrameCallback(tick);
    };
    id = v.requestVideoFrameCallback(tick);
    return () => v.cancelVideoFrameCallback(id);
  });

  onMount(() => {
    refreshCameras();
    const md = navigator.mediaDevices;
    const onDevices = async () => {
      await refreshCameras();
      // Plugged back in: pick it up again by itself.
      if (status === 'lost' && cameras.some((c) => c.id === prefs.deviceId)) start();
    };
    md?.addEventListener?.('devicechange', onDevices);

    const onFs = () => (fullscreen = !!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    const onVis = () => document.visibilityState === 'visible' && status === 'live' && keepAwake();
    document.addEventListener('visibilitychange', onVis);

    const timer = setInterval(() => {
      fps = frames;
      frames = 0;
      if (recSeconds !== null) recSeconds++;
      signal = status === 'live' ? probe(video) : null;
      if (stream && video?.videoWidth) size = `${video.videoWidth}×${video.videoHeight}`;
    }, 1000);

    poke();
    return () => {
      md?.removeEventListener?.('devicechange', onDevices);
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('visibilitychange', onVis);
      clearInterval(timer);
      stopRec();
      stopStream(stream);
    };
  });
</script>

<svelte:window onkeydown={onKey} onpointermove={poke} onpointerdown={poke} />

<main class:hide-cursor={!chromeVisible}>
  <VideoStage {stream} {prefs} onvideo={(v) => (video = v)} />

  {#if status !== 'live'}
    <div class="center">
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
    <div class="center nosignal">SIN SEÑAL</div>
  {/if}

  <div class="overlay" class:hidden={!chromeVisible}>
    <StatusBar {status} {size} {fps} {recSeconds} {signal} />
    <div class="actions">
      {#if status === 'live'}
        <button class="icon" class:recording={!!recorder} disabled={!canRecord} onclick={toggleRec}
          aria-label={recorder ? 'Parar grabación' : 'Grabar'}><Icon name={recorder ? 'stop' : 'rec'} /></button>
        <button class="icon" onclick={() => snapshot(video)} aria-label="Captura"><Icon name="snap" /></button>
      {/if}
      <button class="icon" aria-pressed={prefs.goggles} onclick={() => (prefs.goggles = !prefs.goggles)}
        aria-label="Modo gafas"><Icon name="goggles" /></button>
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
