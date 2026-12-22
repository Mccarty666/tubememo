import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { crx } from '@crxjs/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import type { ManifestV3Export } from '@crxjs/vite-plugin';

const manifest = JSON.parse(
  readFileSync(new URL('./manifest.json', import.meta.url), 'utf8'),
) as ManifestV3Export;

export default defineConfig({
  plugins: [react(), tailwindcss(), crx({ manifest })],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'chrome114',
    rollupOptions: {
      input: fileURLToPath(new URL('./src/sidepanel/index.html', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
