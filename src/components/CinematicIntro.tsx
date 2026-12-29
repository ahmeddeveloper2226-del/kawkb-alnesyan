import { NOVEL_META } from '../lib/novelContent';

interface CinematicIntroProps {
  onSkip: () => void;
  /** The 3D scene has faded in: the title may leave (it holds on screen until then). */
  leaving?: boolean;
}

/**
 * Pure upright RTL Arabic title zoom-out sequence.
 * Uses crisp solid-lit silver-white typography + soft atmospheric glow
 * (never background-clip: text or 3D mirroring that can invert Arabic glyphs).
 */
export function CinematicIntro({ onSkip, leaving = false }: CinematicIntroProps) {
  return (
    <div
      dir="rtl"
      className="font-intro fixed inset-0 z-30 flex flex-col items-center justify-center px-6 text-center select-none"
      role="region"
      aria-label="المقدمة السينمائية لرواية كوكب النسيان"
    >
      {/* Subtle restrained monochrome starlight rim behind the metallic title */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[min(740px,90vw)] h-[240px] rounded-full"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(220, 230, 244, 0.08) 0%, rgba(160, 175, 196, 0.03) 50%, transparent 75%)',
        }}
      />

      <div className={`relative z-10 flex flex-col items-center intro-title-block ${leaving ? 'is-leaving' : ''}`}>
        <p className="anim-kicker-fade text-sm md:text-lg text-[#D6DEEC] font-medium mb-2 tracking-wide">
          {NOVEL_META.kicker}
        </p>

        <h1
          className="anim-title-zoom-out font-title font-bold text-[#F5F8FC] leading-[1.15]"
          style={{
            fontSize: 'clamp(2.5rem, 13vw, 7.8rem)',
            textShadow:
              '0 4px 18px rgba(0, 0, 0, 0.85), 0 0 42px rgba(210, 226, 255, 0.35), 0 0 90px rgba(232, 93, 42, 0.2)',
          }}
        >
          {NOVEL_META.title}
        </h1>

        <div className="anim-subtitle-fade mt-5 flex flex-col items-center gap-3">
          <div className="w-28 h-[1.5px] bg-gradient-to-r from-transparent via-[#E85D2A] to-transparent" />
          <p className="text-sm md:text-base text-[#E2E8F2] font-medium">
            {NOVEL_META.author}
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={onSkip}
        className="fixed bottom-8 left-1/2 -translate-x-1/2 z-40 px-4 py-1.5 text-xs font-medium text-[#E2E8F2] hover:text-white bg-black/50 hover:bg-black/70 border border-white/20 rounded-full transition-colors cursor-pointer whitespace-nowrap"
      >
        تخطي المقدمة
      </button>
    </div>
  );
}
