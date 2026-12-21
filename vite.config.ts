import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

// Unique id per build: stamped into the page, the asset URLs and dist/version.json, so every
// visitor automatically gets the newest version (GitHub Pages caches pages for 10 minutes).
const BUILD_ID = Date.now().toString(36);

function versionStamp(): Plugin {
  return {
    name: 'version-stamp',
    transformIndexHtml(html) {
      return html.replaceAll('%BUILD_ID%', BUILD_ID);
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD_ID }) });
    },
  };
}

// Fully static build: relative base so it works on GitHub Pages under /<repo>/ (or any host/subfolder).
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), versionStamp()],
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: { '@': path.resolve(import.meta.dirname, '.') },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three';
          // Firebase and pdf.js are dynamically imported: let them form their own lazy chunks.
          return undefined;
        },
      },
    },
  },
});
