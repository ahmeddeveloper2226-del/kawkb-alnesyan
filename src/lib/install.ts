import { useEffect, useState } from 'react';

interface InstallPrompt extends Event {
  prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
declare global {
  interface Window {
    __kawkabInstall?: InstallPrompt | null; // caught by the inline script in index.html
  }
}

/**
 * How this phone installs the site: 'button' = the browser can ask now, 'ios' / 'menu' = the reader
 * does it from the browser's own menu, null = it is already running as an installed app.
 */
export type InstallWay = 'button' | 'ios' | 'menu' | null;

export function useInstall(): { way: InstallWay; install: () => void } {
  const read = (): InstallWay => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) return null;
    if (window.__kawkabInstall) return 'button';
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (/mac/i.test(navigator.platform) && navigator.maxTouchPoints > 1);
    return ios ? 'ios' : 'menu';
  };
  const [way, setWay] = useState<InstallWay>(read);
  useEffect(() => {
    const update = () => setWay(read());
    const done = () => setWay(null);
    window.addEventListener('kawkab-install', update);
    window.addEventListener('appinstalled', done);
    return () => {
      window.removeEventListener('kawkab-install', update);
      window.removeEventListener('appinstalled', done);
    };
  }, []);
  const install = () => {
    const p = window.__kawkabInstall;
    if (!p) return;
    window.__kawkabInstall = null; // a prompt can only be used once
    void p.prompt().then(
      (r) => setWay(r.outcome === 'accepted' ? null : 'menu'),
      () => setWay('menu')
    );
  };
  return { way, install };
}
