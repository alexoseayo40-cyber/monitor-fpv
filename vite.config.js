import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// base './' so the build works under any sub-path (GitHub Pages: /monitor-fpv/)
export default defineConfig({
  base: './',
  plugins: [svelte()],
  build: { target: 'es2022' }
});
