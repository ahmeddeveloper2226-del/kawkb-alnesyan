import { useEffect, useState, type ReactNode } from 'react';
import { Maximize2, MoveHorizontal, Smartphone, Volume2 } from 'lucide-react';
import { useInstall } from '../lib/install';

interface WelcomeTipsProps {
  isDesktop: boolean;
  showTips: boolean;
  /** Where the reader stopped last time (null = new reader, or already chosen). */
  savedPage: number | null;
  savedChapter?: string;
  /** The novel is open, so its pages can be shown. */
  ready: boolean;
  onContinue: () => void;
  onClose: () => void;
}

/** Shown above the toolbar once the book has opened: continue where you stopped, and short tips. */
export function WelcomeTips({
  isDesktop,
  showTips,
  savedPage,
  savedChapter,
  ready,
  onContinue,
  onClose,
}: WelcomeTipsProps) {
  const { way, install } = useInstall();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    // let the book settle on its first pages before the card appears
    const id = window.setTimeout(() => setVisible(true), 900);
    return () => window.clearTimeout(id);
  }, []);
  useEffect(() => {
    if (!visible || savedPage !== null) return; // the reader still has to choose where to start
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
  }, [visible, onClose, savedPage]);
  if (!visible) return null;

  const strong = (s: string) => <strong className="text-white font-semibold">{s}</strong>;
  const tips: { Icon: typeof Volume2; text: ReactNode; action?: ReactNode }[] = [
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
    ...(isDesktop || !way
      ? []
      : [
          {
            Icon: Smartphone,
            text:
              way === 'button' ? (
                <>ثبّت الموقع على هاتفك ليفتح مثل {strong('التطبيق')}.</>
              ) : way === 'ios' ? (
                <>
                  لتثبيت الموقع كتطبيق: اضغط زر {strong('المشاركة')} ثم {strong('«إضافة إلى الشاشة الرئيسية»')}.
                </>
              ) : (
                <>
                  لتثبيت الموقع كتطبيق: افتح {strong('قائمة المتصفح ⋮')} ثم{' '}
                  {strong('«إضافة إلى الشاشة الرئيسية»')}.
                </>
              ),
            action:
              way === 'button' ? (
                <button
                  type="button"
                  onClick={install}
                  className="shrink-0 ms-auto px-3 py-2 rounded-lg border border-white/20 hover:bg-white/10 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  تثبيت
                </button>
              ) : undefined,
          },
        ]),
  ];
  return (
    <div
      role="status"
      dir="rtl"
      className="welcome-tips fixed inset-x-0 mx-auto z-30 w-[min(380px,calc(100vw-32px))] rounded-2xl bg-[#0D1119] border border-white/15 p-4 shadow-[0_20px_50px_rgba(0,0,0,0.6)]"
      style={{
        bottom: 'calc(env(safe-area-inset-bottom) + 112px)',
        maxHeight: 'calc(100dvh - env(safe-area-inset-bottom) - 128px)',
        overflowY: 'auto',
      }}
    >
      {savedPage !== null && (
        <div className={showTips ? 'mb-4 pb-4 border-b border-white/10' : ''}>
          <p className="text-base font-semibold text-white">أهلًا بعودتك!</p>
          <p className="mt-1 text-sm leading-relaxed text-[#C6D0E0]">
            توقفت عند الصفحة {savedPage}
            {savedChapter ? `، فصل «${savedChapter}»` : ''}.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={!ready}
              onClick={onContinue}
              className="flex-1 py-2.5 rounded-lg bg-[#E85D2A] hover:bg-[#F26C3A] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {ready ? `أكمل من صفحة ${savedPage}` : 'جارٍ فتح الرواية…'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2.5 rounded-lg border border-white/20 hover:bg-white/10 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              من البداية
            </button>
          </div>
        </div>
      )}
      <ul className={showTips ? 'space-y-3' : 'hidden'}>
        {tips.map(({ Icon, text, action }, i) => (
          <li key={i} className="flex items-center gap-3">
            <span className="shrink-0 w-9 h-9 rounded-lg bg-white/8 text-[#F07A4B] flex items-center justify-center">
              <Icon className="w-4 h-4" aria-hidden="true" />
            </span>
            <p className="text-sm leading-relaxed text-[#C6D0E0]">{text}</p>
            {action}
          </li>
        ))}
      </ul>
      {savedPage === null && (
        <button
          type="button"
          onClick={onClose}
          className="mt-4 w-full py-2.5 rounded-lg bg-[#E85D2A] hover:bg-[#F26C3A] text-white text-sm font-semibold transition-colors cursor-pointer"
        >
          فهمت، ابدأ القراءة
        </button>
      )}
    </div>
  );
}
