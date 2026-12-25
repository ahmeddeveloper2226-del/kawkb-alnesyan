import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

// Unique id per build: stamped into the page, the asset URLs and dist/version.json, so every
// visitor automatically gets the newest version (GitHub Pages caches pages for 10 minutes).
const BUILD_ID = Date.now().toString(36);

/** Pastes scripts/updater.js (automatic updates) into a page and stamps the build id. */
function stamp(html: string): string {
  if (!html.includes('<!-- UPDATER -->')) throw new Error('page is missing the <!-- UPDATER --> marker');
  const updater = fs.readFileSync(path.resolve(import.meta.dirname, 'scripts/updater.js'), 'utf8');
  return html.replace('<!-- UPDATER -->', () => `<script>\n${updater}</script>`).replaceAll('%BUILD_ID%', BUILD_ID);
}

function versionStamp(): Plugin {
  let outDir = 'dist';
  return {
    name: 'version-stamp',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    transformIndexHtml: stamp,
    // guide.html is a plain file copied from public/
    closeBundle() {
      const guide = path.join(outDir, 'guide.html');
      if (fs.existsSync(guide)) fs.writeFileSync(guide, stamp(fs.readFileSync(guide, 'utf8')));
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
      input: {
        main: path.resolve(import.meta.dirname, 'index.html'),
        admin: path.resolve(import.meta.dirname, 'admin/index.html'), // the panel at /admin
      },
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
