import { NOVEL_META } from '../lib/novelContent';

interface BootLoaderProps {
  progress: number;
}

/** Minimal pre-flight screen shown while the 3D moon and the ORORA 7 model stream in. */
export function BootLoader({ progress }: BootLoaderProps) {
  const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);
  return (
    <div
      dir="rtl"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label="جارٍ تجهيز المشهد"
      className="boot-loader fixed inset-0 z-[70] flex flex-col items-center justify-center gap-6 bg-[#020306] text-center px-6"
    >
      <p className="font-literary text-4xl sm:text-5xl font-bold text-[#F5F8FC]/90 boot-title">
        {NOVEL_META.title}
      </p>
      <div className="w-[min(260px,70vw)] h-[2px] rounded-full bg-white/10 overflow-hidden">
        <div
          className="h-full rounded-full bg-gradient-to-l from-[#E85D2A] to-[#F39368] transition-[width] duration-500 ease-out"
          style={{ width: `${Math.max(4, pct)}%` }}
        />
      </div>
      <p className="text-[11px] tracking-wide text-[#94A0B4] tabular-nums">
        تجهيز المركبة {NOVEL_META.vessel} للهبوط · {pct}%
      </p>
    </div>
  );
}
