import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { prefetchShipModel } from './lib/device';
import { prefetchNovel } from './lib/novelAsset';
import { warmPdfjs } from './lib/pdfEngine';
import { startVisitLog } from './lib/visits';
import './index.css';

// A tab opened before an update asks for files that no longer exist: move it to the new version.
window.addEventListener('vite:preloadError', () => {
  (window as unknown as { __kawkabUpdate?: () => void }).__kawkabUpdate?.();
});

if (import.meta.env.DEV) {
  // dev-only: record long main-thread tasks for performance checks
  const w = window as unknown as { __long: [number, number][] };
  w.__long = [];
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__long.push([Math.round(e.startTime), Math.round(e.duration)]);
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    // unsupported
  }
}

// Kick off the ship download immediately (parallel with everything else).
if (!window.location.hash.startsWith('#/admin')) {
  void prefetchShipModel()
    .catch(() => {})
    .finally(() => {
      // After the ship: the novel and the PDF engine, so reading is ready when the book opens.
      void prefetchNovel().catch(() => {});
      warmPdfjs();
    });
} else {
  void prefetchNovel().catch(() => {});
}

if (!window.location.hash.startsWith('#/admin')) startVisitLog();

createRoot(document.getElementById('root')!).render(<App />);
