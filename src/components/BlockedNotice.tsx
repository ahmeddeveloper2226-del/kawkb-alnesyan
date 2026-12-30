import { useEffect, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { audioEngine } from '../lib/audioEngine';

/** Shown instead of the novel to a reader the author has blocked from the admin panel. */
export function BlockedNotice({ reason }: { reason: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => audioEngine.playWarning(7000), []);
  return (
    <div
      className="signin-gate danger-gate fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/75"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="blocked-title"
      aria-describedby="blocked-text"
      dir="rtl"
    >
      <div className="signin-card danger-card relative w-full max-w-md rounded-2xl bg-[#16090B] border-2 border-[#FF2D2D] text-center">
        <div className="max-h-[calc(100dvh-3rem)] overflow-y-auto p-7">
        <p className="danger-sign mb-4 flex items-center justify-center gap-3 font-literary text-4xl font-bold text-[#FF3B3B]">
          <TriangleAlert className="h-11 w-11 shrink-0" strokeWidth={2.2} aria-hidden="true" />
          تحذير
        </p>
        <h2 id="blocked-title" className="font-literary text-2xl font-bold text-[#FF5C5C] leading-snug">
          تم حظر وصولك إلى هذه الرواية.
        </h2>
        <div id="blocked-text" className="mt-4 space-y-3 text-sm leading-loose text-[#FF7A7A]">
          <p>
            نأسف لإبلاغك بأن الكاتب قد قرر منعك شخصيًا من قراءة هذا العمل، ولذلك لن تتمكن من الوصول إلى محتواه أو متابعة
            فصوله.
          </p>
          <p>هذا القرار صادر عن الكاتب، ولا يمكن تجاوزه.</p>
        </div>
        {reason && (
          <>
            <button
              type="button"
              aria-expanded={open}
              aria-controls="blocked-reason"
              onClick={() => setOpen(!open)}
              className="mt-5 px-8 py-2.5 rounded-lg bg-[#B31217] hover:bg-[#CC1A20] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {open ? 'إخفاء السبب' : 'السبب'}
            </button>
            {open && (
              <p
                id="blocked-reason"
                className="memory-done mt-4 rounded-lg border border-[#FF2D2D]/50 bg-black/40 p-4 text-start text-sm leading-loose text-[#FF9C9C] whitespace-pre-wrap break-words"
              >
                {reason}
              </p>
            )}
          </>
        )}
        </div>
      </div>
    </div>
  );
}
