<script>
  // Minimal stroke icons (24x24 grid).
  let { name } = $props();
  const paths = {
    menu: 'M4 6h16M4 12h16M4 18h16',
    close: 'M6 6l12 12M18 6L6 18',
    full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
    exit: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
    rec: 'M12 12m-6 0a6 6 0 1 0 12 0a6 6 0 1 0-12 0',
    stop: 'M7 7h10v10H7z',
    snap: 'M4 8h3l2-3h6l2 3h3v11H4zM12 16a3 3 0 1 0 0-6a3 3 0 1 0 0 6',
    goggles: 'M3 9h18v7h-6l-3-3-3 3H3z',
    refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
    replay: 'M4 12a8 8 0 1 0 2.3-5.7M4 4v5h5M12 8v4l3 2',
    pip: 'M3 5h18v14H3zM12 12h7v5h-7z'
  };
</script>

<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]} /></svg>
