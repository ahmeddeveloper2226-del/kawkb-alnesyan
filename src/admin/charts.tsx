import { useState, type ReactNode } from 'react';

/* Colours checked for colour-blind safety on the panel surface (#10141C), in this fixed order. */
export const C = ['#E85D2A', '#338CED', '#00A888', '#D28E05'] as const;
export const SURFACE = '#10141C';
export const pct = (part: number, of: number) => (of ? `${Math.round((part / of) * 100)}%` : '—');

/** A chart with its title, explanation and the same numbers as a table. */
export function ChartCard({
  title,
  note,
  head,
  rows,
  empty,
  children,
  className = '',
}: {
  title: string;
  note?: string;
  head: string[];
  rows: (string | number)[][];
  empty?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`min-w-0 rounded-xl border border-white/10 bg-[#10141C] p-4 sm:p-5 ${className}`}>
      <h3 className="text-base font-semibold text-white">{title}</h3>
      {note && <p className="mt-1 text-xs leading-relaxed text-[#A8B4C8]">{note}</p>}
      {empty ? (
        <p className="py-10 text-center text-sm text-[#A8B4C8]">لا توجد بيانات كافية بعد.</p>
      ) : (
        <>
          <div className="mt-5">{children}</div>
          <details className="mt-4 text-xs text-[#A8B4C8]">
            <summary className="w-fit cursor-pointer py-1 hover:text-white">عرض الأرقام</summary>
            <div className="mt-2 max-h-64 overflow-auto">
              <table className="w-full text-start tabular-nums">
                <thead>
                  <tr>
                    {head.map((h) => (
                      <th key={h} className="border-b border-white/10 py-1.5 pe-3 text-start font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i}>
                      {r.map((c, j) => (
                        <td key={j} className="border-b border-white/5 py-1.5 pe-3 text-[#E8ECF2]">{c}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

export function Legend({ items }: { items: { label: string; color: string; value?: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[#A8B4C8]">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: i.color }} />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

function niceMax(v: number): number {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = [1, 2, 4, 6, 8, 10].find((k) => k * p >= v) ?? 10;
  return m * p >= 4 ? m * p : 4;
}

/** Upright bars, optionally stacked. */
export function Columns({
  data,
  colors,
  labelEvery = 1,
  height = 180,
}: {
  data: { label: string; tip: string; values: number[] }[];
  colors: string[];
  labelEvery?: number;
  height?: number;
}) {
  const [on, setOn] = useState<number | null>(null);
  const top = niceMax(Math.max(...data.map((d) => d.values.reduce((a, b) => a + b, 0)), 0));
  const ticks = [top, top / 2, 0];
  return (
    <div className="flex gap-2">
      <div className="flex flex-col justify-between text-[11px] tabular-nums text-[#A8B4C8]" style={{ height }} aria-hidden="true">
        {ticks.map((t) => (
          <span key={t} className="-my-2 leading-4">{t}</span>
        ))}
      </div>
      <div className="relative min-w-0 flex-1">
        <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col justify-between" style={{ height }} aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} className="h-px bg-white/10" />
          ))}
        </div>
        <div className="relative flex" style={{ height }} onPointerLeave={() => setOn(null)}>
          {data.map((d, i) => (
            <div
              key={i}
              className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
              onPointerEnter={() => setOn(i)}
              onPointerDown={() => setOn(i)}
            >
              <div
                className="flex w-[70%] max-w-6 flex-col-reverse gap-[2px] overflow-hidden rounded-t-[4px] transition-opacity"
                style={{ height: `${(d.values.reduce((a, b) => a + b, 0) / top) * 100}%`, opacity: on === null || on === i ? 1 : 0.45 }}
              >
                {d.values.map((v, k) => (v ? <span key={k} style={{ flex: v, background: colors[k] }} /> : null))}
              </div>
            </div>
          ))}
          {on !== null && data[on] && (
            <div
              role="status"
              className="pointer-events-none absolute -top-3 z-10 whitespace-nowrap rounded-lg border border-white/15 bg-[#19202E] px-2.5 py-1.5 text-xs text-white shadow-lg"
              style={
                on < data.length / 2
                  ? { right: `${((on + 1) / data.length) * 100}%` }
                  : { left: `${((data.length - on) / data.length) * 100}%` }
              }
            >
              {data[on].tip}
            </div>
          )}
        </div>
        <div className="mt-1.5 flex h-4 text-[11px] tabular-nums text-[#A8B4C8]" aria-hidden="true">
          {data.map((d, i) => (
            <span key={i} className="relative min-w-0 flex-1">
              {i % labelEvery === 0 && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{d.label}</span>}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Lying bars with the label above and the value at the end. */
export function Bars({
  data,
  max,
  color = C[0],
}: {
  data: { label: ReactNode; value: number; shown: string; title?: string }[];
  max: number;
  color?: string;
}) {
  return (
    <ul className="space-y-3">
      {data.map((d, i) => (
        <li key={i} title={d.title}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
            <span className="text-[#C9D2E0]">{d.label}</span>
            <span className="tabular-nums text-white">{d.shown}</span>
          </div>
          <div className="h-2.5 rounded-[4px] bg-white/[0.06]">
            <div className="h-full rounded-e-[4px]" style={{ width: `${max ? (d.value / max) * 100 : 0}%`, background: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** A circle split into parts, with the names and amounts beside it. */
export function Donut({ parts, unit }: { parts: { label: string; value: number }[]; unit: string }) {
  const [on, setOn] = useState<number | null>(null);
  const total = parts.reduce((s, p) => s + p.value, 0);
  const R = 42;
  const L = 2 * Math.PI * R;
  let at = 0;
  const shown = on === null ? null : parts[on];
  const many = parts.filter((p) => p.value).length > 1;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
      <div className="relative h-36 w-36 shrink-0">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden="true" onPointerLeave={() => setOn(null)}>
          {parts.map((p, i) => {
            const len = total ? (p.value / total) * L : 0;
            const start = at;
            at += len;
            if (!len) return null;
            const gap = many ? 1.6 : 0;
            return (
              <circle
                key={p.label}
                cx="50"
                cy="50"
                r={R}
                fill="none"
                stroke={C[i]}
                strokeWidth={on === i ? 13 : 11}
                strokeDasharray={`${Math.max(0.6, len - gap)} ${L}`}
                strokeDashoffset={-start}
                onPointerEnter={() => setOn(i)}
                onPointerDown={() => setOn(i)}
              />
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-2xl font-semibold text-white">{shown ? shown.value : total}</span>
          <span className="max-w-20 text-[11px] leading-tight text-[#A8B4C8]">{shown ? shown.label : unit}</span>
        </div>
      </div>
      <ul className="min-w-36 flex-1 space-y-2 text-xs">
        {parts.map((p, i) => (
          <li key={p.label} className="flex items-center gap-2" onPointerEnter={() => setOn(i)} onPointerLeave={() => setOn(null)}>
            <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: C[i] }} />
            <span className="flex-1 text-[#C9D2E0]">{p.label}</span>
            <span className="tabular-nums text-white">{p.value}</span>
            <span className="w-9 text-end tabular-nums text-[#A8B4C8]">{pct(p.value, total)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
