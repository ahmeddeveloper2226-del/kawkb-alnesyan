import { useEffect, useState } from 'react';
import { Maximize2, MoveHorizontal, Volume2 } from 'lucide-react';

/** Short tips shown above the toolbar once the book has opened. */
export function WelcomeTips({ isDesktop, onClose }: { isDesktop: boolean; onClose: () => void }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    // let the book settle on its first pages before the card appears
    const id = window.setTimeout(() => setVisible(true), 900);
    return () => window.clearTimeout(id);
  }, []);
  useEffect(() => {
    if (!visible) return;
    // Trying one of the two buttons means the tips did their job.
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.('[data-volume], [data-enlarge]')) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('click', onClick);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', onClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [visible, onClose]);
  if (!visible) return null;

  const tips = [
    {
      Icon: Maximize2,
      text: (
        <>
          اضغط على <strong className="text-white font-semibold">«تكبير»</strong> لتصبح الصفحة بحجم شاشة{' '}
          {isDesktop ? 'جهازك' : 'هاتفك'}.
        </>
      ),
    },
    {
      Icon: Volume2,
      text: (
        <>
          اضغط على <strong className="text-white font-semibold">علامة الصوت</strong> لرفع صوت الموسيقى أو خفضه.
        </>
      ),
    },
    ...(isDesktop
      ? []
      : [
          {
            Icon: MoveHorizontal,
            text: (
              <>
                لتغيير الصفحة، <strong className="text-white font-semibold">اسحبها</strong> يمينًا للصفحة التالية أو يسارًا للسابقة.
              </>
            ),
          },
        ]),
  ];
  return (
    <div
      role="status"
      dir="rtl"
      className="welcome-tips fixed inset-x-0 mx-auto z-30 w-[min(380px,calc(100vw-32px))] rounded-2xl bg-[#0D1119] border border-white/15 p-4 shadow-[0_20px_50px_rgba(0,0,0,0.6)]"
      style={{ bottom: 'calc(env(safe-area-inset-bottom) + 112px)' }}
    >
      <ul className="space-y-3">
        {tips.map(({ Icon, text }, i) => (
          <li key={i} className="flex items-center gap-3">
            <span className="shrink-0 w-9 h-9 rounded-lg bg-white/8 text-[#F07A4B] flex items-center justify-center">
              <Icon className="w-4 h-4" aria-hidden="true" />
            </span>
            <p className="text-sm leading-relaxed text-[#C6D0E0]">{text}</p>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onClose}
        className="mt-4 w-full py-2.5 rounded-lg bg-[#E85D2A] hover:bg-[#F26C3A] text-white text-sm font-semibold transition-colors cursor-pointer"
      >
        فهمت، ابدأ القراءة
      </button>
    </div>
  );
}
