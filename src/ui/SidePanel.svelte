<script>
  // All settings in one collapsible panel.
  import Icon from './Icon.svelte';
  import { isNative } from '../lib/native.js';
  import SharePanel from './SharePanel.svelte';

  let { prefs = $bindable(), cameras, live, recording, canRecord, onrefresh, onrecord, onsnapshot, onclose, onreset,
    replaySeconds = 0, onreplay = null } = $props();
</script>

<aside class="panel" aria-label="Ajustes">
  <header>
    <strong>Monitor FPV</strong>
    <button class="icon" onclick={onclose} aria-label="Cerrar panel"><Icon name="close" /></button>
  </header>

  <section>
    <h3>Fuente</h3>
    <label>
      <span>Capturadora</span>
      <div class="row">
        <select bind:value={prefs.deviceId}>
          {#if !cameras.length}<option value="">Ninguna detectada</option>{/if}
          {#each cameras as c (c.id)}<option value={c.id}>{c.label}</option>{/each}
        </select>
        <button class="icon" onclick={onrefresh} aria-label="Buscar capturadoras"><Icon name="refresh" /></button>
      </div>
    </label>
    <!-- The Android app uses the card's own mode: these only apply in the browser. -->
    {#if !isNative}
      <label>
        <span>Resolución</span>
        <select bind:value={prefs.resolution}>
          <option value="auto">Automática</option>
          <option value="720x576">720 × 576 (PAL)</option>
          <option value="720x480">720 × 480 (NTSC)</option>
          <option value="640x480">640 × 480</option>
        </select>
      </label>
      <label class="check"><input type="checkbox" bind:checked={prefs.audio} /> Audio de la capturadora</label>
      <label class="check"><input type="checkbox" bind:checked={prefs.force60} /> Forzar 60 fps (prueba)</label>
      {#if prefs.force60}
        <p class="hint">Pide el modo de 60 fps de la capturadora. Arriba verás cuántas imágenes son distintas: si son unas 60 con el dron moviéndose, es fluidez real; si son 30, repite imágenes.</p>
      {/if}
    {/if}
  </section>

  <section>
    <h3>Vista</h3>
    <div class="seg" role="group" aria-label="Proporción">
      <button aria-pressed={prefs.aspect === '4:3'} onclick={() => (prefs.aspect = '4:3')}>4:3</button>
      <button aria-pressed={prefs.aspect === '16:9'} onclick={() => (prefs.aspect = '16:9')}>16:9</button>
    </div>
    <div class="seg" role="group" aria-label="Encaje">
      <button aria-pressed={prefs.fit === 'contain'} onclick={() => (prefs.fit = 'contain')}>Ajustar</button>
      <button aria-pressed={prefs.fit === 'cover'} onclick={() => (prefs.fit = 'cover')}>Recortar</button>
      <button aria-pressed={prefs.fit === 'fill'} onclick={() => (prefs.fit = 'fill')}>Estirar</button>
    </div>
    <label class="check"><input type="checkbox" bind:checked={prefs.noSignalAlert} /> Avisar si no hay señal</label>
    <label class="check"><input type="checkbox" bind:checked={prefs.lossSound} /> Pitido al perder o recuperar la señal</label>
    <label class="check"><input type="checkbox" bind:checked={prefs.lossVibrate} /> Vibrar al perder o recuperar la señal</label>
    <label class="check"><input type="checkbox" bind:checked={prefs.qualityMeter} /> Medidor de calidad de imagen (para orientar la antena)</label>
    <label class="check"><input type="checkbox" bind:checked={prefs.freezeOnLoss} /> Congelar la última imagen al perder la señal</label>
    <label class="check"><input type="checkbox" bind:checked={prefs.flightTimer} /> Cronómetro de vuelo</label>
  </section>

  <section>
    <h3>Imagen</h3>
    <label><span>Brillo <em>{prefs.brightness}%</em></span><input type="range" min="50" max="150" bind:value={prefs.brightness} /></label>
    <label><span>Contraste <em>{prefs.contrast}%</em></span><input type="range" min="50" max="150" bind:value={prefs.contrast} /></label>
    <label><span>Saturación <em>{prefs.saturation}%</em></span><input type="range" min="0" max="200" bind:value={prefs.saturation} /></label>
  </section>

  <section>
    <h3>Modo gafas</h3>
    <label class="check"><input type="checkbox" bind:checked={prefs.goggles} /> Dos imágenes lado a lado</label>
    {#if prefs.goggles}
      <label><span>Tamaño <em>{prefs.gogglesSize}%</em></span><input type="range" min="50" max="100" bind:value={prefs.gogglesSize} /></label>
      <label><span>Separación <em>{prefs.gogglesSpacing} px</em></span><input type="range" min="-200" max="200" bind:value={prefs.gogglesSpacing} /></label>
    {/if}
  </section>

  <section>
    <h3>Grabar</h3>
    <div class="row">
      <button class:primary={!recording} disabled={!live || !canRecord} onclick={onrecord}>
        <Icon name={recording ? 'stop' : 'rec'} /> {recording ? 'Parar' : 'Grabar'}
      </button>
      <button disabled={!live} onclick={onsnapshot}><Icon name="snap" /> Captura</button>
    </div>
    <p class="hint">Se guardan en Descargas. Brillo y contraste no se aplican a la grabación.</p>
    <label class="check"><input type="checkbox" bind:checked={prefs.replay} disabled={!canRecord} /> Repetición instantánea</label>
    {#if prefs.replay}
      <button disabled={!onreplay} onclick={onreplay}><Icon name="replay" /> Guardar últimos {replaySeconds} s</button>
      <p class="hint">Guarda siempre entre 30 y 60 s de lo último recibido. Usa algo más de CPU.</p>
    {/if}
  </section>

  {#if isNative}<SharePanel />{/if}

  <section>
    <h3>Atajos</h3>
    <p class="hint">M menú · F pantalla completa · R grabar · S captura · B repetición · P imagen flotante · G gafas</p>
    <button onclick={onreset}>Restablecer ajustes</button>
  </section>

  <footer>
    Basado en las ideas de <a href="https://github.com/gilankpam/kepyur" target="_blank" rel="noopener">kepyur</a>.
    <a href="https://github.com/alexoseayo40-cyber/monitor-fpv" target="_blank" rel="noopener">Código</a>
  </footer>
</aside>

<style>
  .panel {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(320px, 100%);
    overflow-y: auto;
    background: var(--panel);
    border-left: 1px solid var(--line);
    padding: 12px 16px calc(16px + env(safe-area-inset-bottom));
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  header { display: flex; align-items: center; justify-content: space-between; }
  section { display: flex; flex-direction: column; gap: 10px; }
  h3 { margin: 0; font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); }
  label { display: flex; flex-direction: column; gap: 6px; }
  label > span { display: flex; justify-content: space-between; }
  em { font-style: normal; color: var(--muted); font-variant-numeric: tabular-nums; }
  label.check { flex-direction: row; align-items: center; gap: 10px; }
  .row { display: flex; gap: 8px; }
  .row > :global(button) { display: inline-flex; align-items: center; gap: 6px; }
  .seg { display: flex; gap: 6px; }
  .seg button { flex: 1; }
  button:disabled { opacity: 0.4; cursor: default; }
  .hint { margin: 0; font-size: 13px; color: var(--muted); }
  footer { margin-top: auto; font-size: 12px; color: var(--muted); }
  footer a { color: var(--accent); }
</style>
