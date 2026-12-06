<script>
  // Small readout over the picture: link state, resolution, fps, recording time, signal.
  let { status, size, fps, distinct = null, recSeconds, signal, flightSeconds = null } = $props();

  const label = { idle: 'Sin conectar', opening: 'Conectando…', live: 'En directo', lost: 'Desconectada', error: 'Error' };
  const clock = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
</script>

<div class="bar">
  <span class="chip"><i class="dot {status}"></i>{label[status]}</span>
  {#if status === 'live'}
    {#if size}<span class="chip">{size}</span>{/if}
    <span class="chip">{fps} fps{#if distinct !== null} · {distinct} distintas{/if}</span>
    {#if signal === false}<span class="chip warn">Sin señal</span>{/if}
  {/if}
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
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); }
  .dot.live { background: var(--ok); }
  .dot.opening { background: var(--accent); }
  .dot.lost, .dot.error, .dot.rec { background: var(--bad); }
  .dot.rec { animation: blink 1s steps(2) infinite; }
  @keyframes blink { 50% { opacity: 0.2; } }
</style>
