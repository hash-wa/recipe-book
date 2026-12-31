import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// The app is served from /recipe-book/next/ on GitHub Pages (the old app stays at
// /recipe-book/). Locally it runs at http://localhost:5173/.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/recipe-book/next/' : '/',
  plugins: [svelte()],
  server: {
    port: 5173,
    strictPort: true,
    // The recipe schema is shared with the Edge Function in ../supabase/functions/_shared
    fs: { allow: ['..'] }
  },
  test: { include: ['src/**/*.test.ts'] }
}));
