import { useRef } from 'react';

/** Vertical volume slider (0–1): drag anywhere on it, tap a level, or use the up/down keys. */
export function VolumeSlider({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const setFrom = (clientY: number) => {
    const r = trackRef.current?.getBoundingClientRect();
    if (!r) return;
    const v = Math.max(0, Math.min(1, (r.bottom - clientY) / r.height));
    onChange(Math.round(v * 100) / 100);
  };
  const percent = Math.round(value * 100);
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="مستوى صوت الموسيقى"
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className="volume-slider w-11 h-36 py-2 flex justify-center cursor-pointer touch-none select-none rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[#E85D2A]"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setFrom(e.clientY);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) setFrom(e.clientY);
      }}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowUp' ? 0.05 : e.key === 'ArrowDown' ? -0.05 : 0;
        if (!step) return;
        e.preventDefault();
        onChange(Math.round(Math.max(0, Math.min(1, value + step)) * 100) / 100);
      }}
    >
      <div ref={trackRef} className="relative w-1.5 h-full rounded-full bg-white/15">
        <div className="absolute inset-x-0 bottom-0 rounded-full bg-[#E85D2A]" style={{ height: `${percent}%` }} />
        <div
          className="absolute left-1/2 w-4 h-4 rounded-full bg-white shadow-md -translate-x-1/2 translate-y-1/2"
          style={{ bottom: `${percent}%` }}
        />
      </div>
    </div>
  );
}
