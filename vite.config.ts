import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import fs from 'fs';
import type { Plugin } from 'vite';
import { generateThirdPartyNotices } from './scripts/thirdPartyNotices.mjs';

/**
 * KeyBar: put LICENSE.txt and THIRD-PARTY-NOTICES.txt next to the About window
 * (dist/keybar/), so every build, including npm start, can show them.
 */
function keybarLicenseFiles(): Plugin {
  return {
    name: 'keybar-license-files',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'keybar/LICENSE.txt',
        source: fs.readFileSync(path.resolve(__dirname, 'LICENSE.txt'), 'utf8'),
      });
      this.emitFile({
        type: 'asset',
        fileName: 'keybar/THIRD-PARTY-NOTICES.txt',
        source: generateThirdPartyNotices(),
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    keybarLicenseFiles(),
  ],
  server: {
    port: 5173,
    strictPort: true,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  base: './', // Important for NW.js to find assets relative to the file
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      // sshpk must load via NW require() — bundling breaks util.inherits/crypto.
      external: ['sshpk'],
    },
  },
});
