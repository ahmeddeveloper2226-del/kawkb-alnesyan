import { useEffect, useRef, useState } from 'react';
import { clearFullPages, getFullPage } from '../lib/fullPage';
import { PAPER_TONE, type PdfDocumentHandle } from '../lib/pdfEngine';
import { getStageRenderer } from '../three/stageRenderer';

/** One novel page covering the entire phone screen (تكبير). */
export function FullScreenPage({ doc, page, filter }: { doc: PdfDocumentHandle; page: number; filter: string }) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRefs = [useRef<HTMLCanvasElement | null>(null), useRef<HTMLCanvasElement | null>(null)];
  const front = useRef(0);
  const shownPage = useRef(0);
  const [box, setBox] = useState({ w: 0, h: 0, top: 0, bottom: 0 });

  // The 3D scene is completely covered: stop drawing it, so page turns get the whole phone.
  useEffect(() => {
    const stage = getStageRenderer();
    stage?.setPaused(true);
    return () => {
      stage?.setPaused(false);
      clearFullPages();
    };
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => {
      const cs = getComputedStyle(el); // paddings = notch / home-bar insets
      setBox({
        w: el.clientWidth,
        h: el.clientHeight,
        top: parseFloat(cs.paddingTop) || 0,
        bottom: parseFloat(cs.paddingBottom) || 0,
      });
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (box.w < 40 || box.h < 40) return;
    let cancelled = false;
    const get = (p: number) => getFullPage(doc, p, box.w, box.h, box);
    void get(page)
      .then((src) => {
        if (cancelled) return;
        const prev = shownPage.current;
        const next = prev ? 1 - front.current : front.current;
        const c = canvasRefs[next].current;
        const old = canvasRefs[1 - next].current;
        if (!c || !old) return;
        c.width = src.width;
        c.height = src.height;
        c.getContext('2d')?.drawImage(src, 0, 0);
        c.style.zIndex = '2';
        old.style.zIndex = '1';
        c.style.visibility = 'visible';
        front.current = next;
        shownPage.current = page;
        // RTL book: the next page slides in from the left, the previous one from the right.
        if (prev && prev !== page && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          c.animate([{ transform: `translateX(${page > prev ? -100 : 100}%)` }, { transform: 'none' }], {
            duration: 260,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          });
        }
        // neighbours next, once the turn is over
        window.setTimeout(() => {
          if (cancelled) return;
          void (async () => {
            for (const p of [page + 1, page - 1]) {
              if (!cancelled && p >= 1 && p <= doc.numPages) await get(p);
            }
          })().catch(() => {});
        }, 300);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, page, box]);

  return (
    <div
      ref={rootRef}
      data-full-page
      className="fixed inset-0 z-20 overflow-hidden"
      style={{
        backgroundColor: PAPER_TONE,
        filter,
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {canvasRefs.map((ref, i) => (
        <canvas key={i} ref={ref} className="absolute inset-0 w-full h-full" style={{ visibility: 'hidden' }} />
      ))}
    </div>
  );
}
