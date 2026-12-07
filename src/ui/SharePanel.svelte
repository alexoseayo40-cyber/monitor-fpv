<script>
  // "Compartir por wifi": QR and address for other phones (Android app only).
  import { renderSVG } from 'uqr';
  import { share, startShare, stopShare } from '../lib/share.svelte.js';

  let pick = $state(0);
  const url = $derived(share.urls[Math.min(pick, share.urls.length - 1)] || '');
  const qr = $derived(url ? renderSVG(url, { border: 2 }) : '');
</script>

<section>
  <h3>Compartir por wifi</h3>
  {#if !share.on}
    <button onclick={startShare}>Compartir con otros móviles</button>
    <p class="hint">Los demás se conectan a tu misma wifi o a tu punto de acceso, escanean el código y ven el vídeo en su navegador. No hace falta internet.</p>
  {:else}
    {#if url}
      <div class="qr">{@html qr}</div>
      <code>{url.replace('http://', '')}</code>
      {#if share.urls.length > 1}
        <button onclick={() => (pick = (pick + 1) % share.urls.length)}>Otra red ({pick + 1}/{share.urls.length})</button>
      {/if}
    {:else}
      <p class="hint">No estás en ninguna wifi. Activa el punto de acceso del móvil, conéctalos a él y vuelve a pulsar Compartir.</p>
    {/if}
    <p class="hint">{share.viewers === 1 ? '1 persona viendo' : `${share.viewers} personas viendo`} · máximo 6</p>
    <button onclick={stopShare}>Dejar de compartir</button>
  {/if}
  {#if share.error}<p class="hint err">{share.error}</p>{/if}
</section>

<style>
  section { display: flex; flex-direction: column; gap: 10px; }
  h3 { margin: 0; font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); }
  .hint { margin: 0; font-size: 13px; color: var(--muted); }
  .err { color: var(--bad); }
  .qr { background: #fff; border-radius: 10px; padding: 6px; width: 200px; align-self: center; }
  .qr :global(svg) { display: block; width: 100%; height: auto; }
  code { align-self: center; font-size: 13px; user-select: all; word-break: break-all; text-align: center; }
</style>
