<script>
  import { share } from '../lib/share.svelte.js';
  // Small readout over the picture: link state, resolution, fps, recording time, signal.
  let { status, size, fps, distinct = null, recSeconds, signal, quality = null, flightSeconds = null } = $props();

  const label = { idle: 'Sin conectar', opening: 'Conectando…', live: 'En directo', lost: 'Desconectada', error: 'Error' };
  const clock = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
</script>

<div class="bar">
  <span class="chip"><i class="dot {status}"></i>{label[status]}</span>
  {#if status === 'live'}
    {#if size}<span class="chip">{size}</span>{/if}
    <span class="chip">{fps} fps{#if distinct !== null} · {distinct} distintas{/if}</span>
    {#if signal === false}<span class="chip warn">Sin señal</span>
    {:else if quality !== null}
      <span class="chip q" title="Calidad estimada de la imagen" style="--q:{quality}">
        <i class="bars"><b class:on={quality > 10}></b><b class:on={quality > 35}></b><b class:on={quality > 60}></b><b class:on={quality > 85}></b></i>{quality}%
      </span>
    {/if}
  {/if}
  {#if share.on}<span class="chip" title="Personas viendo por wifi">📡 {share.viewers}</span>{/if}
  {#if flightSeconds !== null}<span class="chip">⏱ {clock(flightSeconds)}</span>{/if}
  {#if recSeconds !== null}<span class="chip rec"><i class="dot rec"></i>REC {clock(recSeconds)}</span>{/if}
</div>

<style>
  .bar { display: flex; gap: 6px; flex-wrap: wrap; pointer-events: none; }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 999px;
    background: rgba(11, 13, 16, 0.72);
    border: 1px solid var(--line);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    backdrop-filter: blur(6px);
  }
  .chip.warn { color: #111; background: var(--accent); border-color: var(--accent); font-weight: 600; }
  .chip.rec { color: var(--bad); }
  .bars { display: inline-flex; align-items: flex-end; gap: 2px; height: 12px; }
  .bars b { width: 3px; background: var(--line); border-radius: 1px; }
  .bars b:nth-child(1) { height: 25%; }
  .bars b:nth-child(2) { height: 50%; }
  .bars b:nth-child(3) { height: 75%; }
  .bars b:nth-child(4) { height: 100%; }
  .q { --c: color-mix(in srgb, var(--ok) calc(var(--q) * 1%), var(--bad)); }
  .bars b.on { background: var(--c); }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); }
  .dot.live { background: var(--ok); }
  .dot.opening { background: var(--accent); }
  .dot.lost, .dot.error, .dot.rec { background: var(--bad); }
  .dot.rec { animation: blink 1s steps(2) infinite; }
  @keyframes blink { 50% { opacity: 0.2; } }
</style>
