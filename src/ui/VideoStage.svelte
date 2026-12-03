<script>
  // The picture: aspect ratio, fit mode, picture adjustments and goggles (two side-by-side) mode.
  let { stream, prefs, onvideo } = $props();

  let main = $state(null);
  let second = $state(null);

  const ratio = $derived(prefs.aspect === '16:9' ? 16 / 9 : 4 / 3);
  const filter = $derived(
    `brightness(${prefs.brightness}%) contrast(${prefs.contrast}%) saturate(${prefs.saturation}%)`
  );

  $effect(() => {
    if (main && main.srcObject !== stream) main.srcObject = stream ?? null;
    if (second && second.srcObject !== stream) second.srcObject = stream ?? null;
  });

  $effect(() => onvideo?.(main));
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
          {:else}
            <video bind:this={second} autoplay playsinline muted></video>
          {/if}
        </div>
      </div>
    {/each}
  {:else}
    <div class="frame {prefs.fit}">
      <video bind:this={main} autoplay playsinline muted></video>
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
  video {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: fill; /* the frame sets the shape: 16:9 stretches an anamorphic widescreen camera */
    filter: var(--filter);
    background: #000;
  }
</style>
