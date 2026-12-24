import { useEffect, useRef } from 'react';

/**
 * Covers the book whenever the reader leaves the window (another app, tab or capture tool), and
 * uncovers it when they come back. A deterrent only: no website can block the system's screenshots.
 * Always mounted and switched directly on the element, so covering doesn't wait for a render.
 */
export function ReadingShield() {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let timer = 0;
    const set = (on: boolean) => {
      window.clearTimeout(timer);
      if (ref.current) ref.current.style.display = on ? 'flex' : 'none';
    };
    const onBlur = () => {
      if (!document.hasFocus()) set(true); // focus moving into an embedded frame isn't leaving
    };
    const onVisibility = () => {
      if (document.hidden) set(true);
      else if (document.hasFocus()) back();
    };
    // Clicking back into the window gives focus first and the click second. Wait for that click to
    // land on the cover, otherwise it would go through and turn the page.
    const back = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => set(false), 150);
    };
    const pressed = () => window.clearTimeout(timer);
    const clicked = () => set(false);
    /** Cover now, and uncover by itself if the reader never actually left. */
    const coverBriefly = () => {
      set(true);
      timer = window.setTimeout(() => {
        if (document.hasFocus() && !document.hidden) set(false);
      }, 2500);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'PrintScreen') {
        coverBriefly();
        // The picture is already on the clipboard by the time the browser hears about this key:
        // replace it, so there is nothing to paste.
        void navigator.clipboard?.writeText(' ').catch(() => {});
      } else if (e.type === 'keydown' && (e.key === 'Meta' || (e.metaKey && e.shiftKey))) {
        // Win+Shift+S / Cmd+Shift+3,4,5: don't wait for the rest of the shortcut
        coverBriefly();
      }
    };
    // Three-finger swipe = screenshot on many Android phones.
    const onTouch = (e: TouchEvent) => {
      if (e.touches.length >= 3) coverBriefly();
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', back);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true); // PrintScreen only reports its release
    window.addEventListener('touchstart', onTouch, { capture: true, passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    const el = ref.current;
    el?.addEventListener('pointerdown', pressed);
    el?.addEventListener('click', clicked);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', back);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
      window.removeEventListener('touchstart', onTouch, true);
      document.removeEventListener('visibilitychange', onVisibility);
      el?.removeEventListener('pointerdown', pressed);
      el?.removeEventListener('click', clicked);
    };
  }, []);

  return (
    <div
      ref={ref}
      data-reading-shield
      dir="rtl"
      className="fixed inset-0 z-[45] items-center justify-center p-6 text-center bg-[#05070B] cursor-pointer"
      style={{ display: 'none' }}
    >
      <div>
        <p className="font-literary text-2xl font-bold text-white">القراءة متوقفة مؤقتًا</p>
        <p className="mt-2 text-sm text-[#A8B4C8]">اضغط هنا للعودة إلى الصفحة.</p>
      </div>
    </div>
  );
}
