/** Shown instead of the novel to a reader the author has blocked from the admin panel. */
export function BlockedNotice() {
  return (
    <div
      className="signin-gate fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="blocked-title"
      aria-describedby="blocked-text"
      dir="rtl"
    >
      <div className="signin-card w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl bg-[#10141C] border border-white/15 p-7 text-center shadow-[0_28px_90px_rgba(0,0,0,0.85)]">
        <h2 id="blocked-title" className="font-literary text-2xl font-bold text-white leading-snug">
          تم حظر وصولك إلى هذه الرواية.
        </h2>
        <div id="blocked-text" className="mt-4 space-y-3 text-sm leading-loose text-[#C6D0E0]">
          <p>
            نأسف لإبلاغك بأن الكاتب قد قرر منعك شخصيًا من قراءة هذا العمل، ولذلك لن تتمكن من الوصول إلى محتواه أو متابعة
            فصوله.
          </p>
          <p>هذا القرار صادر عن الكاتب، ولا يمكن تجاوزه.</p>
        </div>
      </div>
    </div>
  );
}
