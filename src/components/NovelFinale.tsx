import { useEffect, useState } from 'react';

const NAME_READY = 9400; // ms: the book closes, then the stars settle (memoryStarField.ts)

/** The end of the novel: the book has closed and the stars are writing «ليل»; then these words. */
export function NovelFinale({ onBack, onRestart }: { onBack: () => void; onRestart: () => void }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setReady(true), NAME_READY);
    // the page-turn keys listen on the window, behind this scene
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onBack();
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [onBack]);

  if (!ready) return null;
  return (
    <div role="dialog" aria-label="نهاية الرواية" dir="rtl" className="memory-done fixed inset-x-0 bottom-[5vh] z-50 px-6 text-center">
      <p className="font-literary text-2xl font-bold text-white">«ليل»، الاسم الذي لم ينسَه يحيى.</p>
      <div className="mt-4 flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={onRestart}
          className="px-6 py-3 rounded-lg bg-[#E85D2A] hover:bg-[#F26C3A] text-white text-sm font-semibold transition-colors cursor-pointer"
        >
          ابدأ الرواية من البداية
        </button>
        <button
          type="button"
          onClick={onBack}
          className="px-6 py-3 rounded-lg bg-black/45 hover:bg-black/65 border border-white/25 text-white text-sm font-semibold transition-colors cursor-pointer"
        >
          عد إلى الصفحة الأخيرة
        </button>
      </div>
    </div>
  );
}
