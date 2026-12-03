<script>
  // The picture: aspect ratio, fit mode, picture adjustments, goggles (side-by-side) mode,
  // experimental deinterlacing and the frozen last good frame.
  import { createDeinterlacer } from '../lib/deinterlace.js';

  let { stream, prefs, onvideo, frozen = null, deinterlace = false } = $props();

  let main = $state(null);
  let second = $state(null);
  let glCanvas = $state(null);
  let freezeBox = $state(null);

  const ratio = $derived(prefs.aspect === '16:9' ? 16 / 9 : 4 / 3);
  const filter = $derived(
    `brightness(${prefs.brightness}%) contrast(${prefs.contrast}%) saturate(${prefs.saturation}%)`
  );
  const useGl = $derived(deinterlace && !prefs.goggles);

  $effect(() => {
    if (main && main.srcObject !== stream) main.srcObject = stream ?? null;
    if (second && second.srcObject !== stream) second.srcObject = stream ?? null;
  });

  $effect(() => onvideo?.(main));

  // One WebGL deinterlacer per canvas, released with it; it follows the main video while shown.
  let dl = $state.raw(null);
  $effect(() => {
    if (!glCanvas) return;
    const d = createDeinterlacer(glCanvas);
    dl = d;
    return () => {
      d?.destroy();
      dl = null;
    };
  });
  $effect(() => {
    if (!dl || !main) return;
    return dl.run(main, prefs.fieldOrder !== 'bottom');
  });

  // Show the frozen frame (a canvas owned by the app) on top of the live picture.
  $effect(() => {
    if (!freezeBox) return;
    freezeBox.replaceChildren(...(frozen ? [frozen] : []));
  });
</script>

<div class="stage" class:goggles={prefs.goggles} style:--ar={ratio} style:--filter={filter}>
  {#if prefs.goggles}
    {#each [-1, 1] as side (side)}
      <div class="eye">
        <div
          class="frame contain"
          style:--scale={prefs.gogglesSize / 100}
          style:--shift="{(side * prefs.gogglesSpacing) / 2}px"
        >
          {#if side === -1}
            <video bind:this={main} autoplay playsinline muted></video>
            <div class="layer" bind:this={freezeBox}></div>
          {:else}
            <video bind:this={second} autoplay playsinline muted></video>
          {/if}
        </div>
      </div>
    {/each}
  {:else}
    <div class="frame {prefs.fit}">
      <video bind:this={main} autoplay playsinline muted class:hidden={useGl}></video>
      {#if useGl}<canvas class="gl" bind:this={glCanvas}></canvas>{/if}
      <div class="layer" bind:this={freezeBox}></div>
    </div>
  {/if}
</div>

<style>
  .stage {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    overflow: hidden;
    container-type: size;
    background: #000;
  }
  .stage.goggles { grid-template-columns: 1fr 1fr; }
  .eye {
    width: 100%;
    height: 100%;
    display: grid;
    place-items: center;
    overflow: hidden;
    container-type: size;
  }
  .frame { position: relative; aspect-ratio: var(--ar); }
  .frame.contain { width: min(100cqw, 100cqh * var(--ar)); }
  .frame.cover { width: max(100cqw, 100cqh * var(--ar)); }
  .frame.fill { width: 100cqw; height: 100cqh; aspect-ratio: auto; }
  .eye .frame { transform: translateX(var(--shift)) scale(var(--scale)); }
  video, .gl, .layer :global(canvas) {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: fill; /* the frame sets the shape: 16:9 stretches an anamorphic widescreen camera */
    filter: var(--filter);
    background: #000;
  }
  video.hidden { opacity: 0; }
  .layer { position: absolute; inset: 0; pointer-events: none; }
  .layer:empty { display: none; }
</style>
