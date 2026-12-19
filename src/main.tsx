import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { prefetchShipModel } from './lib/device';
import './index.css';

// Kick off the ship download immediately (parallel with everything else).
if (!window.location.hash.startsWith('#/admin')) void prefetchShipModel().catch(() => {});

createRoot(document.getElementById('root')!).render(<App />);
