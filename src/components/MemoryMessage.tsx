import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** Where the black hole waits on screen while a memory flies into it (see skyBlackHole.ts). */
const HOLE = { x: 0.5, y: 0.38 };
const MAX_WORDS = 90; // more than this only fades: that many flying words is already a swarm

export type MemoryStep = 'invite' | 'write' | 'fly' | 'done';

interface MemoryMessageProps {
  step: MemoryStep;
  /** Room the toolbar takes at the bottom. */
  compact: boolean;
  onStep: (step: MemoryStep | null) => void;
  /** The last word has fallen in. */
  onSwallowed: () => void;
}

/**
 * "A message to the planet": the reader writes a memory they want to forget and watches it fall into
 * the black hole. The text lives only in this component: it is never stored or sent anywhere.
 */
export function MemoryMessage({ step, compact, onStep, onSwallowed }: MemoryMessageProps) {
  const [text, setText] = useState('');
  const flightRef = useRef<HTMLDivElement | null>(null);
  const cb = useRef({ onStep, onSwallowed });
  cb.current = { onStep, onSwallowed };

  useEffect(() => {
    if (step === 'invite') return;
    // the page-turn keys listen on the window, behind this screen
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && step === 'write') cb.current.onStep(null);
      const typing = (e.target as HTMLElement | null)?.tagName === 'TEXTAREA';
      if (!typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [step]);

  useLayoutEffect(() => {
    if (step !== 'fly') return;
    const box = flightRef.current;
    if (!box) return;
    const words = [...box.querySelectorAll<HTMLElement>('[data-word]')];
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const hx = window.innerWidth * HOLE.x;
    const hy = window.innerHeight * HOLE.y;
    const edge = window.innerWidth * 0.42;
    const wait = 1500; // the book sinks away and the hole comes closer first
    const spread = Math.min(3200, words.length * 130);
    const runs = words.map((el, i) => {
      const r = el.getBoundingClientRect();
      const dx = r.left + r.width / 2 - hx;
      const dy = r.top + r.height / 2 - hy;
      const dist = Math.hypot(dx, dy);
      const from = Math.atan2(dy, dx);
      const frames: Keyframe[] = calm
        ? [{ opacity: 1 }, { opacity: 0 }]
        : Array.from({ length: 31 }, (_, k) => {
            const t = k / 30;
            const fall = 1 - t ** 2.2; // slow at first, then it is pulled in
            const a = from - 2.6 * t ** 1.7; // half a turn around the hole
            // a narrow phone squeezes the orbit, so no word swings off the screen
            const wide = Math.cos(a) * dist * fall;
            const x = wide + (edge * Math.tanh(wide / edge) - wide) * Math.min(1, t * 4) - dx;
            const y = Math.sin(a) * dist * fall * (1 - 0.35 * t) - dy;
            return {
              transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${(-70 * t ** 2).toFixed(1)}deg) scale(${Math.max(0.02, 1 - t ** 1.6).toFixed(3)})`,
              color: t < 0.4 ? '#F5F8FC' : '#FFC27A',
              opacity: t > 0.93 ? 0 : 1,
            };
          });
      return el.animate(frames, {
        duration: calm ? 1200 : 2600,
        delay: wait + (words.length > 1 ? (i / (words.length - 1)) * spread : 0),
        fill: 'both',
        easing: 'linear',
      });
    });
    let live = true;
    void Promise.allSettled(runs.map((a) => a.finished)).then(() => {
      if (!live) return;
      setText(''); // gone
      cb.current.onSwallowed();
      window.setTimeout(() => live && cb.current.onStep('done'), 700);
    });
    return () => {
      live = false;
      runs.forEach((a) => a.cancel());
    };
  }, [step]);

  if (step === 'invite') {
    return (
      <div
        role="dialog"
        aria-label="رسالة إلى كوكب النسيان"
        dir="rtl"
        className="welcome-tips fixed inset-x-0 mx-auto z-40 w-[min(400px,calc(100vw-32px))] rounded-2xl bg-[#0D1119] border border-white/15 p-5 shadow-[0_20px_50px_rgba(0,0,0,0.6)]"
        style={{ bottom: `calc(env(safe-area-inset-bottom) + ${compact ? 24 : 112}px)` }}
      >
        <h2 className="font-literary text-2xl font-bold text-white">رسالة إلى كوكب النسيان</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-[#C6D0E0]">
          قبل أن تغادر الكوكب، يمكنك أن تترك له ذكرى تريد نسيانها.
        </p>
        <ol className="mt-3 space-y-2 text-sm leading-relaxed text-[#C6D0E0] list-decimal ps-5 marker:text-[#F07A4B]">
          <li>اضغط على «اكتب ذكرى».</li>
          <li>اكتب ما تريد نسيانه، ثم اضغط «أرسلها إلى الكوكب».</li>
          <li>شاهد كلماتك وهي تطير إلى الثقب الأسود وتختفي.</li>
        </ol>
        <p className="mt-3 text-sm font-semibold text-white">لا يُحفظ ما تكتبه، ولا يراه أحد.</p>
        <p className="mt-1.5 text-sm leading-relaxed text-[#C6D0E0]">
          من هنا حتى نهاية الرواية تجدها في كل صفحة: اضغط على «رسالة إلى الكوكب» أعلى الشاشة.
        </p>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => onStep('write')}
            className="flex-1 py-2.5 rounded-lg bg-[#E85D2A] hover:bg-[#F26C3A] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            اكتب ذكرى
          </button>
          <button
            type="button"
            onClick={() => onStep(null)}
            className="px-4 py-2.5 rounded-lg border border-white/20 hover:bg-white/10 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            ليس الآن
          </button>
        </div>
      </div>
    );
  }

  if (step === 'write') {
    return (
      <div role="dialog" aria-modal="true" aria-label="اكتب ذكرى تريد نسيانها" dir="rtl" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#020306]/80">
        <form
          className="w-full max-w-lg"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            (document.activeElement as HTMLElement | null)?.blur(); // closes the phone's keyboard
            onStep('fly');
          }}
        >
          <label htmlFor="memory" className="block font-literary text-2xl font-bold text-white text-center">
            ما الذكرى التي تريد أن تنساها؟
          </label>
          <textarea
            id="memory"
            autoFocus
            rows={5}
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            className="mt-4 w-full rounded-xl bg-[#0D1119] border border-white/20 focus:border-[#E85D2A] outline-none p-4 text-base leading-loose text-white resize-none"
          />
          <p className="mt-2 text-sm text-[#C6D0E0] text-center">لا يُحفظ ما تكتبه، ولا يراه أحد.</p>
          <div className="mt-4 flex gap-2">
            <button
              type="submit"
              disabled={!text.trim()}
              className="flex-1 py-3 rounded-lg bg-[#E85D2A] hover:bg-[#F26C3A] disabled:opacity-50 disabled:cursor-default text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              أرسلها إلى الكوكب
            </button>
            <button
              type="button"
              onClick={() => {
                setText('');
                onStep(null);
              }}
              className="px-5 py-3 rounded-lg border border-white/20 hover:bg-white/10 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (step === 'fly') {
    const words = text.trim().split(/\s+/).slice(0, MAX_WORDS);
    return (
      <div aria-hidden="true" className="fixed inset-0 z-50 pointer-events-none">
        <div
          ref={flightRef}
          dir="rtl"
          className="absolute inset-x-0 bottom-[8vh] mx-auto w-[min(640px,88vw)] text-center font-literary text-xl sm:text-2xl leading-loose text-[#F5F8FC]"
        >
          {words.map((w, i) => (
            <span key={i}>
              <span data-word className="inline-block max-w-full break-words will-change-transform">
                {w}
              </span>{' '}
            </span>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div role="dialog" aria-label="وصلت رسالتك" dir="rtl" className="memory-done fixed inset-x-0 bottom-[12vh] z-50 px-6 text-center">
      <p className="font-literary text-3xl font-bold text-white">ابتلعها الثقب الأسود.</p>
      <p className="mt-2 text-base leading-relaxed text-[#D6DEEC]">لم تُحفظ في أي مكان. ما بقي منها، بقي في قلبك وحدك.</p>
      <button
        type="button"
        onClick={() => onStep(null)}
        className="mt-5 px-6 py-3 rounded-lg bg-[#E85D2A] hover:bg-[#F26C3A] text-white text-sm font-semibold transition-colors cursor-pointer"
      >
        عد إلى الرواية
      </button>
    </div>
  );
}
