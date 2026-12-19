import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { prefetchShipModel } from './lib/device';
import { prefetchNovel } from './lib/novelAsset';
import { warmPdfjs } from './lib/pdfEngine';
import './index.css';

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

createRoot(document.getElementById('root')!).render(<App />);
