import { createRoot } from 'react-dom/client';
import '../index.css';
import { AdminApp } from './AdminApp';

window.addEventListener('vite:preloadError', () => {
  (window as unknown as { __kawkabUpdate?: () => void }).__kawkabUpdate?.();
});

createRoot(document.getElementById('root')!).render(<AdminApp />);
